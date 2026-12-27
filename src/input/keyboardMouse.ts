import { INPUT, PLAYER } from '../config/gameConfig.ts';
import type { PlayerCommand } from '../sim/simulation.ts';

/** Turns keyboard and mouse into player commands. The view angle survives a pause. */
export class KeyboardMouse {
  yaw = 0;
  pitch = 0;
  /** Largest turn of the head to either side of 0; null while free to turn around. */
  yawLimit: number | null = null;
  private readonly held = new Set<string>();
  private dragging = false;
  private readonly canvas: HTMLCanvasElement;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
  }

  /** Starts listening. The returned function removes every listener and releases the mouse. */
  activate(onPause: () => void): () => void {
    const abort = new AbortController();
    const { signal } = abort;
    let hadLock = false;

    window.addEventListener('keydown', (e) => {
      if (e.code === 'Escape' || e.code === 'KeyP') return onPause();
      if (e.metaKey || e.ctrlKey) return;
      // Tab would move the focus off the game.
      if (e.code === 'Space' || e.code === 'Tab') e.preventDefault();
      this.held.add(e.code);
    }, { signal });
    window.addEventListener('keyup', (e) => {
      // macOS drops keyup for keys released while Cmd is down.
      if (e.key === 'Meta') this.held.clear();
      this.held.delete(e.code);
    }, { signal });
    window.addEventListener('blur', onPause, { signal });
    document.addEventListener('visibilitychange', () => document.hidden && onPause(), { signal });
    document.addEventListener('pointerlockchange', () => {
      const locked = document.pointerLockElement === this.canvas;
      if (hadLock && !locked) onPause();
      hadLock = locked;
    }, { signal });

    this.canvas.addEventListener('mousedown', () => {
      this.dragging = true;
      this.requestLock();
    }, { signal });
    window.addEventListener('mouseup', () => (this.dragging = false), { signal });
    window.addEventListener('mousemove', (e) => {
      // Without pointer lock (some browsers refuse it), dragging still turns the view.
      if (document.pointerLockElement !== this.canvas && !this.dragging) return;
      this.yaw -= e.movementX * INPUT.mouseSensitivity;
      if (this.yawLimit !== null) this.yaw = Math.min(this.yawLimit, Math.max(-this.yawLimit, this.yaw));
      this.pitch -= e.movementY * INPUT.mouseSensitivity;
      this.pitch = Math.min(PLAYER.maxPitch, Math.max(-PLAYER.maxPitch, this.pitch));
    }, { signal });

    this.requestLock();
    return () => {
      abort.abort();
      this.held.clear();
      this.dragging = false;
      if (document.pointerLockElement === this.canvas) document.exitPointerLock();
    };
  }

  command(): PlayerCommand {
    const axis = (plus: string[], minus: string[]) => Number(this.any(plus)) - Number(this.any(minus));
    return {
      strafe: axis(['KeyD', 'ArrowRight'], ['KeyA', 'ArrowLeft']),
      forward: axis(['KeyW', 'ArrowUp'], ['KeyS', 'ArrowDown']),
      yaw: this.yaw,
      pitch: this.pitch,
      jump: this.held.has('Space'),
      sprint: this.any(['KeyQ', 'ShiftLeft', 'ShiftRight']),
      crouch: this.held.has('Tab'),
      use: this.held.has('KeyE'),
    };
  }

  private any(codes: readonly string[]): boolean {
    return codes.some((c) => this.held.has(c));
  }

  private requestLock(): void {
    if (document.pointerLockElement === this.canvas) return;
    // Refusal is normal right after Esc; the next click on the view tries again.
    Promise.resolve(this.canvas.requestPointerLock()).catch(() => {});
  }
}
