// Scene 1: the problem. The dot field (3,000 dots, one per client connection) fills in during the first two
// seconds while the title types in; the field dims at "does not start".
import React from 'react';
import { AbsoluteFill, useCurrentFrame } from 'remotion';
import { numbers, product, scene } from '../data';
import { SourceLine } from '../kit/Charts';
import { checkLabels } from '../kit/rules';
import { band, color, font, space, tw, type } from '../kit/theme';
import { cue, sceneFrames } from '../kit/timing';
import { Chip, noBreak, QnxLogo } from '../kit/UI';
import { SLOTS } from './layout';

const s = scene('problem');
const dur = sceneFrames(s);
const cValkey = cue(s, 'Valkey');
const cQnx = cue(s, 'QNX, the real-time');
const cNoStart = cue(s, 'does not start');

checkLabels('problem', SLOTS, [
  { id: 'valkey', slot: 's1a', from: cValkey, to: dur },
  { id: 'qnx', slot: 's1b', from: cQnx, to: dur },
  { id: 'verdict', slot: 's1c', from: cNoStart, to: dur },
]);

const TITLE = 'A server that holds thousands of connections is moved to QNX.';

export const S1Problem: React.FC = () => {
  const frame = useCurrentFrame();
  const words = TITLE.split(' ');
  return (
    <AbsoluteFill>
      <div data-fit style={{ position: 'absolute', left: space.margin, top: band.contentTop + 150, width: 1340, boxSizing: 'border-box', padding: '34px 44px 40px', borderRadius: space.radius, background: `${color.bg}d9`, border: `2px solid ${color.line}`, ...noBreak }}>
        <div style={{ fontFamily: font.title, fontWeight: 800, fontSize: 72, lineHeight: '80px', letterSpacing: -2.5, color: color.ink }}>
          {words.map((w, i) => (
            <span key={i} style={{ opacity: tw(frame, 2 + i * 3, 8), display: 'inline-block', transform: `translateY(${(1 - tw(frame, 2 + i * 3, 8)) * 14}px)`, color: w.startsWith('QNX') ? color.accent : color.ink, marginRight: '0.26em' }}>
              {w}
            </span>
          ))}
        </div>
      </div>
      <Chip start={cValkey} tone={color.accent} style={{ position: 'absolute', left: SLOTS.s1a.x, top: SLOTS.s1a.y }}>
        Valkey · open-source in-memory database
      </Chip>
      <Chip start={cQnx} tone={color.muted} style={{ position: 'absolute', left: SLOTS.s1b.x, top: SLOTS.s1b.y, color: color.ink }}>
        <QnxLogo height={24} />
        <span>real-time operating system, in cars and medical devices</span>
      </Chip>
      <Chip start={cNoStart} tone={color.fail} filled style={{ position: 'absolute', left: SLOTS.s1c.x, top: SLOTS.s1c.y }}>
        Valkey does not start on QNX
      </Chip>
      <div style={{ position: 'absolute', left: space.margin, top: band.contentBottom - 36, fontSize: type.small, color: color.muted, opacity: tw(frame, 30, 14), lineHeight: '36px', background: color.bg, padding: '0 12px 0 0', borderRadius: 6 }}>
        each dot is one client connection · {numbers.connections.shown.toLocaleString('en-US')} shown
      </div>
      <SourceLine start={cNoStart + 10} style={{ position: 'absolute', right: space.margin, top: band.contentBottom - 36, lineHeight: '36px' }}>
        evidence/vm/summary.txt
      </SourceLine>
    </AbsoluteFill>
  );
};
void product;
