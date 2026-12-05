import { describe, expect, it } from 'vitest';
import { anomalyChoices, dailySeed, generateDepth } from '../src/core/procgen';
import { Raid, simulateReplay } from '../src/core/raid';
import { resolveLevel } from '../src/game/catalog';

describe('procedural levels (Kronos Depths)', () => {
  it('the same seed always rebuilds the same level', () => {
    const a = generateDepth(4242, 3).level;
    const b = generateDepth(4242, 3).level;
    expect(a.rows).toEqual(b.rows);
    expect(a.enemies).toEqual(b.enemies);
    expect(a.par).toBe(b.par);
  });

  it('level ids resolve back to the same level (needed for shared replays)', () => {
    const lv = generateDepth(777, 2).level;
    expect(resolveLevel(lv.id)!.rows).toEqual(lv.rows);
  });

  it('a procedural raid replays to identical hashes', () => {
    const lv = generateDepth(31337, 4).level;
    const raid = new Raid({ level: lv, seed: 5, loops: 2, loopTicks: 900, undos: 0, retakes: false, modifiers: ['fog'], kitLevel: 1 });
    const setup = { kit: 'gunner' as const, gadget: 'smoke' as const, gear: 'none' as const, spawn: 0 };
    const hashes: number[][] = [];
    for (let k = 0; k < 2; k++) {
      const w = raid.newWorld(setup);
      const inputs = [];
      for (let i = 0; !w.over; i++) {
        const f = { mx: Math.round(Math.sin(i / 40) * 127), my: Math.round(Math.cos(i / 55) * 127), aim: (i >> 2) & 255, b: i % 90 < 20 ? 1 : 0 };
        if (!w.presentDone) inputs.push(f);
        w.step(w.presentDone ? null : f);
      }
      raid.keep(setup, w.finishRecording(), inputs, { hashes: w.hashes.slice() } as any);
      hashes.push(w.hashes.slice());
    }
    const rf = raid.exportReplay();
    expect(rf.takes).toHaveLength(2);
    const { results } = simulateReplay(rf, lv);
    expect(results.map((r) => r.hashes)).toEqual(hashes);
  });

  it('daily seeds and anomaly picks are stable', () => {
    const d = new Date(Date.UTC(2026, 11, 5));
    expect(dailySeed(d)).toBe(dailySeed(new Date(Date.UTC(2026, 11, 5, 23, 59))));
    expect(anomalyChoices(dailySeed(d), 3)).toEqual(anomalyChoices(dailySeed(d), 3));
    expect(anomalyChoices(1, 1)).toHaveLength(3);
  });
});
