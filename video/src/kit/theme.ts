// One place for the look: colors, type scale, spacing and motion. Entries share this file unchanged.
import { Easing, interpolate } from 'remotion';

export const FPS = 30;
export const W = 1920;
export const H = 1080;

export const color = {
  bg: '#07130f',
  panel: '#0e1f19',
  panelHi: '#143027',
  line: '#2a4a3f',
  ink: '#ecf6f1',
  muted: '#99b3a8',
  faint: '#84a194',
  accent: '#5ef0b0', // mint: ionotify / the qnx loop
  accentInk: '#04140d',
  accent2: '#ea5fb4', // magenta: select
  wait: '#ea5fb4', // kit components call the second accent "wait"
  pass: '#5ef0b0',
  fail: '#ff7a66',
  white: '#ffffff',
};

export const font = {
  sans: 'Inter, system-ui, sans-serif',
  title: 'Manrope, Inter, system-ui, sans-serif',
  mono: '"Fira Code", ui-monospace, Menlo, Consolas, monospace',
};

// The motif as three numbers (frames): how long things take to enter, to move, and to stay.
export const motion = { enter: 14, move: 9, hold: 54 };

// Nothing on screen goes below `small`.
export const type = { small: 28, body: 34, lead: 44, title: 68, hero: 132 };

export const space = { margin: 80, gap: 28, radius: 18 };

// Layout bands: header, content, captions.
export const band = {
  headerY: 30,
  headerH: 60,
  contentTop: 116,
  contentBottom: 900,
  captionTop: 916,
  captionBottom: 1056,
};
export const contentH = band.contentBottom - band.contentTop;
export const contentW = W - 2 * space.margin;

export const brand = {
  // Official art supplied by the owner lives in video/assets/brand/ and is copied to public/brand/ by prep.
  qnxLogo: 'qnx-logo.png',
  // The file is a 460 px square with transparent padding; this is the box the wordmark occupies.
  qnxLogoBox: { size: 460, x: 8, y: 153, w: 444, h: 154 },
};

export const easeOut = Easing.out(Easing.cubic);
export const easeInOut = Easing.inOut(Easing.cubic);
/** Bars and cards land with a small overshoot (never used on a printed number). */
export const easeLand = Easing.out(Easing.back(1.2));

/** 0 to 1 over `dur` frames starting at `start`, ease-out. */
export const tw = (frame: number, start: number, dur = 16, easing: (n: number) => number = easeOut) =>
  interpolate(frame, [start, start + dur], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing });

/** Visible between `from` and `to`, fading over `d` frames at each end. */
export const fade = (frame: number, from: number, to: number, d = 12) => Math.min(tw(frame, from, d), 1 - tw(frame, to - d, d));

/** Like tw, with the landing overshoot. */
export const twLand = (frame: number, start: number, dur = 14) => tw(frame, start, dur, easeLand);

export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
export const sec = (s: number) => Math.round(s * FPS);
