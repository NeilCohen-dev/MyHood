import { describe, expect, it } from 'vitest';
import { ViewKick } from '../src/app/viewKick.ts';
import { BLAST_VIEW } from '../src/config/gameConfig.ts';
import { GUN_IDS } from '../src/config/weapons.ts';

const after = (kick: ViewKick, seconds: number, rate: number) => {
  for (let i = 0; i < seconds * rate; i++) kick.step(1 / rate);
  return kick;
};

describe('view kick', () => {
  it('lifts the view with every gun and lets it sink back', () => {
    for (const gun of GUN_IDS) {
      const kick = new ViewKick();
      kick.shot(gun, false);
      expect(kick.pitch).toBeGreaterThan(0);
      expect(Math.abs(after(kick, 3, 60).pitch)).toBeLessThan(1e-3);
    }
  });

  it('recovers the same at any frame rate', () => {
    const [slow, fast] = [new ViewKick(), new ViewKick()];
    slow.shot('m16', false);
    fast.shot('m16', false);
    fast.pitch = slow.pitch;
    expect(after(slow, 0.2, 30).pitch).toBeCloseTo(after(fast, 0.2, 240).pitch, 6);
  });

  it('shakes near an explosion and not beyond its reach', () => {
    const [near, far] = [new ViewKick(), new ViewKick()];
    near.explosion(2);
    far.explosion(BLAST_VIEW.reach + 1);
    const largest = (k: ViewKick) => Math.max(...Array.from({ length: 50 }, (_, i) => Math.abs(k.tremble(i / 50).pitch)));
    expect(largest(near)).toBeGreaterThan(0);
    expect(largest(far)).toBe(0);
  });
});
