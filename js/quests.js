import { CONFIG } from './config.js';

function ensureQuestStructure(state) {
  if (!state.quests || typeof state.quests !== 'object') {
    state.quests = { activeId: null, completed: [], progress: {} };
  }
  if (!Array.isArray(state.quests.completed)) {
    state.quests.completed = [];
  }
  if (!state.quests.progress || typeof state.quests.progress !== 'object') {
    state.quests.progress = {};
  }
  return state.quests;
}

function findQuestById(id) {
  return CONFIG.QUESTS.find((q) => q.id === id) || null;
}

function isStateQuestSatisfied(state, quest) {
  if (quest.mode !== 'state') return false;
  if (typeof quest.xp === 'number') {
    return (state.xp || 0) >= quest.xp;
  }
  return false;
}

function formatRewardText(reward) {
  if (!reward) return '';
  const parts = [];
  if (reward.xp > 0) parts.push(`+${reward.xp} XP`);
  if (reward.coins > 0) parts.push(`+${reward.coins} pièces`);
  return parts.join(' · ');
}

function completeQuest(state, quest) {
  const quests = ensureQuestStructure(state);
  if (quests.completed.includes(quest.id)) return null;

  quests.completed.push(quest.id);

  const xpGain = quest.reward?.xp || 0;
  const coinGain = quest.reward?.coins || 0;
  state.xp = (state.xp || 0) + xpGain;

  if (!state.resources || typeof state.resources !== 'object') {
    state.resources = { meat: 0, fruit: 0, coins: 0 };
  }
  state.resources.coins = (state.resources.coins || 0) + coinGain;

  quests.activeId = null;
  return {
    id: quest.id,
    title: quest.title,
    reward: { xp: xpGain, coins: coinGain },
  };
}

/**
 * Garanti qu'une quête valide et non terminée est active, ou met activeId à null si toutes sont finies.
 */
export function ensureActiveQuest(state) {
  const quests = ensureQuestStructure(state);
  const current = typeof quests.activeId === 'string' ? findQuestById(quests.activeId) : null;

  if (current && !quests.completed.includes(current.id)) {
    return current;
  }

  const next = CONFIG.QUESTS.find((q) => !quests.completed.includes(q.id)) || null;
  quests.activeId = next ? next.id : null;
  return next;
}

/**
 * Valide en chaîne les quêtes à condition d'état (mode 'state') déjà satisfaites.
 */
export function checkStateQuests(state) {
  const validated = [];
  let active = ensureActiveQuest(state);

  while (active && active.mode === 'state' && isStateQuestSatisfied(state, active)) {
    const entry = completeQuest(state, active);
    if (entry) {
      validated.push(entry);
    }
    active = ensureActiveQuest(state);
  }

  return validated;
}

/**
 * Enregistre un événement de jeu sur la quête active et retourne les quêtes nouvellement validées.
 */
export function recordQuestEvent(state, eventType, amount = 1) {
  if (!Number.isFinite(amount) || amount <= 0) return [];

  const quests = ensureQuestStructure(state);
  const active = ensureActiveQuest(state);
  if (!active || active.event !== eventType || quests.completed.includes(active.id)) {
    return [];
  }

  const prev = Number.isFinite(quests.progress[active.id]) ? quests.progress[active.id] : 0;
  const next = Math.min(active.target, prev + amount);
  quests.progress[active.id] = next;

  if (next < active.target) {
    return [];
  }

  const validated = [];
  const entry = completeQuest(state, active);
  if (entry) {
    validated.push(entry);
  }
  ensureActiveQuest(state);
  validated.push(...checkStateQuests(state));
  return validated;
}

/**
 * Retourne les données formatées de la quête active pour l'affichage HUD.
 */
export function getActiveQuestView(state) {
  const quests = ensureQuestStructure(state);
  const active = ensureActiveQuest(state);

  if (!active) {
    return {
      id: null,
      title: 'Toutes les quêtes terminées',
      desc: 'Tous les objectifs sont accomplis.',
      current: 0,
      target: 0,
      pct: 100,
      rewardText: '',
      allDone: true,
    };
  }

  const target = active.mode === 'state' ? active.xp : active.target;
  const rawCurrent = active.mode === 'state'
    ? (state.xp || 0)
    : (quests.progress[active.id] || 0);
  const clamped = Math.min(target, Math.max(0, rawCurrent));
  const current = Math.floor(clamped);
  const pct = target > 0 ? Math.min(100, Math.round((clamped / target) * 100)) : 100;

  return {
    id: active.id,
    title: active.title,
    desc: active.desc,
    current,
    target,
    pct,
    rewardText: formatRewardText(active.reward),
    allDone: false,
  };
}
