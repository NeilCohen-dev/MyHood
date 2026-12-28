import { SHOP, type ItemId } from '../config/economy.ts';
import { CAR_HEALTH, VIEW } from '../config/gameConfig.ts';
import { HEALTH, HURT_VIEW } from '../config/health.ts';
import { ROAD_WIDTH } from '../config/mapConfig.ts';
import { PALETTE } from '../config/palette.ts';
import { GUNS, nameOf, SLOTS } from '../config/weapons.ts';
import { nearestRoadName } from '../map/geometry.ts';
import type { GameMap, Point } from '../map/types.ts';
import type { CarState } from '../sim/vehicle.ts';
import { canLeave, type Simulation } from '../sim/simulation.ts';
import type { Supply } from '../sim/supplies.ts';
import { ShopPanel } from './shopPanel.ts';

const SIZE = 360; // canvas pixels, drawn at half size for sharp screens
const METRES_SHOWN = 170;
const css = (color: number) => `#${color.toString(16).padStart(6, '0')}`;

/** Crosshair, current street, minimap (north up) and the map credit. */
export class Hud {
  private readonly node = document.createElement('div');
  private readonly street = document.createElement('div');
  private readonly context: CanvasRenderingContext2D;
  private readonly plan: HTMLCanvasElement;
  private readonly map: GameMap;
  private frame = 0;
  private readonly speed = document.createElement('div');
  private readonly pace = document.createElement('span');
  private readonly engine = document.createElement('i');
  private readonly cash = document.createElement('b');
  private shownCash = 0;
  private readonly double = document.createElement('div');
  private readonly boss = document.createElement('div');
  private readonly bossBar = document.createElement('i');
  private shop: ShopPanel | null = null;
  private supplies: readonly Supply[] = [];
  private counter: readonly [number, number] | null = null;
  private readonly hint = document.createElement('div');
  private readonly crosshair = document.createElement('div');
  private readonly scope = document.createElement('div');
  private readonly take = document.createElement('div');
  private readonly ammo = document.createElement('div');
  private readonly rounds = document.createElement('b');
  private readonly spare = document.createElement('span');
  private readonly weapon = document.createElement('small');
  private readonly carried = document.createElement('small');
  private readonly health = document.createElement('div');
  private readonly percent = document.createElement('b');
  private readonly bar = document.createElement('i');
  /** Red edges: `wound` stays while little is left, `flash` fades after each blow. */
  private readonly wound = document.createElement('div');
  private readonly flash = document.createElement('div');
  private readonly dark = document.createElement('div');
  /** Arcs that point at where the last blows came from, used in turn. */
  private readonly marks = Array.from({ length: HURT_VIEW.marks }, () => ({ node: document.createElement('div'), bearing: 0 }));
  private nextMark = 0;
  /** Flashes around the crosshair when a shot went home. */
  private readonly hitmark = document.createElement('div');
  private readonly horde = document.createElement('div');
  private readonly waveLine = document.createElement('b');
  private readonly leftLine = document.createElement('span');
  private readonly scoreLine = document.createElement('small');
  private readonly banner = document.createElement('div');
  private readonly headshot = document.createElement('div');
  private zombies: readonly { x: number; z: number; deadFor: number; size: number }[] = [];
  private spots: readonly { x: number; z: number; away: number }[] = [];

  constructor(root: HTMLElement, map: GameMap) {
    this.map = map;
    this.plan = drawPlan(map);
    this.crosshair.className = 'crosshair';
    this.crosshair.append(...['up', 'down', 'left', 'right'].map((side) => Object.assign(document.createElement('i'), { className: side })));
    this.scope.className = 'scope';
    this.scope.hidden = true;
    this.take.className = 'hint take';
    this.ammo.className = 'ammo';
    const count = document.createElement('div');
    count.append(this.rounds, this.spare);
    this.ammo.append(this.weapon, count, this.carried);
    this.health.className = 'health';
    const track = document.createElement('div');
    track.append(this.bar);
    this.health.append(Object.assign(document.createElement('span'), { textContent: 'HEALTH' }), this.percent, track);
    this.wound.className = this.flash.className = 'wound';
    this.dark.className = 'dark';
    for (const { node } of this.marks) node.className = 'mark';
    this.hitmark.className = 'hitmark';
    this.hitmark.append(...[45, 135, 225, 315].map((turn) => { const line = document.createElement('i'); line.style.rotate = `${turn}deg`; return line; }));
    this.horde.className = 'horde';
    this.horde.hidden = true;
    this.horde.append(this.waveLine, this.leftLine, this.scoreLine, this.cash);
    this.cash.className = 'cash';
    this.double.className = 'power';
    this.boss.className = 'boss';
    this.boss.hidden = true;
    const wounds = document.createElement('div');
    wounds.append(this.bossBar);
    this.boss.append('THE BOSS', wounds);
    this.speed.append(this.pace, this.engine);
    this.banner.className = 'banner';
    this.headshot.className = 'headshot';
    this.headshot.textContent = 'HEADSHOT';
    this.speed.className = 'speed';
    this.hint.className = 'hint';
    this.street.className = 'street';
    const minimap = document.createElement('canvas');
    minimap.className = 'minimap';
    minimap.width = minimap.height = SIZE;
    this.context = minimap.getContext('2d')!;
    const credit = document.createElement('div');
    credit.className = 'credit';
    credit.textContent = map.attribution;
    credit.hidden = !map.attribution;
    this.node.append(this.dark, this.wound, this.flash, ...this.marks.map((m) => m.node), this.scope, this.crosshair, this.hitmark, this.horde, this.boss, this.banner, this.headshot, this.double, this.ammo, this.speed, this.hint, this.take, this.health, this.street, minimap, credit);
    root.append(this.node);
  }

  /** `car` is the one the player drives, or null on foot. `canUse` tells whether E would open a car door now. */
  update(x: number, z: number, yaw: number, car: CarState | null, canUse: boolean): void {
    this.speed.hidden = !car;
    if (car) {
      setText(this.pace, `${Math.round(Math.abs(car.speed) * 3.6)} km/h${car.speed < -0.1 ? ' · R' : ''}`);
      this.engine.style.width = `${car.health}%`;
      this.speed.classList.toggle('low', car.health < CAR_HEALTH.limps);
      this.speed.classList.toggle('half', car.health >= CAR_HEALTH.limps && car.health < CAR_HEALTH.smokes);
    }
    setText(this.hint, !canUse ? '' : !car ? 'E · Get in' : !canLeave(car) ? '' : car.fire === null ? 'E · Get out' : 'E · JUMP OUT');
    this.crosshair.hidden = car !== null;
    if (this.frame++ % 12 === 0) this.street.textContent = nearestRoadName(x, z, this.map.roads, 25) ?? '';
    const c = this.context;
    const scale = SIZE / METRES_SHOWN;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.fillStyle = css(PALETTE.plan.ground);
    c.fillRect(0, 0, SIZE, SIZE);
    c.setTransform(scale, 0, 0, scale, SIZE / 2 - x * scale, SIZE / 2 - z * scale);
    c.drawImage(this.plan, -this.map.halfSize, -this.map.halfSize, this.map.halfSize * 2, this.map.halfSize * 2);
    // Weapons waiting to be picked up.
    c.beginPath();
    for (const p of this.spots) {
      if (p.away > 0 || Math.abs(p.x - x) > METRES_SHOWN || Math.abs(p.z - z) > METRES_SHOWN) continue;
      c.moveTo(p.x + 2.6, p.z);
      c.arc(p.x, p.z, 2.6, 0, Math.PI * 2);
    }
    c.fillStyle = '#f2b632';
    c.fill();
    c.lineWidth = 0.9;
    c.strokeStyle = '#1c1c1c';
    c.stroke();
    if (this.counter) {
      c.fillStyle = '#7fd06a';
      c.fillRect(this.counter[0] - 3.4, this.counter[1] - 3.4, 6.8, 6.8);
      c.strokeRect(this.counter[0] - 3.4, this.counter[1] - 3.4, 6.8, 6.8);
    }
    for (const s of this.supplies) {
      if (s.away > 0) continue;
      // First aid is a white cross on green; bonuses are blue.
      c.fillStyle = s.kind === 'medkit' ? '#1f8a4c' : '#4bb4ff';
      c.fillRect(s.x - 2.8, s.z - 2.8, 5.6, 5.6);
      c.fillStyle = '#fff';
      c.fillRect(s.x - 1.9, s.z - 0.6, 3.8, 1.2);
      c.fillRect(s.x - 0.6, s.z - 1.9, 1.2, 3.8);
    }
    c.beginPath();
    for (const { x: zx, z: zz, deadFor, size } of this.zombies) {
      if (deadFor > 0) continue;
      const r = size > 1.3 ? 4 : 2;
      c.moveTo(zx + r, zz);
      c.arc(zx, zz, r, 0, Math.PI * 2);
    }
    c.fillStyle = '#e3261b';
    c.fill();
    c.stroke();
    c.setTransform(1, 0, 0, 1, SIZE / 2, SIZE / 2);
    c.rotate(-yaw);
    c.beginPath();
    c.moveTo(0, -17);
    c.lineTo(12, 13);
    c.lineTo(0, 6);
    c.lineTo(-12, 13);
    c.closePath();
    c.fillStyle = '#d92f2f';
    c.fill();
    c.lineWidth = 3;
    c.strokeStyle = '#fff';
    c.stroke();
  }

  /** Rounds, crosshair, telescopic sight and what R would pick up. */
  updateWeapon(sim: Simulation): void {
    const { arsenal } = sim;
    const { gun, weapon, state, aim } = arsenal;
    const walking = sim.driving === null && !sim.health.dead;
    this.spots = sim.pickups;
    this.ammo.hidden = weapon === null || !walking;
    if (weapon) {
      setText(this.weapon, state === 'reloading' ? 'Reloading…' : nameOf(weapon));
      setText(this.rounds, String(gun ? gun.magazine : arsenal.grenades));
      setText(this.spare, gun ? ` / ${gun.reserve}` : '');
      this.ammo.classList.toggle('low', !!gun && gun.magazine <= GUNS[gun.gun].magazine * 0.2);
      const others = SLOTS.flatMap((slot, i) => (slot === arsenal.active || !arsenal.has(slot) ? [] : [`${i + 1} ${slot === 'grenade' ? `${nameOf('grenade')} ×${arsenal.grenades}` : nameOf(arsenal[slot]!.gun)}`]));
      setText(this.carried, others.join(' · '));
    }
    const scoped = walking && !!gun && !!GUNS[gun.gun].scope && aim > 0.75;
    this.scope.hidden = !scoped;
    // With the sights at the eye they take the place of the crosshair.
    this.crosshair.hidden = !walking || (!!gun && aim > 0.6 && sim.closeness() === 1);
    const zoom = gun ? GUNS[gun.gun].zoom ** aim : 1;
    const gap = gun ? (Math.tan(sim.spread()) / Math.tan((VIEW.fov * Math.PI) / 360)) * zoom * (window.innerHeight / 2) : 0;
    this.crosshair.classList.toggle('armed', !!gun);
    this.crosshair.style.setProperty('--gap', `${Math.round(gap + 3)}px`);

    const found = walking ? sim.pickupInReach() : null;
    const name = found && nameOf(found.pickup.weapon);
    const old = found && found.pickup.weapon !== 'grenade' ? arsenal[GUNS[found.pickup.weapon].slot] : null;
    const spent = !!gun && gun.magazine + gun.reserve === 0;
    setText(this.take, !found ? (walking && spent ? 'X · Knife' : '') : !found.room ? `${name} · Full` : old && old.gun !== found.pickup.weapon ? `R · Swap ${nameOf(old.gun)} for ${name}` : old ? `R · ${name} ammo` : `R · Pick up ${name}`);
  }

  /** Wave, who is left, the score, money and the shop. */
  updateHorde(sim: Simulation, shopping: boolean): void {
    const { horde, shop } = sim;
    this.supplies = sim.supplies;
    this.horde.hidden = !horde;
    if (!horde || !shop) return;
    this.counter = shop.counter;
    if (!this.shop) {
      this.shop = new ShopPanel(this.map.shopfronts.find((s) => s.kind === SHOP.kind)?.text ?? 'Shop', shop);
      this.node.append(this.shop.node);
    }
    this.shop.update(shop, shopping);
    if (shop.cash !== this.shownCash || !this.cash.textContent) {
      setText(this.cash, `$${shop.cash.toLocaleString('en')}`);
      if (shop.cash > this.shownCash) this.cash.animate([{ transform: 'scale(1.35)', color: '#fff' }, { transform: 'none' }], { duration: 260, easing: 'ease-out' });
      this.shownCash = shop.cash;
    }
    if (sim.shopInReach()) setText(this.hint, shopping ? '' : 'B · Shop');
    setText(this.double, sim.double > 0 ? `DOUBLE DAMAGE ${Math.ceil(sim.double)}` : '');
    this.double.classList.toggle('ending', sim.double < 5);
    const { boss } = horde;
    this.boss.hidden = !boss;
    if (boss) this.bossBar.style.width = `${(boss.health / boss.fullHealth) * 100}%`;
    this.zombies = horde.zombies;
    setText(this.waveLine, horde.wave ? `WAVE ${horde.wave}` : 'GET READY');
    setText(this.leftLine, horde.calm > 0 ? `Next wave in ${Math.ceil(horde.calm)}${horde.wave ? ' · N to start' : ''}` : `${horde.left} left`);
    setText(this.scoreLine, `${horde.score.toLocaleString('en')} pts · ${horde.kills} ${horde.kills === 1 ? 'kill' : 'kills'}`);
  }

  bought(item: ItemId): void {
    this.shop?.bought(SHOP.items.findIndex((i) => i.id === item));
  }

  /** Big words across the screen that go away by themselves. */
  announce(title: string, line: string): void {
    const small = document.createElement('small');
    small.textContent = line;
    this.banner.replaceChildren(title, small);
    for (const old of this.banner.getAnimations()) old.cancel();
    this.banner.animate([
      { opacity: 0, transform: 'scale(1.5)', letterSpacing: '0.5em', offset: 0 }, { opacity: 1, transform: 'scale(1)', letterSpacing: '0.12em', offset: 0.12, easing: 'linear' },
      { opacity: 1, transform: 'scale(0.98)', letterSpacing: '0.14em', offset: 0.75 }, { opacity: 0, transform: 'scale(0.96)', letterSpacing: '0.2em', offset: 1 },
    ], { duration: 3600, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' });
  }

  /** A shot that met somebody. */
  hit(head: boolean, killed: boolean): void {
    this.hitmark.classList.toggle('killed', killed);
    this.hitmark.classList.toggle('head', head);
    fade(this.hitmark, 1, killed ? 0.45 : 0.25);
    if (!head) return;
    for (const old of this.headshot.getAnimations()) old.cancel();
    this.headshot.animate([
      { opacity: 0, transform: 'scale(1.9)', offset: 0 }, { opacity: 1, transform: 'scale(1)', offset: 0.1 },
      { opacity: 1, transform: 'scale(1)', offset: 0.65 }, { opacity: 0, transform: 'translateY(-14px)', offset: 1 },
    ], { duration: 1300, easing: 'ease-out' });
  }

  /** How much is left, and how far gone a dying player is (0 to 1). */
  updateHealth(sim: Simulation, dying: number): void {
    const { value } = sim.health;
    // Rounded up, so nobody alive reads 0%.
    setText(this.percent, `${Math.ceil(value)}%`);
    this.bar.style.width = `${value}%`;
    this.health.classList.toggle('low', value <= HEALTH.low);
    this.health.classList.toggle('half', value > HEALTH.low && value <= HEALTH.full * 0.6);
    this.wound.style.opacity = String(Math.max(0, 1 - value / HEALTH.low) * 0.6);
    this.dark.style.opacity = String(dying * HURT_VIEW.dark);
    for (const m of this.marks) m.node.style.rotate = `${m.bearing + sim.player.yaw}rad`;
  }

  /** Red edges, and an arc towards the place it came from. */
  hurt(amount: number, from: readonly [number, number, number] | null, player: { x: number; z: number }): void {
    fade(this.flash, Math.min(1, 0.35 + amount / 50), HURT_VIEW.flashSeconds);
    if (!from) return;
    const mark = this.marks[this.nextMark++ % this.marks.length]!;
    mark.bearing = Math.atan2(from[0] - player.x, player.z - from[2]);
    fade(mark.node, 1, HURT_VIEW.markSeconds);
  }

  dispose(): void {
    this.node.remove();
  }
}

/** Shows something at once and lets it fade; a new blow starts over. */
function fade(node: HTMLElement, opacity: number, seconds: number): void {
  for (const old of node.getAnimations()) old.cancel();
  node.animate([{ opacity }, { opacity: 0 }], { duration: seconds * 1000, easing: 'ease-in' });
}

/** Touching the page only when the words change keeps the browser from laying it out every frame. */
function setText(node: HTMLElement, text: string): void {
  if (node.textContent !== text) node.textContent = text;
}

/** The whole map drawn once; the minimap then only moves this picture. */
function drawPlan(map: GameMap): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = Math.min(2048, map.halfSize * 4);
  const c = canvas.getContext('2d')!;
  const scale = canvas.width / (map.halfSize * 2);
  c.setTransform(scale, 0, 0, scale, canvas.width / 2, canvas.height / 2);
  c.lineCap = c.lineJoin = 'round';
  const trace = (points: readonly Point[]) => {
    c.beginPath();
    for (const [x, z] of points) c.lineTo(x, z);
  };
  for (const area of map.areas) {
    trace(area.polygon);
    c.fillStyle = css(PALETTE.plan.area[area.kind]);
    c.fill();
  }
  for (const road of map.roads) {
    trace(road.points);
    c.lineWidth = ROAD_WIDTH[road.kind];
    c.strokeStyle = road.kind === 'path' ? css(PALETTE.plan.path) : '#ffffff';
    c.stroke();
  }
  for (const building of map.buildings) {
    trace(building.footprint);
    c.fillStyle = css(PALETTE.plan.building);
    c.fill();
  }
  // Everything past the boundary is out of reach.
  c.beginPath();
  c.rect(-map.halfSize, -map.halfSize, map.halfSize * 2, map.halfSize * 2);
  for (const [i, [x, z]] of map.boundary.entries()) i ? c.lineTo(x, z) : c.moveTo(x, z);
  c.closePath();
  c.fillStyle = 'rgb(20 26 34 / 0.55)';
  c.fill('evenodd');
  return canvas;
}
