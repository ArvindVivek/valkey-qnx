// The dot field runs under the whole video. This file says what it does at each moment: it is built from the
// scenes' cues, so a re-timed scene moves the field with it. In the take scenes the take covers it and only its
// edges show, dimmed; in the bucket scene it is the picture; under the charts it is a faint ground.
import { interpolate } from 'remotion';
import { scene } from '../data';
import type { FieldState, Wake } from '../kit/DotField';
import { cue, sceneFrom, sceneFrames } from '../kit/timing';
import type { SceneSpec } from '../kit/timing';

const b = scene('buckets');
const past = scene('past');
const ratios = scene('ratios');
const close = scene('close');
const end = (s: SceneSpec) => sceneFrom(s) + sceneFrames(s);

export const fieldCues = {
  pulseAt: sceneFrom(b) + cue(b, 'sends a pulse'),
  groupsAt: sceneFrom(b) + cue(b, 'share them in buckets'),
  oneAt: sceneFrom(b) + cue(b, 'a pulse asks'),
};

// One wake with no group (the pulse reaches the channel), then one that lights only its bucket to the scene end.
export const wakes: Wake[] = [
  { index: 1234, at: fieldCues.pulseAt },
  { index: 1513, at: fieldCues.oneAt, group: true, until: end(b) - 10 },
];

const ramp = (frame: number, pts: [number, number][]) => interpolate(frame, pts.map((p) => p[0]), pts.map((p) => p[1]), { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });

export function fieldState(frame: number): FieldState {
  const b0 = sceneFrom(b);
  const b1 = end(b);
  const dim = ramp(frame, [
    [0, 0.25],
    [b0 - 4, 0.25],
    [b0 + 20, 1],
    [b1 - 8, 1],
    [b1 + 16, 0.25],
    [sceneFrom(ratios) - 4, 0.25],
    [sceneFrom(ratios) + 20, 0.18],
    [sceneFrom(close), 0.18],
    [sceneFrom(close) + 40, 0.06],
  ]);
  const groups = ramp(frame, [[fieldCues.groupsAt, 0], [fieldCues.groupsAt + 24, 1], [b1, 1], [sceneFrom(past) + 10, 0]]);
  const ring = ramp(frame, [[b0, 0], [b0 + 20, 1], [b1 - 6, 1], [b1 + 14, 0]]);
  return { dim, wall: 0, groups, lit: 0, ambient: frame >= b0 && frame < b1 ? 0.8 : 0, ring };
}
