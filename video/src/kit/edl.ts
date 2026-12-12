// The edit decision list (EDL) for a film built on one continuous real recording of the app (the "take").
// footage/EDL.json maps each demo scene (its id in src/data.ts, "demo") to stretches of the take; fitSegments decides
// how fast each stretch plays so the footage fills the narrated scene exactly.
// From hackathon-kit/templates/video/motion/src/edl.ts; adds mark values and "mark +seconds" offsets. Pure, erasable TypeScript (no enums,
// namespaces or parameter properties): the tests run it directly in Node, scripts/take.mjs transpiles it with
// the TypeScript compiler (any Node 20+), and Remotion bundles it for the scenes.

export type TakeEvent =
  | { t: number; kind: "move"; x: number; y: number } // pointer position, take pixels, throttled to ~30/s
  | { t: number; kind: "click"; x: number; y: number }
  | { t: number; kind: "key"; x: number; y: number; w: number; h: number } // typing into the focused field (its box)
  | { t: number; kind: "mark"; id: string; label?: string; box?: [number, number, number, number]; value?: number }; // named moment; value: a number read off the screen

/** footage/take.events.json. t is seconds from the first frame of take.mp4; coordinates are take-video pixels. */
export type TakeEvents = { take: "take.mp4"; width: number; height: number; seconds: number; events: TakeEvent[] };

export type Segment = { from: number | string; to: number | string; kind: "action" | "wait"; audio?: boolean };
/**
 * A sync point: take time `take` (seconds, or "mark +offset") is on screen when the narration starts to say `say`
 * (a phrase of the scene's narration, matched word by word; case and punctuation are ignored).
 */
export type Sync = { take: number | string; say: string };
/** footage/EDL.json, written by hand after recording. Key = scene id as in src/data.ts ("demo"). */
export type Edl = { scenes: Record<string, Segment[]>; sync?: Record<string, Sync[]> };

/** One stretch of the take placed in the scene. All times in seconds. */
/** A "hold" piece freezes the frame at takeFrom (rate 0); fitSynced places them, fitSegments uses holdSeconds. */
export type Piece = { takeFrom: number; takeTo: number; rate: number; sceneFrom: number; sceneTo: number; kind: "action" | "wait" | "hold"; audio: boolean };
/** `sync` (fitSynced): for each sync point, the scene time its words are spoken (want) and the time it is shown (got). */
export type Fit = { pieces: Piece[]; holdSeconds: number; ok: boolean; problem?: string; sync?: { say: string; want: number; got: number }[] };

// Tuning. Each limit is where the footage stops looking honest or natural.
export const MAX_ACTION_RATE = 1.15; // a click or typing sped up more than 15% looks fake
export const MIN_ACTION_RATE = 0.9; // slowed more than 10% the cursor looks sluggish
export const MAX_WAIT_RATE = 12; // waiting (a spinner, a model thinking) may be squeezed hard, but past 12x it flickers
export const MAX_HOLD = 1.5; // a freeze on the last frame longer than this reads as a stalled video

/**
 * A take time in seconds, or the time of a named mark from take.events.json, optionally with an offset in
 * seconds after a space: "fail +4" is four seconds after the mark "fail" (mark ids may contain "-").
 */
export function resolveTime(v: number | string, events: TakeEvents): number {
  if (typeof v === "number") return v;
  const off = /^(\S+)\s+([+-]\d+(?:\.\d+)?)$/.exec(v.trim());
  const id = off ? off[1] : v.trim();
  const m = events.events.find((e) => e.kind === "mark" && e.id === id);
  if (!m) {
    const known = events.events.flatMap((e) => (e.kind === "mark" ? [e.id] : []));
    throw new Error(`unknown mark "${id}" (take.events.json has: ${known.length ? known.join(", ") : "no marks"})`);
  }
  return m.t + (off ? Number(off[2]) : 0);
}

const r3 = (n: number) => Math.round(n * 1000) / 1000;

/**
 * Fits a scene's EDL segments to its narrated length. In order:
 *  1. actions play at 1x;
 *  2. if the actions alone overflow the scene, they speed up to at most 1.15x (and no wait fits then);
 *  3. waits absorb the remaining time (never below 1x, never above 12x);
 *  4. if the footage is still short with waits at 1x, actions slow to no less than 0.9x;
 *  5. any time left is a freeze on the last frame (holdSeconds), at most 1.5 s.
 * `id` only names the scene in problem messages.
 */
export function fitSegments(segs: Segment[], sceneSeconds: number, events: TakeEvents, id = "this scene"): Fit {
  const bad = (problem: string): Fit => ({ pieces: [], holdSeconds: 0, ok: false, problem });
  if (segs.length === 0) return bad(`scene ${id} has no EDL segments`);
  const spans: { from: number; to: number; kind: "action" | "wait"; audio: boolean }[] = [];
  for (const s of segs) {
    let from: number;
    let to: number;
    try {
      from = resolveTime(s.from, events);
      to = resolveTime(s.to, events);
    } catch (e) {
      return bad(`scene ${id}: ${(e as Error).message}`);
    }
    if (!(to > from)) return bad(`scene ${id}: segment ${JSON.stringify(s.from)} to ${JSON.stringify(s.to)} does not move forward (${from} s to ${to} s)`);
    if (from < 0 || to > events.seconds + 0.05) return bad(`scene ${id}: segment ${from} s to ${to} s is outside the ${events.seconds.toFixed(2)} s take`);
    spans.push({ from, to: Math.min(to, events.seconds), kind: s.kind, audio: s.audio === true });
  }
  const S = sceneSeconds;
  const A = spans.filter((s) => s.kind === "action").reduce((a, s) => a + s.to - s.from, 0);
  const W = spans.filter((s) => s.kind === "wait").reduce((a, s) => a + s.to - s.from, 0);

  let actionRate = 1;
  let waitRate = 1;
  let hold = 0;
  if (A > S) {
    // Rule 2: the actions alone overflow the scene.
    actionRate = A / S;
    if (actionRate > MAX_ACTION_RATE)
      return bad(`scene ${id} has ${(A / MAX_ACTION_RATE - S).toFixed(1)} s too much action footage even at ${MAX_ACTION_RATE}x: cut take time from the EDL or lengthen the paragraph`);
    if (W > 0) return bad(`scene ${id}: the actions fill the whole scene, so its waits would need more than ${MAX_WAIT_RATE}x: cut the waits or lengthen the paragraph`);
  } else if (A + W > S) {
    // Rule 3: actions at 1x, the waits absorb what is left.
    waitRate = W / (S - A);
    if (!(waitRate <= MAX_WAIT_RATE))
      return bad(`scene ${id}: its waits would play at ${Number.isFinite(waitRate) ? waitRate.toFixed(1) : "unlimited"}x, over the ${MAX_WAIT_RATE}x limit: cut wait time from the EDL or lengthen the paragraph`);
  } else {
    // Rule 4 and 5: the footage at 1x is shorter than the scene.
    if (A > 0) actionRate = Math.max(MIN_ACTION_RATE, A / (S - W));
    hold = Math.max(0, S - W - A / actionRate);
    if (hold < 1e-6) hold = 0;
    if (hold > MAX_HOLD)
      return { ...bad(`scene ${id} is ${hold.toFixed(1)} s longer than its footage: add take time to EDL or shorten the paragraph`), holdSeconds: r3(hold) };
  }

  const pieces: Piece[] = [];
  let t = 0;
  for (const s of spans) {
    const rate = s.kind === "action" ? actionRate : waitRate;
    const d = (s.to - s.from) / rate;
    pieces.push({ takeFrom: r3(s.from), takeTo: r3(s.to), rate: r3(rate), sceneFrom: r3(t), sceneTo: r3(t + d), kind: s.kind, audio: s.audio });
    t += d;
  }
  // Snap the last piece so the pieces cover [0, S - hold] exactly despite rounding.
  pieces[pieces.length - 1].sceneTo = r3(S - hold);
  return { pieces, holdSeconds: r3(hold), ok: true };
}

// ---------- sync points ----------

/** Splits a narration into words the way the voice step does (on whitespace). */
export const narrationWords = (narration: string) => narration.trim().split(/\s+/).filter(Boolean);

/**
 * Estimated start of each word, seconds from the scene start, for a scene without a recording: the time between a
 * short lead-in and tail is spread by word length, with extra weight after commas and full stops.
 */
export function estimateWordStarts(narration: string, seconds: number, lead = 0.25, tail = 0.35): number[] {
  let acc = 0;
  const starts = narrationWords(narration).map((word) => {
    const letters = word.replace(/[^A-Za-z0-9]/g, "").length;
    let weight = 2 + letters;
    if (/[,;:]$/.test(word)) weight += 3;
    if (/[.?!]$/.test(word)) weight += 6;
    const at = acc;
    acc += weight;
    return at;
  });
  const span = seconds - lead - tail;
  return starts.map((w) => lead + (w / Math.max(1, acc)) * span);
}

const normWord = (s: string) => s.toLowerCase().replace(/[^a-z0-9%./ ]/g, "").replace(/[.]+$/, "");

/** Index of the first word of `phrase` in the narration; throws when the phrase is not there. */
export function phraseIndex(narration: string, phrase: string): number {
  const have = narrationWords(narration).map(normWord);
  const want = narrationWords(phrase).map(normWord);
  for (let i = 0; i + want.length <= have.length; i++) if (want.every((w, k) => have[i + k] === w)) return i;
  throw new Error(`"${phrase}" is not in the narration`);
}

type Span = { from: number; to: number; kind: "action" | "wait"; audio: boolean };

/** Rates for a run with A s of action and W s of waiting shown in D s, by the rules of fitSegments. */
function runRates(A: number, W: number, D: number): { actionRate: number; waitRate: number; hold: number } {
  if (D >= A + W - 1e-9) {
    const actionRate = A > 0 ? Math.max(MIN_ACTION_RATE, A / Math.max(1e-9, D - W)) : 1;
    return { actionRate, waitRate: 1, hold: Math.max(0, D - W - A / actionRate) };
  }
  if (W > 0 && D >= A + W / MAX_WAIT_RATE - 1e-9) return { actionRate: 1, waitRate: W / Math.max(1e-9, D - A), hold: 0 };
  return { actionRate: A / Math.max(1e-9, D - W / MAX_WAIT_RATE), waitRate: W > 0 ? MAX_WAIT_RATE : 1, hold: 0 };
}

/**
 * fitSegments with sync points: each sync's take time is shown at the scene time its words are spoken
 * (`at`, seconds from the scene start). Between sync points the footage follows the rules of fitSegments (actions
 * 0.9x to 1.15x, waits 1x to 12x, a freeze of at most 1.5 s, here at the end of each run). A sync point the rules
 * cannot reach moves to the nearest reachable time; `sync` in the result gives the wanted and the reached times.
 * Without sync points this is fitSegments.
 */
export function fitSynced(segs: Segment[], sceneSeconds: number, events: TakeEvents, syncs: { take: number; at: number; say: string }[], id = "this scene"): Fit {
  const base = fitSegments(segs, sceneSeconds, events, id);
  if (!syncs.length || !base.ok) return base;
  const bad = (problem: string): Fit => ({ pieces: [], holdSeconds: 0, ok: false, problem });
  // fitSegments resolved the segments; its pieces keep their take times and kinds in order.
  const spans: Span[] = base.pieces.map((p) => ({ from: p.takeFrom, to: p.takeTo, kind: p.kind === "action" ? "action" : "wait", audio: p.audio }));
  const S = sceneSeconds;
  const sorted = [...syncs].sort((a, b) => a.take - b.take);
  for (const s of sorted) {
    if (!spans.some((p) => s.take > p.from + 1e-6 && s.take < p.to - 1e-6) && !spans.some((p) => Math.abs(s.take - p.to) < 1e-6))
      return bad(`scene ${id}: the sync on "${s.say}" is at take ${s.take.toFixed(2)} s, outside the scene's footage`);
  }
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i].at < sorted[i - 1].at) return bad(`scene ${id}: the sync on "${sorted[i].say}" is later in the take but earlier in the narration than "${sorted[i - 1].say}"`);
  }
  // Split the spans at the sync points into runs: run k ends at sync k, the last run ends with the scene.
  const cuts = sorted.map((s) => s.take);
  const runs: Span[][] = [...cuts.map((): Span[] => []), []];
  for (const sp of spans) {
    let from = sp.from;
    for (let k = 0; k < cuts.length; k++) {
      if (cuts[k] > from + 1e-6 && cuts[k] < sp.to - 1e-6) {
        runs[k].push({ ...sp, from, to: cuts[k] });
        from = cuts[k];
      }
    }
    const k = cuts.findIndex((c) => c >= sp.to - 1e-6);
    runs[k < 0 ? cuts.length : k].push({ ...sp, from });
  }
  const len = (r: Span[], kind: "action" | "wait") => r.filter((s) => s.kind === kind).reduce((a, s) => a + s.to - s.from, 0);
  const minD = runs.map((r) => len(r, "action") / MAX_ACTION_RATE + len(r, "wait") / MAX_WAIT_RATE);
  const maxD = runs.map((r) => len(r, "action") / MIN_ACTION_RATE + len(r, "wait") + MAX_HOLD);
  const rest = (a: number[], from: number) => a.slice(from).reduce((x, y) => x + y, 0);
  if (rest(minD, 0) > S + 1e-6 || rest(maxD, 0) < S - 1e-6)
    return bad(`scene ${id}: with its sync points the footage fills ${rest(minD, 0).toFixed(1)} to ${rest(maxD, 0).toFixed(1)} s, not ${S.toFixed(1)} s`);
  const bounds = [0];
  for (let k = 0; k < cuts.length; k++) {
    const lo = Math.max(bounds[k] + minD[k], S - rest(maxD, k + 1));
    const hi = Math.min(bounds[k] + maxD[k], S - rest(minD, k + 1));
    bounds.push(Math.min(Math.max(sorted[k].at, lo), Math.max(lo, hi)));
  }
  bounds.push(S);
  const pieces: Piece[] = [];
  runs.forEach((r, k) => {
    const { actionRate, waitRate, hold } = runRates(len(r, "action"), len(r, "wait"), bounds[k + 1] - bounds[k]);
    // The freeze goes after the run's last wait (a pause in typing, before the output it leads to), so output and
    // the counter climbs are never stopped half way; a run without a wait freezes at its end, after its output.
    const lastWait = r.map((s) => s.kind).lastIndexOf("wait");
    const holdAfter = hold > 1e-3 ? (lastWait >= 0 ? lastWait : r.length - 1) : -2;
    let t = bounds[k];
    const freeze = (at: number) => {
      pieces.push({ takeFrom: r3(at), takeTo: r3(at), rate: 0, sceneFrom: r3(t), sceneTo: r3(t + hold), kind: "hold", audio: false });
      t += hold;
    };
    if (holdAfter === -1) freeze(k > 0 ? cuts[k - 1] : spans[0].from);
    r.forEach((s, i) => {
      const rate = s.kind === "action" ? actionRate : waitRate;
      const d = (s.to - s.from) / rate;
      pieces.push({ takeFrom: r3(s.from), takeTo: r3(s.to), rate: r3(rate), sceneFrom: r3(t), sceneTo: r3(t + d), kind: s.kind, audio: s.audio });
      t += d;
      if (i === holdAfter) freeze(s.to);
    });
  });
  pieces[pieces.length - 1].sceneTo = r3(S);
  return { pieces, holdSeconds: 0, ok: true, sync: sorted.map((s, k) => ({ say: s.say, want: r3(s.at), got: r3(bounds[k + 1]) })) };
}
