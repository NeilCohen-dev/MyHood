import { ROAD_WIDTH } from '../config/mapConfig.ts';
import { PALETTE } from '../config/palette.ts';
import { nearestRoadName } from '../map/geometry.ts';
import type { GameMap, Point } from '../map/types.ts';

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

  constructor(root: HTMLElement, map: GameMap) {
    this.map = map;
    this.plan = drawPlan(map);
    this.crosshair.className = 'crosshair';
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
    this.node.append(this.crosshair, this.speed, this.hint, this.street, minimap, credit);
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
