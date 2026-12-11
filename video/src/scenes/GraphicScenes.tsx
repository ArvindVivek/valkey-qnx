// The four graphic scenes (doc 15, section 3.4): the buckets, the published ratios, the test suite and the
// close, plus the 1280x720 thumbnail. Every figure comes from `numbers` in data.ts, which names its evidence.
import React from 'react';
import { AbsoluteFill, useCurrentFrame } from 'remotion';
import { numbers, product, scene, TARGET_CAPTION } from '../data';
import { BarChart, fmt, RatioChart, StatCard } from '../kit/Charts';
import { DotField, FieldGeometry } from '../kit/DotField';
import { band, color, font, space, tw, type } from '../kit/theme';
import { cue } from '../kit/timing';
import { Backdrop, Chip, QnxLogo, Rise, noBreak } from '../kit/UI';
import { fieldCues } from './field';
import { LABEL_Y } from './layout';
import { sceneFrom } from '../kit/timing';

// P3: the field regroups into buckets; one pulse, one bucket lit.
export const Buckets: React.FC = () => {
  const s = scene('buckets');
  const at = (f: number) => f - sceneFrom(s);
  const n = numbers.buckets;
  return (
    <AbsoluteFill>
      <div style={{ position: 'absolute', left: space.margin, top: LABEL_Y, display: 'flex', gap: 18 }}>
        <Chip start={at(fieldCues.groupsAt)} filled>
          {fmt(numbers.registrations.limit)} events, shared
        </Chip>
        <Chip start={at(fieldCues.groupsAt) + 20} tone={color.muted} style={{ color: color.ink }}>
          {n.count} buckets: {n.quiet} quiet, {n.busy} busy
        </Chip>
      </div>
    </AbsoluteFill>
  );
};

// P8: the medians over repeated runs, and the measured cause of the slow corner.
export const Ratios: React.FC = () => {
  const s = scene('ratios');
  const r = numbers.ratios;
  const c = numbers.cost;
  const row2 = cue(s, 'with five hundred');
  const cards = cue(s, 'The slow corner');
  return (
    <AbsoluteFill>
      <div style={{ position: 'absolute', left: space.margin, top: band.contentTop + 8 }}>
        <RatioChart
          rows={[
            { label: r.idleActive1.label, sub: 'GET and SET, medians', lo: r.idleActive1.lo, hi: r.idleActive1.hi, tone: color.accent, start: 6 },
            { label: r.idleActive500.label, sub: 'GET and SET, medians', lo: r.idleActive500.lo, hi: r.idleActive500.hi, tone: color.accent2, start: row2 },
          ]}
          min={0.4}
          max={20}
          ticks={[0.5, 1, 2, 5, 10]}
          width={1760}
          labelW={500}
          start={0}
          baselineLabel="1.0 = same as select"
          leftHint="select faster"
          rightHint="qnx loop faster"
          rowH={100}
        />
      </div>
      <div style={{ position: 'absolute', left: space.margin, top: 520, display: 'flex', gap: space.gap }}>
        <StatCard value={c.ionotify.lo} suffix=" ns" label="one ionotify call" detail={`median, up to ${fmt(c.ionotify.hi)} ns`} start={cards} width={560} tone={color.accent2} />
        <StatCard value={c.select.ns} suffix=" ns" label="one select check" detail="per descriptor" start={cards + 10} width={520} tone={color.muted} />
        <StatCard value={c.times.value} suffix="×" label="the cost of a check" detail="ionotify against select" start={cards + 22} width={624} tone={color.ink} />
      </div>
      <div style={{ position: 'absolute', left: space.margin, top: LABEL_Y + 10 }}>
        <Chip start={cards + 30} tone={color.muted} style={{ color: color.ink }}>{TARGET_CAPTION}</Chip>
      </div>
    </AbsoluteFill>
  );
};

// P9: Valkey's own test suite against the server on QNX: the first run and now.
export const Suite: React.FC = () => {
  const s = scene('suite');
  const su = numbers.suite;
  const first = cue(s, 'The first run');
  const split = cue(s, 'five from decimal');
  const now = cue(s, 'Now 3,276');
  return (
    <AbsoluteFill>
      <div style={{ position: 'absolute', left: space.margin, top: band.contentTop + 60 }}>
        <BarChart
          rows={[
            { label: 'first run', sub: `${su.first.err} failed`, value: su.first.ok, tone: color.muted, tag: 'passed' },
            { label: 'now', sub: `${su.now.err} failed`, value: su.now.ok, tone: color.accent, tag: 'passed' },
          ]}
          max={3400}
          width={1760}
          labelW={300}
          start={first}
          starts={[first, now]}
          rowH={140}
        />
      </div>
      <div style={{ position: 'absolute', left: space.margin, top: 520, display: 'flex', flexDirection: 'column', gap: 22 }}>
        <Rise start={split - 8} style={{ fontSize: type.body, fontWeight: 600, color: color.muted, lineHeight: '42px' }}>
          the {su.first.err} first failures
        </Rise>
        {su.causes.map((k, i) => (
          <Chip key={k.text} start={split + i * 26} tone={i === 0 ? color.accent : color.muted} style={{ color: color.ink, fontSize: type.body, height: 64 }}>
            <span style={{ fontWeight: 800, color: i === 0 ? color.accent : color.ink }}>{k.count}</span> {k.text}
          </Chip>
        ))}
      </div>
      <div style={{ position: 'absolute', left: space.margin, top: LABEL_Y + 10 }}>
        <Chip start={now + 20} tone={color.muted} style={{ color: color.ink }}>
          event-loop tests {su.loopTests.conformance}, file events {su.loopTests.fileEvents}
        </Chip>
      </div>
    </AbsoluteFill>
  );
};

// P10: the end card over the dissolving field.
export const Close: React.FC = () => {
  const frame = useCurrentFrame();
  const a = tw(frame, 0, 18);
  return (
    <AbsoluteFill>
      <div data-fit style={{ position: 'absolute', left: space.margin, top: band.contentTop + 20, width: 1480, boxSizing: 'border-box', padding: '34px 48px 40px', borderRadius: space.radius, background: `${color.bg}e6`, border: `2px solid ${color.line}`, opacity: a, ...noBreak }}>
        <div style={{ fontFamily: font.mono, fontSize: 132, fontWeight: 700, color: color.accent, letterSpacing: -5, lineHeight: '144px' }}>{product.name}</div>
        <div style={{ fontFamily: font.title, fontSize: 48, fontWeight: 700, lineHeight: '60px', marginTop: 24, letterSpacing: -1 }}>{product.tagline}</div>
        <Rise start={12} style={{ fontFamily: font.mono, fontSize: 50, fontWeight: 700, marginTop: 40 }}>
          {product.repo}
        </Rise>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 18, marginTop: 34 }}>
          <Chip start={22}>{product.license}</Chip>
          <Chip start={28}>{product.category}</Chip>
          <Chip start={34} tone={color.muted} style={{ color: color.ink }}>
            {product.event}
          </Chip>
        </div>
        <Rise start={42} style={{ fontFamily: font.mono, fontSize: type.body, color: color.ink, marginTop: 34, lineHeight: '46px' }}>
          patches · recipe · codelab
        </Rise>
        <Rise start={50} style={{ display: 'flex', alignItems: 'center', gap: 20, marginTop: 14, fontSize: type.body, fontWeight: 500, color: color.muted, lineHeight: '60px' }}>
          <span>built for and measured on</span>
          <QnxLogo height={60} />
          <span style={{ color: color.ink, fontWeight: 600 }}>8.0</span>
        </Rise>
      </div>
    </AbsoluteFill>
  );
};

const thumbGeometry: FieldGeometry = { count: 3000, cols: 75, width: 1280, height: 720, gridW: 1180, gx0: 0, groupCount: numbers.buckets.count, wallAt: numbers.maxclients.starts, channel: { x: 1226, y: 360, r: 36 } };

/** 1280x720 still for YouTube and Devpost: the field in faint buckets, one pulse on its way to the ring. */
export const Thumbnail: React.FC = () => (
  <Backdrop>
    <DotField
      geometry={thumbGeometry}
      built
      size={7}
      state={() => ({ dim: 1, wall: 0, groups: 0.55, lit: 0, ambient: 0, ring: 1 })}
      wakes={[{ index: 2278, at: -11, trail: true }]}
    />
    <div style={{ position: 'absolute', inset: 0, background: `linear-gradient(100deg, ${color.bg}f0 0%, ${color.bg}c4 40%, ${color.bg}00 72%)` }} />
    <div style={{ position: 'absolute', left: 64, top: 52, width: 980, ...noBreak }}>
      <div style={{ fontFamily: font.title, fontSize: 112, fontWeight: 800, color: color.accent, letterSpacing: -4, lineHeight: '116px' }}>Valkey on QNX 8.0</div>
      <div style={{ fontFamily: font.title, fontSize: 48, fontWeight: 700, color: color.ink, lineHeight: '60px', marginTop: 18, letterSpacing: -1 }}>an event loop built on ionotify</div>
      <div style={{ display: 'inline-flex', marginTop: 40, height: 76, alignItems: 'center', padding: '0 34px', borderRadius: 38, background: color.accent, color: color.accentInk, fontFamily: font.title, fontWeight: 800, fontSize: 40, letterSpacing: -0.5 }}>
        {fmt(numbers.connections.held)} clients, past {numbers.maxclients.starts}
      </div>
    </div>
    <div style={{ position: 'absolute', right: 56, bottom: 44, display: 'flex', alignItems: 'center', gap: 18, fontFamily: font.title, fontWeight: 700, fontSize: 40, color: color.ink }}>
      <QnxLogo height={64} />
      <span>8.0</span>
    </div>
  </Backdrop>
);
