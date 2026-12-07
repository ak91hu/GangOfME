// Canvas HUD kit, sharing the menus' tactical design: smoked-glass plates with angled
// corners, hairline edges and corner brackets, dark glass, keycaps, roster cards with
// 3D portraits, a mechanical rolling tape counter, VHS reels and a liquid-light ring.
import { hexA } from '../palette';

type Ctx = CanvasRenderingContext2D;

export const FONT = {
  ui: '"Chakra Petch", sans-serif',
  mono: '"JetBrains Mono", monospace',
  body: 'Inter, sans-serif',
  hand: 'Caveat, "Chakra Petch", cursive',
};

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

/** Path of a rectangle with two cut corners (top-left, bottom-right): the tactical plate shape. */
export function angled(ctx: Ctx, x: number, y: number, w: number, h: number, c: number): void {
  c = Math.min(c, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + c, y);
  ctx.lineTo(x + w, y);
  ctx.lineTo(x + w, y + h - c);
  ctx.lineTo(x + w - c, y + h);
  ctx.lineTo(x, y + h);
  ctx.lineTo(x, y + c);
  ctx.closePath();
}

/**
 * HUD plate (shares the menus' design): smoked glass with an angled outline, a hairline
 * edge, a faint top sheen and L-shaped corner brackets in the accent color. Returns
 * the inner content rect.
 */
export function metalPanel(ctx: Ctx, x: number, y: number, w: number, h: number, opt: { r?: number; border?: number; accent?: string; screws?: boolean; glassAlpha?: number } = {}): { x: number; y: number; w: number; h: number } {
  const b = Math.max(3, (opt.border ?? 5) - 1);
  const c = Math.min(12, (opt.r ?? 10) + 2);
  const acc = opt.accent ?? '#2ee6ff';
  const a = opt.glassAlpha ?? 0.86;
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.6)';
  ctx.shadowBlur = 20;
  ctx.shadowOffsetY = 6;
  angled(ctx, x, y, w, h, c);
  const bg = ctx.createLinearGradient(x, y, x + w * 0.4, y + h);
  bg.addColorStop(0, `rgba(18,26,44,${a})`);
  bg.addColorStop(1, `rgba(6,9,16,${Math.min(1, a + 0.06)})`);
  ctx.fillStyle = bg;
  ctx.fill();
  ctx.shadowColor = 'transparent';
  // top sheen
  ctx.save();
  ctx.clip();
  const sh = ctx.createLinearGradient(0, y, 0, y + Math.min(30, h * 0.4));
  sh.addColorStop(0, 'rgba(255,255,255,0.06)');
  sh.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = sh;
  ctx.fillRect(x, y, w, h);
  ctx.restore();
  // hairline edge
  ctx.strokeStyle = 'rgba(140,180,240,0.22)';
  ctx.lineWidth = 1;
  angled(ctx, x + 0.5, y + 0.5, w - 1, h - 1, c);
  ctx.stroke();
  // corner brackets (top-right and bottom-left, where the plate is square)
  const L = Math.min(14, w / 4, h / 3);
  ctx.strokeStyle = hexA(acc, 0.85);
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(x + w - L, y + 1);
  ctx.lineTo(x + w - 1, y + 1);
  ctx.lineTo(x + w - 1, y + L);
  ctx.moveTo(x + 1, y + h - L);
  ctx.lineTo(x + 1, y + h - 1);
  ctx.lineTo(x + L, y + h - 1);
  ctx.stroke();
  // accent tick on the cut corner
  ctx.beginPath();
  ctx.moveTo(x + 1, y + c + 4);
  ctx.lineTo(x + c + 4, y + 1);
  ctx.globalAlpha = 0.6;
  ctx.stroke();
  ctx.restore();
  return { x: x + b, y: y + b, w: w - b * 2, h: h - b * 2 };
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
/**
 * Roster card: dark glass plate with the operative's 3D bust portrait in a colored
 * frame, loop numeral, kit name, status line and a health strip.
 */
export function cassette(ctx: Ctx, x: number, y: number, w: number, h: number, opt: { color: string; numeral: string; glyph: string; name: string; status: string; statusColor: string; present: boolean; hp: number; dim: boolean; portrait?: CanvasImageSource | null; backdrop?: Backdrop | null }): void {
  ctx.save();
  ctx.globalAlpha = opt.dim ? 0.55 : 1;
  // plate: frosted glass over the 3D view, in a thin gunmetal rim (lit in the unit's color when present)
  ctx.shadowColor = opt.present ? hexA(opt.color, 0.55) : 'rgba(0,0,0,0.6)';
  ctx.shadowBlur = opt.present ? 18 : 10;
  ctx.shadowOffsetY = opt.present ? 0 : 3;
  rr(ctx, x, y, w, h, 6);
  ctx.fillStyle = 'rgba(8,11,16,0.55)';
  ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.save();
  rr(ctx, x, y, w, h, 6);
  ctx.clip();
  sampleBackdrop(ctx, opt.backdrop, x, y, w, h);
  const bg = ctx.createLinearGradient(x, y, x + w * 0.3, y + h);
  bg.addColorStop(0, opt.backdrop ? 'rgba(32,40,54,0.45)' : 'rgba(22,30,46,0.92)');
  bg.addColorStop(1, opt.backdrop ? 'rgba(8,11,16,0.6)' : 'rgba(7,10,18,0.92)');
  ctx.fillStyle = bg;
  ctx.fillRect(x, y, w, h);
  ctx.restore();
  rr(ctx, x + 0.75, y + 0.75, w - 1.5, h - 1.5, 6);
  ctx.strokeStyle = opt.present ? opt.color : brushedMetal(ctx);
  ctx.lineWidth = opt.present ? 1.5 : 2;
  ctx.stroke();
  const bev = ctx.createLinearGradient(0, y, 0, y + h);
  bev.addColorStop(0, 'rgba(235,242,250,0.35)');
  bev.addColorStop(0.35, 'rgba(235,242,250,0)');
  ctx.strokeStyle = bev;
  ctx.lineWidth = 1;
  rr(ctx, x + 0.5, y + 0.5, w - 1, h - 1, 6);
  ctx.stroke();
  // portrait frame
  const ps = h - 6;
  const px = x + 3;
  const py = y + 3;
  ctx.save();
  rr(ctx, px, py, ps, ps, 4);
  ctx.clip();
  const pg = ctx.createRadialGradient(px + ps / 2, py + ps * 0.4, 1, px + ps / 2, py + ps / 2, ps * 0.8);
  pg.addColorStop(0, hexA(opt.color, 0.45));
  pg.addColorStop(1, 'rgba(4,6,10,0.95)');
  ctx.fillStyle = pg;
  ctx.fillRect(px, py, ps, ps);
  if (opt.portrait) {
    if (opt.hp <= 0) ctx.filter = 'grayscale(1) brightness(0.6)';
    ctx.drawImage(opt.portrait, px - ps * 0.08, py - ps * 0.02, ps * 1.16, ps * 1.16);
    ctx.filter = 'none';
  }
  ctx.fillStyle = hexA(opt.color, 0.9);
  ctx.fillRect(px, py + ps - 2.5, ps, 2.5);
  ctx.restore();
  // numeral badge on the portrait
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.font = `700 ${Math.max(10, h * 0.3)}px ${FONT.ui}`;
  const nw = ctx.measureText(opt.numeral).width;
  rr(ctx, px + 2, py + 2, nw + 8, h * 0.34, 3);
  ctx.fillStyle = 'rgba(0,0,0,0.65)';
  ctx.fill();
  ctx.fillStyle = opt.color;
  ctx.fillText(opt.numeral, px + 6, py + 2 + h * 0.17 + 0.5);
  // text
  const tx = px + ps + 8;
  ctx.fillStyle = '#e8eef9';
  ctx.font = `700 ${Math.max(10, h * 0.33)}px ${FONT.ui}`;
  ctx.fillText(`${opt.name.toUpperCase()}`, tx, y + h * 0.33);
  ctx.fillStyle = opt.color;
  ctx.fillText(opt.glyph, tx + ctx.measureText(opt.name.toUpperCase() + ' ').width, y + h * 0.33);
  ctx.fillStyle = opt.statusColor;
  ctx.font = `600 ${Math.max(9, h * 0.27)}px ${FONT.ui}`;
  ctx.fillText(opt.status, tx, y + h * 0.64);
  // health strip
  const bw = x + w - 8 - tx;
  ctx.fillStyle = 'rgba(255,255,255,0.08)';
  ctx.fillRect(tx, y + h - 8, bw, 3);
  if (opt.hp > 0) {
    ctx.fillStyle = opt.hp < 0.35 ? '#ff3b4e' : opt.color;
    ctx.fillRect(tx, y + h - 8, bw * opt.hp, 3);
  }
  ctx.textBaseline = 'alphabetic';
  ctx.restore();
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

// --- combat HUD kit: brushed gunmetal frames around frosted glass -----------------------------

let brushed: CanvasPattern | null = null;
/** Brushed gunmetal: fine horizontal streaks over a cool grey (cached pattern). */
function brushedMetal(ctx: Ctx): CanvasPattern | string {
  if (brushed) return brushed;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 64;
  const g = c.getContext('2d')!;
  g.fillStyle = '#5b626d';
  g.fillRect(0, 0, 256, 64);
  let s = 7;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 420; i++) {
    const y = rnd() * 64;
    const l = 20 + rnd() * 140;
    const x = rnd() * 256;
    const v = rnd();
    g.strokeStyle = v > 0.5 ? `rgba(230,236,245,${0.05 + rnd() * 0.12})` : `rgba(10,12,16,${0.06 + rnd() * 0.14})`;
    g.lineWidth = 0.6 + rnd() * 0.8;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + l, y + (rnd() - 0.5) * 0.6);
    g.stroke();
    g.beginPath();
    g.moveTo(x - 256, y);
    g.lineTo(x - 256 + l, y);
    g.stroke();
  }
  brushed = ctx.createPattern(c, 'repeat');
  return brushed ?? '#5b626d';
}

/** A blurred, dimmed quarter-resolution copy of the 3D view that frosted plates sample from. */
export interface Backdrop {
  c: HTMLCanvasElement;
  k: number; // backdrop pixels per device pixel
}
let backdropCanvas: HTMLCanvasElement | null = null;
/**
 * Copy the WebGL canvas once per frame (it must be called in the same frame as the 3D render,
 * before the browser presents it) into a small pre-blurred canvas. One cheap readback serves
 * every plate, instead of a full-size blur per plate.
 */
export function frostBackdrop(src: HTMLCanvasElement): Backdrop | null {
  const k = 0.25;
  const w = Math.max(1, Math.round(src.width * k));
  const h = Math.max(1, Math.round(src.height * k));
  backdropCanvas ??= document.createElement('canvas');
  const c = backdropCanvas;
  if (c.width !== w || c.height !== h) {
    c.width = w;
    c.height = h;
  }
  const g = c.getContext('2d');
  if (!g) return null;
  try {
    g.filter = 'blur(2.5px) saturate(1.15) brightness(0.62)'; // ≈ 10 device px of blur
    g.drawImage(src, 0, 0, w, h);
    g.filter = 'none';
  } catch {
    return null;
  }
  return { c, k };
}

/** Paint the blurred backdrop under a rectangle (in the current transform); clip first. */
function sampleBackdrop(ctx: Ctx, bd: Backdrop | null | undefined, x: number, y: number, w: number, h: number): void {
  if (!bd) return;
  const m = ctx.getTransform();
  const dx = Math.floor(m.a * x + m.e);
  const dy = Math.floor(m.d * y + m.f);
  const dw = Math.ceil(m.a * w);
  const dh = Math.ceil(m.d * h);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bd.c, dx * bd.k, dy * bd.k, dw * bd.k, dh * bd.k, dx, dy, dw, dh);
  ctx.setTransform(m);
}

/**
 * HUD plate: frosted glass (the blurred backdrop of the 3D view behind it) inside a thin
 * brushed-gunmetal frame with a lit top bevel and chamfered corners.
 */
export function frostPanel(ctx: Ctx, bd: Backdrop | null, x: number, y: number, w: number, h: number, opt: { cut?: number; accent?: string; tint?: number } = {}): { x: number; y: number; w: number; h: number } {
  const c = opt.cut ?? 10;
  const acc = opt.accent ?? '#2ee6ff';
  ctx.save();
  // drop shadow
  ctx.shadowColor = 'rgba(0,0,0,0.55)';
  ctx.shadowBlur = 18;
  ctx.shadowOffsetY = 5;
  angled(ctx, x, y, w, h, c);
  ctx.fillStyle = 'rgba(8,11,16,0.5)';
  ctx.fill();
  ctx.shadowColor = 'transparent';
  // frosted backdrop
  ctx.save();
  angled(ctx, x, y, w, h, c);
  ctx.clip();
  sampleBackdrop(ctx, bd, x, y, w, h);
  const tint = ctx.createLinearGradient(x, y, x, y + h);
  tint.addColorStop(0, `rgba(30,38,50,${(opt.tint ?? 0.42) * 0.9})`);
  tint.addColorStop(1, `rgba(8,11,16,${(opt.tint ?? 0.42) + 0.12})`);
  ctx.fillStyle = tint;
  ctx.fillRect(x, y, w, h);
  // glass sheen: a soft diagonal highlight in the upper third
  const sh = ctx.createLinearGradient(x, y, x + w * 0.35, y + h * 0.9);
  sh.addColorStop(0, 'rgba(255,255,255,0.09)');
  sh.addColorStop(0.45, 'rgba(255,255,255,0.015)');
  sh.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = sh;
  ctx.fillRect(x, y, w, h);
  ctx.restore();
  // gunmetal frame: brushed band, lit upper bevel, dark lower bevel
  ctx.lineJoin = 'miter';
  ctx.strokeStyle = brushedMetal(ctx);
  ctx.lineWidth = 3;
  angled(ctx, x + 1.5, y + 1.5, w - 3, h - 3, c);
  ctx.stroke();
  ctx.lineWidth = 1;
  const bev = ctx.createLinearGradient(0, y, 0, y + h);
  bev.addColorStop(0, 'rgba(235,242,250,0.55)');
  bev.addColorStop(0.3, 'rgba(235,242,250,0.08)');
  bev.addColorStop(1, 'rgba(0,0,0,0.6)');
  ctx.strokeStyle = bev;
  angled(ctx, x + 0.5, y + 0.5, w - 1, h - 1, c);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(0,0,0,0.55)';
  angled(ctx, x + 3.5, y + 3.5, w - 7, h - 7, Math.max(2, c - 3));
  ctx.stroke();
  // accent: a short lit notch on the top edge
  ctx.strokeStyle = acc;
  ctx.shadowColor = acc;
  ctx.shadowBlur = 6;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(x + c + 8, y + 1);
  ctx.lineTo(x + c + 30, y + 1);
  ctx.stroke();
  ctx.restore();
  return { x: x + 6, y: y + 6, w: w - 12, h: h - 12 };
}

/**
 * Status bar made of thin ticks: lit ticks glow in the given color, a fading "damage trail"
 * shows what was just lost, and the rest stay as dark engraved slots.
 */
export function tickBar(ctx: Ctx, x: number, y: number, w: number, h: number, n: number, frac: number, color: string, trail = frac): void {
  const gap = 2;
  const tw = (w - gap * (n - 1)) / n;
  ctx.save();
  for (let i = 0; i < n; i++) {
    const tx = x + i * (tw + gap);
    const lit = Math.max(0, Math.min(1, frac * n - i));
    const tr = Math.max(0, Math.min(1, trail * n - i));
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fillRect(tx, y, tw, h);
    ctx.fillStyle = 'rgba(255,255,255,0.05)';
    ctx.fillRect(tx, y, tw, 1);
    if (tr > lit) {
      ctx.fillStyle = 'rgba(255,240,230,0.55)';
      ctx.fillRect(tx + tw * lit, y, tw * (tr - lit), h);
    }
    if (lit > 0) {
      ctx.shadowColor = color;
      ctx.shadowBlur = 7;
      ctx.fillStyle = color;
      ctx.fillRect(tx, y, tw * lit, h);
      ctx.shadowBlur = 0;
      ctx.fillStyle = 'rgba(255,255,255,0.35)';
      ctx.fillRect(tx, y, tw * lit, 1);
    }
  }
  ctx.restore();
}

/** Small engraved key badge (e.g. "Q", "SHIFT") for quick-slots. */
export function keyBadge(ctx: Ctx, text: string, x: number, y: number, color = 'rgba(220,230,245,0.85)'): void {
  ctx.save();
  ctx.font = `700 9px ${FONT.mono}`;
  const w = Math.max(14, ctx.measureText(text).width + 8);
  ctx.fillStyle = 'rgba(0,0,0,0.6)';
  rr(ctx, x, y, w, 13, 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(200,210,225,0.35)';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = color;
  ctx.textAlign = 'center';
  ctx.fillText(text, x + w / 2, y + 10);
  ctx.restore();
}
