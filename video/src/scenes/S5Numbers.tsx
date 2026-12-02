// Scene 5: the numbers. The recorded ratio table scrolls, then the two rows that matter become a log-axis
// RatioChart (right of 1.0 the new loop is ahead, left of 1.0 select is), then the cost of one ionotify call.
import React from 'react';
import { AbsoluteFill, useCurrentFrame } from 'remotion';
import { clips, numbers, scene, TARGET_CAPTION } from '../data';
import { Counter, RatioChart, SourceLine, StatCard } from '../kit/Charts';
import { checkCounter, checkLabels } from '../kit/rules';
import { Terminal } from '../kit/Terminal';
import { color, contentW, easeInOut, lerp, space, tw } from '../kit/theme';
import { cue, sceneFrames } from '../kit/timing';
import { Chip, Rise } from '../kit/UI';
import { monotone, tOf } from './clipTimes';
import { SLOTS } from './layout';

const s = scene('numbers');
const dur = sceneFrames(s);
const clip = clips.ratios;
const cFour = cue(s, 'rebuilt for about four thousand sockets');
const cNotHw = cue(s, 'The results come from a QEMU guest');
const cOne = cue(s, 'With one client active');
const cFiveH = cue(s, 'With five hundred busy clients');
const cCause = cue(s, 'The cause was measured');
const cTwenty = cue(s, 'about twenty-one times');

const hold = 66;
checkLabels('numbers', { ...SLOTS, target2: { x: 1240, y: 844, w: 600 } }, [
  { id: 'target', slot: 'target', from: 0, to: dur },
  { id: 'idle', slot: 'target2', from: cNotHw, to: dur },
]);
const cardsAt = cCause + 6;
checkCounter('ionotify cost', cardsAt + 4, 28, dur);
checkCounter('select cost', cardsAt + 16, 28, dur);
checkCounter('21 times', cTwenty + 4, 28, dur);

const ROW1 = '3000  1        1         GET';
const ROW2 = '3000  500      1         GET';
const tEnd = clip.events[clip.events.length - 1].t;
const timeMap = monotone([
  [0, 0.1],
  [cOne - 40, tEnd],
]);

const GAP = 24;
const cardTop = 520;
const cardH = 270;

export const S5Numbers: React.FC = () => {
  const frame = useCurrentFrame();
  const p = tw(frame, cOne - 6, 22, easeInOut);
  // 12 whole lines while it fills the screen, 4 whole lines once it sits under the chart; the bottom edge never moves
  const termTop = lerp(186, 522, p);
  const termH = lerp(100 + 12 * 42, 100 + 4 * 42, p);
  const termA = 1 - tw(frame, cCause, 14);
  const n = numbers;
  return (
    <AbsoluteFill>
      <div style={{ position: 'absolute', left: space.margin, top: 130, opacity: tw(frame, cOne, 12) }}>
        <RatioChart
          width={contentW}
          labelW={560}
          start={cOne}
          min={0.5}
          max={12}
          ticks={[0.5, 1, 2, 5, 10]}
          baselineLabel="1.0 = same as select"
          leftHint="select is ahead"
          rightHint="ionotify is ahead"
          rows={[
            { label: n.ratios.idleActive1.label, sub: 'GET and SET, depth 1 and 16', lo: n.ratios.idleActive1.lo, hi: n.ratios.idleActive1.hi, tone: color.accent, start: cOne + 4 },
            { label: n.ratios.idleActive500.label, sub: 'GET and SET, depth 1 and 16', lo: n.ratios.idleActive500.lo, hi: n.ratios.idleActive500.hi, tone: color.accent2, start: cFiveH + 4 },
          ]}
        />
      </div>

      <div style={{ position: 'absolute', left: space.margin, top: termTop, opacity: termA }}>
        <Terminal
          clip={clip}
          width={contentW}
          height={termH}
          title="ionotify / select(4096), ratios from the guest"
          badge="real recording"
          typing={false}
          timeMap={timeMap}
          camera={[
            { at: 0, top: 'follow', fontSize: 28 },
            { at: cOne - 10, top: ROW1, lead: 0, fontSize: 28, ease: 24 },
          ]}
          highlights={[
            { from: cFour, to: cFour + hold, match: 'select(4096)', tone: 'wait', dim: false },
            { from: cOne + 4, to: cFiveH - 6, match: ROW1, whole: true, tone: 'pass' },
            { from: cFiveH + 4, to: cCause - 4, match: ROW2, whole: true, tone: 'wait' },
          ]}
        />
      </div>

      <div style={{ position: 'absolute', left: space.margin, top: cardTop, display: 'flex', gap: GAP }}>
        <StatCard
          value={0}
          valueNode={
            <span style={{ whiteSpace: 'nowrap' }}>
              <Counter value={n.cost.ionotify.lo} start={cardsAt + 4} />–<Counter value={n.cost.ionotify.hi} start={cardsAt + 4} />
              <span style={{ fontSize: 44, fontWeight: 500 }}> ns</span>
            </span>
          }
          label="ionotify, one call per socket"
          detail="1,500 sockets, medians of three runs"
          start={cardsAt}
          width={780}
          height={cardH}
          tone={color.accent}
        />
        <StatCard value={n.cost.select.ns} suffix=" ns" label="select, per socket" detail="one call covers every socket" start={cardsAt + 12} width={440} height={cardH} tone={color.accent2} />
        <StatCard value={n.cost.times.value} suffix="×" label="ionotify against select" detail={`${n.cost.times.value} to ${n.cost.times.upTo} times`} start={cTwenty} width={492} height={cardH} tone={color.white} />
      </div>

      <SourceLine start={cFour} style={{ position: 'absolute', left: SLOTS.source.x, top: SLOTS.source.y, lineHeight: '36px' }}>
        evidence/vm/ab/ratios.csv · ab/meta.txt (FD_SETSIZE 4096) · notify-cost.txt
      </SourceLine>
      <Rise start={4} fit style={{ position: 'absolute', left: SLOTS.target.x, top: SLOTS.target.y }}>
        <Chip tone={color.muted} style={{ color: color.muted }}>{TARGET_CAPTION}</Chip>
      </Rise>
      <div style={{ position: 'absolute', left: 1240, top: 844 }}>
        <Chip start={cNotHw} tone={color.accent2}>otherwise idle PC · ratios only</Chip>
      </div>
    </AbsoluteFill>
  );
};
