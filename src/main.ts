// Entry point: fonts, styles and the app.
import '@fontsource/caveat/700.css';
import '@fontsource/chakra-petch/500.css';
import '@fontsource/chakra-petch/600.css';
import '@fontsource/chakra-petch/700.css';
import '@fontsource/inter/400.css';
import '@fontsource/inter/600.css';
import '@fontsource/jetbrains-mono/500.css';
import '@fontsource/jetbrains-mono/700.css';
import './style.css';
import { App } from './game/app';

const lab = new URLSearchParams(location.search).get('lab');
if (lab !== null) {
  // dev model lab: studio lineup of every character model
  document.fonts.load('700 20px "Chakra Petch"').finally(() => import('./game/gfx/lab').then((m) => m.runLab(lab)));
} else {
  const app = new App();
  (window as any).__app = app;
  // The teaser capture script drives frames itself (deterministic GIF recording).
  (window as any).__frame = (dt: number) => app.captureFrame(dt);
  // canvas-only fonts are not loaded by document.fonts.ready: request them explicitly
  Promise.all(['700 20px Caveat', '700 20px "Chakra Petch"', '700 20px "JetBrains Mono"', '600 20px Inter'].map((f) => document.fonts.load(f).catch(() => null)))
    .then(() => document.fonts.ready)
    .finally(() => app.start());
}
