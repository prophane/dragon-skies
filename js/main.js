import * as THREE from '../lib/three.module.js';
import { CONFIG } from './config.js';
import { loadState, saveState, resetState } from './save.js';
import { createDragon } from './dragon.js';
import { createFlightWorld, createNestWorld, createSkySystem, disposeWorld } from './world.js';
import { createFlightController } from './flight.js';
import { createNestController } from './nest.js';
import { getStage, getStageScale, updateUI, showToast, syncMenuButtons, syncPauseAudio, renderTutorial, focusTutorial } from './ui.js';
import { createAudioEngine } from './audio.js';
import { ensureActiveQuest, checkStateQuests, recordQuestEvent } from './quests.js';
import { createNetClient, loadPlayerName, savePlayerName } from './net.js';
import { createRemotePlayers } from './remotes.js';

const canvas = document.getElementById('game-canvas');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.08;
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
const sky = createSkySystem(scene, state.quality, renderer);

const camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.5, 650);

const dragon = createDragon();
dragon.setStageScale(getStageScale(state.xp));
scene.add(dragon.root);
const remotes = createRemotePlayers(scene, { createDragon, getStageScale: (scale) => scale });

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
  dragon.setStageScale(getStageScale(state.xp));
  audio.playQuestComplete();
  if (sessionStarted) saveState(state);
  if (tutorialStep === 3) finishTutorial();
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
    dragon.setStageScale(getStageScale(state.xp));
    const validated = recordQuestEvent(state, `collect_${type}`, 1);
    const stateValidated = checkStateQuests(state);
    if (stateValidated.length > 0) validated.push(...stateValidated);
    if (!notifyValidatedQuests(validated)) saveState(state);
    if (tutorialStep === 2) advanceTutorial();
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
    if (tutorialStep === 0) advanceTutorial();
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

// Multijoueur LAN (actif dès le menu si la case est cochée)
const menuPlayerNameInput = document.getElementById('menu-player-name');
const menuMultiplayerCheckbox = document.getElementById('menu-multiplayer');
const playersPanel = document.getElementById('players-panel');
const playersTitle = document.getElementById('players-title');
const playersStatus = document.getElementById('players-status');
const playersList = document.getElementById('players-list');

if (menuPlayerNameInput) {
  menuPlayerNameInput.value = loadPlayerName();
  menuPlayerNameInput.addEventListener('input', () => {
    savePlayerName(menuPlayerNameInput.value);
  });
}

let net = null;
let latestPlayers = [];
const localSnapshot = {
  mode: 'menu',
  x: 0,
  y: 0,
  z: 0,
  yaw: 0,
  pitch: 0,
  scale: 1,
};

function colorFromId(id) {
  let hash = 0;
  const str = String(id || '');
  for (let i = 0; i < str.length; i++) {
    hash = ((hash << 5) - hash + str.charCodeAt(i)) | 0;
  }
  const hue = Math.abs(hash) % 360;
  return `hsl(${hue}, 78%, 60%)`;
}

function formatPlayerMode(playerMode) {
  if (playerMode === 'flight') return 'en vol';
  if (playerMode === 'menu') return 'au menu';
  return 'au nid';
}

function createPlayerRow({ id, name, modeLabel, isSelf = false }) {
  const li = document.createElement('li');
  if (isSelf) li.className = 'player-self';

  const dot = document.createElement('span');
  dot.className = 'player-dot';
  dot.style.background = colorFromId(id);

  const rawName = typeof name === 'string' && name.trim() ? name.trim() : 'Dragon';
  const truncated = rawName.length > 16 ? `${rawName.slice(0, 15)}…` : rawName;
  const nameEl = document.createElement('span');
  nameEl.className = 'player-name';
  nameEl.textContent = isSelf ? `${truncated} (toi)` : truncated;
  nameEl.title = rawName;

  const modeEl = document.createElement('span');
  modeEl.className = 'player-mode';
  modeEl.textContent = modeLabel;

  li.append(dot, nameEl, modeEl);
  return li;
}

function renderPlayersList(players) {
  if (!playersPanel || !playersList) return;
  const enabled = Boolean(menuMultiplayerCheckbox?.checked);
  const status = net ? net.getStatus() : 'offline';

  if (playersStatus) {
    const isOnline = status === 'online';
    playersStatus.textContent = isOnline ? 'connecté' : 'hors ligne';
    playersStatus.classList.toggle('online', isOnline);
  }

  if (!enabled || !net || status === 'offline') {
    playersList.textContent = '';
    if (playersTitle) playersTitle.textContent = 'Joueurs';
    playersPanel.classList.add('hidden');
    return;
  }

  const list = Array.isArray(players) ? players : [];
  const selfId = net.getId?.() ?? null;
  const others = list.filter((p) => p && typeof p.id === 'string' && p.id !== selfId);

  if (playersTitle) {
    playersTitle.textContent = `Joueurs (${1 + others.length})`;
  }

  playersList.textContent = '';
  const selfMode = appPhase === 'menu' ? 'menu' : (appPhase === 'paused' ? 'nest' : mode);
  playersList.appendChild(
    createPlayerRow({
      id: selfId || net.getName(),
      name: net.getName(),
      modeLabel: formatPlayerMode(selfMode),
      isSelf: true,
    })
  );

  if (others.length === 0) {
    const emptyLi = document.createElement('li');
    emptyLi.className = 'empty';
    emptyLi.textContent = 'Aucun autre joueur connecté';
    playersList.appendChild(emptyLi);
  } else {
    for (const player of others) {
      playersList.appendChild(
        createPlayerRow({
          id: player.id,
          name: player.name,
          modeLabel: formatPlayerMode(player.mode),
        })
      );
    }
  }

  playersPanel.classList.remove('hidden');
}

function stopMultiplayer() {
  if (net) {
    net.stop();
    net = null;
  }
  latestPlayers = [];
  remotes.disposeAll();
  renderPlayersList([]);
}

function startMultiplayer() {
  if (!menuMultiplayerCheckbox?.checked) {
    stopMultiplayer();
    return;
  }
  const playerName = savePlayerName(menuPlayerNameInput ? menuPlayerNameInput.value : loadPlayerName());
  if (menuPlayerNameInput) {
    menuPlayerNameInput.value = playerName;
  }
  // Conserver la connexion existante si déjà active avec le même pseudo
  if (net && net.getStatus() !== 'offline' && net.getName() === playerName) {
    renderPlayersList(latestPlayers);
    return;
  }
  stopMultiplayer();
  net = createNetClient({
    name: playerName,
    onPlayers: (players) => {
      latestPlayers = Array.isArray(players) ? players : [];
      renderPlayersList(latestPlayers);
    },
    onStatus: (status) => {
      if (status === 'offline') {
        latestPlayers = [];
        remotes.disposeAll();
      }
      renderPlayersList(latestPlayers);
    },
  });
  if (appPhase === 'menu') {
    localSnapshot.mode = 'menu';
    localSnapshot.x = 0;
    localSnapshot.y = 0;
    localSnapshot.z = 0;
    localSnapshot.yaw = 0;
    localSnapshot.pitch = 0;
    localSnapshot.scale = 1;
    net.sendState(localSnapshot);
  }
  net.start();
  renderPlayersList(latestPlayers);
}

menuMultiplayerCheckbox?.addEventListener('change', () => {
  if (menuMultiplayerCheckbox.checked) {
    startMultiplayer();
  } else {
    stopMultiplayer();
  }
});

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
  dragon.setStageScale(getStageScale(state.xp));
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
  startMultiplayer();
  updateUI(state, mode, 100, appPhase);
  tutorialFlightTime = 0;
  if (!tutorialDone) {
    showTutorialStep(0);
  } else {
    clearTutorialFocus();
    tutorialStep = -1;
    renderTutorial(1, '', { visible: false });
  }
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

// Tutoriel contextuel (4 étapes)
const TUTORIAL_KEY = 'dragon_skies_tutorial_v1';
let tutorialDone = false;
try {
  tutorialDone = localStorage.getItem(TUTORIAL_KEY) === 'done';
} catch {
  tutorialDone = false;
}

function setTutorialDone() {
  tutorialDone = true;
  try {
    localStorage.setItem(TUTORIAL_KEY, 'done');
  } catch {
    // Ignorer si localStorage est indisponible
  }
}

const TUTORIAL_STEPS = [
  {
    desktop: 'Nid : nourris ou fais dormir ton dragon, puis pars en vol.',
    touch: 'Nid : nourris ou fais dormir ton dragon, puis pars en vol.',
    focus: '#btn-feed',
  },
  {
    desktop: 'En vol : ZQSD / WASD / Flèches pour diriger, Espace pour battre des ailes, Shift pour accélérer.',
    touch: 'En vol : utilise le joystick pour diriger et le bouton Ailes pour monter.',
    focus: '#btn-fly',
  },
  {
    desktop: 'Collecte : traverse les viandes, fruits et anneaux dans les airs.',
    touch: 'Collecte : traverse les viandes, fruits et anneaux dans les airs.',
    focus: '#stamina-bar-wrap',
  },
  {
    desktop: 'Quêtes : suis le panneau de quête pour gagner des récompenses en XP et en pièces.',
    touch: 'Quêtes : suis le panneau de quête pour gagner des récompenses en XP et en pièces.',
    focus: '#quest-panel',
  },
];

let tutorialStep = -1;
let tutorialFlightTime = 0;
let currentFocusSelector = null;

function clearTutorialFocus() {
  if (currentFocusSelector) {
    focusTutorial(currentFocusSelector, false);
    currentFocusSelector = null;
  }
}

function showTutorialStep(step) {
  clearTutorialFocus();
  const def = TUTORIAL_STEPS[step];
  if (!def) return;
  tutorialStep = step;
  const isTouch = Boolean(window.matchMedia?.('(pointer: coarse)')?.matches);
  const text = isTouch ? def.touch : def.desktop;
  const nextLabel = step === TUTORIAL_STEPS.length - 1 ? 'Terminer' : 'Suivant';
  renderTutorial(step + 1, text, { nextLabel, visible: true });
  if (def.focus) {
    focusTutorial(def.focus, true);
    currentFocusSelector = def.focus;
  }
}

function finishTutorial() {
  clearTutorialFocus();
  tutorialStep = -1;
  tutorialFlightTime = 0;
  setTutorialDone();
  renderTutorial(1, '', { visible: false });
}

function advanceTutorial() {
  if (tutorialDone || tutorialStep < 0) return;
  if (tutorialStep >= TUTORIAL_STEPS.length - 1) {
    finishTutorial();
    return;
  }
  showTutorialStep(tutorialStep + 1);
}

function resetTutorial() {
  clearTutorialFocus();
  tutorialStep = -1;
  tutorialFlightTime = 0;
  tutorialDone = false;
  try {
    localStorage.removeItem(TUTORIAL_KEY);
  } catch {
    // Ignorer si localStorage est indisponible
  }
  if (appPhase === 'playing') {
    showTutorialStep(0);
  }
}

document.getElementById('btn-tutorial-next')?.addEventListener('click', advanceTutorial);
document.getElementById('btn-tutorial-skip')?.addEventListener('click', finishTutorial);

// Initialisation de l'état menu au chargement
renderTutorial(1, '', { visible: false });
menuOverlay.classList.remove('hidden');
document.body.classList.add('menu-open');
syncMenuButtons({ hasSave });
updateUI(state, mode, 100, appPhase);
startMultiplayer();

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
  if (!menuMultiplayerCheckbox?.checked) {
    stopMultiplayer();
  }
  resetNewGameConfirm();
  pauseOverlay.classList.add('hidden');
  clearTutorialFocus();
  tutorialStep = -1;
  tutorialFlightTime = 0;
  renderTutorial(1, '', { visible: false });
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
  renderPlayersList(latestPlayers);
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
  dragon.setStageScale(getStageScale(state.xp));
  showToast('Miam ! +8 XP');
  const validated = recordQuestEvent(state, 'feed_dragon', 1);
  const stateValidated = checkStateQuests(state);
  if (stateValidated.length > 0) validated.push(...stateValidated);
  if (!notifyValidatedQuests(validated)) saveState(state);
  if (tutorialStep === 0) advanceTutorial();
};
document.getElementById('btn-heal').onclick = () => {
  if (state.resources.fruit <= 0) return showToast('Pas assez de fruits !');
  state.resources.fruit -= 1;
  state.gauges.health = Math.min(100, state.gauges.health + 30);
  showToast('Dragon soigné !');
  const validated = recordQuestEvent(state, 'heal_dragon', 1);
  if (!notifyValidatedQuests(validated)) saveState(state);
  if (tutorialStep === 0) advanceTutorial();
};
document.getElementById('btn-play').onclick = () => {
  state.gauges.happiness = Math.min(100, state.gauges.happiness + 20);
  state.gauges.energy = Math.max(0, state.gauges.energy - 10);
  state.xp += 4;
  dragon.setStageScale(getStageScale(state.xp));
  showToast('Le dragon est ravi !');
  if (!notifyValidatedQuests(checkStateQuests(state))) saveState(state);
};
document.getElementById('btn-clean').onclick = () => {
  state.gauges.clean = Math.min(100, state.gauges.clean + 40);
  state.gauges.happiness = Math.min(100, state.gauges.happiness + 5);
  state.xp += 2;
  dragon.setStageScale(getStageScale(state.xp));
  showToast('Dragon tout propre !');
  if (!notifyValidatedQuests(checkStateQuests(state))) saveState(state);
};
document.getElementById('btn-sleep').onclick = () => {
  state.gauges.energy = 100;
  state.gauges.health = Math.min(100, state.gauges.health + 10);
  state.worldTime = (state.worldTime + CONFIG.TIME.sleepAdvanceHours) % 24;
  saveState(state);
  showToast('Énergie restaurée.');
  if (tutorialStep === 0) advanceTutorial();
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
  dragon.setStageScale(getStageScale(state.xp));
  qualitySelect.value = state.quality;
  applyQuality(state.quality);
  sky.setQuality(state.quality);
  setMode('nest');
  saveState(state);
  resetTutorial();
  showToast('Sauvegarde réinitialisée.');
};

// Verrous tactiles et conseil d'orientation mobile
const touchLockSelectors = ['#game-canvas', '#top-bar', '#nest-hud', '#flight-hud', '#touch-controls'];
window.addEventListener('contextmenu', (e) => {
  if (touchLockSelectors.some((sel) => e.target?.closest?.(sel))) {
    e.preventDefault();
  }
});
const preventGesture = (e) => e.preventDefault();
window.addEventListener('gesturestart', preventGesture, { passive: false });
window.addEventListener('gesturechange', preventGesture, { passive: false });

const btnFlap = document.getElementById('btn-flap');
if (btnFlap) {
  btnFlap.addEventListener('touchstart', (e) => {
    if (e.cancelable) e.preventDefault();
  }, { passive: false });
  btnFlap.addEventListener('touchend', (e) => {
    if (e.cancelable) e.preventDefault();
  }, { passive: false });
  btnFlap.addEventListener('touchcancel', () => {
    btnFlap.dispatchEvent(new Event('touchend'));
  });
}

const rotateHint = document.getElementById('rotate-hint');
function syncRotateHint() {
  if (!rotateHint) return;
  const isCoarse = Boolean(window.matchMedia?.('(pointer: coarse)')?.matches);
  const isPortrait = window.innerHeight > window.innerWidth;
  const isNarrow = window.innerWidth <= 600;
  const dismissed = document.body.classList.contains('dismiss-rotate-hint');
  rotateHint.classList.toggle('hidden', !(isCoarse && isPortrait && isNarrow && !dismissed));
}
document.getElementById('btn-dismiss-rotate')?.addEventListener('click', () => {
  document.body.classList.add('dismiss-rotate-hint');
  rotateHint?.classList.add('hidden');
});

// Resize & perte de contexte WebGL
function resize() {
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  syncRotateHint();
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
  if (document.hidden && sessionStarted && appPhase === 'playing') {
    saveState(state);
    setPaused(true);
  }
});

// Synchronisation réseau à chaque image selon la phase courante
function syncNetworkFrame(dt) {
  if (!net || net.getStatus() === 'offline') return;
  if (appPhase === 'menu') {
    localSnapshot.mode = 'menu';
    localSnapshot.x = 0;
    localSnapshot.y = 0;
    localSnapshot.z = 0;
    localSnapshot.yaw = 0;
    localSnapshot.pitch = 0;
    localSnapshot.scale = 1;
  } else {
    // En pause, conserver la position courante au nid pour éviter l'expiration TTL
    localSnapshot.mode = appPhase === 'paused' ? 'nest' : mode;
    localSnapshot.x = dragon.root.position.x;
    localSnapshot.y = dragon.root.position.y;
    localSnapshot.z = dragon.root.position.z;
    localSnapshot.yaw = dragon.root.rotation.y;
    localSnapshot.pitch = -dragon.root.rotation.x / 0.6;
    localSnapshot.scale = getStage(state.xp).scale;
  }
  net.sendState(localSnapshot);
  remotes.update(latestPlayers, net.getId?.() ?? null, dt);
}

// Boucle principale
function loop(now) {
  requestAnimationFrame(loop);
  const dt = Math.min(0.05, (now - lastTime) / 1000);
  lastTime = now;

  if (appPhase !== 'playing') {
    syncNetworkFrame(dt);
    renderer.render(scene, camera);
    return;
  }

  state.worldTime = (state.worldTime + dt * CONFIG.TIME.hoursPerSec) % 24;
  sky.update(
    state.worldTime,
    camera.position,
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
    if (tutorialStep === 1) {
      tutorialFlightTime += dt;
      if (tutorialFlightTime >= 3) advanceTutorial();
    }
  } else {
    nestCtrl.update(dt);
    nestWorld.updateParticles(dt);
  }
  updateUI(state, mode, staminaPct, appPhase);
  notifyValidatedQuests(flightValidated);

  syncNetworkFrame(dt);

  renderer.render(scene, camera);
}
requestAnimationFrame(loop);
