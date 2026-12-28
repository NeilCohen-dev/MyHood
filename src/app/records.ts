import { DIFFICULTY_IDS, type DifficultyId } from '../config/modes.ts';

/** The best of every kind, not necessarily from the same match. */
export interface Best { wave: number; score: number; kills: number }
export type Records = Partial<Record<DifficultyId, Best>>;

const KEY = 'myhood.records';
const VERSION = 1;
const FIELDS = ['wave', 'score', 'kills'] as const;
const MOST = { wave: 10_000, score: 1_000_000_000, kills: 1_000_000 } as const;

/**
 * Reads what was saved. The player can edit it, and so can a bug: anything that is not a plausible number is dropped.
 * Only good for showing to the same player; a table shared with others has to be kept by a server.
 */
export function parseRecords(text: string | null): Records {
  let saved: unknown;
  try {
    saved = JSON.parse(text ?? 'null');
  } catch {
    return {};
  }
  if (!isObject(saved) || saved.version !== VERSION || !isObject(saved.best)) return {};
  const { best } = saved;
  const records: Records = {};
  for (const id of DIFFICULTY_IDS) {
    const entry = Object.hasOwn(best, id) ? best[id] : null;
    if (!isObject(entry)) continue;
    const { wave, score, kills } = entry;
    const plausible = (value: unknown, most: number): value is number => Number.isSafeInteger(value) && (value as number) >= 0 && (value as number) <= most;
    if (plausible(wave, MOST.wave) && plausible(score, MOST.score) && plausible(kills, MOST.kills)) records[id] = { wave, score, kills };
  }
  return records;
}

/** Joins a finished match into the records. `broken` names what was beaten; a first match beats nothing. */
export function addRun(records: Records, id: DifficultyId, run: Best): { records: Records; broken: (keyof Best)[] } {
  const old = records[id];
  const now = { wave: 0, score: 0, kills: 0 };
  for (const f of FIELDS) now[f] = Math.max(old?.[f] ?? 0, Math.min(MOST[f], Math.max(0, Math.round(run[f]) || 0)));
  return { records: { ...records, [id]: now }, broken: old ? FIELDS.filter((f) => now[f] > old[f]) : [] };
}

export function loadRecords(): Records {
  try {
    return parseRecords(localStorage.getItem(KEY));
  } catch {
    return {}; // storage blocked by the browser
  }
}

export function saveRecords(best: Records): void {
  try {
    localStorage.setItem(KEY, JSON.stringify({ version: VERSION, best }));
  } catch {
    // Kept until the page closes.
  }
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
