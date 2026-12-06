// In-game HUD drawn on the overlay canvas with the material UI kit (gfx/ui2d):
// a VHS tape-counter housing with rolling digits, reels, REC LED and mini-timeline
// (top center), a glass loot / status panel (top left), cassette-label roster chips
// (top right), event pills, world-anchored prompts and warnings, off-screen distance
// markers, an ability dock with rubber keycaps and the liquid Time Fracture ring.
import { portrait } from './gfx/portrait';
import BAL from '../core/balance.json';
import { ONE } from '../core/fixed';
import type { Raid } from '../core/raid';
import type { SimEvent } from '../core/types';
import { TGT, tkind, type World } from '../core/world';
import type { Renderer3D as Renderer } from './gfx/scene3d';
import { FONT, cassette, glass, glowText, label, liquidRing, mechCounter, metalPanel, pill, reel, rr, rubberButton, segBar } from './gfx/ui2d';
import { clock, money, t } from './i18n';
import type { Input } from './input';
import { C, GLYPH, ROMAN, echoColor, hexA, unitColor } from './palette';
import { profile } from './save';

const f = (v: number) => v / ONE;

interface Toast {
  text: string;
  color: string;
  life: number;
  big?: boolean;
}

const LOOT_ICON: Record<string, { icon: string; color: string }> = {
  cash: { icon: '₵', color: C.loot },
  chip: { icon: '▣', color: C.rare },
  relic: { icon: '◆', color: C.epic },
  core: { icon: '⬢', color: C.loot },
};

export class Hud {
  toasts: Toast[] = [];
  caption = '';
  captionLife = 0;
  banner = '';
  bannerColor = C.text;
  bannerLife = 0;
  showJumpHint = false;
  private reelA = 0;
  private ui = 1; // HUD panel scale
  private W = 0; // logical (scaled) viewport
  private H = 0;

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

  private get k(): number {
    return [0.9, 1, 1.18][profile.settings.textSize] ?? 1;
  }

  draw(r: Renderer, w: World, raid: Raid | null, input: Input, dt: number, opt: { showTouch: boolean; demoNote?: string; prevEvents: SimEvent[][]; reticle?: boolean }): void {
    const ctx = r.ctx;
    // panels scale with the viewport so small landscape phones keep most of the view
    const ui = Math.max(0.62, Math.min(1, r.W / 1280, r.H / 640));
    this.ui = ui;
    this.W = r.W / ui;
    this.H = r.H / ui;
    const W = this.W;
    const H = this.H;
    ctx.setTransform(r.dpr, 0, 0, r.dpr, 0, 0);
    ctx.textBaseline = 'alphabetic';
    const p = w.present;
    const pad = 14;
    const compact = W < 760;
    input.chipRects = [];
    this.reelA += dt * (w.fracture > 0 ? 1.5 : 4);

    // world-anchored elements go first so panels sit on top of them
    this.drawWorldMarks(r, w, input);
    if (opt.reticle && input.usingMouse) this.drawReticle(r, w, input);
    this.drawOffscreen(r, w);
    ctx.setTransform(r.dpr * ui, 0, 0, r.dpr * ui, 0, 0);

    const counterBottom = this.drawCounter(r, w, opt.prevEvents, pad, compact);
    this.drawStatus(r, w, raid, pad, compact, opt.showTouch);
    this.drawRoster(r, w, input, pad, compact, opt.showTouch);
    this.drawPills(r, w, dt, counterBottom + 10);
    if (!opt.showTouch) this.drawDock(r, w, pad);

    // --- banner (major events) --------------------------------------------------------
    if (this.bannerLife > 0) {
      this.bannerLife -= dt;
      const a = Math.min(1, this.bannerLife * 2);
      ctx.save();
      ctx.globalAlpha = a;
      glowText(ctx, this.banner, W / 2, Math.max(H * 0.32, 190), this.bannerColor, `800 italic ${Math.round(Math.min(46, W / 15))}px ${FONT.ui}`, 24);
      ctx.restore();
    }

    // --- caption ---------------------------------------------------------------------------
    const caption = opt.demoNote ?? (this.captionLife > 0 ? this.caption : '');
    if (this.captionLife > 0) this.captionLife -= dt;
    if (caption) {
      ctx.font = `600 ${Math.round(15 * this.k)}px ${FONT.body}`;
      const cw = Math.min(W - 40, ctx.measureText(caption).width + 56);
      const cyy = H - pad - (opt.showTouch ? 260 : compact ? 150 : 118);
      glass(ctx, (W - cw) / 2, cyy - 25, cw, 40, 8, 0.86, C.present);
      ctx.fillStyle = C.present;
      ctx.shadowColor = C.present;
      ctx.shadowBlur = 10;
      ctx.fillRect((W - cw) / 2 + 10, cyy - 15, 3, 20);
      ctx.shadowBlur = 0;
      ctx.fillStyle = C.text;
      ctx.textAlign = 'center';
      ctx.fillText(caption, W / 2 + 6, cyy);
    }

    // --- restart hold ring ---------------------------------------------------------------
    if (input.restartHeld > 0.05) {
      const k3 = Math.min(1, input.restartHeld / 0.8);
      liquidRing(ctx, W / 2, H / 2, 38, k3, C.present, r.time, k3 >= 1);
      ctx.fillStyle = C.text;
      ctx.font = `700 22px ${FONT.ui}`;
      ctx.textAlign = 'center';
      ctx.fillText('↺', W / 2, H / 2 + 8);
      label(ctx, t('hud.hold'), W / 2, H / 2 + 66, C.text, 12, 'center');
    }

    ctx.setTransform(r.dpr, 0, 0, r.dpr, 0, 0);
    if (opt.showTouch) this.drawTouch(r, input, w);
  }

  // --- VHS housing: counter, reels, REC, loop dots, mini-timeline ----------------------------
  private drawCounter(r: Renderer, w: World, prev: SimEvent[][], pad: number, compact: boolean): number {
    const ctx = r.ctx;
    const W = this.W;
    const loops = w.cfg.totalLoops;
    const li = w.cfg.loopIndex;
    const hw = compact ? Math.min(W - 2 * pad, 330) : Math.min(500, W - 640 > 360 ? 500 : Math.max(380, W - 560));
    const lanes = prev.length;
    const hh = compact ? 64 : 82 + lanes * 5;
    const x = (W - hw) / 2;
    const y = pad;
    const inner = metalPanel(ctx, x, y, hw, hh, { r: 9, border: 5 });
    // reels on both sides
    const rr0 = compact ? 13 : 17;
    const progress = w.tick / w.loopTicks;
    reel(ctx, inner.x + rr0 + 8, inner.y + rr0 + 7, rr0, this.reelA, 1 - progress);
    reel(ctx, inner.x + inner.w - rr0 - 8, inner.y + rr0 + 7, rr0, this.reelA * 1.3, progress);
    // counter: mm:ss on drums, the seconds drum rolls continuously
    const sec = w.tick / 60;
    const mm = String(Math.floor(sec / 60)).padStart(2, '0');
    const ss = String(Math.floor(sec % 60)).padStart(2, '0');
    const dw = compact ? 15 : 19;
    const dh = compact ? 24 : 30;
    const txt = `${mm}:${ss}`;
    const roll = Math.max(0, (sec % 1) - 0.82) / 0.18; // snap like a real counter
    const cx0 = inner.x + rr0 * 2 + 22;
    const cw = mechCounter(ctx, cx0, inner.y + 5, txt, dw, dh, roll);
    // REC LED + loop
    const ledX = cx0 + cw + 16;
    const ledY = inner.y + 13;
    const on = Math.floor(r.time * 1.6) % 2 === 0;
    ctx.save();
    ctx.shadowColor = C.enemy;
    ctx.shadowBlur = on ? 12 : 0;
    const lg = ctx.createRadialGradient(ledX - 1.5, ledY - 1.5, 0, ledX, ledY, 5);
    lg.addColorStop(0, on ? '#ffd0d4' : '#5a2228');
    lg.addColorStop(1, on ? C.enemy : '#2a1014');
    ctx.fillStyle = lg;
    ctx.beginPath();
    ctx.arc(ledX, ledY, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    label(ctx, t('hud.rec'), ledX + 10, ledY + 4, on ? '#ff8a95' : 'rgba(255,140,150,0.5)', 11);
    label(ctx, t('hud.loop', { a: li + 1, b: loops }), ledX - 5, inner.y + 33, C.text, compact ? 10 : 12);
    // loop dots
    const dotsX = ledX + (compact ? 64 : 84);
    for (let i = 0; i < loops; i++) {
      const dx = dotsX + i * 13;
      const dy = ledY;
      ctx.beginPath();
      ctx.arc(dx, dy, 4.2, 0, Math.PI * 2);
      if (i <= li) {
        const col = i === li ? C.present : echoColor(i);
        ctx.save();
        ctx.shadowColor = col;
        ctx.shadowBlur = 8;
        ctx.fillStyle = col;
        ctx.fill();
        ctx.restore();
      } else {
        ctx.strokeStyle = 'rgba(200,210,230,0.45)';
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }
    }
    // remaining time
    const left = w.loopTicks - w.tick;
    ctx.font = `700 ${compact ? 11 : 13}px ${FONT.mono}`;
    ctx.textAlign = 'right';
    ctx.fillStyle = left < 600 ? C.enemy : 'rgba(200,215,240,0.75)';
    ctx.fillText('−' + clock(left), inner.x + inner.w - rr0 * 2 - 22, inner.y + 33);
    if (compact) return y + hh;
    // mini-timeline with 15 s ticks
    const tx = inner.x + 14;
    const tw = inner.w - 28;
    const ty = inner.y + 47;
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    rr(ctx, tx - 4, ty - 4, tw + 8, 14 + lanes * 5, 3);
    ctx.fill();
    ctx.strokeStyle = 'rgba(200,215,240,0.25)';
    ctx.lineWidth = 1;
    const secs = w.loopTicks / 60;
    ctx.font = `600 8px ${FONT.mono}`;
    ctx.fillStyle = 'rgba(200,215,240,0.45)';
    ctx.textAlign = 'center';
    for (let s = 0; s <= secs; s += 15) {
      const xx = tx + (s / secs) * tw;
      ctx.beginPath();
      ctx.moveTo(xx, ty - 3);
      ctx.lineTo(xx, ty + 2);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(tx, ty);
    ctx.lineTo(tx + tw, ty);
    ctx.stroke();
    // heli windows
    for (const e of w.exits) {
      if (!e.open) continue;
      ctx.fillStyle = hexA(C.exit, 0.45);
      ctx.fillRect(tx + (e.open[0] / w.loopTicks) * tw, ty - 2, ((e.open[1] - e.open[0]) / w.loopTicks) * tw, 4);
    }
    // previous loops' key events, one lane each
    prev.forEach((evs, i) => {
      const ly = ty + 6 + i * 5;
      ctx.fillStyle = hexA(echoColor(i), 0.25);
      ctx.fillRect(tx, ly, tw, 1);
      for (const e of evs) {
        if (!['pickup', 'death', 'extract', 'kill', 'hack', 'breach', 'alarm', 'selfsave'].includes(e.type)) continue;
        if (e.u !== i && e.type !== 'alarm') continue;
        const xx = tx + (e.t / w.loopTicks) * tw;
        ctx.fillStyle = e.type === 'death' ? C.enemy : e.type === 'alarm' ? C.suspicion : e.type === 'extract' ? C.exit : echoColor(i);
        ctx.fillRect(xx - 1.5, ly - 1.5, 3, 4);
      }
    });
    if (w.alarmTick >= 0) {
      ctx.fillStyle = C.enemy;
      ctx.fillRect(tx + (w.alarmTick / w.loopTicks) * tw - 1, ty - 4, 2, 10 + lanes * 5);
    }
    // playhead
    const hx = tx + progress * tw;
    ctx.save();
    ctx.shadowColor = C.present;
    ctx.shadowBlur = 8;
    ctx.fillStyle = C.present;
    ctx.fillRect(hx - 1, ty - 5, 2, 12 + lanes * 5);
    ctx.beginPath();
    ctx.moveTo(hx - 4, ty - 7);
    ctx.lineTo(hx + 4, ty - 7);
    ctx.lineTo(hx, ty - 3);
    ctx.fill();
    ctx.restore();
    return y + hh;
  }

  // --- top left: expected loot, present kit, segmented HP, cargo ---------------------------
  private drawStatus(r: Renderer, w: World, raid: Raid | null, pad: number, compact: boolean, touch: boolean): void {
    const ctx = r.ctx;
    const p = w.present;
    const pw = compact ? 176 : 232;
    const ph = compact ? 104 : 136;
    const x = pad;
    const y = compact ? 64 + pad + 8 : pad;
    if (touch && compact) return;
    const inner = metalPanel(ctx, x, y, pw, ph, { r: 9, border: 5 });
    const ix = inner.x + 10;
    let yy = inner.y + 16;
    label(ctx, t('hud.expected'), ix, yy, 'rgba(255,215,130,0.8)', compact ? 9 : 10);
    const exp = raid?.lastResult?.lootValue ?? 0;
    let banked = 0;
    let onWay = 0;
    for (const l of w.loot) {
      if (l.state === 'extracted') banked += l.value;
      else if (l.state === 'carried') {
        const u = w.unitById(l.carrier);
        if (u && u.alive) onWay += l.value;
      }
    }
    yy += compact ? 20 : 25;
    glowText(ctx, money(Math.max(exp, banked + onWay)), ix, yy, C.loot, `700 ${compact ? 18 : 24}px ${FONT.mono}`, 10, 'left');
    yy += compact ? 14 : 17;
    ctx.font = `600 ${compact ? 9 : 10}px ${FONT.ui}`;
    ctx.textAlign = 'left';
    ctx.fillStyle = C.exit;
    ctx.fillText(`● ${money(banked)} ${t('hud.banked')}`, ix, yy);
    ctx.fillStyle = 'rgba(255,215,130,0.85)';
    ctx.fillText(`● ${money(onWay)} ${t('hud.onTheWay')}`, ix + (compact ? 78 : 104), yy);
    // divider
    yy += 9;
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    ctx.fillRect(ix, yy, inner.w - 20, 1);
    yy += compact ? 14 : 17;
    // present kit + HP
    const col = C.present;
    ctx.font = `700 ${compact ? 11 : 13}px ${FONT.ui}`;
    ctx.fillStyle = col;
    ctx.fillText(`${GLYPH[p.loop % GLYPH.length]} ${ROMAN[p.loop]} · ${t('kit.' + p.kit).toUpperCase()}`, ix, yy);
    ctx.textAlign = 'right';
    ctx.font = `700 ${compact ? 12 : 15}px ${FONT.mono}`;
    const hpf = Math.max(0, p.hp / p.maxHp);
    ctx.fillStyle = hpf < 0.3 ? C.enemy : C.text;
    ctx.fillText(String(Math.max(0, Math.ceil(p.hp))), inner.x + inner.w - 10, yy);
    yy += 7;
    segBar(ctx, ix, yy, inner.w - 20, compact ? 6 : 8, 10, hpf, hpf < 0.3 ? C.enemy : col);
    if (compact) return;
    yy += 16;
    // cargo slots
    label(ctx, t('hud.cargo'), ix, yy + 9, 'rgba(190,205,230,0.6)', 9);
    const slots: string[] = [];
    for (const id of p.carry) {
      const l = w.lootById(id);
      if (!l) continue;
      const n = (BAL.loot as any)[l.type]?.slots ?? 1;
      for (let i = 0; i < n; i++) slots.push(l.type);
    }
    const sx0 = ix + 64;
    for (let i = 0; i < BAL.loot.carrySlots; i++) {
      const sx = sx0 + i * 30;
      rr(ctx, sx, yy, 26, 14, 3);
      ctx.fillStyle = 'rgba(0,0,0,0.55)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.12)';
      ctx.stroke();
      const s = slots[i];
      if (s) {
        const li = LOOT_ICON[s];
        ctx.save();
        ctx.shadowColor = li.color;
        ctx.shadowBlur = 8;
        ctx.fillStyle = hexA(li.color, 0.3);
        rr(ctx, sx, yy, 26, 14, 3);
        ctx.fill();
        ctx.fillStyle = li.color;
        ctx.font = `800 11px ${FONT.ui}`;
        ctx.textAlign = 'center';
        ctx.fillText(li.icon, sx + 13, yy + 11);
        ctx.restore();
      }
    }
    // dodge pips
    for (let i = 0; i < BAL.move.dodgeCharges; i++) {
      const dx = sx0 + BAL.loot.carrySlots * 30 + 10 + i * 12;
      ctx.fillStyle = i < p.dodgeCharges ? C.present : 'rgba(255,255,255,0.12)';
      ctx.beginPath();
      ctx.moveTo(dx, yy + 2);
      ctx.lineTo(dx + 6, yy + 7);
      ctx.lineTo(dx, yy + 12);
      ctx.fill();
    }
  }

  // --- top right: roster cards with portraits --------------------------------------------------------
  private drawRoster(r: Renderer, w: World, input: Input, pad: number, compact: boolean, touch: boolean): void {
    const ctx = r.ctx;
    const cw = compact ? 160 : 214;
    const ch = compact ? 38 : 50;
    const x = this.W - pad - cw;
    let y = touch ? 66 / this.ui : pad;
    if (compact && !touch) y = 64 + pad + 8;
    const li = w.cfg.loopIndex;
    const jumpable = li === w.cfg.totalLoops - 1 && !w.jumpUsed;
    for (const u of w.units) {
      const isP = u.id === w.presentId;
      const col = unitColor(u.loop, isP);
      const st = u.extracted ? 'extracted' : !u.alive ? 'dead' : isP ? 'present' : u.kind === 'sentinel' ? 'sentinel' : u.stuck ? 'stuck' : 'playing';
      const stCol = st === 'dead' ? '#ff5a6a' : st === 'extracted' ? '#3dff8a' : st === 'present' ? '#2ee6ff' : '#9fb0cc';
      const icon = st === 'dead' ? '✕' : st === 'extracted' ? '✓' : st === 'present' ? '●' : '▶';
      cassette(ctx, x, y, cw, ch, {
        color: col,
        numeral: ROMAN[u.loop],
        glyph: GLYPH[u.loop % GLYPH.length],
        name: t('kit.' + u.kit),
        status: `${icon} ${t('state.' + st)}`,
        statusColor: stCol,
        present: isP,
        hp: u.alive && !u.extracted ? Math.max(0, u.hp / u.maxHp) : 0,
        dim: !u.alive || u.extracted,
        portrait: portrait(u.kit)?.bust,
      });
      if (!isP && u.alive && !u.extracted && jumpable) input.chipRects.push({ x: x * this.ui, y: y * this.ui, w: cw * this.ui, h: ch * this.ui, loop: u.loop });
      y += ch + 6;
    }
    if (this.showJumpHint && jumpable && w.units.length > 1) {
      ctx.font = `600 ${Math.round(11 * this.k)}px ${FONT.body}`;
      ctx.textAlign = 'right';
      ctx.fillStyle = C.text2;
      ctx.fillText(t('hud.jumpHint'), this.W - pad, y + 10);
      y += 18;
    }
    // combo under the roster
    if (w.combo >= 2) {
      const cx = this.W - pad;
      glowText(ctx, `×${w.combo}`, cx - 4, y + 34, C.suspicion, `800 italic ${compact ? 26 : 34}px ${FONT.ui}`, 16, 'right');
      label(ctx, t('hud.combo'), cx - 4, y + 48, C.suspicion, 10, 'right');
      ctx.fillStyle = 'rgba(0,0,0,0.5)';
      ctx.fillRect(cx - 74, y + 54, 70, 3);
      ctx.fillStyle = C.suspicion;
      ctx.fillRect(cx - 74, y + 54, 70 * Math.min(1, w.comboTimer / (BAL.combo.window * 60)), 3);
    }
  }

  // --- event pills under the counter: alarm, heli, toasts ----------------------------------------
  private drawPills(r: Renderer, w: World, dt: number, y0: number): void {
    const ctx = r.ctx;
    const W = this.W;
    let y = y0 + 14;
    const sz = Math.round(12 * this.k);
    if (w.alarmTick >= 0) {
      const late = w.mods.has('lateAlarm') ? 120 : 0;
      const gates = w.alarmTick + BAL.alarm.gatesAfter * 60 + late - w.tick;
      const reinf = w.alarmTick + BAL.alarm.reinforceAfter * 60 + late - w.tick;
      const msg = gates > 0 ? `${t('hud.alarm')} · ${t('hud.gatesIn', { s: (gates / 60).toFixed(1) })}` : reinf > 0 ? `${t('hud.gatesClosed')} · ${(reinf / 60).toFixed(1)}` : t('hud.reinforce');
      pill(ctx, W / 2, y, msg, C.enemy, { icon: '⚠', size: sz + 1, solid: Math.floor(r.time * 3) % 2 === 0 });
      y += sz * 2.1 + 6;
    }
    for (const e of w.exits) {
      if (!e.open) continue;
      if (w.tick < e.open[0] && e.open[0] - w.tick < 600) {
        pill(ctx, W / 2, y, t('hud.heliIn', { s: ((e.open[0] - w.tick) / 60).toFixed(0) }), C.exit, { icon: '✈', size: sz });
        y += sz * 2.1 + 6;
      } else if (w.tick >= e.open[0] && w.tick < e.open[1]) {
        pill(ctx, W / 2, y, `${t('hud.heliOpen')} · ${((e.open[1] - w.tick) / 60).toFixed(0)} s`, C.exit, { icon: '✈', size: sz });
        y += sz * 2.1 + 6;
      }
    }
    for (const ts of this.toasts) {
      ts.life -= dt;
      const a = Math.min(1, ts.life * 2.5);
      const s = ts.big ? sz + 3 : sz;
      pill(ctx, W / 2, y, ts.text, ts.color, { size: s, alpha: a, icon: ts.color === C.exit ? '✓' : ts.color === C.enemy ? '✕' : undefined });
      y += s * 2.1 + 6;
    }
    this.toasts = this.toasts.filter((x) => x.life > 0);
  }

  // --- desktop ability dock (bottom left): keycaps + liquid fracture ring ---------------------------
  private drawDock(r: Renderer, w: World, pad: number): void {
    const ctx = r.ctx;
    const p = w.present;
    const H = this.H;
    const ringR = 30;
    const dockW = 300;
    const dockH = 84;
    const x = pad;
    const y = H - pad - dockH;
    const inner = metalPanel(ctx, x, y, dockW, dockH, { r: 12, border: 5 });
    const cy = inner.y + inner.h / 2 - 2;
    const kr = 21;
    let kx = inner.x + 10 + kr;
    // dodge
    const dodgeOn = p.dodgeCharges > 0;
    rubberButton(ctx, kx, cy, kr, { label: '»', sub: 'SPACE', color: C.present, enabled: dodgeOn, round: false, count: p.dodgeCharges, glyphSize: 18 });
    label(ctx, t('hud.dodge'), kx, inner.y + inner.h - 3, 'rgba(190,205,230,0.6)', 8, 'center');
    kx += kr * 2 + 14;
    // gadget
    const gOn = p.gadget !== 'none' && !p.gadgetUsed;
    rubberButton(ctx, kx, cy, kr, { label: gadgetGlyph(p.gadget), sub: 'Q', color: C.rare, enabled: gOn, round: false, count: p.gadget === 'none' ? null : gOn ? 1 : 0, glyphSize: 16 });
    label(ctx, p.gadget === 'none' ? t('hud.gadget') : t('gadget.' + p.gadget), kx, inner.y + inner.h - 3, 'rgba(190,205,230,0.6)', 8, 'center');
    kx += kr * 2 + 14;
    // ability
    const aOn = p.abilityUses > 0;
    rubberButton(ctx, kx, cy, kr, { label: abilityGlyph(p.kit), sub: 'F', color: C.loot, enabled: aOn, round: false, count: p.abilityUses, glyphSize: 16 });
    label(ctx, t('hud.ability'), kx, inner.y + inner.h - 3, 'rgba(190,205,230,0.6)', 8, 'center');
    kx += kr + 18 + ringR;
    // Time Fracture ring
    const full = w.kronit >= BAL.fracture.cost;
    const k = Math.min(1, w.kronit / BAL.fracture.cost);
    const rx = inner.x + inner.w - ringR - 12;
    liquidRing(ctx, rx, cy + 2, ringR - 4, w.fracture > 0 ? 1 : k, w.fracture > 0 ? '#ffffff' : full ? C.present : C.rare, r.time, full || w.fracture > 0);
    ctx.textAlign = 'center';
    ctx.font = `800 16px ${FONT.ui}`;
    ctx.fillStyle = full ? C.present : 'rgba(200,215,240,0.75)';
    ctx.fillText('⧗', rx, cy - 1);
    ctx.font = `700 10px ${FONT.mono}`;
    ctx.fillText(`${Math.round(k * 100)}%`, rx, cy + 13);
    label(ctx, 'SHIFT', rx, inner.y + inner.h - 3, full ? C.present : 'rgba(190,205,230,0.6)', 8, 'center');
    if (w.fracture > 0) glowText(ctx, t('hud.fracture'), x + dockW / 2, y - 10, C.present, `800 14px ${FONT.ui}`, 12);
  }

  // --- world-anchored prompts and warnings ----------------------------------------------------------
  /** Aim reticle at the mouse with a dashed aim line from the present unit (replaces the OS cursor). */
  private drawReticle(r: Renderer, w: World, input: Input): void {
    const ctx = r.ctx;
    const p = w.present;
    if (!p || !p.alive || p.extracted) return;
    const mx = input.mouseX;
    const my = input.mouseY;
    const u = r.project(p.x / ONE, p.y / ONE, 1.0);
    ctx.save();
    ctx.setLineDash([6, 6]);
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = 'rgba(46,230,255,0.35)';
    ctx.beginPath();
    ctx.moveTo(u.x, u.y);
    ctx.lineTo(mx, my);
    ctx.stroke();
    ctx.setLineDash([]);
    // dark under-stroke so the reticle reads on any background
    for (const [col, lw] of [['rgba(0,0,0,0.75)', 4], [C.present, 2]] as const) {
      ctx.strokeStyle = col;
      ctx.lineWidth = lw;
      ctx.beginPath();
      ctx.arc(mx, my, 13, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        ctx.moveTo(mx + dx * 8, my + dy * 8);
        ctx.lineTo(mx + dx * 19, my + dy * 19);
      }
      ctx.stroke();
    }
    ctx.fillStyle = C.present;
    ctx.beginPath();
    ctx.arc(mx, my, 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  private drawWorldMarks(r: Renderer, w: World, input: Input): void {
    const ctx = r.ctx;
    const p = w.present;
    const sz = Math.round(12 * this.k);
    if (p.alive && !p.extracted && !p.interact) {
      const code = w.findInteractTarget(p);
      if (code > 0) {
        const kind = tkind(code);
        let text = kind === TGT.TERMINAL ? t('hud.interact.terminal') : kind === TGT.HANDOVER ? t('hud.interact.handover') : kind === TGT.LOOT ? t('hud.interact.loot') : t('hud.interact.hack');
        if (kind === TGT.LOOT) {
          // nearest loot on the ground: show its value
          let best = -1;
          let bd = 1e18;
          for (const l of w.loot) {
            if (l.state !== 'world') continue;
            const d = (l.x - p.x) ** 2 + (l.y - p.y) ** 2;
            if (d < bd) {
              bd = d;
              best = l.value;
            }
          }
          if (best > 0) text += ` · ${money(best)}`;
        }
        const pp = r.project(f(p.x), f(p.y), 0);
        pill(ctx, pp.x, pp.y + r.scale * 1.25, (input.usingTouch ? '' : '[E] ') + text.toUpperCase(), C.loot, { icon: '✋', size: sz });
      }
    }
    // sniper aiming warnings
    for (const e of w.enemies) {
      if (e.type !== 'sniper' || !e.alive || e.aimQ <= 0) continue;
      const left = Math.max(0, (BAL.enemies.sniper.aim * 240 - e.aimQ) / 240);
      const tp = r.project(f(e.aimX), f(e.aimY), 2.9);
      pill(ctx, tp.x, tp.y - 10, t('hud.sniperAim', { s: left.toFixed(1) }), C.enemy, { icon: '⚠', size: sz, solid: Math.floor(r.time * 6) % 2 === 0 });
    }
  }

  // --- off-screen markers: echoes and open exits, with distance ----------------------------------------
  private drawOffscreen(r: Renderer, w: World): void {
    const ctx = r.ctx;
    const W = r.W;
    const H = r.H;
    const p = w.present;
    const px = f(p.x);
    const py = f(p.y);
    const marks: { x: number; y: number; color: string; text: string; icon: string }[] = [];
    for (const u of w.units) {
      if (u.id === w.presentId || !u.alive || u.extracted) continue;
      marks.push({ x: f(u.x), y: f(u.y), color: echoColor(u.loop), text: ROMAN[u.loop], icon: GLYPH[u.loop % GLYPH.length] });
    }
    for (const e of w.exits) {
      if (!w.exitOpen(e)) continue;
      const ex = (e.x0 + e.x1 + 1) / 2;
      const ey = (e.y0 + e.y1 + 1) / 2;
      const m = Math.round(Math.hypot(ex - px, ey - py));
      marks.push({ x: ex, y: ey, color: C.exit, text: t(e.kind === 'heli' ? 'hud.heliDist' : 'hud.exitDist', { m }), icon: e.kind === 'heli' ? '✈' : '⇥' });
    }
    const top = Math.min(120, H * 0.18);
    const bottom = H - Math.min(110, H * 0.16);
    for (const a of marks) {
      const sp = r.project(a.x, a.y, 0);
      const m = 30;
      if (sp.x > m && sp.y > top && sp.x < W - m && sp.y < bottom && sp.z < 1) continue;
      const cx = W / 2;
      const cy = (top + bottom) / 2;
      const ang = Math.atan2(sp.y - cy, sp.x - cx);
      const hw = W / 2 - 70;
      const hh = (bottom - top) / 2 - 14;
      const k2 = Math.min(hw / Math.abs(Math.cos(ang) || 1e-6), hh / Math.abs(Math.sin(ang) || 1e-6));
      const ax = cx + Math.cos(ang) * k2;
      const ay = cy + Math.sin(ang) * k2;
      // arrow
      ctx.save();
      ctx.translate(ax + Math.cos(ang) * 30, ay + Math.sin(ang) * 14);
      ctx.rotate(ang);
      ctx.shadowColor = a.color;
      ctx.shadowBlur = 10;
      ctx.fillStyle = a.color;
      ctx.beginPath();
      ctx.moveTo(10, 0);
      ctx.lineTo(-5, -7);
      ctx.lineTo(-5, 7);
      ctx.fill();
      ctx.restore();
      pill(ctx, ax, ay, a.text, a.color, { icon: a.icon, size: 11 });
    }
  }

  // --- touch controls: rubber sticks and buttons ---------------------------------------------------------
  private drawTouch(r: Renderer, input: Input, w: World): void {
    const ctx = r.ctx;
    const L = input.layout;
    const p = w.present;
    const ms = input.moveStick;
    const baseX = ms.active ? ms.ox : profile.settings.leftHanded ? r.W - 130 : 130;
    const baseY = ms.active ? ms.oy : r.H - 130;
    stickBase(ctx, baseX, baseY, 66, ms.active);
    rubberButton(ctx, baseX + (ms.active ? ms.x * 56 : 0), baseY + (ms.active ? ms.y * 56 : 0), 30, { label: '', color: C.present, enabled: ms.active });
    const fz = L.fire;
    const as = input.aimStick;
    stickBase(ctx, fz.x, fz.y, fz.r, as.active, C.enemy);
    rubberButton(ctx, fz.x + as.x * fz.r * 0.55, fz.y + as.y * fz.r * 0.55, fz.r * 0.42, { label: '✛', color: C.enemy, enabled: true, pressed: as.active });
    const labels: Record<string, string> = { dodge: '»»', gadget: gadgetGlyph(p.gadget), ability: abilityGlyph(p.kit), fracture: '⧗', interact: '✋', restart: '↺', pause: 'II' };
    for (const b of L.buttons) {
      let col = C.text;
      let on = true;
      let count: number | null = null;
      if (b.id === 'fracture') {
        const k = Math.min(1, w.kronit / BAL.fracture.cost);
        liquidRing(ctx, b.x, b.y, b.r + 6, w.fracture > 0 ? 1 : k, k >= 1 ? C.present : C.rare, r.time, k >= 1);
        col = C.present;
        on = w.kronit >= BAL.fracture.cost;
      }
      if (b.id === 'gadget') {
        on = p.gadget !== 'none' && !p.gadgetUsed;
        col = C.rare;
        count = p.gadget === 'none' ? null : on ? 1 : 0;
      }
      if (b.id === 'ability') {
        on = p.abilityUses > 0;
        col = C.loot;
        count = p.abilityUses;
      }
      if (b.id === 'dodge') {
        on = p.dodgeCharges > 0;
        col = C.present;
        count = p.dodgeCharges;
      }
      if (b.id === 'interact') {
        on = w.findInteractTarget(p) > 0;
        col = C.loot;
      }
      rubberButton(ctx, b.x, b.y, b.r, { label: labels[b.id], color: col, enabled: on, count });
    }
  }
}

function stickBase(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, active: boolean, color = C.present): void {
  ctx.save();
  const g = ctx.createRadialGradient(x, y - r * 0.2, r * 0.2, x, y, r);
  g.addColorStop(0, 'rgba(30,34,42,0.65)');
  g.addColorStop(1, 'rgba(8,10,14,0.8)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  const ring = ctx.createLinearGradient(0, y - r, 0, y + r);
  ring.addColorStop(0, 'rgba(220,225,235,0.6)');
  ring.addColorStop(1, 'rgba(70,76,88,0.6)');
  ctx.strokeStyle = ring;
  ctx.lineWidth = 3;
  ctx.stroke();
  if (active) {
    ctx.strokeStyle = hexA(color, 0.6);
    ctx.shadowColor = color;
    ctx.shadowBlur = 12;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(x, y, r - 5, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();
}

function gadgetGlyph(g: string): string {
  return ({ smoke: '☁', emp: 'ϟ', decoy: '◌', stim: '+', none: '–' } as Record<string, string>)[g] ?? '◇';
}
function abilityGlyph(k: string): string {
  return ({ breacher: '✸', shade: '◐', gunner: '▦', tech: '⌬' } as Record<string, string>)[k] ?? '★';
}

export function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  rr(ctx, x, y, w, h, r);
}
