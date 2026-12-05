// Input: keyboard + mouse, touch (two-thumb), gamepad → 4-byte InputFrame.
// Aim assist and auto-fire are applied here, on the client; the replay stores the
// final aim, so determinism is not affected.
import { atan2, fx } from '../core/fixed';
import { B, type InputFrame } from '../core/types';
import type { World } from '../core/world';
import { profile } from './save';

export interface Btn {
  id: 'dodge' | 'gadget' | 'fracture' | 'interact' | 'ability' | 'restart' | 'pause';
  x: number;
  y: number;
  r: number;
}

export interface TouchLayout {
  fire: { x: number; y: number; r: number };
  buttons: Btn[];
  moveZoneW: number;
}

export interface ViewMap {
  /** Present position in CSS pixels. */
  presentScreen(): { x: number; y: number };
  /** CSS pixels per tile. */
  scale(): number;
}

const toAim = (a: number) => Math.round(a / 16) & 255;

export class Input {
  keys = new Set<string>();
  mouseX = 0;
  mouseY = 0;
  mouseDown = false;
  mouseRight = false;
  usingMouse = false;
  usingTouch = false;
  usingPad = false;
  private latch = 0;
  private jumpTarget = -1;
  restartHeld = 0; // seconds held
  pauseRequested = false;
  // touch state
  private moveId = -1;
  private moveOX = 0;
  private moveOY = 0;
  moveX = 0;
  moveY = 0;
  private aimId = -1;
  aimX = 0;
  aimY = 0;
  private aimStart = 0;
  private aimMoved = false;
  private tapShot = 0;
  private restartTouch = -1;
  private lastAim = 0;
  layout: TouchLayout = { fire: { x: 0, y: 0, r: 75 }, buttons: [], moveZoneW: 0 };
  chipRects: { x: number; y: number; w: number; h: number; loop: number }[] = [];
  private lastChipTap = { loop: -1, t: 0 };
  onChipJump: ((loop: number) => void) | null = null;
  enabled = true;
  private padPrev: boolean[] = [];

  constructor(private el: HTMLElement) {
    window.addEventListener('keydown', (e) => this.onKey(e, true));
    window.addEventListener('keyup', (e) => this.onKey(e, false));
    el.addEventListener('mousemove', (e) => {
      this.mouseX = e.clientX;
      this.mouseY = e.clientY;
      this.usingMouse = true;
      this.usingTouch = false;
    });
    el.addEventListener('mousedown', (e) => {
      this.usingMouse = true;
      this.usingTouch = false;
      if (e.button === 0) {
        if (this.hitChip(e.clientX, e.clientY)) return;
        this.mouseDown = true;
      }
      if (e.button === 2) {
        this.mouseRight = true;
        this.latch |= B.FRACTURE;
      }
    });
    window.addEventListener('mouseup', (e) => {
      if (e.button === 0) this.mouseDown = false;
      if (e.button === 2) this.mouseRight = false;
    });
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    el.addEventListener('touchstart', (e) => this.onTouch(e, 'start'), { passive: false });
    el.addEventListener('touchmove', (e) => this.onTouch(e, 'move'), { passive: false });
    el.addEventListener('touchend', (e) => this.onTouch(e, 'end'), { passive: false });
    el.addEventListener('touchcancel', (e) => this.onTouch(e, 'end'), { passive: false });
    window.addEventListener('blur', () => {
      this.keys.clear();
      this.mouseDown = false;
    });
  }

  private onKey(e: KeyboardEvent, down: boolean): void {
    if ((e.target as HTMLElement)?.tagName === 'INPUT' || (e.target as HTMLElement)?.tagName === 'TEXTAREA') return;
    const k = e.code;
    if (down) {
      if (!this.keys.has(k)) {
        if (k === 'Space') this.latch |= B.DODGE;
        if (k === 'KeyE') this.latch |= B.INTERACT;
        if (k === 'KeyQ') this.latch |= B.GADGET;
        if (k === 'KeyF') this.latch |= B.ABILITY;
        if (k === 'ShiftLeft' || k === 'ShiftRight') this.latch |= B.FRACTURE;
        if (k === 'Escape' || k === 'KeyP') this.pauseRequested = true;
        if (k >= 'Digit1' && k <= 'Digit5') this.jumpTarget = Number(k.slice(5)) - 1;
      }
      this.keys.add(k);
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(k) && this.enabled) e.preventDefault();
    } else this.keys.delete(k);
  }

  requestJump(loop: number): void {
    this.jumpTarget = loop;
  }

  private hitChip(x: number, y: number): boolean {
    for (const c of this.chipRects) {
      if (x >= c.x && x <= c.x + c.w && y >= c.y && y <= c.y + c.h) {
        const now = performance.now();
        if (this.lastChipTap.loop === c.loop && now - this.lastChipTap.t < 400) {
          this.onChipJump?.(c.loop);
          this.lastChipTap = { loop: -1, t: 0 };
        } else this.lastChipTap = { loop: c.loop, t: now };
        return true;
      }
    }
    return false;
  }

  computeLayout(W: number, H: number): void {
    const left = profile.settings.leftHanded;
    const s = Math.min(1.25, Math.max(0.7, H / 520));
    const fx0 = left ? 120 * s : W - 120 * s;
    const fy = H - 120 * s;
    const sign = left ? 1 : -1;
    this.layout = {
      fire: { x: fx0, y: fy, r: 72 * s },
      moveZoneW: W * 0.4,
      buttons: [
        { id: 'dodge', x: fx0 + sign * 108 * s, y: fy - 70 * s, r: 34 * s },
        { id: 'gadget', x: fx0 + sign * 120 * s, y: fy - 150 * s, r: 30 * s },
        { id: 'ability', x: fx0 + sign * 40 * s, y: fy - 150 * s, r: 30 * s },
        { id: 'fracture', x: fx0 - sign * 10 * s, y: fy - 225 * s, r: 36 * s },
        { id: 'interact', x: fx0 + sign * 175 * s, y: fy + 10 * s, r: 34 * s },
        { id: 'restart', x: left ? 34 : W - 34, y: 34, r: 24 },
        { id: 'pause', x: left ? 90 : W - 90, y: 34, r: 24 },
      ],
    };
    if (left) {
      this.layout.moveZoneW = W * 0.4;
    }
  }

  private inMoveZone(x: number): boolean {
    return profile.settings.leftHanded ? x > window.innerWidth * 0.6 : x < this.layout.moveZoneW;
  }

  private onTouch(e: TouchEvent, kind: 'start' | 'move' | 'end'): void {
    if (!this.enabled) return;
    e.preventDefault();
    this.usingTouch = true;
    this.usingMouse = false;
    for (const tch of Array.from(e.changedTouches)) {
      const x = tch.clientX;
      const y = tch.clientY;
      if (kind === 'start') {
        if (this.hitChip(x, y)) continue;
        const btn = this.layout.buttons.find((b) => (x - b.x) ** 2 + (y - b.y) ** 2 <= (b.r + 10) ** 2);
        if (btn) {
          if (btn.id === 'dodge') this.latch |= B.DODGE;
          if (btn.id === 'gadget') this.latch |= B.GADGET;
          if (btn.id === 'ability') this.latch |= B.ABILITY;
          if (btn.id === 'fracture') this.latch |= B.FRACTURE;
          if (btn.id === 'interact') this.latch |= B.INTERACT;
          if (btn.id === 'pause') this.pauseRequested = true;
          if (btn.id === 'restart') this.restartTouch = tch.identifier;
          continue;
        }
        const f = this.layout.fire;
        if ((x - f.x) ** 2 + (y - f.y) ** 2 <= (f.r * 1.4) ** 2 && this.aimId < 0) {
          this.aimId = tch.identifier;
          this.aimX = 0;
          this.aimY = 0;
          this.aimStart = performance.now();
          this.aimMoved = false;
          continue;
        }
        if (this.inMoveZone(x) && this.moveId < 0) {
          this.moveId = tch.identifier;
          this.moveOX = x;
          this.moveOY = y;
          this.moveX = 0;
          this.moveY = 0;
        }
      } else if (kind === 'move') {
        if (tch.identifier === this.moveId) {
          const R = 70;
          let dx = (x - this.moveOX) / R;
          let dy = (y - this.moveOY) / R;
          const m = Math.hypot(dx, dy);
          if (m > 1) {
            // floating stick follows the finger
            this.moveOX = x - (dx / m) * R;
            this.moveOY = y - (dy / m) * R;
            dx /= m;
            dy /= m;
          }
          this.moveX = Math.hypot(dx, dy) < 0.08 ? 0 : dx;
          this.moveY = Math.hypot(dx, dy) < 0.08 ? 0 : dy;
        } else if (tch.identifier === this.aimId) {
          const f = this.layout.fire;
          let dx = (x - f.x) / f.r;
          let dy = (y - f.y) / f.r;
          const m = Math.hypot(dx, dy);
          if (m > 1) {
            dx /= m;
            dy /= m;
          }
          this.aimX = dx;
          this.aimY = dy;
          if (m > 0.25) this.aimMoved = true;
        }
      } else {
        if (tch.identifier === this.moveId) {
          this.moveId = -1;
          this.moveX = 0;
          this.moveY = 0;
        } else if (tch.identifier === this.aimId) {
          if (!this.aimMoved && performance.now() - this.aimStart < 250) this.tapShot = 2;
          this.aimId = -1;
          this.aimX = 0;
          this.aimY = 0;
        } else if (tch.identifier === this.restartTouch) this.restartTouch = -1;
      }
    }
  }

  get moveStick(): { active: boolean; ox: number; oy: number; x: number; y: number } {
    return { active: this.moveId >= 0, ox: this.moveOX, oy: this.moveOY, x: this.moveX, y: this.moveY };
  }
  get aimStick(): { active: boolean; x: number; y: number } {
    return { active: this.aimId >= 0, x: this.aimX, y: this.aimY };
  }

  /** Called once per simulation tick. */
  frame(w: World, view: ViewMap, dt: number): InputFrame {
    const p = w.present;
    let mx = 0;
    let my = 0;
    let b = this.latch;
    this.latch = 0;
    let aim = this.lastAim;
    let wantAssist = false;
    let assistStrength = profile.settings.aim;

    // keyboard
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) my -= 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) my += 1;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) mx -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) mx += 1;
    if (this.usingMouse) {
      const ps = view.presentScreen();
      aim = Math.atan2(this.mouseY - ps.y, this.mouseX - ps.x);
      if (this.mouseDown) b |= B.FIRE;
      wantAssist = this.mouseDown;
    }
    // touch
    if (this.usingTouch) {
      mx += this.moveX;
      my += this.moveY;
      if (this.aimId >= 0 && Math.hypot(this.aimX, this.aimY) > 0.2) {
        aim = Math.atan2(this.aimY, this.aimX);
        b |= B.FIRE;
        wantAssist = true;
        if (assistStrength === 0) assistStrength = 1;
      } else if (Math.hypot(mx, my) > 0.1) aim = Math.atan2(my, mx);
      if (this.tapShot > 0) {
        this.tapShot--;
        const n = nearestVisibleEnemy(w, 9);
        if (n) aim = Math.atan2(n.y - p.y, n.x - p.x);
        b |= B.FIRE;
      }
    }
    // gamepad
    const pad = navigator.getGamepads ? navigator.getGamepads()[0] : null;
    if (pad && pad.connected) {
      const ax = (i: number) => (Math.abs(pad.axes[i] ?? 0) > 0.15 ? pad.axes[i] : 0);
      const pressed = (i: number) => !!pad.buttons[i]?.pressed;
      const edge = (i: number) => pressed(i) && !this.padPrev[i];
      if (ax(0) || ax(1)) {
        mx += ax(0);
        my += ax(1);
        this.usingPad = true;
      }
      if (Math.hypot(ax(2), ax(3)) > 0.3) {
        aim = Math.atan2(ax(3), ax(2));
        this.usingPad = true;
        wantAssist = true;
        if (assistStrength === 0) assistStrength = 2;
      } else if (this.usingPad && Math.hypot(mx, my) > 0.2) aim = Math.atan2(my, mx);
      if ((pad.buttons[7]?.value ?? 0) > 0.3) b |= B.FIRE;
      if (edge(6)) b |= B.FRACTURE;
      if (edge(0)) b |= B.INTERACT;
      if (edge(1)) b |= B.DODGE;
      if (edge(2)) b |= B.GADGET;
      if (edge(3)) b |= B.ABILITY;
      if (edge(9)) this.pauseRequested = true;
      if (pressed(8)) this.restartHeld += dt;
      this.padPrev = pad.buttons.map((x) => x.pressed);
    }

    // aim assist: pull toward the nearest visible enemy inside a cone
    if (wantAssist && assistStrength > 0) {
      const cone = [0, 6, 12, 20][assistStrength] * (Math.PI / 180);
      const n = nearestInCone(w, aim, cone, 11);
      if (n) aim = Math.atan2(n.y - p.y, n.x - p.x);
    }
    // auto-fire (accessibility)
    if (profile.settings.autofire && !(b & B.FIRE)) {
      const n = nearestVisibleEnemy(w, 8);
      if (n) {
        aim = Math.atan2(n.y - p.y, n.x - p.x);
        b |= B.FIRE;
      }
    }
    this.lastAim = aim;

    // restart hold (R key or ↺ touch)
    if (this.keys.has('KeyR') || this.restartTouch >= 0) this.restartHeld += dt;
    else if (!(pad && pad.buttons[8]?.pressed)) this.restartHeld = 0;

    let aimByte = toAim(Math.round((aim / (2 * Math.PI)) * 4096) & 4095);
    if (this.jumpTarget >= 0) {
      b |= B.JUMP;
      aimByte = this.jumpTarget;
      this.jumpTarget = -1;
    }
    const m = Math.hypot(mx, my);
    if (m > 1) {
      mx /= m;
      my /= m;
    }
    return { mx: Math.round(mx * 127), my: Math.round(my * 127), aim: aimByte, b };
  }

  clear(): void {
    this.latch = 0;
    this.jumpTarget = -1;
    this.mouseDown = false;
    this.restartHeld = 0;
    this.pauseRequested = false;
    this.tapShot = 0;
  }
}

function nearestVisibleEnemy(w: World, rangeTiles: number): { x: number; y: number } | null {
  const p = w.present;
  const r = fx(rangeTiles);
  let best: { x: number; y: number } | null = null;
  let bd = 0;
  for (const e of w.enemies) {
    if (!e.alive) continue;
    const d2 = (e.x - p.x) ** 2 + (e.y - p.y) ** 2;
    if (d2 > r * r || !w.losClear(p.x, p.y, e.x, e.y)) continue;
    if (!best || d2 < bd) {
      best = e;
      bd = d2;
    }
  }
  for (const t of w.turrets) {
    if (!t.alive || t.friendly > 0 || t.disabled) continue;
    const d2 = (t.x - p.x) ** 2 + (t.y - p.y) ** 2;
    if (d2 > r * r || !w.losClear(p.x, p.y, t.x, t.y)) continue;
    if (!best || d2 < bd) {
      best = t;
      bd = d2;
    }
  }
  return best;
}

function nearestInCone(w: World, aim: number, cone: number, rangeTiles: number): { x: number; y: number } | null {
  const p = w.present;
  const r = fx(rangeTiles);
  let best: { x: number; y: number } | null = null;
  let bd = 0;
  for (const e of w.enemies) {
    if (!e.alive) continue;
    const d2 = (e.x - p.x) ** 2 + (e.y - p.y) ** 2;
    if (d2 > r * r) continue;
    let da = Math.atan2(e.y - p.y, e.x - p.x) - aim;
    da = Math.atan2(Math.sin(da), Math.cos(da));
    if (Math.abs(da) > cone || !w.losClear(p.x, p.y, e.x, e.y)) continue;
    if (!best || d2 < bd) {
      best = e;
      bd = d2;
    }
  }
  return best;
}

export { atan2 };
