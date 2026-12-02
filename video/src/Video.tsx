// The whole video: the dot field under everything, one Sequence per scene from data.ts, a persistent header,
// and either the recorded voiceover (when video/voiceover.mp3 exists) or burned-in captions (when it does not).
import React from 'react';
import { Audio, Sequence, staticFile, useCurrentFrame } from 'remotion';
import { product, scenes } from './data';
import { DotField } from './kit/DotField';
import { fade, FPS } from './kit/theme';
import { sceneFrames, sceneFrom } from './kit/timing';
import { Backdrop, Captions, hasVoiceover, Header, LayoutGuard } from './kit/UI';
import { fieldState, wakes } from './scenes/field';
import { FIELD, fieldGeometry } from './scenes/layout';
import { S1Problem } from './scenes/S1Problem';
import { S2Failure } from './scenes/S2Failure';
import { S3Qnx } from './scenes/S3Qnx';
import { S4Result } from './scenes/S4Result';
import { S5Numbers } from './scenes/S5Numbers';
import { S6Close } from './scenes/S6Close';

// Scene id -> picture. `hardIn` skips the fade-in (the first scene must be full at frame 0).
const pictures: Record<string, { C: React.FC; hardIn?: boolean }> = {
  problem: { C: S1Problem, hardIn: true },
  failure: { C: S2Failure },
  qnx: { C: S3Qnx },
  result: { C: S4Result },
  numbers: { C: S5Numbers },
  close: { C: S6Close },
};

export const totalFrames = Math.round(scenes[scenes.length - 1].end * FPS);

// Scene changes are a 14-frame dissolve; the dot field underneath never leaves.
const SceneWrap: React.FC<{ dur: number; hardIn?: boolean; last?: boolean; children: React.ReactNode }> = ({ dur, hardIn, last, children }) => {
  const frame = useCurrentFrame();
  const a = fade(frame, hardIn ? -100 : 0, last ? dur + 100 : dur, 14);
  return <div style={{ position: 'absolute', inset: 0, opacity: a }}>{children}</div>;
};

export type VideoProps = { captions: 'auto' | 'on' | 'off' };

export const Video: React.FC<VideoProps> = ({ captions }) => {
  const frame = useCurrentFrame();
  const current = scenes.find((s) => frame >= sceneFrom(s) && frame < sceneFrom(s) + sceneFrames(s)) ?? scenes[scenes.length - 1];
  const showCaptions = captions === 'on' || (captions === 'auto' && !hasVoiceover);
  return (
    <Backdrop>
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
      <Header product={product.name} label={current.label} target={product.target} />
      {showCaptions ? <Captions scenes={scenes} /> : null}
      {hasVoiceover ? <Audio src={staticFile('voiceover.wav')} /> : null}
      <LayoutGuard />
    </Backdrop>
  );
};
