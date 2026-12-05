// Entry point: fonts, styles and the app.
import '@fontsource/chakra-petch/500.css';
import '@fontsource/chakra-petch/600.css';
import '@fontsource/chakra-petch/700.css';
import '@fontsource/inter/400.css';
import '@fontsource/inter/600.css';
import '@fontsource/jetbrains-mono/500.css';
import '@fontsource/jetbrains-mono/700.css';
import './style.css';
import { App } from './game/app';

const app = new App();
(window as any).__app = app;
// The teaser capture script drives frames itself (deterministic GIF recording).
(window as any).__frame = (dt: number) => app.captureFrame(dt);
document.fonts?.ready.finally(() => app.start()) ?? app.start();
