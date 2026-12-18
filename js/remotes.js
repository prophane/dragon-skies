import * as THREE from '../lib/three.module.js';

const LABEL_WIDTH = 256;
const LABEL_HEIGHT = 64;
const FLIGHT_ANIM_OPTS = { flapSpeed: 6, glide: false };
const NEST_ANIM_OPTS = { flapSpeed: 2.2, glide: true };

/**
 * Retourne un nombre fini ou une valeur de repli.
 * @param {unknown} value
 * @param {number} fallback
 * @returns {number}
 */
function finiteOr(value, fallback) {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/**
 * Dessine un rectangle aux coins arrondis sur un contexte 2D.
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} x
 * @param {number} y
 * @param {number} w
 * @param {number} h
 * @param {number} r
 */
function drawRoundedRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

/**
 * Crée une étiquette pseudo 3D (Sprite + CanvasTexture) au-dessus du dragon.
 * @param {unknown} rawName
 * @returns {THREE.Sprite}
 */
function createNameLabel(rawName) {
  const canvas = document.createElement('canvas');
  canvas.width = LABEL_WIDTH;
  canvas.height = LABEL_HEIGHT;

  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, LABEL_WIDTH, LABEL_HEIGHT);

    drawRoundedRect(ctx, 6, 8, LABEL_WIDTH - 12, LABEL_HEIGHT - 16, 14);
    ctx.fillStyle = 'rgba(15, 25, 38, 0.82)';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
    ctx.stroke();

    const baseName = typeof rawName === 'string' && rawName.trim() ? rawName.trim() : 'Dragon';
    ctx.font = 'bold 26px system-ui, -apple-system, sans-serif';
    ctx.fillStyle = '#f8fafc';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    let displayName = baseName.slice(0, 20);
    while (displayName.length > 1 && ctx.measureText(displayName).width > LABEL_WIDTH - 32) {
      displayName = `${displayName.slice(0, -2)}…`;
    }
    ctx.fillText(displayName, LABEL_WIDTH / 2, LABEL_HEIGHT / 2 + 1);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;

  const material = new THREE.SpriteMaterial({
    map: texture,
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });

  const sprite = new THREE.Sprite(material);
  sprite.position.set(0, 2.5, 1.0);
  sprite.scale.set(3.2, 0.8, 1);
  sprite.renderOrder = 10;
  return sprite;
}

/**
 * Libère les géométries, matériaux et textures d'un matériau Three.js.
 * @param {THREE.Material} material
 */
function disposeMaterial(material) {
  if (!material) return;
  if (material.map && typeof material.map.dispose === 'function') {
    material.map.dispose();
  }
  if (typeof material.dispose === 'function') {
    material.dispose();
  }
}

/**
 * Crée le gestionnaire des dragons distants dans la scène Three.js.
 * @param {THREE.Scene} scene
 * @param {{ createDragon: () => any, getStageScale?: (value: number) => number }} helpers
 */
export function createRemotePlayers(scene, helpers = {}) {
  const { createDragon, getStageScale } = helpers;
  /** @type {Map<string, { root: THREE.Group, dragon: any, label: THREE.Sprite, lastMode: string }>} */
  const entries = new Map();
  const activeIds = new Set();

  function disposeEntry(entry) {
    scene.remove(entry.root);
    entry.root.traverse((obj) => {
      if (obj.geometry && typeof obj.geometry.dispose === 'function') {
        obj.geometry.dispose();
      }
      if (Array.isArray(obj.material)) {
        for (let i = 0; i < obj.material.length; i++) {
          disposeMaterial(obj.material[i]);
        }
      } else if (obj.material) {
        disposeMaterial(obj.material);
      }
    });
  }

  function createEntry(player) {
    const dragon = createDragon();
    const root = dragon.root;
    root.rotation.order = 'YXZ';

    const label = createNameLabel(player.name);
    root.add(label);
    scene.add(root);

    return {
      root,
      dragon,
      label,
      lastMode: 'nest',
    };
  }

  /**
   * Met à jour la position, l'orientation, l'échelle et l'animation des dragons distants.
   * @param {Array<object>} players
   * @param {string | null} selfId
   * @param {number} dt
   */
  function update(players, selfId, dt) {
    const list = Array.isArray(players) ? players : [];
    activeIds.clear();

    for (let i = 0; i < list.length; i++) {
      const player = list[i];
      if (!player || typeof player.id !== 'string' || player.id === selfId) {
        continue;
      }

      activeIds.add(player.id);
      let entry = entries.get(player.id);
      if (!entry) {
        entry = createEntry(player);
        entries.set(player.id, entry);
      }

      entry.root.position.set(
        finiteOr(player.x, 0),
        finiteOr(player.y, 0),
        finiteOr(player.z, 0)
      );

      const yaw = finiteOr(player.yaw, 0);
      const pitch = finiteOr(player.pitch, 0);
      entry.root.rotation.y = yaw;
      entry.root.rotation.x = -pitch * 0.6;

      const rawScale = finiteOr(player.scale, 1);
      const scale = typeof getStageScale === 'function' ? getStageScale(rawScale) : rawScale;
      entry.dragon.setStageScale(scale);

      const mode = player.mode === 'flight' ? 'flight' : 'nest';
      entry.lastMode = mode;
      entry.dragon.animate(dt, mode === 'flight' ? FLIGHT_ANIM_OPTS : NEST_ANIM_OPTS);
    }

    for (const [id, entry] of entries) {
      if (!activeIds.has(id)) {
        disposeEntry(entry);
        entries.delete(id);
      }
    }
  }

  /**
   * Supprime et libère tous les dragons distants (retour au menu ou arrêt réseau).
   */
  function disposeAll() {
    for (const entry of entries.values()) {
      disposeEntry(entry);
    }
    entries.clear();
    activeIds.clear();
  }

  return {
    update,
    disposeAll,
  };
}
