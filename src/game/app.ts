// The application: screen flow, the fixed-timestep game loop and the glue between
// simulation, renderer, HUD, audio and the menu screens.
import BAL from '../core/balance.json';
import { ONE } from '../core/fixed';
import type { LevelDef } from '../core/level';
import type { World } from '../core/world';
import { PLANS } from '../core/plans';
import { anomalyChoices, dailySeed, weeklySeed } from '../core/procgen';
import { codeToReplay, computeScore, replayToCode, simulateReplay, type ReplayFile, type Score, type TimelineResult } from '../core/raid';
import { GADGETS, GEARS, GEAR_RARITY, KITS, type GadgetId, type GearId, type KitId, type LoopSetup, type Modifier, type SimEvent, type Vfx } from '../core/types';
import { audio, vibrate } from './audio';
import { JOBS, depthLevel, jobById, levelTitle, nextJob, resolveLevel, type Job } from './catalog';
import { clear, h } from './dom';
import { Hud } from './hud';
import { clock, detectLang, getLang, money, setLang, t } from './i18n';
import { Input } from './input';
import { drawMiniMap } from './minimap';
import { C, GLYPH, ROMAN, echoColor } from './palette';
import { portrait } from './gfx/portrait';
import { Renderer3D as Renderer } from './gfx/scene3d';
import {
  ARMORY_COST, CRAFT, DISTRICT_UNLOCK, MODULE_COST, canAfford, craft, echoLabLoops, echoLabTicks, echoLabUndos, notorietyLevel, pocketSlots,
  profile, resetProfile, save, sell, upgradeModule, xpForLevel, type ModuleId,
} from './save';
import { Session, type Mode, type SessionSpec, type Take } from './session';

const f = (v: number) => v / ONE;
const DT = 1 / 60;

interface DepthRun {
  seed: number;
  depth: number;
  banked: number;
  haul: number;
  mods: Modifier[];
  bonus: number;
}

type Screen = 'menu' | 'campaign' | 'brief' | 'play' | 'cut' | 'results' | 'base' | 'settings' | 'replay' | 'credits' | 'depth';

export class App {
  readonly canvas: HTMLCanvasElement;
  readonly ui: HTMLElement;
  readonly r: Renderer;
  readonly hud = new Hud();
  readonly input: Input;
  screen: Screen = 'menu';
  session: Session | null = null;
  private acc = 0;
  private hitstop = 0;
  private rewindT = -1;
  private paused = false;
  private last = 0;
  private campaignMode: Mode = 'campaign';
  private nextSetup: LoopSetup = { kit: 'shade', gadget: 'none', gear: 'none', spawn: 0 };
  private depthRun: DepthRun | null = null;
  private wasAlarm = false;
  private attract: Session | null = null;
  private shotCache: { id: string; cv: HTMLCanvasElement } | null = null;
  private attractAcc = 0;
  private wasFracture = false;
  private demoLoopNote = '';
  private lastResults: { score: Score; spec: SessionSpec; replay: ReplayFile } | null = null;
  capture = false;

  constructor() {
    this.canvas = document.getElementById('game') as HTMLCanvasElement;
    this.ui = document.getElementById('ui')!;
    this.r = new Renderer(this.canvas, document.getElementById('overlay') as HTMLCanvasElement);
    this.input = new Input(this.canvas);
    this.input.onChipJump = (loop) => this.input.requestJump(loop);
    setLang(profile.settings.lang || detectLang());
    this.applySettings();
    window.addEventListener('resize', () => this.resize());
    // H toggles the controls card during play
    window.addEventListener('keydown', (e) => {
      if (e.code !== 'KeyH' || e.repeat || this.screen !== 'play' || this.paused || this.session?.automated) return;
      this.controlsPinned = !(this.controlsPinned || this.controlsT > 0);
      this.controlsT = 0;
      this.updateControls(0);
    });
    this.resize();
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        if (this.screen === 'play' && !this.session?.automated) this.setPaused(true);
        audio.suspend();
      } else audio.resume();
    });
    // the first user gesture unlocks audio
    const unlock = () => audio.init();
    window.addEventListener('pointerdown', unlock);
    window.addEventListener('keydown', unlock);
  }

  start(): void {
    const q = new URLSearchParams(location.search);
    this.capture = q.has('capture');
    this.r.adaptive = !this.capture;
    if (q.has('demo') || this.capture) this.startDemo();
    else if (q.has('r')) this.openReplayCode(q.get('r')!);
    else this.showMenu();
    if (!this.capture) {
      const loop = (now: number) => {
        const dt = Math.min(0.1, (now - (this.last || now)) / 1000);
        this.last = now;
        this.frame(dt);
        requestAnimationFrame(loop);
      };
      requestAnimationFrame(loop);
    }
  }

  private resize(): void {
    this.r.resize();
    this.input.computeLayout(this.r.W, this.r.H);
  }

  applySettings(): void {
    const s = profile.settings;
    document.documentElement.style.setProperty('--text-scale', String([0.9, 1, 1.18][s.textSize] ?? 1));
    document.body.classList.toggle('high-contrast', s.highContrast);
    document.body.classList.toggle('reduce-motion', s.reduceMotion);
    audio.applyVolumes();
  }

  // =========================================================================
  // Game loop
  // =========================================================================
  frame(dt: number): void {
    if (this.screen !== 'play' || !this.session) {
      this.attractFrame(dt);
      return;
    }
    const s = this.session;
    const w = s.world;
    if (this.input.pauseRequested) {
      this.input.pauseRequested = false;
      if (s.automated) {
        this.endAutomated();
        return;
      }
      this.setPaused(!this.paused);
    }
    if (!this.paused) {
      if (this.rewindT >= 0) {
        this.rewindT += dt;
        if (this.rewindT >= 1.2) {
          this.rewindT = -1;
          this.r.endRewind();
          this.afterRewind();
          return;
        }
      } else {
        // hold R / ↺ to retake the loop
        if (!s.automated && s.spec.mode !== 'ironman' && this.input.restartHeld >= 0.8) {
          this.input.restartHeld = 0;
          this.beginLoop(s.setup);
          return;
        }
        const fastForward = s.phase === 'done';
        const speed = fastForward ? 8 : s.automated && !s.isFinal ? 1.6 : 1;
        if (this.hitstop > 0) this.hitstop -= dt * 1000;
        else this.acc += dt * speed;
        let n = 0;
        while (this.acc >= DT && !w.over && n < 40) {
          const inp = this.input.frame(w, { presentScreen: () => ({ x: this.r.sx(f(w.present.x)), y: this.r.sy(f(w.present.y)) }), scale: () => this.r.scale }, DT);
          s.step(inp);
          this.afterStep();
          this.acc -= DT;
          n++;
          if (this.hitstop > 0) {
            this.acc = 0;
            break;
          }
        }
        if (w.over && this.rewindT < 0) {
          s.finishLoop();
          this.acc = 0;
          this.rewindT = 0;
          audio.stopMusic();
          audio.sfx('rewind');
          this.hud.toasts = [];
        }
      }
    }
    this.render(dt);
  }

  private render(dt: number): void {
    const s = this.session!;
    const w = s.world;
    const mouse = this.r.toWorld(this.input.mouseX, this.input.mouseY);
    this.r.zoomTarget = s.automated ? 1.6 : 1;
    if (!s.automated && !this.paused) this.updateControls(dt);
    this.r.draw(w, this.paused ? 0 : dt, { aimX: mouse.x, aimY: mouse.y, lead: this.input.usingMouse && !s.automated, showCones: true, reduceMotion: profile.settings.reduceMotion, focus: s.automated ? this.directorFocus() : null });
    const note = s.spec.mode === 'demo' ? this.demoLoopNote : undefined;
    this.hud.draw(this.r, w, s.raid, this.input, this.paused ? 0 : dt, { showTouch: this.input.usingTouch && !s.automated, demoNote: note, prevEvents: s.prevEvents(), reticle: !s.automated && !this.paused });
    if (s.phase === 'done' && this.rewindT < 0) {
      const ctx = this.r.ctx;
      ctx.fillStyle = 'rgba(7,11,20,0.35)';
      ctx.fillRect(0, 0, this.r.W, this.r.H);
      ctx.fillStyle = w.presentDone === 'death' ? C.enemy : C.exit;
      ctx.font = '800 34px "Chakra Petch"';
      ctx.textAlign = 'center';
      ctx.fillText(w.presentDone === 'death' ? t('hud.deathcam') : t('hud.extractDone'), this.r.W / 2, this.r.H * 0.42);
      ctx.fillStyle = C.text2;
      ctx.font = '600 15px "Chakra Petch"';
      ctx.fillText('▶▶ ' + t('hud.fastforward'), this.r.W / 2, this.r.H * 0.42 + 30);
    }
    if (this.rewindT >= 0) this.r.drawRewind(this.rewindT / 1.2, t('hud.rewound'));
  }

  /**
   * Director camera for the showcase and replays: follow the unit behind the most
   * recent key event for a few seconds, otherwise the present.
   */
  private directorFocus(): { x: number; y: number } | null {
    const w = this.session!.world;
    const KEY = ['kill', 'selfsave', 'pickup', 'hack', 'breach', 'handover', 'death', 'extract', 'sniper'];
    for (let i = w.events.length - 1; i >= 0; i--) {
      const e = w.events[i];
      if (w.tick - e.t > 150) break;
      if (!KEY.includes(e.type)) continue;
      // sniper events point at the target unit
      const id = e.type === 'sniper' ? e.v : e.u;
      const u = id >= 0 ? w.unitById(id) : null;
      if (u && u.alive && !u.extracted) return { x: f(u.x), y: f(u.y) };
      return { x: f(e.x), y: f(e.y) };
    }
    return null;
  }

  /** Deterministic single-frame advance for the teaser capture script. */
  /**
   * Menu backdrop: the showcase heist runs silently behind the glass panels. The
   * earlier loops are simulated quickly first so the final loop shows every echo.
   */
  private attractFrame(dt: number): void {
    if (this.canvas.classList.contains('hidden')) return;
    if (!this.attract) {
      const plan = PLANS.dokk7;
      const spec: SessionSpec = { mode: 'demo', level: plan.level, seed: 7, modifiers: [], loops: plan.level.loops, loopTicks: plan.level.loopSeconds * 60, undos: 0, kitLevel: 1, plan };
      this.attract = new Session(spec);
      this.attract.start(plan.loops[0].setup);
      this.r.resetCamera();
    }
    const s = this.attract;
    const idle = { mx: 0, my: 0, aim: 0, b: 0 };
    if (s.loopIndex < s.autoLoops - 1) {
      for (let i = 0; i < 1500 && !s.world.over; i++) s.step(idle);
      s.world.vfx.length = 0;
      if (s.world.over) {
        s.finishLoop();
        s.keep();
        s.start(s.autoSetup()!);
        this.r.resetCamera();
      }
    } else {
      this.attractAcc = Math.min(this.attractAcc + dt, 0.25);
      while (this.attractAcc >= DT) {
        s.step(idle);
        this.attractAcc -= DT;
      }
      if (s.world.vfx.length) {
        this.r.consume(s.world.vfx, s.world);
        s.world.vfx.length = 0;
      }
      if (s.world.over) {
        s.start(s.setup);
        this.r.resetCamera();
      }
    }
    this.r.zoomTarget = 1.6;
    this.r.draw(s.world, dt, { aimX: 0, aimY: 0, lead: false, showCones: true, reduceMotion: profile.settings.reduceMotion, focus: null });
  }

  /** Cached top-down 3D render of a level (briefing and Cutting Room map background). */
  private levelShot(spec: SessionSpec, world?: World): HTMLCanvasElement | null {
    const id = spec.level.id;
    if (this.shotCache?.id === id) return this.shotCache.cv;
    try {
      let w = world;
      if (!w) {
        const tmp = new Session(spec);
        tmp.start({ kit: (spec.level.fixedKit as KitId) ?? 'shade', gadget: 'none', gear: 'none', spawn: 0 });
        w = tmp.world;
      }
      const cv = this.r.snapshot(w, w.grid.w * 16, w.grid.h * 16);
      this.shotCache = { id, cv };
      return cv;
    } catch {
      return null;
    }
  }

  captureFrame(dt: number): void {
    this.frame(dt);
  }

  private afterStep(): void {
    const s = this.session!;
    const w = s.world;
    // events → sound, HUD, haptics
    for (; s.evIndex < w.events.length; s.evIndex++) this.onEvent(w.events[s.evIndex]);
    if (w.vfx.length) {
      this.vfxSounds(w.vfx);
      const { hitstop } = this.r.consume(w.vfx, w);
      if (hitstop && !profile.settings.reduceMotion) this.hitstop = Math.max(this.hitstop, hitstop);
      w.vfx.length = 0;
    }
    const alarm = w.alarmTick >= 0;
    if (alarm !== this.wasAlarm) {
      audio.setAlarm(alarm);
      this.wasAlarm = alarm;
    }
    const fr = w.fracture > 0;
    if (fr !== this.wasFracture) {
      audio.setFracture(fr);
      this.wasFracture = fr;
    }
  }

  private onEvent(e: SimEvent): void {
    const s = this.session!;
    const w = s.world;
    const isP = e.u === w.presentId;
    const name = e.u >= 0 ? `${GLYPH[e.u % GLYPH.length]} ${ROMAN[e.u] ?? ''}` : '';
    switch (e.type) {
      case 'pickup':
        if (isP) audio.sfx('pickup');
        else audio.sfx('pickup', 0.4);
        break;
      case 'handover':
        audio.sfx('pickup', isP ? 1 : 0.5, 1.2);
        break;
      case 'death':
        if (isP) {
          vibrate([80, 40, 120]);
          if (s.loopIndex === 0 && !s.firstDeathShown && !s.automated) {
            s.firstDeathShown = true;
            this.hud.toast(t('hud.firstLoop'), C.present, true, 4);
          }
        } else {
          audio.sfx('echoDeath');
          this.hud.toast(t('hud.echoDied', { name }), echoColor(e.u));
        }
        break;
      case 'extract':
        audio.sfx('extract', isP ? 1 : 0.5);
        if (isP) vibrate(60);
        break;
      case 'alarm':
        audio.sfx('alarm');
        this.hud.setBanner('⚠ ' + t('hud.alarm'), C.enemy, 1.6);
        vibrate([40, 60, 40]);
        break;
      case 'gates':
        audio.sfx('door');
        this.hud.toast(t('hud.gatesClosed'), C.enemy);
        break;
      case 'reinforce':
        this.hud.toast(t('hud.reinforce'), C.enemy);
        break;
      case 'selfsave':
        audio.sfx('selfsave');
        this.hud.toast(t('hud.selfsave'), C.present, true, 3.5);
        vibrate([30, 30, 30, 30, 120]);
        break;
      case 'kill':
        audio.sfx('kill', isP ? 1 : 0.4);
        if (isP) vibrate(25);
        break;
      case 'explosion':
        audio.sfx('explosion');
        vibrate(140);
        break;
      case 'fracture':
        audio.sfx('fracture');
        break;
      case 'jumpcut':
        this.hud.setBanner(t('hud.jumpcut') + ' → ' + name, C.present, 1.6);
        audio.sfx('echoStart', 1, e.u);
        break;
      case 'heliOpen':
        this.hud.toast(t('hud.heliOpen'), C.exit);
        break;
      case 'sniper':
        audio.sfx('laser');
        break;
      case 'hack':
        audio.sfx('hack', isP ? 1 : 0.5);
        break;
    }
  }

  private vfxSounds(vfx: Vfx[]): void {
    const w = this.session!.world;
    const p = w.present;
    for (const v of vfx) {
      if (v.k === 'tracer' || v.k === 'arc') {
        if (v.c === -1) {
          // enemy shots: louder when close to the present
          const d = Math.hypot(f(v.x) - f(p.x), f(v.y) - f(p.y));
          audio.sfx('enemyShot', Math.max(0.15, 1 - d / 16));
        } else if (v.c === w.presentId) {
          if (p.kit === 'breacher') audio.sfx('shotgun');
          else if (p.kit === 'tech') audio.sfx('arc');
          else if (p.kit === 'shade' || p.gear === 'silencer') audio.sfx('shotSilent');
          else audio.sfx('shot');
        } else audio.sfx('shot', 0.25);
      } else if (v.k === 'glass') audio.sfx('glass');
      else if (v.k === 'dmg' && v.c === -2 && Math.abs(v.x - p.x) < ONE && Math.abs(v.y - p.y) < ONE) {
        audio.sfx('hurt');
        vibrate(30);
      }
    }
  }

  private setPaused(on: boolean): void {
    this.paused = on;
    if (on) {
      audio.suspend();
      this.showPause();
    } else {
      audio.resume();
      this.playOverlay();
    }
  }

  // =========================================================================
  // Session flow
  // =========================================================================
  private makeSpec(mode: Mode, lv: LevelDef, extra: Partial<SessionSpec> = {}): SessionSpec {
    const tutorial = !!lv.tutorial;
    const mods = extra.modifiers ?? [];
    const allMods = profile.settings.slowEnemies && (mode === 'campaign' || mode === 'practice') ? [...mods, 'slowEnemies' as Modifier] : mods;
    const fair = mode === 'daily' || mode === 'weekly';
    let loopTicks = lv.loopSeconds * 60 + (tutorial || fair ? 0 : echoLabTicks());
    if (allMods.includes('fast')) loopTicks -= 112;
    return {
      mode,
      level: lv,
      seed: extra.seed ?? 7,
      loops: tutorial || fair ? lv.loops : echoLabLoops(lv.loops),
      loopTicks,
      undos: mode === 'practice' ? -1 : mode === 'ironman' ? 0 : fair ? 1 : echoLabUndos(),
      kitLevel: fair ? 1 : profile.armory.breacher,
      ...extra,
      modifiers: allMods,
    };
  }

  private beginSession(spec: SessionSpec, setup: LoopSetup): void {
    this.session = new Session(spec);
    this.r.resetCamera();
    this.beginLoop(setup);
  }

  private beginLoop(setup: LoopSetup): void {
    const s = this.session!;
    s.start(setup);
    this.nextSetup = { ...setup };
    this.screen = 'play';
    this.paused = false;
    this.rewindT = -1;
    this.r.endRewind();
    this.acc = 0;
    this.hitstop = 0;
    this.wasAlarm = false;
    this.wasFracture = false;
    this.input.clear();
    this.input.enabled = !s.automated;
    this.hud.toasts = [];
    this.hud.showJumpHint = s.isFinal && !s.automated;
    this.r.resetCamera();
    clear(this.ui);
    if (s.automated) {
      this.ui.className = 'ui overlay-demo';
      this.ui.appendChild(this.demoBar());
    }
    this.canvas.classList.toggle('play', !s.automated); // the HUD draws its own reticle
    if (!s.automated) {
      // show the controls for the first loops of a session (always in tutorials)
      this.controlsT = s.loopIndex === 0 || s.spec.level.tutorial ? 14 : 0;
      this.playOverlay();
    }
    for (const c of [this.canvas, this.r.overlay]) c.classList.remove('hidden');
    // deja vu ghosts from earlier loops
    const ghosts = [];
    for (const k of s.raid.kept) {
      for (const e of k.result.events) {
        if (e.u !== k.result.loop) continue;
        if (!['pickup', 'kill', 'hack', 'breach', 'death', 'handover'].includes(e.type)) continue;
        ghosts.push({ t: e.t, x: f(e.x), y: f(e.y), color: echoColor(e.u), label: GLYPH[e.u % GLYPH.length] });
      }
    }
    this.r.ghosts = ghosts;
    // music: one more layer per echo
    audio.init();
    audio.startMusic(s.loopIndex + 1);
    s.raid.kept.forEach((_, i) => setTimeout(() => audio.sfx('echoStart', 0.7, i), 120 * i));
    const lv = s.spec.level;
    if (lv.lessonKeys && lv.lessonKeys[s.loopIndex]) this.hud.setCaption(t(lv.lessonKeys[s.loopIndex]), 7);
    else if (s.isFinal && !s.automated && s.loopIndex > 0) this.hud.setCaption(t('cut.finalLoop'), 3);
    if (s.spec.mode === 'demo' && s.spec.plan) {
      const key = s.spec.plan.loops[s.loopIndex]?.noteKey;
      this.demoLoopNote = key ? `${ROMAN[s.loopIndex]} · ${t(key)}` : '';
    }
  }

  private afterRewind(): void {
    const s = this.session!;
    if (s.automated) {
      // demo / replay: keep every take automatically
      s.keep();
      const next = s.autoSetup();
      if (s.loopIndex < s.autoLoops && next) this.beginLoop(next);
      else this.finishRaid();
      return;
    }
    this.showCut();
  }

  private finishRaid(): void {
    const s = this.session!;
    const score = s.raid.score()!;
    const replay = s.raid.exportReplay();
    const rewards = s.automated ? null : this.applyRewards(s, score);
    this.lastResults = { score, spec: s.spec, replay };
    audio.stopMusic();
    this.showResults(s, score, replay, rewards);
  }

  private endAutomated(): void {
    audio.stopMusic();
    this.session = null;
    for (const c of [this.canvas, this.r.overlay]) c.classList.add('hidden');
    if (this.capture) return;
    this.showMenu();
  }

  startDemo(): void {
    const plan = PLANS.dokk7;
    const spec: SessionSpec = { mode: 'demo', level: plan.level, seed: 7, modifiers: [], loops: plan.level.loops, loopTicks: plan.level.loopSeconds * 60, undos: 0, kitLevel: 1, plan };
    this.beginSession(spec, plan.loops[0].setup);
  }

  private playReplay(rf: ReplayFile): void {
    const lv = resolveLevel(rf.level);
    if (!lv) return;
    const spec: SessionSpec = { mode: 'replay', level: lv, seed: rf.seed, modifiers: rf.modifiers, loops: rf.loops, loopTicks: rf.loopTicks, undos: 0, kitLevel: rf.kitLevel, replay: rf };
    this.beginSession(spec, rf.takes[0].setup);
  }

  private openReplayCode(code: string): void {
    try {
      this.playReplay(codeToReplay(code));
    } catch {
      this.showMenu();
    }
  }

  // --- inventory --------------------------------------------------------------------
  private limited(): boolean {
    const m = this.session?.spec.mode ?? this.campaignMode;
    return m === 'campaign' || m === 'ironman' || m === 'depth';
  }
  private available(kind: 'gadget' | 'gear', id: string, excludeCurrent = true): number {
    if (id === 'none') return Infinity;
    if (!this.limited()) return Infinity;
    const owned = kind === 'gadget' ? profile.gadgets[id as GadgetId] : profile.gear[id as GearId];
    let used = 0;
    for (const k of this.session?.raid.kept ?? []) if ((kind === 'gadget' ? k.setup.gadget : k.setup.gear) === id) used++;
    if (!excludeCurrent) return owned - used;
    return owned - used;
  }

  private applyRewards(s: Session, score: Score): { credits: number; parts: number; xp: number; lostGear: GearId[]; stars: string[] } | null {
    const mode = s.spec.mode;
    const last = s.raid.lastResult!;
    const lostGear: GearId[] = [];
    if (this.limited()) {
      // gadgets used in the final timeline are spent; gear on units that died is lost
      for (const g of s.keptGadgets[s.keptGadgets.length - 1] ?? []) profile.gadgets[g] = Math.max(0, profile.gadgets[g] - 1);
      for (const u of last.units) {
        if (u.status !== 'dead' || u.gear === 'none') continue;
        if (profile.pocket.includes(u.gear)) continue;
        profile.gear[u.gear] = Math.max(0, profile.gear[u.gear] - 1);
        lostGear.push(u.gear);
      }
    }
    if (mode === 'practice') {
      save();
      return { credits: 0, parts: 0, xp: 0, lostGear, stars: [] };
    }
    let credits = score.total;
    if (mode === 'ironman') credits = Math.round(credits * 1.5);
    if (mode === 'depth' && this.depthRun) {
      const mult = 1 + 0.25 * (this.depthRun.depth - 1) + this.depthRun.bonus;
      credits = Math.round(score.total * mult);
      this.depthRun.haul += credits;
      credits = 0; // depth hauls are banked by cashing out
    }
    const parts = score.fail ? 0 : { S: 4, A: 3, B: 2, C: 1, F: 0 }[score.rating];
    let xp = Math.round(score.total / 10);
    const stars: string[] = [];
    const id = s.spec.jobId;
    if (id && !score.fail) {
      const st = (profile.stars[id] ??= { rating: false, clean: false, crew: false, platinum: false, best: 0, bestRating: '' });
      if (!st.rating && (score.rating === 'S' || score.rating === 'A')) {
        st.rating = true;
        stars.push('res.star.rating');
      }
      if (!st.clean && score.clean) {
        st.clean = true;
        stars.push('res.star.clean');
      }
      if (!st.crew && score.fullCrew) {
        st.crew = true;
        stars.push('res.star.crew');
      }
      if (!st.platinum && score.rating === 'S' && score.clean && score.fullCrew) {
        st.platinum = true;
        stars.push('res.platinum');
      }
      xp += stars.length * 150;
      if (score.total > st.best) {
        st.best = score.total;
        st.bestRating = score.rating;
      }
    }
    if (mode === 'daily' || mode === 'weekly') {
      const key = mode === 'daily' ? String(dailySeed()) : 'w' + weeklySeed();
      if (profile.daily.date !== key) profile.daily = { date: key, best: 0 };
      profile.daily.best = Math.max(profile.daily.best, score.total);
    }
    profile.credits += credits;
    profile.parts += parts;
    profile.xp += xp;
    profile.raids++;
    save();
    return { credits, parts, xp, lostGear, stars };
  }

  // =========================================================================
  // Screens
  // =========================================================================
  private show(screen: Screen, ...nodes: (Node | null)[]): void {
    this.screen = screen;
    this.paused = false;
    clear(this.ui);
    this.ui.className = 'ui screen-' + screen;
    // the 3D view stays visible behind every screen (attract backdrop); the HUD overlay only in play
    this.canvas.classList.remove('hidden');
    if (screen !== 'play') this.canvas.classList.remove('play');
    this.r.overlay.classList.toggle('hidden', screen !== 'play');
    if (screen !== 'play') this.r.ctx.clearRect(0, 0, this.r.overlay.width, this.r.overlay.height);
    for (const n of nodes) if (n) this.ui.appendChild(n);
    this.ui.scrollTop = 0;
  }

  private btn(label: string, onClick: () => void, cls = '', disabled = false): HTMLButtonElement {
    const b = h('button', { class: 'btn ' + cls, disabled }, label);
    b.addEventListener('click', () => {
      audio.init();
      audio.sfx(cls.includes('back') ? 'uiBack' : 'ui');
      onClick();
    });
    return b;
  }

  /** Keyboard + mouse legend with keycaps (play overlay and briefing). */
  private controlsCard(compact = false): HTMLElement {
    const k = (...keys: string[]) => h('span', { class: 'keys' }, ...keys.map((x) => h('kbd', null, x)));
    const row = (keys: HTMLElement, label: string) => h('div', { class: 'ctl-row' }, keys, h('span', null, label));
    return h('div', { class: 'controls' + (compact ? ' compact' : '') },
      compact ? null : h('h4', null, t('ctl.title')),
      row(k('W', 'A', 'S', 'D'), t('ctl.move')),
      row(k(t('ctl.mouse')), t('ctl.aim')),
      row(k(t('ctl.lmb')), t('ctl.fire')),
      row(k('E'), t('ctl.use')),
      row(k('Space'), t('ctl.dodge')),
      row(k('F'), t('ctl.ability')),
      row(k('Q'), t('ctl.gadget')),
      row(k('Shift'), t('ctl.fracture')),
      row(k('R'), t('ctl.restart')),
      row(k('Esc'), t('ctl.pause')),
      compact ? null : h('small', { class: 'muted' }, t('ctl.toggle')));
  }

  /** In play: the controls card fades out after a while; H toggles it. */
  private controlsT = 0;
  private controlsPinned = false;
  private playOverlay(): void {
    const s = this.session;
    clear(this.ui);
    if (!s || s.automated) return;
    this.ui.className = 'ui overlay-play';
    const card = this.controlsCard();
    this.ui.appendChild(card);
    this.ui.appendChild(h('div', { class: 'ctl-hint' }, h('kbd', null, 'H'), ' ', t('ctl.title')));
    this.updateControls(0);
  }

  private updateControls(dt: number): void {
    this.controlsT = Math.max(0, this.controlsT - dt);
    const card = this.ui.querySelector('.controls');
    if (card) card.classList.toggle('on', (this.controlsT > 0 || this.controlsPinned) && !this.input.usingTouch);
  }

  private header(title: string, back?: () => void): HTMLElement {
    return h('header', { class: 'bar' }, back ? this.btn('← ' + t('menu.back'), back, 'ghost back') : null, h('h2', null, title), this.wallet());
  }

  private wallet(noto = true): HTMLElement {
    const lvl = notorietyLevel();
    return h('div', { class: 'wallet' },
      h('span', { class: 'money' }, money(profile.credits)),
      h('span', { class: 'parts' }, `⚙ ${profile.parts}`),
      noto ? h('span', { class: 'noto' }, t('menu.notoriety', { n: lvl })) : null);
  }

  showMenu(): void {
    audio.stopMusic();
    this.session = null;
    const lvl = notorietyLevel();
    const xpNow = profile.xp - xpForLevel(lvl);
    const xpNeed = xpForLevel(lvl + 1) - xpForLevel(lvl);
    const logo = h('div', { class: 'logo' },
      h('div', { class: 'logo-echoes' }, ...['ME', 'ME', 'ME', 'ME'].map((m, i) => h('span', { class: 'echo e' + i }, m))),
      h('h1', null, 'GANG OF ', h('b', null, 'ME')),
      h('div', { class: 'logo-sub' }, h('span', { class: 'rew' }, '◀◀'), ' ', t('app.subtitle').toUpperCase()),
      h('p', { class: 'slogan' }, t('app.slogan')));
    // the crew lineup: the four kits rendered from their 3D models
    const crew = h('div', { class: 'crew' }, ...KITS.map((k, i) => {
      const p = portrait(k);
      return h('figure', { class: 'crew-member c' + i, style: { '--c': i === 3 ? C.present : echoColor(i) } as any },
        p ? h('img', { src: p.fullUrl, alt: t('kit.' + k), draggable: 'false' }) : null,
        h('figcaption', null, h('i', null, ROMAN[i]), t('kit.' + k)));
    }));
    const daily = dailySeed();
    let idx = 0;
    const item = (key: string, onClick: () => void, extra = '', primary = false) => {
      const n = String(++idx).padStart(2, '0');
      const b = h('button', { class: 'mi' + (primary ? ' primary' : '') },
        h('span', { class: 'mi-idx' }, n),
        h('span', { class: 'mi-body' }, h('b', null, t(key), extra ? h('em', null, extra) : null), h('small', null, t(key + '.desc'))),
        h('span', { class: 'mi-go' }, '›'));
      b.addEventListener('click', () => { audio.init(); audio.sfx('ui'); onClick(); });
      return b;
    };
    const menu = h('nav', { class: 'menu' },
      item('menu.campaign', () => { this.campaignMode = 'campaign'; this.showCampaign(); }, '', true),
      item('menu.depth', () => this.showDepthHub()),
      item('menu.daily', () => this.startDaily(false), profile.daily.date === String(daily) ? money(profile.daily.best) : ''),
      item('menu.weekly', () => this.startDaily(true)),
      item('menu.practice', () => { this.campaignMode = 'practice'; this.showCampaign(); }),
      item('menu.ironman', () => { this.campaignMode = 'ironman'; this.showCampaign(); }),
      h('div', { class: 'menu-foot' },
        this.btn(t('menu.base'), () => this.showBase(), 'small'),
        this.btn(t('menu.settings'), () => this.showSettings(), 'small'),
        this.btn(t('menu.demo'), () => this.startDemo(), 'small'),
        this.btn(t('menu.replay'), () => this.showReplay(), 'small'),
        this.btn(t('menu.credits'), () => this.showCredits(), 'small')));
    const status = h('div', { class: 'status' },
      h('div', { class: 'noto-badge' }, h('b', null, String(lvl)), h('small', null, t('menu.notoriety', { n: '' }).trim())),
      h('div', { class: 'xp' }, h('div', { class: 'xpbar' }, h('i', { style: { width: `${Math.min(100, (xpNow / xpNeed) * 100)}%` } })), h('small', { class: 'muted' }, `${xpNow} / ${xpNeed} XP`)),
      this.wallet(false),
      h('div', { class: 'langs' },
        this.btn('HU', () => { profile.settings.lang = 'hu'; setLang('hu'); save(); this.showMenu(); }, getLang() === 'hu' ? 'chip on' : 'chip'),
        this.btn('EN', () => { profile.settings.lang = 'en'; setLang('en'); save(); this.showMenu(); }, getLang() === 'en' ? 'chip on' : 'chip')),
      h('small', { class: 'muted offline' }, t('menu.offline')));
    this.show('menu', h('div', { class: 'menu-wrap' }, h('div', { class: 'hero' }, logo, crew), menu, status));
  }

  private showCampaign(): void {
    const lvl = notorietyLevel();
    const title = this.campaignMode === 'practice' ? t('menu.practice') : this.campaignMode === 'ironman' ? t('menu.ironman') : t('menu.campaign');
    const districts = [1, 2, 3, 4, 5].map((d) => {
      const locked = lvl < DISTRICT_UNLOCK[d];
      const jobs = JOBS.filter((j) => j.district === d);
      return h('section', { class: 'district' + (locked ? ' locked' : '') },
        h('div', { class: 'district-head' },
          h('h3', null, `${d}. ${t('district.' + d)}`),
          h('p', { class: 'muted' }, locked ? t('menu.unlockAt', { n: DISTRICT_UNLOCK[d] }) : t('district.' + d + '.desc'))),
        h('div', { class: 'jobs' }, ...jobs.map((j) => this.jobCard(j, locked))));
    });
    this.show('campaign', this.header(title, () => this.showMenu()), h('div', { class: 'districts' }, ...districts));
  }

  private jobCard(j: Job, locked: boolean): HTMLElement {
    const st = profile.stars[j.id];
    const stars = [st?.rating, st?.clean, st?.crew].map((x) => (x ? '★' : '☆')).join('');
    const card = h('button', { class: 'job' + (locked ? ' locked' : ''), disabled: locked },
      h('div', { class: 'job-title' }, j.title()),
      h('div', { class: 'job-stars' + (st?.platinum ? ' plat' : '') }, stars),
      st?.best ? h('div', { class: 'job-best' }, `${money(st.best)} · ${st.bestRating}`) : null);
    card.addEventListener('click', () => {
      audio.init();
      audio.sfx('ui');
      const spec = this.makeSpec(this.campaignMode, j.level(), { jobId: j.id, seed: 7 });
      this.showBrief(spec);
    });
    return card;
  }

  private startDaily(weekly: boolean): void {
    const seed = weekly ? weeklySeed() : dailySeed();
    const depth = weekly ? 5 : 3;
    const lv = depthLevel(seed, depth);
    const mods = anomalyChoices(seed, depth)[weekly ? 2 : 1].mods;
    this.campaignMode = weekly ? 'weekly' : 'daily';
    this.showBrief(this.makeSpec(this.campaignMode, lv, { seed, modifiers: mods }));
  }

  // --- briefing -------------------------------------------------------------------
  private showBrief(spec: SessionSpec): void {
    const lv = spec.level;
    this.session = null;
    this.campaignMode = spec.mode;
    const fixedKit = lv.fixedKit as KitId | undefined;
    this.nextSetup = { kit: fixedKit ?? 'shade', gadget: 'none', gear: 'none', spawn: 0 };
    const cv = h('canvas', { class: 'minimap' });
    const intel = Math.max(profile.modules.inforoom, lv.tutorial ? 3 : 0);
    const bg = this.levelShot(spec);
    const redraw = () => drawMiniMap(cv, lv, { intel, spawn: this.nextSetup.spawn, bg });
    let total = 0;
    for (const l of lv.loot) total += (l.value[0] + l.value[1]) / 2;
    for (const tm of lv.terminals) total += tm.chips * ((tm.value[0] + tm.value[1]) / 2);
    const counts: Record<string, number> = {};
    for (const e of lv.enemies) counts[e.type] = (counts[e.type] ?? 0) + 1;
    if (lv.cameras.length) counts.camera = lv.cameras.length;
    if (lv.turrets.length) counts.turret = lv.turrets.length;
    const intelList = h('div', { class: 'intel' }, ...Object.entries(counts).map(([k, n]) => {
      const p = k === 'camera' || k === 'turret' ? null : portrait(k as KitId);
      return h('div', { class: 'intel-tile' + (p ? '' : ' device') },
        p ? h('img', { src: p.bustUrl, alt: '' }) : h('span', { class: 'intel-glyph' }, k === 'camera' ? '◉' : '⊕'),
        h('b', null, `${n}×`), h('small', null, t('enemy.' + k)));
    }));
    const fact = (k: string, v: string, cls = '') => h('div', { class: 'fact ' + cls }, h('small', null, t(k)), h('b', null, v));
    const facts = h('div', { class: 'facts' },
      fact('brief.par', money(lv.par), 'gold'),
      fact('brief.loot', '≈ ' + money(total), 'gold'),
      fact('brief.loops', String(spec.loops)),
      fact('brief.loopLen', `${(spec.loopTicks / 60).toFixed(2).replace(/\.?0+$/, '')} s`));
    const mods = spec.modifiers.length ? h('div', { class: 'mods' }, h('h4', null, t('brief.mods')), ...spec.modifiers.map((m) => h('div', { class: 'mod' }, h('b', null, t('mod.' + m)), ' ', h('span', { class: 'muted' }, t('mod.' + m + '.desc'))))) : null;
    const loadout = this.loadoutPanel(lv, () => redraw(), !!fixedKit);
    const start = this.btn(t('brief.start'), () => this.beginSession(spec, { ...this.nextSetup }), 'primary big');
    this.show('brief',
      this.header(t('brief.title'), () => (spec.mode === 'depth' ? this.showDepthHub() : spec.mode === 'daily' || spec.mode === 'weekly' ? this.showMenu() : this.showCampaign())),
      h('div', { class: 'brief' },
        h('div', { class: 'brief-map' },
          h('div', { class: 'op-title' }, h('small', null, t('brief.map')), h('h2', null, levelTitle(lv))),
          h('div', { class: 'minimap-frame' }, cv),
          h('p', { class: 'brief-desc' }, t(lv.descKey)), h('p', { class: 'muted small' }, t('brief.infoHint'))),
        h('div', { class: 'brief-side' },
          h('div', { class: 'side-scroll' }, h('h4', null, t('brief.intel')), intelList, facts, mods, loadout, h('h4', null, t('ctl.title')), this.controlsCard(true), h('p', { class: 'muted small' }, t('brief.risk'))),
          h('div', { class: 'side-cta' }, start))));
    requestAnimationFrame(redraw);
  }

  /** Kit / spawn / gadget / gear chooser; edits this.nextSetup in place. */
  private loadoutPanel(lv: LevelDef, onChange: () => void, kitFixed: boolean): HTMLElement {
    const wrap = h('div', { class: 'loadout' });
    const render = () => {
      clear(wrap);
      const s = this.nextSetup;
      const kits = h('div', { class: 'kits' }, ...KITS.map((k) => {
        const p = portrait(k);
        const b = h('button', { class: 'kit' + (s.kit === k ? ' on' : ''), disabled: kitFixed && s.kit !== k, title: `${t('kit.' + k + '.weapon')} · ${t('kit.' + k + '.ability')}\n${t('kit.' + k + '.passive')}` },
          h('span', { class: 'kit-img' }, p ? h('img', { src: p.fullUrl, alt: '', draggable: 'false' }) : null),
          h('b', null, t('kit.' + k)), h('small', null, t('kit.' + k + '.role')));
        b.addEventListener('click', () => { s.kit = k; audio.sfx('ui'); render(); onChange(); });
        return b;
      }));
      // selected kit: weapon / ability / passive and stat bars from the balance table
      const kb = (BAL.kits as Record<string, { hp: number; dmg: number; pellets: number; rate: number; range: number; interact: number }>)[s.kit];
      const all = Object.values(BAL.kits as Record<string, { hp: number; dmg: number; pellets: number; rate: number; range: number; interact: number }>);
      const dps = (x: typeof kb) => x.dmg * x.pellets * x.rate;
      const stat = (key: string, v: number, max: number) => h('div', { class: 'stat' }, h('small', null, t(key)), h('div', { class: 'stat-bar' }, h('i', { style: { width: `${Math.round(Math.min(1, v / max) * 100)}%` } })));
      const kitInfo = h('div', { class: 'kit-info' },
        h('dl', null,
          h('dt', null, t('brief.weapon')), h('dd', null, t('kit.' + s.kit + '.weapon')),
          h('dt', null, t('brief.ability')), h('dd', null, t('kit.' + s.kit + '.ability')),
          h('dt', null, t('brief.passive')), h('dd', null, t('kit.' + s.kit + '.passive'))),
        h('div', { class: 'stats' },
          stat('stat.armor', kb.hp, Math.max(...all.map((x) => x.hp))),
          stat('stat.fire', dps(kb), Math.max(...all.map(dps))),
          stat('stat.range', kb.range, Math.max(...all.map((x) => x.range))),
          stat('stat.hands', 1 / kb.interact, Math.max(...all.map((x) => 1 / x.interact)))));
      const spawns = lv.spawns.length > 1 ? h('div', { class: 'chips' }, ...lv.spawns.map((sp, i) => {
        const b = h('button', { class: 'chip' + (s.spawn === i ? ' on' : '') }, t(sp.nameKey));
        b.addEventListener('click', () => { s.spawn = i; audio.sfx('ui'); render(); onChange(); });
        return b;
      })) : null;
      const gadgets = h('div', { class: 'chips' }, ...GADGETS.map((g) => {
        const n = this.available('gadget', g);
        const b = h('button', { class: 'chip' + (s.gadget === g ? ' on' : ''), disabled: n <= 0 && s.gadget !== g, title: g === 'none' ? '' : t('gadget.' + g + '.desc') }, t('gadget.' + g), n !== Infinity && g !== 'none' ? h('small', null, ` ×${n}`) : null);
        b.addEventListener('click', () => { s.gadget = g; audio.sfx('ui'); render(); });
        return b;
      }));
      const gears = h('div', { class: 'chips' }, ...GEARS.filter((g) => g === 'none' || this.available('gear', g) > 0 || s.gear === g).map((g) => {
        const n = this.available('gear', g);
        const b = h('button', { class: `chip rar-${GEAR_RARITY[g]}` + (s.gear === g ? ' on' : ''), title: g === 'none' ? '' : t('gear.' + g + '.desc') }, t('gear.' + g), n !== Infinity && g !== 'none' ? h('small', null, ` ×${n}`) : null);
        b.addEventListener('click', () => { s.gear = g; audio.sfx('ui'); render(); });
        return b;
      }));
      const parts: (HTMLElement | null)[] = [
        h('h4', null, t('brief.kit')), kits, kitFixed ? h('p', { class: 'muted small' }, t('misc.lockedKit')) : kitInfo,
        spawns ? h('h4', null, t('brief.spawn')) : null, spawns,
        h('h4', null, t('brief.gadget')), gadgets,
        h('h4', null, t('brief.gear')), gears,
      ];
      wrap.append(...parts.filter((x): x is HTMLElement => !!x));
    };
    render();
    return wrap;
  }

  // --- pause -----------------------------------------------------------------------
  private showPause(): void {
    clear(this.ui);
    this.ui.className = 'ui overlay';
    const s = this.session!;
    this.ui.appendChild(h('div', { class: 'modal' },
      h('h2', null, t('pause.title')),
      this.btn(t('pause.resume'), () => this.setPaused(false), 'primary'),
      s.spec.mode !== 'ironman' ? this.btn(t('pause.restart'), () => { this.setPaused(false); this.beginLoop(s.setup); }) : null,
      this.btn(t('menu.settings'), () => this.showSettings(true)),
      this.btn(t('pause.abandon'), () => { audio.resume(); this.abandon(); }, 'danger'),
      h('p', { class: 'muted small' }, t('set.controls.kb'))));
  }

  private abandon(): void {
    const s = this.session;
    this.session = null;
    audio.stopMusic();
    if (s?.spec.mode === 'depth') this.depthFail();
    else this.showMenu();
  }

  private demoBar(): HTMLElement {
    const s = this.session!;
    return h('div', { class: 'demobar' },
      h('span', null, s.spec.mode === 'demo' ? t('demo.title') : t('replay.title')),
      this.btn(t('demo.skip'), () => this.endAutomated(), 'ghost small'));
  }

  // --- Cutting Room ----------------------------------------------------------------
  private showCut(): void {
    const s = this.session!;
    const take = s.take!;
    const lv = s.spec.level;
    const res = take.result;
    const prev = s.raid.lastResult;
    const isFinal = s.isFinal;
    const loops = s.spec.loops;
    const ticks = s.spec.loopTicks;
    this.nextSetup = { ...take.setup, kit: (lv.fixedKit as KitId) ?? KITS[(KITS.indexOf(take.setup.kit) + 1) % 4], gadget: 'none', gear: 'none' };

    // map with paths + scrub dots
    const cv = h('canvas', { class: 'minimap cut-map' });
    const bg = this.levelShot(s.spec, take.world);
    const scrub = h('input', { type: 'range', min: '0', max: String(Math.max(0, res.track.length - 1)), value: String(res.track.length - 1), class: 'scrub' }) as HTMLInputElement;
    const paths = s.raid.kept.map((k, i) => ({ rec: k.rec, color: echoColor(i), upto: undefined as number | undefined }));
    paths.push({ rec: take.rec, color: C.present, upto: undefined });
    const events = res.events
      .filter((e) => ['death', 'pickup', 'extract', 'alarm', 'selfsave', 'breach', 'hack'].includes(e.type))
      .map((e) => ({ e, color: e.type === 'alarm' ? C.suspicion : e.type === 'death' ? C.enemy : e.u === s.loopIndex ? C.present : e.u >= 0 ? echoColor(e.u) : C.text }));
    const redraw = () => {
      const fr = res.track[Number(scrub.value)] ?? null;
      const tick = fr ? fr.t : ticks;
      paths.forEach((p) => (p.upto = tick));
      drawMiniMap(cv, lv, { intel: Math.max(1, profile.modules.inforoom), paths, events: events.filter((x) => x.e.t <= tick), frame: fr, bg });
      playhead.style.left = `${(tick / ticks) * 100}%`;
      tlabel.textContent = clock(tick);
    };
    scrub.addEventListener('input', redraw);

    // multitrack timeline
    const lanes = h('div', { class: 'lanes' });
    const playhead = h('div', { class: 'playhead' });
    const tlabel = h('span', { class: 'tlabel' });
    const w = take.world;
    for (const u of w.units) {
      const isP = u.id === s.loopIndex;
      const col = isP ? C.present : echoColor(u.loop);
      const end = u.extracted || !u.alive ? (res.events.find((e) => e.u === u.id && (e.type === 'death' || e.type === 'extract'))?.t ?? ticks) : ticks;
      const lane = h('div', { class: 'lane' },
        h('div', { class: 'lane-name', style: { borderLeftColor: col } }, `${GLYPH[u.loop % GLYPH.length]} ${ROMAN[u.loop]} ${t('kit.' + u.kit)}`),
        h('div', { class: 'lane-track' },
          h('div', { class: 'lane-bar', style: { width: `${(end / ticks) * 100}%`, background: col } }),
          ...res.events.filter((e) => e.u === u.id && ['pickup', 'death', 'extract', 'kill', 'hack', 'breach', 'selfsave', 'handover', 'miss', 'sentinel'].includes(e.type)).map((e) =>
            h('i', { class: 'ev ev-' + e.type, style: { left: `${(e.t / ticks) * 100}%` }, title: `${clock(e.t)} ${e.type}` }, evGlyph(e.type)))));
      lanes.appendChild(lane);
    }
    const alarmLane = h('div', { class: 'lane' }, h('div', { class: 'lane-name muted' }, t('cut.lane.alarm')),
      h('div', { class: 'lane-track' }, res.alarmTick >= 0 ? h('div', { class: 'lane-bar alarm', style: { left: `${(res.alarmTick / ticks) * 100}%`, width: `${100 - (res.alarmTick / ticks) * 100}%` } }) : null));
    const exitLane = h('div', { class: 'lane' }, h('div', { class: 'lane-name muted' }, t('cut.lane.exits')),
      h('div', { class: 'lane-track' }, ...w.exits.filter((e) => e.open).map((e) => h('div', { class: 'lane-bar heli', style: { left: `${(e.open![0] / ticks) * 100}%`, width: `${((e.open![1] - e.open![0]) / ticks) * 100}%` } }))));
    lanes.append(alarmLane, exitLane);
    const tl = h('div', { class: 'timeline' }, lanes, h('div', { class: 'playhead-wrap' }, playhead), scrub, h('div', { class: 'tl-foot' }, tlabel, h('span', { class: 'muted small' }, t('cut.scrub'))));

    // summary
    const delta = res.lootValue - (prev?.lootValue ?? 0);
    const unused = loops - (s.raid.kept.length + 1);
    const sc = computeScore(res, unused, lv.par);
    const notes: HTMLElement[] = [];
    if (prev && prev.alarmTick >= 0 && res.alarmTick < 0) notes.push(h('p', { class: 'good' }, t('cut.alarmGone', { t: clock(prev.alarmTick) })));
    if (res.selfSaves.length) notes.push(h('p', { class: 'good' }, `★ ${t('res.selfSave')} ×${res.selfSaves.length}`));
    const risk = res.units.filter((u) => u.status === 'dead' && u.gear !== 'none').map((u) => t('gear.' + u.gear));
    if (risk.length) notes.push(h('p', { class: 'warn' }, t('cut.gearRisk', { items: risk.join(', ') })));
    const summary = h('div', { class: 'cut-summary' },
      h('div', { class: 'big-money' }, money(res.lootValue), h('small', { class: delta >= 0 ? 'good' : 'bad' }, ` ${delta >= 0 ? '+' : '−'}${money(Math.abs(delta))}`)),
      h('div', { class: 'muted small' }, `${t('cut.extracted')} ${money(res.lootValue)} · ${t('cut.transit')} ${money(res.inTransit)} · ${t('cut.lost')} ${money(res.lost)}`),
      h('div', { class: 'rating-preview' }, `${t('res.rating')}: `, h('b', { class: 'r-' + sc.rating }, sc.rating === 'F' ? '—' : sc.rating), ` · ${money(sc.total)}`),
      unused > 0 ? h('div', { class: 'muted small' }, t('cut.unused', { p: Math.round(unused * BAL.bonus.unusedLoop * 100) })) : null,
      ...notes,
      h('div', { class: 'unit-chips' }, ...res.units.map((u) => h('span', { class: 'uchip st-' + u.status, style: { borderColor: u.id === s.loopIndex ? C.present : echoColor(u.id) } }, `${GLYPH[u.id % GLYPH.length]} ${t('state.' + (u.status === 'alive' ? 'playing' : u.status))}`))));

    // actions
    const ironman = s.spec.mode === 'ironman';
    const keepStart = this.btn(isFinal ? t('cut.lockFinal') : t('cut.keepStart'), () => {
      s.keep();
      if (isFinal) this.finishRaid();
      else this.beginLoop({ ...this.nextSetup });
    }, 'primary big');
    const retake = this.btn(t('cut.retake'), () => this.beginLoop({ ...this.nextSetup }), '', ironman);
    const lock = !isFinal ? this.btn(t('cut.lock'), () => {
      if (!confirm(t('cut.lockConfirm'))) return;
      s.keep();
      this.finishRaid();
    }) : null;
    const undoLabel = s.raid.undosLeft < 0 ? t('cut.undoInf') : t('cut.undo', { n: s.raid.undosLeft });
    const undo = this.btn(undoLabel, () => {
      // drop the current take and the last kept loop, then re-record that loop with its old loadout
      const undone = s.raid.kept[s.raid.kept.length - 1]?.setup;
      if (s.undo()) this.beginLoop({ ...(undone ?? take.setup) });
    }, 'ghost', !s.raid.canUndo());
    const nextTitle = isFinal ? t('cut.retake') : `${t('cut.next')}: ${ROMAN[s.raid.kept.length + 1] ?? ''}`;
    const loadout = this.loadoutPanel(lv, () => {}, !!lv.fixedKit);

    this.show('cut',
      h('header', { class: 'bar' }, h('h2', null, `◀◀ ${t('cut.title')} · ${t('cut.take', { n: s.loopIndex + 1 })}`), h('span', { class: 'muted' }, `${levelTitle(lv)} · ${t('hud.loop', { a: s.loopIndex + 1, b: loops })}`)),
      h('div', { class: 'cut' },
        h('div', { class: 'cut-main' }, cv, tl),
        h('div', { class: 'cut-side' }, h('h4', null, t('cut.expected')), summary,
          h('h4', null, nextTitle), loadout,
          h('div', { class: 'actions' }, keepStart, h('div', { class: 'row' }, retake, lock), undo),
          isFinal ? null : h('p', { class: 'muted small' }, t('cut.dejavuHint')))));
    requestAnimationFrame(redraw);
  }

  // --- results ----------------------------------------------------------------------
  private showResults(s: Session, score: Score, replay: ReplayFile, rewards: ReturnType<App['applyRewards']>): void {
    const lv = s.spec.level;
    const last = s.raid.lastResult!;
    const ok = !score.fail;
    const totalEl = h('div', { class: 'total' }, money(0));
    // count-up
    const t0 = performance.now();
    const tick = () => {
      const k = Math.min(1, (performance.now() - t0) / 1200);
      totalEl.textContent = money(Math.round(score.total * (1 - Math.pow(1 - k, 3))));
      if (k < 1 && this.screen === 'results') requestAnimationFrame(tick);
      else if (k >= 1) audio.sfx('extract');
    };
    requestAnimationFrame(tick);
    const line = (label: string, v: string, cls = '') => h('div', { class: 'line ' + cls }, h('span', null, label), h('b', null, v));
    const bonuses = h('div', { class: 'bonuses' },
      line(t('res.loot'), money(score.lootValue)),
      score.selfSaves ? line(`${t('res.selfSave')} ×${score.selfSaves}`, '+' + money(score.fixed), 'good') : null,
      score.clean ? line(t('res.clean'), `+${Math.round(BAL.bonus.cleanJob * 100)}%`, 'good') : null,
      score.fullCrew ? line(t('res.fullCrew'), `+${Math.round(BAL.bonus.fullCrew * 100)}%`, 'good') : null,
      score.unused ? line(`${t('res.unused')} ×${score.unused}`, `+${Math.round(score.unused * BAL.bonus.unusedLoop * 100)}%`, 'good') : null,
      score.stylePct > 0 ? line(t('res.style'), `+${(score.stylePct * 100).toFixed(1)}%`, 'good') : null);
    const units = h('div', { class: 'unit-chips' }, ...last.units.map((u) => h('span', { class: 'uchip st-' + u.status, style: { borderColor: echoColor(u.id) } }, `${GLYPH[u.id % GLYPH.length]} ${ROMAN[u.id]} ${t('kit.' + u.kit)} · ${t('state.' + (u.status === 'alive' ? 'playing' : u.status))}${u.selfSave ? ' ★' : ''}`)));
    const gear = rewards && rewards.lostGear.length ? h('p', { class: 'warn' }, `${t('res.gear')}: ${rewards.lostGear.map((g) => t('gear.' + g)).join(', ')} – ${t('res.gearLost')}`) : null;
    const rew = rewards ? h('p', { class: 'rewards' }, t('res.rewards', { c: rewards.credits.toLocaleString(), p: rewards.parts, n: rewards.xp })) : null;
    const stars = rewards && rewards.stars.length ? h('div', { class: 'stars-new' }, ...rewards.stars.map((k) => h('span', null, '★ ' + t(k)))) : null;
    const code = replayToCode(replay);
    const share = this.btn(t('res.share'), () => {
      const url = `${location.origin}${location.pathname}?r=${encodeURIComponent(code)}`;
      navigator.clipboard?.writeText(url).then(() => this.flashMsg(t('res.copied')), () => prompt(t('res.share'), url));
    }, 'ghost');
    const actions = h('div', { class: 'actions' });
    const mode = s.spec.mode;
    if (mode === 'depth' && this.depthRun) {
      if (ok) actions.append(this.btn(t('menu.continue'), () => this.showDepthDecision(), 'primary big'));
      else actions.append(this.btn(t('menu.continue'), () => this.depthFail(), 'primary big'));
    } else if (mode === 'demo' || mode === 'replay') {
      actions.append(this.btn(t('menu.back'), () => this.showMenu(), 'primary big'));
      actions.append(this.btn(t('menu.demo'), () => (mode === 'demo' ? this.startDemo() : this.playReplay(replay))));
    } else {
      const nj = s.spec.jobId ? nextJob(s.spec.jobId) : undefined;
      if (ok && nj && notorietyLevel() >= DISTRICT_UNLOCK[nj.district]) actions.append(this.btn(t('res.next'), () => this.showBrief(this.makeSpec(mode, nj.level(), { jobId: nj.id, seed: 7 })), 'primary big'));
      actions.append(h('div', { class: 'row' },
        this.btn(t('res.retry'), () => this.showBrief(this.makeSpec(mode, lv, { jobId: s.spec.jobId, seed: s.spec.seed, modifiers: s.spec.modifiers.filter((m) => m !== 'slowEnemies') }))),
        this.btn(t('res.base'), () => this.showBase())));
      actions.append(this.btn(t('menu.back'), () => this.showMenu(), 'ghost back'));
    }
    actions.append(h('div', { class: 'row' }, share, this.btn(t('res.watch'), () => this.playReplay(replay), 'ghost')));
    this.show('results',
      h('div', { class: 'results' },
        h('div', { class: 'stamp ' + (ok ? 'ok' : 'fail') }, ok ? t('res.success') : t('res.fail')),
        h('h2', null, levelTitle(lv)),
        ok ? null : h('p', { class: 'muted' }, t('res.failLine')),
        h('div', { class: 'score-row' },
          h('div', { class: 'rating r-' + score.rating }, score.rating === 'F' ? '—' : score.rating),
          h('div', null, totalEl, h('div', { class: 'muted' }, t('res.ofPar', { p: Math.round(score.ratio * 100) })))),
        this.parBar(score.ratio), bonuses, units, gear, stars, rew, actions));
  }

  /** Par bar with C / B / A / S marks and a pointer at the achieved ratio (0..150%). */
  private parBar(ratio: number): HTMLElement {
    const max = 1.5;
    const pos = (v: number) => `${Math.min(100, (v / max) * 100)}%`;
    const R = BAL.rating;
    return h('div', { class: 'parbar' },
      h('div', { class: 'par-track' },
        h('i', { class: 'par-fill', style: { width: pos(ratio) } }),
        ...([['B', R.B], ['A', R.A], ['S', R.S]] as const).map(([k, v]) => h('span', { class: 'par-mark r-' + k, style: { left: pos(v) } }, k)),
        h('span', { class: 'par-mark r-C', style: { left: '0%' } }, 'C'),
        h('b', { class: 'par-ptr', style: { left: pos(ratio) } }, `${Math.round(ratio * 100)}%`)));
  }

  private flashMsg(text: string): void {
    const el = h('div', { class: 'flashmsg' }, text);
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 1800);
  }

  // --- Kronos Depths --------------------------------------------------------------------
  private showDepthHub(): void {
    const run = this.depthRun;
    if (!run) {
      const seed = (Date.now() / 1000) >>> 0;
      this.depthRun = { seed, depth: 1, banked: 0, haul: 0, mods: [], bonus: 0 };
    }
    const r = this.depthRun!;
    const choices = anomalyChoices(r.seed, r.depth);
    const cards = choices.map((c) => {
      const b = h('button', { class: 'anomaly' },
        h('b', null, c.mods.map((m) => t('mod.' + m)).join(' + ')),
        h('small', null, c.mods.map((m) => t('mod.' + m + '.desc')).join(' ')),
        h('span', { class: 'bonus' }, c.bonus > 0 ? `+${Math.round(c.bonus * 100)}% · ${t('depth.harder')}` : '±0%'));
      b.addEventListener('click', () => {
        audio.sfx('ui');
        r.mods = c.mods;
        r.bonus = c.bonus;
        const lv = depthLevel(r.seed + r.depth, r.depth);
        this.campaignMode = 'depth';
        this.showBrief(this.makeSpec('depth', lv, { seed: r.seed, depth: r.depth, modifiers: c.mods }));
      });
      return b;
    });
    this.show('depth', this.header(t('depth.title'), () => this.showMenu()),
      h('div', { class: 'depth' },
        h('h2', null, t('level.depth', { n: r.depth })),
        h('p', null, t('depth.mult', { m: (1 + 0.25 * (r.depth - 1)).toFixed(2) })),
        h('p', null, t('depth.banked', { v: r.banked.toLocaleString() }), ' · ', t('depth.unbanked', { v: r.haul.toLocaleString() })),
        h('p', { class: 'muted' }, t('depth.record', { d: profile.depthRecord })),
        h('h4', null, t('depth.choose')), h('div', { class: 'anomalies' }, ...cards),
        h('p', { class: 'muted small' }, t('depth.failLose'))));
  }

  private showDepthDecision(): void {
    const r = this.depthRun!;
    profile.depthRecord = Math.max(profile.depthRecord, r.depth);
    if (r.depth % 5 === 0) {
      const half = Math.round(r.haul / 2);
      r.banked += half;
      r.haul -= half;
      profile.credits += half;
      this.flashMsg(t('depth.checkpoint'));
    }
    save();
    this.show('depth', this.header(t('depth.title')),
      h('div', { class: 'depth' },
        h('h2', null, t('depth.question')),
        h('p', null, t('depth.banked', { v: r.banked.toLocaleString() }), ' · ', t('depth.unbanked', { v: r.haul.toLocaleString() })),
        h('div', { class: 'row' },
          this.btn(t('depth.cashOut'), () => {
            profile.credits += r.haul;
            profile.depthBestBank = Math.max(profile.depthBestBank, r.banked + r.haul);
            profile.xp += Math.round(r.haul / 20);
            save();
            this.depthRun = null;
            this.showMenu();
          }, 'big'),
          this.btn(t('depth.deeper'), () => {
            r.depth++;
            this.showDepthHub();
          }, 'primary big')),
        h('p', { class: 'muted small' }, t('depth.failLose'))));
  }

  private depthFail(): void {
    const r = this.depthRun;
    if (r) {
      const keep = Math.round(r.haul / 2);
      profile.credits += keep;
      profile.depthRecord = Math.max(profile.depthRecord, r.depth - 1);
      save();
    }
    this.depthRun = null;
    this.show('depth', this.header(t('depth.title')),
      h('div', { class: 'depth' }, h('h2', null, t('depth.over')), h('p', null, t('depth.failLose')),
        this.btn(t('menu.back'), () => this.showMenu(), 'primary big')));
  }

  // --- Base -------------------------------------------------------------------------
  private showBase(): void {
    const mods: ModuleId[] = ['workshop', 'echolab', 'inforoom', 'market'];
    const modCards = mods.map((m) => {
      const lvl = profile.modules[m];
      const free = m === 'inforoom' && lvl === 0 && !profile.freeInfoUsed;
      const cost = MODULE_COST[lvl];
      const can = lvl < 5 && (free || canAfford(cost.c, cost.p));
      return h('div', { class: 'module' },
        h('div', { class: 'mod-head' }, h('h3', null, t('base.' + m)), h('span', { class: 'lvl' }, lvl >= 5 ? t('base.max') : t('base.level', { n: lvl }))),
        h('div', { class: 'pips' }, ...[1, 2, 3, 4, 5].map((i) => h('i', { class: i <= lvl ? 'on' : '' }))),
        h('p', { class: 'muted small' }, t('base.' + m + '.desc')),
        lvl < 5 ? this.btn(free ? `${t('base.upgrade')} · ${t('base.free')}` : `${t('base.upgrade')} · ${money(cost.c)} · ⚙${cost.p}`, () => {
          if (upgradeModule(m)) this.showBase();
          else this.flashMsg(t('base.notEnough'));
        }, can ? 'primary' : '', !can) : null);
    });
    const alvl = profile.armory.breacher;
    const acost = ARMORY_COST[alvl];
    const armory = h('div', { class: 'module' },
      h('div', { class: 'mod-head' }, h('h3', null, t('base.armory')), h('span', { class: 'lvl' }, alvl >= 5 ? t('base.max') : t('base.level', { n: alvl }))),
      h('div', { class: 'pips' }, ...[1, 2, 3, 4, 5].map((i) => h('i', { class: i <= alvl ? 'on' : '' }))),
      h('p', { class: 'muted small' }, t('base.armory.desc')),
      alvl < 5 ? this.btn(`${t('base.upgrade')} · ${money(acost.c)} · ⚙${acost.p}`, () => {
        if (!canAfford(acost.c, acost.p)) return this.flashMsg(t('base.notEnough'));
        profile.credits -= acost.c;
        profile.parts -= acost.p;
        for (const k of KITS) profile.armory[k] = alvl + 1;
        save();
        this.showBase();
      }, canAfford(acost.c, acost.p) ? 'primary' : '', !canAfford(acost.c, acost.p)) : null);
    const ws = profile.modules.workshop;
    const craftList = h('div', { class: 'craft' }, ...Object.entries(CRAFT).map(([id, r]) => {
      const isGadget = id in profile.gadgets;
      const owned = isGadget ? profile.gadgets[id as GadgetId] : profile.gear[id as GearId];
      const rar = isGadget ? '' : GEAR_RARITY[id as GearId];
      const locked = ws < r.ws;
      const row = h('div', { class: `craft-row rar-${rar}` + (locked ? ' locked' : '') },
        h('div', null, h('b', null, t((isGadget ? 'gadget.' : 'gear.') + id)), h('small', { class: 'muted' }, ' ' + t((isGadget ? 'gadget.' : 'gear.') + id + '.desc'))),
        h('span', { class: 'muted small' }, t('base.owned', { n: owned })),
        locked ? h('span', { class: 'muted small' }, `${t('base.workshop')} ${r.ws}`) :
          this.btn(`${money(r.c)} · ⚙${r.p}`, () => (craft(id) ? this.showBase() : this.flashMsg(t('base.notEnough'))), 'small', !canAfford(r.c, r.p)),
        !isGadget && owned > 0 ? this.btn(t('base.sell'), () => { sell(id as GearId); this.showBase(); }, 'ghost small') : null,
        !isGadget && pocketSlots() > 0 ? this.btn((profile.pocket.includes(id as GearId) ? '◉ ' : '○ ') + t('base.pocket'), () => {
          const i = profile.pocket.indexOf(id as GearId);
          if (i >= 0) profile.pocket.splice(i, 1);
          else if (profile.pocket.length < pocketSlots()) profile.pocket.push(id as GearId);
          save();
          this.showBase();
        }, 'ghost small') : null);
      return row;
    }));
    this.show('base', this.header(t('base.title'), () => this.showMenu()),
      h('div', { class: 'base' }, h('div', { class: 'modules' }, ...modCards, armory), h('h3', null, t('base.craft')), craftList));
  }

  // --- settings -----------------------------------------------------------------------
  private showSettings(fromPause = false): void {
    const s = profile.settings;
    const back = () => {
      save();
      this.applySettings();
      if (fromPause && this.session) this.showPause();
      else this.showMenu();
    };
    const toggle = (label: string, key: keyof typeof s) => {
      const b = this.btn(`${label}: ${s[key] ? t('set.on') : t('set.off')}`, () => { (s as any)[key] = !s[key]; save(); this.applySettings(); this.showSettings(fromPause); }, s[key] ? 'chip on' : 'chip');
      return b;
    };
    const slider = (label: string, key: 'shake' | 'music' | 'sfx', max = 100) => {
      const inp = h('input', { type: 'range', min: '0', max: String(max), value: String(s[key]) }) as HTMLInputElement;
      inp.addEventListener('input', () => { s[key] = Number(inp.value); this.applySettings(); });
      inp.addEventListener('change', () => save());
      return h('label', { class: 'slider' }, h('span', null, label), inp);
    };
    const choice = <T extends string | number>(label: string, cur: T, opts: [T, string][], set: (v: T) => void) =>
      h('div', { class: 'setting' }, h('span', null, label), h('div', { class: 'chips' }, ...opts.map(([v, l]) => this.btn(l, () => { set(v); save(); this.applySettings(); this.showSettings(fromPause); }, cur === v ? 'chip on' : 'chip'))));
    this.show('settings', this.header(t('set.title'), back),
      h('div', { class: 'settings' },
        choice(t('set.lang'), getLang(), [['hu', 'Magyar'], ['en', 'English']], (v) => { s.lang = v; setLang(v); }),
        choice(t('set.aim'), s.aim, [0, 1, 2, 3].map((i) => [i, t('set.aim.' + i)] as [number, string]), (v) => (s.aim = v)),
        toggle(t('set.autofire'), 'autofire'),
        slider(t('set.shake'), 'shake'),
        toggle(t('set.motion'), 'reduceMotion'),
        toggle(t('set.flash'), 'reduceFlash'),
        toggle(t('set.dmg'), 'dmgNumbers'),
        choice(t('set.cb'), s.colorblind, (['none', 'deut', 'prot', 'trit'] as const).map((c) => [c, t('set.cb.' + c)] as [typeof c, string]), (v) => (s.colorblind = v)),
        choice(t('set.text'), s.textSize, [[0, 'A−'], [1, 'A'], [2, 'A+']], (v) => (s.textSize = v)),
        toggle(t('set.left'), 'leftHanded'),
        toggle(t('set.contrast'), 'highContrast'),
        toggle(t('set.slow'), 'slowEnemies'),
        slider(t('set.music'), 'music'),
        slider(t('set.sfx'), 'sfx'),
        choice(t('set.haptics'), s.haptics, [[0, t('set.off')], [1, '1'], [2, '2'], [3, '3']], (v) => (s.haptics = v)),
        h('h4', null, t('set.controls')),
        h('p', { class: 'muted small' }, t('set.controls.kb')),
        h('p', { class: 'muted small' }, t('set.controls.pad')),
        fromPause ? null : this.btn(t('set.reset'), () => { if (confirm(t('set.resetConfirm'))) { resetProfile(); this.showMenu(); } }, 'danger')));
    this.input.computeLayout(this.r.W, this.r.H);
  }

  // --- replays & credits ------------------------------------------------------------------
  private showReplay(): void {
    const ta = h('textarea', { placeholder: t('replay.paste'), rows: '5' }) as HTMLTextAreaElement;
    const msg = h('p', { class: 'muted small' });
    const play = this.btn(t('replay.load'), () => {
      try {
        const raw = ta.value.trim();
        const code = raw.includes('?r=') ? decodeURIComponent(raw.split('?r=')[1]) : raw;
        const rf = codeToReplay(code);
        const lv = resolveLevel(rf.level);
        if (!lv) throw new Error('level');
        // verify by re-simulation before playing
        const { results } = simulateReplay(rf, lv);
        msg.textContent = `${t('replay.verified')} · ${money(results[results.length - 1].lootValue)}`;
        setTimeout(() => this.playReplay(rf), 600);
      } catch {
        msg.textContent = t('replay.bad');
      }
    }, 'primary');
    const lr = this.lastResults;
    this.show('replay', this.header(t('replay.title'), () => this.showMenu()),
      h('div', { class: 'replay' }, ta, play, msg,
        lr ? this.btn(`${levelTitle(lr.spec.level)} · ${money(lr.score.total)}`, () => this.playReplay(lr.replay), 'ghost') : null,
        this.btn(t('menu.demo'), () => this.startDemo(), 'ghost')));
  }

  private showCredits(): void {
    this.show('credits', this.header(t('credits.title'), () => this.showMenu()), h('div', { class: 'credits' }, h('p', null, t('credits.body')), h('p', { class: 'muted small' }, 'GANG OF ME · Rewind Heist')));
  }
}

function evGlyph(type: string): string {
  switch (type) {
    case 'pickup': return '◆';
    case 'death': return '✕';
    case 'extract': return '⇥';
    case 'kill': return '•';
    case 'hack': return '⌁';
    case 'breach': return '✹';
    case 'selfsave': return '★';
    case 'handover': return '⇄';
    case 'miss': return '?';
    case 'sentinel': return '◎';
    default: return '·';
  }
}

export type { TimelineResult, Take };
