// Material UI kit for canvas HUD elements, following the art direction:
// brushed-metal frames with micro-scratches and a 1 px edge light, refractive dark
// glass, engraved rubber keycaps, cassette labels with handwritten numbers, a
// mechanical rolling tape counter, VHS reels and a liquid-light glass ring.
import { hexA } from '../palette';

type Ctx = CanvasRenderingContext2D;

export const FONT = {
  ui: '"Chakra Petch", sans-serif',
  mono: '"JetBrains Mono", monospace',
  body: 'Inter, sans-serif',
  hand: 'Caveat, "Chakra Petch", cursive',
};

let brushed: HTMLCanvasElement | null = null;
/** Horizontal brushed-metal texture (cached). */
function brushedCanvas(): HTMLCanvasElement {
  if (brushed) return brushed;
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 128;
  const x = c.getContext('2d')!;
  x.fillStyle = '#3b414b';
  x.fillRect(0, 0, c.width, c.height);
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 900; i++) {
    const y = rnd() * c.height;
    const l = 30 + rnd() * 260;
    const v = Math.floor(40 + rnd() * 70);
    x.strokeStyle = `rgba(${v + 30},${v + 34},${v + 42},${0.08 + rnd() * 0.18})`;
    x.lineWidth = 0.6 + rnd() * 0.8;
    x.beginPath();
    const sx = rnd() * c.width;
    x.moveTo(sx, y);
    x.lineTo(sx + l, y + (rnd() - 0.5) * 0.6);
    x.stroke();
  }
  brushed = c;
  return c;
}

const patterns = new WeakMap<Ctx, CanvasPattern>();
function brushedPattern(ctx: Ctx): CanvasPattern {
  let p = patterns.get(ctx);
  if (!p) {
    p = ctx.createPattern(brushedCanvas(), 'repeat')!;
    patterns.set(ctx, p);
  }
  return p;
}

export function rr(ctx: Ctx, x: number, y: number, w: number, h: number, r: number): void {
  r = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function hash(a: number, b: number): number {
  let h = (Math.round(a) * 374761393 + Math.round(b) * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function screw(ctx: Ctx, x: number, y: number, r = 2.6): void {
  const g = ctx.createRadialGradient(x - r * 0.4, y - r * 0.4, 0, x, y, r);
  g.addColorStop(0, '#c9ced6');
  g.addColorStop(1, '#3a3f47');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(10,12,16,0.8)';
  ctx.lineWidth = 0.9;
  const a = hash(x, y) * Math.PI;
  ctx.beginPath();
  ctx.moveTo(x - Math.cos(a) * r * 0.7, y - Math.sin(a) * r * 0.7);
  ctx.lineTo(x + Math.cos(a) * r * 0.7, y + Math.sin(a) * r * 0.7);
  ctx.stroke();
}

/**
 * A brushed-metal frame holding a dark glass pane. Returns the inner (glass) rect.
 * `accent` tints the edge light.
 */
export function metalPanel(ctx: Ctx, x: number, y: number, w: number, h: number, opt: { r?: number; border?: number; accent?: string; screws?: boolean; glassAlpha?: number } = {}): { x: number; y: number; w: number; h: number } {
  const r = opt.r ?? 10;
  const b = opt.border ?? 5;
  ctx.save();
  // drop shadow
  ctx.shadowColor = 'rgba(0,0,0,0.65)';
  ctx.shadowBlur = 18;
  ctx.shadowOffsetY = 6;
  rr(ctx, x, y, w, h, r);
  ctx.fillStyle = '#2b3038';
  ctx.fill();
  ctx.restore();
  // brushed metal
  ctx.save();
  rr(ctx, x, y, w, h, r);
  ctx.clip();
  ctx.fillStyle = brushedPattern(ctx);
  ctx.fillRect(x, y, w, h);
  const sh = ctx.createLinearGradient(0, y, 0, y + h);
  sh.addColorStop(0, 'rgba(255,255,255,0.22)');
  sh.addColorStop(0.45, 'rgba(255,255,255,0.03)');
  sh.addColorStop(1, 'rgba(0,0,0,0.35)');
  ctx.fillStyle = sh;
  ctx.fillRect(x, y, w, h);
  // micro scratches
  ctx.strokeStyle = 'rgba(255,255,255,0.10)';
  ctx.lineWidth = 0.6;
  for (let i = 0; i < Math.round((w + h) / 40); i++) {
    const sx = x + hash(x + i, y) * w;
    const sy = y + hash(y + i, x) * h;
    const a = hash(i, w) * Math.PI;
    const l = 4 + hash(w, i) * 16;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(sx + Math.cos(a) * l, sy + Math.sin(a) * l);
    ctx.stroke();
  }
  ctx.restore();
  // 1 px edge light
  const el = ctx.createLinearGradient(0, y, 0, y + h);
  el.addColorStop(0, opt.accent ? hexA(opt.accent, 0.9) : 'rgba(255,255,255,0.55)');
  el.addColorStop(0.5, 'rgba(255,255,255,0.08)');
  el.addColorStop(1, 'rgba(0,0,0,0.5)');
  ctx.strokeStyle = el;
  ctx.lineWidth = 1;
  rr(ctx, x + 0.5, y + 0.5, w - 1, h - 1, r);
  ctx.stroke();
  // glass pane
  const gx = x + b;
  const gy = y + b;
  const gw = w - b * 2;
  const gh = h - b * 2;
  glass(ctx, gx, gy, gw, gh, Math.max(2, r - b + 1), opt.glassAlpha ?? 0.86);
  if (opt.screws !== false && w > 60 && h > 40) {
    for (const [sx, sy] of [[x + b / 2 + 0.5, y + b / 2 + 0.5], [x + w - b / 2 - 0.5, y + b / 2 + 0.5], [x + b / 2 + 0.5, y + h - b / 2 - 0.5], [x + w - b / 2 - 0.5, y + h - b / 2 - 0.5]]) {
      if (r > b * 1.5) continue;
      screw(ctx, sx, sy, Math.min(2.4, b * 0.45));
    }
  }
  return { x: gx, y: gy, w: gw, h: gh };
}

/** Dark refractive glass with a diagonal sheen and an inner top shadow. */
export function glass(ctx: Ctx, x: number, y: number, w: number, h: number, r: number, alpha = 0.82, tint?: string): void {
  ctx.save();
  rr(ctx, x, y, w, h, r);
  const base = ctx.createLinearGradient(0, y, 0, y + h);
  base.addColorStop(0, `rgba(10,16,28,${alpha})`);
  base.addColorStop(1, `rgba(4,7,13,${Math.min(1, alpha + 0.08)})`);
  ctx.fillStyle = base;
  ctx.fill();
  ctx.clip();
  if (tint) {
    const tg = ctx.createRadialGradient(x + w * 0.2, y, 0, x + w * 0.2, y, Math.max(w, h));
    tg.addColorStop(0, hexA(tint, 0.18));
    tg.addColorStop(1, hexA(tint, 0));
    ctx.fillStyle = tg;
    ctx.fillRect(x, y, w, h);
  }
  // sheen
  const s = ctx.createLinearGradient(x, y, x + w * 0.6, y + h);
  s.addColorStop(0, 'rgba(255,255,255,0.09)');
  s.addColorStop(0.35, 'rgba(255,255,255,0.025)');
  s.addColorStop(0.36, 'rgba(255,255,255,0)');
  ctx.fillStyle = s;
  ctx.fillRect(x, y, w, h);
  // inner shadow at the top
  const ish = ctx.createLinearGradient(0, y, 0, y + 8);
  ish.addColorStop(0, 'rgba(0,0,0,0.55)');
  ish.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = ish;
  ctx.fillRect(x, y, w, 8);
  ctx.restore();
  ctx.strokeStyle = 'rgba(160,190,230,0.14)';
  ctx.lineWidth = 1;
  rr(ctx, x + 0.5, y + 0.5, w - 1, h - 1, r);
  ctx.stroke();
}

/** Glossy capsule label ("pill") with a colored glow. Returns its width. */
export function pill(ctx: Ctx, cx: number, cy: number, text: string, color: string, opt: { size?: number; icon?: string; align?: 'center' | 'left' | 'right'; solid?: boolean; alpha?: number } = {}): number {
  const size = opt.size ?? 13;
  const a = opt.alpha ?? 1;
  ctx.font = `700 ${size}px ${FONT.ui}`;
  const icon = opt.icon ?? '';
  const iw = icon ? size * 1.5 : 0;
  const tw = ctx.measureText(text).width;
  const w = tw + iw + size * 1.8;
  const h = size * 2.1;
  const x = opt.align === 'left' ? cx : opt.align === 'right' ? cx - w : cx - w / 2;
  const y = cy - h / 2;
  ctx.save();
  ctx.globalAlpha = a;
  ctx.shadowColor = hexA(color, 0.6);
  ctx.shadowBlur = 14;
  rr(ctx, x, y, w, h, h / 2);
  const g = ctx.createLinearGradient(0, y, 0, y + h);
  if (opt.solid) {
    g.addColorStop(0, hexA(color, 0.95));
    g.addColorStop(1, hexA(color, 0.75));
  } else {
    g.addColorStop(0, 'rgba(22,28,40,0.92)');
    g.addColorStop(1, 'rgba(8,11,18,0.92)');
  }
  ctx.fillStyle = g;
  ctx.fill();
  ctx.shadowBlur = 0;
  // tint + gloss
  ctx.save();
  ctx.clip();
  if (!opt.solid) {
    ctx.fillStyle = hexA(color, 0.14);
    ctx.fillRect(x, y, w, h);
  }
  const gl = ctx.createLinearGradient(0, y, 0, y + h * 0.55);
  gl.addColorStop(0, 'rgba(255,255,255,0.22)');
  gl.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = gl;
  ctx.fillRect(x, y, w, h * 0.55);
  ctx.restore();
  ctx.strokeStyle = hexA(color, 0.95);
  ctx.lineWidth = 1.2;
  rr(ctx, x + 0.6, y + 0.6, w - 1.2, h - 1.2, h / 2);
  ctx.stroke();
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  const tc = opt.solid ? '#0a0d14' : color;
  if (icon) {
    ctx.fillStyle = tc;
    ctx.font = `800 ${size * 1.05}px ${FONT.ui}`;
    ctx.fillText(icon, x + size * 0.9, cy + 0.5);
  }
  ctx.fillStyle = opt.solid ? tc : '#f2f6ff';
  ctx.font = `700 ${size}px ${FONT.ui}`;
  ctx.fillText(text, x + size * 0.9 + iw, cy + 0.5);
  ctx.textBaseline = 'alphabetic';
  ctx.restore();
  return w;
}

/** Engraved text: dark offset below, a faint highlight above, then the ink. */
export function engraved(ctx: Ctx, text: string, x: number, y: number, color = '#c9d2e0'): void {
  const f = ctx.fillStyle;
  ctx.fillStyle = 'rgba(0,0,0,0.85)';
  ctx.fillText(text, x, y + 1);
  ctx.fillStyle = 'rgba(255,255,255,0.12)';
  ctx.fillText(text, x, y - 0.8);
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
  ctx.fillStyle = f;
}

/**
 * Rubber keycap / touch button with a metal ring: round when `round`, else a soft square.
 * `pressed` sinks it (0.96 scale, 2 px).
 */
export function rubberButton(ctx: Ctx, cx: number, cy: number, r: number, opt: { label: string; sub?: string; color?: string; enabled?: boolean; pressed?: boolean; round?: boolean; count?: number | null; progress?: number; glyphSize?: number }): void {
  const en = opt.enabled !== false;
  const col = opt.color ?? '#e8eef9';
  const k = opt.pressed ? 0.96 : 1;
  const py = opt.pressed ? 2 : 0;
  ctx.save();
  ctx.translate(cx, cy + py);
  ctx.scale(k, k);
  const round = opt.round !== false;
  const shape = (rad: number) => {
    if (round) {
      ctx.beginPath();
      ctx.arc(0, 0, rad, 0, Math.PI * 2);
    } else rr(ctx, -rad, -rad, rad * 2, rad * 2, rad * 0.32);
  };
  // shadow
  ctx.shadowColor = 'rgba(0,0,0,0.7)';
  ctx.shadowBlur = 12;
  ctx.shadowOffsetY = opt.pressed ? 1 : 4;
  shape(r);
  ctx.fillStyle = '#1b1f25';
  ctx.fill();
  ctx.shadowColor = 'transparent';
  // metal ring
  const ring = ctx.createLinearGradient(0, -r, 0, r);
  ring.addColorStop(0, '#d3d8df');
  ring.addColorStop(0.5, '#59606b');
  ring.addColorStop(1, '#a0a7b2');
  ctx.fillStyle = ring;
  shape(r);
  ctx.fill();
  // rubber dome
  const rb = ctx.createRadialGradient(-r * 0.3, -r * 0.4, r * 0.1, 0, 0, r * 0.95);
  rb.addColorStop(0, en ? '#3a404a' : '#262a30');
  rb.addColorStop(1, '#0c0e11');
  ctx.fillStyle = rb;
  shape(r * 0.86);
  ctx.fill();
  // coloured rim light when active
  if (en) {
    ctx.strokeStyle = hexA(col, 0.55);
    ctx.lineWidth = 1.5;
    shape(r * 0.86);
    ctx.stroke();
  }
  // progress arc (cooldown / charge)
  if (opt.progress !== undefined) {
    ctx.strokeStyle = 'rgba(0,0,0,0.6)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(0, 0, r + 4, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = col;
    ctx.shadowColor = col;
    ctx.shadowBlur = 8;
    ctx.beginPath();
    ctx.arc(0, 0, r + 4, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.max(0, Math.min(1, opt.progress)));
    ctx.stroke();
    ctx.shadowBlur = 0;
  }
  // engraved glyph
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const gs = opt.glyphSize ?? r * 0.62;
  ctx.font = `800 ${gs}px ${FONT.ui}`;
  engraved(ctx, opt.label, 0, opt.sub ? -r * 0.12 : 1, en ? col : 'rgba(150,160,175,0.45)');
  if (opt.sub) {
    ctx.font = `700 ${Math.max(8, r * 0.26)}px ${FONT.ui}`;
    engraved(ctx, opt.sub, 0, r * 0.42, en ? 'rgba(220,228,240,0.8)' : 'rgba(150,160,175,0.35)');
  }
  // count badge
  if (opt.count !== undefined && opt.count !== null) {
    const bx = r * 0.72;
    const by = -r * 0.72;
    const br = Math.max(7, r * 0.3);
    ctx.fillStyle = en ? col : '#3a404a';
    ctx.beginPath();
    ctx.arc(bx, by, br, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#0a0d14';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = '#0a0d14';
    ctx.font = `800 ${br * 1.2}px ${FONT.mono}`;
    ctx.fillText(String(opt.count), bx, by + 0.5);
  }
  ctx.textBaseline = 'alphabetic';
  ctx.restore();
}

/** Mechanical counter: digits on rolling drums; `roll` (0..1) animates the last drum. */
export function mechCounter(ctx: Ctx, x: number, y: number, text: string, dw: number, dh: number, roll = 0): number {
  let cx = x;
  const digits = [...text];
  const lastDigit = digits.reduce((acc, ch, i) => (/\d/.test(ch) ? i : acc), -1);
  digits.forEach((ch, i) => {
    if (!/\d/.test(ch)) {
      ctx.fillStyle = '#d8d2c0';
      ctx.font = `700 ${dh * 0.7}px ${FONT.mono}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(ch, cx + dw * 0.22, y + dh / 2);
      cx += dw * 0.45;
      return;
    }
    // drum window
    rr(ctx, cx, y, dw, dh, 3);
    ctx.fillStyle = '#07080a';
    ctx.fill();
    ctx.save();
    rr(ctx, cx + 1, y + 1, dw - 2, dh - 2, 2);
    ctx.clip();
    const drum = ctx.createLinearGradient(0, y, 0, y + dh);
    drum.addColorStop(0, '#08090b');
    drum.addColorStop(0.5, '#23262c');
    drum.addColorStop(1, '#08090b');
    ctx.fillStyle = drum;
    ctx.fillRect(cx, y, dw, dh);
    const d = Number(ch);
    const off = i === lastDigit ? roll : 0;
    ctx.font = `700 ${dh * 0.72}px ${FONT.mono}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const [k, v] of [[0, d], [1, (d + 1) % 10], [-1, (d + 9) % 10]] as const) {
      const yy = y + dh / 2 + (k - off) * dh * 0.92;
      ctx.fillStyle = '#ece6d4';
      ctx.fillText(String(v), cx + dw / 2, yy + 1);
    }
    // cylinder shading over the digits
    const shade = ctx.createLinearGradient(0, y, 0, y + dh);
    shade.addColorStop(0, 'rgba(0,0,0,0.85)');
    shade.addColorStop(0.28, 'rgba(0,0,0,0)');
    shade.addColorStop(0.72, 'rgba(0,0,0,0)');
    shade.addColorStop(1, 'rgba(0,0,0,0.85)');
    ctx.fillStyle = shade;
    ctx.fillRect(cx, y, dw, dh);
    // glass glint
    ctx.fillStyle = 'rgba(255,255,255,0.06)';
    ctx.fillRect(cx, y + dh * 0.18, dw, dh * 0.12);
    ctx.restore();
    cx += dw + 2;
  });
  ctx.textBaseline = 'alphabetic';
  return cx - x;
}

/** VHS tape reel with spokes; `tape` 0..1 is how much tape is wound on it. */
export function reel(ctx: Ctx, cx: number, cy: number, r: number, angle: number, tape = 0.5): void {
  ctx.save();
  ctx.translate(cx, cy);
  // window
  ctx.fillStyle = 'rgba(0,0,0,0.75)';
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fill();
  // tape pack
  const tr = r * (0.42 + 0.5 * tape);
  const tg = ctx.createRadialGradient(0, 0, r * 0.3, 0, 0, tr);
  tg.addColorStop(0, '#2a1d15');
  tg.addColorStop(1, '#4a3424');
  ctx.fillStyle = tg;
  ctx.beginPath();
  ctx.arc(0, 0, tr, 0, Math.PI * 2);
  ctx.fill();
  // hub
  ctx.rotate(angle);
  ctx.fillStyle = '#e8e4da';
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.4, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#16181c';
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3;
    ctx.beginPath();
    ctx.arc(Math.cos(a) * r * 0.27, Math.sin(a) * r * 0.27, r * 0.07, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.12, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  ctx.strokeStyle = 'rgba(255,255,255,0.18)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.stroke();
}

/** Liquid light in a glass tube bent into a ring (Time Fracture meter). */
export function liquidRing(ctx: Ctx, cx: number, cy: number, r: number, frac: number, color: string, t: number, full: boolean): void {
  const tube = Math.max(6, r * 0.24);
  ctx.save();
  // tube body
  ctx.lineWidth = tube + 4;
  ctx.strokeStyle = 'rgba(8,12,20,0.85)';
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.stroke();
  ctx.lineWidth = tube;
  ctx.strokeStyle = 'rgba(120,150,200,0.12)';
  ctx.stroke();
  // liquid
  const f = Math.max(0, Math.min(1, frac));
  if (f > 0) {
    const a0 = -Math.PI / 2;
    const a1 = a0 + Math.PI * 2 * f;
    ctx.shadowColor = color;
    ctx.shadowBlur = full ? 20 + 8 * Math.sin(t * 6) : 10;
    ctx.strokeStyle = color;
    ctx.lineWidth = tube * 0.72;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(cx, cy, r, a0, a1);
    ctx.stroke();
    ctx.shadowBlur = 0;
    // flowing highlights inside the liquid
    ctx.strokeStyle = 'rgba(255,255,255,0.55)';
    ctx.lineWidth = tube * 0.16;
    ctx.setLineDash([tube * 0.6, tube * 1.8]);
    ctx.lineDashOffset = -t * 30;
    ctx.beginPath();
    ctx.arc(cx, cy, r - tube * 0.12, a0, a1);
    ctx.stroke();
    ctx.setLineDash([]);
    // meniscus
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(cx + Math.cos(a1) * r, cy + Math.sin(a1) * r, tube * 0.28, 0, Math.PI * 2);
    ctx.fill();
  }
  // glass highlight
  ctx.lineCap = 'butt';
  ctx.strokeStyle = 'rgba(255,255,255,0.28)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.arc(cx, cy, r + tube / 2, Math.PI * 1.1, Math.PI * 1.6);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx, cy, r - tube / 2, Math.PI * 1.15, Math.PI * 1.45);
  ctx.stroke();
  ctx.restore();
}

/** Segmented bar (health, cargo). */
export function segBar(ctx: Ctx, x: number, y: number, w: number, h: number, n: number, frac: number, color: string): void {
  const gap = 2;
  const sw = (w - gap * (n - 1)) / n;
  const filled = frac * n;
  for (let i = 0; i < n; i++) {
    const sx = x + i * (sw + gap);
    rr(ctx, sx, y, sw, h, 1.5);
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    ctx.fill();
    const k = Math.max(0, Math.min(1, filled - i));
    if (k <= 0) continue;
    ctx.save();
    ctx.shadowColor = color;
    ctx.shadowBlur = 6;
    const g = ctx.createLinearGradient(0, y, 0, y + h);
    g.addColorStop(0, '#ffffff');
    g.addColorStop(0.25, color);
    g.addColorStop(1, hexA(color, 0.7));
    ctx.fillStyle = g;
    rr(ctx, sx, y, sw * k, h, 1.5);
    ctx.fill();
    ctx.restore();
  }
}

/**
 * VHS cassette chip for a loop: black shell, a cream paper label with a colored band,
 * a handwritten roman numeral and the kit name. Returns nothing; the caller owns hit rects.
 */
export function cassette(ctx: Ctx, x: number, y: number, w: number, h: number, opt: { color: string; numeral: string; glyph: string; name: string; status: string; statusColor: string; present: boolean; hp: number; dim: boolean }): void {
  ctx.save();
  ctx.globalAlpha = opt.dim ? 0.55 : 1;
  // shell
  ctx.shadowColor = opt.present ? hexA(opt.color, 0.7) : 'rgba(0,0,0,0.6)';
  ctx.shadowBlur = opt.present ? 16 : 10;
  ctx.shadowOffsetY = opt.present ? 0 : 3;
  rr(ctx, x, y, w, h, 5);
  const shell = ctx.createLinearGradient(0, y, 0, y + h);
  shell.addColorStop(0, '#2a2d33');
  shell.addColorStop(1, '#0d0e11');
  ctx.fillStyle = shell;
  ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.strokeStyle = opt.present ? opt.color : 'rgba(255,255,255,0.12)';
  ctx.lineWidth = opt.present ? 1.5 : 1;
  ctx.stroke();
  // label
  const lx = x + 5;
  const ly = y + 4;
  const lw = w - 10 - h * 0.9;
  const lh = h - 8;
  rr(ctx, lx, ly, lw, lh, 2.5);
  const paper = ctx.createLinearGradient(0, ly, 0, ly + lh);
  paper.addColorStop(0, '#f1ead6');
  paper.addColorStop(1, '#d9cfb4');
  ctx.fillStyle = paper;
  ctx.fill();
  ctx.save();
  ctx.clip();
  ctx.fillStyle = opt.color;
  ctx.fillRect(lx, ly, 6, lh); // colored band
  ctx.fillStyle = hexA(opt.color, 0.25);
  ctx.fillRect(lx, ly + lh - 4, lw, 4);
  // faint ruled lines
  ctx.strokeStyle = 'rgba(80,90,120,0.18)';
  ctx.lineWidth = 0.6;
  for (let yy = ly + lh * 0.55; yy < ly + lh - 4; yy += 6) {
    ctx.beginPath();
    ctx.moveTo(lx + 8, yy);
    ctx.lineTo(lx + lw, yy);
    ctx.stroke();
  }
  ctx.restore();
  // handwritten numeral
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillStyle = darken(opt.color);
  ctx.font = `700 ${lh * 0.78}px ${FONT.hand}`;
  ctx.fillText(opt.numeral, lx + 11, ly + lh * 0.5 + 1);
  const nw = ctx.measureText(opt.numeral).width;
  ctx.fillStyle = '#1a1c22';
  ctx.font = `700 ${Math.max(10, lh * 0.36)}px ${FONT.ui}`;
  ctx.fillText(`${opt.name.toUpperCase()} ${opt.glyph}`, lx + 18 + nw, ly + lh * 0.34);
  ctx.fillStyle = opt.statusColor;
  ctx.font = `700 ${Math.max(9, lh * 0.3)}px ${FONT.ui}`;
  ctx.fillText(opt.status, lx + 18 + nw, ly + lh * 0.72);
  // tape window with reels
  const wx = x + w - h * 0.9 - 2;
  rr(ctx, wx, y + 6, h * 0.9 - 4, h - 12, 3);
  ctx.fillStyle = 'rgba(0,0,0,0.7)';
  ctx.fill();
  const rr2 = (h - 14) / 2 - 1;
  ctx.fillStyle = opt.hp > 0 ? hexA(opt.color, 0.9) : '#555';
  ctx.beginPath();
  ctx.arc(wx + (h * 0.9 - 4) / 2, y + h / 2, Math.max(2, rr2 * 0.55), 0, Math.PI * 2);
  ctx.fill();
  // health strip under the window
  if (opt.hp > 0) {
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    ctx.fillRect(wx, y + h - 5, h * 0.9 - 4, 2.5);
    ctx.fillStyle = opt.color;
    ctx.fillRect(wx, y + h - 5, (h * 0.9 - 4) * opt.hp, 2.5);
  }
  ctx.textBaseline = 'alphabetic';
  ctx.restore();
}

function darken(hex: string): string {
  const n = parseInt(hex.slice(1), 16);
  const r = Math.round(((n >> 16) & 255) * 0.55);
  const g = Math.round(((n >> 8) & 255) * 0.55);
  const b = Math.round((n & 255) * 0.55);
  return `rgb(${r},${g},${b})`;
}

/** Small caps label used inside panels. */
export function label(ctx: Ctx, text: string, x: number, y: number, color = 'rgba(190,205,230,0.7)', size = 10, align: CanvasTextAlign = 'left'): void {
  ctx.font = `700 ${size}px ${FONT.ui}`;
  ctx.textAlign = align;
  ctx.fillStyle = color;
  ctx.fillText(text.toUpperCase().split('').join(' '), x, y);
}

/** Text with a soft neon glow. */
export function glowText(ctx: Ctx, text: string, x: number, y: number, color: string, font: string, blur = 14, align: CanvasTextAlign = 'center'): void {
  ctx.save();
  ctx.font = font;
  ctx.textAlign = align;
  ctx.shadowColor = color;
  ctx.shadowBlur = blur;
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
  ctx.shadowBlur = 0;
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.globalAlpha = 0.35;
  ctx.fillText(text, x, y);
  ctx.restore();
}
