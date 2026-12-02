// Scene 3: what is specific to QNX. The field regroups into 256 groups; one dot wakes, a pulse flies to the
// channel ring, and only that dot's group is asked "ready?". The strip underneath names the path.
import React from 'react';
import { AbsoluteFill, useCurrentFrame } from 'remotion';
import { numbers, scene } from '../data';
import { ArchDiagram, ArchEdge, ArchNode } from '../kit/ArchDiagram';
import { SourceLine } from '../kit/Charts';
import { assertHold, checkLabels } from '../kit/rules';
import { band, color, fade, font, space, tw, type } from '../kit/theme';
import { cue, sceneFrames, sceneFrom } from '../kit/timing';
import { Chip, noBreak, SceneTitle } from '../kit/UI';
import { fieldCues } from './field';
import { FIELD, SLOTS } from './layout';

const s = scene('qnx');
const dur = sceneFrames(s);
const cArmed = cue(s, 'Every socket is armed');
const cData = cue(s, 'when data arrives');
const cKernel = cue(s, 'the kernel sends');
const cChannel = cue(s, 'to a channel');
const cShare = cue(s, 'so sockets share them');
const cAsk = cue(s, 'after each pulse');
const cOnly = cue(s, 'asks only the sockets');
const cReg = cue(s, 'A process may register');

// Fixed caption row: one label at a time, each at least 1.8 s.
const labels = [
  { id: 'wake', text: 'data arrives: one socket wakes the loop', from: cData, to: cReg, tone: color.ink },
  { id: 'groups', text: '256 registrations: 3,000 sockets share 256 groups', from: cReg, to: cAsk, tone: color.accent },
  { id: 'ask', text: `ask only this group: about ${numbers.perGroup.sockets} sockets, not ${numbers.perGroup.of.toLocaleString('en-US')}`, from: cAsk, to: dur - 6, tone: color.white },
];
checkLabels('qnx', SLOTS, labels.map((l) => ({ id: l.id, slot: 's3', from: l.from, to: l.to })));
// the last group stays lit at least 2.5 s (it is lit 15 frames after its wake-up starts and until 14 frames before the scene ends)
assertHold('lit group in the QNX scene', fieldCues.wake3 + 15, sceneFrom(s) + dur - 14, 2.5);

const NW = 240;
const nodes: ArchNode[] = [
  { id: 'sock', x: 0, y: 26, w: NW, h: 128, title: 'socket', sub: 'one per client', mono: true, at: cArmed },
  { id: 'io', x: 292, y: 26, w: NW, h: 128, title: 'ionotify', sub: 'QNX call', mono: true, tone: 'accent', at: cArmed + 8 },
  { id: 'kern', x: 584, y: 26, w: NW, h: 128, title: 'kernel', sub: 'sees the data', mono: true, at: cData },
  { id: 'pulse', x: 876, y: 26, w: NW, h: 128, title: 'pulse', sub: 'small message', mono: true, tone: 'accent', at: cKernel },
  { id: 'chan', x: 1168, y: 26, w: NW, h: 128, title: 'channel', sub: 'loop waits', mono: true, at: cChannel },
  { id: 'grp', x: 1460, y: 26, w: NW, h: 128, title: 'one group', sub: 'ready?', mono: true, tone: 'accent', at: cOnly - 10 },
];
const edges: ArchEdge[] = [
  { from: 'sock', to: 'io', at: cArmed + 4, tone: 'accent' },
  { from: 'io', to: 'kern', at: cData + 2, tone: 'accent', packets: { from: cData + 8, to: cData + 70, period: 20 } },
  { from: 'kern', to: 'pulse', at: cKernel + 2, tone: 'accent' },
  { from: 'pulse', to: 'chan', at: cChannel + 2, tone: 'accent', packets: { from: cChannel + 8, to: cChannel + 64, period: 20 } },
  { from: 'chan', to: 'grp', at: cOnly, tone: 'accent' },
];

export const S3Qnx: React.FC = () => {
  const frame = useCurrentFrame();
  void cShare;
  return (
    <AbsoluteFill>
      <div data-fit style={{ position: 'absolute', left: space.margin, top: band.contentTop + 14, boxSizing: 'border-box', padding: '16px 34px 22px', borderRadius: space.radius, background: `${color.bg}e6`, border: `2px solid ${color.line}`, ...noBreak }}>
        <SceneTitle kicker="QNX-specific" title="An event loop built for QNX" size={56} start={2} tracking={-1} />
      </div>
      {labels.map((l) => {
        const a = fade(frame, l.from, l.to, 14);
        if (a <= 0) return null;
        return (
          <Chip key={l.id} start={l.from} end={l.to} tone={l.tone} style={{ position: 'absolute', left: SLOTS.s3.x, top: SLOTS.s3.y, color: l.tone }}>
            {l.text}
          </Chip>
        );
      })}
      <div style={{ position: 'absolute', right: space.margin, top: FIELD.y + FIELD.h / 2 + 52, width: 200, textAlign: 'right', fontFamily: font.mono, fontSize: type.small, color: color.accent, opacity: tw(frame, cChannel, 14), lineHeight: '36px' }}>
        channel
      </div>
      <div style={{ position: 'absolute', left: space.margin, top: 692, width: 1760, height: 198, borderRadius: space.radius, background: `${color.bg}f2`, border: `2px solid ${color.line}`, boxSizing: 'border-box' }} />
      <div style={{ position: 'absolute', left: space.margin + 30, top: 692 + 8 }}>
        <ArchDiagram width={1700} height={180} nodes={nodes} edges={edges} />
      </div>
      <div style={{ position: 'absolute', right: space.margin, top: band.contentTop + 20, padding: '2px 14px', background: color.bg, borderRadius: 8 }}>
        <SourceLine start={cArmed}>patches/README.md · ae_qnx.c · evidence/vm/probe.txt (P8)</SourceLine>
      </div>
    </AbsoluteFill>
  );
};
