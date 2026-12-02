// Turns the raw inputs into data the compositions import:
//   - asciinema v2 .cast files -> terminal screen snapshots (through a real terminal emulator)
//   - ntoflame flame graph .svg files -> frame lists with the file's own dark palette
//   - brand art and the optional voiceover -> public/, plus a manifest saying what is present
// Everything it writes (src/generated/, public/) is disposable and gitignored.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import xterm from '@xterm/headless';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cfg = JSON.parse(fs.readFileSync(path.join(root, 'kit.config.json'), 'utf8'));
const gen = path.join(root, 'src', 'generated');
const pub = path.join(root, 'public');
fs.rmSync(gen, { recursive: true, force: true });
fs.rmSync(pub, { recursive: true, force: true });
fs.mkdirSync(gen, { recursive: true });
fs.mkdirSync(path.join(pub, 'brand'), { recursive: true });

// ---- terminal recordings -----------------------------------------------------------------
function lineRuns(line, cols, cell) {
  const runs = [];
  let cur = null;
  for (let x = 0; x < cols; x++) {
    line.getCell(x, cell);
    if (!cell || cell.getWidth() === 0) continue;
    const ch = cell.getChars() || ' ';
    let fg = null;
    if (cell.isFgPalette()) fg = cell.getFgColor();
    else if (cell.isFgRGB()) fg = '#' + cell.getFgColor().toString(16).padStart(6, '0');
    const b = cell.isBold() ? 1 : 0;
    const d = cell.isDim() ? 1 : 0;
    const inv = cell.isInverse() ? 1 : 0;
    if (cur && cur.fg === fg && cur.b === b && cur.d === d && cur.inv === inv) cur.t += ch;
    else { cur = { t: ch, fg, b, d, inv }; runs.push(cur); }
  }
  // trim trailing blanks
  while (runs.length) {
    const last = runs[runs.length - 1];
    if (last.inv) break;
    last.t = last.t.replace(/\s+$/, '');
    if (last.t === '') runs.pop(); else break;
  }
  return runs.map((r) => {
    const o = { t: r.t };
    if (r.fg !== null) o.fg = r.fg;
    if (r.b) o.b = 1;
    if (r.d) o.d = 1;
    if (r.inv) o.inv = 1;
    return o;
  });
}

// Word-safe wrapping: a line longer than `cols` breaks at the last space that fits and continues two
// columns in. A word longer than the width is an error (the rule is: never break inside a word).
function wrapRuns(runs, cols) {
  const chars = [];
  runs.forEach((r, ri) => { for (const ch of r.t) chars.push({ ch, ri }); });
  if (chars.length <= cols) return [runs];
  const out = [];
  let start = 0;
  let indent = 0;
  while (chars.length - start + indent > cols) {
    const room = cols - indent;
    let cut = -1;
    for (let k = start + room; k > start; k--) if (chars[k] && chars[k].ch === ' ') { cut = k; break; }
    if (cut <= start) throw new Error('prep: a word is longer than ' + cols + ' columns: ' + runs.map((r) => r.t).join('').slice(0, 80));
    out.push({ from: start, to: cut, indent });
    start = cut + 1;
    indent = 2;
  }
  out.push({ from: start, to: chars.length, indent });
  return out.map((seg) => {
    const rs = [];
    if (seg.indent) rs.push({ t: ' '.repeat(seg.indent) });
    let cur = null;
    for (let k = seg.from; k < seg.to; k++) {
      const c = chars[k];
      if (cur && cur.ri === c.ri) cur.t += c.ch;
      else { cur = { ri: c.ri, t: c.ch }; rs.push(cur); }
    }
    return rs.map((r) => { const src = runs[r.ri] ?? {}; const o = { ...src, t: r.t }; return o; });
  });
}

// Recorded sessions are bursts: a whole command and its output arrive within milliseconds. For the video the
// output is split into lines and re-spaced (at least `min` seconds apart, a long wait cut to `maxGap`); the text
// is exactly what was recorded and nothing is added. The scene's timeMap then follows the narration.
function lineEvents(raw, pace) {
  const evs = [];
  let pending = '';
  let lastT = 0;
  const flush = (t) => {
    const NL = String.fromCharCode(10);
    const parts = pending.split(NL).map((p, i, all) => (i < all.length - 1 ? p + NL : p));
    pending = parts[parts.length - 1] === '' ? '' : parts.pop();
    if (parts[parts.length - 1] === '') parts.pop();
    for (const p of parts) evs.push({ t, data: p });
  };
  for (const l of raw.slice(1)) {
    const [t, kind, data] = JSON.parse(l);
    if (kind !== 'o') continue;
    if (pending && t - lastT > 0.05) { evs.push({ t: lastT, data: pending }); pending = ''; }
    pending += data;
    lastT = t;
    flush(t);
  }
  if (pending) evs.push({ t: lastT, data: pending });
  if (!pace) return evs;
  let now = 0.2;
  let prevOrig = evs.length ? evs[0].t : 0;
  return evs.map((e, i) => {
    if (i > 0) now += Math.min(pace.maxGap, Math.max(pace.min, e.t - prevOrig));
    prevOrig = e.t;
    return { t: Math.round(now * 1000) / 1000, data: e.data };
  });
}

async function convertCast(spec) {
  const raw = fs.readFileSync(path.join(root, spec.file), 'utf8').split(String.fromCharCode(10)).filter((l) => l.trim());
  const header = JSON.parse(raw[0]);
  const cols = spec.cols ?? header.width;
  const rows = spec.rows ?? header.height;
  // The emulator runs wide so it never wraps; wrapping is done afterwards, at word boundaries.
  const term = new xterm.Terminal({ cols: 240, rows, scrollback: 20000, allowProposedApi: true, convertEol: false });
  const events = [];
  let prev = [];
  const cell = term.buffer.active.getNullCell();
  for (const { t, data } of lineEvents(raw, spec.pace)) {
    await new Promise((res) => term.write(data, res));
    const buf = term.buffer.active;
    let now = [];
    for (let y = 0; y < buf.length; y++) {
      const runs = lineRuns(buf.getLine(y), 240, cell);
      for (const seg of wrapRuns(runs, cols)) now.push(JSON.stringify(seg));
    }
    while (now.length && now[now.length - 1] === '[]') now.pop();
    const set = {};
    for (let y = 0; y < now.length; y++) if (now[y] !== prev[y]) set[y] = JSON.parse(now[y]);
    const last = events[events.length - 1];
    if (last && t - last.t < 0.0005) { Object.assign(last.set, set); last.len = now.length; }
    else events.push({ t: Math.round(t * 1000) / 1000, len: now.length, set });
    prev = now;
  }
  return { id: spec.id, source: spec.file, title: header.title ?? '', cols, events };
}

// ---- flame graphs ------------------------------------------------------------------------
const unescape = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
function convertFlame(spec) {
  const svg = fs.readFileSync(path.join(root, spec.file), 'utf8');
  const total = Number(/data-total="(\d+)"/.exec(svg)?.[1] ?? 0);
  const title = unescape(/<title>([^<]*)<\/title>/.exec(svg)?.[1] ?? '');
  const sub = unescape(/class="nfl-sub"[^>]*>([^<]*)</.exec(svg)?.[1] ?? '');
  const dark = /@media \(prefers-color-scheme:dark\)\{((?:[^{}]*\{[^{}]*\})*)\}/.exec(svg)?.[1] ?? '';
  const palette = {};
  for (const m of dark.matchAll(/\.nfl-([a-z0-9-]+)(?: rect)?\{fill:(#[0-9a-f]{6})\}/g)) palette[m[1]] = m[2];
  const frames = [];
  const re = /<g class="nfl-f ([^"]*)" data-x="(\d+)" data-w="(\d+)" data-d="(\d+)" data-n="([^"]*)"(?: data-m="([^"]*)")?/g;
  for (const m of svg.matchAll(re)) {
    const cls = m[1].split(' ').map((c) => c.replace(/^nfl-/, '')).filter((c) => c !== 'f')[0];
    frames.push({ x: +m[2], w: +m[3], d: +m[4], n: unescape(m[5]), m: m[6] ? unescape(m[6]) : '', c: cls });
  }
  if (!total || !frames.length) throw new Error(`no frames found in ${spec.file}`);
  const depth = Math.max(...frames.map((f) => f.d));
  return { id: spec.id, source: spec.file.replace(/^\.\.\//, ''), title, sub, total, depth, palette, frames };
}

// ---- run ---------------------------------------------------------------------------------
const clips = {};
for (const c of cfg.clips ?? []) clips[c.id] = await convertCast(c);
const flames = {};
for (const f of cfg.flames ?? []) flames[f.id] = convertFlame(f);

const brand = [];
const brandDir = path.join(root, cfg.brandDir ?? 'assets/brand');
if (fs.existsSync(brandDir)) {
  for (const f of fs.readdirSync(brandDir)) {
    if (!/\.(png|jpe?g|svg|webp)$/i.test(f)) continue;
    fs.copyFileSync(path.join(brandDir, f), path.join(pub, 'brand', f));
    brand.push(f);
  }
}
// The soundtrack is the cleaned audio written by scripts/voice.mjs (npm run voice), never the raw recording.
const voPath = path.join(root, 'out', 'voice-clean.wav');
const voiceover = fs.existsSync(voPath);
if (voiceover) fs.copyFileSync(voPath, path.join(pub, 'voiceover.wav'));

fs.writeFileSync(path.join(gen, 'clips.json'), JSON.stringify(clips));
fs.writeFileSync(path.join(gen, 'flames.json'), JSON.stringify(flames));
fs.writeFileSync(path.join(gen, 'manifest.json'), JSON.stringify({ voiceover, brand }, null, 1));
console.log(`prep: ${Object.keys(clips).length} clips, ${Object.keys(flames).length} flame graphs, brand [${brand.join(', ')}], voiceover ${voiceover ? 'present (out/voice-clean.wav)' : 'absent (captions on)'}`);
