// Designer reference solutions (autopilot commands). CI uses them to verify
// that each level stays solvable, and the teaser demo is recorded from them.
import type { Cmd } from './bot';
import { DOKK7, LESSON_ECHO, LESSON_SAVE, type LevelDef } from './level';
import type { LoopSetup } from './types';

export interface Plan {
  level: LevelDef;
  loops: { setup: LoopSetup; cmds: Cmd[]; noteKey?: string }[];
}

const S = (kit: LoopSetup['kit'], spawn = 0, gadget: LoopSetup['gadget'] = 'none', gear: LoopSetup['gear'] = 'none'): LoopSetup => ({ kit, spawn, gadget, gear });

export const PLANS: Record<string, Plan> = {
  dokk7: {
    level: DOKK7,
    loops: [
      {
        // loop 1 – Shade: silent kill in the office, two data chips, then the sniper gets her in the atrium
        setup: S('shade'),
        noteKey: 'plan.dokk7.1',
        cmds: [
          { go: [14.5, 6.5] },
          { engage: 1.5 },
          { go: [15.5, 5.45] },
          { interact: true },
          { interact: true },
          { go: [24.5, 10.5] },
          { go: [24.5, 14.0] },
          { go: [42.0, 14.0] },
          { go: [46.0, 18.0] },
          { wait: 40 },
        ],
      },
      {
        // loop 2 – Tech: hacks the corridor camera before the Shade echo walks past it, smokes the sniper, hacks the vault turret
        setup: S('tech', 0, 'smoke'),
        noteKey: 'plan.dokk7.2',
        cmds: [
          { go: [13.5, 6.5] },
          { go: [24.5, 10.5] },
          { go: [25.0, 13.5] },
          { interact: true },
          { until: 8.6 },
          { go: [40.0, 13.5] },
          { gadget: [46.0, 15.5] },
          { go: [44.5, 12.0] },
          { go: [50.0, 5.5] },
          { interact: true },
          { go: [56.5, 6.0] },
          { go: [57.0, 26.5] },
          { go: [54.2, 27.5] },
          { interact: true },
          { go: [57.0, 27.5] },
          { go: [68.0, 33.0] },
          { wait: 50 },
        ],
      },
      {
        // loop 3 – Gunner: follows the corridor, takes out the sniper (Self-Save), collects the chips
        setup: S('gunner'),
        noteKey: 'plan.dokk7.3',
        cmds: [
          { go: [13.5, 6.5] },
          { go: [24.5, 10.5] },
          { go: [24.5, 14.0] },
          { go: [44.5, 15.0] },
          { engage: 3 },
          { collect: 12, fight: true },
          { collect: 4, fight: true },
          { go: [54.5, 27.5], fight: true },
          { go: [57.5, 27.5], fight: true },
          { go: [68.0, 33.0], fight: true },
          { wait: 50 },
        ],
      },
      {
        // loop 4 – Breacher: charge on the vault side wall, vault core, helicopter
        setup: S('breacher', 1),
        noteKey: 'plan.dokk7.4',
        cmds: [
          { until: 14 },
          { go: [42.5, 32.0] },
          { go: [42.5, 29.5] },
          { go: [45.0, 24.0], fight: true },
          { go: [45.0, 10.5], fight: true },
          { go: [44.6, 6.5], fight: true },
          { ability: [43, 6.5] },
          { go: [47.5, 10.5] },
          { wait: 1.6, fight: true },
          { go: [37.5, 6.5], fight: true },
          { interact: true },
          { go: [44.5, 6.5], fight: true },
          { go: [56.5, 6.0], fight: true },
          { until: 36.2, fight: true },
          { go: [63.0, 5.0], fight: true },
          { wait: 30, fight: true },
        ],
      },
    ],
  },
  lesson_echo: {
    level: LESSON_ECHO,
    loops: [
      { setup: S('shade'), cmds: [{ go: [7, 11] }, { wait: 20 }] },
      { setup: S('shade'), cmds: [{ go: [14, 6.5] }, { until: 2.5 }, { go: [18, 6.5] }, { go: [24.5, 9.8] }, { interact: true }, { go: [26, 3.5] }, { wait: 20 }] },
    ],
  },
  lesson_save: {
    level: LESSON_SAVE,
    loops: [
      { setup: S('gunner'), cmds: [{ go: [9, 6] }, { shoot: [16.5, 3.5], secs: 1.2 }, { wait: 20 }] },
      { setup: S('gunner'), cmds: [{ go: [9, 9] }, { shoot: [16.5, 12.5], secs: 1.4 }, { engage: 3 }, { go: [24.5, 8.5] }, { interact: true }, { go: [28, 7.5] }, { wait: 20 }] },
    ],
  },
};
