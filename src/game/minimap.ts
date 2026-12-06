// Overview map used by the briefing and the Cutting Room: the whole level in one
// canvas, with intel overlays, echo paths, event markers and scrub ghost dots.
import BAL from '../core/balance.json';
import { ONE } from '../core/fixed';
import type { LevelDef } from '../core/level';
import { Grid, T } from '../core/map';
import type { Recording, SimEvent } from '../core/types';
import type { TrackFrame } from '../core/raid';
import { C, GLYPH, echoColor, hexA } from './palette';

const f = (v: number) => v / ONE;

export interface MiniOpts {
  intel: number; // Intel Room level (0..5)
  paths?: { rec: Recording; color: string; upto?: number }[];
  events?: { e: SimEvent; color: string }[];
  frame?: TrackFrame | null;
  presentLoop?: number;
  spawn?: number;
  bg?: HTMLCanvasElement | null; // top-down 3D render of the level, grid-aligned
}

const gridCache = new Map<string, Grid>();

export function drawMiniMap(cv: HTMLCanvasElement, lv: LevelDef, o: MiniOpts): { scale: number; ox: number; oy: number } {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const cw = cv.clientWidth || 600;
  const ch = cv.clientHeight || 340;
  cv.width = Math.round(cw * dpr);
  cv.height = Math.round(ch * dpr);
  const ctx = cv.getContext('2d')!;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  let g = gridCache.get(lv.id);
  if (!g) {
    g = Grid.fromRows(lv.rows);
    gridCache.set(lv.id, g);
  }
  const s = Math.min(cw / g.w, ch / g.h);
  const ox = (cw - g.w * s) / 2;
  const oy = (ch - g.h * s) / 2;
  const X = (x: number) => ox + x * s;
  const Y = (y: number) => oy + y * s;
  ctx.fillStyle = C.bg;
  ctx.fillRect(0, 0, cw, ch);
  if (o.bg) {
    ctx.drawImage(o.bg, X(0), Y(0), g.w * s, g.h * s);
    // CRT tint so overlays stay readable
    ctx.fillStyle = 'rgba(4,10,20,0.08)';
    ctx.fillRect(X(0), Y(0), g.w * s, g.h * s);
  } else for (let y = 0; y < g.h; y++) {
    for (let x = 0; x < g.w; x++) {
      const t = g.t[y * g.w + x];
      let col = '';
      switch (t) {
        case T.WALL: col = '#2a3a5c'; break;
        case T.WEAK: col = '#5a4470'; break;
        case T.LOW: col = '#1e2a40'; break;
        case T.CONT: col = '#24304a'; break;
        case T.GLASS: col = '#2f5a80'; break;
        case T.GATE: col = '#6a1f2a'; break;
        case T.LASER: col = '#a0202e'; break;
        case T.WATER: col = '#081a33'; break;
        case T.FLOOR: case T.PLATE: col = '#111a2d'; break;
        case T.VAULT: col = '#1a2135'; break;
        case T.CATWALK: col = '#16213a'; break;
        case T.PAD: col = '#10301f'; break;
        default: col = '#0b111e';
      }
      ctx.fillStyle = col;
      ctx.fillRect(X(x), Y(y), Math.ceil(s), Math.ceil(s));
    }
  }
  // exits
  for (const e of lv.exits) {
    ctx.strokeStyle = C.exit;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(X(e.x0), Y(e.y0), (e.x1 - e.x0 + 1) * s, (e.y1 - e.y0 + 1) * s);
  }
  // spawns
  lv.spawns.forEach((sp, i) => {
    ctx.fillStyle = i === o.spawn ? C.present : hexA(C.present, 0.4);
    ctx.beginPath();
    ctx.arc(X(sp.x), Y(sp.y), Math.max(3, s * 0.6), 0, Math.PI * 2);
    ctx.fill();
  });
  // intel overlays (Intel Room levels)
  if (o.intel >= 1) {
    ctx.strokeStyle = hexA(C.enemy, 0.45);
    ctx.setLineDash([3, 3]);
    for (const e of lv.enemies) {
      if (!e.route || e.route.length < 2) continue;
      ctx.beginPath();
      e.route.forEach((p, i) => (i ? ctx.lineTo(X(p.x), Y(p.y)) : ctx.moveTo(X(p.x), Y(p.y))));
      ctx.closePath();
      ctx.stroke();
    }
    ctx.setLineDash([]);
  }
  if (o.intel >= 2) {
    for (const c of lv.cameras) {
      const a = (c.face * Math.PI) / 180;
      const half = ((BAL.enemies.camera.fov / 2 + 6 + BAL.enemies.camera.sweep / 2) * Math.PI) / 180;
      ctx.fillStyle = hexA(C.suspicion, 0.15);
      ctx.beginPath();
      ctx.moveTo(X(c.x), Y(c.y));
      ctx.arc(X(c.x), Y(c.y), BAL.enemies.camera.range * s, a - half, a + half);
      ctx.closePath();
      ctx.fill();
    }
  }
  // enemies, cameras and turrets are always marked (basic recon)
  for (const e of lv.enemies) {
    ctx.fillStyle = C.enemy;
    ctx.beginPath();
    ctx.arc(X(e.x), Y(e.y), Math.max(2, s * 0.4), 0, Math.PI * 2);
    ctx.fill();
  }
  for (const c of lv.cameras) {
    ctx.fillStyle = C.suspicion;
    ctx.fillRect(X(c.x) - 2, Y(c.y) - 2, 4, 4);
  }
  for (const t of lv.turrets) {
    ctx.strokeStyle = C.enemy;
    ctx.strokeRect(X(t.x) - 3, Y(t.y) - 3, 6, 6);
  }
  // loot (always shown for hand-built levels, Intel 3 for exact procedural spots)
  for (const l of lv.loot) {
    ctx.fillStyle = l.type === 'core' || l.type === 'relic' ? C.epic : C.loot;
    ctx.save();
    ctx.translate(X(l.x), Y(l.y));
    ctx.rotate(Math.PI / 4);
    const r = Math.max(2, s * (l.type === 'core' ? 0.55 : 0.35));
    ctx.fillRect(-r, -r, r * 2, r * 2);
    ctx.restore();
  }
  for (const tm of lv.terminals) {
    ctx.fillStyle = C.rare;
    ctx.fillRect(X(tm.x) - 3, Y(tm.y) - 3, 6, 6);
  }
  // paths
  for (const p of o.paths ?? []) {
    const r = p.rec;
    const n = Math.min(r.len, p.upto ?? r.len);
    ctx.strokeStyle = p.color;
    ctx.lineWidth = 2;
    ctx.globalAlpha = 0.85;
    ctx.beginPath();
    for (let i = 0; i < n; i += 4) {
      const x = X(f(r.px[i]));
      const y = Y(f(r.py[i]));
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.globalAlpha = 1;
  }
  // events
  for (const { e, color } of o.events ?? []) {
    const x = X(f(e.x));
    const y = Y(f(e.y));
    ctx.fillStyle = color;
    ctx.strokeStyle = color;
    ctx.font = `700 ${Math.max(10, s * 1.2)}px "Chakra Petch"`;
    ctx.textAlign = 'center';
    const glyph = e.type === 'death' ? '✕' : e.type === 'pickup' ? '◆' : e.type === 'extract' ? '⇥' : e.type === 'alarm' ? '⚠' : e.type === 'selfsave' ? '★' : e.type === 'breach' ? '✹' : e.type === 'hack' ? '⌁' : '';
    if (glyph) ctx.fillText(glyph, x, y + 4);
  }
  // ghost dots from a track frame
  if (o.frame) {
    const fr = o.frame;
    for (let i = 0; i < fr.e.length; i += 3) {
      if (!(fr.e[i + 2] & 1)) continue;
      ctx.fillStyle = fr.e[i + 2] & 2 ? C.enemy : hexA(C.enemy, 0.7);
      ctx.beginPath();
      ctx.arc(X(f(fr.e[i])), Y(f(fr.e[i + 1])), Math.max(2.5, s * 0.45), 0, Math.PI * 2);
      ctx.fill();
    }
    for (let i = 0; i < fr.u.length; i += 4) {
      const id = fr.u[i];
      const fl = fr.u[i + 3];
      if (!(fl & 1) || fl & 2) continue;
      const col = fl & 8 ? C.present : echoColor(id);
      ctx.fillStyle = col;
      ctx.shadowColor = col;
      ctx.shadowBlur = 8;
      ctx.beginPath();
      ctx.arc(X(f(fr.u[i + 1])), Y(f(fr.u[i + 2])), Math.max(4, s * 0.7), 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.fillStyle = C.bg;
      ctx.font = `700 ${Math.max(8, s * 0.9)}px "Chakra Petch"`;
      ctx.textAlign = 'center';
      ctx.fillText(GLYPH[id % GLYPH.length], X(f(fr.u[i + 1])), Y(f(fr.u[i + 2])) + 3);
    }
  }
  return { scale: s, ox, oy };
}
