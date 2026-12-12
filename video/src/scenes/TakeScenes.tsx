// The six take paragraphs (doc 15, section 3.3): each plays its stretch of the one recorded take
// (footage/EDL.json) with camera moves to mark boxes, short callouts and the dot gauge. Every number in a
// callout is a value read off the screen at a mark (scenes/marks.ts).
import React from 'react';
import { interpolate } from 'remotion';
import { TARGET_CAPTION } from '../data';
import { ArchPip, Callout, Camera, DemoTake, LatencyTimer, OnTake, SpeedBadge, useTake, type Zoom } from '../kit/demo';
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

/**
 * Reading scale: the line being narrated is shown at 2.2x, where the terminal's text is about 40 px tall in the
 * 1920 frame (18 px at 1x). A view at this scale is 1309 x 736 take pixels. Lines that fit keep column 0 in view;
 * longer ones are framed from where the narrated words start (the cold error, the typed --maxclients 127).
 */
const READ = 2.2;
const VIEW_W = Math.floor(2880 / READ);
const VIEW_H = Math.floor(1620 / READ);
/** A reading-size view whose left edge is take x `x` (0 keeps column 0) and that frames rows y to y + h. */
const view = (x: number, y: number, h = lineH()): Box => [x, y, VIEW_W, h];
/** The lower part of pane B, at column 0: where each new command and its output appear once the pane has filled. */
const PANE_B_LOW: Box = [0, 1620 - VIEW_H, VIEW_W, VIEW_H];
/**
 * Pane C at reading size, its right edge in view and its top 130 take px below the frame's top: the pane's title
 * clears the header and the counter line sits about 200 px down, inside the content band, with the gauge's top
 * rows (the wall) below it. No callout goes on the counter: above it is the pane title and the header, and beside
 * it there is no room inside the margin, so the reading-size counter carries the number (decision of 2026-12-12).
 */
const paneC = (): Box => {
  const [x, y, w] = box('pane-c');
  return [x + w - VIEW_W + 3, y - 130, VIEW_W, VIEW_H];
};
/** A zoom at reading size, held until the take reaches `until` (the next zoom pans on from there). */
const read = (at: number | string, target: Box, until?: number | string): Zoom => ({ at, box: target, scale: READ, until });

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

/** The message part of the cold error line: "Failed creating the event loop. Error message: 'No such process'". */
const FAIL_MSG: Box = [898, box('fail')[1], 2370 - 898, lineH()];

// P1: the stock build exits at start-up. After a short establishing shot the camera reads the prompt, the typed
// command and the error at column 0, then pans along the error line to its message as the narration gives the cause.
export const Cold: React.FC = () => (
  <DemoTake scene="cold">
    <Camera zooms={[read(1.9, view(0, 118, 3 * lineH()), 8.75), read(8.75, view(FAIL_MSG[0] + FAIL_MSG[2] - VIEW_W, 118, 3 * lineH()))]} />
    <Disclosure from={0} to="fail -0.8" />
    <Sweep at="fail" target={FAIL_MSG} />
    <Callout at={9.0} text="stock build" box={FAIL_MSG} side="bottom" tone="accent2" hold={3} />
    <SpeedBadge strip={SPEED_STRIP} />
  </DemoTake>
);

// P2: capped at 127 clients the select build starts; the count climbs and stops at the wall. The select build
// accepts the 127 in well under one refresh of pane C, and pane C's own client is then refused, so the count
// it stops at is read from pane B's "held N" line (mark held-wall). The camera is on pane C then, so the
// callout points at the gauge's filled rows. idlehold holds its clients for 5 s ("300 5") and then exits, and
// pane C reads connected_clients:1 again from 35.80 s of the take (measured on the footage, one refresh after
// held-wall + 5 s), so the gauge fades out over the 0.4 s before held-wall + 5 s instead of holding 127.
// The camera follows the narration: the typed --maxclients 127, the server's start, the multiplexing_api line, the
// idlehold command and its result, then pane C, whose own connection is refused too.
export const Wall: React.FC = () => {
  const top = { t: mark('held-wall').t, v: value('held-wall') };
  const g = gaugeRect();
  const filled: Box = [g.x, g.y, g.w, Math.ceil((top.v + 1) / GAUGE.cols) * (g.w / GAUGE.cols)];
  return (
    <DemoTake scene="wall">
      <Camera
        zooms={[
          read(12.1, view(0, 259), 14.7),
          read(14.7, view(1000, 259), 19.15),
          read(19.15, view(0, 400, 3 * lineH()), 20.88),
          read(20.88, view(0, 635, 2 * lineH()), 27.9),
          read(27.9, view(0, 729, 3 * lineH()), 34.0),
          read(34.0, paneC(), 36.24),
        ]}
      />
      <DotGauge prefix="c1" also={['held-wall']} from="climb1" to="held-wall +5" wall="select" wallAt={top.v} />
      <Callout at={34.1} text={`select stops at ${top.v}`} box={filled} side="bottom" tone="accent2" hold={1.6} />
      <SpeedBadge strip={SPEED_STRIP} />
    </DemoTake>
  );
};

// P4: the new loop starts with default settings and the count passes the wall to 3,001. The select server's
// shutdown plays sped up on the whole terminal; then the camera reads the typed command, the multiplexing_api and
// maxclients replies, pane C's own single connection, the idlehold command and the climb in pane C.
export const Past: React.FC = () => (
  <DemoTake scene="past">
    <Camera
      zooms={[
        read(40.3, view(0, 447, 3 * lineH()), 49.95),
        read(49.95, view(0, 917, 3 * lineH()), 57.6),
        read(57.6, view(0, 1058, 3 * lineH()), 61.75),
        read(61.75, paneC(), 63.2),
        read(63.2, view(0, 1199, 3 * lineH()), 66.0),
        read(66.0, paneC(), 'count-read'),
      ]}
    />
    <Callout at="api-qnx +0.4" text="native QNX event loop" box={box('api-qnx')} side="right" hold={2.6} />
    <DotGauge prefix="c2" from="climb2" to="count-read" wall="passed" wallAt={value('held-wall')} passAt="pass-127" />
    <SpeedBadge strip={SPEED_STRIP} />
  </DemoTake>
);

// P5: it still answers; the main thread waits in a message receive; the event-loop suite passes.
export const Answers: React.FC = () => (
  <DemoTake scene="answers">
    <Camera zooms={[read(70.4, PANE_B_LOW, 'tests-read')]} />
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
    <Camera zooms={[read('tests-read', PANE_B_LOW, 'msgsend-read')]} />
    <Callout at="msgsend-pong +0.2" text="no socket, no TCP" box={box('msgsend-pong')} side="right" hold={2.6} />
    <Callout at="msgsend-done +0.2" text="same keys" box={box('msgsend-done')} side="right" hold={2.6} />
    <SpeedBadge strip={SPEED_STRIP} />
  </DemoTake>
);

// P7: back to back against select on the same guest; the winning and the losing row of this run. The camera reads
// the typed commands, then holds the whole terminal while the run plays sped up (the hero line in pane B and the
// gauge in pane C are both in view), and reads the ratio rows at column 0 once the run is done.
export const Race: React.FC = () => {
  const win = value('win-row');
  const lose = value('lose-row');
  return (
    <DemoTake scene="race">
      <Camera zooms={[read('msgsend-read', PANE_B_LOW, 'ab-start +0.5'), read('ab-done', PANE_B_LOW, 'end')]} />
      <DotGauge prefix="c3" from="ab-start +2.5" to="ab-done" wall="none" />
      <LatencyTimer from="ab-start" to="ab-done" until="ratio" label="Real time" at={RACE_TIMER_AT} />
      <Callout at="win-row -0.15" text={`${ratioText(win)}× this run`} box={box('win-row')} side="right" hold={2.8} size={40} />
      <Callout at="lose-row +0.2" text={`${ratioText(lose)}×: slower here`} box={box('lose-row')} side="right" tone="accent2" hold={3.2} size={40} />
      <Disclosure from="lose-row +0.4" to={mark('end').t + 5} right />
      <SpeedBadge strip={SPEED_STRIP} />
    </DemoTake>
  );
};
