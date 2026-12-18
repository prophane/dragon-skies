import * as THREE from '../lib/three.module.js';
import { CONFIG } from './config.js';
import { loadState, saveState, resetState } from './save.js';
import { createDragon } from './dragon.js';
import { createFlightWorld, createNestWorld } from './world.js';
import { createFlightController } from './flight.js';
import { createNestController } from './nest.js';
import { getStage, updateUI, showToast } from './ui.js';

const canvas = document.getElementById('game-canvas');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
let state = loadState();
let mode = 'nest';

const scene = new THREE.Scene();
scene.background = new THREE.Color(CONFIG.COLORS.sky);
scene.fog = new THREE.Fog(CONFIG.COLORS.fog, 40, CONFIG.QUALITY[state.quality].fogFar);

const camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.5, 650);

// Éclairage low-poly chaleureux
const hemi = new THREE.HemisphereLight(0xfff4d6, 0x3b6e52, 0.9);
const sun = new THREE.DirectionalLight(0xffe7b3, 1.15);
sun.position.set(60, 120, 40);
scene.add(hemi, sun);

const dragon = createDragon();
dragon.setStageScale(getStage(state.xp).scale);
scene.add(dragon.root);

const nestWorld = createNestWorld();
let flightWorld = createFlightWorld(state.quality);
scene.add(nestWorld.group);

const nestCtrl = createNestController(dragon, camera, state);
const flightCtrl = createFlightController(dragon, camera, state, {
  onCollect: (type) => {
    const label = type === 'meat' ? '+1 Viande' : type === 'fruit' ? '+1 Fruit' : '+1 Pièce';
    showToast(label);
    dragon.setStageScale(getStage(state.xp).scale);
    saveState(state);
  },
});
nestCtrl.enter();

function applyQuality(qKey) {
  state.quality = qKey;
  const q = CONFIG.QUALITY[qKey];
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, q.pixelRatio));
  renderer.shadowMap.enabled = q.shadows;
  scene.fog.far = q.fogFar;
  if (mode === 'flight') {
    scene.remove(flightWorld.group);
    flightWorld = createFlightWorld(qKey);
    scene.add(flightWorld.group);
  }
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
    flightWorld = createFlightWorld(state.quality);
    scene.add(flightWorld.group);
    flightCtrl.reset();
  } else {
    scene.remove(flightWorld.group);
    scene.add(nestWorld.group);
    nestCtrl.enter();
    saveState(state);
  }
}

// Boutons UI
document.getElementById('btn-fly').onclick = () => setMode('flight');
document.getElementById('btn-return-nest').onclick = () => setMode('nest');
document.getElementById('btn-feed').onclick = () => {
  if (state.resources.meat <= 0) return showToast('Pas assez de viande !');
  state.resources.meat -= 1;
  state.gauges.hunger = Math.min(100, state.gauges.hunger + 25);
  state.xp += 8;
  dragon.setStageScale(getStage(state.xp).scale);
  saveState(state);
  showToast('Miam ! +8 XP');
};
document.getElementById('btn-heal').onclick = () => {
  if (state.resources.fruit <= 0) return showToast('Pas assez de fruits !');
  state.resources.fruit -= 1;
  state.gauges.health = Math.min(100, state.gauges.health + 30);
  saveState(state);
  showToast('Dragon soigné !');
};
document.getElementById('btn-play').onclick = () => {
  state.gauges.happiness = Math.min(100, state.gauges.happiness + 20);
  state.gauges.energy = Math.max(0, state.gauges.energy - 10);
  state.xp += 4;
  dragon.setStageScale(getStage(state.xp).scale);
  saveState(state);
  showToast('Le dragon est ravi !');
};
document.getElementById('btn-sleep').onclick = () => {
  state.gauges.energy = 100;
  state.gauges.health = Math.min(100, state.gauges.health + 10);
  saveState(state);
  showToast('Énergie restaurée.');
};
document.getElementById('btn-reset').onclick = () => {
  state = resetState();
  dragon.setStageScale(getStage(state.xp).scale);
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

// Boucle principale
let lastTime = performance.now();
function loop(now) {
  requestAnimationFrame(loop);
  const dt = Math.min(0.05, (now - lastTime) / 1000);
  lastTime = now;

  let staminaPct = 100;
  if (mode === 'flight') {
    const res = flightCtrl.update(dt, flightWorld.collectibles);
    staminaPct = res.staminaPct;
  } else {
    nestCtrl.update(dt);
  }
  updateUI(state, mode, staminaPct);
  renderer.render(scene, camera);
}
requestAnimationFrame(loop);
