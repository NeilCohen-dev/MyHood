import { CASH, SHOP, type Item, type ItemId } from '../config/economy.ts';
import { HEALTH } from '../config/health.ts';
import { GRENADE, GUN_IDS, GUNS, type GunId } from '../config/weapons.ts';
import type { GameMap } from '../map/types.ts';
import type { Arsenal } from './arsenal.ts';
import type { Health } from './health.ts';

export interface Offer {
  item: Item;
  price: number;
  /** Level an upgrade has now. */
  level: number;
  /** `full` means there is nothing to gain. */
  state: 'ok' | 'poor' | 'full';
}

const isGun = (id: ItemId): id is GunId => (GUN_IDS as readonly string[]).includes(id);

/** The player's money and what it buys. Decides every price itself; a client only names the item. */
export class Shop {
  cash: number = CASH.start;
  armour = 0;
  power = 0;
  /** Where customers stand; null when the map has no such shop. */
  readonly counter: readonly [x: number, z: number] | null;
  private readonly arsenal: Arsenal;
  private readonly health: Health;

  constructor(map: GameMap, arsenal: Arsenal, health: Health) {
    this.arsenal = arsenal;
    this.health = health;
    const front = map.shopfronts.find((s) => s.kind === SHOP.kind);
    this.counter = front ? [front.at[0] + Math.sin(front.yaw) * SHOP.counter, front.at[1] + Math.cos(front.yaw) * SHOP.counter] : null;
  }

  inReach(x: number, z: number): boolean {
    return this.counter !== null && Math.hypot(x - this.counter[0], z - this.counter[1]) < SHOP.reach;
  }

  offers(): Offer[] {
    return SHOP.items.map((item) => {
      const level = item.id === 'armour' ? this.armour : item.id === 'power' ? this.power : 0;
      const price = item.price * (1 + level);
      return { item, price, level, state: this.useless(item, level) ? 'full' : price > this.cash ? 'poor' : 'ok' };
    });
  }

  /** `number` counts from 1. Returns what was bought, or null. */
  buy(number: number): ItemId | null {
    const offer = this.offers()[number - 1];
    if (offer?.state !== 'ok') return null;
    const { id } = offer.item;
    this.cash -= offer.price;
    if (isGun(id)) this.arsenal.take({ gun: id, magazine: GUNS[id].magazine, reserve: GUNS[id].maxReserve });
    else if (id === 'ammo') this.arsenal.fill();
    else if (id === 'grenade') this.arsenal.addGrenades(1);
    else if (id === 'medkit') this.health.heal(HEALTH.full);
    else this[id]++;
    return id;
  }

  private useless({ id, steps }: Item, level: number): boolean {
    if (isGun(id)) return this.arsenal[GUNS[id].slot]?.gun === id;
    if (id === 'ammo') return this.arsenal.full;
    if (id === 'grenade') return this.arsenal.grenades >= GRENADE.carry;
    if (id === 'medkit') return this.health.value >= HEALTH.full;
    return level >= (steps ?? 0);
  }
}
