export const CONFIG = {
  SAVE_KEY: 'dragon_skies_save_v2',
  LEGACY_SAVE_KEY: 'dragon_skies_save_v1',
  SAVE_VERSION: 2,
  QUALITY: {
    low:    { pixelRatio: 1,   fogNear: 28, fogFar: 220, trees: 60,  shadows: false, shadowMapSize: 0,    particles: 0,   nestSegments: 7,  terrainSegs: 36, waterSegs: 1,  rocks: 20, clouds: 8  },
    medium: { pixelRatio: 1.5, fogNear: 42, fogFar: 340, trees: 140, shadows: true,  shadowMapSize: 1024, particles: 64,  nestSegments: 12, terrainSegs: 56, waterSegs: 28, rocks: 45, clouds: 16 },
    high:   { pixelRatio: 2,   fogNear: 60, fogFar: 480, trees: 260, shadows: true,  shadowMapSize: 2048, particles: 144, nestSegments: 18, terrainSegs: 72, waterSegs: 44, rocks: 80, clouds: 26 },
  },
  TIME: {
    hoursPerSec: 0.08,
    startHour: 8.5,
    sleepAdvanceHours: 6,
  },
  // Paliers d'éclairage et de ciel sur 24h (24h = alias de 0h pour l'interpolation)
  SKY_KEYFRAMES: [
    { h: 0,  sky: 0x0d1b3e, fog: 0x162954, sunColor: 0x8ea8e6, hemiSky: 0x325296, hemiGround: 0x141d2e, sunIntensity: 0.24, hemiIntensity: 0.58 },
    { h: 6,  sky: 0xf4a261, fog: 0xf7c59f, sunColor: 0xffb36b, hemiSky: 0xffcfa3, hemiGround: 0x4f463e, sunIntensity: 0.65, hemiIntensity: 0.60 },
    { h: 12, sky: 0x7ec8e3, fog: 0xb7e4f9, sunColor: 0xfff5e4, hemiSky: 0x9fd8f0, hemiGround: 0x5c7a4e, sunIntensity: 1.10, hemiIntensity: 0.75 },
    { h: 18, sky: 0xe76f51, fog: 0xf2a679, sunColor: 0xff8c52, hemiSky: 0xf0936d, hemiGround: 0x43353a, sunIntensity: 0.55, hemiIntensity: 0.55 },
    { h: 24, sky: 0x0d1b3e, fog: 0x162954, sunColor: 0x8ea8e6, hemiSky: 0x325296, hemiGround: 0x141d2e, sunIntensity: 0.24, hemiIntensity: 0.58 },
  ],
  STAGES: [
    { id: 'egg',    label: 'Œuf',    minXp: 0,   scale: 0.45 },
    { id: 'baby',   label: 'Bébé',   minXp: 10,  scale: 0.65 },
    { id: 'young',  label: 'Jeune',  minXp: 60,  scale: 0.9  },
    { id: 'adult',  label: 'Adulte', minXp: 160, scale: 1.25 },
    { id: 'elder',  label: 'Ancien', minXp: 320, scale: 1.5  },
  ],
  // Paramètres de croissance continue entre les paliers d'XP
  GROWTH: {
    enabled: true,
    maxScale: 1.75,
  },
  FLIGHT: {
    baseSpeed: 28,
    boostSpeed: 48,
    turnSpeed: 1.7,
    climbSpeed: 18,
    gravity: 6.5,
    maxStamina: 100,
    drainBoost: 24,
    drainFlap: 14,
    regenGlide: 8,
    collectRadius: 6,
    worldRadius: 240,
    invulnSeconds: 1.5,
    treeDamage: { health: 15, stamina: 20, happiness: 5 },
    groundDamage: { health: 12, stamina: 15, clean: 5 },
    emergency: { healthFloor: 20, energyCap: 15, maxCoinLoss: 3 },
  },
  NEST: {
    decayPerSec: { hunger: 0.35, energy: 0.15, happiness: 0.2, clean: 0.18 },
    hungerHealthDrain: 0.4,
    healthFloor: 15,
  },
  SHOP: {
    meat: { cost: 3 },
    fruit: { cost: 4 },
    stamina: { baseCost: 8, stepCost: 6, maxLevel: 3, gainPerLevel: 20 },
  },
  // Quêtes séquentielles de progression
  QUESTS: [
    {
      id: 'q_collect_meat',
      title: 'Chasseur des cimes',
      desc: 'Ramasse 3 viandes en vol.',
      event: 'collect_meat',
      target: 3,
      reward: { xp: 20, coins: 6 },
    },
    {
      id: 'q_rings_3',
      title: "Anneaux d'or",
      desc: "Ramasse 3 anneaux d'or en vol.",
      event: 'collect_coin',
      target: 3,
      reward: { xp: 20, coins: 8 },
    },
    {
      id: 'q_stage_young',
      title: 'Premières flammes',
      desc: 'Atteins 60 XP pour devenir Jeune dragon.',
      mode: 'state',
      xp: 60,
      reward: { xp: 15, coins: 10 },
    },
    {
      id: 'q_spend_coins',
      title: 'Provisions du nid',
      desc: 'Dépense 5 pièces à la boutique.',
      event: 'spend_coins',
      target: 5,
      reward: { xp: 25, coins: 5 },
    },
    {
      id: 'q_fly_60s',
      title: 'Maître des courants',
      desc: 'Cumule 60 secondes de vol.',
      event: 'flight_time',
      target: 60,
      reward: { xp: 35, coins: 12 },
    },
    {
      id: 'q_heal_dragon',
      title: 'Soins attentifs',
      desc: 'Soigne ton dragon 2 fois au nid.',
      event: 'heal_dragon',
      target: 2,
      reward: { xp: 45, coins: 15 },
    },
  ],
  COLORS: {
    sky: 0x7ec8e3,
    fog: 0xb7e4f9,
    grass: 0x5ca456,
    mountain: 0x7a808a,
    water: 0x2d8fd5,
    trunk: 0x6e472b,
    leaves: 0x3b7a3e,
    cliff: 0x8b7e6d,
    nestStraw: 0xc99c4a,
    dragonBody: 0xe65c3c,
    dragonBelly: 0xf6c96b,
    dragonWings: 0xd9483b,
    dragonHorns: 0xf2ead3,
    dragonEye: 0xffb703,
    dragonEyeGlow: 0xff9500,
  },
};

export function defaultState() {
  return {
    version: CONFIG.SAVE_VERSION,
    xp: 15, // commence au stade Bébé
    worldTime: CONFIG.TIME.startHour,
    resources: { meat: 3, fruit: 2, coins: 10 },
    gauges: { hunger: 80, energy: 90, health: 100, happiness: 85, clean: 90 },
    quality: 'medium',
    audio: { muted: false, masterVolume: 0.75, sfxVolume: 0.85, ambientVolume: 0.6 },
    quests: { activeId: null, completed: [], progress: {} },
    upgrades: { staminaLevel: 0 },
  };
}

/**
 * Calcule l'endurance maximale du dragon en tenant compte des améliorations.
 */
export function getMaxStamina(state) {
  return CONFIG.FLIGHT.maxStamina + (state?.upgrades?.staminaLevel || 0) * CONFIG.SHOP.stamina.gainPerLevel;
}
