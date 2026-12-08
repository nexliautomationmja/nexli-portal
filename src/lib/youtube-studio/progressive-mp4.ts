/**
 * Fragmented MP4 → ordinary ("fast start") MP4, while it streams (Dec 7 2026).
 *
 * The join writes a fragmented MP4 because ffmpeg can't seek in a pipe. But a
 * fragmented file has no index up front: Safari read the WHOLE file and Chrome
 * ~130 MB before showing the first frame (measured), so Marcel's 21-minute
 * training sat blank in the preview. This turns it into the usual layout:
 * ftyp + moov (every sample's size, time and place) + one mdat. Players read
 * the moov (about a MB) and start right away.
 *
 * It needs no disk and reads the source once: each moof is parsed into the
 * sample tables, each mdat's bytes pass straight through (`onPayload`) in
 * order, and the header is built at the end — the caller writes it in front
 * (the S3 upload holds back its first part for that). The sample bytes and
 * their order are untouched; only the boxes around them change.
 */

interface Box {
  type: string;
  start: number;
  size: number;
  header: number;
}

function boxesIn(buf: Buffer, start: number, end: number): Box[] {
  const out: Box[] = [];
  let p = start;
  while (p + 8 <= end) {
    let size = buf.readUInt32BE(p);
    const type = buf.toString("latin1", p + 4, p + 8);
    let header = 8;
    if (size === 1) {
      size = Number(buf.readBigUInt64BE(p + 8));
      header = 16;
    } else if (size === 0) size = end - p;
    if (size < header || p + size > end) throw new Error(`Broken MP4 box "${type}"`);
    out.push({ type, start: p, size, header });
    p += size;
  }
  return out;
}

const child = (buf: Buffer, parent: Box, type: string) => boxesIn(buf, parent.start + parent.header, parent.start + parent.size).find((b) => b.type === type);

function box(type: string, ...parts: Buffer[]): Buffer {
  const body = Buffer.concat(parts);
  const head = Buffer.alloc(8);
  head.writeUInt32BE(8 + body.length, 0);
  head.write(type, 4, "latin1");
  return Buffer.concat([head, body]);
}
function fullBox(type: string, version: number, flags: number, ...parts: Buffer[]): Buffer {
  const vf = Buffer.alloc(4);
  vf.writeUInt32BE(((version & 0xff) << 24) | (flags & 0xffffff), 0);
  return box(type, vf, ...parts);
}
function u32s(values: number[]): Buffer {
  const b = Buffer.alloc(values.length * 4);
  values.forEach((v, i) => b.writeUInt32BE(v >>> 0, i * 4));
  return b;
}

interface Track {
  id: number;
  timescale: number;
  /** The init segment's trak box (copied, with its durations and sample tables replaced). */
  trak: Buffer;
  defaults: { descIndex: number; duration: number; size: number; flags: number };
  sizes: number[];
  durations: number[];
  ctos: number[];
  sync: number[];
  /** One chunk per run: where it starts in the payload, and how many samples. */
  chunks: { offset: number; count: number }[];
  /** Decode time the next sample should have (to absorb a gap a tfdt shows). */
  nextDts: number | null;
}

/** A run of samples found in a moof, waiting for the mdat that holds it. */
interface PendingRun {
  track: Track;
  /** Absolute source offset of its first byte. */
  at: number;
  bytes: number;
}

export class ProgressiveMp4 {
  private tracks = new Map<number, Track>();
  private order: number[] = [];
  private mvhd: Buffer | null = null;
  private udta: Buffer | null = null;
  private pending: PendingRun[] = [];
  /** Source position of the next byte pushed. */
  private pos = 0;
  /** Bytes of the current top-level box still to come, and what it is. */
  private hold: Buffer[] = [];
  private held = 0;
  private need = 8;
  private current: { type: string; start: number; size: number; header: number } | null = null;
  private mdatLeft = 0;
  private payload = 0;

  constructor(private readonly onPayload: (chunk: Buffer) => Promise<void> | void) {}

  /** Feed the next bytes of the fragmented MP4. */
  async push(chunk: Buffer): Promise<void> {
    let off = 0;
    while (off < chunk.length) {
      if (this.mdatLeft > 0) {
        const n = Math.min(this.mdatLeft, chunk.length - off);
        await this.onPayload(chunk.subarray(off, off + n));
        this.mdatLeft -= n;
        this.payload += n;
        this.pos += n;
        off += n;
        if (this.mdatLeft === 0) this.current = null;
        continue;
      }
      const n = Math.min(this.need - this.held, chunk.length - off);
      this.hold.push(chunk.subarray(off, off + n));
      this.held += n;
      this.pos += n;
      off += n;
      if (this.held < this.need) continue;
      const buf = Buffer.concat(this.hold, this.held);
      this.hold = [];
      this.held = 0;
      if (!this.current) {
        // A box header: 8 bytes, or 16 with a 64-bit size.
        let size = buf.readUInt32BE(0);
        const type = buf.toString("latin1", 4, 8);
        if (size === 1 && buf.length < 16) {
          this.hold = [buf];
          this.held = buf.length;
          this.need = 16;
          continue;
        }
        const header = size === 1 ? 16 : 8;
        if (size === 1) size = Number(buf.readBigUInt64BE(8));
        if (size === 0) throw new Error(`MP4 box "${type}" runs to the end of the file; can't stream it`);
        if (size < header) throw new Error(`Broken MP4 box "${type}"`);
        const start = this.pos - buf.length;
        this.current = { type, start, size, header };
        if (type === "mdat") {
          this.onMdat(start + header, size - header);
          this.mdatLeft = size - header;
          this.need = 8;
          if (this.mdatLeft === 0) this.current = null;
        } else if (size - header > 64 * 1024 * 1024) {
          throw new Error(`MP4 box "${type}" is too big to read`);
        } else {
          // Keep the whole box (header included) to parse it.
          this.hold = [buf];
          this.held = buf.length;
          this.need = size;
          if (this.held >= this.need) {
            // Header-only box (size 8): nothing more to read.
            this.hold = [];
            this.held = 0;
            this.need = 8;
            this.current = null;
          }
        }
        continue;
      }
      // A whole non-mdat box.
      const { type, start } = this.current;
      this.current = null;
      this.need = 8;
      if (type === "moov") this.onMoov(buf);
      else if (type === "moof") this.onMoof(buf, start);
      // ftyp, styp, sidx, free, mfra…: not needed.
    }
  }

  private onMoov(buf: Buffer) {
    const moov: Box = { type: "moov", start: 0, size: buf.length, header: 8 };
    const kids = boxesIn(buf, 8, buf.length);
    const mvhd = kids.find((b) => b.type === "mvhd");
    if (!mvhd) throw new Error("The MP4 has no mvhd");
    this.mvhd = Buffer.from(buf.subarray(mvhd.start, mvhd.start + mvhd.size));
    const udta = kids.find((b) => b.type === "udta");
    this.udta = udta ? Buffer.from(buf.subarray(udta.start, udta.start + udta.size)) : null;
    const trex = new Map<number, Track["defaults"]>();
    const mvex = child(buf, moov, "mvex");
    if (mvex) {
      for (const t of boxesIn(buf, mvex.start + 8, mvex.start + mvex.size).filter((b) => b.type === "trex")) {
        trex.set(buf.readUInt32BE(t.start + 12), {
          descIndex: buf.readUInt32BE(t.start + 16),
          duration: buf.readUInt32BE(t.start + 20),
          size: buf.readUInt32BE(t.start + 24),
          flags: buf.readUInt32BE(t.start + 28),
        });
      }
    }
    for (const trak of kids.filter((b) => b.type === "trak")) {
      const tkhd = child(buf, trak, "tkhd");
      const mdia = child(buf, trak, "mdia");
      const mdhd = mdia && child(buf, mdia, "mdhd");
      if (!tkhd || !mdhd) throw new Error("The MP4 has a track without tkhd/mdhd");
      const id = buf.readUInt32BE(tkhd.start + (buf[tkhd.start + 8] === 1 ? 28 : 20));
      const timescale = buf.readUInt32BE(mdhd.start + (buf[mdhd.start + 8] === 1 ? 28 : 20));
      this.tracks.set(id, {
        id,
        timescale,
        trak: Buffer.from(buf.subarray(trak.start, trak.start + trak.size)),
        defaults: trex.get(id) ?? { descIndex: 1, duration: 0, size: 0, flags: 0 },
        sizes: [],
        durations: [],
        ctos: [],
        sync: [],
        chunks: [],
        nextDts: null,
      });
      this.order.push(id);
    }
  }

  private onMoof(buf: Buffer, moofStart: number) {
    if (!this.mvhd) throw new Error("A fragment came before the MP4's header");
    let prevEnd = moofStart;
    for (const traf of boxesIn(buf, 8, buf.length).filter((b) => b.type === "traf")) {
      const kids = boxesIn(buf, traf.start + 8, traf.start + traf.size);
      const tfhd = kids.find((b) => b.type === "tfhd");
      if (!tfhd) throw new Error("A fragment has no tfhd");
      let p = tfhd.start + 8;
      const flags = buf.readUInt32BE(p) & 0xffffff;
      p += 4;
      const track = this.tracks.get(buf.readUInt32BE(p));
      p += 4;
      if (!track) throw new Error("A fragment names a track the header doesn't have");
      let base = flags & 0x020000 ? moofStart : prevEnd;
      if (flags & 0x1) {
        base = Number(buf.readBigUInt64BE(p));
        p += 8;
      }
      if (flags & 0x2) p += 4;
      const dur = flags & 0x8 ? buf.readUInt32BE((p += 4) - 4) : track.defaults.duration;
      const size = flags & 0x10 ? buf.readUInt32BE((p += 4) - 4) : track.defaults.size;
      const sflags = flags & 0x20 ? buf.readUInt32BE((p += 4) - 4) : track.defaults.flags;

      const tfdt = kids.find((b) => b.type === "tfdt");
      if (tfdt) {
        const v = buf[tfdt.start + 8];
        const dts = v === 1 ? Number(buf.readBigUInt64BE(tfdt.start + 12)) : buf.readUInt32BE(tfdt.start + 12);
        // A gap between fragments: the last sample before it lasts that much longer.
        if (track.nextDts !== null && track.durations.length && dts > track.nextDts) track.durations[track.durations.length - 1] += dts - track.nextDts;
        track.nextDts = Math.max(track.nextDts ?? dts, dts);
      }

      let dataAt = base;
      for (const trun of kids.filter((b) => b.type === "trun")) {
        const version = buf[trun.start + 8];
        const tf = buf.readUInt32BE(trun.start + 8) & 0xffffff;
        let q = trun.start + 12;
        const count = buf.readUInt32BE(q);
        q += 4;
        if (tf & 0x1) {
          dataAt = base + buf.readInt32BE(q);
          q += 4;
        }
        let first: number | null = null;
        if (tf & 0x4) {
          first = buf.readUInt32BE(q);
          q += 4;
        }
        let bytes = 0;
        for (let i = 0; i < count; i++) {
          const d = tf & 0x100 ? buf.readUInt32BE((q += 4) - 4) : dur;
          const s = tf & 0x200 ? buf.readUInt32BE((q += 4) - 4) : size;
          let f = tf & 0x400 ? buf.readUInt32BE((q += 4) - 4) : sflags;
          if (i === 0 && first !== null) f = first;
          const c = tf & 0x800 ? (version === 0 ? buf.readUInt32BE((q += 4) - 4) : buf.readInt32BE((q += 4) - 4)) : 0;
          track.sizes.push(s);
          track.durations.push(d);
          track.ctos.push(c);
          if (!((f >>> 16) & 1)) track.sync.push(track.sizes.length);
          if (track.nextDts !== null) track.nextDts += d;
          bytes += s;
        }
        if (count > 0) {
          this.pending.push({ track, at: dataAt, bytes });
          track.chunks.push({ offset: -1, count });
        }
        dataAt += bytes;
      }
      prevEnd = dataAt;
    }
  }

  /** The mdat after a moof: place each of the moof's runs in the payload. */
  private onMdat(payloadStart: number, length: number) {
    const runs = this.pending;
    this.pending = [];
    for (const r of runs) {
      if (r.at < payloadStart || r.at + r.bytes > payloadStart + length) throw new Error("A fragment's samples aren't in the mdat that follows it");
      const chunk = r.track.chunks.find((c) => c.offset === -1);
      if (!chunk) throw new Error("Lost track of a fragment's samples");
      chunk.offset = this.payload + (r.at - payloadStart);
    }
  }

  /** Everything read: the ftyp + moov + mdat header to write in front of the payload. */
  finish(): { header: Buffer; payloadBytes: number; durationS: number } {
    if (this.current || this.held || this.mdatLeft) throw new Error("The MP4 stopped in the middle of a box");
    if (this.pending.length) throw new Error("The MP4 ended before the samples of its last fragment");
    if (!this.mvhd || this.order.length === 0) throw new Error("The MP4 had no header");
    const mvhdV = this.mvhd[8];
    const movieScale = this.mvhd.readUInt32BE(mvhdV === 1 ? 28 : 20);
    const tracks = this.order.map((id) => this.tracks.get(id)!).filter((t) => t.sizes.length > 0);
    if (tracks.length === 0) throw new Error("The MP4 had no samples");
    const seconds = Math.max(...tracks.map((t) => t.durations.reduce((a, b) => a + b, 0) / t.timescale));

    const ftyp = box("ftyp", Buffer.from("isom", "latin1"), u32s([0x200]), Buffer.from("isomiso2avc1mp41", "latin1"));
    const build = (headerLen: number) => {
      const mvhd = Buffer.from(this.mvhd!);
      writeDuration(mvhd, mvhdV === 1 ? 32 : 24, mvhdV === 1, Math.round(seconds * movieScale), "mvhd");
      const traks = tracks.map((t) => trakFor(t, movieScale, headerLen));
      return box("moov", mvhd, ...traks, ...(this.udta ? [this.udta] : []));
    };
    // The chunk offsets depend on the header's length, and not the other way round (co64 is fixed size).
    const sized = ftyp.length + build(0).length + 16;
    const moov = build(sized);
    const mdat = Buffer.alloc(16);
    mdat.writeUInt32BE(1, 0);
    mdat.write("mdat", 4, "latin1");
    mdat.writeBigUInt64BE(BigInt(16 + this.payload), 8);
    const header = Buffer.concat([ftyp, moov, mdat]);
    if (header.length !== sized) throw new Error("The MP4 header changed size");
    return { header, payloadBytes: this.payload, durationS: seconds };
  }
}

function writeDuration(b: Buffer, at: number, wide: boolean, value: number, what: string) {
  if (wide) b.writeBigUInt64BE(BigInt(value), at);
  else if (value > 0xffffffff) throw new Error(`The ${what} duration is too long`);
  else b.writeUInt32BE(value, at);
}

/** The init trak with real durations and a full sample table (chunk offsets after `headerLen`). */
function trakFor(t: Track, movieScale: number, headerLen: number): Buffer {
  const total = t.durations.reduce((a, b) => a + b, 0);
  const trak = t.trak;
  const top: Box = { type: "trak", start: 0, size: trak.length, header: 8 };

  const rebuild = (parent: Box, replace: (b: Box) => Buffer | null): Buffer => {
    const parts = boxesIn(trak, parent.start + parent.header, parent.start + parent.size).map((b) => replace(b) ?? Buffer.from(trak.subarray(b.start, b.start + b.size)));
    return box(parent.type, ...parts);
  };

  const stbl = (): { stts: Buffer; ctts: Buffer | null; stss: Buffer | null; stsc: Buffer; stsz: Buffer; co64: Buffer } => {
    const entries: number[] = [];
    for (let i = 0; i < t.durations.length; ) {
      let j = i;
      while (j < t.durations.length && t.durations[j] === t.durations[i]) j++;
      entries.push(j - i, t.durations[i]);
      i = j;
    }
    const stts = fullBox("stts", 0, 0, u32s([entries.length / 2, ...entries]));
    let ctts: Buffer | null = null;
    if (t.ctos.some((c) => c !== 0)) {
      const neg = t.ctos.some((c) => c < 0);
      const ce: number[] = [];
      for (let i = 0; i < t.ctos.length; ) {
        let j = i;
        while (j < t.ctos.length && t.ctos[j] === t.ctos[i]) j++;
        ce.push(j - i, t.ctos[i]);
        i = j;
      }
      const body = Buffer.alloc(4 + ce.length * 4);
      body.writeUInt32BE(ce.length / 2, 0);
      ce.forEach((v, k) => (k % 2 === 1 && neg ? body.writeInt32BE(v, 4 + k * 4) : body.writeUInt32BE(v >>> 0, 4 + k * 4)));
      ctts = fullBox("ctts", neg ? 1 : 0, 0, body);
    }
    const stss = t.sync.length < t.sizes.length ? fullBox("stss", 0, 0, u32s([t.sync.length, ...t.sync])) : null;
    const sc: number[] = [];
    t.chunks.forEach((c, i) => {
      if (sc.length === 0 || sc[sc.length - 2] !== c.count) sc.push(i + 1, c.count, 1);
    });
    const stsc = fullBox("stsc", 0, 0, u32s([sc.length / 3, ...sc]));
    const stsz = fullBox("stsz", 0, 0, u32s([0, t.sizes.length, ...t.sizes]));
    const co = Buffer.alloc(4 + t.chunks.length * 8);
    co.writeUInt32BE(t.chunks.length, 0);
    t.chunks.forEach((c, i) => co.writeBigUInt64BE(BigInt(headerLen + c.offset), 4 + i * 8));
    const co64 = fullBox("co64", 0, 0, co);
    return { stts, ctts, stss, stsc, stsz, co64 };
  };

  const tables = stbl();
  return rebuild(top, (b) => {
    if (b.type === "tkhd") {
      const v = trak[b.start + 8];
      const out = Buffer.from(trak.subarray(b.start, b.start + b.size));
      writeDuration(out, v === 1 ? 36 : 28, v === 1, Math.round((total / t.timescale) * movieScale), "tkhd");
      return out;
    }
    if (b.type !== "mdia") return null;
    return rebuild(b, (m) => {
      if (m.type === "mdhd") {
        const v = trak[m.start + 8];
        const out = Buffer.from(trak.subarray(m.start, m.start + m.size));
        writeDuration(out, v === 1 ? 32 : 24, v === 1, total, "mdhd");
        return out;
      }
      if (m.type !== "minf") return null;
      return rebuild(m, (n) => {
        if (n.type !== "stbl") return null;
        const stsd = child(trak, n, "stsd");
        if (!stsd) throw new Error("A track has no stsd");
        return box(
          "stbl",
          Buffer.from(trak.subarray(stsd.start, stsd.start + stsd.size)),
          tables.stts,
          ...(tables.ctts ? [tables.ctts] : []),
          ...(tables.stss ? [tables.stss] : []),
          tables.stsc,
          tables.stsz,
          tables.co64
        );
      });
    });
  });
}
