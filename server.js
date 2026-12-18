'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const ROOT_DIR = path.resolve(__dirname);
const DEFAULT_PORT = 8080;
const MAX_BODY_BYTES = 4096;
const PLAYER_TTL_MS = 15000;
const MAX_NAME_LENGTH = 20;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.md': 'text/markdown; charset=utf-8',
};

const NO_CACHE_EXTENSIONS = new Set(['.html', '.js', '.css']);

/** @type {Map<string, { id: string, token: string, name: string, mode: string, x: number, y: number, z: number, yaw: number, pitch: number, scale: number, lastSeen: number }>} */
const players = new Map();

/**
 * Résout le port d'écoute depuis la variable d'environnement PORT.
 */
function getPort() {
  const raw = process.env.PORT;
  if (!raw) return DEFAULT_PORT;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 65535) {
    return DEFAULT_PORT;
  }
  return parsed;
}

/**
 * Génère un identifiant unique (crypto.randomUUID en Node 24+, repli sinon).
 */
function generateId() {
  if (globalThis.crypto && typeof globalThis.crypto.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Génère un jeton de session aléatoire.
 */
function generateToken() {
  if (globalThis.crypto && typeof globalThis.crypto.getRandomValues === 'function') {
    const bytes = new Uint8Array(24);
    globalThis.crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  }
  return `${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;
}

/**
 * Nettoie un nom de joueur : retire les caractères de contrôle, limite à 20 caractères,
 * et retourne « Dragon » si vide.
 */
function sanitizeName(rawName, fallback = 'Dragon') {
  if (typeof rawName !== 'string') return fallback;
  const cleaned = rawName
    .replace(/[\x00-\x1F\x7F]/g, '')
    .trim()
    .slice(0, MAX_NAME_LENGTH);
  return cleaned.length > 0 ? cleaned : fallback;
}

/**
 * Supprime les joueurs inactifs depuis plus de PLAYER_TTL_MS millisecondes.
 */
function purgeExpiredPlayers(now = Date.now()) {
  for (const [id, player] of players) {
    if (now - player.lastSeen > PLAYER_TTL_MS) {
      players.delete(id);
    }
  }
}

/**
 * Envoie une réponse JSON UTF-8.
 */
function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

/**
 * Envoie une réponse texte simple (erreurs HTTP).
 */
function sendText(res, statusCode, message) {
  res.writeHead(statusCode, {
    'Content-Type': 'text/plain; charset=utf-8',
    'Content-Length': Buffer.byteLength(message),
  });
  res.end(message);
}

/**
 * Lit et parse un corps JSON en respectant la limite stricte de 4 Ko.
 */
function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const contentLength = Number.parseInt(req.headers['content-length'] || '', 10);
    if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) {
      reject({ status: 413, message: 'Payload Too Large' });
      req.resume();
      return;
    }

    const chunks = [];
    let totalBytes = 0;
    let settled = false;

    req.on('data', (chunk) => {
      if (settled) return;
      totalBytes += chunk.length;
      if (totalBytes > MAX_BODY_BYTES) {
        settled = true;
        reject({ status: 413, message: 'Payload Too Large' });
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      if (settled) return;
      settled = true;
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        const data = JSON.parse(raw);
        if (!data || typeof data !== 'object' || Array.isArray(data)) {
          reject({ status: 400, message: 'Invalid JSON object' });
          return;
        }
        resolve(data);
      } catch {
        reject({ status: 400, message: 'Invalid JSON' });
      }
    });

    req.on('error', () => {
      if (settled) return;
      settled = true;
      reject({ status: 400, message: 'Request error' });
    });
  });
}

/**
 * Valide l'objet d'état envoyé par un joueur.
 */
function isFiniteNumber(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

function validateState(state) {
  if (!state || typeof state !== 'object' || Array.isArray(state)) {
    return false;
  }
  if (state.mode !== 'nest' && state.mode !== 'flight') {
    return false;
  }
  if (
    !isFiniteNumber(state.x) ||
    !isFiniteNumber(state.y) ||
    !isFiniteNumber(state.z) ||
    !isFiniteNumber(state.yaw) ||
    !isFiniteNumber(state.pitch) ||
    !isFiniteNumber(state.scale)
  ) {
    return false;
  }
  if (state.name !== undefined && typeof state.name !== 'string') {
    return false;
  }
  return true;
}

/**
 * Gère POST /api/join.
 */
async function handleJoin(req, res) {
  const body = await readJsonBody(req);
  const name = sanitizeName(body.name, 'Dragon');
  const id = generateId();
  const token = generateToken();
  const now = Date.now();

  players.set(id, {
    id,
    token,
    name,
    mode: 'nest',
    x: 0,
    y: 0,
    z: 0,
    yaw: 0,
    pitch: 0,
    scale: 1,
    lastSeen: now,
  });

  sendJson(res, 200, { id, token });
}

/**
 * Gère POST /api/state.
 */
async function handleState(req, res) {
  const body = await readJsonBody(req);
  const { id, token, state } = body;

  if (typeof id !== 'string' || !id || typeof token !== 'string' || !token || !validateState(state)) {
    sendJson(res, 400, { error: 'Invalid state payload' });
    return;
  }

  const player = players.get(id);
  if (!player || player.token !== token) {
    sendJson(res, 403, { error: 'Forbidden' });
    return;
  }

  player.lastSeen = Date.now();
  player.mode = state.mode;
  player.x = state.x;
  player.y = state.y;
  player.z = state.z;
  player.yaw = state.yaw;
  player.pitch = state.pitch;
  player.scale = state.scale;
  if (state.name !== undefined) {
    player.name = sanitizeName(state.name, player.name);
  }

  res.writeHead(204);
  res.end();
}

/**
 * Gère GET /api/players?id=<id>.
 */
function handlePlayers(urlObj, res) {
  const now = Date.now();
  purgeExpiredPlayers(now);

  const requesterId = urlObj.searchParams.get('id') || '';
  const list = [];

  for (const player of players.values()) {
    if (player.id === requesterId) continue;
    list.push({
      id: player.id,
      name: player.name,
      mode: player.mode,
      x: player.x,
      y: player.y,
      z: player.z,
      yaw: player.yaw,
      pitch: player.pitch,
      scale: player.scale,
      ageMs: now - player.lastSeen,
    });
  }

  sendJson(res, 200, { players: list });
}

/**
 * Gère GET /api/health.
 */
function handleHealth(res) {
  purgeExpiredPlayers(Date.now());
  sendJson(res, 200, { ok: true, players: players.size });
}

/**
 * Sert un fichier statique depuis ROOT_DIR avec protection contre la traversée de répertoire.
 */
function handleStatic(pathname, res) {
  const requested = pathname === '/' ? '/index.html' : pathname;
  if (requested.includes('\0')) {
    sendText(res, 403, 'Forbidden');
    return;
  }

  // Résolution stricte à l'intérieur du dossier du projet
  const relativePath = requested.replace(/^\/+/, '');
  const resolvedPath = path.resolve(ROOT_DIR, relativePath);

  if (resolvedPath === ROOT_DIR || !resolvedPath.startsWith(ROOT_DIR + path.sep)) {
    sendText(res, 403, 'Forbidden');
    return;
  }

  fs.stat(resolvedPath, (statErr, stats) => {
    if (statErr || !stats.isFile()) {
      sendText(res, 404, 'Not Found');
      return;
    }

    const ext = path.extname(resolvedPath).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';
    const headers = {
      'Content-Type': contentType,
      'Content-Length': stats.size,
    };

    if (NO_CACHE_EXTENSIONS.has(ext)) {
      headers['Cache-Control'] = 'no-cache';
    }

    res.writeHead(200, headers);
    const stream = fs.createReadStream(resolvedPath);
    stream.on('error', () => {
      if (!res.headersSent) {
        sendText(res, 500, 'Internal Server Error');
      } else {
        res.destroy();
      }
    });
    stream.pipe(res);
  });
}

/**
 * Routeur principal HTTP.
 */
async function requestHandler(req, res) {
  let urlObj;
  let pathname;
  try {
    urlObj = new URL(req.url || '/', 'http://localhost');
    pathname = decodeURIComponent(urlObj.pathname);
  } catch {
    sendText(res, 400, 'Bad Request');
    return;
  }

  if (req.method === 'POST') {
    try {
      if (pathname === '/api/join') {
        await handleJoin(req, res);
        return;
      }
      if (pathname === '/api/state') {
        await handleState(req, res);
        return;
      }
      sendText(res, 405, 'Method Not Allowed');
      return;
    } catch (err) {
      const status = err && err.status ? err.status : 400;
      const message = err && err.message ? err.message : 'Bad Request';
      sendJson(res, status, { error: message });
      return;
    }
  }

  if (req.method !== 'GET') {
    sendText(res, 405, 'Method Not Allowed');
    return;
  }

  if (pathname === '/api/players') {
    handlePlayers(urlObj, res);
    return;
  }

  if (pathname === '/api/health') {
    handleHealth(res);
    return;
  }

  handleStatic(pathname, res);
}

const port = getPort();
const server = http.createServer((req, res) => {
  requestHandler(req, res).catch(() => {
    if (!res.headersSent) {
      sendText(res, 500, 'Internal Server Error');
    }
  });
});

server.listen(port, '0.0.0.0', () => {
  console.log(`Dragon Skies server on http://0.0.0.0:${port}`);
});

function shutdown() {
  server.close(() => {
    process.exit(0);
  });
  // Fermeture forcée des connexions persistantes si le serveur tarde à s'arrêter
  if (typeof server.closeAllConnections === 'function') {
    server.closeAllConnections();
  }
  setTimeout(() => process.exit(0), 2000).unref();
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
