import * as THREE from '../lib/three.module.js';
import { CONFIG } from './config.js';
import { loadState, saveState, resetState } from './save.js';
import { createDragon } from './dragon.js';
import { createFlightWorld, createNestWorld, createSkySystem, disposeWorld } from './world.js';
import { createFlightController } from './flight.js';
import { createNestController } from './nest.js';
import { getStage, updateUI, showToast, syncMenuButtons, syncPauseAudio } from './ui.js';
import { createAudioEngine } from './audio.js';
import { ensureActiveQuest, checkStateQuests, recordQuestEvent } from './quests.js';

const canvas = document.getElementById('game-canvas');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
let hasSave = false;
try {
  hasSave = Boolean(localStorage.getItem(CONFIG.SAVE_KEY) || localStorage.getItem(CONFIG.LEGACY_SAVE_KEY));
} catch {
  hasSave = false;
}
const state = loadState();
const audio = createAudioEngine(state.audio);
audio.setMuted(true);
audio.bindUnlock();
let appPhase = 'menu';
let sessionStarted = false;
let mode = 'nest';

const scene = new THREE.Scene();
const sky = createSkySystem(scene, state.quality);

const camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.5, 650);

const dragon = createDragon();
dragon.setStageScale(getStage(state.xp).scale);
scene.add(dragon.root);

function formatQuestReward(reward) {
  const parts = [];
  if (reward?.xp > 0) parts.push(`+${reward.xp} XP`);
  if (reward?.coins > 0) parts.push(`+${reward.coins} pièces`);
  return parts.join(', ');
}

function notifyValidatedQuests(validated) {
  if (!validated || validated.length === 0) return false;
  for (const q of validated) {
    const rewardText = formatQuestReward(q.reward);
    const msg = rewardText
      ? `Quête terminée : ${q.title} (${rewardText})`
      : `Quête terminée : ${q.title}`;
    showToast(msg, { important: true, variant: 'quest' });
  }
  dragon.setStageScale(getStage(state.xp).scale);
  audio.playQuestComplete();
  if (sessionStarted) saveState(state);
  return true;
}

ensureActiveQuest(state);
notifyValidatedQuests(checkStateQuests(state));

let nestWorld = createNestWorld(state.quality);
let flightWorld = createFlightWorld(state.quality);
scene.add(nestWorld.group);

const nestCtrl = createNestController(dragon, camera, state);
const flightCtrl = createFlightController(dragon, camera, state, {
  onCollect: (type) => {
    audio.playCollect(type);
    const label = type === 'meat' ? '+1 Viande' : type === 'fruit' ? '+1 Fruit' : '+1 Pièce';
    showToast(label);
    dragon.setStageScale(getStage(state.xp).scale);
    const validated = recordQuestEvent(state, `collect_${type}`, 1);
    const stateValidated = checkStateQuests(state);
    if (stateValidated.length > 0) validated.push(...stateValidated);
    if (!notifyValidatedQuests(validated)) saveState(state);
  },
  onFlap: (boosting) => audio.playFlap(boosting ? 1.25 : 1),
  onHit: (kind) => {
    audio.playHit();
    showToast(kind === 'ground' ? 'Choc au sol !' : 'Aïe !');
  },
  onEmergencyReturn: () => {
    const em = CONFIG.FLIGHT.emergency;
    state.gauges.health = Math.max(state.gauges.health, em.healthFloor);
    state.gauges.energy = Math.min(state.gauges.energy, em.energyCap);
    state.resources.coins = Math.max(0, state.resources.coins - em.maxCoinLoss);
    dragon.setHurtFlash(0);
    setMode('nest');
    showToast("Dragon épuisé ! Retour d'urgence au nid.", { important: true, variant: 'danger' });
    saveState(state);
  },
});
nestCtrl.enter();

function applyQuality(qKey, { persist = true } = {}) {
  state.quality = qKey;
  const q = CONFIG.QUALITY[qKey];
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, q.pixelRatio));
  renderer.shadowMap.enabled = q.shadows;
  sky.setQuality(qKey);

  scene.remove(nestWorld.group);
  disposeWorld(nestWorld);
  nestWorld = createNestWorld(qKey);

  scene.remove(flightWorld.group);
  disposeWorld(flightWorld);
  flightWorld = createFlightWorld(qKey);

  scene.add(mode === 'flight' ? flightWorld.group : nestWorld.group);
  if (persist && sessionStarted) {
    saveState(state);
  }
}
applyQuality(state.quality, { persist: false });
const qualitySelect = document.getElementById('quality-select');
const menuQualitySelect = document.getElementById('menu-quality-select');
qualitySelect.value = state.quality;
menuQualitySelect.value = state.quality;
qualitySelect.addEventListener('change', (e) => {
  menuQualitySelect.value = e.target.value;
  applyQuality(e.target.value);
});
menuQualitySelect.addEventListener('change', (e) => {
  qualitySelect.value = e.target.value;
  applyQuality(e.target.value, { persist: false });
});

function setMode(next) {
  mode = next;
  if (mode === 'flight') {
    scene.remove(nestWorld.group);
    scene.remove(flightWorld.group);
    disposeWorld(flightWorld);
    flightWorld = createFlightWorld(state.quality);
    scene.add(flightWorld.group);
    flightCtrl.reset();
  } else {
    scene.remove(flightWorld.group);
    scene.remove(nestWorld.group);
    disposeWorld(nestWorld);
    nestWorld = createNestWorld(state.quality);
    scene.add(nestWorld.group);
    nestCtrl.enter();
    dragon.setHurtFlash(0);
    audio.setWind(0.08);
    saveState(state);
  }
}

// Bouton muet audio
const btnAudioToggle = document.getElementById('btn-audio-toggle');
function syncAudioToggle() {
  btnAudioToggle.textContent = state.audio.muted ? '🔇' : '🔊';
  btnAudioToggle.setAttribute('aria-label', state.audio.muted ? 'Réactiver le son' : 'Couper le son');
}
syncAudioToggle();
btnAudioToggle.onclick = () => {
  state.audio.muted = !state.audio.muted;
  audio.setMuted(state.audio.muted);
  syncAudioToggle();
  syncPauseAudio(state);
  if (sessionStarted) saveState(state);
};

// Menu principal et pause
let lastTime = performance.now();
const menuOverlay = document.getElementById('menu-overlay');
const pauseOverlay = document.getElementById('pause-overlay');
const menuCredits = document.getElementById('menu-credits');
const btnMenuNew = document.getElementById('btn-menu-new');
let newGameConfirmTimer = null;
let newGameArmed = false;

function resetNewGameConfirm() {
  clearTimeout(newGameConfirmTimer);
  newGameConfirmTimer = null;
  newGameArmed = false;
  btnMenuNew.textContent = 'Nouvelle partie';
}

function startGame(startKind) {
  resetNewGameConfirm();
  const chosenQuality = menuQualitySelect.value || state.quality;
  if (startKind === 'continue') {
    Object.assign(state, loadState(), { quality: chosenQuality, audio: { ...state.audio } });
  } else if (startKind === 'new') {
    Object.assign(state, resetState(), { quality: chosenQuality, audio: { ...state.audio } });
  } else {
    state.quality = chosenQuality;
  }
  ensureActiveQuest(state);
  dragon.setStageScale(getStage(state.xp).scale);
  qualitySelect.value = chosenQuality;
  menuQualitySelect.value = chosenQuality;
  applyQuality(chosenQuality, { persist: false });

  menuCredits.classList.add('hidden');
  sessionStarted = true;
  appPhase = 'playing';
  hasSave = true;
  menuOverlay.classList.add('hidden');
  document.body.classList.remove('menu-open');
  audio.setVolume('ambient', state.audio.ambientVolume);
  audio.setMuted(state.audio.muted);
  audio.setWind(0.08);
  syncAudioToggle();
  setMode('nest');
  lastTime = performance.now();
  saveState(state);
  updateUI(state, mode, 100, appPhase);
}

function setPaused(paused) {
  if (paused && appPhase !== 'playing') return;
  if (!paused && appPhase !== 'paused') return;
  appPhase = paused ? 'paused' : 'playing';
  pauseOverlay.classList.toggle('hidden', !paused);
  if (paused) {
    syncPauseAudio(state);
    saveState(state);
    audio.setVolume('ambient', 0);
  } else {
    audio.setVolume('ambient', state.audio.ambientVolume);
    audio.setMuted(state.audio.muted);
    lastTime = performance.now();
  }
  updateUI(state, mode, 100, appPhase);
}

// Initialisation de l'état menu au chargement
document.getElementById('tutorial-banner')?.classList.add('hidden');
menuOverlay.classList.remove('hidden');
document.body.classList.add('menu-open');
syncMenuButtons({ hasSave });
updateUI(state, mode, 100, appPhase);

document.getElementById('btn-menu-play').onclick = () => startGame('play');
document.getElementById('btn-menu-continue').onclick = () => startGame('continue');
btnMenuNew.onclick = () => {
  if (!newGameArmed) {
    newGameArmed = true;
    btnMenuNew.textContent = 'Confirmer ?';
    clearTimeout(newGameConfirmTimer);
    newGameConfirmTimer = setTimeout(resetNewGameConfirm, 3000);
    return;
  }
  startGame('new');
};
document.getElementById('btn-menu-credits').onclick = () => {
  menuCredits.classList.toggle('hidden');
};

document.getElementById('btn-pause').onclick = () => {
  if (appPhase === 'playing') setPaused(true);
};
document.getElementById('btn-pause-resume').onclick = () => setPaused(false);
document.getElementById('btn-pause-quit').onclick = () => {
  resetNewGameConfirm();
  pauseOverlay.classList.add('hidden');
  setMode('nest');
  saveState(state);
  audio.setMuted(true);
  sessionStarted = false;
  hasSave = true;
  appPhase = 'menu';
  menuQualitySelect.value = state.quality;
  syncMenuButtons({ hasSave });
  menuOverlay.classList.remove('hidden');
  document.body.classList.add('menu-open');
  updateUI(state, mode, 100, appPhase);
};

document.getElementById('btn-pause-mute').onclick = () => {
  state.audio.muted = !state.audio.muted;
  audio.setMuted(state.audio.muted);
  syncPauseAudio(state);
  syncAudioToggle();
  if (sessionStarted) saveState(state);
};

const AUDIO_SLIDERS = [
  ['pause-master', 'master', 'masterVolume'],
  ['pause-sfx', 'sfx', 'sfxVolume'],
  ['pause-ambient', 'ambient', 'ambientVolume'],
];
for (const [elId, channel, prop] of AUDIO_SLIDERS) {
  const slider = document.getElementById(elId);
  if (!slider) continue;
  slider.addEventListener('input', (e) => {
    const v = Number(e.target.value) / 100;
    state.audio[prop] = v;
    audio.setVolume(channel, v);
    if (sessionStarted) saveState(state);
  });
}

window.addEventListener('keydown', (e) => {
  if (e.code !== 'Escape' || e.repeat) return;
  if (appPhase === 'playing') setPaused(true);
  else if (appPhase === 'paused') setPaused(false);
  else if (appPhase === 'menu') menuCredits.classList.add('hidden');
});

// Boutons UI
function buySupply(resKey, cost, label) {
  if (state.resources.coins < cost) return;
  state.resources.coins -= cost;
  state.resources[resKey] += 1;
  audio.playCollect('coin');
  showToast(label);
  const validated = recordQuestEvent(state, 'spend_coins', cost);
  if (!notifyValidatedQuests(validated)) saveState(state);
  updateUI(state, mode, 100, appPhase);
}

document.getElementById('btn-fly').onclick = () => {
  if (state.gauges.health < 20) return showToast('Dragon trop faible pour voler');
  if (state.gauges.energy < 15) return showToast('Dragon trop fatigué');
  setMode('flight');
};
document.getElementById('btn-return-nest').onclick = () => setMode('nest');
document.getElementById('btn-feed').onclick = () => {
  if (state.resources.meat <= 0) return showToast('Pas assez de viande !');
  state.resources.meat -= 1;
  state.gauges.hunger = Math.min(100, state.gauges.hunger + 25);
  state.xp += 8;
  dragon.setStageScale(getStage(state.xp).scale);
  showToast('Miam ! +8 XP');
  const validated = recordQuestEvent(state, 'feed_dragon', 1);
  const stateValidated = checkStateQuests(state);
  if (stateValidated.length > 0) validated.push(...stateValidated);
  if (!notifyValidatedQuests(validated)) saveState(state);
};
document.getElementById('btn-heal').onclick = () => {
  if (state.resources.fruit <= 0) return showToast('Pas assez de fruits !');
  state.resources.fruit -= 1;
  state.gauges.health = Math.min(100, state.gauges.health + 30);
  showToast('Dragon soigné !');
  const validated = recordQuestEvent(state, 'heal_dragon', 1);
  if (!notifyValidatedQuests(validated)) saveState(state);
};
document.getElementById('btn-play').onclick = () => {
  state.gauges.happiness = Math.min(100, state.gauges.happiness + 20);
  state.gauges.energy = Math.max(0, state.gauges.energy - 10);
  state.xp += 4;
  dragon.setStageScale(getStage(state.xp).scale);
  showToast('Le dragon est ravi !');
  if (!notifyValidatedQuests(checkStateQuests(state))) saveState(state);
};
document.getElementById('btn-clean').onclick = () => {
  state.gauges.clean = Math.min(100, state.gauges.clean + 40);
  state.gauges.happiness = Math.min(100, state.gauges.happiness + 5);
  state.xp += 2;
  dragon.setStageScale(getStage(state.xp).scale);
  showToast('Dragon tout propre !');
  if (!notifyValidatedQuests(checkStateQuests(state))) saveState(state);
};
document.getElementById('btn-sleep').onclick = () => {
  state.gauges.energy = 100;
  state.gauges.health = Math.min(100, state.gauges.health + 10);
  state.worldTime = (state.worldTime + CONFIG.TIME.sleepAdvanceHours) % 24;
  saveState(state);
  showToast('Énergie restaurée.');
};
document.getElementById('btn-buy-meat').onclick = () => buySupply('meat', CONFIG.SHOP.meat.cost, '+1 Viande achetée');
document.getElementById('btn-buy-fruit').onclick = () => buySupply('fruit', CONFIG.SHOP.fruit.cost, '+1 Fruit acheté');
document.getElementById('btn-upgrade-stamina').onclick = () => {
  const cfg = CONFIG.SHOP.stamina;
  if (!state.upgrades || typeof state.upgrades !== 'object') {
    state.upgrades = { staminaLevel: 0 };
  }
  const level = state.upgrades.staminaLevel || 0;
  const cost = cfg.baseCost + level * cfg.stepCost;
  if (level >= cfg.maxLevel || state.resources.coins < cost) return;
  state.resources.coins -= cost;
  state.upgrades.staminaLevel = level + 1;
  audio.playCollect('coin');
  showToast('Endurance améliorée !');
  const validated = recordQuestEvent(state, 'spend_coins', cost);
  if (!notifyValidatedQuests(validated)) saveState(state);
  updateUI(state, mode, 100, appPhase);
};
document.getElementById('btn-reset').onclick = () => {
  Object.assign(state, resetState(), { quality: state.quality, audio: { ...state.audio } });
  ensureActiveQuest(state);
  dragon.setStageScale(getStage(state.xp).scale);
  qualitySelect.value = state.quality;
  applyQuality(state.quality);
  sky.setQuality(state.quality);
  setMode('nest');
  saveState(state);
  showToast('Sauvegarde réinitialisée.');
};

// Resize & perte de contexte WebGL
function resize() {
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
resize();
canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); showToast('Contexte WebGL perdu'); });

// Sauvegarde automatique périodique et à la fermeture/masquage de la page
setInterval(() => {
  if (sessionStarted && appPhase === 'playing') saveState(state);
}, 15000);
window.addEventListener('pagehide', () => {
  if (sessionStarted && appPhase === 'playing') saveState(state);
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden && sessionStarted && appPhase === 'playing') saveState(state);
});

// Boucle principale
function loop(now) {
  requestAnimationFrame(loop);
  const dt = Math.min(0.05, (now - lastTime) / 1000);
  lastTime = now;

  if (appPhase !== 'playing') {
    renderer.render(scene, camera);
    return;
  }

  state.worldTime = (state.worldTime + dt * CONFIG.TIME.hoursPerSec) % 24;
  sky.update(
    state.worldTime,
    mode === 'flight' ? dragon.root.position : null,
    mode === 'flight' ? flightWorld.sharedMaterials : undefined
  );

  let staminaPct = 100;
  let flightValidated = null;
  if (mode === 'flight') {
    const res = flightCtrl.update(dt, flightWorld.collectibles, flightWorld);
    audio.setWind(res.speedRatio);
    dragon.setHurtFlash(res.hurtPct);
    flightWorld.updateParticles(dt);
    staminaPct = res.staminaPct;
    flightValidated = recordQuestEvent(state, 'flight_time', dt);
  } else {
    nestCtrl.update(dt);
    nestWorld.updateParticles(dt);
  }
  updateUI(state, mode, staminaPct, appPhase);
  notifyValidatedQuests(flightValidated);
  renderer.render(scene, camera);
}
requestAnimationFrame(loop);
