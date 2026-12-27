import { VIEW } from '../config/gameConfig.ts';
import { ROAD_WIDTH } from '../config/mapConfig.ts';
import { PALETTE } from '../config/palette.ts';
import { GUNS, nameOf, SLOTS } from '../config/weapons.ts';
import { nearestRoadName } from '../map/geometry.ts';
import type { GameMap, Point } from '../map/types.ts';
import type { Simulation } from '../sim/simulation.ts';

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
  private readonly hint = document.createElement('div');
  private readonly crosshair = document.createElement('div');
  private readonly scope = document.createElement('div');
  private readonly take = document.createElement('div');
  private readonly ammo = document.createElement('div');
  private readonly rounds = document.createElement('b');
  private readonly spare = document.createElement('span');
  private readonly weapon = document.createElement('small');
  private readonly carried = document.createElement('small');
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
    this.node.append(this.scope, this.crosshair, this.ammo, this.speed, this.hint, this.take, this.street, minimap, credit);
    root.append(this.node);
  }

  /** `speed` is metres per second, or null on foot. `canUse` tells whether E would open a car door now. */
  update(x: number, z: number, yaw: number, speed: number | null, canUse: boolean): void {
    setText(this.speed, speed === null ? '' : `${Math.round(Math.abs(speed) * 3.6)} קמ״ש${speed < -0.1 ? ' · אחורה' : ''}`);
    setText(this.hint, !canUse ? '' : speed === null ? 'E · כניסה לרכב' : 'E · יציאה מהרכב');
    this.crosshair.hidden = speed !== null;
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
    const walking = sim.driving === null;
    this.spots = sim.pickups;
    this.ammo.hidden = weapon === null || !walking;
    if (weapon) {
      setText(this.weapon, state === 'reloading' ? 'טוען…' : nameOf(weapon));
      setText(this.rounds, String(gun ? gun.magazine : arsenal.grenades));
      setText(this.spare, gun ? ` / ${gun.reserve}` : '');
      this.ammo.classList.toggle('low', !!gun && gun.magazine <= GUNS[gun.gun].magazine * 0.2);
      // Each entry is set apart, or a Latin name such as M16 would pull the numbers around it out of order.
      const others = SLOTS.flatMap((slot, i) => (slot === arsenal.active || !arsenal.has(slot) ? [] : [`\u2067${i + 1} ${slot === 'grenade' ? `${nameOf('grenade')} ×${arsenal.grenades}` : nameOf(arsenal[slot]!.gun)}\u2069`]));
      setText(this.carried, others.join(' · '));
    }
    const scoped = walking && !!gun && !!GUNS[gun.gun].scope && aim > 0.75;
    this.scope.hidden = !scoped;
    // With the sights at the eye they take the place of the crosshair.
    this.crosshair.hidden = !walking || (!!gun && aim > 0.6);
    const gap = gun ? (Math.tan(sim.spread()) / Math.tan((VIEW.fov * Math.PI) / 360)) * (window.innerHeight / 2) : 0;
    this.crosshair.classList.toggle('armed', !!gun);
    this.crosshair.style.setProperty('--gap', `${Math.round(gap + 3)}px`);

    const found = walking ? sim.pickupInReach() : null;
    const name = found && nameOf(found.pickup.weapon);
    const old = found && found.pickup.weapon !== 'grenade' ? arsenal[GUNS[found.pickup.weapon].slot] : null;
    setText(this.take, !found ? '' : !found.room ? `${name} · אין מקום לעוד` : old && old.gun !== found.pickup.weapon ? `R · החלפת ${nameOf(old.gun)} ב${name}` : old ? `R · תחמושת ל${name}` : `R · איסוף ${name}`);
  }

  dispose(): void {
    this.node.remove();
  }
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
