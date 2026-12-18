/**
 * Client réseau HTTP (polling même origine) pour le multijoueur LAN de Dragon Skies.
 * Aucune dépendance externe.
 */

const PLAYER_NAME_STORAGE_KEY = 'dragon_skies_player_name';
const DEFAULT_PLAYER_NAME = 'Dragon';
const MAX_PLAYER_NAME_LENGTH = 20;
const STATE_SEND_INTERVAL_MS = 150;
const PLAYERS_POLL_INTERVAL_MS = 300;

/**
 * Nettoie un pseudo : supprime les caractères de contrôle, coupe à 20 caractères
 * et applique « Dragon » par défaut si vide.
 * @param {unknown} rawName
 * @returns {string}
 */
function sanitizePlayerName(rawName) {
  if (typeof rawName !== 'string') return DEFAULT_PLAYER_NAME;
  const cleaned = rawName
    .replace(/[\x00-\x1F\x7F]/g, '')
    .trim()
    .slice(0, MAX_PLAYER_NAME_LENGTH);
  return cleaned.length > 0 ? cleaned : DEFAULT_PLAYER_NAME;
}

/**
 * Lit le pseudo mémorisé dans localStorage (nettoyé, ≤ 20 caractères, défaut « Dragon »).
 * @returns {string}
 */
export function loadPlayerName() {
  try {
    const stored = globalThis.localStorage?.getItem(PLAYER_NAME_STORAGE_KEY);
    return sanitizePlayerName(stored);
  } catch {
    return DEFAULT_PLAYER_NAME;
  }
}

/**
 * Enregistre le pseudo dans localStorage après nettoyage (≤ 20 caractères, défaut « Dragon »).
 * @param {unknown} name
 * @returns {string} Le pseudo effectivement enregistré.
 */
export function savePlayerName(name) {
  const cleanName = sanitizePlayerName(name);
  try {
    globalThis.localStorage?.setItem(PLAYER_NAME_STORAGE_KEY, cleanName);
  } catch {
    // Stockage local indisponible (navigation privée, quota, etc.)
  }
  return cleanName;
}

/**
 * Normalise un instantané d'état joueur avant envoi.
 * @param {Record<string, unknown>} snapshot
 * @param {string} fallbackName
 */
function normalizeSnapshot(snapshot, fallbackName) {
  const num = (value, fallback) =>
    typeof value === 'number' && Number.isFinite(value) ? value : fallback;

  const mode =
    snapshot.mode === 'flight' || snapshot.mode === 'menu' ? snapshot.mode : 'nest';

  return {
    mode,
    x: num(snapshot.x, 0),
    y: num(snapshot.y, 0),
    z: num(snapshot.z, 0),
    yaw: num(snapshot.yaw, 0),
    pitch: num(snapshot.pitch, 0),
    scale: num(snapshot.scale, 1),
    name: snapshot.name !== undefined ? sanitizePlayerName(snapshot.name) : fallbackName,
  };
}

/**
 * Crée un client réseau léger pour communiquer avec server.js.
 * @param {object} [options]
 * @param {string} [options.name]
 * @param {(players: Array<object>) => void} [options.onPlayers]
 * @param {(status: string) => void} [options.onStatus]
 */
export function createNetClient({ name, onPlayers, onStatus } = {}) {
  const playerName = sanitizePlayerName(name);

  let status = 'offline';
  let active = false;
  let sessionSeq = 0;
  let credentials = null; // { id, token }
  let latestSnapshot = null;

  let stateTimerId = null;
  let playersTimerId = null;
  let stateInflight = false;
  let playersInflight = false;
  let rejoinAttempted = false;
  let rejoinInflight = false;

  function notifyStatus(nextStatus) {
    status = nextStatus;
    if (typeof onStatus === 'function') {
      try {
        onStatus(nextStatus);
      } catch {
        // Ne jamais laisser un callback utilisateur casser la boucle réseau
      }
    }
  }

  function clearTimers() {
    if (stateTimerId !== null) {
      clearInterval(stateTimerId);
      stateTimerId = null;
    }
    if (playersTimerId !== null) {
      clearInterval(playersTimerId);
      playersTimerId = null;
    }
  }

  function stop() {
    active = false;
    sessionSeq += 1;
    clearTimers();
    credentials = null;
    latestSnapshot = null;
    stateInflight = false;
    playersInflight = false;
    rejoinAttempted = false;
    rejoinInflight = false;
    if (status !== 'offline') {
      notifyStatus('offline');
    }
  }

  function handleFatalFailure() {
    active = false;
    sessionSeq += 1;
    clearTimers();
    credentials = null;
    latestSnapshot = null;
    stateInflight = false;
    playersInflight = false;
    rejoinAttempted = false;
    rejoinInflight = false;
    notifyStatus('offline');
  }

  /**
   * Effectue une requête POST /api/join et met à jour les identifiants si la session reste active.
   * @param {number} currentSeq
   * @returns {Promise<boolean>}
   */
  async function performJoin(currentSeq) {
    const response = await fetch('/api/join', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: playerName }),
    });

    if (currentSeq !== sessionSeq || !active) {
      return false;
    }

    if (response.status === 403 || response.status === 404 || !response.ok) {
      return false;
    }

    const data = await response.json();
    if (currentSeq !== sessionSeq || !active) {
      return false;
    }

    if (!data || typeof data.id !== 'string' || typeof data.token !== 'string') {
      return false;
    }

    credentials = { id: data.id, token: data.token };
    return true;
  }

  /**
   * Tente une unique re-jointure après un rejet 403/404 sur /api/state.
   * @param {number} currentSeq
   * @returns {Promise<boolean>}
   */
  async function attemptRejoin(currentSeq) {
    rejoinInflight = true;
    try {
      return await performJoin(currentSeq);
    } catch {
      return false;
    } finally {
      if (currentSeq === sessionSeq) {
        rejoinInflight = false;
      }
    }
  }

  async function flushState() {
    if (!active || !credentials || stateInflight || !latestSnapshot) {
      return;
    }

    const currentSeq = sessionSeq;
    const { id, token } = credentials;
    const state = latestSnapshot;
    stateInflight = true;

    try {
      const response = await fetch('/api/state', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, token, state }),
      });

      if (currentSeq !== sessionSeq || !active) {
        return;
      }

      if (response.status === 403 || response.status === 404) {
        if (!rejoinAttempted) {
          rejoinAttempted = true;
          const rejoined = await attemptRejoin(currentSeq);
          if (currentSeq !== sessionSeq || !active) {
            return;
          }
          if (rejoined) {
            return;
          }
        }
        handleFatalFailure();
        return;
      }

      if (!response.ok) {
        handleFatalFailure();
      }
    } catch {
      if (currentSeq === sessionSeq && active) {
        handleFatalFailure();
      }
    } finally {
      if (currentSeq === sessionSeq) {
        stateInflight = false;
      }
    }
  }

  async function pollPlayers() {
    if (!active || !credentials || playersInflight || rejoinInflight) {
      return;
    }

    const currentSeq = sessionSeq;
    const { id } = credentials;
    playersInflight = true;

    try {
      const response = await fetch(`/api/players?id=${encodeURIComponent(id)}`, {
        method: 'GET',
        cache: 'no-store',
      });

      if (currentSeq !== sessionSeq || !active) {
        return;
      }

      if (response.status === 403 || response.status === 404 || !response.ok) {
        if ((response.status === 403 || response.status === 404) && rejoinInflight) {
          return;
        }
        handleFatalFailure();
        return;
      }

      const data = await response.json();
      if (currentSeq !== sessionSeq || !active) {
        return;
      }

      const list = Array.isArray(data?.players) ? data.players : [];
      if (typeof onPlayers === 'function') {
        try {
          onPlayers(list);
        } catch {
          // Ne jamais laisser un callback utilisateur casser la boucle réseau
        }
      }
    } catch {
      if (currentSeq === sessionSeq && active) {
        handleFatalFailure();
      }
    } finally {
      if (currentSeq === sessionSeq) {
        playersInflight = false;
      }
    }
  }

  async function start() {
    stop();
    active = true;
    rejoinAttempted = false;
    const currentSeq = sessionSeq;
    notifyStatus('connecting');

    try {
      const joined = await performJoin(currentSeq);
      if (currentSeq !== sessionSeq || !active) {
        return;
      }

      if (!joined) {
        handleFatalFailure();
        return;
      }

      notifyStatus('online');

      // Instantané par défaut pour exister côté serveur avant le premier frame du monde
      if (latestSnapshot === null) {
        latestSnapshot = normalizeSnapshot(
          { mode: 'nest', x: 0, y: 0, z: 0, yaw: 0, pitch: 0, scale: 1 },
          playerName,
        );
      }
      flushState();

      stateTimerId = setInterval(() => {
        flushState();
      }, STATE_SEND_INTERVAL_MS);

      playersTimerId = setInterval(() => {
        pollPlayers();
      }, PLAYERS_POLL_INTERVAL_MS);
    } catch {
      if (currentSeq === sessionSeq && active) {
        handleFatalFailure();
      }
    }
  }

  function sendState(snapshot) {
    if (!snapshot || typeof snapshot !== 'object') {
      return;
    }
    latestSnapshot = normalizeSnapshot(snapshot, playerName);
  }

  function getStatus() {
    return status;
  }

  function getName() {
    return playerName;
  }

  function getId() {
    return credentials ? credentials.id : null;
  }

  return {
    start,
    stop,
    sendState,
    getStatus,
    getName,
    getId,
  };
}
