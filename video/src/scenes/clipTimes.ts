// Recording time of the event that first (or nth) prints `text` in a clip; used to build a scene's timeMap.
import type { ClipData } from '../kit/Terminal';

export function tOf(clip: ClipData, text: string, nth = 0): number {
  let seen = 0;
  for (const e of clip.events) for (const k of Object.keys(e.set)) if (e.set[k].map((r) => r.t).join('').includes(text) && seen++ === nth) return e.t;
  throw new Error(`clip ${clip.id}: "${text}" (occurrence ${nth}) not found`);
}

/** Keep only the pairs that keep both axes increasing (a cue that arrives too early is dropped, not reordered). */
export function monotone(pairs: [number, number][]): [number, number][] {
  return pairs.reduce<[number, number][]>((acc, p) => (acc.length && (p[0] <= acc[acc.length - 1][0] || p[1] < acc[acc.length - 1][1]) ? acc : [...acc, p]), []);
}
