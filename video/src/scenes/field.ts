// The dot field runs under the whole video. This file says what it does at each moment: it is built from the
// scenes' cues, so a re-timed scene moves the field with it.
import { interpolate } from 'remotion';
import { scene } from '../data';
import type { FieldState, Wake } from '../kit/DotField';
import { cue, sceneFrom, sceneFrames } from '../kit/timing';

const s1 = scene('problem');
const s2 = scene('failure');
const s3 = scene('qnx');
const s4 = scene('result');
const s5 = scene('numbers');
const s6 = scene('close');

export const fieldCues = {
  dimsAt: sceneFrom(s1) + cue(s1, 'does not start'),
  wallAt: sceneFrom(s2) + cue(s2, 'on QNX select can watch'),
  groupsAt: sceneFrom(s3) + cue(s3, 'A process may register'),
  wake1: sceneFrom(s3) + cue(s3, 'when data arrives'),
  wake2: sceneFrom(s3) + cue(s3, 'so sockets share them'),
  wake3: sceneFrom(s3) + cue(s3, 'after each pulse'),
};

const end = (s: typeof s1) => sceneFrom(s) + sceneFrames(s);

// Three wake-ups, 300 ms each; the last group stays lit to the end of the scene (held more than 2.5 s).
export const wakes: Wake[] = [
  // the field is already waking in the first second: three connections send a pulse to the channel
  { index: 640, at: -6 },
  { index: 2120, at: 12 },
  { index: 1190, at: 30 },
  { index: 1234, at: fieldCues.wake1 },
  { index: 2210, at: fieldCues.wake2, group: true, until: fieldCues.wake3 + 6 },
  { index: 1503, at: fieldCues.wake3, group: true, until: end(s3) - 14 },
];

const ramp = (frame: number, pts: [number, number][]) => interpolate(frame, pts.map((p) => p[0]), pts.map((p) => p[1]), { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });

export function fieldState(frame: number): FieldState {
  const a2 = sceneFrom(s2);
  const a3 = sceneFrom(s3);
  const a4 = sceneFrom(s4);
  const a5 = sceneFrom(s5);
  const a6 = sceneFrom(s6);
  const dim = ramp(frame, [
    [0, 1],
    [fieldCues.dimsAt - 6, 1],
    [fieldCues.dimsAt + 18, 0.12],
    [a2 + 20, 0.4],
    [fieldCues.wallAt, 0.4],
    [fieldCues.wallAt + 24, 0.7],
    [a3, 0.7],
    [a3 + 20, 1],
    [end(s3) - 10, 1],
    [a4 + 24, 0.8],
    [a4 + 30 * 20, 0.45],
    [a5 + 24, 0.2],
    [a6 + 20, 0.3],
  ]);
  const wall = ramp(frame, [[fieldCues.wallAt, 0], [fieldCues.wallAt + 40, 1], [a3 - 6, 1], [a3 + 8, 0]]);
  const groups = ramp(frame, [[fieldCues.groupsAt, 0], [fieldCues.groupsAt + 24, 1], [end(s3), 1], [a4 + 14, 0]]);
  const lit = ramp(frame, [[a4, 0], [a4 + 30, 1], [a5 - 4, 1], [a5 + 30, 0.4], [a6 + 20, 0.2]]);
  const ring = ramp(frame, [[0, 0.6], [a3 - 10, 0.6], [a3 + 10, 1], [a4 - 6, 1], [a4 + 20, 0]]);
  return { dim, wall, groups, lit, ambient: frame < a2 ? 0.35 : 0.8, ring };
}
