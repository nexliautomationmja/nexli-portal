// The new way's sound effects (src/remotion/creator), made from code: no samples, so nothing to license.
// 48 kHz stereo WAV, written to src/remotion/public/sfx (Lambda renders) and public/sfx (the live preview).
// Run: node scripts/gen-sfx.mjs
import fs from "fs";
const SR = 48000;
function wav(name, L, R = L) {
  const n = L.length, buf = Buffer.alloc(44 + n * 4);
  buf.write("RIFF", 0); buf.writeUInt32LE(36 + n * 4, 4); buf.write("WAVE", 8); buf.write("fmt ", 12);
  buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(2, 22); buf.writeUInt32LE(SR, 24);
  buf.writeUInt32LE(SR * 4, 28); buf.writeUInt16LE(4, 32); buf.writeUInt16LE(16, 34); buf.write("data", 36); buf.writeUInt32LE(n * 4, 40);
  let peak = 0; for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i]));
  const g = peak > 0 ? 0.89 / peak : 1;
  for (let i = 0; i < n; i++) { buf.writeInt16LE(Math.round(L[i] * g * 32767), 44 + i * 4); buf.writeInt16LE(Math.round(R[i] * g * 32767), 46 + i * 4); }
  for (const dir of ["src/remotion/public/sfx", "public/sfx"]) { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(`${dir}/${name}.wav`, buf); }
}
let seed = 7; const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff) * 2 - 1;
const arr = (s) => new Float64Array(Math.round(s * SR));

// Whoosh: noise through a resonant band-pass whose centre sweeps up then down, panning left→right.
function whoosh(name, dur, f0, f1, q, panSweep) {
  const L = arr(dur), R = arr(dur); let lp = 0, bp = 0;
  for (let i = 0; i < L.length; i++) {
    const t = i / L.length;
    const env = Math.pow(Math.sin(Math.PI * Math.pow(t, 0.8)), 2.2);
    const f = f0 + (f1 - f0) * Math.sin(Math.PI * t);
    const F = 2 * Math.sin((Math.PI * f) / SR);
    const x = rnd(); lp += F * bp; const hp = x - lp - q * bp; bp += F * hp;
    const s = bp * env; const pan = panSweep ? t : 0.5;
    L[i] = s * Math.cos((pan * Math.PI) / 2); R[i] = s * Math.sin((pan * Math.PI) / 2);
  }
  wav(name, L, R);
}
whoosh("whoosh", 0.42, 350, 3200, 0.55, true);
whoosh("swoosh-soft", 0.5, 250, 1800, 0.8, true);

// Pop: a short sine with a falling pitch and a tiny click on top.
{ const d = 0.12, L = arr(d); let ph = 0;
  for (let i = 0; i < L.length; i++) { const t = i / SR; const f = 900 * Math.exp(-t * 28) + 160; ph += (2 * Math.PI * f) / SR;
    L[i] = Math.sin(ph) * Math.exp(-t * 34) + (t < 0.003 ? rnd() * 0.4 * (1 - t / 0.003) : 0); }
  wav("pop", L); }

// Click (cursor tap): two fast transients, like a trackpad click.
{ const d = 0.06, L = arr(d); let lp = 0;
  for (let i = 0; i < L.length; i++) { const t = i / SR; const burst = (tt) => (tt >= 0 && tt < 0.004 ? rnd() * Math.exp(-tt * 1400) : 0);
    const x = burst(t) + 0.6 * burst(t - 0.018); lp += 0.35 * (x - lp); L[i] = x - lp + Math.sin(2 * Math.PI * 2400 * t) * Math.exp(-t * 300) * 0.25; }
  wav("click", L); }

// Tick (counter): a 3 ms high blip.
{ const d = 0.03, L = arr(d);
  for (let i = 0; i < L.length; i++) { const t = i / SR; L[i] = Math.sin(2 * Math.PI * 3200 * t) * Math.exp(-t * 900); }
  wav("tick", L); }

// Chime: two bell partials with a slow decay.
{ const d = 1.1, L = arr(d), R = arr(d);
  for (let i = 0; i < L.length; i++) { const t = i / SR; const a = Math.exp(-t * 5.5);
    const s = a * (Math.sin(2 * Math.PI * 1318.5 * t) + 0.55 * Math.sin(2 * Math.PI * 1975.5 * t) + 0.25 * Math.sin(2 * Math.PI * 2637 * t)) * (1 - Math.exp(-t * 400));
    L[i] = s; R[i] = a * (Math.sin(2 * Math.PI * 1318.5 * t + 0.4) + 0.55 * Math.sin(2 * Math.PI * 1975.5 * t + 0.9)) * (1 - Math.exp(-t * 400)); }
  wav("chime", L, R); }

// Thump: a soft low hit for big numbers landing.
{ const d = 0.35, L = arr(d); let ph = 0;
  for (let i = 0; i < L.length; i++) { const t = i / SR; const f = 110 * Math.exp(-t * 9) + 48; ph += (2 * Math.PI * f) / SR; L[i] = Math.sin(ph) * Math.exp(-t * 11); }
  wav("thump", L); }
console.log("ok");

// Count: a counter rolling up — six ticks over half a second, rising a little (one sound, so a count-up never stacks six of them).
{ const d = 0.62, L = arr(d), R = arr(d);
  for (let k = 0; k < 6; k++) {
    const at = [0, 0.07, 0.15, 0.24, 0.35, 0.47][k], f = 2900 + k * 120, g = 0.75 + k * 0.05;
    for (let i = Math.round(at * SR); i < Math.min(L.length, Math.round((at + 0.03) * SR)); i++) {
      const t = i / SR - at; const v = Math.sin(2 * Math.PI * f * t) * Math.exp(-t * 900) * g;
      L[i] += v; R[i] += v;
    }
  }
  wav("count", L, R); }
console.log("count ok");
