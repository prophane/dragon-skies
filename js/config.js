export const CONFIG = {
  SAVE_KEY: 'dragon_skies_save_v2',
  LEGACY_SAVE_KEY: 'dragon_skies_save_v1',
  SAVE_VERSION: 2,
  QUALITY: {
    low:    { pixelRatio: 1,   fogNear: 28, fogFar: 220, trees: 60,  shadows: false, shadowMapSize: 0,    particles: 0,   nestSegments: 7  },
    medium: { pixelRatio: 1.5, fogNear: 42, fogFar: 340, trees: 140, shadows: true,  shadowMapSize: 1024, particles: 64,  nestSegments: 12 },
    high:   { pixelRatio: 2,   fogNear: 60, fogFar: 480, trees: 260, shadows: true,  shadowMapSize: 2048, particles: 144, nestSegments: 18 },
  },
  TIME: {
    hoursPerSec: 0.08,
    startHour: 8.5,
    sleepAdvanceHours: 6,
  },
  // Paliers d'éclairage et de ciel sur 24h (24h = alias de 0h pour l'interpolation)
  SKY_KEYFRAMES: [
    { h: 0,  sky: 0x0d1b3e, fog: 0x162954, sunColor: 0x8ea8e6, hemiSky: 0x263f73, hemiGround: 0x141d2e, sunIntensity: 0.24, hemiIntensity: 0.42 },
    { h: 6,  sky: 0xf4a261, fog: 0xf7c59f, sunColor: 0xffb36b, hemiSky: 0xffcfa3, hemiGround: 0x4f463e, sunIntensity: 0.65, hemiIntensity: 0.60 },
    { h: 12, sky: 0x7ec8e3, fog: 0xb7e4f9, sunColor: 0xfff5e4, hemiSky: 0x9fd8f0, hemiGround: 0x5c7a4e, sunIntensity: 1.10, hemiIntensity: 0.75 },
    { h: 18, sky: 0xe76f51, fog: 0xf2a679, sunColor: 0xff8c52, hemiSky: 0xf0936d, hemiGround: 0x43353a, sunIntensity: 0.55, hemiIntensity: 0.55 },
    { h: 24, sky: 0x0d1b3e, fog: 0x162954, sunColor: 0x8ea8e6, hemiSky: 0x263f73, hemiGround: 0x141d2e, sunIntensity: 0.24, hemiIntensity: 0.42 },
  ],
  STAGES: [
    { id: 'egg',    label: 'Œuf',    minXp: 0,   scale: 0.45 },
    { id: 'baby',   label: 'Bébé',   minXp: 10,  scale: 0.65 },
    { id: 'young',  label: 'Jeune',  minXp: 60,  scale: 0.9  },
    { id: 'adult',  label: 'Adulte', minXp: 160, scale: 1.25 },
    { id: 'elder',  label: 'Ancien', minXp: 320, scale: 1.5  },
  ],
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
  },
  NEST: {
    decayPerSec: { hunger: 0.35, energy: 0.15, happiness: 0.2, clean: 0.18 },
  },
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
  };
}
