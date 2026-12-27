import { DEFAULT_QUALITY, QUALITY_NAMES, type QualityName } from '../config/quality.ts';

const KEY = 'myhood.quality';

/** Saved settings can be edited by hand, so anything unknown falls back to the default. */
export function loadQuality(): QualityName {
  try {
    const saved = localStorage.getItem(KEY);
    return QUALITY_NAMES.find((name) => name === saved) ?? DEFAULT_QUALITY;
  } catch {
    return DEFAULT_QUALITY; // storage blocked by the browser
  }
}

export function saveQuality(quality: QualityName): void {
  try {
    localStorage.setItem(KEY, quality);
  } catch {
    // The choice still holds until the page closes.
  }
}
