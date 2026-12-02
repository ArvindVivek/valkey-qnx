// Scene 2: the real recording of stock Valkey on QNX, the failure boxed, and the wall at 256 on the field.
import React from 'react';
import { AbsoluteFill } from 'remotion';
import { clips, numbers, scene, TARGET_CAPTION } from '../data';
import { SourceLine } from '../kit/Charts';
import { checkLabels } from '../kit/rules';
import { Terminal } from '../kit/Terminal';
import { band, color, contentW, space } from '../kit/theme';
import { cue, sceneFrames } from '../kit/timing';
import { Chip, Rise } from '../kit/UI';
import { tOf, monotone } from './clipTimes';
import { SLOTS, TERM } from './layout';

const s = scene('failure');
const dur = sceneFrames(s);
const clip = clips.stock;
const cUname = cue(s, 'This part uses');
const cFail = cue(s, 'it stops at startup');
const cEpoll = cue(s, 'QNX has no epoll');
const c256 = cue(s, 'on QNX select can watch');
const c127 = cue(s, 'limited to 127 clients');
const c128 = cue(s, 'with 128 it fails');


const t = (text: string, nth = 0) => tOf(clip, text, nth);
const tUname = t('8.0.0 2026');
const tFail = t('Failed creating');
const t127 = t('--maxclients 127');
const t128 = t('--maxclients 128');
const tFail2 = t('Failed creating', 1);
const tEnd = clip.events[clip.events.length - 1].t;

const timeMap = monotone([
  [0, 0.1],
  [cUname + 6, tUname - 0.05],
  [cUname + 26, tUname + 0.2],
  [cFail - 8, tFail - 0.55],
  [cFail + 8, tFail + 0.05],
  [c127 - 40, t127 - 0.05],
  [c128 - 30, t128 - 0.05],
  [c128 - 6, tFail2 + 0.05],
  [dur - 1, tEnd + 0.5],
]);

checkLabels('failure', SLOTS, [{ id: 'target', slot: 'target', from: 0, to: dur }]);

const hold = 72;
export const S2Failure: React.FC = () => (
  <AbsoluteFill>
    <div style={{ position: 'absolute', left: space.margin, top: 218, display: 'flex', gap: 24 }}>
      <Chip start={cEpoll} tone={color.muted} style={{ color: color.ink }}>no epoll</Chip>
      <Chip start={c256} tone={color.accent2}>select: {numbers.selectLimit.descriptors} descriptors (P8)</Chip>
      <Chip start={c127} tone={color.pass}>127 clients: starts</Chip>
      <Chip start={c128} tone={color.fail}>128 clients: fails</Chip>
    </div>
    <div style={{ position: 'absolute', left: space.margin, top: TERM.top }}>
      <Terminal
        clip={clip}
        width={contentW}
        height={TERM.h}
        title="guest terminal: Valkey 9.2.1 built for QNX with its own select() loop"
        badge="real recording"
        typing={false}
        timeMap={timeMap}
        camera={[{ at: 0, top: 'follow', fontSize: 28 }]}
        highlights={[
          { from: cUname + 8, to: cUname + 8 + hold, match: 'QNX valkey-qnx 8.0.0', whole: false, label: 'the target', dim: false },
          { from: cFail, to: cFail + hold * 2, match: 'Failed creating the event loop', tone: 'fail' },
          { from: c127 - 12, to: c127 - 12 + hold, match: '--maxclients 127', tone: 'pass', dim: false },
          { from: c128 - 34, to: c128 - 34 + hold, match: '--maxclients 128', tone: 'fail', dim: false },
          { from: c128 - 24, to: dur - 20, match: 'Failed creating the event loop', nth: 1, tone: 'fail', dim: false },
        ]}
      />
    </div>
    <SourceLine start={cFail} style={{ position: 'absolute', left: SLOTS.source.x, top: SLOTS.source.y, lineHeight: '36px' }}>
      evidence/vm/probe.txt (P8) · t4-default.log · t4-127.log · t4-128.log
    </SourceLine>
    <Rise start={4} fit style={{ position: 'absolute', left: SLOTS.target.x, top: SLOTS.target.y }}>
      <Chip tone={color.muted} style={{ color: color.muted }}>{TARGET_CAPTION}</Chip>
    </Rise>
  </AbsoluteFill>
);
void band;
