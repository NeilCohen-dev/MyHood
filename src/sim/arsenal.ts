import { COMBAT, GRENADE, GUNS, SLOTS, type GunId, type Slot, type WeaponId } from '../config/weapons.ts';

/** A gun a player owns and the rounds that go with it. */
export interface Carried {
  readonly gun: GunId;
  magazine: number;
  reserve: number;
}
/** `ready` includes the short wait between two shots. */
export type HandState = 'empty' | 'equipping' | 'ready' | 'reloading' | 'throwing';

export interface TriggerInput {
  fire: boolean;
  aim: boolean;
  reload: boolean;
  /** Slot asked for by number, or a step to the next (1) or previous (-1) one. */
  slot: Slot | null;
  cycle: number;
}
export type ArsenalEvent = { type: 'shot'; gun: GunId } | { type: 'dry' } | { type: 'reload'; gun: GunId } | { type: 'throw' } | { type: 'equip'; weapon: WeaponId };

/** What one player carries and what their hands are doing. Decides when a shot may happen, never where it goes. */
export class Arsenal {
  long: Carried | null = null;
  side: Carried | null = null;
  grenades = 0;
  active: Slot | null = null;
  state: HandState = 'empty';
  /** Seconds left of equipping, reloading or throwing. */
  timer = 0;
  /** 0 at the hip, 1 at the eye. */
  aim = 0;
  /** Extra spread left over from the last shots. */
  bloom = 0;
  private cooldown = 0;
  private fireHeld = false;
  private wish = 0;

  /** The gun in hand; null for grenades and empty hands. */
  get gun(): Carried | null {
    return this.active === 'long' ? this.long : this.active === 'side' ? this.side : null;
  }

  get weapon(): WeaponId | null {
    return this.active === 'grenade' ? 'grenade' : this.gun?.gun ?? null;
  }

  has(slot: Slot): boolean {
    return slot === 'grenade' ? this.grenades > 0 : this[slot] !== null;
  }

  step(input: TriggerInput, dt: number): ArsenalEvent[] {
    const events: ArsenalEvent[] = [];
    const pressed = input.fire && !this.fireHeld;
    this.fireHeld = input.fire;
    this.wish = pressed ? COMBAT.triggerBuffer : Math.max(0, this.wish - dt);
    this.cooldown -= dt;

    if (input.slot || input.cycle) this.choose(input, events);
    const gun = this.gun;
    const spec = gun && GUNS[gun.gun];
    const raise = spec && input.aim && (this.state === 'ready' || this.state === 'equipping') ? 1 : -1;
    this.aim = Math.min(1, Math.max(0, this.aim + (raise * dt) / (spec?.aim ?? 0.15)));
    if (spec) this.bloom = Math.max(0, this.bloom - (spec.spread.maxBloom / spec.spread.settle) * dt);

    if (this.timer > 0 && (this.timer -= dt) <= 0) this.finish(events);
    // Rounds that go in one by one can be interrupted by the next shot.
    if (this.state === 'reloading' && spec?.oneByOne && pressed && gun!.magazine > 0) this.become('ready', 0);
    if (this.state === 'ready' && this.active === 'grenade' && this.wish > 0) {
      this.wish = 0;
      this.become('throwing', GRENADE.throwDelay);
    }
    if (this.state === 'ready' && gun && spec) this.useGun(gun, input, pressed, events);
    // Idle time is not saved up for a burst.
    this.cooldown = Math.max(this.cooldown, input.fire ? -dt : 0);
    return events;
  }

  /** Whether R would do something now. */
  canReload(): boolean {
    const gun = this.gun;
    return this.state === 'ready' && !!gun && gun.reserve > 0 && gun.magazine < GUNS[gun.gun].magazine;
  }

  /** Half-angle of the cone the next bullet may land in. */
  spread(moving: number): number {
    const gun = this.gun;
    if (!gun) return 0;
    const { hip, aim, moving: walk, bloom: _ } = GUNS[gun.gun].spread;
    return hip + (aim - hip) * this.aim + walk * moving * (1 - this.aim * 0.7) + this.bloom * (1 - this.aim * 0.5);
  }

  /** Takes a gun in hand and returns the one it replaces. */
  take(gun: Carried): Carried | null {
    const slot = GUNS[gun.gun].slot;
    const old = this[slot];
    this[slot] = gun;
    this.equip(slot);
    return old;
  }

  /** Adds spare rounds; returns how many fitted. */
  addRounds(gun: GunId, rounds: number): number {
    const mine = this[GUNS[gun].slot];
    if (mine?.gun !== gun) return 0;
    const fits = Math.min(rounds, GUNS[gun].maxReserve - mine.reserve);
    mine.reserve += fits;
    return fits;
  }

  addGrenades(count: number): number {
    const fits = Math.min(count, GRENADE.carry - this.grenades);
    this.grenades += fits;
    if (fits > 0 && this.active === null) this.equip('grenade');
    return fits;
  }

  /** Fills every gun and its spare rounds. */
  fill(): void {
    for (const gun of [this.long, this.side]) {
      if (!gun) continue;
      const { magazine, maxReserve } = GUNS[gun.gun];
      gun.reserve = maxReserve;
      gun.magazine = magazine;
    }
  }

  /** Whether a fill would add anything. */
  get full(): boolean {
    return [this.long, this.side].every((g) => !g || (g.reserve >= GUNS[g.gun].maxReserve && g.magazine >= GUNS[g.gun].magazine));
  }

  /** The hand is needed for something else: a reload under way is broken off. */
  interrupt(): void {
    this.wish = 0;
    if (this.state === 'reloading') this.become('ready', 0);
  }

  /** Hands on the steering wheel: whatever was going on stops, and the weapon has to be drawn again. */
  putAway(): void {
    this.aim = this.bloom = this.wish = 0;
    if (this.active) this.equip(this.active);
  }

  private choose({ slot, cycle }: TriggerInput, events: ArsenalEvent[]): void {
    let wanted = slot;
    if (!wanted) {
      const mine = SLOTS.filter((s) => this.has(s));
      const at = this.active ? mine.indexOf(this.active) : -1;
      wanted = mine.length ? mine[(at + Math.sign(cycle) + mine.length) % mine.length]! : null;
    }
    // A grenade whose pin is out is thrown first.
    if (!wanted || wanted === this.active || !this.has(wanted) || this.state === 'throwing') return;
    this.equip(wanted);
    events.push({ type: 'equip', weapon: this.weapon! });
  }

  private equip(slot: Slot): void {
    this.active = slot;
    this.aim = this.bloom = 0;
    this.become('equipping', slot === 'grenade' ? GRENADE.equip : GUNS[this[slot]!.gun].equip);
  }

  private become(state: HandState, seconds: number): void {
    this.state = state;
    this.timer = seconds;
  }

  private useGun(gun: Carried, input: TriggerInput, pressed: boolean, events: ArsenalEvent[]): void {
    const spec = GUNS[gun.gun];
    const wantsShot = spec.automatic ? input.fire : this.wish > 0;
    if (wantsShot && this.cooldown <= 0 && gun.magazine > 0) {
      gun.magazine--;
      this.wish = 0;
      this.cooldown += 60 / spec.rate;
      events.push({ type: 'shot', gun: gun.gun });
      this.bloom = Math.min(spec.spread.maxBloom, this.bloom + spec.spread.bloom);
      return;
    }
    if (pressed && gun.magazine === 0) events.push({ type: 'dry' });
    if ((input.reload || (pressed && gun.magazine === 0)) && this.canReload()) {
      this.become('reloading', spec.reload);
      events.push({ type: 'reload', gun: gun.gun });
    }
  }

  /** The timer ran out. */
  private finish(events: ArsenalEvent[]): void {
    const was = this.state;
    this.become('ready', 0);
    if (was === 'throwing') {
      this.grenades--;
      events.push({ type: 'throw' });
      const next = SLOTS.find((s) => s !== 'grenade' && this.has(s));
      if (this.grenades > 0) this.equip('grenade');
      else if (next) this.equip(next);
      else [this.active, this.state] = [null, 'empty'];
    }
    const gun = this.gun;
    if (was !== 'reloading' || !gun) return;
    const spec = GUNS[gun.gun];
    const rounds = Math.min(spec.oneByOne ? 1 : spec.magazine, spec.magazine - gun.magazine, gun.reserve);
    gun.magazine += rounds;
    gun.reserve -= rounds;
    if (!spec.oneByOne || !this.canReload()) return;
    this.become('reloading', spec.reload);
    events.push({ type: 'reload', gun: gun.gun });
  }
}
