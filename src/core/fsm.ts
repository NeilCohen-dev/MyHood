export type Cleanup = () => void;

export interface StateDefinition<S extends string> {
  /** States this one may move to. Anything else throws. */
  to: readonly S[];
  /** Runs on entry. The returned cleanup always runs on exit. */
  enter?: (from: S | null) => Cleanup | void;
}

/** Finite state machine whose entry hooks own their teardown, so listeners cannot dangle. */
export class StateMachine<S extends string> {
  private cleanup: Cleanup | void = undefined;
  private state: S;
  private transitioning = false;
  private readonly states: Record<S, StateDefinition<S>>;

  constructor(states: Record<S, StateDefinition<S>>, initial: S) {
    this.states = states;
    this.state = initial;
  }

  get current(): S {
    return this.state;
  }

  start(): void {
    this.enter(null);
  }

  can(next: S): boolean {
    return !this.transitioning && this.states[this.state].to.includes(next);
  }

  go(next: S): void {
    if (this.transitioning) throw new Error(`Transition to ${next} requested during another transition`);
    if (!this.can(next)) throw new Error(`Illegal transition ${this.state} -> ${next}`);
    const from = this.state;
    this.runCleanup();
    this.state = next;
    this.enter(from);
  }

  dispose(): void {
    this.runCleanup();
  }

  private enter(from: S | null): void {
    this.transitioning = true;
    try {
      this.cleanup = this.states[this.state].enter?.(from);
    } finally {
      this.transitioning = false;
    }
  }

  private runCleanup(): void {
    const cleanup = this.cleanup;
    this.cleanup = undefined;
    cleanup?.();
  }
}
