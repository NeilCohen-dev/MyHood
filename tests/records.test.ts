import { describe, expect, it } from 'vitest';
import { addRun, parseRecords } from '../src/app/records.ts';
import { tension } from '../src/app/tension.ts';

const save = (best: unknown, version: unknown = 1) => JSON.stringify({ version, best });

describe('records', () => {
  it('reads back what was saved', () => {
    const { records } = addRun({}, 'hard', { wave: 4, score: 900, kills: 31 });
    expect(parseRecords(save(records))).toEqual({ hard: { wave: 4, score: 900, kills: 31 } });
  });

  it('drops anything that was tampered with or broken', () => {
    const good = { wave: 1, score: 2, kills: 3 };
    for (const text of [null, '', '{', '[]', '5', '"x"', save(good, 2), save([]), save(null)]) expect(parseRecords(text)).toEqual({});
    for (const bad of [{ ...good, wave: -1 }, { ...good, score: 1.5 }, { ...good, score: 1e300 }, { ...good, kills: '<img src=x onerror=alert(1)>' }, { wave: 1 }, null, [1, 2, 3]]) {
      expect(parseRecords(save({ easy: bad, normal: good }))).toEqual({ normal: good });
    }
    expect(parseRecords('{"version":1,"best":{"__proto__":{"wave":1,"score":2,"kills":3},"impossible":{"wave":1,"score":2,"kills":3}}}')).toEqual({});
  });

  it('keeps the best of each kind and names what was beaten', () => {
    const first = addRun({}, 'easy', { wave: 3, score: 500, kills: 20 });
    expect(first.broken).toEqual([]);
    const second = addRun(first.records, 'easy', { wave: 2, score: 800, kills: 20 });
    expect(second.records.easy).toEqual({ wave: 3, score: 800, kills: 20 });
    expect(second.broken).toEqual(['score']);
    expect(addRun(second.records, 'easy', { wave: NaN, score: -5, kills: Infinity }).records.easy!.wave).toBe(3);
  });
});

describe('tension', () => {
  const zombie = (x: number) => ({ x, z: 0, deadFor: 0 });
  const moment = (horde: object | null, value = 100, deadFor = 0) => tension({ horde, player: { x: 0, z: 0 }, health: { value }, deadFor } as unknown as Parameters<typeof tension>[0]);

  it('is silent without a fight, and grows with the wave, the crowd, wounds and the boss', () => {
    const at = (wave: number, near: number) => ({ wave, calm: 0, boss: null, zombies: Array.from({ length: near }, () => zombie(5)) });
    expect(moment(null)).toBe(0);
    expect(moment({ ...at(0, 0) })).toBe(0);
    expect(moment(at(3, 3), 100, 1)).toBe(0);
    const calm = moment({ ...at(4, 0), calm: 10 });
    const early = moment(at(1, 0));
    expect(calm).toBeLessThan(early);
    expect(moment(at(8, 0))).toBeGreaterThan(early);
    expect(moment(at(1, 5))).toBeGreaterThan(early);
    expect(moment(at(1, 0), 20)).toBeGreaterThan(early);
    expect(moment({ ...at(5, 0), boss: {} })).toBeGreaterThan(0.8);
    expect(moment({ ...at(99, 99), boss: {} }, 1)).toBe(1);
  });
});
