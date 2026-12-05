// Persistent profile (localStorage). No energy, no timers: every upgrade is instant.
import type { GadgetId, GearId, KitId } from '../core/types';
import type { Lang } from './i18n';

export interface Settings {
  lang: Lang | '';
  aim: number; // 0..3
  autofire: boolean;
  shake: number; // 0..100
  reduceMotion: boolean;
  reduceFlash: boolean;
  dmgNumbers: boolean;
  colorblind: 'none' | 'deut' | 'prot' | 'trit';
  textSize: number; // 0..2
  leftHanded: boolean;
  music: number; // 0..100
  sfx: number;
  haptics: number; // 0..3
  slowEnemies: boolean;
  highContrast: boolean;
}

export interface LevelStars {
  rating: boolean;
  clean: boolean;
  crew: boolean;
  platinum: boolean;
  best: number;
  bestRating: string;
}

export type ModuleId = 'workshop' | 'echolab' | 'inforoom' | 'market';

export interface Profile {
  v: 1;
  credits: number;
  parts: number;
  neon: number;
  xp: number;
  stars: Record<string, LevelStars>;
  modules: Record<ModuleId, number>;
  armory: Record<KitId, number>;
  gadgets: Record<GadgetId, number>;
  gear: Record<GearId, number>;
  pocket: GearId[];
  depthRecord: number;
  depthBestBank: number;
  daily: { date: string; best: number };
  freeInfoUsed: boolean;
  raids: number;
  settings: Settings;
}

const KEY = 'gangofme.profile.v1';

export function defaultSettings(): Settings {
  const touch = typeof window !== 'undefined' && ('ontouchstart' in window || navigator.maxTouchPoints > 0);
  return {
    lang: '', aim: touch ? 2 : 0, autofire: false, shake: 70, reduceMotion: false, reduceFlash: false, dmgNumbers: true,
    colorblind: 'none', textSize: 1, leftHanded: false, music: 60, sfx: 80, haptics: 2, slowEnemies: false, highContrast: false,
  };
}

export function defaultProfile(): Profile {
  return {
    v: 1, credits: 0, parts: 0, neon: 0, xp: 0, stars: {},
    modules: { workshop: 0, echolab: 0, inforoom: 0, market: 0 },
    armory: { breacher: 1, shade: 1, gunner: 1, tech: 1 },
    gadgets: { none: 0, smoke: 3, decoy: 2, emp: 2, stim: 2 },
    gear: { none: 0, plate: 2, mag: 1, barrel: 1, silencer: 1, ap: 0, akku: 0, amp: 0 },
    pocket: [], depthRecord: 0, depthBestBank: 0, daily: { date: '', best: 0 }, freeInfoUsed: false, raids: 0,
    settings: defaultSettings(),
  };
}

export let profile: Profile = load();

function load(): Profile {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return defaultProfile();
    const p = JSON.parse(raw);
    const d = defaultProfile();
    // merge so new fields from later versions get defaults
    return { ...d, ...p, modules: { ...d.modules, ...p.modules }, armory: { ...d.armory, ...p.armory }, gadgets: { ...d.gadgets, ...p.gadgets }, gear: { ...d.gear, ...p.gear }, settings: { ...d.settings, ...p.settings } };
  } catch {
    return defaultProfile();
  }
}

export function save(): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(profile));
  } catch {
    /* storage can be blocked inside third-party iframes; the game keeps running */
  }
}

export function resetProfile(): void {
  const s = profile.settings;
  profile = defaultProfile();
  profile.settings = s;
  save();
}

// --- progression -----------------------------------------------------------

/** Notoriety level from XP: level n needs 400·n·(n+1)/2 XP; past 20 it keeps growing as Legend ranks. */
export function notorietyLevel(xp = profile.xp): number {
  let n = 0;
  while (400 * ((n + 1) * (n + 2)) / 2 <= xp) n++;
  return n + 1;
}
export function xpForLevel(n: number): number {
  return (400 * ((n - 1) * n)) / 2;
}

export const DISTRICT_UNLOCK = [0, 1, 5, 10, 15, 20];

export const MODULE_COST = [
  { c: 1500, p: 2 },
  { c: 4000, p: 4 },
  { c: 9000, p: 8 },
  { c: 18000, p: 12 },
  { c: 32000, p: 20 },
];
export const ARMORY_COST = [
  { c: 0, p: 0 },
  { c: 2000, p: 3 },
  { c: 6000, p: 6 },
  { c: 14000, p: 10 },
  { c: 26000, p: 16 },
];

export function canAfford(c: number, p: number): boolean {
  return profile.credits >= c && profile.parts >= p;
}

export function upgradeModule(m: ModuleId): boolean {
  const lvl = profile.modules[m];
  if (lvl >= 5) return false;
  const free = m === 'inforoom' && lvl === 0 && !profile.freeInfoUsed;
  const cost = MODULE_COST[lvl];
  if (!free && !canAfford(cost.c, cost.p)) return false;
  if (free) profile.freeInfoUsed = true;
  else {
    profile.credits -= cost.c;
    profile.parts -= cost.p;
  }
  profile.modules[m] = lvl + 1;
  save();
  return true;
}

export function upgradeKit(k: KitId): boolean {
  const lvl = profile.armory[k];
  if (lvl >= 5) return false;
  const cost = ARMORY_COST[lvl];
  if (!canAfford(cost.c, cost.p)) return false;
  profile.credits -= cost.c;
  profile.parts -= cost.p;
  profile.armory[k] = lvl + 1;
  save();
  return true;
}

export const CRAFT: Record<string, { c: number; p: number; ws: number }> = {
  smoke: { c: 300, p: 1, ws: 1 },
  decoy: { c: 300, p: 1, ws: 1 },
  emp: { c: 450, p: 2, ws: 1 },
  stim: { c: 350, p: 1, ws: 1 },
  plate: { c: 700, p: 2, ws: 1 },
  mag: { c: 700, p: 2, ws: 1 },
  barrel: { c: 700, p: 2, ws: 1 },
  silencer: { c: 1600, p: 4, ws: 3 },
  ap: { c: 1600, p: 4, ws: 3 },
  akku: { c: 4200, p: 8, ws: 5 },
  amp: { c: 4200, p: 8, ws: 5 },
};

export function craft(id: string): boolean {
  const r = CRAFT[id];
  if (!r || profile.modules.workshop < r.ws || !canAfford(r.c, r.p)) return false;
  profile.credits -= r.c;
  profile.parts -= r.p;
  if (id in profile.gadgets) profile.gadgets[id as GadgetId]++;
  else profile.gear[id as GearId]++;
  save();
  return true;
}

export function sell(id: GearId): boolean {
  if (profile.gear[id] <= 0 || id === 'none') return false;
  profile.gear[id]--;
  profile.credits += Math.round(CRAFT[id].c * 0.4);
  save();
  return true;
}

export function pocketSlots(): number {
  const m = profile.modules.market;
  return m >= 5 ? 2 : m >= 3 ? 1 : 0;
}

/** Loop-length bonus from the Echo Lab in ticks (2 beats at 128 BPM = 225 ticks per step). */
export function echoLabTicks(): number {
  const l = profile.modules.echolab;
  return (l >= 2 ? 225 : 0) + (l >= 4 ? 225 : 0);
}
export function echoLabLoops(base: number): number {
  return profile.modules.echolab >= 3 ? base + 1 : base;
}
export function echoLabUndos(): number {
  return profile.modules.echolab >= 5 ? 2 : 1;
}
