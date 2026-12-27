/** Turns variable frame times into fixed simulation steps. Knows nothing about the browser. */
export class FixedStepper {
  private accumulator = 0;
  private readonly step: number;
  private readonly maxFrame: number;

  constructor(tickRate: number, maxFrameSeconds: number) {
    this.step = 1 / tickRate;
    this.maxFrame = maxFrameSeconds;
  }

  /** Calls `tick` zero or more times; returns 0..1, how far we are into the next step. */
  advance(frameSeconds: number, tick: (dt: number) => void): number {
    const frame = Number.isFinite(frameSeconds) ? Math.max(0, frameSeconds) : 0;
    this.accumulator += Math.min(frame, this.maxFrame);
    while (this.accumulator >= this.step - 1e-9) {
      tick(this.step);
      this.accumulator -= this.step;
    }
    this.accumulator = Math.max(0, this.accumulator);
    return this.accumulator / this.step;
  }
}
