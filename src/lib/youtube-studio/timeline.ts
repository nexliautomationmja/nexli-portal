/**
 * The editor timeline for a YouTube video (Nov 29 2026; Marcel chose "Portal
 * MP4 + editor timeline"): every chapter's clean cut (the approved auto-cut,
 * no graphics) on V1, cut at each Kling clip so the edit points are there,
 * the stock B-roll on V2 where it plays, and a marker at each chapter. As
 * FCPXML 1.9 (Final Cut Pro, DaVinci Resolve) and FCP7 XML v5 (Premiere Pro,
 * which doesn't import FCPXML; Resolve takes it too). Every time is a whole
 * frame at 60 fps. Pure: no server imports.
 */

export const TL_FPS = 60;

export interface TimelineMedia {
  id: string;
  /** Where the file sits in the folder he saves ("chapters/01-the-wall.mp4"). */
  relPath: string;
  name: string;
  durationFrames: number;
  hasAudio: boolean;
}

export interface TimelineItem {
  mediaId: string;
  /** On the sequence. */
  offset: number;
  /** In the media (its in point). */
  start: number;
  duration: number;
  name: string;
}

export interface Timeline {
  title: string;
  media: TimelineMedia[];
  v1: TimelineItem[];
  v2: TimelineItem[];
  markers: { at: number; name: string }[];
  durationFrames: number;
}

export interface TimelineChapterInput {
  title: string;
  plate: { relPath: string; durationS: number };
  /** Each clip's length on the chapter (kept seconds ÷ the cut's speed), in order. */
  clipLengths: number[];
  broll: { relPath: string; start: number; end: number; name: string }[];
}

const f = (s: number) => Math.max(0, Math.round(s * TL_FPS));

export function buildTimeline(title: string, chapters: TimelineChapterInput[]): Timeline {
  const media: TimelineMedia[] = [];
  const v1: TimelineItem[] = [];
  const v2: TimelineItem[] = [];
  const markers: Timeline["markers"] = [];
  let at = 0;
  chapters.forEach((ch, ci) => {
    const plateId = `c${ci + 1}`;
    const plateFrames = f(ch.plate.durationS);
    media.push({ id: plateId, relPath: ch.plate.relPath, name: ch.plate.relPath.split("/").pop() ?? plateId, durationFrames: plateFrames, hasAudio: true });
    markers.push({ at, name: `${ci + 1}. ${ch.title}` });
    // One item per clip, the lengths rounded to frames and fitted to the plate exactly.
    let lens = ch.clipLengths.map(f).filter((n) => n > 0);
    if (lens.length === 0) lens = [plateFrames];
    const sum = lens.reduce((t, n) => t + n, 0);
    lens[lens.length - 1] += plateFrames - sum;
    while (lens.length > 1 && lens[lens.length - 1] <= 0) {
      const extra = lens.pop()!;
      lens[lens.length - 1] += extra;
    }
    let src = 0;
    lens.forEach((n, k) => {
      v1.push({ mediaId: plateId, offset: at + src, start: src, duration: n, name: `Ch ${ci + 1} · Clip ${k + 1}` });
      src += n;
    });
    ch.broll.forEach((b, bi) => {
      const id = `b${ci + 1}-${bi + 1}`;
      const dur = f(b.end - b.start);
      if (dur <= 0) return;
      media.push({ id, relPath: b.relPath, name: b.relPath.split("/").pop() ?? id, durationFrames: dur + f(0.5), hasAudio: false });
      v2.push({ mediaId: id, offset: at + Math.min(f(b.start), Math.max(0, plateFrames - dur)), start: 0, duration: dur, name: b.name });
    });
    at += plateFrames;
  });
  return { title, media, v1, v2, markers, durationFrames: at };
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const rt = (frames: number) => (frames === 0 ? "0s" : `${frames}/${TL_FPS}s`);

/** "file:///Users/me/YouTube/x/chapters/01.mp4", each path part URL-encoded. */
export function fileUrl(base: string, relPath: string, localhost = false): string {
  const full = `${base.replace(/\/+$/, "")}/${relPath}`.replace(/\\/g, "/");
  const encoded = full
    .split("/")
    .map((part, i) => (i === 0 && /^[A-Za-z]:$/.test(part) ? part : encodeURIComponent(part)))
    .join("/");
  const path = encoded.startsWith("/") ? encoded : `/${encoded}`;
  return `file://${localhost ? "localhost" : ""}${path}`;
}

/** FCPXML 1.9: Final Cut Pro and DaVinci Resolve. B-roll rides as connected clips above the clip it starts in. */
export function toFcpxml(tl: Timeline, base: string): string {
  const assetId = new Map(tl.media.map((m, i) => [m.id, `r${i + 2}`]));
  const assets = tl.media
    .map(
      (m) =>
        `    <asset id="${assetId.get(m.id)}" name="${esc(m.name)}" start="0s" duration="${rt(m.durationFrames)}" hasVideo="1" format="r1"${
          m.hasAudio ? ' hasAudio="1" audioSources="1" audioChannels="2" audioRate="48000"' : ' hasAudio="0"'
        }>\n      <media-rep kind="original-media" src="${esc(fileUrl(base, m.relPath))}"/>\n    </asset>`
    )
    .join("\n");
  const spine = tl.v1
    .map((it) => {
      const end = it.offset + it.duration;
      // Connected clips: B-roll that starts inside this item; offsets are in the item's own time (its start + how far in).
      const connected = tl.v2
        .filter((b) => b.offset >= it.offset && b.offset < end)
        .map(
          (b) =>
            `          <asset-clip ref="${assetId.get(b.mediaId)}" lane="1" offset="${rt(it.start + (b.offset - it.offset))}" name="${esc(b.name)}" start="0s" duration="${rt(b.duration)}" format="r1" tcFormat="NDF"/>`
        );
      const marker = tl.markers.find((m) => m.at === it.offset);
      const children = [
        ...connected,
        ...(marker ? [`          <chapter-marker start="${rt(it.start)}" duration="1/${TL_FPS}s" value="${esc(marker.name)}" posterOffset="0s"/>`] : []),
      ];
      const open = `        <asset-clip ref="${assetId.get(it.mediaId)}" offset="${rt(it.offset)}" name="${esc(it.name)}" start="${rt(it.start)}" duration="${rt(it.duration)}" format="r1" tcFormat="NDF"`;
      return children.length ? `${open}>\n${children.join("\n")}\n        </asset-clip>` : `${open}/>`;
    })
    .join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE fcpxml>
<fcpxml version="1.9">
  <resources>
    <format id="r1" name="FFVideoFormat1080p60" frameDuration="1/${TL_FPS}s" width="1920" height="1080" colorSpace="1-1-1 (Rec. 709)"/>
${assets}
  </resources>
  <library>
    <event name="YouTube Studio">
      <project name="${esc(tl.title)}">
        <sequence format="r1" duration="${rt(tl.durationFrames)}" tcStart="0s" tcFormat="NDF" audioLayout="stereo" audioRate="48k">
          <spine>
${spine
  .split("\n")
  .map((l) => `    ${l}`)
  .join("\n")}
          </spine>
        </sequence>
      </project>
    </event>
  </library>
</fcpxml>
`;
}

/** FCP7 XML (xmeml v5): Premiere Pro (File → Import). V1 + A1 = the chapters, V2 = the B-roll, markers at chapters. */
export function toXmeml(tl: Timeline, base: string): string {
  const rate = `<rate><timebase>${TL_FPS}</timebase><ntsc>FALSE</ntsc></rate>`;
  const byId = new Map(tl.media.map((m) => [m.id, m]));
  const defined = new Set<string>();
  const fileRef = (m: TimelineMedia) => {
    if (defined.has(m.id)) return `<file id="file-${m.id}"/>`;
    defined.add(m.id);
    return `<file id="file-${m.id}"><name>${esc(m.name)}</name><pathurl>${esc(fileUrl(base, m.relPath, true))}</pathurl>${rate}<duration>${m.durationFrames}</duration><media><video><samplecharacteristics>${rate}<width>1920</width><height>1080</height><pixelaspectratio>square</pixelaspectratio></samplecharacteristics></video>${
      m.hasAudio ? "<audio><channelcount>2</channelcount><samplecharacteristics><depth>16</depth><samplerate>48000</samplerate></samplecharacteristics></audio>" : ""
    }</media></file>`;
  };
  let n = 0;
  const clip = (it: TimelineItem, audio = false) => {
    const m = byId.get(it.mediaId)!;
    n++;
    return `<clipitem id="clipitem-${n}"><name>${esc(it.name)}</name><enabled>TRUE</enabled><duration>${m.durationFrames}</duration>${rate}<start>${it.offset}</start><end>${it.offset + it.duration}</end><in>${it.start}</in><out>${it.start + it.duration}</out>${fileRef(m)}${
      audio ? "<sourcetrack><mediatype>audio</mediatype><trackindex>1</trackindex></sourcetrack>" : ""
    }</clipitem>`;
  };
  const v1 = tl.v1.map((it) => clip(it)).join("\n          ");
  const v2 = tl.v2.map((it) => clip(it)).join("\n          ");
  const a1 = tl.v1.map((it) => clip(it, true)).join("\n          ");
  const markers = tl.markers.map((m) => `<marker><comment></comment><name>${esc(m.name)}</name><in>${m.at}</in><out>-1</out></marker>`).join("\n    ");
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE xmeml>
<xmeml version="5">
  <sequence id="sequence-1">
    <name>${esc(tl.title)}</name>
    <duration>${tl.durationFrames}</duration>
    ${rate}
    <timecode>${rate}<string>00:00:00:00</string><frame>0</frame><displayformat>NDF</displayformat></timecode>
    <media>
      <video>
        <format><samplecharacteristics>${rate}<width>1920</width><height>1080</height><pixelaspectratio>square</pixelaspectratio></samplecharacteristics></format>
        <track>
          ${v1}
        </track>
        <track>
          ${v2}
        </track>
      </video>
      <audio>
        <track>
          ${a1}
        </track>
      </audio>
    </media>
    ${markers}
  </sequence>
</xmeml>
`;
}
