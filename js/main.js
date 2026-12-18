import * as THREE from '../lib/three.module.js';
import { CONFIG } from './config.js';
import { loadState, saveState, resetState } from './save.js';
import { createDragon } from './dragon.js';
import { createFlightWorld, createNestWorld, createSkySystem, disposeWorld } from './world.js';
import { createFlightController } from './flight.js';
import { createNestController } from './nest.js';
import { getStage, updateUI, showToast } from './ui.js';
import { createAudioEngine } from './audio.js';
import { ensureActiveQuest, checkStateQuests, recordQuestEvent } from './quests.js';

const canvas = document.getElementById('game-canvas');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
let state = loadState();
const audio = createAudioEngine(state.audio);
audio.bindUnlock();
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
  saveState(state);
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

function applyQuality(qKey) {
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
  saveState(state);
}
applyQuality(state.quality);
document.getElementById('quality-select').value = state.quality;
document.getElementById('quality-select').addEventListener('change', (e) => applyQuality(e.target.value));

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
  saveState(state);
};

// Boutons UI
function buySupply(resKey, cost, label) {
  if (state.resources.coins < cost) return;
  state.resources.coins -= cost;
  state.resources[resKey] += 1;
  audio.playCollect('coin');
  showToast(label);
  const validated = recordQuestEvent(state, 'spend_coins', cost);
  if (!notifyValidatedQuests(validated)) saveState(state);
  updateUI(state, mode);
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
  updateUI(state, mode);
};
document.getElementById('btn-reset').onclick = () => {
  state = resetState();
  ensureActiveQuest(state);
  dragon.setStageScale(getStage(state.xp).scale);
  document.getElementById('quality-select').value = state.quality;
  applyQuality(state.quality);
  sky.setQuality(state.quality);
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
setInterval(() => saveState(state), 15000);
window.addEventListener('pagehide', () => saveState(state));
document.addEventListener('visibilitychange', () => {
  if (document.hidden) saveState(state);
});

// Boucle principale
let lastTime = performance.now();
function loop(now) {
  requestAnimationFrame(loop);
  const dt = Math.min(0.05, (now - lastTime) / 1000);
  lastTime = now;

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
  updateUI(state, mode, staminaPct);
  notifyValidatedQuests(flightValidated);
  renderer.render(scene, camera);
}
requestAnimationFrame(loop);
