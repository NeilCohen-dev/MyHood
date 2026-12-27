import { BLAST_VIEW } from '../config/gameConfig.ts';
import { HURT_VIEW } from '../config/health.ts';
import { GUNS, type GunId } from '../config/weapons.ts';

/** How shots and explosions move the player's view. The recoil part also moves where the next bullet goes, because it is sent with the command. */
export class ViewKick {
  yaw = 0;
  pitch = 0;
  private recover = 8;
  private shake = 0;

  shot(gun: GunId, crouching: boolean): void {
    const { up, side, recover } = GUNS[gun].recoil;
    const hold = crouching ? 0.75 : 1;
    this.pitch += up * hold * (0.85 + Math.random() * 0.3);
    this.yaw += side * hold * (Math.random() * 2 - 1);
    this.recover = recover;
  }

  explosion(distance: number): void {
    this.shake = Math.max(this.shake, BLAST_VIEW.shake * Math.max(0, 1 - distance / BLAST_VIEW.reach) ** 2);
  }

  /** A blow to the body, given as a share of all health. */
  hurt(share: number): void {
    this.shake = Math.max(this.shake, HURT_VIEW.shake * Math.min(1, share));
  }

  step(dt: number): void {
    const keep = Math.exp(-this.recover * dt);
    this.yaw *= keep;
    this.pitch *= keep;
    this.shake *= Math.exp(-BLAST_VIEW.fade * dt);
  }

  /** Trembling after an explosion: only seen, never sent. */
  tremble(seconds: number): { yaw: number; pitch: number } {
    return { yaw: Math.sin(seconds * 71) * this.shake * 0.6, pitch: Math.sin(seconds * 97 + 1) * this.shake };
  }
}
