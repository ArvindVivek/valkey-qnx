// Geometry shared by the scenes: where the dot field sits, the fixed label slots and the clip-scene frame.
// A label is only ever drawn in one of these slots, and two labels may not share a slot while both are
// visible (kit/rules.ts checks that when the scene module loads).
import type { FieldGeometry } from '../kit/DotField';
import type { Slot } from '../kit/rules';
import { band, space } from '../kit/theme';

export const FIELD = { x: space.margin, y: band.contentTop, w: 1760, h: band.contentBottom - band.contentTop };

export const fieldGeometry: FieldGeometry = {
  count: 3000,
  cols: 75,
  width: FIELD.w,
  height: FIELD.h,
  gridW: 1640,
  gx0: 0,
  groupCount: 256,
  wallAt: 256,
  channel: { x: 1698, y: FIELD.h / 2, r: 36 },
};

// Rows 80 px apart (56 px labels, 24 px gutters). x is the left edge; labels are as wide as their text.
export const SLOTS: Record<string, Slot> = {
  // scene 1: the two definitions and the verdict, one row each under the title
  s1a: { x: 80, y: 620, w: 1400 },
  s1b: { x: 80, y: 700, w: 1400 },
  s1c: { x: 80, y: 780, w: 1400 },
  // scene 3: one running caption row above the diagram
  s3: { x: 80, y: 616, w: 1700 },
  // clip scenes: the target caption (lower left) and the source line above it
  target: { x: 80, y: 844, w: 1120 },
  source: { x: 80, y: 796, w: 1760 },
};

/** Clip scenes keep their picture above y 790; the source line and the target caption sit under it. */
export const CLIP_BOTTOM = 790;
/** Full-width terminal in the failure and result scenes: nine whole 42 px lines (100 px of frame and padding). */
export const TERM = { top: 300, h: 100 + 9 * 42 };
