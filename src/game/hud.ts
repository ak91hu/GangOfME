// In-game HUD drawn on the overlay canvas with the material UI kit (gfx/ui2d):
// a VHS tape-counter housing with rolling digits, reels, REC LED and mini-timeline
// (top center) with a compass strip under it, a frosted loot panel (top left), cassette roster chips
// (top right), event pills, world-anchored prompts and warnings, off-screen distance
// markers, and two frosted-glass plates at the bottom: health / armor (left) and the weapon
// with fire mode and gadget / ability / Time Fracture quick-slots (right).
import { portrait } from './gfx/portrait';
import BAL from '../core/balance.json';
import { ONE } from '../core/fixed';
import type { Raid } from '../core/raid';
import type { SimEvent } from '../core/types';
import { TGT, TICK, tkind, type World } from '../core/world';
import type { Renderer3D as Renderer } from './gfx/scene3d';
import { FONT, cassette, frostBackdrop, frostPanel, type Backdrop, glass, glowText, keyBadge, label, liquidRing, mechCounter, pill, reel, rr, rubberButton, tickBar } from './gfx/ui2d';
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
  private hpTrail = 1; // lags behind health to show the damage just taken
  private trailId = -1;
  private lastX = 0; // present unit position last frame (reticle movement bloom)
  private lastY = 0;
  private bloom = 0;
  private reticleId = -1;
  private lastTick = 0;
  private reticleSpeed = 0;
  private backdrop: Backdrop | null = null;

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
    if (opt.reticle && input.usingMouse) this.drawReticle(r, w, input, dt);
    this.drawOffscreen(r, w);
    this.backdrop = frostBackdrop(r.canvas);
    // panels ride on the helmet display: a few pixels of inertia (zero with reduced motion)
    ctx.setTransform(r.dpr * ui, 0, 0, r.dpr * ui, r.dpr * r.hudSway.x, r.dpr * r.hudSway.y);

    const counterBottom = this.drawCounter(r, w, opt.prevEvents, pad, compact);
    const compassBottom = this.drawCompass(r, w, counterBottom + 8, compact);
    this.drawStatus(r, w, raid, pad, compact, opt.showTouch);
    this.drawRoster(r, w, input, pad, compact, opt.showTouch);
    this.drawPills(r, w, dt, compassBottom + 4);
    if (!opt.showTouch) {
      this.drawVitals(r, w, dt, pad, this.H - pad - 98);
      this.drawWeapon(r, w, pad, compact);
    } else {
      // touch: the corners belong to the thumbs, so health sits under the loot panel
      this.drawVitals(r, w, dt, pad, compact ? 64 + pad + 8 : pad + 76 + 8);
    }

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
      const cyy = H - pad - (opt.showTouch ? 260 : compact ? 150 : 132);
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
    const inner = frostPanel(ctx, this.backdrop, x, y, hw, hh, { cut: 11 });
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

  // --- top left: expected loot ------------------------------------------------------------------
  private drawStatus(r: Renderer, w: World, raid: Raid | null, pad: number, compact: boolean, touch: boolean): void {
    const ctx = r.ctx;
    const pw = compact ? 176 : 232;
    const ph = compact ? 62 : 76;
    const x = pad;
    const y = compact ? 64 + pad + 8 : pad;
    if (touch && compact) return;
    const inner = frostPanel(ctx, this.backdrop, x, y, pw, ph, { accent: C.loot });
    const ix = inner.x + 8;
    let yy = inner.y + 12;
    label(ctx, t('hud.expected'), ix, yy, 'rgba(255,215,130,0.85)', compact ? 9 : 10);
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
    glowText(ctx, money(Math.max(exp, banked + onWay)), ix, yy, C.loot, `700 ${compact ? 18 : 24}px ${FONT.mono}`, 8, 'left');
    yy += compact ? 14 : 17;
    ctx.font = `600 ${compact ? 9 : 10}px ${FONT.ui}`;
    ctx.textAlign = 'left';
    ctx.fillStyle = C.exit;
    ctx.fillText(`● ${money(banked)} ${t('hud.banked')}`, ix, yy);
    ctx.fillStyle = 'rgba(255,215,130,0.85)';
    ctx.fillText(`● ${money(onWay)} ${t('hud.onTheWay')}`, ix + (compact ? 78 : 104), yy);
  }

  // --- bottom left: health and armor on frosted glass, cargo and dodge charges ----------------------
  private drawVitals(r: Renderer, w: World, dt: number, pad: number, y: number): void {
    const ctx = r.ctx;
    const p = w.present;
    const pw = 300;
    const ph = 98;
    const x = pad;
    const inner = frostPanel(ctx, this.backdrop, x, y, pw, ph);
    const ix = inner.x + 8;
    const iw = inner.w - 16;
    const hpf = Math.max(0, p.hp / p.maxHp);
    if (this.trailId !== p.id || hpf > this.hpTrail) this.hpTrail = hpf;
    this.trailId = p.id;
    this.hpTrail += (hpf - this.hpTrail) * Math.min(1, dt * 1.8);
    const low = hpf < 0.3;
    const col = low ? C.enemy : C.present;
    // header: kit, then health readout
    let yy = inner.y + 16;
    ctx.textAlign = 'left';
    ctx.font = `700 13px ${FONT.ui}`;
    ctx.fillStyle = C.text;
    ctx.fillText(`${GLYPH[p.loop % GLYPH.length]} ${ROMAN[p.loop]} · ${t('kit.' + p.kit).toUpperCase()}`, ix, yy);
    ctx.textAlign = 'right';
    ctx.font = `700 22px ${FONT.mono}`;
    ctx.fillStyle = low ? C.enemy : '#f2f6fb';
    const hpTxt = String(Math.max(0, Math.ceil(p.hp)));
    ctx.fillText(hpTxt, ix + iw - 34, yy + 4);
    ctx.font = `600 11px ${FONT.mono}`;
    ctx.fillStyle = 'rgba(200,212,230,0.55)';
    ctx.fillText(`/${p.maxHp}`, ix + iw, yy + 4);
    // health
    yy += 13;
    label(ctx, t('hud.health'), ix, yy + 7, 'rgba(190,205,230,0.7)', 8);
    tickBar(ctx, ix + 58, yy, iw - 58, 9, 20, hpf, col, this.hpTrail);
    // armor (Breacher: the plate that shrugs off a hit, then recharges) or dodge charges
    yy += 16;
    if (p.kit === 'breacher') {
      const k = p.armorCd > 0 ? 1 - p.armorCd / 300 : 1;
      label(ctx, t('hud.armor'), ix, yy + 6, 'rgba(190,205,230,0.7)', 8);
      tickBar(ctx, ix + 58, yy, iw - 58, 6, 20, k, k >= 1 ? '#cfe6ff' : 'rgba(160,190,230,0.8)');
    } else {
      const n = BAL.move.dodgeCharges;
      const k = (p.dodgeCharges + (p.dodgeCharges < n ? 1 - p.dodgeRecharge / (BAL.move.dodgeRecharge * 60) : 0)) / n;
      label(ctx, t('hud.dodge'), ix, yy + 6, 'rgba(190,205,230,0.7)', 8);
      tickBar(ctx, ix + 58, yy, iw - 58, 6, n * 5, Math.max(0, Math.min(1, k)), '#cfe6ff');
    }
    // cargo slots + dodge key + status ticks
    yy += 14;
    label(ctx, t('hud.cargo'), ix, yy + 10, 'rgba(190,205,230,0.6)', 8);
    const slots: string[] = [];
    for (const id of p.carry) {
      const l = w.lootById(id);
      if (!l) continue;
      const n = (BAL.loot as any)[l.type]?.slots ?? 1;
      for (let i = 0; i < n; i++) slots.push(l.type);
    }
    for (let i = 0; i < BAL.loot.carrySlots; i++) {
      const sx = ix + 58 + i * 28;
      rr(ctx, sx, yy, 24, 14, 2);
      ctx.fillStyle = 'rgba(0,0,0,0.5)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.12)';
      ctx.lineWidth = 1;
      ctx.stroke();
      const s = slots[i];
      if (s) {
        const li = LOOT_ICON[s];
        ctx.save();
        ctx.shadowColor = li.color;
        ctx.shadowBlur = 8;
        ctx.fillStyle = hexA(li.color, 0.28);
        rr(ctx, sx, yy, 24, 14, 2);
        ctx.fill();
        ctx.fillStyle = li.color;
        ctx.font = `800 11px ${FONT.ui}`;
        ctx.textAlign = 'center';
        ctx.fillText(li.icon, sx + 12, yy + 11);
        ctx.restore();
      }
    }
    // dodge: key badge and charge pips
    const dx = ix + 58 + BAL.loot.carrySlots * 28 + 8;
    keyBadge(ctx, 'SPACE', dx, yy, p.dodgeCharges > 0 ? '#e8f4ff' : 'rgba(200,210,225,0.4)');
    for (let i = 0; i < BAL.move.dodgeCharges; i++) {
      const px = dx + 46 + i * 11;
      ctx.fillStyle = i < p.dodgeCharges ? C.present : 'rgba(255,255,255,0.14)';
      ctx.beginPath();
      ctx.moveTo(px, yy + 2);
      ctx.lineTo(px + 6, yy + 7);
      ctx.lineTo(px, yy + 12);
      ctx.fill();
    }
    // active boosts as small lit status ticks on the right
    const fx: [boolean, string][] = [[p.stim > 0, '+'], [p.veil > 0, '◐']];
    let bx = ix + iw;
    for (const [on, g] of fx) {
      if (!on) continue;
      ctx.font = `800 12px ${FONT.ui}`;
      ctx.textAlign = 'right';
      ctx.fillStyle = C.present;
      ctx.shadowColor = C.present;
      ctx.shadowBlur = 8;
      ctx.fillText(g, bx, yy + 11);
      ctx.shadowBlur = 0;
      bx -= 14;
    }
  }

  // --- bottom right: weapon, fire mode, cycle, and gadget / ability / fracture quick-slots ----------
  private drawWeapon(r: Renderer, w: World, pad: number, compact: boolean): void {
    const ctx = r.ctx;
    const p = w.present;
    const pw = compact ? 280 : 340;
    const ph = 98;
    const x = this.W - pad - pw;
    const y = this.H - pad - ph;
    const inner = frostPanel(ctx, this.backdrop, x, y, pw, ph);
    const ix = inner.x + 8;
    const right = inner.x + inner.w - 8;
    const ks = (BAL.kits as any)[p.kit] as { rate: number; spread: number; spinUp?: number };
    // top row: silhouette · fire mode · ammo
    const sw = compact ? 120 : 160;
    weaponSilhouette(ctx, p.kit, ix, inner.y + 4, sw, 30);
    const mode = p.kit === 'breacher' ? 'pump' : p.kit === 'tech' ? 'arc' : 'auto';
    const mx = ix + sw + 12;
    fireModeIcon(ctx, mode, mx, inner.y + 2);
    label(ctx, t('hud.mode.' + mode), mx, inner.y + 40, 'rgba(190,205,230,0.7)', 8);
    // the game has no magazines: the counter reads unlimited, with the cyclic rate under it
    ctx.textAlign = 'right';
    ctx.font = `700 28px ${FONT.mono}`;
    ctx.fillStyle = '#f2f6fb';
    ctx.fillText('∞', right, inner.y + 26);
    ctx.font = `600 9px ${FONT.mono}`;
    ctx.fillStyle = 'rgba(200,212,230,0.6)';
    ctx.fillText(`${Math.round(ks.rate * 60)} ${t('hud.rpm')}`, right, inner.y + 40);
    // bottom row: weapon name and cycle bar (bolt cycling, or the LMG's spin-up) · quick-slots
    const by = inner.y + 50;
    label(ctx, t('weapon.' + p.kit).toUpperCase(), ix, by + 10, 'rgba(225,235,248,0.85)', 9);
    const cd = 60000 / ks.rate;
    let ready = 1 - Math.max(0, Math.min(1, p.fireCd / cd));
    if (p.kit === 'gunner' && ks.spinUp) ready = Math.min(ready, p.spin / (ks.spinUp * 60));
    const slotW = 42;
    const slotsX = right - slotW * 3 + 4;
    tickBar(ctx, ix, by + 20, slotsX - ix - 12, 3, 20, ready, ready >= 1 ? 'rgba(235,244,255,0.9)' : C.present);
    const gOn = p.gadget !== 'none' && !p.gadgetUsed;
    const aOn = p.abilityUses > 0;
    const k = Math.min(1, w.kronit / BAL.fracture.cost);
    const full = k >= 1;
    const slots: [string, string, boolean, string, number | null][] = [
      ['Q', gadgetGlyph(p.gadget), gOn, C.rare, p.gadget === 'none' ? null : gOn ? 1 : 0],
      ['F', abilityGlyph(p.kit), aOn, C.loot, p.abilityUses],
      ['SHIFT', '⧗', full || w.fracture > 0, C.present, null],
    ];
    let sx = slotsX;
    const sh = 30;
    for (const [key, g, on, c, cnt] of slots) {
      const cw = slotW - 4;
      rr(ctx, sx, by, cw, sh, 3);
      ctx.fillStyle = on ? hexA(c, 0.14) : 'rgba(0,0,0,0.45)';
      ctx.fill();
      ctx.strokeStyle = on ? hexA(c, 0.7) : 'rgba(255,255,255,0.12)';
      ctx.lineWidth = 1;
      ctx.stroke();
      if (key === 'SHIFT') liquidRing(ctx, sx + cw / 2 + 4, by + sh / 2 + 2, 10, w.fracture > 0 ? 1 : k, w.fracture > 0 ? '#ffffff' : full ? C.present : C.rare, r.time, full || w.fracture > 0);
      ctx.textAlign = 'center';
      ctx.font = `800 ${key === 'SHIFT' ? 11 : 15}px ${FONT.ui}`;
      ctx.fillStyle = on ? c : 'rgba(200,210,225,0.35)';
      if (on) {
        ctx.shadowColor = c;
        ctx.shadowBlur = 8;
      }
      ctx.fillText(g, sx + cw / 2 + 4, by + 20);
      ctx.shadowBlur = 0;
      // key letter in the top-left corner, count in the bottom-right
      ctx.font = `700 ${key.length > 1 ? 6 : 8}px ${FONT.mono}`;
      ctx.textAlign = 'left';
      ctx.fillStyle = on ? 'rgba(235,244,255,0.85)' : 'rgba(200,210,225,0.4)';
      ctx.fillText(key, sx + 3, by + 9);
      if (cnt !== null) {
        ctx.textAlign = 'right';
        ctx.fillText(String(cnt), sx + cw - 3, by + sh - 3);
      }
      sx += slotW;
    }
    if (w.fracture > 0) glowText(ctx, t('hud.fracture'), x + pw / 2, y - 10, C.present, `800 14px ${FONT.ui}`, 12);
  }

  // --- top center: compass bar under the counter, with objective and echo pins ---------------------
  private drawCompass(r: Renderer, w: World, y: number, compact: boolean): number {
    const ctx = r.ctx;
    const p = w.present;
    const cw = compact ? Math.min(this.W - 28, 300) : 440;
    const ch = 22;
    const cx = this.W / 2;
    const x0 = cx - cw / 2;
    const heading = ((p.face * 360) / 4096 + 90 + 720) % 360; // sim +x is east, +y is south
    const fov = 150;
    const ppd = cw / fov;
    const fade = (dx: number) => Math.max(0, 1 - (Math.abs(dx) / (cw / 2)) ** 2.2);
    ctx.save();
    // translucent strip, fading out at both ends
    const bg = ctx.createLinearGradient(x0, 0, x0 + cw, 0);
    bg.addColorStop(0, 'rgba(8,12,18,0)');
    bg.addColorStop(0.2, 'rgba(8,12,18,0.42)');
    bg.addColorStop(0.8, 'rgba(8,12,18,0.42)');
    bg.addColorStop(1, 'rgba(8,12,18,0)');
    ctx.fillStyle = bg;
    ctx.fillRect(x0, y, cw, ch);
    const line = ctx.createLinearGradient(x0, 0, x0 + cw, 0);
    line.addColorStop(0, 'rgba(220,232,248,0)');
    line.addColorStop(0.5, 'rgba(220,232,248,0.45)');
    line.addColorStop(1, 'rgba(220,232,248,0)');
    ctx.fillStyle = line;
    ctx.fillRect(x0, y + ch - 1, cw, 1);
    // ticks and cardinal letters
    const card = ['n', 'e', 's', 'w'].map((k) => t('compass.' + k));
    const start = Math.ceil((heading - fov / 2) / 5) * 5;
    ctx.textAlign = 'center';
    for (let d = start; d <= heading + fov / 2; d += 5) {
      const dx = (d - heading) * ppd;
      const a = fade(dx);
      if (a <= 0.02) continue;
      const deg = ((d % 360) + 360) % 360;
      const xx = cx + dx;
      if (deg % 45 === 0) {
        const q = deg / 90;
        const txt = deg % 90 === 0 ? card[q] : card[deg === 45 || deg === 315 ? 0 : 2] + card[deg < 180 ? 1 : 3];
        ctx.font = `${deg % 90 === 0 ? 700 : 600} ${deg % 90 === 0 ? 12 : 9}px ${FONT.ui}`;
        ctx.fillStyle = `rgba(235,242,250,${a * (deg % 90 === 0 ? 1 : 0.7)})`;
        ctx.fillText(txt, xx, y + 14);
        if (deg === 0) {
          // north gets a small cyan underline (orange is reserved for the objective)
          ctx.fillStyle = `rgba(46,230,255,${a})`;
          ctx.fillRect(xx - 5, y + 16, 10, 1.5);
        }
      } else {
        const tall = deg % 15 === 0;
        ctx.fillStyle = `rgba(220,232,248,${a * (tall ? 0.6 : 0.3)})`;
        ctx.fillRect(Math.round(xx), y + ch - (tall ? 8 : 5), 1, tall ? 7 : 4);
      }
    }
    const pin = (bearing: number, color: string, big: boolean, text?: string) => {
      let rel = ((bearing - heading + 540) % 360) - 180;
      const off = Math.abs(rel) > fov / 2 - 4;
      rel = Math.max(-fov / 2 + 4, Math.min(fov / 2 - 4, rel));
      const xx = cx + rel * ppd;
      ctx.fillStyle = color;
      ctx.shadowColor = color;
      ctx.shadowBlur = big ? 10 : 6;
      ctx.beginPath();
      if (off) {
        // pinned to the end of the strip: an arrow toward the hidden side
        const s = Math.sign(rel);
        ctx.moveTo(xx + s * 6, y + ch / 2);
        ctx.lineTo(xx - s * 3, y + ch / 2 - 5);
        ctx.lineTo(xx - s * 3, y + ch / 2 + 5);
      } else if (big) {
        ctx.moveTo(xx, y + ch + 1);
        ctx.lineTo(xx - 5, y + ch - 7);
        ctx.lineTo(xx, y + ch - 13);
        ctx.lineTo(xx + 5, y + ch - 7);
      } else {
        ctx.arc(xx, y + ch - 4, 2.5, 0, Math.PI * 2);
      }
      ctx.fill();
      ctx.shadowBlur = 0;
      if (text) {
        ctx.font = `700 10px ${FONT.mono}`;
        ctx.fillStyle = color;
        ctx.textAlign = 'center';
        ctx.fillText(text, xx, y + ch + 13);
      }
    };
    const px = f(p.x);
    const py = f(p.y);
    const bearingTo = (tx: number, ty: number) => ((Math.atan2(ty - py, tx - px) * 180) / Math.PI + 90 + 720) % 360;
    for (const u of w.units) {
      if (u.id === w.presentId || !u.alive || u.extracted) continue;
      pin(bearingTo(f(u.x), f(u.y)), echoColor(u.loop), false);
    }
    // objective: the nearest loot while hands are free, otherwise the nearest (open) exit
    let ox = NaN;
    let oy = NaN;
    let best = Infinity;
    const free = p.carry.length === 0;
    if (free) {
      for (const l of w.loot) {
        if (l.state !== 'world') continue;
        const d = (f(l.x) - px) ** 2 + (f(l.y) - py) ** 2;
        if (d < best) {
          best = d;
          ox = f(l.x);
          oy = f(l.y);
        }
      }
    }
    if (!isFinite(best)) {
      for (const e of w.exits) {
        const ex = (e.x0 + e.x1 + 1) / 2;
        const ey = (e.y0 + e.y1 + 1) / 2;
        const d = (ex - px) ** 2 + (ey - py) ** 2 + (w.exitOpen(e) ? 0 : 1e6);
        if (d < best) {
          best = d;
          ox = ex;
          oy = ey;
        }
      }
    }
    if (isFinite(best)) pin(bearingTo(ox, oy), '#ff9a3d', true, `${Math.round(Math.hypot(ox - px, oy - py))} m`);
    // center notch and heading readout
    ctx.fillStyle = '#f2f6fb';
    ctx.beginPath();
    ctx.moveTo(cx - 4, y - 1);
    ctx.lineTo(cx + 4, y - 1);
    ctx.lineTo(cx, y + 4);
    ctx.fill();
    ctx.font = `600 9px ${FONT.mono}`;
    ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(220,232,248,0.6)';
    ctx.fillText(String(Math.round(heading) % 360).padStart(3, '0'), x0 + cw * 0.5 + 8, y + 7);
    ctx.restore();
    return y + ch + 16;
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
        backdrop: this.backdrop,
      });
      if (!isP && u.alive && !u.extracted && jumpable) input.chipRects.push({ x: x * this.ui + r.hudSway.x, y: y * this.ui + r.hudSway.y, w: cw * this.ui, h: ch * this.ui, loop: u.loop });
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

  // --- world-anchored prompts and warnings ----------------------------------------------------------
  /**
   * Subtle white reticle at the mouse. Its four ticks open up with the weapon's spread, while
   * moving and right after each shot (recoil), then settle; a faint line ties it to the shooter.
   */
  private drawReticle(r: Renderer, w: World, input: Input, dt: number): void {
    const ctx = r.ctx;
    const p = w.present;
    if (!p || !p.alive || p.extracted) return;
    const mx = input.mouseX;
    const my = input.mouseY;
    const u = r.project(p.x / ONE, p.y / ONE, 1.0);
    const ks = (BAL.kits as any)[p.kit] as { rate: number; spread: number };
    // speed in m/s measured over sim ticks (positions only change on a 60 Hz tick, so at
    // 144 Hz most frames see no move): same bloom at any frame rate; a jump to another body resets it
    if (this.reticleId !== p.id || w.tick < this.lastTick) {
      this.reticleSpeed = 0;
    } else if (w.tick > this.lastTick) {
      this.reticleSpeed = (Math.hypot(p.x - this.lastX, p.y - this.lastY) / ONE) * (TICK / (w.tick - this.lastTick));
    }
    if (this.reticleId !== p.id || w.tick !== this.lastTick) {
      this.reticleId = p.id;
      this.lastTick = w.tick;
      this.lastX = p.x;
      this.lastY = p.y;
    }
    const speed = this.reticleSpeed;
    const recoil = Math.max(0, Math.min(1, p.fireCd / (60000 / ks.rate)));
    const target = Math.min(1, speed / BAL.move.speed) * 0.6 + recoil;
    const rate = target > this.bloom ? 30 : 6; // open fast, settle slowly (per second)
    this.bloom += (target - this.bloom) * (1 - Math.exp(-rate * dt));
    const gap = 4 + ks.spread * 0.7 + this.bloom * 9;
    ctx.save();
    ctx.setLineDash([3, 7]);
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(255,255,255,0.13)';
    ctx.beginPath();
    ctx.moveTo(u.x, u.y);
    ctx.lineTo(mx, my);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.lineCap = 'round';
    for (const [col, lw] of [['rgba(0,0,0,0.45)', 3.5], ['rgba(255,255,255,0.92)', 1.5]] as const) {
      ctx.strokeStyle = col;
      ctx.lineWidth = lw;
      ctx.beginPath();
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        ctx.moveTo(mx + dx * gap, my + dy * gap);
        ctx.lineTo(mx + dx * (gap + 7), my + dy * (gap + 7));
      }
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.beginPath();
    ctx.arc(mx, my, 2.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(mx, my, 1.3, 0, Math.PI * 2);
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
    const top = Math.min(150, H * 0.22);
    const bottom = H - Math.min(140, H * 0.2);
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

/** Side-view weapon silhouette for the HUD (soft white fill with a cool rim). */
function weaponSilhouette(ctx: CanvasRenderingContext2D, kit: string, x: number, y: number, w: number, h: number): void {
  // shapes in a 100 × 30 box: [x, y, w, h] rectangles, muzzle at the right
  const parts: Record<string, number[][]> = {
    breacher: [[2, 12, 22, 7], [20, 10, 14, 10], [34, 11, 52, 4], [34, 16, 46, 4], [50, 15, 18, 5], [86, 10, 4, 6], [26, 19, 6, 8], [10, 18, 12, 6]],
    shade: [[2, 11, 20, 8], [22, 9, 24, 10], [46, 10, 22, 6], [68, 9, 30, 8], [30, 19, 6, 9], [38, 19, 7, 8], [28, 5, 12, 4]],
    gunner: [[2, 11, 20, 9], [22, 8, 30, 12], [52, 10, 28, 5], [80, 11, 18, 3], [34, 20, 14, 9], [26, 20, 5, 8], [60, 15, 3, 9], [70, 15, 3, 9], [30, 4, 16, 4]],
    tech: [[2, 11, 20, 8], [22, 9, 26, 10], [48, 10, 30, 6], [78, 8, 8, 10], [86, 11, 10, 4], [30, 19, 6, 9], [40, 19, 6, 7], [28, 5, 12, 4]],
  };
  const sx = w / 100;
  const sy = h / 30;
  ctx.save();
  const g = ctx.createLinearGradient(0, y, 0, y + h);
  g.addColorStop(0, 'rgba(245,249,255,0.95)');
  g.addColorStop(1, 'rgba(160,176,198,0.85)');
  ctx.fillStyle = g;
  ctx.shadowColor = 'rgba(120,200,255,0.35)';
  ctx.shadowBlur = 6;
  for (const [px, py, pw, ph] of parts[kit] ?? parts.shade) {
    rr(ctx, x + px * sx, y + py * sy, pw * sx, ph * sy, Math.min(1.5, ph * sy * 0.3));
    ctx.fill();
  }
  ctx.restore();
}

/** Fire-mode glyph: shell for pump, three rounds for auto, a bolt for the arc carbine. */
function fireModeIcon(ctx: CanvasRenderingContext2D, mode: string, x: number, y: number): void {
  ctx.save();
  ctx.fillStyle = 'rgba(235,244,255,0.9)';
  if (mode === 'arc') {
    ctx.fillStyle = C.present;
    ctx.shadowColor = C.present;
    ctx.shadowBlur = 8;
    ctx.beginPath();
    ctx.moveTo(x + 9, y);
    ctx.lineTo(x + 2, y + 15);
    ctx.lineTo(x + 8, y + 15);
    ctx.lineTo(x + 5, y + 28);
    ctx.lineTo(x + 14, y + 11);
    ctx.lineTo(x + 8, y + 11);
    ctx.closePath();
    ctx.fill();
  } else {
    const n = mode === 'auto' ? 3 : 1;
    for (let i = 0; i < n; i++) {
      const bx = x + i * 7;
      if (mode === 'pump') {
        ctx.fillStyle = '#d64545';
        rr(ctx, bx, y + 6, 9, 16, 2);
        ctx.fill();
        ctx.fillStyle = '#d9b45a';
        ctx.fillRect(bx, y + 18, 9, 5);
      } else {
        ctx.beginPath();
        ctx.moveTo(bx, y + 26);
        ctx.lineTo(bx, y + 10);
        ctx.quadraticCurveTo(bx + 2.5, y + 2, bx + 5, y + 10);
        ctx.lineTo(bx + 5, y + 26);
        ctx.closePath();
        ctx.fill();
      }
    }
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
