// Reading the take's events log (footage/take.events.json): marks by id, their boxes and the values read off
// the screen at record time. Every number an overlay prints comes from here, never from a constant.
import { DEMO } from '../kit/demo';

type Box = [number, number, number, number];
export type Mark = { t: number; id: string; box?: Box; value?: number };

const marks: Mark[] = (DEMO.events?.events ?? []).filter((e) => e.kind === 'mark') as Mark[];

export const hasMarks = marks.length > 0;

export function mark(id: string): Mark {
  const m = marks.find((x) => x.id === id);
  if (!m) throw new Error(`take: no mark "${id}" in footage/take.events.json`);
  return m;
}

export function box(id: string): Box {
  const b = mark(id).box;
  if (!b) throw new Error(`take: mark "${id}" has no box`);
  return b;
}

export function value(id: string): number {
  const v = mark(id).value;
  if (v === undefined) throw new Error(`take: mark "${id}" has no value`);
  return v;
}

/** The counter readings logged by demo.sh's follow_count (<prefix>-1, -2, ...), in time order. */
export function readings(prefix: string): { t: number; v: number }[] {
  const re = new RegExp(`^${prefix}-\\d+$`);
  return marks.filter((m) => re.test(m.id) && m.value !== undefined).map((m) => ({ t: m.t, v: m.value as number }));
}

/** One terminal line's height in take pixels (from any single-line mark box). */
export const lineH = (): number => box('fail')[3];

/** Ratio as printed in ab/ratios.csv, kept to two decimals for a callout. */
export const ratioText = (v: number) => (Math.round(v * 100) / 100).toFixed(2);
