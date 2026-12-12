// Pins each fitting rule of edl.ts. Run: npm test (node --test; on Node older than 22.18 the script passes
// --experimental-strip-types so Node strips the types itself).
import { test } from "node:test";
import assert from "node:assert/strict";
import { estimateWordStarts, fitSegments, fitSynced, phraseIndex, resolveTime } from "./edl.ts";
import type { Piece, Segment, TakeEvents } from "./edl.ts";

const take: TakeEvents = {
  take: "take.mp4",
  width: 2880,
  height: 1800,
  seconds: 120,
  events: [
    { t: 3.5, kind: "mark", id: "ai-start", label: "Ask" },
    { t: 9.25, kind: "mark", id: "ai-done", box: [10, 20, 300, 100] },
    { t: 4, kind: "click", x: 100, y: 200 },
  ],
};
const A = (from: number | string, to: number | string): Segment => ({ from, to, kind: "action" });
const Wt = (from: number | string, to: number | string): Segment => ({ from, to, kind: "wait" });
const close = (a: number, b: number, eps = 0.002) => assert.ok(Math.abs(a - b) <= eps, `${a} is not ${b}`);

function contiguous(pieces: Piece[], end: number) {
  close(pieces[0].sceneFrom, 0);
  for (let i = 1; i < pieces.length; i++) close(pieces[i].sceneFrom, pieces[i - 1].sceneTo);
  close(pieces[pieces.length - 1].sceneTo, end);
}

test("actions and waits that fit exactly play at 1x", () => {
  const f = fitSegments([A(0, 4), Wt(4, 7), A(7, 10)], 10, take);
  assert.equal(f.ok, true);
  assert.deepEqual(f.pieces.map((p) => p.rate), [1, 1, 1]);
  assert.equal(f.holdSeconds, 0);
  contiguous(f.pieces, 10);
});

test("waits are squeezed to fill the time the actions leave", () => {
  const f = fitSegments([A(0, 4), Wt(4, 34), A(34, 37)], 10, take);
  assert.equal(f.ok, true);
  assert.equal(f.pieces[0].rate, 1);
  assert.equal(f.pieces[2].rate, 1);
  close(f.pieces[1].rate, 10); // 30 s of waiting in the 3 s left
  contiguous(f.pieces, 10);
});

test("actions over the scene speed up, but never past 1.15x", () => {
  const ok = fitSegments([A(0, 11)], 10, take);
  assert.equal(ok.ok, true);
  close(ok.pieces[0].rate, 1.1);
  contiguous(ok.pieces, 10);
  const over = fitSegments([A(0, 13)], 10, take, "p2");
  assert.equal(over.ok, false);
  assert.match(over.problem!, /p2 has 1\.3 s too much action footage/);
});

test("waits that would need more than 12x fail", () => {
  const f = fitSegments([A(0, 8), Wt(8, 40)], 10, take, "p4");
  assert.equal(f.ok, false);
  assert.match(f.problem!, /12x/);
});

test("short footage slows the actions, but not below 0.9x", () => {
  const f = fitSegments([A(0, 9), Wt(9, 10)], 10.5, take);
  assert.equal(f.ok, true);
  close(f.pieces[0].rate, 9 / 9.5);
  assert.equal(f.pieces[1].rate, 1);
  assert.equal(f.holdSeconds, 0);
  contiguous(f.pieces, 10.5);
});

test("time left after the 0.9x slow-down becomes a hold on the last frame", () => {
  const f = fitSegments([A(0, 9)], 11, take);
  assert.equal(f.ok, true);
  close(f.pieces[0].rate, 0.9);
  close(f.holdSeconds, 1);
  contiguous(f.pieces, 10);
});

test("a hold over 1.5 s fails with the fix in the message", () => {
  const f = fitSegments([A(0, 5)], 10, take, "p3");
  assert.equal(f.ok, false);
  assert.equal(f.problem, "scene p3 is 4.4 s longer than its footage: add take time to EDL or shorten the paragraph");
});

test("mark ids resolve to their take times", () => {
  assert.equal(resolveTime("ai-done", take), 9.25);
  assert.equal(resolveTime(2.5, take), 2.5);
  const f = fitSegments([A(0, "ai-start"), Wt("ai-start", "ai-done")], 3.5 + 1, take);
  assert.equal(f.ok, true);
  assert.equal(f.pieces[1].takeFrom, 3.5);
  assert.equal(f.pieces[1].takeTo, 9.25);
  close(f.pieces[1].rate, 5.75);
});

test("an unknown mark id throws a clear error", () => {
  assert.throws(() => resolveTime("nope", take), /unknown mark "nope".*ai-start, ai-done/);
  const f = fitSegments([A(0, "nope")], 5, take, "p2");
  assert.equal(f.ok, false);
  assert.match(f.problem!, /scene p2: unknown mark "nope"/);
});

test("a mark with an offset resolves to the mark's time plus the offset", () => {
  assert.equal(resolveTime("ai-done +3", take), 12.25);
  assert.equal(resolveTime("ai-start -0.5", take), 3);
  assert.throws(() => resolveTime("nope +2", take), /unknown mark "nope"/);
  const f = fitSegments([A("ai-start", "ai-done +2")], 7.75, take);
  assert.equal(f.ok, true);
  assert.equal(f.pieces[0].takeTo, 11.25);
});

// ---------- sync points (fitSynced) ----------
const sceneOfTake = (pieces: Piece[], t: number) => {
  const p = pieces.find((q) => q.rate > 0 && t >= q.takeFrom - 1e-6 && t <= q.takeTo + 1e-6);
  assert.ok(p, `take ${t} s is not shown`);
  return p.sceneFrom + (t - p.takeFrom) / p.rate;
};

test("a sync point's take time is shown when its words are spoken", () => {
  const f = fitSynced([Wt(0, 10), A(10, 14), Wt(14, 30)], 12, take, [{ take: 10, at: 5, say: "it holds" }]);
  assert.equal(f.ok, true);
  close(sceneOfTake(f.pieces, 10), 5);
  assert.deepEqual(f.sync, [{ say: "it holds", want: 5, got: 5 }]);
  contiguous(f.pieces, 12);
});

test("a sync point the rates cannot reach moves to the nearest time and says so", () => {
  const f = fitSynced([A(0, 4), A(4, 8)], 8, take, [{ take: 4, at: 1, say: "early" }]);
  assert.equal(f.ok, true);
  close(f.sync![0].got, 4 / 1.15);
  close(sceneOfTake(f.pieces, 4), 4 / 1.15);
  for (const p of f.pieces) assert.ok(p.rate <= 1.15 + 1e-9);
});

test("a freeze goes after the run's typing, never inside output", () => {
  const f = fitSynced([Wt(0, 2), A(2, 4)], 5.5, take, [{ take: 4, at: 5, say: "done" }]);
  assert.equal(f.ok, true);
  assert.deepEqual(f.pieces.map((p) => p.kind), ["wait", "hold", "action", "hold"]);
  close(f.pieces[1].takeFrom, 2);
  close(f.pieces[3].takeFrom, 4);
  close(sceneOfTake(f.pieces, 4), 5);
  contiguous(f.pieces, 5.5);
});

test("without sync points fitSynced is fitSegments", () => {
  const segs = [A(0, 4), Wt(4, 34), A(34, 37)];
  assert.deepEqual(fitSynced(segs, 10, take, []), fitSegments(segs, 10, take));
});

test("phrases are found word by word, ignoring case and punctuation", () => {
  const n = "Three hundred idle clients then try to connect: it holds 127, and the next connection fails.";
  assert.equal(phraseIndex(n, "holds 127"), 9);
  assert.equal(phraseIndex(n, "connection fails"), 14);
  assert.throws(() => phraseIndex(n, "holds 128"), /not in the narration/);
  const w = estimateWordStarts(n, 6);
  assert.equal(w.length, 16);
  close(w[0], 0.25);
  for (let i = 1; i < w.length; i++) assert.ok(w[i] > w[i - 1]);
  assert.ok(w[w.length - 1] < 6 - 0.35);
});
