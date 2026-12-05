// Level definitions. Coordinates are in tiles (the world converts them to fixed point).
import { MapBuilder } from './map';

export type EnemyType = 'guard' | 'rusher' | 'sniper' | 'shield' | 'drone';
export type LootType = 'cash' | 'chip' | 'relic' | 'core';

export interface P { x: number; y: number }

export interface EnemyDef {
  type: EnemyType;
  x: number;
  y: number;
  face: number; // degrees
  route?: P[];
  wait?: number; // wait at each waypoint (s)
}

export interface ExitDef {
  id: string;
  kind: 'gate' | 'heli' | 'secret';
  x0: number; y0: number; x1: number; y1: number;
  open?: [number, number]; // seconds
  nameKey: string;
}

export interface LevelDef {
  id: string;
  nameKey: string;
  descKey: string;
  district: number;
  rows: string[];
  loopSeconds: number;
  loops: number;
  par: number;
  spawns: { x: number; y: number; nameKey: string }[];
  exits: ExitDef[];
  enemies: EnemyDef[];
  cameras: { x: number; y: number; face: number }[];
  turrets: { x: number; y: number; face: number }[];
  terminals: { x: number; y: number; chips: number; value: [number, number] }[];
  loot: { type: LootType; x: number; y: number; value: [number, number] }[];
  barrels: P[];
  security?: P[]; // reinforcement entry points
  plates?: { x: number; y: number }[]; // tutorial: pressure plate → opens every laser gate
  lessonKeys?: string[]; // at most two short captions
  tutorial?: boolean;
  fixedKit?: string; // fixed kit on tutorial levels
}

// ---------------------------------------------------------------------------
// Dock 7 – warehouse (district 1, Harbor). 72 × 40 tiles.
// ---------------------------------------------------------------------------
function buildDokk7(): string[] {
  const b = new MapBuilder(72, 40, ',');
  b.outline(0, 0, 71, 39, '#');
  // dock water to the south
  b.fill(1, 36, 70, 38, '~');
  b.fill(3, 34, 9, 38, ','); // pier
  b.fill(4, 36, 8, 38, '_');

  // warehouse building
  b.room(13, 2, 55, 31);
  // office (NW)
  b.vline(27, 2, 12);
  b.hline(13, 27, 12);
  b.fill(15, 12, 22, 12, 'G'); // glass wall facing the corridor
  b.fill(24, 12, 25, 12, '.'); // office door to the corridor
  b.fill(13, 6, 13, 7, 'L'); // office west door – lockdown gate
  b.fill(15, 3, 18, 3, '='); // row of desks
  b.fill(21, 6, 22, 7, '=');
  // vault (north-center)
  b.room(29, 2, 43, 11, 'V');
  b.fill(29, 2, 43, 2, '#');
  b.vline(28, 2, 11);
  b.hline(27, 43, 12);
  // main corridor (y 13–15), south wall at y 16
  b.hline(13, 43, 16);
  b.fill(13, 13, 13, 15, 'L'); // west entrance – lockdown gate
  b.fill(20, 16, 21, 16, '.'); // passages into the south hall
  b.fill(36, 16, 37, 16, '.');
  // south hall: containers and crates
  b.fill(16, 19, 18, 23, 'C');
  b.fill(23, 25, 28, 26, 'C');
  b.fill(31, 19, 33, 22, 'C');
  b.fill(38, 26, 41, 27, 'C');
  b.fill(24, 19, 26, 19, '=');
  b.fill(35, 24, 36, 24, '=');
  b.fill(29, 29, 31, 29, '=');
  b.fill(19, 28, 20, 28, '=');
  b.fill(13, 24, 13, 25, 'L'); // south hall west door – lockdown gate
  b.fill(42, 30, 43, 31, '.'); // loading door to the south
  // atrium (E): catwalk for the sniper
  b.vline(43, 2, 16);
  b.fill(43, 6, 43, 7, 'W'); // weak side wall facing the atrium
  b.fill(43, 13, 43, 15, '.'); // corridor opens into the atrium
  b.fill(51, 14, 54, 22, '_');
  b.fill(50, 14, 50, 17, '=');
  b.fill(50, 20, 50, 22, '=');
  b.fill(46, 23, 47, 24, '=');
  b.fill(45, 9, 46, 9, '=');
  b.fill(55, 5, 55, 7, '.'); // door toward the roof (helicopter)
  b.fill(55, 26, 55, 28, '.'); // door to the east yard (main gate)

  // east yard: security room and roof
  b.room(58, 17, 66, 23);
  b.fill(61, 23, 63, 23, '.');
  b.fill(58, 2, 70, 11, '_'); // roof level
  b.fill(61, 3, 68, 8, 'H'); // helipad
  b.fill(57, 12, 59, 12, '=');
  b.fill(66, 13, 68, 14, 'C');
  b.fill(58, 27, 60, 28, 'C');
  b.fill(63, 29, 64, 30, '=');
  // main gate (E, always open)
  b.fill(71, 31, 71, 35, ',');
  // west yard
  b.fill(4, 13, 6, 17, 'C');
  b.fill(8, 22, 10, 23, 'C');
  b.fill(3, 27, 5, 27, '=');
  b.fill(9, 9, 10, 9, '=');
  return b.build();
}

export const DOKK7: LevelDef = {
  id: 'dokk7',
  nameKey: 'level.dokk7',
  descKey: 'level.dokk7.desc',
  district: 1,
  rows: buildDokk7(),
  loopSeconds: 60,
  loops: 4,
  par: 10000,
  spawns: [
    { x: 5.5, y: 6.5, nameKey: 'spawn.northYard' },
    { x: 6.5, y: 33.5, nameKey: 'spawn.pier' },
  ],
  exits: [
    { id: 'gate', kind: 'gate', x0: 66, y0: 31, x1: 70, y1: 35, nameKey: 'exit.gate' },
    { id: 'heli', kind: 'heli', x0: 61, y0: 3, x1: 68, y1: 8, open: [36, 56], nameKey: 'exit.heli' },
  ],
  enemies: [
    // iroda
    { type: 'guard', x: 16.5, y: 9.5, face: 0, route: [{ x: 16.5, y: 9.5 }, { x: 25.5, y: 9.5 }, { x: 25.5, y: 5.5 }, { x: 20.5, y: 5.5 }], wait: 1.2 },
    // south hall, west
    { type: 'guard', x: 15.5, y: 27.5, face: 0, route: [{ x: 15.5, y: 27.5 }, { x: 29.5, y: 27.5 }, { x: 29.5, y: 23.5 }, { x: 21.5, y: 23.5 }], wait: 1.0 },
    // atrium
    { type: 'guard', x: 46.5, y: 13.5, face: 90, route: [{ x: 46.5, y: 13.5 }, { x: 46.5, y: 28.5 }, { x: 52.5, y: 28.5 }, { x: 47.5, y: 25.5 }], wait: 1.5 },
    // shield guard in the east part of the hall
    { type: 'shield', x: 39.5, y: 20.5, face: 180, route: [{ x: 39.5, y: 20.5 }, { x: 39.5, y: 29.0 }], wait: 2.0 },
    // sniper on the catwalk
    { type: 'sniper', x: 53.0, y: 18.5, face: 215 },
    // drone above the south hall
    { type: 'drone', x: 22.5, y: 21.5, face: 0, route: [{ x: 22.5, y: 21.5 }, { x: 36.5, y: 21.5 }, { x: 36.5, y: 28.5 }, { x: 22.5, y: 28.5 }], wait: 0.5 },
  ],
  cameras: [
    { x: 28.5, y: 13.2, face: 10 },
    { x: 54.4, y: 30.4, face: 200 },
  ],
  turrets: [{ x: 47.5, y: 3.5, face: 150 }],
  terminals: [{ x: 15.5, y: 4.5, chips: 2, value: [1200, 1200] }],
  loot: [
    { type: 'core', x: 36.5, y: 6.5, value: [8000, 8000] },
    { type: 'cash', x: 25.5, y: 3.5, value: [400, 400] },
    { type: 'cash', x: 35.5, y: 27.5, value: [400, 400] },
    { type: 'cash', x: 53.5, y: 27.5, value: [400, 400] },
  ],
  barrels: [{ x: 44.5, y: 11.5 }, { x: 30.5, y: 24.5 }, { x: 57.5, y: 25.5 }],
  security: [{ x: 61.5, y: 20.5 }, { x: 63.5, y: 20.5 }],
};

// ---------------------------------------------------------------------------
// Tutorial levels (20 s loops)
// ---------------------------------------------------------------------------
function buildLessonEcho(): string[] {
  const b = new MapBuilder(30, 14, '.');
  b.outline(0, 0, 29, 13, '#');
  b.vline(15, 1, 12, '#');
  b.fill(15, 5, 15, 8, 'X'); // laser gate
  b.fill(6, 10, 7, 11, 'P'); // pressure plate
  b.fill(24, 2, 28, 4, 'H');
  b.fill(20, 9, 22, 9, '=');
  return b.build();
}

export const LESSON_ECHO: LevelDef = {
  id: 'lesson_echo',
  nameKey: 'level.lessonEcho',
  descKey: 'level.lessonEcho.desc',
  district: 1,
  rows: buildLessonEcho(),
  loopSeconds: 20,
  loops: 2,
  par: 1000,
  spawns: [{ x: 3.5, y: 6.5, nameKey: 'spawn.start' }],
  exits: [{ id: 'exit', kind: 'gate', x0: 24, y0: 2, x1: 28, y1: 4, nameKey: 'exit.exit' }],
  enemies: [],
  cameras: [],
  turrets: [],
  terminals: [],
  loot: [{ type: 'chip', x: 24.5, y: 10.5, value: [1000, 1000] }],
  barrels: [],
  plates: [{ x: 6, y: 10 }],
  lessonKeys: ['lesson.echo.1', 'lesson.echo.2'],
  tutorial: true,
  fixedKit: 'shade',
};

function buildLessonSave(): string[] {
  const b = new MapBuilder(32, 16, '.');
  b.outline(0, 0, 31, 15, '#');
  b.fill(10, 3, 11, 4, '=');
  b.fill(10, 11, 11, 12, '=');
  b.fill(20, 6, 21, 9, 'C');
  b.fill(27, 6, 30, 9, 'H');
  return b.build();
}

export const LESSON_SAVE: LevelDef = {
  id: 'lesson_save',
  nameKey: 'level.lessonSave',
  descKey: 'level.lessonSave.desc',
  district: 1,
  rows: buildLessonSave(),
  loopSeconds: 20,
  loops: 2,
  par: 1500,
  spawns: [{ x: 3.5, y: 7.5, nameKey: 'spawn.start' }],
  exits: [{ id: 'exit', kind: 'gate', x0: 27, y0: 6, x1: 30, y1: 9, nameKey: 'exit.exit' }],
  enemies: [
    { type: 'guard', x: 16.5, y: 3.5, face: 180 },
    { type: 'guard', x: 16.5, y: 12.5, face: 180 },
  ],
  cameras: [],
  turrets: [],
  terminals: [],
  loot: [{ type: 'cash', x: 24.5, y: 7.5, value: [1500, 1500] }],
  barrels: [],
  lessonKeys: ['lesson.save.1', 'lesson.save.2'],
  tutorial: true,
  fixedKit: 'gunner',
};

export const LEVELS: Record<string, LevelDef> = {
  [LESSON_ECHO.id]: LESSON_ECHO,
  [LESSON_SAVE.id]: LESSON_SAVE,
  [DOKK7.id]: DOKK7,
};
