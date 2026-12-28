import { DIFFICULTY_IDS, type DifficultyId } from '../config/modes.ts';
import { TIMES, type TimeOfDay } from '../config/times.ts';
import { DEFAULT_QUALITY, QUALITY_NAMES, type QualityName } from '../config/quality.ts';

export const loadQuality = (): QualityName => load('quality', QUALITY_NAMES, DEFAULT_QUALITY);
export const saveQuality = (quality: QualityName): void => save('quality', quality);
export const loadDifficulty = (): DifficultyId => load('difficulty', DIFFICULTY_IDS, 'normal');
export const saveDifficulty = (difficulty: DifficultyId): void => save('difficulty', difficulty);
export const loadTime = (): TimeOfDay => load('time', TIMES, 'day');
export const saveTime = (time: TimeOfDay): void => save('time', time);
export const loadMusic = (): boolean => load('music', ['on', 'off'], 'on') === 'on';
export const saveMusic = (on: boolean): void => save('music', on ? 'on' : 'off');

/** Saved settings can be edited by hand, so anything unknown falls back to the default. */
function load<T extends string>(key: string, allowed: readonly T[], fallback: T): T {
  try {
    const saved = localStorage.getItem(`myhood.${key}`);
    return allowed.find((name) => name === saved) ?? fallback;
  } catch {
    return fallback; // storage blocked by the browser
  }
}

function save(key: string, value: string): void {
  try {
    localStorage.setItem(`myhood.${key}`, value);
  } catch {
    // The choice still holds until the page closes.
  }
}
