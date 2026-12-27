import { ZOMBIE } from '../config/modes.ts';
import type { CollisionWorld } from './collision.ts';

const NONE = 65535;
const SIDE = Math.ceil((ZOMBIE.around * 2) / ZOMBIE.cell);

/** The way to the player from everywhere near them, found once for all who are looking (a flood from the player outwards). */
export class Wayfinder {
  private readonly world: CollisionWorld;
  /** What is known of each square of the map: 0 nothing yet, 1 free, 2 blocked. */
  private readonly known: Uint8Array;
  private readonly width: number;
  private readonly half: number;
  private readonly steps = new Uint16Array(SIDE * SIDE).fill(NONE);
  private readonly queue = new Int32Array(SIDE * SIDE);
  private reached = 0;
  private x0 = 0;
  private z0 = 0;

  constructor(world: CollisionWorld, halfSize: number) {
    this.world = world;
    this.half = halfSize;
    this.width = Math.ceil((halfSize * 2) / ZOMBIE.cell) + 1;
    this.known = new Uint8Array(this.width * this.width);
  }

  /** A car came or went here, so what was known no longer holds. */
  forget(x: number, z: number): void {
    const reach = Math.ceil(4 / ZOMBIE.cell);
    const [cx, cz] = [this.cell(x), this.cell(z)];
    for (let i = cx - reach; i <= cx + reach; i++) for (let j = cz - reach; j <= cz + reach; j++) {
      if (i >= 0 && j >= 0 && i < this.width && j < this.width) this.known[j * this.width + i] = 0;
    }
  }

  search(x: number, z: number): void {
    const { steps, queue } = this;
    this.x0 = this.cell(x) - (SIDE >> 1);
    this.z0 = this.cell(z) - (SIDE >> 1);
    steps.fill(NONE);
    const start = (SIDE >> 1) * SIDE + (SIDE >> 1);
    steps[start] = 0;
    queue[0] = start;
    let [head, tail] = [0, 1];
    while (head < tail) {
      const at = queue[head++]!;
      const next = steps[at]! + 1;
      const [i, j] = [at % SIDE, (at / SIDE) | 0];
      for (let n = 0; n < 4; n++) {
        const a = i + (n === 0 ? 1 : n === 1 ? -1 : 0);
        const b = j + (n === 2 ? 1 : n === 3 ? -1 : 0);
        if (a < 0 || b < 0 || a >= SIDE || b >= SIDE) continue;
        const to = b * SIDE + a;
        if (steps[to] !== NONE || !this.isFree(this.x0 + a, this.z0 + b)) continue;
        steps[to] = next;
        queue[tail++] = to;
      }
    }
    this.reached = tail;
  }

  /** Metres to walk from here to the player, or Infinity. */
  distance(x: number, z: number): number {
    const s = this.at(this.cell(x) - this.x0, this.cell(z) - this.z0);
    return s === NONE ? Infinity : s * ZOMBIE.cell;
  }

  /** Middle of the neighbouring square that is closest to the player, or null when there is no way. */
  next(x: number, z: number): readonly [x: number, z: number] | null {
    const [i, j] = [this.cell(x) - this.x0, this.cell(z) - this.z0];
    let best = this.at(i, j);
    let to: readonly [number, number] | null = null;
    for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) {
      const s = this.at(i + di, j + dj);
      // Not across a corner.
      if (s >= best || (di !== 0 && dj !== 0 && (this.at(i + di, j) === NONE || this.at(i, j + dj) === NONE))) continue;
      best = s;
      to = [this.middle(this.x0 + i + di), this.middle(this.z0 + j + dj)];
    }
    return to;
  }

  /** A square that the flood reached; `share` runs from 0 beside the player to 1 at the far end. */
  pick(share: number): readonly [x: number, z: number] {
    const at = this.queue[Math.min(this.reached - 1, Math.floor(share * this.reached))]!;
    return [this.middle(this.x0 + (at % SIDE)), this.middle(this.z0 + ((at / SIDE) | 0))];
  }

  private cell(v: number): number {
    return Math.floor((v + this.half) / ZOMBIE.cell);
  }

  private middle(c: number): number {
    return (c + 0.5) * ZOMBIE.cell - this.half;
  }

  private at(i: number, j: number): number {
    return i < 0 || j < 0 || i >= SIDE || j >= SIDE ? NONE : this.steps[j * SIDE + i]!;
  }

  private isFree(cx: number, cz: number): boolean {
    if (cx < 0 || cz < 0 || cx >= this.width || cz >= this.width) return false;
    const at = cz * this.width + cx;
    if (this.known[at] === 0) this.known[at] = this.world.isFree(this.middle(cx), this.middle(cz), ZOMBIE.radius) ? 1 : 2;
    return this.known[at] === 1;
  }
}
