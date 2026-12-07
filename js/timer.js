/* =========================================================
   Timestamp-Based Rest Timer + Audio/Vibration + Wake Lock
   Survives screen lock, backgrounding, and page reloads.
   ========================================================= */

import { store } from './store.js';

class RestTimerEngine {
  constructor() {
    this.intervalId = null;
    this.audioCtx = null;
    this.wakeLock = null;
    this.tickListeners = new Set();

    // Immediately re-sync when app returns from background / screen unlock
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        this._tick();
        if (store.getActiveWorkout()) {
          this.requestWakeLock();
        }
      }
    });
  }

  onTick(fn) {
    this.tickListeners.add(fn);
    return () => this.tickListeners.delete(fn);
  }

  _emit(state) {
    for (const fn of this.tickListeners) {
      try { fn(state); } catch (_) { /* ignore */ }
    }
  }

  _ensureLoop() {
    if (!this.intervalId) {
      this.intervalId = setInterval(() => this._tick(), 250);
    }
  }

  _getTimerObj() {
    const wk = store.getActiveWorkout();
    if (!wk) return null;
    if (!wk.timer) {
      wk.timer = {
        running: false,
        paused: false,
        totalSec: 90,
        endTimestamp: null,
        remainingMs: 0,
        finishedNotified: false
      };
    }
    return wk.timer;
  }

  getSnapshot() {
    const t = this._getTimerObj();
    if (!t) {
      return { active: false, running: false, paused: false, finished: false, remainingSec: 0, totalSec: 90, progress: 0 };
    }
    let remainingMs = 0;
    if (t.running && !t.paused && t.endTimestamp) {
      remainingMs = Math.max(0, t.endTimestamp - Date.now());
    } else if (t.paused) {
      remainingMs = Math.max(0, t.remainingMs || 0);
    }
    const totalMs = Math.max(1000, (t.totalSec || 90) * 1000);
    const finished = t.running && !t.paused && remainingMs === 0;
    return {
      active: t.running || t.paused,
      running: t.running && !t.paused && remainingMs > 0,
      paused: t.paused,
      finished,
      remainingSec: Math.ceil(remainingMs / 1000),
      remainingMs,
      totalSec: t.totalSec || 90,
      progress: Math.min(100, Math.max(0, ((totalMs - remainingMs) / totalMs) * 100))
    };
  }

  start(seconds) {
    const t = this._getTimerObj();
    if (!t) return;
    const sec = Math.max(5, Math.round(Number(seconds) || 90));
    t.totalSec = sec;
    t.running = true;
    t.paused = false;
    t.endTimestamp = Date.now() + sec * 1000;
    t.remainingMs = sec * 1000;
    t.finishedNotified = false;
    this._unlockAudio();
    store.saveActiveWorkoutSync();
    this._ensureLoop();
    this._tick();
  }

  pause() {
    const t = this._getTimerObj();
    if (!t || !t.running || t.paused) return;
    t.remainingMs = Math.max(0, (t.endTimestamp || Date.now()) - Date.now());
    t.paused = true;
    t.endTimestamp = null;
    store.saveActiveWorkoutSync();
    this._tick();
  }

  resume() {
    const t = this._getTimerObj();
    if (!t || !t.paused) return;
    const rem = Math.max(1000, t.remainingMs || 0);
    t.paused = false;
    t.running = true;
    t.endTimestamp = Date.now() + rem;
    t.finishedNotified = false;
    this._unlockAudio();
    store.saveActiveWorkoutSync();
    this._ensureLoop();
    this._tick();
  }

  adjust(deltaSec) {
    const t = this._getTimerObj();
    if (!t) return;
    if (!t.running && !t.paused) {
      t.totalSec = Math.max(5, (t.totalSec || 90) + deltaSec);
      store.saveActiveWorkoutSync();
      this._tick();
      return;
    }
    const deltaMs = deltaSec * 1000;
    if (t.paused) {
      t.remainingMs = Math.max(0, (t.remainingMs || 0) + deltaMs);
      t.totalSec = Math.max(t.totalSec, Math.ceil(t.remainingMs / 1000));
    } else if (t.endTimestamp) {
      const nextRemaining = Math.max(0, (t.endTimestamp - Date.now()) + deltaMs);
      t.endTimestamp = Date.now() + nextRemaining;
      t.totalSec = Math.max(t.totalSec, Math.ceil(nextRemaining / 1000));
      if (nextRemaining > 0) t.finishedNotified = false;
    }
    store.saveActiveWorkoutSync();
    this._tick();
  }

  skip() {
    const t = this._getTimerObj();
    if (!t) return;
    t.running = false;
    t.paused = false;
    t.endTimestamp = null;
    t.remainingMs = 0;
    t.finishedNotified = false;
    store.saveActiveWorkoutSync();
    this._tick();
  }

  resumeLoopIfNeeded() {
    const t = this._getTimerObj();
    if (t && (t.running || t.paused)) {
      this._ensureLoop();
      this._tick();
    }
  }

  _tick() {
    const snap = this.getSnapshot();
    const t = this._getTimerObj();
    if (t && snap.finished && !t.finishedNotified) {
      t.finishedNotified = true;
      store.saveActiveWorkoutSync();
      this._notifyFinished();
    }
    this._emit(snap);
  }

  _unlockAudio() {
    try {
      const AudioContextCls = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextCls) return;
      if (!this.audioCtx) {
        this.audioCtx = new AudioContextCls();
      }
      if (this.audioCtx.state === 'suspended') {
        this.audioCtx.resume().catch(() => {});
      }
    } catch (_) { /* ignore */ }
  }

  _notifyFinished() {
    const settings = store.state?.settings || {};
    // Vibration
    if (settings.vibrationEnabled !== false && navigator.vibrate) {
      try {
        navigator.vibrate([220, 100, 220, 100, 320]);
      } catch (_) { /* ignore */ }
    }
    // Synthesized pleasant triple chime via Web Audio API
    if (settings.soundEnabled !== false) {
      try {
        this._unlockAudio();
        if (this.audioCtx) {
          const now = this.audioCtx.currentTime;
          const notes = [880, 1108.73, 1318.51]; // A5, C#6, E6
          notes.forEach((freq, i) => {
            const osc = this.audioCtx.createOscillator();
            const gain = this.audioCtx.createGain();
            osc.type = 'sine';
            osc.frequency.setValueAtTime(freq, now + i * 0.16);
            gain.gain.setValueAtTime(0.001, now + i * 0.16);
            gain.gain.exponentialRampToValueAtTime(0.22, now + i * 0.16 + 0.02);
            gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.16 + 0.25);
            osc.connect(gain);
            gain.connect(this.audioCtx.destination);
            osc.start(now + i * 0.16);
            osc.stop(now + i * 0.16 + 0.28);
          });
        }
      } catch (_) { /* ignore */ }
    }
  }

  async requestWakeLock() {
    try {
      if ('wakeLock' in navigator && !this.wakeLock) {
        this.wakeLock = await navigator.wakeLock.request('screen');
        this.wakeLock.addEventListener('release', () => {
          this.wakeLock = null;
        });
      }
    } catch (_) { /* Not supported or denied */ }
  }

  async releaseWakeLock() {
    try {
      if (this.wakeLock) {
        await this.wakeLock.release();
        this.wakeLock = null;
      }
    } catch (_) { /* ignore */ }
  }
}

export const restTimer = new RestTimerEngine();
