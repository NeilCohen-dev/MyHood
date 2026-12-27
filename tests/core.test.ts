import { expect, test, vi } from 'vitest';
import { Emitter } from '../src/core/events.ts';
import { FixedStepper } from '../src/core/fixedLoop.ts';
import { StateMachine } from '../src/core/fsm.ts';

test('fsm runs cleanup on exit and refuses illegal transitions', () => {
  const cleanup = vi.fn();
  const fsm = new StateMachine<'A' | 'B'>({ A: { to: ['B'], enter: () => cleanup }, B: { to: [] } }, 'A');
  fsm.start();
  fsm.go('B');
  expect(cleanup).toHaveBeenCalledTimes(1);
  expect(() => fsm.go('A')).toThrow(/Illegal/);
  expect(fsm.current).toBe('B');
});

test('stepper runs the same number of ticks at any frame rate', () => {
  for (const fps of [24, 60, 144]) {
    const stepper = new FixedStepper(60, 0.25);
    let ticks = 0;
    for (let i = 0; i < fps * 5; i++) stepper.advance(1 / fps, () => ticks++);
    expect(Math.abs(ticks - 300)).toBeLessThanOrEqual(1);
  }
});

test('stepper caps long frames and ignores bad ones', () => {
  const stepper = new FixedStepper(60, 0.25);
  let ticks = 0;
  stepper.advance(60, () => ticks++);
  expect(ticks).toBe(15);
  stepper.advance(NaN, () => ticks++);
  stepper.advance(-5, () => ticks++);
  expect(ticks).toBe(15);
});

test('emitter stops calling after unsubscribe', () => {
  const emitter = new Emitter<{ hit: number }>();
  const handler = vi.fn();
  const off = emitter.on('hit', handler);
  emitter.emit('hit', 1);
  off();
  emitter.emit('hit', 2);
  expect(handler.mock.calls).toEqual([[1]]);
});
