import { CONFIG, defaultState } from './config.js';

function clamp(value, min, max, fallback) {
  return Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;
}

function nonNegativeOr(value, fallback) {
  return Number.isFinite(value) && value >= 0 ? value : fallback;
}

/**
 * Migre une sauvegarde v1 vers le format v2.
 * Fusionne l'ancienne clé orpheline `resources.coin` dans `resources.coins`.
 */
export function migrateV1ToV2(parsed) {
  if (!parsed || typeof parsed !== 'object') return defaultState();

  const resources = parsed.resources && typeof parsed.resources === 'object'
    ? { ...parsed.resources }
    : {};

  const coins = nonNegativeOr(resources.coins, 0) + nonNegativeOr(resources.coin, 0);
  if ('coins' in resources || 'coin' in resources) {
    resources.coins = coins;
  }
  delete resources.coin;

  return {
    ...parsed,
    version: CONFIG.SAVE_VERSION,
    resources,
  };
}

/**
 * Valide et complète chaque sous-arbre d'état par rapport aux valeurs par défaut.
 */
export function sanitizeState(merged) {
  const base = defaultState();
  if (!merged || typeof merged !== 'object') return base;

  const rawResources = merged.resources && typeof merged.resources === 'object' ? merged.resources : {};
  const rawGauges = merged.gauges && typeof merged.gauges === 'object' ? merged.gauges : {};
  const rawAudio = merged.audio && typeof merged.audio === 'object' ? merged.audio : {};
  const rawQuests = merged.quests && typeof merged.quests === 'object' ? merged.quests : {};
  const rawUpgrades = merged.upgrades && typeof merged.upgrades === 'object' ? merged.upgrades : {};

  const resources = {};
  for (const key of Object.keys(base.resources)) {
    resources[key] = nonNegativeOr(rawResources[key], base.resources[key]);
  }

  const gauges = {};
  for (const key of Object.keys(base.gauges)) {
    gauges[key] = clamp(rawGauges[key], 0, 100, base.gauges[key]);
  }

  const validQualities = Object.keys(CONFIG.QUALITY);
  const quality = validQualities.includes(merged.quality) ? merged.quality : base.quality;

  const worldTime = Number.isFinite(merged.worldTime)
    ? ((merged.worldTime % 24) + 24) % 24
    : base.worldTime;

  const audio = {
    muted: typeof rawAudio.muted === 'boolean' ? rawAudio.muted : base.audio.muted,
    masterVolume: clamp(rawAudio.masterVolume, 0, 1, base.audio.masterVolume),
    sfxVolume: clamp(rawAudio.sfxVolume, 0, 1, base.audio.sfxVolume),
    ambientVolume: clamp(rawAudio.ambientVolume, 0, 1, base.audio.ambientVolume),
  };

  const progress = {};
  if (rawQuests.progress && typeof rawQuests.progress === 'object' && !Array.isArray(rawQuests.progress)) {
    for (const [key, value] of Object.entries(rawQuests.progress)) {
      if (Number.isFinite(value) && value >= 0) {
        progress[key] = value;
      }
    }
  }

  const quests = {
    activeId: typeof rawQuests.activeId === 'string' || rawQuests.activeId === null
      ? rawQuests.activeId
      : base.quests.activeId,
    completed: Array.isArray(rawQuests.completed)
      ? [...new Set(rawQuests.completed.filter((id) => typeof id === 'string'))]
      : [...base.quests.completed],
    progress,
  };

  const upgrades = {
    staminaLevel: clamp(
      Number.isFinite(rawUpgrades.staminaLevel) ? Math.floor(rawUpgrades.staminaLevel) : NaN,
      0,
      CONFIG.SHOP.stamina.maxLevel,
      base.upgrades.staminaLevel,
    ),
  };

  return {
    version: CONFIG.SAVE_VERSION,
    xp: nonNegativeOr(merged.xp, base.xp),
    worldTime,
    resources,
    gauges,
    quality,
    audio,
    quests,
    upgrades,
  };
}

export function loadState() {
  try {
    const rawV2 = localStorage.getItem(CONFIG.SAVE_KEY);
    if (rawV2) {
      return sanitizeState(JSON.parse(rawV2));
    }

    const rawV1 = localStorage.getItem(CONFIG.LEGACY_SAVE_KEY);
    if (rawV1) {
      const migrated = sanitizeState(migrateV1ToV2(JSON.parse(rawV1)));
      // Persiste immédiatement en v2 tout en conservant v1 en secours
      saveState(migrated);
      return migrated;
    }

    return defaultState();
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
  try {
    localStorage.removeItem(CONFIG.SAVE_KEY);
    localStorage.removeItem(CONFIG.LEGACY_SAVE_KEY);
  } catch {
    // localStorage indisponible
  }
  return defaultState();
}
