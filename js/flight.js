import * as THREE from '../lib/three.module.js';
import { CONFIG } from './config.js';
import { terrainHeight } from './world.js';

export function createFlightController(dragon, camera, state, callbacks) {
  const keys = {};
  const touch = { dx: 0, dy: 0, flap: false };
  let yaw = 0;
  let pitch = 0;
  let stamina = CONFIG.FLIGHT.maxStamina;
  const velocity = new THREE.Vector3();
  const _camTarget = new THREE.Vector3();
  const _lookTarget = new THREE.Vector3();
  const result = { staminaPct: 100, speedRatio: 0 };
  const TWO_PI = Math.PI * 2;
  let flapPhase = 0;
  let flapCooldown = 0;

  const onKeyDown = (e) => { keys[e.code] = true; };
  const onKeyUp = (e) => { keys[e.code] = false; };
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);

  // Joystick tactile simple
  const joyZone = document.getElementById('joystick-zone');
  const joyKnob = document.getElementById('joystick-knob');
  let joyId = null;
  const handleJoy = (t) => {
    const rect = joyZone.getBoundingClientRect();
    const cx = rect.left + rect.width / 2, cy = rect.top + rect.height / 2;
    const max = rect.width / 2 - 16;
    const x = Math.max(-max, Math.min(max, t.clientX - cx));
    const y = Math.max(-max, Math.min(max, t.clientY - cy));
    touch.dx = x / max;
    touch.dy = y / max;
    joyKnob.style.transform = `translate(${x}px, ${y}px)`;
  };
  joyZone.addEventListener('touchstart', (e) => { joyId = e.changedTouches[0].identifier; handleJoy(e.changedTouches[0]); });
  joyZone.addEventListener('touchmove', (e) => {
    e.preventDefault();
    for (const t of e.changedTouches) if (t.identifier === joyId) handleJoy(t);
  }, { passive: false });
  const endJoy = () => { joyId = null; touch.dx = 0; touch.dy = 0; joyKnob.style.transform = ''; };
  joyZone.addEventListener('touchend', endJoy);
  joyZone.addEventListener('touchcancel', endJoy);

  const btnFlap = document.getElementById('btn-flap');
  btnFlap.addEventListener('touchstart', () => { touch.flap = true; });
  btnFlap.addEventListener('touchend', () => { touch.flap = false; });

  return {
    reset() {
      dragon.root.position.set(0, 32, 0);
      yaw = 0; pitch = 0;
      stamina = CONFIG.FLIGHT.maxStamina;
      flapPhase = 0;
      flapCooldown = 0;
    },
    update(dt, collectibles) {
      const turnInput = (keys.KeyA || keys.KeyQ || keys.ArrowLeft ? 1 : 0)
                      - (keys.KeyD || keys.ArrowRight ? 1 : 0)
                      - touch.dx;
      const pitchInput = (keys.KeyS || keys.ArrowDown ? -1 : 0)
                       + (keys.KeyW || keys.KeyZ || keys.ArrowUp ? 1 : 0)
                       - touch.dy;
      const flapping = !!(keys.Space || touch.flap) && stamina > 1;
      const boosting = !!(keys.ShiftLeft || keys.ShiftRight) && stamina > 1;

      yaw += turnInput * CONFIG.FLIGHT.turnSpeed * dt;
      pitch = Math.max(-0.55, Math.min(0.65, pitch + pitchInput * 1.1 * dt));

      const speed = boosting ? CONFIG.FLIGHT.boostSpeed : CONFIG.FLIGHT.baseSpeed;
      velocity.set(Math.sin(yaw), 0, Math.cos(yaw)).multiplyScalar(speed);
      const lift = flapping ? CONFIG.FLIGHT.climbSpeed : -CONFIG.FLIGHT.gravity + pitch * 14;
      velocity.y = lift;

      dragon.root.position.addScaledVector(velocity, dt);

      // Sol & bord du monde
      const ground = terrainHeight(dragon.root.position.x, dragon.root.position.z) + 4;
      if (dragon.root.position.y < ground) dragon.root.position.y = ground;
      if (dragon.root.position.y > 120) dragon.root.position.y = 120;
      if (Math.hypot(dragon.root.position.x, dragon.root.position.z) > CONFIG.FLIGHT.worldRadius) {
        yaw += Math.PI * 0.6 * dt;
      }

      // Orientation + roulis fluide
      dragon.root.rotation.order = 'YXZ';
      dragon.root.rotation.y = yaw;
      dragon.root.rotation.x = -pitch * 0.6;
      dragon.root.rotation.z = THREE.MathUtils.lerp(dragon.root.rotation.z, -turnInput * 0.45, dt * 5);

      // Endurance
      if (boosting) stamina -= CONFIG.FLIGHT.drainBoost * dt;
      if (flapping) stamina -= CONFIG.FLIGHT.drainFlap * dt;
      if (!boosting && !flapping) stamina += CONFIG.FLIGHT.regenGlide * dt;
      stamina = Math.max(0, Math.min(CONFIG.FLIGHT.maxStamina, stamina));

      const flapSpeed = boosting ? 9 : flapping ? 7 : 3;
      dragon.animate(dt, { flapSpeed, glide: !flapping && !boosting });

      // Émission audio synchronisée sur la phase de battement (anti-rebond 0.22 s)
      flapCooldown = Math.max(0, flapCooldown - dt);
      if (flapping || boosting) {
        flapPhase += dt * flapSpeed;
        if (flapPhase >= TWO_PI) {
          flapPhase %= TWO_PI;
          if (flapCooldown <= 0) {
            flapCooldown = 0.22;
            callbacks?.onFlap?.(boosting);
          }
        }
      } else {
        flapPhase = 0;
      }

      // Caméra 3e personne (sans allocation par frame)
      _camTarget.set(
        dragon.root.position.x - Math.sin(yaw) * 16,
        dragon.root.position.y + 7.5,
        dragon.root.position.z - Math.cos(yaw) * 16
      );
      camera.position.lerp(_camTarget, dt * 4.5);
      _lookTarget.set(
        dragon.root.position.x,
        dragon.root.position.y + 1.5,
        dragon.root.position.z
      );
      camera.lookAt(_lookTarget);

      // Collecte
      for (const item of collectibles) {
        if (!item.userData.active) continue;
        item.rotation.y += dt * 1.8;
        if (item.position.distanceTo(dragon.root.position) < CONFIG.FLIGHT.collectRadius) {
          item.userData.active = false;
          item.visible = false;
          const t = item.userData.type;
          const resKey = t === 'coin' ? 'coins' : t;
          state.resources[resKey] = (state.resources[resKey] || 0) + 1;
          state.xp += t === 'coin' ? 5 : 4;
          callbacks?.onCollect?.(t);
        }
      }

      result.staminaPct = (stamina / CONFIG.FLIGHT.maxStamina) * 100;
      result.speedRatio = Math.min(1, Math.max(0, speed / CONFIG.FLIGHT.boostSpeed));
      return result;
    },
    dispose() {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    },
  };
}
