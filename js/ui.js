import { CONFIG } from './config.js';

export function getStage(xp) {
  let current = CONFIG.STAGES[0];
  for (const s of CONFIG.STAGES) if (xp >= s.minXp) current = s;
  return current;
}

export function updateUI(state, mode, staminaPct = 100) {
  const stage = getStage(state.xp);
  document.getElementById('dragon-stage').textContent = stage.label;
  document.getElementById('dragon-xp').textContent = `XP : ${Math.floor(state.xp)}`;
  document.getElementById('res-meat').textContent = state.resources.meat;
  document.getElementById('res-fruit').textContent = state.resources.fruit;
  document.getElementById('res-coins').textContent = state.resources.coins;

  for (const k of ['hunger', 'energy', 'health', 'happiness', 'clean']) {
    const el = document.getElementById(`g-${k}`);
    if (el) el.style.width = `${Math.round(state.gauges[k])}%`;
  }
  const st = document.getElementById('stamina-fill');
  if (st) st.style.width = `${Math.round(staminaPct)}%`;

  document.getElementById('nest-hud').classList.toggle('hidden', mode !== 'nest');
  document.getElementById('flight-hud').classList.toggle('hidden', mode !== 'flight');
}

let toastTimer;
export function showToast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('hidden'), 1800);
}
