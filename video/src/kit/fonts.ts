// Fonts are bundled from npm (no network at render time) so Windows and macOS render the same glyphs.
import '@fontsource/inter/400.css';
import '@fontsource/inter/500.css';
import '@fontsource/inter/600.css';
import '@fontsource/manrope/500.css';
import '@fontsource/manrope/700.css';
import '@fontsource/manrope/800.css';
import '@fontsource/fira-code/400.css';
import '@fontsource/fira-code/600.css';
import '@fontsource/fira-code/700.css';
import { continueRender, delayRender } from 'remotion';

if (typeof document !== 'undefined') {
  const handle = delayRender('loading fonts');
  const faces = ['400 30px Inter', '500 30px Inter', '600 30px Inter', '500 30px Manrope', '700 30px Manrope', '800 30px Manrope', '400 30px "Fira Code"', '600 30px "Fira Code"', '700 30px "Fira Code"'];
  Promise.all(faces.map((f) => document.fonts.load(f)))
    .then(() => document.fonts.ready)
    .then(() => continueRender(handle))
    .catch(() => continueRender(handle));
}
