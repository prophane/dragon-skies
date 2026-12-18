export const CONFIG = {
  SAVE_KEY: 'dragon_skies_save_v1',
  QUALITY: {
    low:    { pixelRatio: 1,    fogFar: 220, trees: 60,  shadows: false },
    medium: { pixelRatio: 1.5,  fogFar: 340, trees: 140, shadows: false },
    high:   { pixelRatio: 2,    fogFar: 480, trees: 260, shadows: true  },
  },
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
    xp: 15, // commence au stade Bébé
    resources: { meat: 3, fruit: 2, coins: 10 },
    gauges: { hunger: 80, energy: 90, health: 100, happiness: 85, clean: 90 },
    quality: 'medium',
  };
}
