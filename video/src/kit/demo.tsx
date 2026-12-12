// The take: one continuous real screen recording of the product (footage/take.mp4, recorded by
// video/take/demo.sh), shown large in demo scenes with motion drawn over it. Ported from
// hackathon-kit/templates/video/motion/src/demo.tsx: colours and fonts from theme.ts, scene lengths from the
// voiced timeline (scripts/take.mjs fits footage/EDL.json and writes src/generated/take.json; never edit it).
// Usage in a scene (scene = its id in src/data.ts):
//   <DemoTake scene="demo">
//     <Camera auto />  <SpeedBadge />  <ClickRipple />
//     <Callout at="rec-done" text="3,988 samples in 4 s" />
//     <LatencyTimer from="rec-start" to="rec-done" />
//     <ArchPip steps={[{ id: 'host', label: 'Host CLI', at: 0 }, { id: 'agent', label: 'QNX agent', at: 'rec-start' }]} />
//   </DemoTake>
// <Camera> must be a direct child of <DemoTake>. Overlays work in take pixels and follow the camera.
// `fit` instead of `scene` plays a fit computed elsewhere (TakeTest does this).
import React, { createContext, useContext, useMemo } from 'react';
import { AbsoluteFill, Freeze, interpolate, OffthreadVideo, Sequence, spring, staticFile, useCurrentFrame } from 'remotion';
import raw from '../generated/take.json';
import { resolveTime } from './edl';
import type { Edl, Fit, Piece, TakeEvent, TakeEvents } from './edl';
import { band, color, font, FPS, H, space, type, W } from './theme';

export const DEMO = raw as unknown as { events: TakeEvents | null; edl: Edl | null; fits: Record<string, Fit> };
/** True when the scene with this id has footage from the take (an EDL entry that fit). */
export const hasTake = (id: string) => !!DEMO.events && !!DEMO.fits[id]?.ok;

const SAFE_BOTTOM = H - 150; // the bottom 150 px belong to the subtitles
const FONT = font.sans;
const ACCENT = color.accent;
const ACCENT_RGB = '94,240,176';
const INK = 'rgba(4,20,13,0.93)';
const DONE = 'rgba(16,86,60,0.95)';
const SPRING = { damping: 200, stiffness: 110 }; // soft, no overshoot
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
/**
 * Opacity for overlay text anchored to the take, which the camera can carry toward the frame's edge: 1 while the
 * rectangle is 40 px or more inside the side margins and the content band, 0 once any part of it is outside, so a
 * label never sits half off screen or in the header while the camera reads another pane.
 */
export const inSafe = (l: number, t: number, w: number, h: number) => {
  const over = Math.max(space.margin - l, l + w - (W - space.margin), band.contentTop - t, t + h - band.contentBottom);
  return clamp(-over / 40, 0, 1);
};
// A window shorter than two ramps (a sped wait can play for a fraction of a second) gets shorter ramps, so the
// input range stays strictly increasing.
const fade = (t: number, start: number, end: number, ramp = 0.25) => {
  if (!(end > start)) return 0;
  const r = Math.min(ramp, (end - start) / 3);
  return interpolate(t, [start, start + r, end - r, end], [0, 1, 1, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
};

type Rect = { x: number; y: number; w: number; h: number };
type Cam = { cx: number; cy: number; s: number };
export type FrameKind = 'window' | 'browser' | 'phone' | 'none';

// ---------- layout: the take sits large, centred, from the top edge down to the subtitle band ----------
// The take's own tmux status line names the product, so take scenes carry no header band above it.
const RIM = 3; // window frame
const BAR = 46; // browser title bar
const BEZEL = 16; // phone bezel
const TOP = 0;
const TAKE_H = H - 150 - TOP - 2 * RIM; // 924 px: over 85% of the frame height, clear of the bottom 150 px
function layout(kind: FrameKind, tw: number, th: number): { outer: Rect; area: Rect } {
  const ar = tw / th;
  if (kind === 'window' || kind === 'none') {
    let h = TAKE_H;
    let w = h * ar;
    if (w > W - 80) [w, h] = [W - 80, (W - 80) / ar];
    const area = { x: (W - w) / 2, y: TOP + RIM, w, h };
    const outer = kind === 'none' ? area : { x: area.x - RIM, y: area.y - RIM, w: w + 2 * RIM, h: h + 2 * RIM };
    return { outer, area };
  }
  if (kind === 'browser') {
    let h = TAKE_H;
    let w = h * ar;
    if (w > W - 80) [w, h] = [W - 80, (W - 80) / ar];
    const outer = { x: (W - w) / 2, y: TOP, w, h: h + BAR };
    return { outer, area: { x: outer.x, y: outer.y + BAR, w, h } };
  }
  const h = 920 - 2 * BEZEL; // phone: 85% of the frame height
  const w = h * ar;
  const outer = { x: (W - w) / 2 - BEZEL, y: (H - 920) / 2, w: w + 2 * BEZEL, h: 920 };
  return { outer, area: { x: outer.x + BEZEL, y: outer.y + BEZEL, w, h } };
}

// ---------- take time <-> scene time ----------
function takeAt(pieces: Piece[], sec: number): { take: number; rate: number } {
  for (const p of pieces) if (sec < p.sceneTo) return { take: p.takeFrom + Math.max(0, sec - p.sceneFrom) * p.rate, rate: p.rate };
  const last = pieces[pieces.length - 1];
  return { take: last ? last.takeTo : 0, rate: 0 }; // the hold at the end
}
function sceneOf(pieces: Piece[], t: number): number | null {
  for (const p of pieces) if (p.rate > 0 && t >= p.takeFrom - 1e-6 && t <= p.takeTo + 1e-6) return p.sceneFrom + (t - p.takeFrom) / p.rate;
  return null;
}

// ---------- camera ----------
/**
 * A zoom at a take time or mark. `box` (take pixels) overrides the mark's box; with neither it zooms the centre.
 * `hold` is in scene seconds; `until` (a take time or mark) holds it until that moment of the take instead.
 */
export type Zoom = { at: number | string; box?: [number, number, number, number]; scale?: number; hold?: number; until?: number | string };
export type CameraProps = { auto?: boolean; zooms?: Zoom[] };
/** Zoom and pan on the take. Renders nothing itself: <DemoTake> reads its props (keep it a direct child). */
export const Camera: React.FC<CameraProps> = () => null;

// scene seconds; fx/fy is the target's own centre before clamping to the take's edges (it picks the focused pane)
type CamKey = { at: number; fx?: number; fy?: number } & Cam;
const ZOOM = 1.6;
const MIN_HOLD = 2.5; // owner rule: a zoom holds at least 2.5 s once it has settled
const SETTLE = 0.8; // about how long the spring takes to arrive
const LEAD = 0.35; // start moving a little before the action

function clampCam(c: Cam, tw: number, th: number): Cam {
  const s = Math.max(1, c.s);
  const hw = tw / (2 * s);
  const hh = th / (2 * s);
  return { s, cx: clamp(c.cx, hw, tw - hw), cy: clamp(c.cy, hh, th - hh) };
}
function boxScale(w: number, h: number, ev: TakeEvents, max = 2.2) {
  return clamp(Math.min((0.8 * ev.width) / Math.max(1, w), (0.75 * ev.height) / Math.max(1, h)), 1.15, max);
}

function cameraKeys(props: CameraProps | null, pieces: Piece[], ev: TakeEvents): CamKey[] {
  const full: Cam = { cx: ev.width / 2, cy: ev.height / 2, s: 1 };
  if (!props) return [{ at: 0, ...full }];
  type Target = { t: number; last: number; cam: Cam; hold: number };
  const targets: Target[] = [];
  if (props.zooms?.length) {
    for (const z of props.zooms) {
      const t = sceneOf(pieces, resolveTime(z.at, ev));
      if (t === null) continue;
      const mark = typeof z.at === 'string' ? ev.events.find((e) => e.kind === 'mark' && e.id === z.at) : undefined;
      const box = z.box ?? (mark?.kind === 'mark' ? mark.box : undefined);
      const cam = box ? { cx: box[0] + box[2] / 2, cy: box[1] + box[3] / 2, s: z.scale ?? boxScale(box[2], box[3], ev) } : { cx: full.cx, cy: full.cy, s: z.scale ?? ZOOM };
      const until = z.until === undefined ? null : sceneOf(pieces, resolveTime(z.until, ev));
      const hold = until !== null ? until - Math.max(0, t - LEAD) - SETTLE : z.hold ?? MIN_HOLD;
      targets.push({ t, last: t, cam, hold: Math.max(MIN_HOLD, hold) });
    }
  } else if (props.auto) {
    let typing: Target | null = null;
    for (const e of ev.events) {
      const t = sceneOf(pieces, e.t);
      if (t === null) continue;
      if (e.kind === 'key') {
        const cam = { cx: e.x + e.w / 2, cy: e.y + e.h / 2, s: boxScale(e.w, e.h, ev, ZOOM) };
        if (typing && t - typing.last < 1.5 && Math.abs(typing.cam.cy - cam.cy) < 4) typing.last = t;
        else targets.push((typing = { t, last: t, cam, hold: MIN_HOLD }));
        continue;
      }
      if (e.kind === 'click') targets.push({ t, last: t, cam: { cx: e.x, cy: e.y, s: ZOOM }, hold: MIN_HOLD });
      if (e.kind === 'mark' && e.box) targets.push({ t, last: t, cam: { cx: e.box[0] + e.box[2] / 2, cy: e.box[1] + e.box[3] / 2, s: boxScale(e.box[2], e.box[3], ev) }, hold: MIN_HOLD });
    }
  }
  targets.sort((a, b) => a.t - b.t);
  // Nearby targets share one zoom: the camera pans between them instead of zooming out and back in.
  const keys: CamKey[] = [{ at: 0, ...full }];
  let end = -Infinity;
  for (const tg of targets) {
    const at = Math.max(0, tg.t - LEAD);
    const cam = clampCam(tg.cam, ev.width, ev.height);
    if (at > end + SETTLE) {
      if (keys.length > 1) keys.push({ at: end, ...full });
    } else if (keys.length > 1 && keys[keys.length - 1].at >= at) {
      continue; // same moment as the last key: keep the first
    }
    keys.push({ at, ...cam, fx: tg.cam.cx, fy: tg.cam.cy });
    end = Math.max(end, at + SETTLE + tg.hold, tg.last + 1.6);
  }
  if (keys.length > 1) keys.push({ at: end, ...full });
  return keys;
}

function camAt(keys: CamKey[], frame: number, tw: number, th: number): Cam {
  let from: Cam = keys[0];
  let to: Cam = keys[0];
  let t0 = 0;
  const mix = (a: Cam, b: Cam, p: number): Cam => ({ cx: a.cx + (b.cx - a.cx) * p, cy: a.cy + (b.cy - a.cy) * p, s: a.s * Math.pow(b.s / a.s, p) });
  const prog = (f: number) => spring({ frame: f, fps: FPS, config: SPRING });
  for (let k = 1; k < keys.length && keys[k].at * FPS <= frame; k++) {
    from = mix(from, to, prog(keys[k].at * FPS - t0));
    to = keys[k];
    t0 = keys[k].at * FPS;
  }
  return clampCam(mix(from, to, prog(frame - t0)), tw, th);
}

/** The zoom that is in effect or easing out at this frame (the last key above 1x that has started), or null. */
function focusKey(keys: CamKey[], frame: number): CamKey | null {
  let k: CamKey | null = null;
  for (const c of keys) if (c.at * FPS <= frame && c.s > 1.001) k = c;
  return k;
}

/** Take panes, from the marks pane-a, pane-b, ...: the box of the pane holding (x, y), grown up by one line to keep
 * the pane's title row, or null when the take has no pane marks there. */
function paneAt(ev: TakeEvents, x: number, y: number): [number, number, number, number] | null {
  for (const e of ev.events) {
    if (e.kind !== 'mark' || !/^pane-/.test(e.id) || !e.box) continue;
    const [bx, by, bw, bh] = e.box;
    if (x >= bx && x <= bx + bw && y >= by && y <= by + bh) {
      const line = 47;
      return [bx, Math.max(0, by - line), bw, bh + Math.min(line, by)];
    }
  }
  return null;
}
const FOCUS_DIM = 0.78; // how far the panes beside a zoomed pane are darkened

// ---------- context ----------
type TakeCtx = {
  takeTime: number;
  rate: number;
  toScreen: (x: number, y: number) => [number, number];
  events: TakeEvents;
  sceneTime: number;
  /** Scene seconds when the take reached take time t, or null when that moment is not in this scene. */
  sceneOf: (t: number) => number | null;
  area: Rect;
  outer: Rect;
  cam: Cam;
  /** Screen pixels per take pixel at the current zoom. */
  px: number;
  pieces: Piece[];
};
const Ctx = createContext<TakeCtx | null>(null);
export function useTake(): TakeCtx {
  const c = useContext(Ctx);
  if (!c) throw new Error('useTake() must be used inside <DemoTake>');
  return c;
}

// ---------- DemoTake ----------
export const DemoTake: React.FC<{ scene?: string; fit?: Fit; frame?: FrameKind; children?: React.ReactNode }> = ({ scene, fit: fitProp, frame: kindProp, children }) => {
  const f = useCurrentFrame();
  const ev = DEMO.events;
  const fit = fitProp ?? (scene ? DEMO.fits[scene] : undefined);
  const camProps = useMemo(() => {
    const el = React.Children.toArray(children).find((c) => React.isValidElement(c) && c.type === Camera);
    return el ? ((el as React.ReactElement<CameraProps>).props ?? {}) : null;
  }, [children]);
  const keys = useMemo(() => (ev && fit?.ok ? cameraKeys(camProps, fit.pieces, ev) : []), [camProps, ev, fit]);
  if (!ev || !fit?.ok) return null;
  const kind: FrameKind = kindProp ?? (ev.height > ev.width ? 'phone' : 'window');
  const { outer, area } = layout(kind, ev.width, ev.height);
  const sceneTime = f / FPS;
  const { take, rate } = takeAt(fit.pieces, sceneTime);
  const cam = camAt(keys, f, ev.width, ev.height);
  // A zoom on one pane dims the slivers of its neighbours that stay in frame, in step with the zoom itself.
  const fk = focusKey(keys, f);
  const focus = fk ? paneAt(ev, fk.fx ?? fk.cx, fk.fy ?? fk.cy) : null;
  const dim = focus ? FOCUS_DIM * clamp((cam.s - 1) / 0.35, 0, 1) : 0;
  const k = area.w / ev.width;
  const px = k * cam.s;
  const toScreen = (x: number, y: number): [number, number] => [area.x + area.w / 2 + (x - cam.cx) * px, area.y + area.h / 2 + (y - cam.cy) * px];
  const value: TakeCtx = { takeTime: take, rate, toScreen, events: ev, sceneTime, sceneOf: (t) => sceneOf(fit.pieces, t), area, outer, cam, px, pieces: fit.pieces };
  const src = staticFile(`footage/${ev.take}`);
  const last = fit.pieces[fit.pieces.length - 1];
  const holdFrom = Math.round(last.sceneTo * FPS);
  // A hold piece (rate 0, from a sync point) freezes on the frame just before its take time, as the end hold does.
  const video = (p: Piece) =>
    p.rate > 0 ? (
      <OffthreadVideo src={src} trimBefore={Math.round(p.takeFrom * FPS)} playbackRate={p.rate} muted={!p.audio} style={{ width: '100%', height: '100%', display: 'block' }} />
    ) : (
      <Freeze frame={0}>
        <OffthreadVideo src={src} trimBefore={Math.max(0, Math.round(p.takeFrom * FPS) - 1)} muted style={{ width: '100%', height: '100%', display: 'block' }} />
      </Freeze>
    );
  const radius = kind === 'phone' ? 46 : kind === 'browser' ? '0 0 12px 12px' : kind === 'window' ? 10 : 8;
  return (
    <Ctx.Provider value={value}>
      <AbsoluteFill>
        <DeviceFrame kind={kind} outer={outer} />
        <div style={{ position: 'absolute', left: area.x, top: area.y, width: area.w, height: area.h, overflow: 'hidden', background: '#000', borderRadius: radius }}>
          <div style={{ position: 'absolute', left: area.w / 2 - cam.cx * px, top: area.h / 2 - cam.cy * px, width: ev.width * px, height: ev.height * px }}>
            {fit.pieces.map((p, n) => {
              const from = Math.round(p.sceneFrom * FPS);
              const dur = Math.round(p.sceneTo * FPS) - from;
              return dur > 0 ? (
                <Sequence key={n} from={from} durationInFrames={dur} layout="none">
                  {video(p)}
                </Sequence>
              ) : null;
            })}
            {fit.holdSeconds > 0 ? (
              <Sequence from={holdFrom} layout="none">
                <Freeze frame={0}>
                  <OffthreadVideo src={src} trimBefore={Math.max(0, Math.round(last.takeTo * FPS) - 1)} muted style={{ width: '100%', height: '100%', display: 'block' }} />
                </Freeze>
              </Sequence>
            ) : null}
            {focus && dim > 0.001
              ? (() => {
                  const [fx, fy, fw, fh] = focus.map((v) => v * px);
                  const W2 = ev.width * px;
                  const H2 = ev.height * px;
                  const shade: React.CSSProperties = { position: 'absolute', background: `rgba(0,0,0,${dim.toFixed(3)})` };
                  return (
                    <>
                      <div style={{ ...shade, left: 0, top: 0, width: W2, height: fy }} />
                      <div style={{ ...shade, left: 0, top: fy + fh, width: W2, height: Math.max(0, H2 - fy - fh) }} />
                      <div style={{ ...shade, left: 0, top: fy, width: fx, height: fh }} />
                      <div style={{ ...shade, left: fx + fw, top: fy, width: Math.max(0, W2 - fx - fw), height: fh }} />
                    </>
                  );
                })()
              : null}
          </div>
        </div>
        {children}
      </AbsoluteFill>
    </Ctx.Provider>
  );
};

/** A thin neutral frame: no window buttons, no logos. */
const DeviceFrame: React.FC<{ kind: FrameKind; outer: Rect }> = ({ kind, outer }) => {
  if (kind === 'none') return null;
  const box: React.CSSProperties = { position: 'absolute', left: outer.x, top: outer.y, width: outer.w, height: outer.h, boxSizing: 'border-box' };
  if (kind === 'phone') return <div style={{ ...box, borderRadius: 62, background: '#05060c', boxShadow: '0 30px 80px rgba(0,0,0,0.45), inset 0 0 0 2px #2a2e44' }} />;
  if (kind === 'window') return <div style={{ ...box, borderRadius: 13, background: color.line, boxShadow: '0 28px 70px rgba(0,0,0,0.55)' }} />;
  return (
    <div style={{ ...box, borderRadius: 12, background: color.panelHi, boxShadow: '0 28px 70px rgba(0,0,0,0.55)', border: `1px solid ${color.line}` }}>
      <div style={{ height: BAR, display: 'flex', alignItems: 'center', padding: '0 18px' }}>
        <div style={{ flex: 1, maxWidth: 560, height: 26, borderRadius: 13, background: color.panel }} />
      </div>
    </div>
  );
};

/** Clips overlays that live on the take (cursor, ripples) to the visible take area. */
export const OnTake: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { area } = useTake();
  return (
    <div style={{ position: 'absolute', left: area.x, top: area.y, width: area.w, height: area.h, overflow: 'hidden' }}>
      <div style={{ position: 'absolute', left: -area.x, top: -area.y, width: W, height: H }}>{children}</div>
    </div>
  );
};

// ---------- cursor, clicks, typing ----------
const smooth = (p: number) => p * p * (3 - 2 * p);

/** A clean vector arrow that follows the recorded pointer (browser stretches; a terminal take has no pointer). */
export const Cursor: React.FC = () => {
  const { takeTime, toScreen, events, cam } = useTake();
  const pts = useMemo(() => events.events.filter((e): e is Extract<TakeEvent, { kind: 'move' | 'click' }> => e.kind === 'move' || e.kind === 'click'), [events]);
  if (pts.length === 0 || takeTime < pts[0].t - 0.2) return null;
  let i = 0;
  while (i + 1 < pts.length && pts[i + 1].t <= takeTime) i++;
  const a = pts[i];
  const b = pts[i + 1];
  let x = a.x;
  let y = a.y;
  // Events arrive ~30 a second while the pointer moves; a longer gap means it was resting.
  if (b && b.t - a.t < 0.25) {
    const p = smooth(clamp((takeTime - a.t) / (b.t - a.t), 0, 1));
    x = a.x + (b.x - a.x) * p;
    y = a.y + (b.y - a.y) * p;
  }
  const lastClick = [...pts.slice(0, i + 1)].reverse().find((e) => e.kind === 'click');
  const press = lastClick && takeTime - lastClick.t < 0.18 ? 0.86 : 1;
  const [sx, sy] = toScreen(x, y);
  const size = 34 * Math.sqrt(cam.s) * press;
  return (
    <OnTake>
      <svg width={size} height={size * 1.4} viewBox="0 0 20 28" style={{ position: 'absolute', left: sx - size * 0.08, top: sy - size * 0.05, filter: 'drop-shadow(0 3px 6px rgba(0,0,0,0.35))', overflow: 'visible' }}>
        <path d="M1.5 1.5 L1.5 22 L6.8 17.2 L10.6 26 L14 24.5 L10.3 15.9 L17.5 15.9 Z" fill="#11131f" stroke="#fff" strokeWidth={1.6} strokeLinejoin="round" />
      </svg>
    </OnTake>
  );
};

/** An expanding ring at every click, plus a soft focus ring on the line while it is typed. */
export const ClickRipple: React.FC = () => {
  const { sceneTime, sceneOf: so, toScreen, events, cam, px } = useTake();
  const spans = useMemo(() => {
    const out: { t0: number; t1: number; box: [number, number, number, number] }[] = [];
    for (const e of events.events) {
      if (e.kind !== 'key') continue;
      const prev = out[out.length - 1];
      if (prev && e.t - prev.t1 < 1.5 && prev.box[1] === e.y && prev.box[0] === e.x) prev.t1 = e.t;
      else out.push({ t0: e.t, t1: e.t, box: [e.x, e.y, e.w, e.h] });
    }
    return out;
  }, [events]);
  const rings: React.ReactNode[] = [];
  events.events.forEach((e, n) => {
    if (e.kind !== 'click') return;
    const s = so(e.t);
    if (s === null) return;
    const age = sceneTime - s;
    if (age < 0 || age > 0.7) return;
    const p = age / 0.7;
    const r = (14 + 56 * (1 - (1 - p) ** 3)) * Math.sqrt(cam.s);
    const [x, y] = toScreen(e.x, e.y);
    rings.push(
      <div key={`c${n}`} style={{ position: 'absolute', left: x - r, top: y - r, width: 2 * r, height: 2 * r, borderRadius: '50%', border: `4px solid ${ACCENT}`, boxShadow: '0 0 0 2px rgba(255,255,255,0.85)', background: `rgba(${ACCENT_RGB},${0.25 * (1 - p)})`, opacity: 1 - p }} />,
    );
  });
  spans.forEach((sp, n) => {
    const s0 = so(sp.t0);
    const s1 = so(sp.t1) ?? s0;
    if (s0 === null || s1 === null) return;
    const o = fade(sceneTime, s0 - 0.1, s1 + 0.7, 0.2);
    if (o <= 0) return;
    const [x, y] = toScreen(sp.box[0], sp.box[1]);
    const pad = 6;
    rings.push(
      <div key={`k${n}`} style={{ position: 'absolute', left: x - pad, top: y, width: sp.box[2] * px + 2 * pad, height: sp.box[3] * px, boxSizing: 'border-box', borderRadius: 10, border: `3px solid ${ACCENT}`, boxShadow: `0 0 18px 4px rgba(${ACCENT_RGB},0.4)`, opacity: o }} />,
    );
  });
  return <OnTake>{rings}</OnTake>;
};

// ---------- labels ----------
/** Slot n of a stack in the margin right of the frame, or null when the take leaves no room there. */
function sideSlot(outer: Rect, n: number): Rect | null {
  const margin = W - (outer.x + outer.w);
  if (margin < 250) return null;
  const w = Math.min(280, margin - 36);
  return { x: outer.x + outer.w + (margin - w) / 2, y: outer.y + 10 + n * 150, w, h: 130 };
}
// The rim keeps the pill visible on the dark backdrop and on dark footage.
const pill: React.CSSProperties = { background: INK, color: color.ink, fontFamily: FONT, fontWeight: 650, borderRadius: 14, whiteSpace: 'nowrap', boxShadow: '0 8px 24px rgba(0,0,0,0.45), inset 0 0 0 2px rgba(255,255,255,0.16)' };

/** "N× speed" while the current piece plays faster than real time. Honesty rule: every sped-up stretch is labeled. */
/** `strip`: a compact badge right-aligned in the take's status line (as the target badge is); it is chrome there. */
export const SpeedBadge: React.FC<{ at?: { x: number; y: number }; strip?: { right: number; top: number; h: number } }> = ({ at, strip }) => {
  const { rate, area, outer, pieces, sceneTime } = useTake();
  if (!(rate > 1.05)) return null;
  const p = pieces.find((q) => sceneTime >= q.sceneFrom && sceneTime < q.sceneTo);
  const o = p ? fade(sceneTime, p.sceneFrom, p.sceneTo, 0.15) : 1;
  const label = rate < 2 ? rate.toFixed(1) : String(Math.round(rate));
  const slot = sideSlot(outer, 1);
  const place: React.CSSProperties = at ? { left: at.x, top: at.y } : slot ? { left: slot.x, top: slot.y, width: slot.w, boxSizing: 'border-box', justifyContent: 'center' } : { right: W - (area.x + area.w) + 18, top: area.y + 18 };
  if (strip) {
    return (
      <div data-audit="chrome" style={{ ...pill, position: 'absolute', right: strip.right, top: strip.top, height: strip.h, boxSizing: 'border-box', fontSize: 28, padding: '0 16px', display: 'flex', alignItems: 'center', gap: 8, opacity: o }}>
        <svg width={22} height={22} viewBox="0 0 24 24"><path d="M4 5l8 7-8 7V5zm8 0l8 7-8 7V5z" fill={ACCENT} /></svg>
        {label}× speed
      </div>
    );
  }
  return (
    <div style={{ ...pill, position: 'absolute', ...place, fontSize: 30, padding: '10px 18px', display: 'flex', alignItems: 'center', gap: 10, opacity: o }}>
      <svg width={26} height={26} viewBox="0 0 24 24"><path d="M4 5l8 7-8 7V5zm8 0l8 7-8 7V5z" fill={ACCENT} /></svg>
      {label}× speed
    </div>
  );
};

/** Real elapsed take time between two marks, ticking in take time so it stays true when the footage is sped up. */
/** `until` (optional): the timer fades out there, so it does not sit over lines the camera moves to later. */
export const LatencyTimer: React.FC<{ from: string; to: string; until?: string; label?: string; at?: { x: number; y: number } }> = ({ from, to, until, label = 'Real time', at }) => {
  const { takeTime, events, area, outer, sceneOf: so, sceneTime } = useTake();
  const t0 = resolveTime(from, events);
  const t1 = resolveTime(to, events);
  const start = so(t0);
  if (start === null || sceneTime < start - 0.2) return null;
  const done = takeTime >= t1;
  const v = clamp(takeTime - t0, 0, t1 - t0);
  const slot = sideSlot(outer, 0);
  const icon = (
    <svg width={28} height={28} viewBox="0 0 24 24" fill="none" stroke={done ? '#fff' : ACCENT} strokeWidth={2.2} strokeLinecap="round">
      {done ? <path d="M5 12.5l4.5 4.5L19 7.5" /> : (<><circle cx="12" cy="13" r="8" /><path d="M12 13V9M9.5 2.5h5" /></>)}
    </svg>
  );
  const end = until ? so(resolveTime(until, events)) ?? 1e9 : 1e9;
  const o = fade(sceneTime, start - 0.2, end, 0.2);
  if (o <= 0) return null;
  if (slot)
    // In the side margin: a card with the label over a large number, so it never covers the product.
    return (
      <div style={{ ...pill, position: 'absolute', left: slot.x, top: slot.y, width: slot.w, boxSizing: 'border-box', padding: '14px 18px', opacity: o, background: done ? DONE : INK, fontVariantNumeric: 'tabular-nums' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: type.small, fontWeight: 600, opacity: 0.85 }}>{icon}{label}</div>
        <div style={{ fontSize: 52, fontWeight: 750, marginTop: 4 }}>{v.toFixed(1)} s</div>
      </div>
    );
  return (
    <div style={{ ...pill, position: 'absolute', left: at ? at.x : area.x + 18, top: at ? at.y : area.y + 18, fontSize: 32, padding: '10px 20px', display: 'flex', alignItems: 'center', gap: 12, fontVariantNumeric: 'tabular-nums', opacity: o, background: done ? DONE : INK }}>
      {icon}
      {label} {v.toFixed(1)} s
    </div>
  );
};

/** A short label with a leader line to a box on the take. Dark pill, light text: readable on any footage. */
export const Callout: React.FC<{ at: number | string; text: string; box?: [number, number, number, number]; side?: 'top' | 'bottom' | 'right' | 'left'; hold?: number; tone?: 'accent' | 'accent2'; size?: number }> = ({ at, text, box: boxProp, side, hold = 2.4, tone = 'accent', size = 32 }) => {
  const TONE = tone === 'accent2' ? color.accent2 : ACCENT;
  const TONE_RGB = tone === 'accent2' ? '234,95,180' : ACCENT_RGB;
  const { events, sceneOf: so, sceneTime, toScreen, px, area } = useTake();
  const t = resolveTime(at, events);
  const mark = typeof at === 'string' ? events.events.find((e) => e.kind === 'mark' && e.id === at) : undefined;
  const box = boxProp ?? (mark?.kind === 'mark' ? mark.box : undefined);
  const start = so(t);
  if (start === null) return null;
  const end = start + Math.max(1.8, hold);
  const o = fade(sceneTime, start, end, 0.25);
  if (o <= 0) return null;
  const fontSize = size;
  const pw = text.length * fontSize * 0.54 + 44; // estimated pill width, for keeping it on screen
  const ph = fontSize * 1.25 + 24;
  if (!box) {
    return <div style={{ ...pill, position: 'absolute', left: area.x + area.w / 2 - pw / 2, top: area.y + 24, fontSize, padding: '12px 22px', opacity: o }}>{text}</div>;
  }
  const [bx, by] = toScreen(box[0], box[1]);
  const bw = box[2] * px;
  const bh = box[3] * px;
  const gap = 64;
  // 'right' and 'left': the pill sits level with the box, beside it, with a short horizontal leader (lines of text
  // above and below stay readable). It falls back to top or bottom when the stage has no room on that side.
  const sideOk = side === 'right' ? bx + bw + gap + pw < W - 20 : side === 'left' ? bx - gap - pw > 20 : true;
  let s = side === 'right' || side === 'left' ? (sideOk ? side : undefined) : side;
  s = s ?? (by - gap - ph > area.y ? 'top' : 'bottom');
  if (s === 'bottom' && by + bh + gap + ph > SAFE_BOTTOM - 10) s = 'top';
  const beside = s === 'right' || s === 'left';
  const py = beside ? by + bh / 2 - ph / 2 : s === 'top' ? Math.max(12, by - gap - ph) : by + bh + gap;
  const cx = s === 'right' ? bx + bw + gap + pw / 2 : s === 'left' ? bx - gap - pw / 2 : clamp(bx + bw / 2, 20 + pw / 2, W - 20 - pw / 2);
  const lx0 = s === 'right' ? cx - pw / 2 : s === 'left' ? cx + pw / 2 : cx;
  const ly0 = beside ? by + bh / 2 : s === 'top' ? py + ph : py;
  const ly1 = beside ? by + bh / 2 : s === 'top' ? by - 2 : by + bh + 2;
  const lx1 = s === 'right' ? bx + bw + 6 : s === 'left' ? bx - 6 : clamp(cx, bx + 12, bx + bw - 12);
  const grow = interpolate(sceneTime - start, [0, 0.35], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
  const shown = o * inSafe(cx - pw / 2, py, pw, ph);
  if (shown <= 0) return null;
  return (
    <AbsoluteFill style={{ opacity: shown }}>
      {/* The ring sits inside the marked row's own line box (border included), so it never strikes the row above or
          below; it is clipped to the take's frame like the take itself, so during a pan it never pokes past it. */}
      <div style={{ position: 'absolute', left: area.x, top: area.y, width: area.w, height: area.h, overflow: 'hidden' }}>
        <div style={{ position: 'absolute', left: bx - 6 - area.x, top: by - area.y, width: bw + 12, height: bh, boxSizing: 'border-box', borderRadius: 10, border: `3px solid ${TONE}`, boxShadow: `0 0 0 2px rgba(255,255,255,0.55), 0 0 24px rgba(${TONE_RGB},0.5)` }} />
      </div>
      <svg width={W} height={H} style={{ position: 'absolute', left: 0, top: 0 }}>
        <line x1={lx0} y1={ly0} x2={lx0 + (lx1 - lx0) * grow} y2={ly0 + (ly1 - ly0) * grow} stroke="#fff" strokeWidth={6} strokeLinecap="round" opacity={0.8} />
        <line x1={lx0} y1={ly0} x2={lx0 + (lx1 - lx0) * grow} y2={ly0 + (ly1 - ly0) * grow} stroke={TONE} strokeWidth={3} strokeLinecap="round" />
        <circle cx={lx1} cy={ly1} r={6 * grow} fill={TONE} stroke="#fff" strokeWidth={2} />
      </svg>
      <div style={{ ...pill, position: 'absolute', left: cx - pw / 2, top: py, width: pw, boxSizing: 'border-box', textAlign: 'center', fontSize, padding: '12px 22px' }}>{text}</div>
    </AbsoluteFill>
  );
};

// ---------- architecture picture-in-picture ----------
export type ArchStep = { id: string; label: string; at: number | string };
/**
 * A small diagram in the side margin (over the take's lower-left corner when there is no margin). The step
 * whose time most recently passed lights up; the others dim. Edges default to a chain in step order.
 */
export const ArchPip: React.FC<{ steps: ArchStep[]; edges?: [string, string][]; title?: string; corner?: 'top-left' | 'bottom-left' | 'top-right' | 'bottom-right' }> = ({ steps, edges, title = 'How it works', corner = 'bottom-right' }) => {
  const { takeTime, events, outer, area, sceneTime } = useTake();
  const times = steps.map((s) => resolveTime(s.at, events));
  let active = -1;
  times.forEach((t, i) => {
    if (t <= takeTime && (active < 0 || t >= times[active])) active = i;
  });
  const margin = outer.x;
  const inMargin = margin >= 270;
  const w = inMargin ? Math.min(260, margin - 36) : 300;
  const nodeH = 58;
  const gapY = 34;
  const top = 58; // room for the title
  const h = top + steps.length * nodeH + (steps.length - 1) * gapY + 18;
  const right = corner.endsWith('right');
  const bottom = corner.startsWith('bottom');
  const x = inMargin ? (margin - w) / 2 : right ? area.x + area.w - w - 18 : area.x + 18;
  // A top corner starts at the content band, clear of the target badge over the take's status line.
  const y = inMargin ? outer.y + 10 : bottom ? area.y + area.h - h - 18 : Math.max(area.y + 18, band.contentTop);
  const pos = (i: number) => ({ x: 14, y: top + i * (nodeH + gapY), w: w - 28, h: nodeH });
  const es = edges ?? steps.slice(1).map((s, i) => [steps[i].id, s.id] as [string, string]);
  const idx = (id: string) => steps.findIndex((s) => s.id === id);
  const flow = (sceneTime * 40) % 20;
  return (
    <div style={{ position: 'absolute', left: x, top: y, width: w, height: h, borderRadius: 16, background: INK, boxShadow: '0 12px 32px rgba(0,0,0,0.45), inset 0 0 0 2px rgba(255,255,255,0.12)', fontFamily: FONT, color: color.ink }}>
      <div style={{ position: 'absolute', left: 16, top: 12, fontSize: type.small, fontWeight: 600, color: color.muted }}>{title}</div>
      <svg width={w} height={h} style={{ position: 'absolute', left: 0, top: 0, overflow: 'visible' }}>
        {es.map(([a, b], n) => {
          const i = idx(a);
          const j = idx(b);
          if (i < 0 || j < 0) return null;
          const pa = pos(i);
          const pb = pos(j);
          const live = j === active; // the edge leading into the lit step flows
          const x0 = pa.x + pa.w / 2;
          const y0 = i < j ? pa.y + pa.h : pa.y;
          const y1 = i < j ? pb.y : pb.y + pb.h;
          const adjacent = Math.abs(i - j) === 1;
          const d = adjacent ? `M ${x0} ${y0} L ${x0} ${y1}` : `M ${pa.x + pa.w} ${pa.y + pa.h / 2} C ${w + 6} ${pa.y + pa.h / 2}, ${w + 6} ${pb.y + pb.h / 2}, ${pb.x + pb.w} ${pb.y + pb.h / 2}`;
          return <path key={n} d={d} fill="none" stroke={live ? ACCENT : 'rgba(255,255,255,0.35)'} strokeWidth={live ? 4 : 3} strokeDasharray={live ? '8 12' : undefined} strokeDashoffset={live ? -flow : 0} strokeLinecap="round" />;
        })}
      </svg>
      {steps.map((s, i) => {
        const p = pos(i);
        const on = i === active;
        return (
          <div key={s.id} style={{ position: 'absolute', left: p.x, top: p.y, width: p.w, height: p.h, borderRadius: 12, boxSizing: 'border-box', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: type.small, fontWeight: on ? 700 : 500, background: on ? ACCENT : 'rgba(255,255,255,0.06)', color: on ? color.accentInk : color.ink, border: on ? '2px solid #fff' : '2px solid rgba(255,255,255,0.22)', opacity: on ? 1 : 0.6, boxShadow: on ? `0 0 22px rgba(${ACCENT_RGB},0.7)` : 'none', whiteSpace: 'nowrap' }}>
            {s.label}
          </div>
        );
      })}
    </div>
  );
};
