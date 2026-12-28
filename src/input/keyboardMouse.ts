import { INPUT, PLAYER } from '../config/gameConfig.ts';
import type { PlayerCommand } from '../sim/simulation.ts';

/** Keys that take a slot in hand, in the order of SLOTS. */
const SLOT_KEYS = [['Digit1'], ['Digit2'], ['Digit3', 'KeyG']];

/** Keys that buy while the shop is open, in the order of its list. */
const BUY_KEYS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 0].map((n) => `Digit${n}`);

/** Turns keyboard and mouse into player commands. The view angle survives a pause. */
export class KeyboardMouse {
  yaw = 0;
  pitch = 0;
  /** Largest turn of the head to either side of 0; null while free to turn around. */
  yawLimit: number | null = null;
  /** Magnification of the view; the mouse turns it that much slower. */
  zoom = 1;
  /** Switched by V. */
  firstPerson = false;
  /** Switched by T: the torch at night. */
  torch = true;
  /** Switched by B; the numbers then buy instead of changing weapons. The session closes it away from the shop. */
  shopping = false;
  private readonly held = new Set<string>();
  /** Pressed since the last command, so a click shorter than one tick is not lost. */
  private readonly tapped = new Set<string>();
  private cycle = 0;
  private wheelAt = 0;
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
      if (e.code === 'KeyV' && !e.repeat) this.firstPerson = !this.firstPerson;
      if (e.code === 'KeyT' && !e.repeat) this.torch = !this.torch;
      if (e.code === 'KeyB' && !e.repeat) this.shopping = !this.shopping;
      if (!e.repeat) this.press(e.code);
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

    this.canvas.addEventListener('mousedown', (e) => {
      this.dragging = true;
      // The click that catches the mouse does not fire.
      if (document.pointerLockElement === this.canvas) this.press(`Mouse${e.button}`);
      else this.requestLock();
    }, { signal });
    window.addEventListener('mouseup', (e) => {
      this.dragging = false;
      this.held.delete(`Mouse${e.button}`);
    }, { signal });
    this.canvas.addEventListener('contextmenu', (e) => e.preventDefault(), { signal });
    this.canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      // One flick of a trackpad sends dozens of these.
      if (Math.abs(e.deltaY) < 4 || e.timeStamp - this.wheelAt < INPUT.wheelPause) return;
      this.wheelAt = e.timeStamp;
      this.cycle = Math.sign(e.deltaY);
    }, { signal, passive: false });
    window.addEventListener('mousemove', (e) => {
      // Without pointer lock (some browsers refuse it), dragging still turns the view.
      if (document.pointerLockElement !== this.canvas && !this.dragging) return;
      this.yaw -= (e.movementX * INPUT.mouseSensitivity) / this.zoom;
      if (this.yawLimit !== null) this.yaw = Math.min(this.yawLimit, Math.max(-this.yawLimit, this.yaw));
      this.pitch -= (e.movementY * INPUT.mouseSensitivity) / this.zoom;
      this.pitch = Math.min(PLAYER.maxPitch, Math.max(-PLAYER.maxPitch, this.pitch));
    }, { signal });

    this.requestLock();
    return () => {
      abort.abort();
      this.held.clear();
      this.tapped.clear();
      this.cycle = 0;
      this.dragging = false;
      if (document.pointerLockElement === this.canvas) document.exitPointerLock();
    };
  }

  /** What the player asks for in the next tick. */
  command(): PlayerCommand {
    const axis = (plus: string[], minus: string[]) => Number(this.any(plus)) - Number(this.any(minus));
    const buy = this.shopping ? BUY_KEYS.findIndex((k) => this.tapped.has(k)) + 1 : 0;
    const slot = this.shopping ? 0 : SLOT_KEYS.findIndex((keys) => keys.some((k) => this.tapped.has(k))) + 1;
    const command = {
      strafe: axis(['KeyD', 'ArrowRight'], ['KeyA', 'ArrowLeft']),
      forward: axis(['KeyW', 'ArrowUp'], ['KeyS', 'ArrowDown']),
      yaw: this.yaw,
      pitch: this.pitch,
      jump: this.held.has('Space'),
      sprint: this.any(['KeyQ', 'ShiftLeft', 'ShiftRight']),
      crouch: this.held.has('Tab'),
      use: this.any(['KeyE']),
      fire: this.any(['Mouse0', 'KeyF']),
      aim: this.any(['Mouse2', 'KeyC']),
      take: this.any(['KeyR']),
      slot,
      cycle: this.cycle,
      firstPerson: this.firstPerson,
      melee: this.any(['KeyX', 'Mouse1']),
      buy,
      ready: this.any(['KeyN']),
    };
    this.tapped.clear();
    this.cycle = 0;
    return command;
  }

  private press(code: string): void {
    this.held.add(code);
    this.tapped.add(code);
  }

  private any(codes: readonly string[]): boolean {
    return codes.some((c) => this.held.has(c) || this.tapped.has(c));
  }

  private requestLock(): void {
    if (document.pointerLockElement === this.canvas) return;
    // Refusal is normal right after Esc; the next click on the view tries again.
    Promise.resolve(this.canvas.requestPointerLock()).catch(() => {});
  }
}
