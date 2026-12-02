// Scene 4: the result. The server runs with the new loop (the whole field lit), then Valkey's own test suite:
// the first run's nine failures and where they came from, and the passing run.
import React from 'react';
import { AbsoluteFill, useCurrentFrame } from 'remotion';
import { clips, numbers, scene, TARGET_CAPTION } from '../data';
import { Counter, SourceLine } from '../kit/Charts';
import { checkCounter, checkLabels } from '../kit/rules';
import { Terminal } from '../kit/Terminal';
import { color, contentW, fade, font, space, tw, twLand, type } from '../kit/theme';
import { cue, sceneFrames } from '../kit/timing';
import { Chip, Rise } from '../kit/UI';
import { monotone, tOf } from './clipTimes';
import { SLOTS, TERM } from './layout';

const s = scene('result');
const dur = sceneFrames(s);
const cReports = cue(s, 'It reports its event loop');
const cKeeps = cue(s, 'it keeps answering');
const c3000 = cue(s, 'three thousand idle clients');
const cSuite = cue(s, "Valkey's own test suite");
const cFirst = cue(s, 'The first run failed nine tests');
const cFive = cue(s, 'Five were caused by QNX printing');
const cFour = cue(s, 'four arose because');
const cAll = cue(s, 'All three thousand two hundred');

checkLabels('result', SLOTS, [{ id: 'target', slot: 'target', from: 0, to: dur }]);
checkCounter('connected 3,001', c3000 + 4, 28, cSuite + 10);
checkCounter('first run', cFirst + 8, 28, dur);
checkCounter('now', cAll + 8, 28, dur);

const port = clips.port;
const loop = clips.loop;
const suite = clips.suite;
const P = (x: string, n = 0) => tOf(port, x, n);
const portMap = monotone([
  [0, 0.1],
  [cReports - 18, P('multiplexing_api:qnx') - 0.45],
  [cReports + 4, P('multiplexing_api:qnx')],
  [cKeeps - 10, P('held 3000') - 0.05],
  [c3000 + 6, P('connected_clients:3001')],
  [c3000 + 40, P('PONG') + 0.05],
  [cSuite + 6, port.events[port.events.length - 1].t],
]);
const L = (x: string) => tOf(loop, x);
// The event-loop tests are on screen while the nine failures are introduced ("none of them in the event loop"),
// then the suite's own counts take their place and wait for "All three thousand two hundred".
const cLoopEnd = cFive + 20;
const loopMap = monotone([
  [0, 0.1],
  [cSuite, L('# 40/40 passed') - 0.3],
  [cSuite + 30, L('# 40/40 passed')],
  [cSuite + 95, L('# gtest_lite: 8/8 passed') - 0.3],
  [cSuite + 150, loop.events[loop.events.length - 1].t],
]);
const U = (x: string) => tOf(suite, x);
const suiteMap = monotone([
  [0, 0.1],
  [cLoopEnd - 6, 0.1],
  [cLoopEnd + 110, suite.events[suite.events.length - 1].t],
]);

const TOP = 130;
const T_H = 100 + 5 * 42;
const GAP = 24;
const W2 = (contentW - GAP) / 2;

const Tally: React.FC<{ at: number; x: number; label: string; ok: number; err: number; tone: string; errTone: string }> = ({ at, x, label, ok, err, tone, errTone }) => {
  const frame = useCurrentFrame();
  const a = twLand(frame, at, 16);
  return (
    <div data-fit style={{ position: 'absolute', left: x, top: 490, width: W2, height: 190, boxSizing: 'border-box', padding: '20px 34px', borderRadius: space.radius, background: color.panel, border: `2px solid ${tone}`, opacity: Math.min(1, a), transform: `translateY(${(1 - a) * 22}px)`, whiteSpace: 'nowrap' }}>
      <div style={{ fontFamily: font.mono, fontSize: type.small, fontWeight: 700, color: color.muted, letterSpacing: 1, lineHeight: '36px' }}>{label}</div>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 18, marginTop: 4 }}>
        <span style={{ fontFamily: font.title, fontSize: 88, fontWeight: 800, color: tone, lineHeight: '100px', letterSpacing: -2, fontVariantNumeric: 'tabular-nums' }}>
          <Counter value={ok} start={at + 6} />
        </span>
        <span style={{ fontSize: 40, fontWeight: 500, color: color.muted }}>ok</span>
        <span style={{ flex: 1 }} />
        <span style={{ fontFamily: font.title, fontSize: 64, fontWeight: 800, color: errTone, fontVariantNumeric: 'tabular-nums' }}>
          <Counter value={err} start={at + 10} dur={20} />
        </span>
        <span style={{ fontSize: 40, fontWeight: 500, color: errTone }}>failed</span>
      </div>
    </div>
  );
};

const Cause: React.FC<{ at: number; n: number; text: string; x: number }> = ({ at, n, text, x }) => {
  const frame = useCurrentFrame();
  const a = twLand(frame, at, 16);
  return (
    <div data-fit style={{ position: 'absolute', left: x, top: 700, width: W2, height: 90, boxSizing: 'border-box', padding: '0 30px', display: 'flex', alignItems: 'center', gap: 22, borderRadius: space.radius, background: color.panelHi, border: `2px solid ${color.line}`, opacity: Math.min(1, a), transform: `translateY(${(1 - a) * 18}px)`, whiteSpace: 'nowrap' }}>
      <span style={{ fontFamily: font.title, fontSize: 60, fontWeight: 800, color: color.accent }}>{n}</span>
      <span style={{ fontSize: type.small + 2, fontWeight: 500, color: color.ink }}>{text}</span>
    </div>
  );
};

export const S4Result: React.FC = () => {
  const frame = useCurrentFrame();
  const aPort = fade(frame, 0, cSuite + 12, 12);
  const aLoop = fade(frame, cSuite, cLoopEnd, 14);
  const aSuite = tw(frame, cLoopEnd - 6, 14);
  const hold = 66;
  return (
    <AbsoluteFill>
      {/* the server with the new loop, the field lit behind */}
      <div style={{ opacity: aPort }}>
        <div data-fit style={{ position: 'absolute', left: space.margin, top: TOP, height: 130, boxSizing: 'border-box', padding: '10px 34px', display: 'flex', alignItems: 'center', gap: 26, borderRadius: space.radius, background: `${color.bg}e6`, border: `2px solid ${color.line}`, whiteSpace: 'nowrap', opacity: tw(frame, c3000, 10) }}>
          <span style={{ fontFamily: font.title, fontSize: 88, fontWeight: 800, color: color.accent, letterSpacing: -2, fontVariantNumeric: 'tabular-nums', opacity: tw(frame, c3000, 10) }}>
            <Counter value={numbers.connections.held} start={c3000 + 4} />
          </span>
          <span style={{ fontSize: type.body, fontWeight: 500, color: color.ink, opacity: tw(frame, c3000, 10) }}>clients connected at once</span>
        </div>
        <Chip start={cReports} filled style={{ position: 'absolute', right: space.margin, top: TOP + 37 }}>event loop: qnx</Chip>
        <div style={{ position: 'absolute', left: space.margin, top: TERM.top }}>
          <Terminal
            clip={port}
            width={contentW}
            height={TERM.h}
            title="guest terminal: the same Valkey with the ionotify loop, default settings"
            badge="real recording"
            typing={false}
            timeMap={portMap}
            camera={[{ at: 0, top: 'follow', fontSize: 28 }]}
            highlights={[
              { from: cReports, to: cReports + hold, match: 'multiplexing_api:qnx', tone: 'pass' },
              { from: c3000 + 4, to: c3000 + 4 + hold, match: 'connected_clients:3001', tone: 'pass' },
              { from: c3000 + 38, to: c3000 + 38 + hold, match: 'PONG', tone: 'pass', dim: false },
            ]}
          />
        </div>
      </div>

      {/* The event-loop tests, then Valkey's own test suite */}
      <div style={{ position: 'absolute', left: space.margin, top: TOP, opacity: aLoop }}>
        <Terminal
          clip={loop}
          width={contentW}
          height={T_H}
          title="guest terminal: the event-loop tests, run on QNX"
          badge="real recording"
          typing={false}
          timeMap={loopMap}
          camera={[
            { at: 0, top: '# 40/40 passed', lead: 3, fontSize: 28 },
            { at: cSuite + 114, top: '# gtest_lite: 8/8 passed', lead: 3, fontSize: 28, ease: 16 },
          ]}
          highlights={[
            { from: cSuite + 34, to: cSuite + 34 + 76, match: '# 40/40 passed', whole: true, tone: 'pass', label: 'the event loop: 40 of 40' },
            { from: cSuite + 134, to: cSuite + 134 + 84, match: '# gtest_lite: 8/8 passed', whole: true, tone: 'pass', label: '8 of 8' },
          ]}
        />
      </div>
      <div style={{ position: 'absolute', left: space.margin, top: TOP, opacity: aSuite }}>
        <Terminal
          clip={suite}
          width={contentW}
          height={T_H}
          title="Valkey's own Tcl test suite, run against the server on QNX"
          badge="from evidence/vm"
          typing={false}
          timeMap={suiteMap}
          camera={[{ at: 0, top: 0, fontSize: 28 }]}
          highlights={[{ from: cAll + 4, to: dur - 6, match: 'ok=3269', tone: 'pass', dim: false }]}
        />
      </div>

      <Tally x={space.margin} at={cFirst + 4} label="FIRST RUN" ok={numbers.suite.first.ok} err={numbers.suite.first.err} tone={color.muted} errTone={color.fail} />
      <Tally x={space.margin + W2 + GAP} at={cAll + 4} label="NOW" ok={numbers.suite.now.ok} err={numbers.suite.now.err} tone={color.pass} errTone={color.pass} />
      <Cause at={cFive} n={numbers.suite.causes[0].count} text={numbers.suite.causes[0].text} x={space.margin} />
      <Cause at={cFour} n={numbers.suite.causes[1].count} text={numbers.suite.causes[1].text} x={space.margin + W2 + GAP} />
      <SourceLine start={cSuite} style={{ position: 'absolute', left: SLOTS.source.x, top: SLOTS.source.y, lineHeight: '36px' }}>
        evidence/vm/t1-qnx.txt · longdouble.txt · clock-offset.txt · first run: git 82a0d42
      </SourceLine>
      <Rise start={4} fit style={{ position: 'absolute', left: SLOTS.target.x, top: SLOTS.target.y }}>
        <Chip tone={color.muted} style={{ color: color.muted }}>{TARGET_CAPTION}</Chip>
      </Rise>
    </AbsoluteFill>
  );
};
