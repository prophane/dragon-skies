import * as THREE from '../lib/three.module.js';
import { CONFIG, getMaxStamina } from './config.js';
import { terrainHeight } from './world.js';

export function createFlightController(dragon, camera, state, callbacks) {
  const keys = {};
  const touch = { dx: 0, dy: 0, flap: false };
  let yaw = 0;
  let pitch = 0;
  let stamina = getMaxStamina(state);
  const velocity = new THREE.Vector3();
  const _camTarget = new THREE.Vector3();
  const _lookTarget = new THREE.Vector3();
  const result = { staminaPct: 100, speedRatio: 0, hurtPct: 0 };
  const TWO_PI = Math.PI * 2;
  let flapPhase = 0;
  let flapCooldown = 0;
  let invulnTimer = 0;
  let emergencyTriggered = false;

  function applyCollisionHit(damage, kind) {
    if (invulnTimer > 0) return;
    invulnTimer = CONFIG.FLIGHT.invulnSeconds;
    if (damage.stamina) {
      stamina = Math.max(0, stamina - damage.stamina);
    }
    if (damage.health) {
      state.gauges.health = Math.max(0, state.gauges.health - damage.health);
    }
    if (damage.happiness) {
      state.gauges.happiness = Math.max(0, state.gauges.happiness - damage.happiness);
    }
    if (damage.clean) {
      state.gauges.clean = Math.max(0, state.gauges.clean - damage.clean);
    }
    callbacks?.onHit?.(kind);
    if (state.gauges.health <= 0 && !emergencyTriggered) {
      emergencyTriggered = true;
      callbacks?.onEmergencyReturn?.();
    }
  }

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
      stamina = getMaxStamina(state);
      flapPhase = 0;
      flapCooldown = 0;
      invulnTimer = 0;
      emergencyTriggered = false;
      result.hurtPct = 0;
    },
    update(dt, collectibles, world) {
      invulnTimer = Math.max(0, invulnTimer - dt);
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

      // Collisions sol, arbres & bord du monde
      const pos = dragon.root.position;
      const surfaceY = Math.max(-4, terrainHeight(pos.x, pos.z));
      if (pos.y < surfaceY + 2.4) {
        if (velocity.y < -2.5) {
          pos.y = surfaceY + 4.2;
          pitch = Math.max(0.22, pitch);
          applyCollisionHit(CONFIG.FLIGHT.groundDamage, 'ground');
        } else {
          pos.y = surfaceY + 2.4;
        }
      }
      if (world?.testTreeCollision(pos.x, pos.y, pos.z, 2.5)) {
        const len = Math.hypot(pos.x, pos.z);
        if (len > 0.0001) {
          pos.x += (pos.x / len) * 1.5;
          pos.z += (pos.z / len) * 1.5;
        } else {
          pos.x -= Math.sin(yaw) * 1.5;
          pos.z -= Math.cos(yaw) * 1.5;
        }
        applyCollisionHit(CONFIG.FLIGHT.treeDamage, 'tree');
      }
      if (pos.y > 120) pos.y = 120;
      if (Math.hypot(pos.x, pos.z) > CONFIG.FLIGHT.worldRadius) {
        yaw += Math.PI * 0.6 * dt;
      }

      // Orientation + roulis fluide
      dragon.root.rotation.order = 'YXZ';
      dragon.root.rotation.y = yaw;
      dragon.root.rotation.x = -pitch * 0.6;
      dragon.root.rotation.z = THREE.MathUtils.lerp(dragon.root.rotation.z, -turnInput * 0.45, dt * 5);

      // Endurance
      const maxStamina = getMaxStamina(state);
      if (boosting) stamina -= CONFIG.FLIGHT.drainBoost * dt;
      if (flapping) stamina -= CONFIG.FLIGHT.drainFlap * dt;
      if (!boosting && !flapping) stamina += CONFIG.FLIGHT.regenGlide * dt;
      stamina = Math.max(0, Math.min(maxStamina, stamina));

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
      const hurtPct = CONFIG.FLIGHT.invulnSeconds > 0
        ? Math.min(1, Math.max(0, invulnTimer / CONFIG.FLIGHT.invulnSeconds))
        : 0;
      if (hurtPct > 0) {
        const amp = hurtPct * 0.35;
        camera.position.x += (Math.random() * 2 - 1) * amp;
        camera.position.y += (Math.random() * 2 - 1) * amp;
      }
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

      result.staminaPct = maxStamina > 0 ? (stamina / maxStamina) * 100 : 0;
      result.speedRatio = Math.min(1, Math.max(0, speed / CONFIG.FLIGHT.boostSpeed));
      result.hurtPct = hurtPct;
      return result;
    },
    dispose() {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    },
  };
}
