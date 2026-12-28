import type { GunId } from './weapons.ts';

/** Money for each thing that is done; kills are multiplied by what the zombie is worth. */
export const CASH = { start: 0, kill: 50, head: 25, knife: 30, wave: 100, moreByWave: 50, early: 100 } as const;

export type ItemId = GunId | 'ammo' | 'grenade' | 'medkit' | 'armour' | 'power';
export interface Item {
  id: ItemId;
  name: string;
  line: string;
  /** Upgrades cost this much more with every step, up to `steps`. */
  price: number;
  steps?: number;
}

export const SHOP = {
  /** The one shop on the map that sells, and only while there are zombies: the kiosk. */
  kind: 'kiosk',
  /** Metres in front of its wall where a customer stands, and how far from there it still sells. */
  counter: 1.4,
  reach: 3,
  /** In the order of the number keys 1 to 9 and 0. */
  items: [
    { id: 'uzi', name: 'Uzi', line: 'Light and quick', price: 500 },
    { id: 'shotgun', name: 'Shotgun', line: 'Best up close', price: 750 },
    { id: 'tavor', name: 'Tavor', line: 'Fast and steady', price: 1200 },
    { id: 'm16', name: 'M16', line: 'Strong at any distance', price: 1400 },
    { id: 'sniper', name: 'Sniper Rifle', line: 'One shot, one zombie', price: 1800 },
    { id: 'ammo', name: 'Ammo', line: 'Fills every gun you carry', price: 250 },
    { id: 'grenade', name: 'Grenade', line: 'One more to throw', price: 150 },
    { id: 'medkit', name: 'First aid', line: 'Back to 100% health', price: 300 },
    { id: 'armour', name: 'Body armour', line: '15% less damage per level', price: 800, steps: 4 },
    { id: 'power', name: 'Hollow points', line: '20% more bullet damage per level', price: 1000, steps: 5 },
  ] satisfies Item[] as readonly Item[],
  /** What one level of the upgrades does. */
  armour: 0.15,
  power: 0.2,
} as const;
