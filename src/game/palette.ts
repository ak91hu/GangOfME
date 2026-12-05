// Color tokens from the style guide. Every color has a meaning: cyan is the present,
// magenta / amber / lime (and blue for a fifth loop) are the echoes, red is the enemy,
// green is extraction, gold is loot.
import { profile } from './save';

export const C = {
  bg: '#070B14',
  surface: '#141D33',
  stroke: '#2A3A5C',
  present: '#2EE6FF',
  enemy: '#FF3B4E',
  suspicion: '#FFD23F',
  exit: '#3DFF8A',
  loot: '#FFC83D',
  rare: '#4FA3FF',
  epic: '#B36BFF',
  text: '#E8EEF9',
  text2: '#8FA3C7',
};

const ECHO = ['#FF4FD8', '#FFB020', '#A3FF4F', '#4FA3FF', '#FF8A3D'];
const ECHO_CB: Record<string, string[]> = {
  deut: ['#FF4FD8', '#FFB020', '#E8EEF9', '#4FA3FF', '#B36BFF'],
  prot: ['#FF66E0', '#F5C400', '#E8EEF9', '#4FA3FF', '#B36BFF'],
  trit: ['#FF4F8A', '#FFB020', '#A3FF4F', '#E8EEF9', '#B36BFF'],
};
/** Shape glyphs so echoes are distinguishable without color: I ▲, II ■, III ◆, IV ●. */
export const GLYPH = ['▲', '■', '◆', '●', '★'];

export function echoColor(loop: number): string {
  const cb = profile.settings.colorblind;
  const pal = cb !== 'none' ? ECHO_CB[cb] : ECHO;
  return pal[loop % pal.length];
}

/** Color of a unit: the live present is always cyan. */
export function unitColor(loop: number, isPresent: boolean): string {
  return isPresent ? C.present : echoColor(loop);
}

export function hexA(hex: string, a: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

export const ROMAN = ['I', 'II', 'III', 'IV', 'V'];
