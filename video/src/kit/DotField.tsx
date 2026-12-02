// DotField: a grid of dots (one per client connection) drawn on a canvas, with the motif of the Valkey video:
// a dot pulses, a small white packet flies to the channel ring on a 300 ms arc, the ring flashes.
// It can show a wall at a given dot, tint dots into groups, light the whole field, and dim itself.
// Everything is a pure function of the frame, so renders are repeatable.
import React, { useLayoutEffect, useRef } from 'react';
import { useCurrentFrame } from 'remotion';
import { clamp, color, easeInOut } from './theme';

export type Wake = {
  index: number;
  /** Frame at which the dot starts to brighten (6 frames); the packet then flies for 9 frames (300 ms). */
  at: number;
  /** After the packet lands, light this dot's whole group until `until`. */
  group?: boolean;
  until?: number;
  /** Draw the whole arc as a faint line (for a still image). */
  trail?: boolean;
};

/** What the field looks like at one frame. All values are 0 to 1. */
export type FieldState = { dim: number; wall: number; groups: number; lit: number; ambient: number; ring: number };

export type FieldGeometry = { count: number; cols: number; width: number; height: number; gridW: number; gx0: number; groupCount: number; wallAt: number; channel: { x: number; y: number; r: number } };

const hex = (h: string): [number, number, number] => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const MUTED = hex(color.muted);
const MINT = hex(color.accent);
const MINT2: [number, number, number] = [47, 159, 120];
const MAGENTA = hex(color.accent2);
const WHITE: [number, number, number] = [255, 255, 255];
const mix = (a: [number, number, number], b: [number, number, number], t: number): [number, number, number] => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const rgba = (c: [number, number, number], a: number) => `rgba(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])},${a.toFixed(3)})`;
const hash = (i: number) => {
  const x = Math.sin(i * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};

export const dotCenter = (g: FieldGeometry, i: number) => {
  const rows = Math.ceil(g.count / g.cols);
  const px = g.gridW / g.cols;
  const py = g.height / rows;
  return { x: g.gx0 + ((i % g.cols) + 0.5) * px, y: (Math.floor(i / g.cols) + 0.5) * py, px, py, rows };
};
export const groupOf = (g: FieldGeometry, i: number) => Math.floor((i * g.groupCount) / g.count);

export const DotField: React.FC<{ geometry: FieldGeometry; size?: number; state: (frame: number) => FieldState; wakes: Wake[]; /** Skip the fill-in sweep (for a still image). */ built?: boolean; style?: React.CSSProperties }> = ({ geometry: g, size = 6, state, wakes, built: prebuilt, style }) => {
  const frame = useCurrentFrame();
  const ref = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const cv = ref.current;
    const ctx = cv?.getContext('2d');
    if (!cv || !ctx) return;
    const st = state(frame);
    ctx.clearRect(0, 0, g.width, g.height);
    const { px, py, rows } = dotCenter(g, 0);
    // Which groups are lit by a wake right now.
    const litGroups = new Set<number>();
    for (const w of wakes) if (w.group && frame >= w.at + 15 && frame < (w.until ?? Infinity)) litGroups.add(groupOf(g, w.index));
    const wakeDots = new Map<number, number>();
    for (const w of wakes) if (frame >= w.at && frame < w.at + 12) wakeDots.set(w.index, Math.min(1, (frame - w.at) / 6, (w.at + 12 - frame) / 6));

    for (let i = 0; i < g.count; i++) {
      const col = i % g.cols;
      const row = Math.floor(i / g.cols);
      const built = prebuilt ? 1 : clamp((frame - (-40 + (row / rows) * 40 + (col / g.cols) * 14)) / 8, 0, 1);
      if (built <= 0) continue;
      let c = MUTED;
      let a = 1;
      if (st.wall > 0) {
        if (i >= g.wallAt) a = 1 + (0.12 - 1) * st.wall;
        else {
          c = mix(MUTED, MAGENTA, st.wall);
          a = 1;
        }
      }
      if (st.groups > 0) {
        const grp = groupOf(g, i);
        c = mix(c, grp % 2 ? MINT : MINT2, st.groups);
        a = a + (1 - a) * st.groups;
      }
      if (st.lit > 0) {
        c = mix(c, MINT, st.lit);
        a = a + (1 - a) * st.lit;
      }
      a *= st.dim;
      let glow = false;
      let r = (size / 2) * (0.5 + 0.5 * built);
      a *= built;
      if (st.ambient > 0) {
        const period = 240;
        const ph = (frame + hash(i) * period) % period;
        if (ph < 6) {
          const k = (1 - ph / 6) * st.ambient;
          c = mix(c, WHITE, k);
          a = Math.max(a, 0.9 * k * Math.max(st.dim, 0.5));
          r *= 1 + 0.5 * k;
        }
      }
      if (litGroups.size && !litGroups.has(groupOf(g, i))) a *= 0.28;
      if (litGroups.size && litGroups.has(groupOf(g, i))) {
        c = MINT;
        a = 1;
        r = size * 1.05;
        glow = true;
      }
      const wk = wakeDots.get(i);
      if (wk) {
        c = WHITE;
        a = 1;
        r = (size / 2) * (1 + 1.6 * wk);
      }
      ctx.fillStyle = rgba(c, clamp(a, 0, 1));
      if (glow) {
        ctx.shadowColor = color.accent;
        ctx.shadowBlur = 14;
      }
      ctx.beginPath();
      ctx.arc(g.gx0 + (col + 0.5) * px, (row + 0.5) * py, r, 0, Math.PI * 2);
      ctx.fill();
      if (glow) ctx.shadowBlur = 0;
    }

    // The wall: a stair-step line between dot wallAt-1 and dot wallAt, drawn left to right.
    if (st.wall > 0) {
      const wr = Math.floor(g.wallAt / g.cols);
      const wc = g.wallAt % g.cols;
      const xs = g.gx0 + wc * px;
      const pts: [number, number][] = [[g.gx0 - 10, (wr + 1) * py], [xs, (wr + 1) * py], [xs, wr * py], [g.gx0 + g.gridW + 10, wr * py]];
      const lens = pts.slice(1).map((p, k) => Math.hypot(p[0] - pts[k][0], p[1] - pts[k][1]));
      let left = lens.reduce((s, v) => s + v, 0) * st.wall;
      ctx.strokeStyle = color.accent2;
      ctx.lineWidth = 4;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(pts[0][0], pts[0][1]);
      for (let k = 0; k < lens.length && left > 0; k++) {
        const f = Math.min(1, left / lens[k]);
        ctx.lineTo(pts[k][0] + (pts[k + 1][0] - pts[k][0]) * f, pts[k][1] + (pts[k + 1][1] - pts[k][1]) * f);
        left -= lens[k];
      }
      ctx.stroke();
    }

    // The channel ring, its flashes, and the packets that fly to it.
    const ch = g.channel;
    let flash = 0;
    for (const w of wakes) {
      const t0 = w.at + 6;
      if (w.trail) {
        const s0 = dotCenter(g, w.index);
        ctx.strokeStyle = 'rgba(255,255,255,0.55)';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(s0.x, s0.y);
        ctx.quadraticCurveTo((s0.x + ch.x) / 2, Math.min(s0.y, ch.y) - 110, ch.x, ch.y);
        ctx.stroke();
      }
      if (frame >= t0 - 2 && frame <= t0 + 20) {
        // The arc the pulse flies on stays visible while it flies and fades out after it lands.
        const s0 = dotCenter(g, w.index);
        const fadeA = frame <= t0 + 9 ? 1 : 1 - (frame - t0 - 9) / 11;
        ctx.strokeStyle = `rgba(255,255,255,${(0.7 * fadeA).toFixed(3)})`;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(s0.x, s0.y);
        ctx.quadraticCurveTo((s0.x + ch.x) / 2, Math.min(s0.y, ch.y) - 110, ch.x, ch.y);
        ctx.stroke();
      }
      if (frame >= t0 && frame <= t0 + 9) {
        const p = easeInOut((frame - t0) / 9);
        const s = dotCenter(g, w.index);
        const cx = (s.x + ch.x) / 2;
        const cy = Math.min(s.y, ch.y) - 110;
        const x = (1 - p) * (1 - p) * s.x + 2 * (1 - p) * p * cx + p * p * ch.x;
        const y = (1 - p) * (1 - p) * s.y + 2 * (1 - p) * p * cy + p * p * ch.y;
        ctx.shadowColor = '#ffffff';
        ctx.shadowBlur = 20;
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(x, y, 7, 0, Math.PI * 2);
        ctx.fill();
        ctx.shadowBlur = 0;
      }
      if (frame >= t0 + 9 && frame < t0 + 21) flash = Math.max(flash, 1 - (frame - t0 - 9) / 12);
    }
    const ringA = Math.max(st.ring, flash);
    ctx.lineWidth = 4 + 6 * flash;
    ctx.strokeStyle = rgba(mix(MINT, WHITE, flash), Math.min(1, (0.25 + 0.75 * ringA) * Math.max(st.ring, flash)));
    ctx.beginPath();
    ctx.arc(ch.x, ch.y, ch.r + 6 * flash, 0, Math.PI * 2);
    ctx.stroke();
    if (flash > 0) {
      ctx.lineWidth = 3;
      ctx.strokeStyle = rgba(WHITE, 0.6 * flash);
      ctx.beginPath();
      ctx.arc(ch.x, ch.y, ch.r + 10 + 26 * (1 - flash), 0, Math.PI * 2);
      ctx.stroke();
    }
  });
  return <canvas ref={ref} width={g.width} height={g.height} style={{ position: 'absolute', left: 0, top: 0, ...style }} />;
};
