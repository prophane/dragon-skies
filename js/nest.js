import { CONFIG } from './config.js';

export function createNestController(dragon, camera, state) {
  let orbitAngle = 0.5;
  let dragging = false;
  let lastX = 0;

  const onDown = (e) => { dragging = true; lastX = e.clientX || e.touches?.[0]?.clientX || 0; };
  const onMove = (e) => {
    if (!dragging) return;
    const x = e.clientX || e.touches?.[0]?.clientX || 0;
    orbitAngle -= (x - lastX) * 0.008;
    lastX = x;
  };
  const onUp = () => { dragging = false; };

  window.addEventListener('mousedown', onDown);
  window.addEventListener('mousemove', onMove);
  window.addEventListener('mouseup', onUp);
  window.addEventListener('touchstart', onDown);
  window.addEventListener('touchmove', onMove);
  window.addEventListener('touchend', onUp);

  return {
    enter() {
      dragon.root.position.set(0, 1.4, 0);
      dragon.root.rotation.set(0, 0, 0);
    },
    update(dt) {
      // Déclin lent des jauges au nid
      for (const [k, rate] of Object.entries(CONFIG.NEST.decayPerSec)) {
        state.gauges[k] = Math.max(0, state.gauges[k] - rate * dt);
      }
      // Garde-fou passif : la faim à 0 draine la santé sans descendre sous le plancher
      if (state.gauges.hunger <= 0 && state.gauges.health > CONFIG.NEST.healthFloor) {
        state.gauges.health = Math.max(
          CONFIG.NEST.healthFloor,
          state.gauges.health - CONFIG.NEST.hungerHealthDrain * dt
        );
      }
      if (!dragging) orbitAngle += dt * 0.12;
      camera.position.set(Math.sin(orbitAngle) * 11, 5.2, Math.cos(orbitAngle) * 11);
      camera.lookAt(0, 1.8, 0);
      dragon.animate(dt, { flapSpeed: 2.2, glide: true });
    },
  };
}
