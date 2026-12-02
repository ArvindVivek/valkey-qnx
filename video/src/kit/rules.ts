// The timing and placement rules of docs/13-video-designs.md, as checks that stop the render with a message.
// A scene calls these at module load, so a violation is found before the first frame is drawn.
import { FPS } from './theme';

export const MIN_HOLD = { label: 1.8, zoom: 2.5, counter: 1.0 } as const; // seconds

export type Slot = { x: number; y: number; w: number };
export type LabelUse = { id: string; slot: string; from: number; to: number };

/** A thing that appears for [from, to) frames must stay at least `minSec` seconds. */
export function assertHold(what: string, from: number, to: number, minSec: number) {
  if (to - from < Math.round(minSec * FPS)) throw new Error(`rule: ${what} stays ${((to - from) / FPS).toFixed(2)} s, the minimum is ${minSec} s`);
}

/** Labels: each holds at least 1.8 s and two may not share a slot while both are visible. */
export function checkLabels(scene: string, slots: Record<string, Slot>, labels: LabelUse[]) {
  for (const l of labels) {
    if (!slots[l.slot]) throw new Error(`rule: label "${l.id}" in ${scene} uses the unknown slot "${l.slot}"`);
    assertHold(`label "${l.id}" in ${scene}`, l.from, l.to, MIN_HOLD.label);
  }
  for (let i = 0; i < labels.length; i++)
    for (let j = i + 1; j < labels.length; j++) {
      const a = labels[i];
      const b = labels[j];
      if (a.slot === b.slot && a.from < b.to && b.from < a.to) throw new Error(`rule: labels "${a.id}" and "${b.id}" in ${scene} share slot ${a.slot} at the same time`);
    }
}

/** A counter must finish at least 1.0 s before the card holding it leaves. */
export function checkCounter(what: string, start: number, dur: number, leaves: number) {
  assertHold(`counter ${what} (finish to leave)`, start + dur, leaves, MIN_HOLD.counter);
}

/** Camera moves of a terminal: each destination is held at least 2.5 s before the next move starts. */
export function checkCamera(clip: string, cams: { at: number; ease?: number }[], defaultEase = 20) {
  const s = [...cams].sort((a, b) => a.at - b.at);
  for (let i = 1; i + 1 < s.length; i++) assertHold(`camera of ${clip} at its keyframe ${i}`, s[i].at + (s[i].ease ?? defaultEase), s[i + 1].at, MIN_HOLD.zoom);
}
