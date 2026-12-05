import { describe, expect, it } from 'vitest';
import { codeToReplay, computeScore, replayToCode, simulateReplay, type TimelineResult } from '../src/core/raid';
import { playPlan } from '../src/core/headless';
import { PLANS } from '../src/core/plans';

const tl = (lootValue: number, selfSaves: number, alarm: number, all: boolean): TimelineResult => ({
  loop: 0, extracted: [], lootValue, inTransit: 0, lost: 0, selfSaves: Array.from({ length: selfSaves }, (_, i) => i),
  alarmTick: alarm, units: [], allExtracted: all, maxCombo: 0, events: [], hashes: [], track: [], endTick: 3600, presentEnd: 'time',
});

describe('scoring (spec examples)', () => {
  it('locking after loop 3 of Dock 7 gives ₵3,565 (C)', () => {
    const s = computeScore(tl(2800, 1, 2040, false), 1, 10000);
    expect(s.total).toBe(3565);
    expect(s.rating).toBe('C');
  });
  it('the final Dock 7 timeline gives ₵10,700 (A)', () => {
    const s = computeScore(tl(10400, 1, 1920, false), 0, 10000);
    expect(s.total).toBe(10700);
    expect(s.rating).toBe('A');
  });
  it('no extracted loot is a failure', () => {
    expect(computeScore(tl(0, 2, -1, false), 2, 10000).fail).toBe(true);
  });
  it('clean job and full crew stack', () => {
    const s = computeScore(tl(10000, 0, -1, true), 0, 10000);
    expect(s.total).toBe(14500);
    expect(s.rating).toBe('S');
  });
});

describe('reference solutions stay solvable', () => {
  for (const id of Object.keys(PLANS)) {
    it(`${id} reaches at least 90% of par`, () => {
      const raid = playPlan(PLANS[id]);
      const s = raid.score()!;
      expect(s.fail).toBe(false);
      expect(s.ratio).toBeGreaterThanOrEqual(0.9);
    });
  }
});

describe('replay round trip', () => {
  it('re-simulating the share code reproduces every state hash', () => {
    const raid = playPlan(PLANS.dokk7);
    const code = replayToCode(raid.exportReplay());
    const rf = codeToReplay(code);
    const { results } = simulateReplay(rf);
    results.forEach((r, i) => expect(r.hashes).toEqual(raid.kept[i].result.hashes));
    expect(code.length).toBeLessThan(40000);
  });
});
