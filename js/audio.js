// Moteur audio procédural WebAudio (aucune dépendance ni ressource externe)

const COLLECT_NOTES = {
  coin:  { f1: 880, f2: 1318.5, wave: 'triangle' },
  fruit: { f1: 587, f2: 880,    wave: 'sine' },
  meat:  { f1: 330, f2: 440,    wave: 'triangle' },
};

const VOLUME_KEYS = {
  master: 'master',
  masterVolume: 'master',
  sfx: 'sfx',
  sfxVolume: 'sfx',
  ambient: 'ambient',
  ambientVolume: 'ambient',
};

function clamp01(v) {
  return Math.max(0, Math.min(1, Number(v) || 0));
}

export function createAudioEngine(prefs = {}) {
  const AudioCtx = typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext);
  if (!AudioCtx) {
    return {
      bindUnlock() {},
      playFlap() {},
      playCollect() {},
      playHit() {},
      playQuestComplete() {},
      setWind() {},
      setMuted() {},
      setVolume() {},
      isRunning: () => false,
    };
  }

  let ctx = null;
  let masterGain = null;
  let sfxGain = null;
  let ambientGain = null;
  let noiseBuffer = null;
  let windSource = null;
  let windFilter = null;
  let windGain = null;

  let muted = Boolean(prefs.muted);
  const volumes = {
    master: prefs.masterVolume !== undefined ? clamp01(prefs.masterVolume) : 0.75,
    sfx: prefs.sfxVolume !== undefined ? clamp01(prefs.sfxVolume) : 0.85,
    ambient: prefs.ambientVolume !== undefined ? clamp01(prefs.ambientVolume) : 0.6,
  };

  let unlockBound = false;
  let visibilityBound = false;

  const UNLOCK_EVENTS = ['pointerdown', 'touchstart', 'keydown'];
  const UNLOCK_OPTS = { capture: true, passive: true };

  function buildNoiseBuffer(audioCtx) {
    const length = Math.floor(audioCtx.sampleRate * 2);
    const buffer = audioCtx.createBuffer(1, length, audioCtx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  function initGraph() {
    ctx = new AudioCtx();
    masterGain = ctx.createGain();
    sfxGain = ctx.createGain();
    ambientGain = ctx.createGain();

    masterGain.gain.value = muted ? 0 : volumes.master;
    sfxGain.gain.value = volumes.sfx;
    ambientGain.gain.value = volumes.ambient;

    sfxGain.connect(masterGain);
    ambientGain.connect(masterGain);
    masterGain.connect(ctx.destination);

    noiseBuffer = buildNoiseBuffer(ctx);

    // Graphe de vent persistant (sans allocation par frame)
    windSource = ctx.createBufferSource();
    windSource.buffer = noiseBuffer;
    windSource.loop = true;

    windFilter = ctx.createBiquadFilter();
    windFilter.type = 'bandpass';
    windFilter.Q.value = 1.8;
    windFilter.frequency.value = 200;

    windGain = ctx.createGain();
    windGain.gain.value = 0.015;

    windSource.connect(windFilter);
    windFilter.connect(windGain);
    windGain.connect(ambientGain);
    windSource.start();
  }

  function removeUnlockListeners() {
    if (!unlockBound) return;
    for (const evt of UNLOCK_EVENTS) {
      window.removeEventListener(evt, onUnlockGesture, UNLOCK_OPTS);
    }
    unlockBound = false;
  }

  function onUnlockGesture() {
    if (!ctx) {
      initGraph();
    }
    if (ctx.state === 'running') {
      removeUnlockListeners();
      return;
    }
    if (ctx.state === 'suspended') {
      ctx.resume().then(() => {
        if (ctx && ctx.state === 'running') {
          removeUnlockListeners();
        }
      }).catch(() => {});
    }
  }

  function onVisibilityChange() {
    if (!ctx) return;
    if (document.hidden) {
      if (ctx.state === 'running') {
        ctx.suspend().catch(() => {});
      }
    } else if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
  }

  return {
    bindUnlock() {
      if (!unlockBound && (!ctx || ctx.state !== 'running')) {
        unlockBound = true;
        for (const evt of UNLOCK_EVENTS) {
          window.addEventListener(evt, onUnlockGesture, UNLOCK_OPTS);
        }
      }
      if (!visibilityBound) {
        visibilityBound = true;
        document.addEventListener('visibilitychange', onVisibilityChange);
      }
    },

    playFlap(boostFactor = 1) {
      if (!ctx || ctx.state !== 'running' || !noiseBuffer) return;
      const now = ctx.currentTime;
      const dur = 0.16;

      const src = ctx.createBufferSource();
      src.buffer = noiseBuffer;

      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(Math.max(85, 320 * boostFactor), now);
      filter.frequency.exponentialRampToValueAtTime(85, now + dur);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.exponentialRampToValueAtTime(0.28, now + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.001, now + dur);

      src.connect(filter);
      filter.connect(gain);
      gain.connect(sfxGain);

      const offset = Math.random() * 1.5;
      src.start(now, offset, dur);
      src.stop(now + dur);
    },

    playCollect(type) {
      if (!ctx || ctx.state !== 'running') return;
      const spec = COLLECT_NOTES[type] || COLLECT_NOTES.coin;
      const now = ctx.currentTime;
      const dur = 0.18;

      const osc = ctx.createOscillator();
      osc.type = spec.wave;
      osc.frequency.setValueAtTime(spec.f1, now);
      osc.frequency.setValueAtTime(spec.f2, now + 0.075);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.exponentialRampToValueAtTime(0.24, now + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.001, now + dur);

      osc.connect(gain);
      gain.connect(sfxGain);

      osc.start(now);
      osc.stop(now + dur);
    },

    // Impact sourd (bruit filtré + oscillateur sawtooth)
    playHit() {
      if (!ctx || ctx.state !== 'running' || !noiseBuffer) return;
      const now = ctx.currentTime;
      const dur = 0.24;

      const src = ctx.createBufferSource();
      src.buffer = noiseBuffer;

      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(220, now);
      filter.frequency.exponentialRampToValueAtTime(55, now + dur);

      const noiseGain = ctx.createGain();
      noiseGain.gain.setValueAtTime(0.001, now);
      noiseGain.gain.exponentialRampToValueAtTime(0.32, now + 0.015);
      noiseGain.gain.exponentialRampToValueAtTime(0.001, now + dur);

      src.connect(filter);
      filter.connect(noiseGain);
      noiseGain.connect(sfxGain);

      src.start(now, Math.random() * 1.5, dur);
      src.stop(now + dur);

      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(130, now);
      osc.frequency.exponentialRampToValueAtTime(55, now + dur);

      const oscGain = ctx.createGain();
      oscGain.gain.setValueAtTime(0.001, now);
      oscGain.gain.exponentialRampToValueAtTime(0.24, now + 0.015);
      oscGain.gain.exponentialRampToValueAtTime(0.001, now + dur);

      osc.connect(oscGain);
      oscGain.connect(sfxGain);

      osc.start(now);
      osc.stop(now + dur);
    },

    // Arpège 3 notes pour la complétion d'une quête
    playQuestComplete() {
      if (!ctx || ctx.state !== 'running') return;
      const now = ctx.currentTime;
      const dur = 0.36;

      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(523, now);
      osc.frequency.setValueAtTime(659, now + 0.12);
      osc.frequency.setValueAtTime(784, now + 0.24);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.exponentialRampToValueAtTime(0.24, now + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + dur);

      osc.connect(gain);
      gain.connect(sfxGain);

      osc.start(now);
      osc.stop(now + dur);
    },

    setWind(speedRatio) {
      if (!ctx || !windFilter || !windGain) return;
      const now = ctx.currentTime;
      let freq = 200;
      let gainVal = 0.015;

      if (speedRatio != null && speedRatio > 0) {
        const r = clamp01(speedRatio);
        freq = 260 + 420 * r;
        gainVal = 0.04 + 0.10 * r;
      }

      windFilter.frequency.setTargetAtTime(freq, now, 0.08);
      windGain.gain.setTargetAtTime(gainVal, now, 0.08);
    },

    setMuted(nextMuted) {
      muted = Boolean(nextMuted);
      if (ctx && masterGain) {
        masterGain.gain.setTargetAtTime(muted ? 0 : volumes.master, ctx.currentTime, 0.02);
      }
    },

    setVolume(name, value) {
      const key = VOLUME_KEYS[name];
      if (!key) return;
      const v = clamp01(value);
      volumes[key] = v;
      if (!ctx) return;

      const now = ctx.currentTime;
      if (key === 'master' && masterGain) {
        masterGain.gain.setTargetAtTime(muted ? 0 : v, now, 0.02);
      } else if (key === 'sfx' && sfxGain) {
        sfxGain.gain.setTargetAtTime(v, now, 0.02);
      } else if (key === 'ambient' && ambientGain) {
        ambientGain.gain.setTargetAtTime(v, now, 0.02);
      }
    },

    isRunning: () => Boolean(ctx && ctx.state === 'running'),
  };
}
