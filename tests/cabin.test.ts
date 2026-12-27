import { expect, test } from 'vitest';
import { CABIN_EYE, CABIN_FINISHES, CABIN_FIT, CABIN_SPECIAL, CABIN_WHEEL, DIALS } from '../src/config/cabin.ts';
import { CAR_MODEL_NAMES } from '../src/config/carModels.ts';
import { VEHICLE } from '../src/config/gameConfig.ts';
import { engineTurns } from '../src/render/dials.ts';

test('every piece of the cabin has one finish', () => {
  const special = new Set<number>(Object.values(CABIN_SPECIAL).flat());
  const listed = Object.values(CABIN_FINISHES).flatMap((f) => [...f.pieces] as number[]).filter((i) => !special.has(i));
  expect(new Set(listed).size).toBe(listed.length);
  for (const i of CABIN_WHEEL) expect(listed).toContain(i);
});

test('the driver sits on the left in every car', () => {
  for (const name of CAR_MODEL_NAMES) expect(CABIN_EYE[0] * CABIN_FIT[name].scale[0] + CABIN_FIT[name].offset[0]).toBeLessThan(-0.2);
});

test('the needles stay on their dials at any speed the car can reach', () => {
  const top = VEHICLE.maxSpeed * 3.6;
  expect(top).toBeLessThan(DIALS.topSpeed);
  for (let kmh = -30; kmh <= top; kmh++) {
    expect(engineTurns(kmh)).toBeGreaterThanOrEqual(DIALS.idleTurns);
    expect(engineTurns(kmh)).toBeLessThan(DIALS.redTurns);
  }
});
