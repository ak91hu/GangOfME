// Campaign catalog: hand-built levels plus seeded procedural contracts per district.
// Procedural level ids encode their seed and depth, so any replay can rebuild them.
import { LEVELS, type LevelDef } from '../core/level';
import { generateDepth } from '../core/procgen';
import { t } from './i18n';

export interface Job {
  id: string;
  district: number;
  index: number;
  title(): string;
  level(): LevelDef;
}

const cache = new Map<string, LevelDef>();

/** Resolve any level id: hand-built ones from LEVELS, procedural ones from their seed. */
export function resolveLevel(id: string): LevelDef | null {
  if (LEVELS[id]) return LEVELS[id];
  const m = /^depth_(\d+)_(\d+)$/.exec(id);
  if (!m) return null;
  if (!cache.has(id)) cache.set(id, generateDepth(Number(m[1]), Number(m[2])).level);
  return cache.get(id)!;
}

export function depthLevel(seed: number, depth: number): LevelDef {
  const lv = generateDepth(seed, depth).level;
  cache.set(lv.id, lv);
  return lv;
}

function contract(district: number, index: number, depth: number): Job {
  const seed = 1000 * district + 37 * index + 11;
  let lv: LevelDef | null = null;
  return {
    id: `c${district}_${index}`,
    district,
    index,
    title: () => `${t('district.' + district)} ${district}-${index + 1}`,
    level: () => (lv ??= depthLevel(seed, depth)),
  };
}

function fixed(id: string, district: number, index: number): Job {
  return { id, district, index, title: () => t(LEVELS[id].nameKey), level: () => LEVELS[id] };
}

export const JOBS: Job[] = [
  fixed('lesson_echo', 1, 0),
  fixed('lesson_save', 1, 1),
  fixed('dokk7', 1, 2),
  contract(1, 3, 1),
  contract(2, 0, 2),
  contract(2, 1, 2),
  contract(2, 2, 3),
  contract(3, 0, 3),
  contract(3, 1, 4),
  contract(3, 2, 4),
  contract(4, 0, 5),
  contract(4, 1, 6),
  contract(4, 2, 6),
  contract(5, 0, 8),
];

export function jobById(id: string): Job | undefined {
  return JOBS.find((j) => j.id === id);
}

/** The job after this one in campaign order. */
export function nextJob(id: string): Job | undefined {
  const i = JOBS.findIndex((j) => j.id === id);
  return i >= 0 ? JOBS[i + 1] : undefined;
}

/** Title for any level, including procedural depth levels. */
export function levelTitle(lv: LevelDef): string {
  const job = JOBS.find((j) => j.id === lv.id || (!LEVELS[j.id] && j.level().id === lv.id));
  if (job) return job.title();
  const m = /^depth_\d+_(\d+)$/.exec(lv.id);
  if (m) return t('level.depth', { n: m[1] });
  return t(lv.nameKey);
}
