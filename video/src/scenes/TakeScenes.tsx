// The six take paragraphs (doc 15, section 3.3): each plays its stretch of the one recorded take
// (footage/EDL.json) with camera moves to mark boxes, short callouts and the dot gauge. Every number in a
// callout is a value read off the screen at a mark (scenes/marks.ts).
import React from 'react';
import { interpolate } from 'remotion';
import { TARGET_CAPTION } from '../data';
import { ArchPip, Callout, Camera, DemoTake, LatencyTimer, OnTake, SpeedBadge, useTake } from '../kit/demo';
import { resolveTime } from '../kit/edl';
import { color } from '../kit/theme';
import { Chip } from '../kit/UI';
import { DotGauge, GAUGE, gaugeRect } from './DotGauge';
import { box, lineH, mark, ratioText, value } from './marks';

type Box = [number, number, number, number];

/** The speed badge sits in the take's status line, left of the target badge (which spans x 1268 to 1772, see
 * TAKE_BADGE in Video.tsx), so it never covers a line of the terminal. */
const SPEED_STRIP = { right: 1920 - 1268 + 16, top: 4, h: 44 };
/** In the race the camera holds the whole terminal: the timer (shown once the benchmark starts) sits in pane A's right
 * half, beside the short shutdown lines of the server log and clear of the long ones above them. The speed badge uses
 * the status line like every other scene: before the shutdown, pane A's long lines fill that spot. */
const RACE_TIMER_AT = { x: 1240, y: 268 };

/** Pane C from its top border down to `rows` gauge rows: the dolly target while the counter climbs. */
function paneCTop(gaugeRows: number): Box {
  const [x, y, w] = box('pane-c');
  const g = gaugeRect();
  const p = g.w / 60;
  return [x, y - lineH(), w, g.y - y + lineH() + gaugeRows * p];
}

/** Visible between two marks (or take seconds), with a short fade; for overlays that have no window of their own. */
const During: React.FC<{ from: string | number; to: string | number; children: React.ReactNode }> = ({ from, to, children }) => {
  const { events, sceneOf, sceneTime } = useTake();
  const s0 = sceneOf(resolveTime(from, events)) ?? -1e9;
  const s1 = sceneOf(resolveTime(to, events)) ?? 1e9;
  const o = interpolate(sceneTime, [s0, s0 + 0.3, s1 - 0.3, s1], [0, 1, 1, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
  if (o <= 0) return null;
  return <div style={{ position: 'absolute', inset: 0, opacity: o }}>{children}</div>;
};

/** The disclosure chip, inside the stage's lower left (pane B), above the subtitle band. `right` moves it to the lower
 * right, for the race, whose shell prompt sits in the lower left. */
const Disclosure: React.FC<{ from: string | number; to: string | number; right?: boolean }> = ({ from, to, right }) => {
  const { area } = useTake();
  return (
    <During from={from} to={to}>
      <div style={{ position: 'absolute', left: area.x + 24, width: area.w - 48, top: area.y + area.h - 80, display: 'flex', justifyContent: right ? 'flex-end' : 'flex-start' }}>
        <Chip tone={color.muted} style={{ color: color.ink, background: 'rgba(4,20,13,0.93)' }}>{TARGET_CAPTION}</Chip>
      </div>
    </During>
  );
};

/** A magenta bar that sweeps once across a boxed line, then settles as an underline (the cold open's error). */
const Sweep: React.FC<{ at: string; target: Box }> = ({ at, target }) => {
  const { takeTime, events, toScreen, px } = useTake();
  const t = resolveTime(at, events);
  const p = interpolate(takeTime, [t, t + 0.45], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
  if (takeTime < t) return null;
  const settle = interpolate(takeTime, [t + 0.45, t + 0.9], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
  const [x, y] = toScreen(target[0], target[1]);
  const w = target[2] * px;
  const h = target[3] * px;
  return (
    <OnTake>
      <div style={{ position: 'absolute', left: x - 4, top: y + h * (0.0 + 0.92 * settle), width: (w + 8) * p, height: h * (1 - 0.86 * settle), background: color.accent2, opacity: 0.38 + 0.5 * settle, borderRadius: 4, mixBlendMode: settle < 1 ? 'screen' : 'normal' }} />
    </OnTake>
  );
};

// P1: the stock build exits at start-up.
export const Cold: React.FC = () => (
  <DemoTake scene="cold">
    <Camera zooms={[{ at: 'fail -0.2', box: box('fail'), hold: 3.4 }]} />
    <Disclosure from={0} to="fail -0.8" />
    <Sweep at="fail" target={box('fail')} />
    <Callout at="fail +0.5" text="stock build" box={box('fail')} side="bottom" tone="accent2" hold={3} />
    <SpeedBadge strip={SPEED_STRIP} />
  </DemoTake>
);

// P2: capped at 127 clients the select build starts; the count climbs and stops at the wall. The select build
// accepts the 127 in well under one refresh of pane C, and pane C's own client is then refused, so the count
// it stops at is read from pane B's "held N" line (mark held-wall). The camera is on pane C then, so the
// callout points at the gauge's filled rows. idlehold holds its clients for 5 s ("300 5") and then exits, and
// pane C reads connected_clients:1 again from 35.80 s of the take (measured on the footage, one refresh after
// held-wall + 5 s), so the gauge fades out over the 0.4 s before held-wall + 5 s instead of holding 127.
export const Wall: React.FC = () => {
  const top = { t: mark('held-wall').t, v: value('held-wall') };
  const g = gaugeRect();
  const filled: Box = [g.x, g.y, g.w, Math.ceil((top.v + 1) / GAUGE.cols) * (g.w / GAUGE.cols)];
  return (
    <DemoTake scene="wall">
      <Camera zooms={[{ at: 'api-select -0.3', box: box('api-select'), hold: 2.5 }, { at: 'climb1 +0.2', box: paneCTop(10), hold: 5 }]} />
      <DotGauge prefix="c1" also={['held-wall']} from="climb1" to="held-wall +5" wall="select" wallAt={top.v} />
      <Callout at={top.t + 0.3} text={`select stops at ${top.v}`} box={filled} side="bottom" tone="accent2" hold={3} />
      <SpeedBadge strip={SPEED_STRIP} />
    </DemoTake>
  );
};

// P4: the new loop starts with default settings and the count passes the wall to 3,001.
export const Past: React.FC = () => (
  <DemoTake scene="past">
    <Camera zooms={[{ at: 'api-qnx -0.3', box: box('api-qnx'), hold: 2.6 }, { at: 'climb2 +0.2', box: paneCTop(50), hold: 6 }]} />
    <Callout at="api-qnx +0.4" text="native QNX event loop" box={box('api-qnx')} side="right" hold={2.6} />
    <DotGauge prefix="c2" from="climb2" to="count-read" wall="passed" wallAt={value('held-wall')} passAt="pass-127" />
    <Callout at="count-3001 +0.2" text={`${value('count-3001').toLocaleString('en-US')} connected`} box={box('count-3001')} side="left" hold={2.8} />
    <SpeedBadge strip={SPEED_STRIP} />
  </DemoTake>
);

// P5: it still answers; the main thread waits in a message receive; the event-loop suite passes.
export const Answers: React.FC = () => (
  <DemoTake scene="answers">
    <Camera zooms={[{ at: 'answers -0.2', box: box('answers'), hold: 2.5 }, { at: 'receive -0.2', box: box('receive'), hold: 3 }, { at: 'tests -0.2', box: box('tests'), hold: 2.8 }]} />
    <Callout at="receive +0.3" text="asleep until a pulse" box={box('receive')} side="right" hold={2.8} />
    <During from="receive" to="tests -0.2">
      <ArchPip
        title="the loop"
        corner="top-right"
        steps={[
          { id: 'wait', label: 'waits in receive', at: 'receive' },
          { id: 'pulse', label: 'pulse arrives', at: 'receive +1.1' },
          { id: 'bucket', label: 'asks one bucket', at: 'receive +2.2' },
        ]}
      />
    </During>
    <Callout at="tests +0.3" text="event-loop suite on QNX" box={box('tests')} side="right" hold={2.6} />
    <SpeedBadge strip={SPEED_STRIP} />
  </DemoTake>
);

// P6: a second way in: QNX MsgSend from a client on the same device, then the same key over TCP.
export const Msgsend: React.FC = () => (
  <DemoTake scene="msgsend">
    <Camera zooms={[{ at: 'msgsend-pong -0.3', box: box('msgsend-pong'), hold: 2.6 }, { at: 'msgsend-done -0.3', box: box('msgsend-done'), hold: 2.6 }]} />
    <Callout at="msgsend-pong +0.2" text="no socket, no TCP" box={box('msgsend-pong')} side="right" hold={2.6} />
    <Callout at="msgsend-done +0.2" text="same keys" box={box('msgsend-done')} side="right" hold={2.6} />
    <SpeedBadge strip={SPEED_STRIP} />
  </DemoTake>
);

// P7: back to back against select on the same guest; the winning and the losing row of this run. During the run
// the camera stays on the whole terminal: the hero line in pane B and the gauge in pane C are both in view, and
// any zoom that keeps the hero line's start cuts the right edge of the gauge.
export const Race: React.FC = () => {
  const win = value('win-row');
  const lose = value('lose-row');
  return (
    <DemoTake scene="race">
      <Camera zooms={[{ at: 'win-row -0.2', box: box('win-row'), hold: 2.8 }, { at: 'lose-row -0.2', box: box('lose-row'), hold: 3.2 }]} />
      <DotGauge prefix="c3" from="ab-start +2.5" to="ab-done" wall="none" />
      <LatencyTimer from="ab-start" to="ab-done" until="ratio" label="Real time" at={RACE_TIMER_AT} />
      <Callout at="win-row +0.2" text={`${ratioText(win)}× this run`} box={box('win-row')} side="right" hold={2.8} size={40} />
      <Callout at="lose-row +0.2" text={`${ratioText(lose)}×: slower here`} box={box('lose-row')} side="right" tone="accent2" hold={3.2} size={40} />
      <Disclosure from="lose-row +0.4" to={mark('end').t + 5} right />
      <SpeedBadge strip={SPEED_STRIP} />
    </DemoTake>
  );
};
