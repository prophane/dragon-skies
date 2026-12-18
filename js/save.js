import { CONFIG, defaultState } from './config.js';

export function loadState() {
  try {
    const raw = localStorage.getItem(CONFIG.SAVE_KEY);
    if (!raw) return defaultState();
    const parsed = JSON.parse(raw);
    return {
      ...defaultState(),
      ...parsed,
      resources: { ...defaultState().resources, ...(parsed.resources || {}) },
      gauges: { ...defaultState().gauges, ...(parsed.gauges || {}) },
    };
  } catch {
    return defaultState();
  }
}

export function saveState(state) {
  try {
    localStorage.setItem(CONFIG.SAVE_KEY, JSON.stringify(state));
  } catch {
    // localStorage plein ou indisponible
  }
}

export function resetState() {
  try { localStorage.removeItem(CONFIG.SAVE_KEY); } catch {}
  return defaultState();
}
