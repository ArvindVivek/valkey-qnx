// Small shared pieces: backdrop, header, scene title, lower third, chips, the brand logo and captions.
// Common rules live here: text never wraps inside a word, boxes are checked at render time (LayoutGuard).
import React from 'react';
import { AbsoluteFill, cancelRender, Img, staticFile, useCurrentFrame } from 'remotion';
import manifest from '../generated/manifest.json';
import { band, brand, color, fade, font, H, space, tw, type, W } from './theme';
import { captionChunks, SceneSpec } from './timing';

export const hasBrand = (file: string) => (manifest.brand as string[]).includes(file);
export const hasVoiceover: boolean = manifest.voiceover;

/** Line-wrap rule for every text container: words are never split, hyphenation is off, lines balance. */
export const noBreak: React.CSSProperties = { overflowWrap: 'normal', hyphens: 'none', wordBreak: 'keep-all', textWrap: 'balance' } as React.CSSProperties;

/**
 * Render-time layout check. Every element marked `data-fit` must hold its content: if a word is wider than its
 * box (so it would have had to break mid-word) or a box sticks out of the safe margins while fully visible,
 * the render stops with a message naming the text.
 */
export const LayoutGuard: React.FC = () => {
  const frame = useCurrentFrame();
  React.useLayoutEffect(() => {
    document.querySelectorAll<HTMLElement>('[data-fit]').forEach((el) => {
      const name = (el.textContent ?? '').slice(0, 60);
      if (el.scrollWidth > el.clientWidth + 1 && el.clientWidth > 0) cancelRender(new Error(`layout: "${name}" is wider than its box (${el.scrollWidth} > ${el.clientWidth}) at frame ${frame}`));
      // effective opacity: this element's own times every ancestor's (a faded-out scene part is not checked)
      let eff = 1;
      for (let n: HTMLElement | null = el; n; n = n.parentElement) eff *= Number(getComputedStyle(n).opacity);
      if (eff < 0.99) return;
      const r = el.getBoundingClientRect();
      if (r.width && (r.left < space.margin - 2 || r.right > W - space.margin + 2) && el.dataset.fit !== 'free')
        cancelRender(new Error(`layout: "${name}" leaves the 80 px side margins (${Math.round(r.left)} to ${Math.round(r.right)}) at frame ${frame}`));
    });
  });
  return null;
};

export const Backdrop: React.FC<{ children?: React.ReactNode }> = ({ children }) => (
  <AbsoluteFill style={{ background: color.bg, fontFamily: font.sans, color: color.ink, ...noBreak }}>{children}</AbsoluteFill>
);

/**
 * The official QNX wordmark from video/assets/brand/ (falls back to plain text when the file is absent).
 * It is shown whole, in its own colors, and never larger than the file's native size.
 */
export const QnxLogo: React.FC<{ height: number; style?: React.CSSProperties }> = ({ height, style }) => {
  const b = brand.qnxLogoBox;
  const h = Math.min(height, b.h);
  if (!hasBrand(brand.qnxLogo)) return <span style={{ fontFamily: font.sans, fontWeight: 700, fontSize: h * 1.25, lineHeight: `${h}px`, letterSpacing: 1, ...style }}>QNX</span>;
  const k = h / b.h;
  return (
    <span style={{ display: 'inline-block', position: 'relative', width: b.w * k, height: h, overflow: 'hidden', flexShrink: 0, ...style }}>
      <Img src={staticFile(`brand/${brand.qnxLogo}`)} style={{ position: 'absolute', left: -b.x * k, top: -b.y * k, width: b.size * k, height: b.size * k, maxWidth: 'none' }} />
    </span>
  );
};

/** "running on QNX 8.0 in a QEMU guest": the persistent proof-of-target badge. */
export const TargetBadge: React.FC<{ before?: string; after: string; style?: React.CSSProperties }> = ({ before = 'running on', after, style }) => (
  <div style={{ display: 'flex', alignItems: 'center', gap: 14, height: band.headerH, padding: '0 22px', borderRadius: band.headerH / 2, border: `2px solid ${color.line}`, background: color.panel, fontFamily: font.sans, fontSize: type.small, fontWeight: 500, color: color.muted, whiteSpace: 'nowrap', boxSizing: 'border-box', ...style }}>
    <span>{before}</span>
    <QnxLogo height={24} />
    <span style={{ color: color.ink, fontWeight: 600 }}>{after}</span>
  </div>
);

export const Header: React.FC<{ product: string; label: string; target: string; opacity?: number }> = ({ product, label, target, opacity = 1 }) => (
  <div data-audit="chrome" style={{ position: 'absolute', left: space.margin, right: space.margin, top: band.headerY, height: band.headerH, display: 'flex', alignItems: 'center', justifyContent: 'space-between', opacity }}>
    <div style={{ display: 'flex', alignItems: 'baseline', gap: 18, whiteSpace: 'nowrap' }}>
      <span style={{ fontFamily: font.mono, fontWeight: 700, fontSize: 32, color: color.accent }}>{product}</span>
      <span style={{ fontSize: type.small, color: color.muted, fontWeight: 500 }}>{label}</span>
    </div>
    <TargetBadge after={target} />
  </div>
);

export const SceneTitle: React.FC<{ kicker?: string; title: string; start?: number; size?: number; width?: number; tracking?: number; style?: React.CSSProperties }> = ({ kicker, title, start = 0, size = type.title, width, tracking = -2, style }) => {
  const frame = useCurrentFrame();
  const a = tw(frame, start, 16);
  return (
    <div data-fit style={{ opacity: a, transform: `translateY(${(1 - a) * 16}px)`, width, ...noBreak, ...style }}>
      {kicker ? <div style={{ fontFamily: font.mono, fontSize: type.small, fontWeight: 700, color: color.accent, letterSpacing: 1, textTransform: 'uppercase', marginBottom: 10 }}>{kicker}</div> : null}
      <div style={{ fontFamily: font.title, fontSize: size, fontWeight: 800, lineHeight: 1.1, letterSpacing: tracking, color: color.ink }}>{title}</div>
    </div>
  );
};

export const LowerThird: React.FC<{ from: number; to: number; title: string; sub?: string }> = ({ from, to, title, sub }) => {
  const frame = useCurrentFrame();
  const a = fade(frame, from, to, 14);
  if (a <= 0) return null;
  return (
    <div data-fit style={{ position: 'absolute', left: space.margin, bottom: H - band.contentBottom + 12, padding: '14px 26px', borderLeft: `6px solid ${color.accent}`, background: `${color.panelHi}f2`, borderRadius: 6, opacity: a, transform: `translateX(${(1 - a) * -24}px)` }}>
      <div style={{ fontSize: type.body, fontWeight: 700, lineHeight: '44px' }}>{title}</div>
      {sub ? <div style={{ fontSize: type.small, color: color.muted, lineHeight: '38px' }}>{sub}</div> : null}
    </div>
  );
};

/** A pill label. With `end` it also leaves again (it must stay at least 1.8 s: see rules.ts). */
export const Chip: React.FC<{ children: React.ReactNode; start?: number; end?: number; tone?: string; filled?: boolean; mono?: boolean; style?: React.CSSProperties }> = ({ children, start = 0, end, tone = color.accent, filled, mono, style }) => {
  const frame = useCurrentFrame();
  const a = end === undefined ? tw(frame, start, 14) : fade(frame, start, end, 14);
  return (
    <div data-fit style={{ display: 'inline-flex', alignItems: 'center', gap: 12, height: 56, padding: '0 24px', borderRadius: 28, border: `2px solid ${tone}`, background: filled ? tone : color.bg, color: filled ? color.accentInk : tone, fontFamily: mono ? font.mono : font.sans, fontSize: type.small, fontWeight: 600, whiteSpace: 'nowrap', boxSizing: 'border-box', flexShrink: 0, opacity: a, transform: `translateY(${(1 - a) * 10}px)`, ...style }}>
      {children}
    </div>
  );
};

/** Text that fades and rises in at `start` (and optionally out at `end`). */
export const Rise: React.FC<{ start: number; end?: number; children: React.ReactNode; style?: React.CSSProperties; dy?: number; fit?: boolean }> = ({ start, end, children, style, dy = 16, fit }) => {
  const frame = useCurrentFrame();
  const a = end === undefined ? tw(frame, start, 16) : fade(frame, start, end, 14);
  return (
    <div data-fit={fit ? '' : undefined} style={{ opacity: a, transform: `translateY(${(1 - tw(frame, start, 16)) * dy}px)`, ...style }}>
      {children}
    </div>
  );
};

/** Burned-in captions built from the narration, used when there is no voiceover file. */
export const Captions: React.FC<{ scenes: SceneSpec[] }> = ({ scenes }) => {
  const frame = useCurrentFrame();
  const chunks = React.useMemo(() => scenes.flatMap((s) => captionChunks(s)), [scenes]);
  const c = chunks.find((k) => frame >= k.from && frame < k.to);
  if (!c) return null;
  const a = Math.min(tw(frame, c.from, 5), 1 - tw(frame, c.to - 4, 4));
  return (
    <div data-audit="chrome" style={{ position: 'absolute', left: 0, width: W, top: band.captionTop, height: band.captionBottom - band.captionTop, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <div data-fit="free" style={{ maxWidth: 1500, boxSizing: 'border-box', padding: '4px 28px', borderRadius: 12, background: `${color.bg}99`, textAlign: 'center', fontFamily: font.sans, fontSize: 40, fontWeight: 500, lineHeight: '58px', color: color.ink, opacity: a, ...noBreak, whiteSpace: 'pre-line' }}>
        {c.text}
      </div>
    </div>
  );
};
