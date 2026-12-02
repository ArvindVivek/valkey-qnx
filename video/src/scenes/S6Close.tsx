// Scene 6: the end card over the dimmed field, and the 1280x720 thumbnail still.
import React from 'react';
import { AbsoluteFill, useCurrentFrame } from 'remotion';
import { numbers, product } from '../data';
import { DotField, FieldGeometry } from '../kit/DotField';
import { band, color, font, space, tw, type } from '../kit/theme';
import { Backdrop, Chip, QnxLogo, Rise, noBreak } from '../kit/UI';

export const S6Close: React.FC = () => {
  const frame = useCurrentFrame();
  const a = tw(frame, 0, 18);
  return (
    <AbsoluteFill>
      <div data-fit style={{ position: 'absolute', left: space.margin, top: band.contentTop + 20, width: 1480, boxSizing: 'border-box', padding: '34px 48px 40px', borderRadius: space.radius, background: `${color.bg}e6`, border: `2px solid ${color.line}`, opacity: a, ...noBreak }}>
        <div style={{ fontFamily: font.mono, fontSize: 132, fontWeight: 700, color: color.accent, letterSpacing: -5, lineHeight: '144px' }}>{product.name}</div>
        <div style={{ fontFamily: font.title, fontSize: 48, fontWeight: 700, lineHeight: '60px', marginTop: 8, letterSpacing: -1 }}>{product.tagline}</div>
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
          patches · logs · codelab
        </Rise>
        <Rise start={50} style={{ display: 'flex', alignItems: 'center', gap: 20, marginTop: 14, fontSize: type.body, fontWeight: 500, color: color.muted, lineHeight: '60px' }}>
          <span>every number is in evidence/ · built for and measured on</span>
          <QnxLogo height={60} />
          <span style={{ color: color.ink, fontWeight: 600 }}>8.0</span>
        </Rise>
      </div>
    </AbsoluteFill>
  );
};

const thumbGeometry: FieldGeometry = { count: 3000, cols: 75, width: 1280, height: 720, gridW: 1180, gx0: 0, groupCount: 256, wallAt: 256, channel: { x: 1226, y: 360, r: 36 } };

/** 1280x720 still for YouTube and Devpost: the dot field in 256 faint groups, one pulse on its way to the ring. */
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
      <div style={{ display: 'inline-flex', marginTop: 40, height: 76, alignItems: 'center', padding: '0 34px', borderRadius: 38, background: color.accent2, color: color.accentInk, fontFamily: font.title, fontWeight: 800, fontSize: 40, letterSpacing: -0.5 }}>select stops at {numbers.selectLimit.descriptors}</div>
    </div>
    <div style={{ position: 'absolute', right: 56, bottom: 44, display: 'flex', alignItems: 'center', gap: 18, fontFamily: font.title, fontWeight: 700, fontSize: 40, color: color.ink }}>
      <QnxLogo height={64} />
      <span>8.0</span>
    </div>
  </Backdrop>
);
