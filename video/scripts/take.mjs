// The take step: fits the recorded demo take to the voiced scenes. Run by scripts/prep.mjs (so by
// npm run render, studio and audit); on its own: node scripts/take.mjs.
//
//   footage/take.mp4           one continuous screen recording of the product (video/take/demo.sh records it)
//   footage/take.events.json   its events log: typing boxes, pointer moves, named marks (format: src/kit/edl.ts)
//   footage/EDL.json           which stretches of the take each scene shows (written by hand)
//
// For every scene in EDL.json it fits the stretches to the scene's length (from src/voice-timing.json when
// a voice is recorded, else from src/data.ts) with fitSegments, and writes src/generated/take.json for the
// scenes. It copies take.mp4 to public/footage/. A fit that is impossible stops the build and names the scene.
// Without a take it writes an empty take.json, and every scene renders as before.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';
import { loadScenes, root } from './voice.mjs';

const FPS = 30; // src/kit/theme.ts
const foot = path.join(root, 'footage');
const gen = path.join(root, 'src', 'generated');
const fail = (msg) => {
  console.error(`\nTAKE FAILED: ${msg}\n`);
  process.exit(1);
};

// edl.ts is plain TypeScript; transpile it here so this step runs on any Node 20+ without type stripping.
async function loadEdl() {
  const src = fs.readFileSync(path.join(root, 'src', 'kit', 'edl.ts'), 'utf8');
  const js = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
  return import(`data:text/javascript;base64,${Buffer.from(js).toString('base64')}`);
}

/** Word start times in seconds from each scene start: measured by the voice step, else estimated from the words. */
export function sceneWords(edl, lengths) {
  const voice = JSON.parse(fs.readFileSync(path.join(root, 'src', 'voice-timing.json'), 'utf8'));
  const out = {};
  for (const s of loadScenes()) {
    const v = voice.scenes?.[s.id];
    out[s.id] = { narration: s.narration, starts: v?.words?.length ? v.words.map((w) => w[0]) : edl.estimateWordStarts(s.narration, lengths[s.id]) };
  }
  return out;
}

/** Scene lengths in seconds, as the film uses them: frame-rounded, voiced times when present. */
export function sceneSeconds() {
  const voice = JSON.parse(fs.readFileSync(path.join(root, 'src', 'voice-timing.json'), 'utf8'));
  const out = {};
  for (const s of loadScenes()) {
    const v = voice.scenes?.[s.id];
    const start = v ? v.start : s.start;
    const end = v ? v.end : s.end;
    out[s.id] = (Math.round(end * FPS) - Math.round(start * FPS)) / FPS;
  }
  return out;
}

export async function runTake() {
  fs.mkdirSync(gen, { recursive: true });
  const take = { events: null, edl: null, fits: {} };
  const mp4 = path.join(foot, 'take.mp4');
  const evFile = path.join(foot, 'take.events.json');
  const edlFile = path.join(foot, 'EDL.json');
  const pubTake = path.join(root, 'public', 'footage', 'take.mp4');
  if (fs.existsSync(mp4)) {
    if (!fs.existsSync(evFile)) fail('footage/take.mp4 has no footage/take.events.json next to it (video/take/demo.sh writes both)');
    take.events = JSON.parse(fs.readFileSync(evFile, 'utf8'));
    const ev = take.events;
    if (!(ev.width > 0 && ev.height > 0 && ev.seconds > 0 && Array.isArray(ev.events))) fail('footage/take.events.json lacks width, height, seconds or events');
    fs.mkdirSync(path.dirname(pubTake), { recursive: true });
    fs.copyFileSync(mp4, pubTake);
    const marks = ev.events.filter((e) => e.kind === 'mark').map((e) => `${e.id} ${e.t.toFixed(2)}`);
    console.log(`take: ${ev.seconds.toFixed(1)} s, ${ev.width}x${ev.height}, ${ev.events.length} events; marks: ${marks.join(', ') || 'none'}`);
    if (fs.existsSync(edlFile)) {
      const edl = await loadEdl();
      take.edl = JSON.parse(fs.readFileSync(edlFile, 'utf8'));
      const lengths = sceneSeconds();
      const words = sceneWords(edl, lengths);
      const problems = [];
      for (const [id, segs] of Object.entries(take.edl.scenes ?? {})) {
        if (!(id in lengths)) {
          problems.push(`EDL.json names scene "${id}", but src/data.ts has only ${Object.keys(lengths).join(', ')}`);
          continue;
        }
        // Sync points (EDL.json "sync"): a take time shown when the narration says a phrase.
        const syncs = [];
        for (const sy of take.edl.sync?.[id] ?? []) {
          try {
            syncs.push({ take: edl.resolveTime(sy.take, ev), at: words[id].starts[edl.phraseIndex(words[id].narration, sy.say)], say: sy.say });
          } catch (e) {
            problems.push(`EDL.json sync for scene "${id}": ${e.message}`);
          }
        }
        const fit = edl.fitSynced(segs, lengths[id], ev, syncs, id);
        take.fits[id] = fit;
        if (!fit.ok) problems.push(fit.problem);
        else {
          const piece = (p) => (p.kind === 'hold' ? `hold ${(p.sceneTo - p.sceneFrom).toFixed(1)} s` : `${p.takeFrom.toFixed(1)}-${p.takeTo.toFixed(1)} ${p.kind} ${p.rate.toFixed(2)}x`);
          console.log(`  ${id.padEnd(8)} ${lengths[id].toFixed(1).padStart(5)} s: ${fit.pieces.map(piece).join(', ')}${fit.holdSeconds ? `, hold ${fit.holdSeconds.toFixed(1)} s` : ''}`);
          for (const m of fit.sync ?? []) {
            const off = m.got - m.want;
            console.log(`           sync "${m.say}" at ${m.want.toFixed(2)} s${Math.abs(off) > 0.05 ? `: reached ${m.got.toFixed(2)} s (${off > 0 ? 'late' : 'early'} by ${Math.abs(off).toFixed(2)} s)` : ''}`);
          }
        }
      }
      if (problems.length) fail(`the take does not fit the scenes:\n  ${problems.join('\n  ')}`);
    } else {
      console.log('take: no footage/EDL.json yet, so no scene shows the take');
    }
  } else {
    fs.rmSync(pubTake, { force: true });
    if (fs.existsSync(edlFile)) fail('footage/EDL.json exists but footage/take.mp4 does not: record the take (video/take/README.md)');
  }
  fs.writeFileSync(path.join(gen, 'take.json'), JSON.stringify(take));
  return take;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await runTake();
