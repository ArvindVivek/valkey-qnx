// The film's signature overlay: the dot field as a live gauge, one dot per connected client, drawn in pane C
// under its counter line. It is filled from the counter readings logged during the take (marks c1-*, c2-*,
// c3-*: the value of pane C's connected_clients line at that moment), so it shows what the pane shows and
// nothing more. With the select build a magenta wall stands after dot 127 (the reading where the counter
// stopped); with the new loop the dots pass it.
import React, { useLayoutEffect, useRef } from 'react';
import { interpolate } from 'remotion';
import { inSafe, OnTake, useTake } from '../kit/demo';
import { resolveTime } from '../kit/edl';
import { color, font } from '../kit/theme';
import { box, lineH, mark, readings, value } from './marks';

export const GAUGE = { cols: 60, rows: 50 }; // at least 3,000 dots, one per client
/** Rows for a set of readings: 50, or enough for the highest one (the race peaks near 3,500). */
export const gaugeRows = (r: { v: number }[]) => Math.max(GAUGE.rows, Math.ceil(Math.max(0, ...r.map((q) => q.v)) / GAUGE.cols));
const hex = (h: string) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const MINT = hex(color.accent);
const MAGENTA = hex(color.accent2);
const EMPTY = hex(color.line);
const mix = (a: number[], b: number[], t: number) => a.map((v, i) => Math.round(v + (b[i] - v) * t));
const rgba = (c: number[], a: number) => `rgba(${c[0]},${c[1]},${c[2]},${a.toFixed(3)})`;

/** Two readings further apart than this are not consecutive refreshes of pane C (one refresh is about 0.21 s). */
export const READING_GAP = 0.5;

/** Count at take time t from the readings: linear between two consecutive readings, held before the first and after
 * the last. The take logs a reading only when the value changes (follow_count in take/demo.sh), so a longer gap means
 * pane C held that value: the race shows 3,002 for 21 s before the count drops to 0 between servers, and the gauge
 * holds the reading until the next one instead of sliding between them. */
export function countAt(r: { t: number; v: number }[], t: number): number {
  if (!r.length) return 0;
  if (t <= r[0].t) return r[0].v;
  for (let k = 0; k + 1 < r.length; k++) {
    if (t >= r[k + 1].t) continue;
    const dt = r[k + 1].t - r[k].t;
    return dt > READING_GAP ? r[k].v : r[k].v + ((r[k + 1].v - r[k].v) * (t - r[k].t)) / dt;
  }
  return r[r.length - 1].v;
}

/** The gauge's rectangle in take pixels: pane C below its counter line and a label line, inset one cell. */
export function gaugeRect(rows = GAUGE.rows): { x: number; y: number; w: number; h: number; label: { x: number; y: number; h: number } } {
  const [px, py, pw] = box('pane-c');
  const ch = lineH();
  const cw = ch * 0.48;
  const w = pw - 2 * cw;
  const pitch = w / GAUGE.cols;
  return { x: px + cw, y: py + 2.6 * ch, w, h: pitch * rows, label: { x: px + cw, y: py + 1.15 * ch, h: ch } };
}

export const DotGauge: React.FC<{
  /** Reading prefix: c1 (select climb), c2 (new loop climb), c3 (the race). */
  prefix: string;
  /** Visible from this mark (or take second) to that one, fading over 0.4 s at each end. */
  from: string | number;
  to: string | number;
  /** 'select': the wall stops the count; 'passed': the wall stays as a faint reference and the dots run past it. */
  wall: 'select' | 'passed' | 'none';
  wallAt?: number;
  /** Take time (mark) at which the count crossed the wall: the wall flashes white. */
  passAt?: string;
  /** Other marks whose values are readings of the same count (pane B's "held N" line), merged in time order. */
  also?: string[];
}> = ({ prefix, from, to, wall, wallAt = 127, passAt, also = [] }) => {
  const { takeTime, events, toScreen, px, sceneOf, sceneTime } = useTake();
  const ref = useRef<HTMLCanvasElement>(null);
  const r = [...readings(prefix), ...also.map((id) => ({ t: mark(id).t, v: value(id) }))].sort((a, b) => a.t - b.t);
  const rows = gaugeRows(r);
  const g = gaugeRect(rows);
  const t0 = resolveTime(from, events);
  const t1 = resolveTime(to, events);
  const s0 = sceneOf(t0) ?? -1e9;
  const s1 = sceneOf(t1) ?? 1e9;
  const o = interpolate(sceneTime, [s0, s0 + 0.4, s1 - 0.4, s1], [0, 1, 1, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
  const n = countAt(r, takeTime);
  // How long the count has sat at the wall (select): the dots under it turn magenta over 0.5 s.
  const atWall = wall === 'select' ? r.find((q) => q.v >= wallAt) : undefined;
  const hit = atWall ? interpolate(takeTime, [atWall.t, atWall.t + 0.5], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' }) : 0;
  const passT = passAt ? resolveTime(passAt, events) : null;
  const flash = passT !== null ? interpolate(takeTime, [passT, passT + 0.08, passT + 0.6], [0, 1, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' }) : 0;
  const [sx, sy] = toScreen(g.x, g.y);
  const sw = g.w * px;
  const sh = g.h * px;
  useLayoutEffect(() => {
    const cv = ref.current;
    const ctx = cv?.getContext('2d');
    if (!cv || !ctx) return;
    ctx.clearRect(0, 0, cv.width, cv.height);
    const p = sw / GAUGE.cols;
    const rad = p * 0.34;
    const filled = Math.floor(n + 1e-6);
    for (let i = 0; i < GAUGE.cols * rows; i++) {
      const cx = ((i % GAUGE.cols) + 0.5) * p;
      const cy = (Math.floor(i / GAUGE.cols) + 0.5) * p;
      let c = EMPTY;
      let a = 0.7;
      let rr = rad * 0.8;
      if (i < filled) {
        c = mix(MINT, MAGENTA, wall === 'select' && i < wallAt ? hit : 0);
        a = 1;
        rr = rad;
        const lead = filled - i; // the newest dots are brighter
        if (lead <= 30) c = mix(c, [255, 255, 255], (1 - lead / 30) * 0.7);
      }
      ctx.fillStyle = rgba(c, a);
      ctx.beginPath();
      ctx.arc(cx, cy, rr, 0, Math.PI * 2);
      ctx.fill();
    }
    if (wall !== 'none') {
      // A stair-step line between dot wallAt-1 and dot wallAt.
      const wr = Math.floor(wallAt / GAUGE.cols);
      const wc = wallAt % GAUGE.cols;
      ctx.strokeStyle = flash > 0 ? rgba(mix(MAGENTA, [255, 255, 255], flash), 1) : rgba(MAGENTA, wall === 'select' ? 1 : 0.55);
      ctx.lineWidth = Math.max(2, p * (0.22 + 0.25 * flash));
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(1, (wr + 1) * p);
      ctx.lineTo(wc * p, (wr + 1) * p);
      ctx.lineTo(wc * p, wr * p);
      ctx.lineTo(sw - 1, wr * p);
      ctx.stroke();
    }
  });
  if (o <= 0) return null;
  const [lx, ly] = toScreen(g.label.x, g.label.y);
  const lh = g.label.h * px;
  const fs = Math.max(28, lh * 0.62);
  const lo = o * inSafe(lx, ly, fs * 0.58 * 28, lh); // 28 characters; fades when the camera reads another pane
  return (
    <OnTake>
      <div style={{ position: 'absolute', left: lx, top: ly, height: lh, display: 'flex', alignItems: 'center', fontFamily: font.sans, fontSize: fs, fontWeight: 600, color: color.muted, whiteSpace: 'nowrap', opacity: lo }}>
        one dot per connected client
      </div>
      <canvas ref={ref} width={Math.max(1, Math.round(sw))} height={Math.max(1, Math.round(sh))} style={{ position: 'absolute', left: sx, top: sy, width: sw, height: sh, opacity: o }} />
    </OnTake>
  );
};
