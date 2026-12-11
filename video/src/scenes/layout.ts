// Geometry shared by the graphic scenes: where the dot field sits and how it is split into buckets.
import type { FieldGeometry } from '../kit/DotField';
import { numbers } from '../data';
import { band, space } from '../kit/theme';

export const FIELD = { x: space.margin, y: band.contentTop, w: 1760, h: band.contentBottom - band.contentTop };

// 3,000 dots, one per idle connection of the take; 223 buckets with the default budget (docs/design.md, section 4).
export const fieldGeometry: FieldGeometry = {
  count: numbers.connections.shown,
  cols: 75,
  width: FIELD.w,
  height: FIELD.h,
  gridW: 1640,
  gx0: 0,
  groupCount: numbers.buckets.count,
  wallAt: numbers.maxclients.starts,
  channel: { x: 1698, y: FIELD.h / 2, r: 36 },
};

/** Graphic scenes keep labels in this row, under the field's lower edge and above the subtitle band. */
export const LABEL_Y = 812;
