import { CONFIG } from './config.js';
import { getActiveQuestView } from './quests.js';

export function getStage(xp) {
  let current = CONFIG.STAGES[0];
  for (const s of CONFIG.STAGES) if (xp >= s.minXp) current = s;
  return current;
}

// Calcule l'échelle continue du dragon par interpolation linéaire entre paliers d'XP
export function getStageScale(xp) {
  const stages = CONFIG.STAGES;
  const fallbackScale = Number.isFinite(stages?.[0]?.scale) ? stages[0].scale : 1;
  if (!Number.isFinite(xp) || !stages || stages.length === 0) return fallbackScale;

  let idx = 0;
  for (let i = 0; i < stages.length; i++) {
    if (xp >= stages[i].minXp) idx = i;
  }

  const current = stages[idx];
  let scale = current.scale;

  if (CONFIG.GROWTH?.enabled && idx + 1 < stages.length) {
    const next = stages[idx + 1];
    const span = next.minXp - current.minXp;
    if (span > 0) {
      const t = Math.max(0, Math.min(1, (xp - current.minXp) / span));
      scale = current.scale + (next.scale - current.scale) * t;
    }
  }

  const maxScale = CONFIG.GROWTH?.maxScale;
  if (Number.isFinite(maxScale)) scale = Math.min(scale, maxScale);
  return Number.isFinite(scale) ? scale : fallbackScale;
}

function getGaugeColor(pct) {
  if (pct >= 40) return '#4ade80';
  if (pct >= 20) return '#facc15';
  return '#ef4444';
}

function setDisabled(id, disabled) {
  const el = document.getElementById(id);
  if (el) el.disabled = Boolean(disabled);
}

// Met à jour l'encart de quête active dans le HUD
function renderQuest(state) {
  const view = getActiveQuestView(state);
  const titleEl = document.getElementById('quest-title');
  const rewardEl = document.getElementById('quest-reward');
  const fillEl = document.getElementById('quest-fill');

  if (titleEl) {
    titleEl.textContent = view.allDone
      ? view.title
      : `${view.title} (${view.current}/${view.target})`;
  }
  if (rewardEl) {
    rewardEl.textContent = view.rewardText || '';
  }
  if (fillEl) {
    fillEl.style.width = `${view.pct}%`;
  }
}

export function updateUI(state, mode, staminaPct = 100, appPhase = 'playing') {
  document.body.classList.toggle('menu-open', appPhase === 'menu');
  if (appPhase !== 'playing') {
    if (appPhase === 'menu') {
      document.getElementById('quest-panel')?.classList.add('hidden');
      document.getElementById('nest-hud')?.classList.add('hidden');
      document.getElementById('flight-hud')?.classList.add('hidden');
    }
    return;
  }

  const stage = getStage(state.xp);
  document.getElementById('dragon-stage').textContent = stage.label;
  document.getElementById('dragon-xp').textContent = `XP : ${Math.floor(state.xp)}`;
  document.getElementById('res-meat').textContent = state.resources.meat;
  document.getElementById('res-fruit').textContent = state.resources.fruit;
  document.getElementById('res-coins').textContent = state.resources.coins;

  const questPanel = document.getElementById('quest-panel');
  if (questPanel && questPanel.classList.contains('hidden')) {
    questPanel.classList.remove('hidden');
  }
  renderQuest(state);

  for (const k of ['hunger', 'energy', 'health', 'happiness', 'clean']) {
    const el = document.getElementById(`g-${k}`);
    if (el) {
      const val = state.gauges[k];
      el.style.width = `${Math.round(val)}%`;
      el.style.backgroundColor = getGaugeColor(val);
    }
  }

  const st = document.getElementById('stamina-fill');
  if (st) st.style.width = `${Math.round(staminaPct)}%`;

  const fh = document.getElementById('flight-health-fill');
  if (fh) {
    fh.style.width = `${Math.round(state.gauges.health)}%`;
    fh.classList.toggle('low', state.gauges.health < 20);
  }

  const coins = state.resources.coins;
  setDisabled('btn-feed', state.resources.meat <= 0);
  setDisabled('btn-heal', state.resources.fruit <= 0);
  setDisabled('btn-buy-meat', coins < CONFIG.SHOP.meat.cost);
  setDisabled('btn-buy-fruit', coins < CONFIG.SHOP.fruit.cost);

  const staminaCfg = CONFIG.SHOP.stamina;
  const staminaLvl = state.upgrades?.staminaLevel || 0;
  const isMaxStamina = staminaLvl >= staminaCfg.maxLevel;
  const staminaCost = staminaCfg.baseCost + staminaLvl * staminaCfg.stepCost;
  const btnUpgrade = document.getElementById('btn-upgrade-stamina');
  if (btnUpgrade) {
    btnUpgrade.disabled = isMaxStamina || coins < staminaCost;
    btnUpgrade.textContent = isMaxStamina
      ? 'Endurance MAX'
      : `Endurance +${staminaCfg.gainPerLevel} (${staminaCost} 🪙)`;
  }

  document.getElementById('nest-hud').classList.toggle('hidden', mode !== 'nest');
  document.getElementById('flight-hud').classList.toggle('hidden', mode !== 'flight');
}

// Affiche les boutons du menu principal selon la présence d'une sauvegarde
export function syncMenuButtons({ hasSave }) {
  const playBtn = document.getElementById('btn-menu-play');
  const continueBtn = document.getElementById('btn-menu-continue');
  const newBtn = document.getElementById('btn-menu-new');
  if (playBtn) playBtn.classList.toggle('hidden', Boolean(hasSave));
  if (continueBtn) continueBtn.classList.toggle('hidden', !hasSave);
  if (newBtn) newBtn.classList.toggle('hidden', !hasSave);
}

// Synchronise les contrôles audio du menu pause avec l'état courant
export function syncPauseAudio(state) {
  const a = state.audio;
  const master = document.getElementById('pause-master');
  const sfx = document.getElementById('pause-sfx');
  const ambient = document.getElementById('pause-ambient');
  const muteBtn = document.getElementById('btn-pause-mute');
  if (master) master.value = String(Math.round(a.masterVolume * 100));
  if (sfx) sfx.value = String(Math.round(a.sfxVolume * 100));
  if (ambient) ambient.value = String(Math.round(a.ambientVolume * 100));
  if (muteBtn) muteBtn.textContent = a.muted ? 'Son coupé' : 'Son actif';
}

// Affiche ou masque la bannière du tutoriel contextuel
export function renderTutorial(step, text, { nextLabel = 'Suivant', visible = true } = {}) {
  const banner = document.getElementById('tutorial-banner');
  const stepEl = document.getElementById('tutorial-step');
  const textEl = document.getElementById('tutorial-text');
  const nextBtn = document.getElementById('btn-tutorial-next');
  if (visible) {
    if (stepEl) stepEl.textContent = `Étape ${step}/4`;
    if (textEl) textEl.textContent = text;
    if (nextBtn) nextBtn.textContent = nextLabel;
  }
  if (banner) banner.classList.toggle('hidden', !visible);
  document.body.classList.toggle('tutorial-open', Boolean(visible));
}

// Ajoute ou retire le contour de mise en avant tutoriel sur un élément
export function focusTutorial(selector, active) {
  if (!selector) return;
  const el = document.querySelector(selector);
  if (el) el.classList.toggle('tutorial-focus', Boolean(active));
}

let toastTimer = null;
let isImportantToastActive = false;
const importantQueue = [];

function displayToastElement(msg, variant, duration, onDone) {
  const el = document.getElementById('toast');
  if (!el) {
    isImportantToastActive = false;
    importantQueue.length = 0;
    return;
  }
  clearTimeout(toastTimer);
  el.classList.remove('toast-quest', 'toast-danger', 'hidden');
  if (variant === 'quest' || variant === 'toast-quest') el.classList.add('toast-quest');
  else if (variant === 'danger' || variant === 'toast-danger') el.classList.add('toast-danger');
  el.textContent = msg;

  toastTimer = setTimeout(() => {
    el.classList.add('hidden');
    el.classList.remove('toast-quest', 'toast-danger');
    onDone();
  }, duration);
}

function displayNextImportantToast() {
  if (importantQueue.length === 0) {
    isImportantToastActive = false;
    toastTimer = null;
    return;
  }
  isImportantToastActive = true;
  const { msg, variant } = importantQueue.shift();
  displayToastElement(msg, variant, 2800, displayNextImportantToast);
}

// Affiche un toast temporaire ; les toasts importants passent en file FIFO
export function showToast(msg, options = {}) {
  const { important = false, variant = '' } = options;
  if (important) {
    importantQueue.push({ msg, variant });
    if (!isImportantToastActive) {
      displayNextImportantToast();
    }
    return;
  }
  if (isImportantToastActive) return;
  displayToastElement(msg, variant, 1800, () => {
    toastTimer = null;
  });
}
