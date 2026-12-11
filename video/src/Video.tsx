// The whole video: the dot field under everything, one Sequence per scene from data.ts, the header band over
// graphic scenes (the target badge alone over take scenes), and either the recorded voiceover (when video/voiceover.mp3 exists) or burned-in captions (when it does not).
import React from 'react';
import { Audio, Sequence, staticFile, useCurrentFrame } from 'remotion';
import { product, scenes } from './data';
import { DotField } from './kit/DotField';
import { fade, FPS } from './kit/theme';
import { sceneFrames, sceneFrom } from './kit/timing';
import { LayoutAudit } from './kit/Audit';
import { Backdrop, Captions, hasVoiceover, Header, LayoutGuard, TargetBadge } from './kit/UI';
import { fieldState, wakes } from './scenes/field';
import { FIELD, fieldGeometry } from './scenes/layout';
import { Buckets, Close, Ratios, Suite } from './scenes/GraphicScenes';
import { Answers, Cold, Msgsend, Past, Race, Wall } from './scenes/TakeScenes';

// Scene id -> picture. `hardIn` skips the fade-in (the first scene must be full at frame 0). `take`: the scene
// plays a stretch of the recorded take, so the header band gives way to the take's own status line.
const pictures: Record<string, { C: React.FC; hardIn?: boolean; take?: boolean }> = {
  cold: { C: Cold, hardIn: true, take: true },
  wall: { C: Wall, take: true },
  buckets: { C: Buckets },
  past: { C: Past, take: true },
  answers: { C: Answers, take: true },
  msgsend: { C: Msgsend, take: true },
  race: { C: Race, take: true },
  ratios: { C: Ratios },
  suite: { C: Suite },
  close: { C: Close },
};

/** The badge over the take's status line: inside the take's top-right corner (take area x 138 to 1781). */
const TAKE_BADGE = { right: 138 + 10, top: 4, h: 44 };

export const totalFrames = Math.round(scenes[scenes.length - 1].end * FPS);

// Scene changes are a 14-frame dissolve; the dot field underneath never leaves.
const SceneWrap: React.FC<{ dur: number; hardIn?: boolean; last?: boolean; children: React.ReactNode }> = ({ dur, hardIn, last, children }) => {
  const frame = useCurrentFrame();
  const a = fade(frame, hardIn ? -100 : 0, last ? dur + 100 : dur, 14);
  return <div style={{ position: 'absolute', inset: 0, opacity: a }}>{children}</div>;
};

export type VideoProps = { captions: 'auto' | 'on' | 'off'; audit?: boolean };

export const Video: React.FC<VideoProps> = ({ captions, audit }) => {
  const frame = useCurrentFrame();
  const current = scenes.find((s) => frame >= sceneFrom(s) && frame < sceneFrom(s) + sceneFrames(s)) ?? scenes[scenes.length - 1];
  const showCaptions = captions === 'on' || (captions === 'auto' && !hasVoiceover);
  return (
    <Backdrop>
      <div id="valkey-root" style={{ position: 'absolute', inset: 0 }}>
      <div style={{ position: 'absolute', left: FIELD.x, top: FIELD.y, width: FIELD.w, height: FIELD.h }}>
        <DotField geometry={fieldGeometry} state={fieldState} wakes={wakes} />
      </div>
      {scenes.map((s, i) => {
        const p = pictures[s.id];
        if (!p) throw new Error(`no picture for scene "${s.id}"`);
        const dur = sceneFrames(s);
        return (
          <Sequence key={s.id} from={sceneFrom(s)} durationInFrames={dur} name={s.id}>
            <SceneWrap dur={dur} hardIn={p.hardIn} last={i === scenes.length - 1}>
              <p.C />
            </SceneWrap>
          </Sequence>
        );
      })}
      {pictures[current.id]?.take ? (
        // Over the right half of the take's status line, which tmux leaves empty for it (take/tmux.conf).
        <div data-audit="chrome" style={{ position: 'absolute', right: TAKE_BADGE.right, top: TAKE_BADGE.top }}>
          <TargetBadge after={product.target} style={{ height: TAKE_BADGE.h, fontSize: 28, padding: '0 16px', gap: 10 }} />
        </div>
      ) : current.label ? (
        <Header product={product.name} label={current.label} target={product.target} />
      ) : null}
      {showCaptions ? <Captions scenes={scenes} /> : null}
      {audit ? <LayoutAudit rootId="valkey-root" /> : null}
      </div>
      {hasVoiceover ? <Audio src={staticFile('voiceover.wav')} /> : null}
      <LayoutGuard />
    </Backdrop>
  );
};
