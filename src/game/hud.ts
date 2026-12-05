// In-game HUD, drawn on the canvas in screen space: tape counter, loop dots,
// mini-timeline, roster chips, health / dodge / gadget / ability, Chronite ring,
// alarm timer, combo, off-screen arrows, interaction prompt, toasts and touch controls.
import BAL from '../core/balance.json';
import { ONE } from '../core/fixed';
import type { Raid } from '../core/raid';
import type { SimEvent } from '../core/types';
import { TGT, tkind, type World } from '../core/world';
import { clock, money, t } from './i18n';
import type { Input } from './input';
import { C, GLYPH, ROMAN, echoColor, hexA, unitColor } from './palette';
import type { Renderer } from './render';
import { profile } from './save';

const f = (v: number) => v / ONE;

interface Toast {
  text: string;
  color: string;
  life: number;
  big?: boolean;
}

export class Hud {
  toasts: Toast[] = [];
  caption = '';
  captionLife = 0;
  banner = '';
  bannerColor = C.text;
  bannerLife = 0;
  showJumpHint = false;

  toast(text: string, color: string = C.text, big = false, life = 2.4): void {
    this.toasts.push({ text, color, life, big });
    if (this.toasts.length > 4) this.toasts.shift();
  }
  setBanner(text: string, color: string, life = 2): void {
    this.banner = text;
    this.bannerColor = color;
    this.bannerLife = life;
  }
  setCaption(text: string, life = 6): void {
    this.caption = text;
    this.captionLife = life;
  }

  private font(px: number, weight = 600, fam = '"Chakra Petch", sans-serif'): string {
    const k = [0.9, 1, 1.18][profile.settings.textSize] ?? 1;
    return `${weight} ${Math.round(px * k)}px ${fam}`;
  }

  draw(r: Renderer, w: World, raid: Raid | null, input: Input, dt: number, opt: { showTouch: boolean; demoNote?: string; prevEvents: SimEvent[][] }): void {
    const ctx = r.ctx;
    const W = r.W;
    const H = r.H;
    ctx.setTransform(r.dpr, 0, 0, r.dpr, 0, 0);
    ctx.textBaseline = 'alphabetic';
    const p = w.present;
    const loops = w.cfg.totalLoops;
    const li = w.cfg.loopIndex;
    const pad = 16;
    input.chipRects = [];

    // --- tape counter (top left) --------------------------------------------------
    ctx.fillStyle = 'rgba(7,11,20,0.72)';
    roundRect(ctx, pad, pad, 250, 58, 8);
    ctx.fill();
    ctx.strokeStyle = C.stroke;
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = C.text;
    ctx.font = this.font(15, 700);
    ctx.textAlign = 'left';
    ctx.fillText(t('hud.loop', { a: li + 1, b: loops }), pad + 12, pad + 22);
    // loop dots
    for (let i = 0; i < loops; i++) {
      const x = pad + 120 + i * 16;
      ctx.beginPath();
      ctx.arc(x, pad + 17, 5, 0, Math.PI * 2);
      if (i < li) {
        ctx.fillStyle = echoColor(i);
        ctx.fill();
      } else if (i === li) {
        ctx.fillStyle = C.present;
        ctx.fill();
      } else {
        ctx.strokeStyle = C.text2;
        ctx.stroke();
      }
    }
    // REC + time
    const blink = Math.floor(r.time * 2) % 2 === 0;
    ctx.fillStyle = blink ? C.enemy : hexA(C.enemy, 0.3);
    ctx.beginPath();
    ctx.arc(pad + 18, pad + 42, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = C.text2;
    ctx.font = this.font(12, 700);
    ctx.fillText(t('hud.rec'), pad + 28, pad + 46);
    ctx.fillStyle = C.text;
    ctx.font = this.font(20, 700, '"JetBrains Mono", monospace');
    const left = w.loopTicks - w.tick;
    ctx.fillText(clock(w.tick), pad + 70, pad + 48);
    ctx.fillStyle = left < 600 ? C.enemy : C.text2;
    ctx.font = this.font(13, 600, '"JetBrains Mono", monospace');
    ctx.fillText('−' + clock(left), pad + 140, pad + 47);

    // --- mini-timeline (top center) -----------------------------------------------
    const tlW = Math.min(460, W - 620);
    if (tlW > 160) {
      const tx = (W - tlW) / 2;
      const ty = pad + 8;
      ctx.fillStyle = 'rgba(7,11,20,0.6)';
      roundRect(ctx, tx - 8, ty - 6, tlW + 16, 26 + opt.prevEvents.length * 6, 6);
      ctx.fill();
      ctx.strokeStyle = C.stroke;
      ctx.beginPath();
      ctx.moveTo(tx, ty + 6);
      ctx.lineTo(tx + tlW, ty + 6);
      ctx.stroke();
      // previous loops' key events
      opt.prevEvents.forEach((evs, i) => {
        const y = ty + 14 + i * 6;
        ctx.fillStyle = echoColor(i);
        for (const e of evs) {
          if (!['pickup', 'death', 'extract', 'kill', 'hack', 'breach', 'alarm', 'selfsave'].includes(e.type)) continue;
          if (e.u !== i && e.type !== 'alarm') continue;
          const x = tx + (e.t / w.loopTicks) * tlW;
          ctx.fillStyle = e.type === 'death' ? C.enemy : e.type === 'alarm' ? C.suspicion : e.type === 'extract' ? C.exit : echoColor(i);
          ctx.fillRect(x - 1.5, y - 2, 3, 4);
        }
      });
      // heli window
      for (const e of w.exits) {
        if (!e.open) continue;
        ctx.fillStyle = hexA(C.exit, 0.35);
        ctx.fillRect(tx + (e.open[0] / w.loopTicks) * tlW, ty + 3, ((e.open[1] - e.open[0]) / w.loopTicks) * tlW, 6);
      }
      if (w.alarmTick >= 0) {
        ctx.fillStyle = C.enemy;
        ctx.fillRect(tx + (w.alarmTick / w.loopTicks) * tlW - 1, ty, 3, 12);
      }
      const hx = tx + (w.tick / w.loopTicks) * tlW;
      ctx.fillStyle = C.present;
      ctx.fillRect(hx - 1, ty - 3, 2, 18);
    }

    // --- expected loot (top right) ------------------------------------------------
    const exp = raid?.lastResult?.lootValue ?? 0;
    let now = 0;
    for (const l of w.loot) if (l.state === 'extracted') now += l.value;
    ctx.textAlign = 'right';
    ctx.fillStyle = C.text2;
    ctx.font = this.font(12, 600);
    ctx.fillText(t('hud.expected'), W - pad - 4, pad + 16);
    ctx.fillStyle = C.loot;
    ctx.font = this.font(22, 700, '"JetBrains Mono", monospace');
    ctx.fillText(money(Math.max(exp, now)), W - pad - 4, pad + 42);
    // carried by the present
    let carried = 0;
    for (const id of p.carry) carried += w.lootById(id)?.value ?? 0;
    if (carried) {
      ctx.fillStyle = hexA(C.loot, 0.7);
      ctx.font = this.font(13, 600, '"JetBrains Mono", monospace');
      ctx.fillText('+' + money(carried), W - pad - 4, pad + 60);
    }

    // --- roster chips (left) -----------------------------------------------------
    let cy = pad + 76;
    for (const u of w.units) {
      const isP = u.id === w.presentId;
      const col = unitColor(u.loop, isP);
      const st = u.extracted ? 'extracted' : !u.alive ? 'dead' : isP ? 'present' : u.kind === 'sentinel' ? 'sentinel' : u.stuck ? 'stuck' : 'playing';
      ctx.fillStyle = isP ? 'rgba(46,230,255,0.12)' : 'rgba(7,11,20,0.6)';
      roundRect(ctx, pad, cy, 170, 26, 13);
      ctx.fill();
      ctx.strokeStyle = hexA(col, isP ? 0.9 : 0.5);
      ctx.stroke();
      ctx.fillStyle = col;
      ctx.font = this.font(13, 700);
      ctx.textAlign = 'left';
      ctx.fillText(`${GLYPH[u.loop % GLYPH.length]} ${ROMAN[u.loop]} ${t('kit.' + u.kit)}`, pad + 10, cy + 18);
      ctx.fillStyle = st === 'dead' ? C.enemy : st === 'extracted' ? C.exit : C.text2;
      ctx.font = this.font(11, 600);
      ctx.textAlign = 'right';
      ctx.fillText(t('state.' + st), pad + 162, cy + 17);
      // hp sliver
      if (u.alive && !u.extracted) {
        ctx.fillStyle = hexA(col, 0.8);
        ctx.fillRect(pad + 12, cy + 22, 146 * Math.max(0, u.hp / u.maxHp), 2);
      }
      if (!isP && u.alive && !u.extracted && w.cfg.loopIndex === w.cfg.totalLoops - 1 && !w.jumpUsed) {
        input.chipRects.push({ x: pad, y: cy, w: 170, h: 26, loop: u.loop });
      }
      cy += 32;
    }
    if (this.showJumpHint && !w.jumpUsed && li === loops - 1 && w.units.length > 1) {
      ctx.fillStyle = C.text2;
      ctx.font = this.font(11, 500);
      ctx.textAlign = 'left';
      ctx.fillText(t('hud.jumpHint'), pad, cy + 10);
    }

    // --- alarm -------------------------------------------------------------------------
    if (w.alarmTick >= 0) {
      const late = w.mods.has('lateAlarm') ? 120 : 0;
      const gates = w.alarmTick + BAL.alarm.gatesAfter * 60 + late - w.tick;
      const reinf = w.alarmTick + BAL.alarm.reinforceAfter * 60 + late - w.tick;
      ctx.textAlign = 'center';
      ctx.fillStyle = C.enemy;
      ctx.font = this.font(20, 800);
      const msg = gates > 0 ? `⚠ ${t('hud.alarm')} · ${t('hud.gatesIn', { s: (gates / 60).toFixed(1) })}` : reinf > 0 ? `⚠ ${t('hud.gatesClosed')} · ${(reinf / 60).toFixed(1)}` : `⚠ ${t('hud.reinforce')}`;
      ctx.fillText(msg, W / 2, pad + 78);
    }
    // heli window info
    for (const e of w.exits) {
      if (!e.open) continue;
      ctx.textAlign = 'center';
      ctx.font = this.font(13, 600);
      if (w.tick < e.open[0] && e.open[0] - w.tick < 600) {
        ctx.fillStyle = C.exit;
        ctx.fillText(t('hud.heliIn', { s: ((e.open[0] - w.tick) / 60).toFixed(0) }), W / 2, pad + 98);
      } else if (w.tick >= e.open[0] && w.tick < e.open[1]) {
        ctx.fillStyle = C.exit;
        ctx.fillText(`${t('hud.heliOpen')} · ${((e.open[1] - w.tick) / 60).toFixed(0)} s`, W / 2, pad + 98);
      }
    }

    // --- combo -------------------------------------------------------------------------
    if (w.combo >= 2) {
      ctx.textAlign = 'right';
      ctx.fillStyle = C.suspicion;
      ctx.font = this.font(26, 800);
      ctx.fillText(`×${w.combo}`, W - pad - 4, pad + 96);
      ctx.font = this.font(11, 700);
      ctx.fillText(t('hud.combo'), W - pad - 4, pad + 110);
      ctx.fillStyle = hexA(C.suspicion, 0.6);
      ctx.fillRect(W - pad - 64, pad + 116, 60 * Math.min(1, w.comboTimer / (BAL.combo.window * 60)), 3);
    }

    // --- bottom left: hp, dodge, gadget, ability, Chronite ------------------------------
    if (!opt.showTouch || true) {
      const bx = pad;
      const by = H - pad - 66;
      ctx.fillStyle = 'rgba(7,11,20,0.7)';
      roundRect(ctx, bx, by, 300, 66, 8);
      ctx.fill();
      ctx.strokeStyle = C.stroke;
      ctx.stroke();
      // HP
      const hp = Math.max(0, p.hp / p.maxHp);
      ctx.fillStyle = '#0b1220';
      ctx.fillRect(bx + 12, by + 12, 180, 10);
      ctx.fillStyle = hp < 0.3 ? C.enemy : C.present;
      ctx.fillRect(bx + 12, by + 12, 180 * hp, 10);
      ctx.fillStyle = C.text;
      ctx.font = this.font(11, 700, '"JetBrains Mono", monospace');
      ctx.textAlign = 'left';
      ctx.fillText(`${Math.max(0, Math.ceil(p.hp))}`, bx + 198, by + 21);
      // dodge charges
      for (let i = 0; i < BAL.move.dodgeCharges; i++) {
        ctx.fillStyle = i < p.dodgeCharges ? C.present : '#1a2335';
        ctx.fillRect(bx + 12 + i * 22, by + 30, 18, 5);
      }
      // gadget / ability
      ctx.font = this.font(12, 600);
      ctx.fillStyle = p.gadget === 'none' || p.gadgetUsed ? C.text2 : C.text;
      ctx.fillText(`Q ${t('gadget.' + p.gadget)}${p.gadgetUsed ? ' ✓' : ''}`, bx + 12, by + 54);
      ctx.fillStyle = p.abilityUses > 0 ? C.text : C.text2;
      ctx.fillText(`F ${t('kit.' + p.kit + '.ability')} ×${p.abilityUses}`, bx + 130, by + 54);
      // Chronite ring
      const kx = bx + 268;
      const ky = by + 30;
      const k = Math.min(1, w.kronit / BAL.fracture.cost);
      ctx.strokeStyle = '#1a2335';
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.arc(kx, ky, 18, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = w.kronit >= BAL.fracture.cost ? C.present : C.rare;
      ctx.beginPath();
      ctx.arc(kx, ky, 18, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * k);
      ctx.stroke();
      ctx.fillStyle = C.text;
      ctx.font = this.font(11, 700, '"JetBrains Mono", monospace');
      ctx.textAlign = 'center';
      ctx.fillText(String(Math.floor(w.kronit)), kx, ky + 4);
      if (w.fracture > 0) {
        ctx.fillStyle = C.present;
        ctx.font = this.font(12, 800);
        ctx.fillText(t('hud.fracture'), kx - 40, by - 8);
      }
    }

    // --- interaction prompt ----------------------------------------------------------
    if (p.alive && !p.extracted && !p.interact) {
      const code = w.findInteractTarget(p);
      if (code > 0) {
        const kind = tkind(code);
        const label = kind === TGT.TERMINAL ? t('hud.interact.terminal') : kind === TGT.HANDOVER ? t('hud.interact.handover') : kind === TGT.LOOT ? t('hud.interact.loot') : t('hud.interact.hack');
        const x = r.sx(f(p.x));
        const y = r.sy(f(p.y)) + r.scale * 1.1;
        ctx.font = this.font(13, 700);
        const tw = ctx.measureText(label).width + 40;
        ctx.fillStyle = 'rgba(7,11,20,0.8)';
        roundRect(ctx, x - tw / 2, y - 14, tw, 24, 12);
        ctx.fill();
        ctx.strokeStyle = C.loot;
        ctx.stroke();
        ctx.fillStyle = C.loot;
        ctx.textAlign = 'center';
        ctx.fillText((input.usingTouch ? '' : 'E · ') + label, x, y + 3);
      }
    }

    // --- off-screen arrows: echoes and open exits --------------------------------------
    const arrows: { x: number; y: number; color: string; label: string }[] = [];
    for (const u of w.units) {
      if (u.id === w.presentId || !u.alive || u.extracted) continue;
      arrows.push({ x: f(u.x), y: f(u.y), color: echoColor(u.loop), label: GLYPH[u.loop % GLYPH.length] });
    }
    for (const e of w.exits) {
      if (!w.exitOpen(e)) continue;
      arrows.push({ x: (e.x0 + e.x1 + 1) / 2, y: (e.y0 + e.y1 + 1) / 2, color: C.exit, label: e.kind === 'heli' ? 'H' : '⇥' });
    }
    for (const a of arrows) {
      const sx = r.sx(a.x);
      const sy = r.sy(a.y);
      const m = 40;
      if (sx > m && sy > m && sx < W - m && sy < H - m) continue;
      const cx = W / 2;
      const cy2 = H / 2;
      const ang = Math.atan2(sy - cy2, sx - cx);
      const k2 = Math.min((W / 2 - m) / Math.abs(Math.cos(ang) || 1e-6), (H / 2 - m) / Math.abs(Math.sin(ang) || 1e-6));
      const ax = cx + Math.cos(ang) * k2;
      const ay = cy2 + Math.sin(ang) * k2;
      ctx.save();
      ctx.translate(ax, ay);
      ctx.rotate(ang);
      ctx.fillStyle = a.color;
      ctx.beginPath();
      ctx.moveTo(12, 0);
      ctx.lineTo(-6, -8);
      ctx.lineTo(-6, 8);
      ctx.fill();
      ctx.restore();
      ctx.fillStyle = a.color;
      ctx.font = this.font(12, 700);
      ctx.textAlign = 'center';
      ctx.fillText(a.label, ax - Math.cos(ang) * 20, ay - Math.sin(ang) * 20 + 4);
    }

    // --- banner, toasts, captions --------------------------------------------------------
    if (this.bannerLife > 0) {
      this.bannerLife -= dt;
      const a = Math.min(1, this.bannerLife * 2);
      ctx.textAlign = 'center';
      ctx.fillStyle = hexA(this.bannerColor, a);
      ctx.font = this.font(Math.min(44, W / 16), 800);
      ctx.fillText(this.banner, W / 2, Math.max(H * 0.3, 160));
    }
    let ty2 = H * 0.36;
    for (const ts of this.toasts) {
      ts.life -= dt;
      const a = Math.min(1, ts.life * 2);
      ctx.fillStyle = hexA(ts.color, a);
      ctx.font = this.font(ts.big ? 22 : 15, 700);
      ctx.textAlign = 'center';
      ctx.fillText(ts.text, W / 2, ty2);
      ty2 += ts.big ? 30 : 22;
    }
    this.toasts = this.toasts.filter((x) => x.life > 0);
    const caption = opt.demoNote ?? (this.captionLife > 0 ? this.caption : '');
    if (this.captionLife > 0) this.captionLife -= dt;
    if (caption) {
      ctx.font = this.font(16, 600, 'Inter, sans-serif');
      const cw = Math.min(W - 40, ctx.measureText(caption).width + 40);
      const cyy = H - pad - (opt.showTouch ? 250 : 100);
      ctx.fillStyle = 'rgba(7,11,20,0.82)';
      roundRect(ctx, (W - cw) / 2, cyy - 24, cw, 36, 8);
      ctx.fill();
      ctx.strokeStyle = C.present;
      ctx.stroke();
      ctx.fillStyle = C.text;
      ctx.textAlign = 'center';
      ctx.fillText(caption, W / 2, cyy);
    }

    // --- restart hold ring -------------------------------------------------------------
    if (input.restartHeld > 0.05) {
      const k3 = Math.min(1, input.restartHeld / 0.8);
      ctx.strokeStyle = C.present;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(W / 2, H / 2, 40, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * k3);
      ctx.stroke();
      ctx.fillStyle = C.text;
      ctx.font = this.font(12, 600);
      ctx.textAlign = 'center';
      ctx.fillText(t('hud.hold'), W / 2, H / 2 + 64);
    }

    if (opt.showTouch) this.drawTouch(r, input, w);
  }

  private drawTouch(r: Renderer, input: Input, w: World): void {
    const ctx = r.ctx;
    const L = input.layout;
    const p = w.present;
    // move stick
    const ms = input.moveStick;
    if (ms.active) {
      ctx.strokeStyle = hexA(C.text, 0.3);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(ms.ox, ms.oy, 70, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = hexA(C.present, 0.35);
      ctx.beginPath();
      ctx.arc(ms.ox + ms.x * 70, ms.oy + ms.y * 70, 28, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.fillStyle = hexA(C.text, 0.08);
      ctx.beginPath();
      ctx.arc(profile.settings.leftHanded ? r.W - 130 : 130, r.H - 130, 60, 0, Math.PI * 2);
      ctx.fill();
    }
    // fire stick
    const fz = L.fire;
    const as = input.aimStick;
    ctx.fillStyle = hexA(C.enemy, as.active ? 0.22 : 0.12);
    ctx.beginPath();
    ctx.arc(fz.x, fz.y, fz.r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = hexA(C.enemy, 0.6);
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = hexA(C.text, 0.8);
    ctx.beginPath();
    ctx.arc(fz.x + as.x * fz.r * 0.6, fz.y + as.y * fz.r * 0.6, fz.r * 0.35, 0, Math.PI * 2);
    ctx.fill();
    const labels: Record<string, string> = { dodge: '»', gadget: 'Q', ability: 'F', fracture: '◷', interact: 'E', restart: '↺', pause: 'II' };
    for (const b of L.buttons) {
      let col = C.text;
      let on = true;
      if (b.id === 'fracture') {
        col = C.present;
        on = w.kronit >= BAL.fracture.cost;
      }
      if (b.id === 'gadget') on = p.gadget !== 'none' && !p.gadgetUsed;
      if (b.id === 'ability') on = p.abilityUses > 0;
      if (b.id === 'interact') {
        on = w.findInteractTarget(p) > 0;
        col = C.loot;
      }
      ctx.fillStyle = hexA(col, on ? 0.2 : 0.06);
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = hexA(col, on ? 0.8 : 0.25);
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = hexA(col, on ? 1 : 0.35);
      ctx.font = this.font(b.r * 0.7, 800);
      ctx.textAlign = 'center';
      ctx.fillText(labels[b.id], b.x, b.y + b.r * 0.25);
      if (b.id === 'fracture') {
        const k = Math.min(1, w.kronit / BAL.fracture.cost);
        ctx.strokeStyle = C.present;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(b.x, b.y, b.r + 4, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * k);
        ctx.stroke();
      }
    }
  }
}

export function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
