// Canvas 2D renderer: neon-noir top-down view.
// The static map is baked once into an offscreen canvas (re-baked when a wall is
// breached or glass shatters); dynamic objects, vision cones, holographic echoes
// and particles are drawn every frame. Rendering never touches the simulation state.
import BAL from '../core/balance.json';
import { ONE } from '../core/fixed';
import { T, blocksSight } from '../core/map';
import type { SimEvent, Unit, Vfx } from '../core/types';
import type { World } from '../core/world';
import { C, GLYPH, ROMAN, echoColor, hexA, unitColor } from './palette';
import { profile } from './save';

const TP = 32; // baked pixels per tile
const RAD = (Math.PI * 2) / 4096;
const f = (v: number) => v / ONE;

interface Particle {
  k: string;
  x: number;
  y: number;
  x2: number;
  y2: number;
  vx: number;
  vy: number;
  life: number;
  max: number;
  color: string;
  v: number;
  text?: string;
}

interface RainDrop {
  x: number;
  y: number;
  s: number;
}

export interface Ghost {
  t: number;
  x: number;
  y: number;
  color: string;
  label: string;
}

export class Renderer {
  readonly canvas: HTMLCanvasElement;
  readonly ctx: CanvasRenderingContext2D;
  W = 0;
  H = 0;
  dpr = 1;
  scale = 32; // css pixels per tile
  camX = 0;
  camY = 0;
  private camInit = false;
  shakeAmp = 0;
  private shakeX = 0;
  private shakeY = 0;
  private bake: HTMLCanvasElement | null = null;
  private bakeSig = '';
  private bakeLevel = '';
  particles: Particle[] = [];
  private rain: RainDrop[] = [];
  time = 0;
  flash = 0; // white flash (self-save)
  flashColor = '#ffffff';
  ghosts: Ghost[] = [];
  outdoor = true;
  /** Capture mode: skip the rain overlay so the teaser GIF compresses well. */
  noRainNoise = false;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false })!;
    for (let i = 0; i < 160; i++) this.rain.push({ x: Math.random(), y: Math.random(), s: 0.6 + Math.random() * 0.8 });
  }

  resize(): void {
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.W = window.innerWidth;
    this.H = window.innerHeight;
    this.canvas.width = Math.round(this.W * this.dpr);
    this.canvas.height = Math.round(this.H * this.dpr);
    this.canvas.style.width = this.W + 'px';
    this.canvas.style.height = this.H + 'px';
    // about 28 × 16 tiles visible, as in the spec
    this.scale = Math.max(18, Math.min(this.W / 26, this.H / 15));
  }

  resetCamera(): void {
    this.camInit = false;
    this.particles = [];
    this.ghosts = [];
  }

  // --- coordinate helpers ----------------------------------------------------
  sx(wx: number): number {
    return (wx - this.camX) * this.scale + this.W / 2 + this.shakeX;
  }
  sy(wy: number): number {
    return (wy - this.camY) * this.scale + this.H / 2 + this.shakeY;
  }
  toWorld(px: number, py: number): { x: number; y: number } {
    return { x: (px - this.W / 2 - this.shakeX) / this.scale + this.camX, y: (py - this.H / 2 - this.shakeY) / this.scale + this.camY };
  }

  // --- static map ----------------------------------------------------------------
  private ensureBake(w: World): void {
    const g = w.grid;
    let sig = '';
    // cheap signature: only tiles that can change (weak walls, glass)
    for (let i = 0; i < g.t.length; i++) {
      const v = g.t[i];
      if (v === T.RUBBLE || v === T.GLASS_BROKEN) sig += i + ',';
    }
    if (this.bake && sig === this.bakeSig && this.bakeLevel === w.level.id) return;
    this.bakeSig = sig;
    this.bakeLevel = w.level.id;
    const cv = this.bake ?? document.createElement('canvas');
    cv.width = g.w * TP;
    cv.height = g.h * TP;
    const c = cv.getContext('2d')!;
    bakeMap(c, w);
    this.bake = cv;
  }

  // --- frame ------------------------------------------------------------------------
  draw(w: World, dt: number, opt: { aimX: number; aimY: number; lead: boolean; prevEvents?: SimEvent[]; showCones: boolean; reduceMotion: boolean; focus?: { x: number; y: number } | null }): void {
    this.time += dt;
    const ctx = this.ctx;
    this.ensureBake(w);
    const p = w.present;
    // camera: damped follow with a small lead toward the aim
    let tx = opt.focus ? opt.focus.x : f(p.x);
    let ty = opt.focus ? opt.focus.y : f(p.y);
    if (opt.lead && !opt.reduceMotion) {
      const dx = opt.aimX - tx;
      const dy = opt.aimY - ty;
      const m = Math.hypot(dx, dy);
      if (m > 0.01) {
        const l = Math.min(2.2, m * 0.25);
        tx += (dx / m) * l;
        ty += (dy / m) * l;
      }
    }
    if (!this.camInit) {
      this.camX = tx;
      this.camY = ty;
      this.camInit = true;
    } else {
      const k = 1 - Math.exp(-dt * (opt.reduceMotion ? 12 : 6));
      this.camX += (tx - this.camX) * k;
      this.camY += (ty - this.camY) * k;
    }
    // clamp to the map so the view never leaves it
    const halfW = this.W / 2 / this.scale;
    const halfH = this.H / 2 / this.scale;
    const gw = w.grid.w;
    const gh = w.grid.h;
    this.camX = gw < halfW * 2 ? gw / 2 : Math.max(halfW, Math.min(gw - halfW, this.camX));
    this.camY = gh < halfH * 2 ? gh / 2 : Math.max(halfH, Math.min(gh - halfH, this.camY));
    // shake
    const shakeK = profile.settings.shake / 100;
    if (this.shakeAmp > 0.01 && shakeK > 0) {
      this.shakeX = (Math.random() * 2 - 1) * this.shakeAmp * shakeK;
      this.shakeY = (Math.random() * 2 - 1) * this.shakeAmp * shakeK;
      this.shakeAmp *= Math.exp(-dt * 14);
    } else {
      this.shakeX = this.shakeY = 0;
      this.shakeAmp = 0;
    }

    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.fillStyle = C.bg;
    ctx.fillRect(0, 0, this.W, this.H);
    ctx.imageSmoothingEnabled = true;
    // baked map
    if (this.bake) {
      const s = this.scale / TP;
      ctx.drawImage(this.bake, this.sx(0), this.sy(0), this.bake.width * s, this.bake.height * s);
    }
    this.drawDynamicTiles(w);
    this.drawExits(w);
    this.drawCones(w, opt.showCones);
    this.drawObjects(w);
    this.drawGhosts(w);
    this.drawEnemies(w);
    this.drawUnits(w);
    this.drawParticles(dt);
    if (!opt.reduceMotion && !this.noRainNoise) this.drawRain(dt);
    this.drawVignette(w);
    if (this.flash > 0) {
      ctx.fillStyle = hexA(this.flashColor, Math.min(0.85, this.flash) * (profile.settings.reduceFlash ? 0.35 : 1));
      ctx.fillRect(0, 0, this.W, this.H);
      this.flash = Math.max(0, this.flash - dt * 2.2);
    }
  }

  private visible(x: number, y: number, m = 2): boolean {
    const px = this.sx(x);
    const py = this.sy(y);
    return px > -m * this.scale && py > -m * this.scale && px < this.W + m * this.scale && py < this.H + m * this.scale;
  }

  private drawDynamicTiles(w: World): void {
    const ctx = this.ctx;
    const g = w.grid;
    const s = this.scale;
    const x0 = Math.max(0, Math.floor(this.camX - this.W / 2 / s) - 1);
    const x1 = Math.min(g.w - 1, Math.ceil(this.camX + this.W / 2 / s) + 1);
    const y0 = Math.max(0, Math.floor(this.camY - this.H / 2 / s) - 1);
    const y1 = Math.min(g.h - 1, Math.ceil(this.camY + this.H / 2 / s) + 1);
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const t = g.t[y * g.w + x];
        if (t === T.GATE) {
          const closed = w.gateClosed(y * g.w + x);
          const px = this.sx(x);
          const py = this.sy(y);
          if (closed) {
            ctx.fillStyle = '#3a0d14';
            ctx.fillRect(px, py, s, s);
            ctx.strokeStyle = C.enemy;
            ctx.lineWidth = 2;
            for (let i = 1; i < 4; i++) {
              ctx.beginPath();
              ctx.moveTo(px + (i * s) / 4, py + 2);
              ctx.lineTo(px + (i * s) / 4, py + s - 2);
              ctx.stroke();
            }
          } else {
            ctx.strokeStyle = w.hackedGate[y * g.w + x] ? hexA(C.exit, 0.6) : hexA(C.enemy, 0.35);
            ctx.setLineDash([4, 4]);
            ctx.lineWidth = 1.5;
            ctx.strokeRect(px + 2, py + 2, s - 4, s - 4);
            ctx.setLineDash([]);
          }
        } else if (t === T.LASER) {
          const px = this.sx(x);
          const py = this.sy(y);
          if (!w.laserOpen) {
            ctx.strokeStyle = C.enemy;
            ctx.lineWidth = 2;
            const fl = 0.6 + 0.4 * Math.sin(this.time * 30 + x);
            ctx.globalAlpha = fl;
            for (let i = 0; i < 3; i++) {
              ctx.beginPath();
              ctx.moveTo(px + ((i + 0.5) * s) / 3, py);
              ctx.lineTo(px + ((i + 0.5) * s) / 3, py + s);
              ctx.stroke();
            }
            ctx.globalAlpha = 1;
          } else {
            ctx.fillStyle = hexA(C.exit, 0.15);
            ctx.fillRect(px, py, s, s);
          }
        } else if (t === T.PLATE) {
          const px = this.sx(x);
          const py = this.sy(y);
          ctx.strokeStyle = w.laserOpen ? C.exit : C.suspicion;
          ctx.lineWidth = 2;
          ctx.strokeRect(px + 4, py + 4, s - 8, s - 8);
        }
      }
    }
  }

  private drawExits(w: World): void {
    const ctx = this.ctx;
    for (const e of w.exits) {
      const open = w.exitOpen(e);
      const x = this.sx(e.x0);
      const y = this.sy(e.y0);
      const ww = (e.x1 - e.x0 + 1) * this.scale;
      const hh = (e.y1 - e.y0 + 1) * this.scale;
      const pulse = 0.5 + 0.5 * Math.sin(this.time * 4);
      ctx.fillStyle = open ? hexA(C.exit, 0.08 + 0.06 * pulse) : 'rgba(143,163,199,0.05)';
      ctx.fillRect(x, y, ww, hh);
      ctx.strokeStyle = open ? C.exit : hexA(C.text2, 0.4);
      ctx.lineWidth = 2;
      ctx.setLineDash(open ? [] : [6, 6]);
      ctx.strokeRect(x + 2, y + 2, ww - 4, hh - 4);
      ctx.setLineDash([]);
      if (e.kind === 'heli' && open) {
        // rotor
        const cx = x + ww / 2;
        const cy = y + hh / 2;
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(this.time * 14);
        ctx.strokeStyle = hexA(C.text, 0.5);
        ctx.lineWidth = 3;
        for (let i = 0; i < 2; i++) {
          ctx.rotate(Math.PI / 2);
          ctx.beginPath();
          ctx.moveTo(-this.scale * 2, 0);
          ctx.lineTo(this.scale * 2, 0);
          ctx.stroke();
        }
        ctx.restore();
        ctx.fillStyle = '#1b2a3e';
        ctx.beginPath();
        ctx.ellipse(cx, cy, this.scale * 1.1, this.scale * 0.6, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = C.exit;
        ctx.stroke();
      }
      ctx.fillStyle = open ? C.exit : C.text2;
      ctx.font = `600 ${Math.round(this.scale * 0.36)}px "Chakra Petch", sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillText(e.kind === 'heli' ? 'HELI' : 'EXIT', x + ww / 2, y + hh - this.scale * 0.25);
    }
  }

  /** Ray-cast a vision polygon on the grid (render only, float math). */
  private conePoly(w: World, x: number, y: number, face: number, half: number, range: number, rays = 28): { x: number; y: number }[] {
    const pts = [{ x, y }];
    const g = w.grid;
    for (let i = 0; i <= rays; i++) {
      const a = face - half + (2 * half * i) / rays;
      const dx = Math.cos(a);
      const dy = Math.sin(a);
      let d = 0;
      const step = 0.2;
      while (d < range) {
        d += step;
        const tx = Math.floor(x + dx * d);
        const ty = Math.floor(y + dy * d);
        if (tx < 0 || ty < 0 || tx >= g.w || ty >= g.h) break;
        const idx = ty * g.w + tx;
        if (blocksSight(g.t[idx] as T, idx, w)) break;
        if (smokeAt(w, x + dx * d, y + dy * d)) break;
      }
      d = Math.min(d, range);
      pts.push({ x: x + dx * d, y: y + dy * d });
    }
    return pts;
  }

  private fillCone(pts: { x: number; y: number }[], color: string, alpha: number): void {
    const ctx = this.ctx;
    ctx.beginPath();
    ctx.moveTo(this.sx(pts[0].x), this.sy(pts[0].y));
    for (let i = 1; i < pts.length; i++) ctx.lineTo(this.sx(pts[i].x), this.sy(pts[i].y));
    ctx.closePath();
    const grd = ctx.createRadialGradient(this.sx(pts[0].x), this.sy(pts[0].y), 0, this.sx(pts[0].x), this.sy(pts[0].y), this.scale * 10);
    grd.addColorStop(0, hexA(color, alpha));
    grd.addColorStop(1, hexA(color, alpha * 0.25));
    ctx.fillStyle = grd;
    ctx.fill();
    ctx.strokeStyle = hexA(color, alpha * 1.4);
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  private drawCones(w: World, show: boolean): void {
    if (!show) return;
    const fog = w.mods.has('fog') ? 0.5 : 1;
    for (const e of w.enemies) {
      if (!e.alive || !this.visible(f(e.x), f(e.y), 12)) continue;
      const S: any = (BAL.enemies as any)[e.type];
      if (e.type === 'drone') {
        const r = S.sight * fog;
        const pts: { x: number; y: number }[] = [];
        for (let i = 0; i <= 24; i++) {
          const a = (i / 24) * Math.PI * 2;
          pts.push({ x: f(e.x) + Math.cos(a) * r, y: f(e.y) + Math.sin(a) * r });
        }
        this.ctx.beginPath();
        pts.forEach((p, i) => (i ? this.ctx.lineTo(this.sx(p.x), this.sy(p.y)) : this.ctx.moveTo(this.sx(p.x), this.sy(p.y))));
        this.ctx.closePath();
        this.ctx.fillStyle = hexA(e.emp > 0 ? C.text2 : C.enemy, 0.06);
        this.ctx.fill();
        this.ctx.strokeStyle = hexA(C.enemy, 0.25);
        this.ctx.setLineDash([3, 5]);
        this.ctx.stroke();
        this.ctx.setLineDash([]);
        continue;
      }
      if (e.type === 'rusher') continue;
      const half = (S.fov ?? 55) * (Math.PI / 180);
      const range = e.type === 'sniper' ? Math.min(14, S.range * (fog < 1 ? 0.7 : 1)) : S.sight * fog;
      const color = e.state === 'alert' ? C.enemy : e.state === 'patrol' ? C.text2 : C.suspicion;
      const pts = this.conePoly(w, f(e.x), f(e.y), e.face * RAD, half, range);
      this.fillCone(pts, color, e.state === 'patrol' ? 0.07 : 0.12);
    }
    for (const c of w.cameras) {
      if (!this.visible(f(c.x), f(c.y), 12)) continue;
      const S = BAL.enemies.camera;
      const off = c.hacked || c.emp > 0;
      const pts = this.conePoly(w, f(c.x), f(c.y), c.face * RAD, (S.fov / 2 + 6) * (Math.PI / 180), S.range * fog, 20);
      this.fillCone(pts, off ? C.text2 : c.seeing ? C.enemy : C.suspicion, off ? 0.03 : c.seeing ? 0.16 : 0.08);
    }
    for (const t of w.turrets) {
      if (!t.alive || !this.visible(f(t.x), f(t.y), 12)) continue;
      const S = BAL.enemies.turret;
      const friendly = t.friendly > 0;
      const pts = this.conePoly(w, f(t.x), f(t.y), t.face * RAD, 10 * (Math.PI / 180), S.range * fog, 8);
      this.fillCone(pts, friendly ? C.present : t.disabled || t.emp > 0 ? C.text2 : C.enemy, 0.08);
      // full arc outline
      const ctx = this.ctx;
      ctx.strokeStyle = hexA(friendly ? C.present : C.enemy, 0.2);
      ctx.setLineDash([2, 6]);
      ctx.beginPath();
      const ha = (S.arc / 2) * (Math.PI / 180);
      ctx.arc(this.sx(f(t.x)), this.sy(f(t.y)), S.range * this.scale, t.baseFace * RAD - ha, t.baseFace * RAD + ha);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }

  private drawObjects(w: World): void {
    const ctx = this.ctx;
    const s = this.scale;
    // smokes
    for (const sm of w.smokes) {
      const r = f(sm.r) * s;
      const x = this.sx(f(sm.x));
      const y = this.sy(f(sm.y));
      const a = Math.min(1, sm.ticks / 60);
      for (let i = 0; i < 6; i++) {
        const ox = Math.cos(this.time * 0.5 + i) * r * 0.25;
        const oy = Math.sin(this.time * 0.4 + i * 2) * r * 0.25;
        const grd = ctx.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, r * 0.8);
        grd.addColorStop(0, `rgba(160,175,200,${0.28 * a})`);
        grd.addColorStop(1, 'rgba(160,175,200,0)');
        ctx.fillStyle = grd;
        ctx.beginPath();
        ctx.arc(x + ox, y + oy, r * 0.8, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    // terminals
    for (const t of w.terminals) {
      const x = this.sx(f(t.x));
      const y = this.sy(f(t.y));
      if (!this.visible(f(t.x), f(t.y))) continue;
      const has = t.chips.some((id) => w.lootById(id)?.state === 'terminal');
      ctx.fillStyle = '#0d1a2c';
      ctx.fillRect(x - s * 0.35, y - s * 0.3, s * 0.7, s * 0.55);
      ctx.strokeStyle = has ? C.loot : C.stroke;
      ctx.lineWidth = 2;
      ctx.strokeRect(x - s * 0.35, y - s * 0.3, s * 0.7, s * 0.55);
      if (has) {
        ctx.fillStyle = hexA(C.loot, 0.5 + 0.3 * Math.sin(this.time * 5));
        ctx.fillRect(x - s * 0.25, y - s * 0.2, s * 0.5, s * 0.08);
        ctx.fillRect(x - s * 0.25, y - s * 0.05, s * 0.35, s * 0.08);
      }
    }
    // loot on the ground
    for (const l of w.loot) {
      if (l.state !== 'world') continue;
      const wx = f(l.x);
      const wy = f(l.y);
      if (!this.visible(wx, wy)) continue;
      const x = this.sx(wx);
      const y = this.sy(wy) + Math.sin(this.time * 3 + l.id) * s * 0.05;
      const big = l.type === 'core' || l.type === 'relic';
      const r = s * (big ? 0.34 : 0.22);
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(Math.PI / 4);
      const col = l.type === 'relic' ? C.epic : l.type === 'chip' ? C.rare : C.loot;
      ctx.shadowColor = col;
      ctx.shadowBlur = 12;
      ctx.fillStyle = hexA(col, 0.25);
      ctx.fillRect(-r, -r, r * 2, r * 2);
      ctx.strokeStyle = col;
      ctx.lineWidth = 2;
      ctx.strokeRect(-r, -r, r * 2, r * 2);
      ctx.restore();
      if (big) {
        ctx.fillStyle = col;
        ctx.font = `700 ${Math.round(s * 0.3)}px "Chakra Petch"`;
        ctx.textAlign = 'center';
        ctx.fillText(l.type === 'core' ? '◈' : '✦', x, y + s * 0.1);
      }
      if (l.dropped) {
        ctx.strokeStyle = hexA(C.loot, 0.4);
        ctx.beginPath();
        ctx.arc(x, y, r * 1.8 + Math.sin(this.time * 6) * 2, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    // barrels
    for (const b of w.barrels) {
      if (!b.alive) continue;
      const x = this.sx(f(b.x));
      const y = this.sy(f(b.y));
      ctx.fillStyle = '#5a1a1a';
      ctx.beginPath();
      ctx.arc(x, y, s * 0.32, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#ff7a3d';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = '#ff7a3d';
      ctx.font = `700 ${Math.round(s * 0.3)}px "Chakra Petch"`;
      ctx.textAlign = 'center';
      ctx.fillText('!', x, y + s * 0.1);
    }
    // breach charges (blinking)
    for (const c of w.charges) {
      const x = this.sx(f(c.x));
      const y = this.sy(f(c.y));
      const on = Math.floor(this.time * (c.fuse < 30 ? 16 : 6)) % 2 === 0;
      ctx.fillStyle = '#222';
      ctx.fillRect(x - s * 0.2, y - s * 0.15, s * 0.4, s * 0.3);
      ctx.fillStyle = on ? C.enemy : '#551111';
      ctx.beginPath();
      ctx.arc(x, y, s * 0.08, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = hexA(C.enemy, 0.3);
      ctx.beginPath();
      ctx.arc(x, y, BAL.abilities.charge.radius * s, 0, Math.PI * 2);
      ctx.stroke();
    }
    // decoys
    for (const d of w.decoys) {
      const x = this.sx(f(d.x));
      const y = this.sy(f(d.y));
      ctx.globalAlpha = 0.4 + 0.3 * Math.sin(this.time * 20);
      ctx.strokeStyle = C.present;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(x, y, s * 0.38, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
    // shield walls
    for (const sw of w.walls) {
      ctx.strokeStyle = hexA(C.present, 0.4 + 0.4 * (sw.hp / BAL.abilities.shieldWall.hp));
      ctx.lineWidth = s * 0.18;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(this.sx(f(sw.x1)), this.sy(f(sw.y1)));
      ctx.lineTo(this.sx(f(sw.x2)), this.sy(f(sw.y2)));
      ctx.stroke();
      ctx.lineCap = 'butt';
    }
    // cameras
    for (const c of w.cameras) {
      const x = this.sx(f(c.x));
      const y = this.sy(f(c.y));
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(c.face * RAD);
      ctx.fillStyle = '#1a2335';
      ctx.fillRect(-s * 0.2, -s * 0.15, s * 0.45, s * 0.3);
      ctx.fillStyle = c.hacked ? C.present : c.emp > 0 ? C.text2 : c.seeing ? C.enemy : C.suspicion;
      ctx.fillRect(s * 0.18, -s * 0.08, s * 0.1, s * 0.16);
      ctx.restore();
      if (c.detect > 0 && !c.hacked) this.detectRing(x, y - s * 0.5, c.detect / (BAL.alarm.cameraSight * 60 * 4));
    }
    // turrets
    for (const t of w.turrets) {
      const x = this.sx(f(t.x));
      const y = this.sy(f(t.y));
      if (!t.alive) {
        ctx.fillStyle = '#222';
        ctx.fillRect(x - s * 0.3, y - s * 0.3, s * 0.6, s * 0.6);
        continue;
      }
      const col = t.friendly > 0 ? C.present : t.disabled || t.emp > 0 ? C.text2 : C.enemy;
      ctx.fillStyle = '#1a2335';
      ctx.fillRect(x - s * 0.36, y - s * 0.36, s * 0.72, s * 0.72);
      ctx.strokeStyle = t.hitFlash > 0 ? '#fff' : col;
      ctx.lineWidth = 2;
      ctx.strokeRect(x - s * 0.36, y - s * 0.36, s * 0.72, s * 0.72);
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(t.face * RAD);
      ctx.fillStyle = col;
      ctx.fillRect(0, -s * 0.07, s * 0.55, s * 0.14);
      ctx.restore();
      if (t.detect > 0 && t.friendly <= 0) this.detectRing(x, y - s * 0.6, t.detect / (BAL.enemies.turret.sight * 60 * 4));
    }
  }

  private detectRing(x: number, y: number, p: number): void {
    const ctx = this.ctx;
    ctx.strokeStyle = C.suspicion;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(x, y, this.scale * 0.2, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.min(1, p));
    ctx.stroke();
  }

  private drawEnemies(w: World): void {
    const ctx = this.ctx;
    const s = this.scale;
    for (const e of w.enemies) {
      const wx = f(e.x);
      const wy = f(e.y);
      if (!this.visible(wx, wy)) continue;
      const x = this.sx(wx);
      const y = this.sy(wy);
      if (!e.alive) {
        ctx.strokeStyle = hexA(C.enemy, 0.35);
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(x - s * 0.2, y - s * 0.2);
        ctx.lineTo(x + s * 0.2, y + s * 0.2);
        ctx.moveTo(x + s * 0.2, y - s * 0.2);
        ctx.lineTo(x - s * 0.2, y + s * 0.2);
        ctx.stroke();
        continue;
      }
      // sniper laser sight
      if (e.type === 'sniper' && e.aimQ > 0) {
        const p = Math.min(1, e.aimQ / (BAL.enemies.sniper.aim * 60 * 4));
        ctx.strokeStyle = hexA(C.enemy, 0.3 + 0.6 * p);
        ctx.lineWidth = 1 + p * 2;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(this.sx(f(e.aimX)), this.sy(f(e.aimY)));
        ctx.stroke();
      }
      const col = e.hitFlash > 0 ? '#ffffff' : e.emp > 0 ? C.text2 : C.enemy;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(e.face * RAD);
      ctx.shadowColor = C.enemy;
      ctx.shadowBlur = 10;
      if (e.type === 'drone') {
        ctx.strokeStyle = col;
        ctx.lineWidth = 2;
        for (let i = 0; i < 4; i++) {
          const a = (i * Math.PI) / 2 + Math.PI / 4;
          ctx.beginPath();
          ctx.arc(Math.cos(a) * s * 0.22, Math.sin(a) * s * 0.22, s * 0.11, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.fillStyle = col;
        ctx.fillRect(-s * 0.08, -s * 0.08, s * 0.16, s * 0.16);
      } else {
        const r = e.type === 'shield' ? 0.4 : e.type === 'rusher' ? 0.36 : 0.32;
        ctx.fillStyle = '#2a0c12';
        ctx.beginPath();
        ctx.arc(0, 0, s * r, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = col;
        ctx.lineWidth = 2.5;
        ctx.stroke();
        // facing
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.moveTo(s * (r + 0.18), 0);
        ctx.lineTo(s * (r - 0.05), -s * 0.12);
        ctx.lineTo(s * (r - 0.05), s * 0.12);
        ctx.fill();
        if (e.type === 'shield') {
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 4;
          ctx.beginPath();
          ctx.arc(0, 0, s * 0.55, -0.9, 0.9);
          ctx.stroke();
        }
        if (e.type === 'sniper') {
          ctx.fillStyle = col;
          ctx.fillRect(0, -s * 0.04, s * 0.75, s * 0.08);
        }
        if (e.type === 'rusher' && e.windupQ > 0) {
          ctx.strokeStyle = C.suspicion;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(0, 0, s * 0.55, 0, Math.PI * 2);
          ctx.stroke();
        }
      }
      ctx.restore();
      // state marker
      if (e.state !== 'patrol') {
        const mk = e.state === 'alert' ? '!' : '?';
        ctx.fillStyle = e.state === 'alert' ? C.enemy : C.suspicion;
        ctx.font = `800 ${Math.round(s * 0.5)}px "Chakra Petch"`;
        ctx.textAlign = 'center';
        ctx.fillText(mk, x, y - s * 0.55);
      } else if (e.detect > 0) this.detectRing(x, y - s * 0.65, e.detect / (BAL.alarm.guardSight * 60 * 4));
      // health bar when damaged
      if (e.hp < e.maxHp) {
        ctx.fillStyle = 'rgba(0,0,0,0.6)';
        ctx.fillRect(x - s * 0.35, y + s * 0.45, s * 0.7, 3);
        ctx.fillStyle = C.enemy;
        ctx.fillRect(x - s * 0.35, y + s * 0.45, s * 0.7 * (e.hp / e.maxHp), 3);
      }
    }
  }

  private drawUnits(w: World): void {
    const ctx = this.ctx;
    const s = this.scale;
    // carried loot lines first, then the bodies
    for (const u of w.units) {
      if (u.extracted) continue;
      const x = this.sx(f(u.x));
      const y = this.sy(f(u.y));
      const isP = u.id === w.presentId;
      const col = unitColor(u.loop, isP);
      if (!u.alive) {
        // dead: a broken ring with the glyph
        ctx.strokeStyle = hexA(col, 0.4);
        ctx.lineWidth = 2;
        ctx.setLineDash([3, 4]);
        ctx.beginPath();
        ctx.arc(x, y, s * 0.3, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = hexA(col, 0.5);
        ctx.font = `700 ${Math.round(s * 0.3)}px "Chakra Petch"`;
        ctx.textAlign = 'center';
        ctx.fillText('✕', x, y + s * 0.1);
        continue;
      }
      if (!this.visible(f(u.x), f(u.y))) continue;
      const echo = !isP;
      ctx.save();
      ctx.translate(x, y);
      if (u.veil > 0) ctx.globalAlpha = 0.35;
      // hologram: flicker and scan offset for echoes
      if (echo) {
        const fl = 0.75 + 0.2 * Math.sin(this.time * 23 + u.loop * 3) + (Math.random() < 0.02 ? -0.4 : 0);
        ctx.globalAlpha *= Math.max(0.3, fl);
        if (Math.random() < 0.03) ctx.translate((Math.random() - 0.5) * 4, 0);
      }
      ctx.shadowColor = col;
      ctx.shadowBlur = isP ? 18 : 12;
      // body
      ctx.fillStyle = hexA(col, echo ? 0.22 : 0.3);
      ctx.beginPath();
      ctx.arc(0, 0, s * 0.33, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = col;
      ctx.lineWidth = isP ? 3 : 2;
      ctx.stroke();
      ctx.shadowBlur = 0;
      // direction wedge
      ctx.rotate(u.face * RAD);
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.moveTo(s * 0.55, 0);
      ctx.lineTo(s * 0.3, -s * 0.13);
      ctx.lineTo(s * 0.3, s * 0.13);
      ctx.fill();
      ctx.rotate(-u.face * RAD);
      // scanlines over echoes
      if (echo) {
        ctx.globalAlpha *= 0.5;
        ctx.fillStyle = col;
        const off = (this.time * 20) % 4;
        for (let i = -s * 0.33; i < s * 0.33; i += 4) ctx.fillRect(-s * 0.3, i + off, s * 0.6, 1);
      }
      ctx.restore();
      // glyph and roman numeral (shape-coded for color blindness)
      ctx.fillStyle = col;
      ctx.font = `700 ${Math.round(s * 0.3)}px "Chakra Petch"`;
      ctx.textAlign = 'center';
      if (echo) ctx.fillText(GLYPH[u.loop % GLYPH.length] + ROMAN[u.loop], x, y - s * 0.5);
      else ctx.fillText(GLYPH[u.loop % GLYPH.length], x, y + s * 0.11);
      // sentinel badge
      if (u.kind === 'sentinel') {
        ctx.strokeStyle = col;
        ctx.setLineDash([2, 3]);
        ctx.beginPath();
        ctx.arc(x, y, s * 0.55, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      if (u.stuck) {
        ctx.fillStyle = C.suspicion;
        ctx.fillText('…', x + s * 0.45, y - s * 0.35);
      }
      // carried loot pips
      for (let i = 0; i < u.carry.length; i++) {
        const l = w.lootById(u.carry[i]);
        const lc = l?.type === 'chip' ? C.rare : l?.type === 'relic' ? C.epic : C.loot;
        ctx.fillStyle = lc;
        ctx.fillRect(x - s * 0.3 + i * s * 0.22, y + s * 0.42, s * 0.16, s * 0.1);
      }
      // interaction progress ring
      if (u.interact) {
        const p = 1 - u.interact.left / u.interact.total;
        ctx.strokeStyle = col;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(x, y, s * 0.5, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * p);
        ctx.stroke();
      }
      // health ring for the present when hurt; small bar for echoes
      if (u.hp < u.maxHp) {
        const p = Math.max(0, u.hp / u.maxHp);
        ctx.fillStyle = 'rgba(0,0,0,0.6)';
        ctx.fillRect(x - s * 0.35, y + s * 0.58, s * 0.7, 3);
        ctx.fillStyle = p < 0.3 ? C.enemy : col;
        ctx.fillRect(x - s * 0.35, y + s * 0.58, s * 0.7 * p, 3);
      }
    }
  }

  private drawGhosts(w: World): void {
    // Deja vu: earlier loops' key events flash as ghost outlines about a second early
    const ctx = this.ctx;
    for (const g of this.ghosts) {
      const dt = g.t - w.tick;
      if (dt < -10 || dt > 70) continue;
      const a = dt < 0 ? Math.max(0, 1 + dt / 10) : 1 - dt / 70;
      const x = this.sx(g.x);
      const y = this.sy(g.y);
      ctx.strokeStyle = hexA(g.color, 0.55 * a);
      ctx.lineWidth = 2;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.arc(x, y, this.scale * (0.45 + (1 - a) * 0.4), 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = hexA(g.color, 0.7 * a);
      ctx.font = `600 ${Math.round(this.scale * 0.28)}px "Chakra Petch"`;
      ctx.textAlign = 'center';
      ctx.fillText(g.label, x, y - this.scale * 0.7);
    }
  }

  // --- particles -------------------------------------------------------------------
  /** Turn simulation vfx into particles. Returns the strongest hit-stop (ms) requested. */
  consume(vfx: Vfx[], w: World): { hitstop: number } {
    let hitstop = 0;
    for (const v of vfx) {
      const x = f(v.x);
      const y = f(v.y);
      const col = v.c === undefined ? C.text : v.c === -1 ? C.enemy : v.c === -2 ? C.enemy : v.c === 9 ? C.present : unitColor(v.c, v.c === w.presentId);
      switch (v.k) {
        case 'tracer':
        case 'arc':
          this.particles.push({ k: v.k, x, y, x2: f(v.x2!), y2: f(v.y2!), vx: 0, vy: 0, life: 0.09, max: 0.09, color: col, v: 0 });
          break;
        case 'spark':
          for (let i = 0; i < 4; i++) this.particles.push({ k: 'dot', x, y, x2: 0, y2: 0, vx: (Math.random() - 0.5) * 8, vy: (Math.random() - 0.5) * 8, life: 0.2, max: 0.2, color: '#ffd28a', v: 2 });
          break;
        case 'dmg':
          if (profile.settings.dmgNumbers) this.particles.push({ k: 'text', x: x + (Math.random() - 0.5) * 0.4, y: y - 0.4, x2: 0, y2: 0, vx: 0, vy: -1.6, life: 0.7, max: 0.7, color: v.c === -2 ? C.enemy : '#ffffff', v: 0, text: String(v.v) });
          break;
        case 'death':
          for (let i = 0; i < 10; i++) this.particles.push({ k: 'dot', x, y, x2: 0, y2: 0, vx: (Math.random() - 0.5) * 6, vy: (Math.random() - 0.5) * 6, life: 0.5, max: 0.5, color: C.enemy, v: 3 });
          break;
        case 'explosion': {
          const r = f(v.v ?? ONE * 2);
          this.particles.push({ k: 'ring', x, y, x2: 0, y2: 0, vx: 0, vy: 0, life: 0.5, max: 0.5, color: '#ff9a3d', v: r });
          this.particles.push({ k: 'flash', x, y, x2: 0, y2: 0, vx: 0, vy: 0, life: 0.25, max: 0.25, color: '#ffd28a', v: r });
          for (let i = 0; i < 24; i++) this.particles.push({ k: 'dot', x, y, x2: 0, y2: 0, vx: (Math.random() - 0.5) * 14, vy: (Math.random() - 0.5) * 14, life: 0.6, max: 0.6, color: i % 2 ? '#ff9a3d' : '#ffd28a', v: 3 });
          break;
        }
        case 'glass':
          for (let i = 0; i < 12; i++) this.particles.push({ k: 'dot', x, y, x2: 0, y2: 0, vx: (Math.random() - 0.5) * 7, vy: (Math.random() - 0.5) * 7, life: 0.6, max: 0.6, color: '#bfe9ff', v: 2 });
          break;
        case 'pickup':
          this.particles.push({ k: 'text', x, y: y - 0.5, x2: 0, y2: 0, vx: 0, vy: -1.2, life: 1.0, max: 1.0, color: C.loot, v: 0, text: '+₵' + v.v });
          this.particles.push({ k: 'ring', x, y, x2: 0, y2: 0, vx: 0, vy: 0, life: 0.35, max: 0.35, color: C.loot, v: 1 });
          break;
        case 'extract':
          this.particles.push({ k: 'ring', x, y, x2: 0, y2: 0, vx: 0, vy: 0, life: 0.6, max: 0.6, color: C.exit, v: 2 });
          this.particles.push({ k: 'text', x, y: y - 0.6, x2: 0, y2: 0, vx: 0, vy: -1, life: 1.4, max: 1.4, color: C.exit, v: 0, text: '₵' + v.v });
          break;
        case 'selfsave':
          this.flash = 0.9;
          this.flashColor = '#ffffff';
          this.particles.push({ k: 'ring', x, y, x2: 0, y2: 0, vx: 0, vy: 0, life: 0.8, max: 0.8, color: col, v: 4 });
          break;
        case 'echoDeath':
          for (let i = 0; i < 18; i++) this.particles.push({ k: 'pix', x, y, x2: 0, y2: 0, vx: (Math.random() - 0.5) * 5, vy: -Math.random() * 5, life: 0.8, max: 0.8, color: col, v: 3 });
          break;
        case 'emp':
          this.particles.push({ k: 'ring', x, y, x2: 0, y2: 0, vx: 0, vy: 0, life: 0.5, max: 0.5, color: C.rare, v: f(v.v ?? ONE * 4) });
          break;
        case 'smoke':
          this.particles.push({ k: 'ring', x, y, x2: 0, y2: 0, vx: 0, vy: 0, life: 0.3, max: 0.3, color: C.text2, v: 3 });
          break;
        case 'shake':
          this.shakeAmp = Math.max(this.shakeAmp, (v.v ?? 3) * 1.5);
          break;
        case 'hitstop':
          // hit-stop only when the present (or no one in particular) caused it
          if (v.c === w.presentId) hitstop = Math.max(hitstop, v.v ?? 0);
          break;
        case 'sentinel':
          this.particles.push({ k: 'ring', x, y, x2: 0, y2: 0, vx: 0, vy: 0, life: 0.4, max: 0.4, color: col, v: 1 });
          break;
      }
    }
    return { hitstop };
  }

  private drawParticles(dt: number): void {
    const ctx = this.ctx;
    const s = this.scale;
    const keep: Particle[] = [];
    for (const p of this.particles) {
      p.life -= dt;
      if (p.life <= 0) continue;
      keep.push(p);
      const a = p.life / p.max;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 0.92;
      p.vy *= 0.92;
      const x = this.sx(p.x);
      const y = this.sy(p.y);
      switch (p.k) {
        case 'tracer':
          ctx.strokeStyle = hexA(p.color, a);
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(x, y);
          ctx.lineTo(this.sx(p.x2), this.sy(p.y2));
          ctx.stroke();
          break;
        case 'arc': {
          ctx.strokeStyle = hexA(p.color, a);
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(x, y);
          const n = 6;
          for (let i = 1; i <= n; i++) {
            const tx = p.x + ((p.x2 - p.x) * i) / n + (i < n ? (Math.random() - 0.5) * 0.4 : 0);
            const ty = p.y + ((p.y2 - p.y) * i) / n + (i < n ? (Math.random() - 0.5) * 0.4 : 0);
            ctx.lineTo(this.sx(tx), this.sy(ty));
          }
          ctx.stroke();
          break;
        }
        case 'dot':
        case 'pix':
          ctx.fillStyle = hexA(p.color, a);
          ctx.fillRect(x - p.v / 2, y - p.v / 2, p.v, p.v);
          break;
        case 'text':
          ctx.fillStyle = hexA(p.color, Math.min(1, a * 2));
          ctx.font = `700 ${Math.round(s * 0.38)}px "JetBrains Mono", monospace`;
          ctx.textAlign = 'center';
          ctx.fillText(p.text ?? '', x, y);
          break;
        case 'ring':
          ctx.strokeStyle = hexA(p.color, a);
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.arc(x, y, Math.max(1, (1 - a) * p.v * s + 4), 0, Math.PI * 2);
          ctx.stroke();
          break;
        case 'flash': {
          const grd = ctx.createRadialGradient(x, y, 0, x, y, p.v * s);
          grd.addColorStop(0, hexA(p.color, a));
          grd.addColorStop(1, hexA(p.color, 0));
          ctx.fillStyle = grd;
          ctx.beginPath();
          ctx.arc(x, y, p.v * s, 0, Math.PI * 2);
          ctx.fill();
          break;
        }
      }
    }
    this.particles = keep;
  }

  private drawRain(dt: number): void {
    const ctx = this.ctx;
    ctx.strokeStyle = 'rgba(143,163,199,0.18)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (const r of this.rain) {
      r.y += dt * 1.4 * r.s;
      r.x += dt * 0.15 * r.s;
      if (r.y > 1) {
        r.y -= 1;
        r.x = Math.random();
      }
      if (r.x > 1) r.x -= 1;
      const x = r.x * this.W;
      const y = r.y * this.H;
      ctx.moveTo(x, y);
      ctx.lineTo(x + 3 * r.s, y + 14 * r.s);
    }
    ctx.stroke();
  }

  private drawVignette(w: World): void {
    const ctx = this.ctx;
    const grd = ctx.createRadialGradient(this.W / 2, this.H / 2, Math.min(this.W, this.H) * 0.35, this.W / 2, this.H / 2, Math.max(this.W, this.H) * 0.75);
    grd.addColorStop(0, 'rgba(7,11,20,0)');
    grd.addColorStop(1, 'rgba(7,11,20,0.75)');
    ctx.fillStyle = grd;
    ctx.fillRect(0, 0, this.W, this.H);
    // alarm: red pulse on the edges
    if (w.alarmTick >= 0) {
      const a = 0.12 + 0.1 * Math.sin(this.time * 6);
      const g2 = ctx.createRadialGradient(this.W / 2, this.H / 2, Math.min(this.W, this.H) * 0.4, this.W / 2, this.H / 2, Math.max(this.W, this.H) * 0.7);
      g2.addColorStop(0, 'rgba(255,59,78,0)');
      g2.addColorStop(1, `rgba(255,59,78,${profile.settings.reduceFlash ? a * 0.4 : a})`);
      ctx.fillStyle = g2;
      ctx.fillRect(0, 0, this.W, this.H);
    }
    // time fracture: desaturating blue tint
    if (w.fracture > 0) {
      ctx.fillStyle = 'rgba(46,230,255,0.08)';
      ctx.fillRect(0, 0, this.W, this.H);
    }
  }

  /** VHS rewind overlay, t goes 0 → 1 over 1.2 s. */
  drawRewind(t: number, label: string): void {
    const ctx = this.ctx;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    const reduce = profile.settings.reduceMotion || profile.settings.reduceFlash;
    ctx.fillStyle = `rgba(7,11,20,${0.35 + 0.3 * t})`;
    ctx.fillRect(0, 0, this.W, this.H);
    if (!reduce) {
      for (let i = 0; i < 14; i++) {
        const y = ((i * 97 + t * 1600) % this.H) | 0;
        ctx.fillStyle = `rgba(232,238,249,${0.05 + Math.random() * 0.08})`;
        ctx.fillRect(0, y, this.W, 2 + Math.random() * 6);
      }
      // chromatic offset bars
      ctx.fillStyle = 'rgba(255,79,216,0.08)';
      ctx.fillRect(6, 0, this.W, this.H);
      ctx.fillStyle = 'rgba(46,230,255,0.08)';
      ctx.fillRect(-6, 0, this.W, this.H);
    }
    ctx.fillStyle = C.text;
    ctx.font = `700 ${Math.round(Math.min(64, this.W / 12))}px "Chakra Petch"`;
    ctx.textAlign = 'center';
    ctx.fillText(label, this.W / 2, this.H / 2);
  }
}

function smokeAt(w: World, x: number, y: number): boolean {
  for (const s of w.smokes) {
    const dx = x - f(s.x);
    const dy = y - f(s.y);
    const r = f(s.r);
    if (dx * dx + dy * dy < r * r) return true;
  }
  return false;
}

// ---------------------------------------------------------------------------
// Map baking
// ---------------------------------------------------------------------------
function hash2(x: number, y: number): number {
  let h = (x * 374761393 + y * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function bakeMap(c: CanvasRenderingContext2D, w: World): void {
  const g = w.grid;
  c.fillStyle = C.bg;
  c.fillRect(0, 0, g.w * TP, g.h * TP);
  const at = (x: number, y: number) => g.get(x, y);
  const solid = (t: number) => t === T.WALL || t === T.WEAK;
  // floors
  for (let y = 0; y < g.h; y++) {
    for (let x = 0; x < g.w; x++) {
      const t = at(x, y);
      const px = x * TP;
      const py = y * TP;
      const r = hash2(x, y);
      switch (t) {
        case T.FLOOR:
        case T.GATE:
        case T.LASER:
        case T.PLATE:
          c.fillStyle = r < 0.5 ? '#0f1729' : '#101a2e';
          c.fillRect(px, py, TP, TP);
          c.strokeStyle = 'rgba(42,58,92,0.35)';
          c.lineWidth = 1;
          c.strokeRect(px + 0.5, py + 0.5, TP - 1, TP - 1);
          break;
        case T.OUT:
          c.fillStyle = r < 0.33 ? '#0a101c' : r < 0.66 ? '#0b111e' : '#0c1220';
          c.fillRect(px, py, TP, TP);
          // wet asphalt reflections
          if (r > 0.92) {
            c.fillStyle = 'rgba(46,230,255,0.05)';
            c.fillRect(px + 4, py + 8, TP - 8, 4);
          }
          break;
        case T.VAULT:
          c.fillStyle = '#131a2a';
          c.fillRect(px, py, TP, TP);
          c.strokeStyle = 'rgba(255,200,61,0.10)';
          c.strokeRect(px + 2.5, py + 2.5, TP - 5, TP - 5);
          break;
        case T.CATWALK:
          c.fillStyle = '#0c1424';
          c.fillRect(px, py, TP, TP);
          c.strokeStyle = 'rgba(143,163,199,0.25)';
          for (let i = 4; i < TP; i += 6) {
            c.beginPath();
            c.moveTo(px + i, py);
            c.lineTo(px + i, py + TP);
            c.stroke();
          }
          break;
        case T.PAD:
          c.fillStyle = '#0d1626';
          c.fillRect(px, py, TP, TP);
          break;
        case T.WATER: {
          c.fillStyle = '#061226';
          c.fillRect(px, py, TP, TP);
          c.strokeStyle = 'rgba(79,163,255,0.12)';
          c.beginPath();
          c.moveTo(px, py + 10 + r * 10);
          c.quadraticCurveTo(px + TP / 2, py + 6 + r * 10, px + TP, py + 10 + r * 10);
          c.stroke();
          break;
        }
        case T.RUBBLE:
          c.fillStyle = '#121a2a';
          c.fillRect(px, py, TP, TP);
          c.fillStyle = '#2a3446';
          for (let i = 0; i < 6; i++) c.fillRect(px + hash2(x * 7 + i, y) * TP, py + hash2(x, y * 5 + i) * TP, 4, 3);
          break;
        case T.GLASS_BROKEN:
          c.fillStyle = '#0f1729';
          c.fillRect(px, py, TP, TP);
          c.fillStyle = 'rgba(191,233,255,0.35)';
          for (let i = 0; i < 5; i++) c.fillRect(px + hash2(x * 3 + i, y) * TP, py + hash2(x, y * 3 + i) * TP, 2, 2);
          break;
        default:
          c.fillStyle = '#0f1729';
          c.fillRect(px, py, TP, TP);
      }
    }
  }
  // helipad marking
  const pads: { x: number; y: number }[] = [];
  for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) if (at(x, y) === T.PAD) pads.push({ x, y });
  if (pads.length) {
    const mx = pads.reduce((a, p) => a + p.x, 0) / pads.length;
    const my = pads.reduce((a, p) => a + p.y, 0) / pads.length;
    c.strokeStyle = 'rgba(61,255,138,0.35)';
    c.lineWidth = 3;
    c.beginPath();
    c.arc((mx + 0.5) * TP, (my + 0.5) * TP, TP * 1.6, 0, Math.PI * 2);
    c.stroke();
    c.fillStyle = 'rgba(61,255,138,0.35)';
    c.font = `700 ${TP * 1.6}px "Chakra Petch", sans-serif`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText('H', (mx + 0.5) * TP, (my + 0.5) * TP);
    c.textBaseline = 'alphabetic';
  }
  // low walls, containers, glass
  for (let y = 0; y < g.h; y++) {
    for (let x = 0; x < g.w; x++) {
      const t = at(x, y);
      const px = x * TP;
      const py = y * TP;
      if (t === T.LOW) {
        c.fillStyle = '#1e2a40';
        c.fillRect(px + 2, py + 4, TP - 4, TP - 8);
        c.fillStyle = '#2b3b5a';
        c.fillRect(px + 2, py + 4, TP - 4, 6);
        c.strokeStyle = 'rgba(143,163,199,0.35)';
        c.strokeRect(px + 2.5, py + 4.5, TP - 5, TP - 9);
      } else if (t === T.CONT) {
        const hue = Math.floor(hash2(Math.floor(x / 3), Math.floor(y / 4)) * 4);
        const cols = ['#5a1f2c', '#1f3f5a', '#4a3a16', '#1f4a36'];
        c.fillStyle = cols[hue];
        c.fillRect(px, py, TP, TP);
        c.strokeStyle = 'rgba(0,0,0,0.35)';
        for (let i = 3; i < TP; i += 5) {
          c.beginPath();
          c.moveTo(px + i, py);
          c.lineTo(px + i, py + TP);
          c.stroke();
        }
        c.fillStyle = 'rgba(255,255,255,0.06)';
        c.fillRect(px, py, TP, 4);
      } else if (t === T.GLASS) {
        c.fillStyle = 'rgba(79,163,255,0.18)';
        c.fillRect(px, py + TP * 0.35, TP, TP * 0.3);
        c.strokeStyle = 'rgba(191,233,255,0.7)';
        c.lineWidth = 1.5;
        c.strokeRect(px + 0.5, py + TP * 0.35, TP - 1, TP * 0.3);
      }
    }
  }
  // walls: 3/4 view (top face + front face), neon trim on the floor edge
  for (let y = 0; y < g.h; y++) {
    for (let x = 0; x < g.w; x++) {
      const t = at(x, y);
      if (!solid(t)) continue;
      const px = x * TP;
      const py = y * TP;
      const weak = t === T.WEAK;
      c.fillStyle = weak ? '#2a2233' : '#1a2338';
      c.fillRect(px, py, TP, TP);
      // top face highlight
      c.fillStyle = weak ? '#3a2e46' : '#243150';
      c.fillRect(px, py, TP, TP * 0.7);
      if (weak) {
        // cracks
        c.strokeStyle = 'rgba(255,200,61,0.55)';
        c.lineWidth = 1.5;
        c.beginPath();
        c.moveTo(px + 6, py + 4);
        c.lineTo(px + 14, py + 14);
        c.lineTo(px + 10, py + 22);
        c.moveTo(px + 14, py + 14);
        c.lineTo(px + 24, py + 18);
        c.stroke();
      }
      // edges toward walkable tiles
      const below = at(x, y + 1);
      const above = at(x, y - 1);
      const left = at(x - 1, y);
      const right = at(x + 1, y);
      c.lineWidth = 2;
      c.strokeStyle = 'rgba(46,230,255,0.28)';
      if (!solid(below)) {
        c.fillStyle = '#121a2c';
        c.fillRect(px, py + TP * 0.7, TP, TP * 0.3);
        c.beginPath();
        c.moveTo(px, py + TP - 1);
        c.lineTo(px + TP, py + TP - 1);
        c.stroke();
      }
      if (!solid(above)) {
        c.beginPath();
        c.moveTo(px, py + 1);
        c.lineTo(px + TP, py + 1);
        c.stroke();
      }
      if (!solid(left)) {
        c.beginPath();
        c.moveTo(px + 1, py);
        c.lineTo(px + 1, py + TP);
        c.stroke();
      }
      if (!solid(right)) {
        c.beginPath();
        c.moveTo(px + TP - 1, py);
        c.lineTo(px + TP - 1, py + TP);
        c.stroke();
      }
    }
  }
  // neon signs and lamp pools (deterministic decoration from the level id)
  let seed = 0;
  for (const ch of w.level.id) seed = (seed * 31 + ch.charCodeAt(0)) | 0;
  c.globalCompositeOperation = 'lighter';
  const lamps = 18;
  for (let i = 0; i < lamps; i++) {
    const lx = Math.floor(hash2(seed + i, 3) * g.w);
    const ly = Math.floor(hash2(seed, i * 7 + 1) * g.h);
    const t = at(lx, ly);
    if (solid(t) || t === T.WATER) continue;
    const col = [C.present, '#FF4FD8', '#4FA3FF', '#FFB020'][i % 4];
    const grd = c.createRadialGradient((lx + 0.5) * TP, (ly + 0.5) * TP, 0, (lx + 0.5) * TP, (ly + 0.5) * TP, TP * 4);
    grd.addColorStop(0, hexA(col, 0.09));
    grd.addColorStop(1, hexA(col, 0));
    c.fillStyle = grd;
    c.fillRect((lx - 4) * TP, (ly - 4) * TP, TP * 9, TP * 9);
  }
  c.globalCompositeOperation = 'source-over';
}

export { echoColor };
export type { Unit };
