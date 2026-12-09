/* =========================================================
   Timestamp-Based Rest Timer + Lock-Screen Media Session
   + System Notifications + Audio/Vibration + Wake Lock
   Survives screen lock, backgrounding, and page reloads.
   ========================================================= */

import { store } from './store.js';

/** Generates a tiny 1-second silent WAV Blob URL so MediaSession stays alive on lock screen */
function createSilentWavUrl() {
  const sampleRate = 8000;
  const numSamples = sampleRate; // 1 second
  const buffer = new ArrayBuffer(44 + numSamples);
  const view = new DataView(buffer);
  const writeStr = (off, s) => { for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i)); };
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + numSamples, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate, true);
  view.setUint16(32, 1, true);
  view.setUint16(34, 8, true); // 8-bit
  writeStr(36, 'data');
  view.setUint32(40, numSamples, true);
  // 128 = silence in unsigned 8-bit PCM
  new Uint8Array(buffer, 44).fill(128);
  return URL.createObjectURL(new Blob([buffer], { type: 'audio/wav' }));
}

function fmtMMSS(sec) {
  const s = Math.max(0, Math.ceil(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

class RestTimerEngine {
  constructor() {
    this.intervalId = null;
    this.audioCtx = null;
    this.wakeLock = null;
    this.tickListeners = new Set();
    this.bgAudio = null;
    this.lastMediaSec = -1;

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
        exerciseName: '',
        finishedNotified: false
      };
    }
    return wk.timer;
  }

  /* ---------- Notification Permission Helpers ---------- */
  isNotificationSupported() {
    return typeof Notification !== 'undefined';
  }

  getNotificationPermission() {
    if (!this.isNotificationSupported()) return 'unsupported';
    return Notification.permission; // 'default' | 'granted' | 'denied'
  }

  async requestNotificationPermission() {
    if (!this.isNotificationSupported()) return 'unsupported';
    try {
      const res = await Notification.requestPermission();
      return res;
    } catch (_) {
      return Notification.permission;
    }
  }

  _postToSW(payload) {
    if (!('serviceWorker' in navigator)) return;
    navigator.serviceWorker.ready
      .then((reg) => {
        if (reg.active) reg.active.postMessage(payload);
      })
      .catch(() => {});
  }

  /* ---------- Lock-Screen Media Session (keeps timer visible on locked phone) ---------- */
  _startLockScreenSession(totalSec, remainingSec, exerciseName) {
    try {
      if (!this.bgAudio) {
        this.bgAudio = new Audio(createSilentWavUrl());
        this.bgAudio.loop = true;
        this.bgAudio.volume = 0.01;
      }
      this.bgAudio.play().catch(() => {});

      if ('mediaSession' in navigator) {
        navigator.mediaSession.playbackState = 'playing';
        navigator.mediaSession.setActionHandler('pause', () => this.pause());
        navigator.mediaSession.setActionHandler('play', () => this.resume());
        navigator.mediaSession.setActionHandler('nexttrack', () => this.skip());
        this._updateLockScreenMeta(totalSec, remainingSec, exerciseName, false);
      }
    } catch (_) { /* ignore */ }
  }

  _updateLockScreenMeta(totalSec, remainingSec, exerciseName, paused = false) {
    try {
      if (!('mediaSession' in navigator) || typeof MediaMetadata === 'undefined') return;
      const clock = fmtMMSS(remainingSec);
      navigator.mediaSession.metadata = new MediaMetadata({
        title: paused ? `⏸ Pausa ${clock}` : `⏱ Recupero ${clock}`,
        artist: exerciseName || 'Allenamento in corso',
        album: 'IronLog Palestra',
        artwork: [
          { src: new URL('./icons/icon-192.png', location.href).href, sizes: '192x192', type: 'image/png' },
          { src: new URL('./icons/icon-512.png', location.href).href, sizes: '512x512', type: 'image/png' }
        ]
      });
      if (navigator.mediaSession.setPositionState && totalSec > 0) {
        const elapsed = Math.min(totalSec, Math.max(0, totalSec - remainingSec));
        navigator.mediaSession.setPositionState({
          duration: totalSec,
          playbackRate: paused ? 0 : 1,
          position: elapsed
        });
      }
    } catch (_) { /* ignore */ }
  }

  _stopLockScreenSession() {
    this.lastMediaSec = -1;
    try {
      if (this.bgAudio) {
        this.bgAudio.pause();
      }
      if ('mediaSession' in navigator) {
        navigator.mediaSession.playbackState = 'none';
      }
    } catch (_) {}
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

  start(seconds, exerciseName = '') {
    const t = this._getTimerObj();
    if (!t) return;
    const sec = Math.max(5, Math.round(Number(seconds) || 90));
    const endTs = Date.now() + sec * 1000;
    t.totalSec = sec;
    t.running = true;
    t.paused = false;
    t.endTimestamp = endTs;
    t.remainingMs = sec * 1000;
    t.exerciseName = exerciseName || t.exerciseName || '';
    t.finishedNotified = false;
    this._unlockAudio();
    this._startLockScreenSession(sec, sec, t.exerciseName);

    // Schedule lock-screen notification + end alert in Service Worker
    if (this.getNotificationPermission() === 'granted' && store.state?.settings?.notificationsEnabled !== false) {
      const endTimeStr = new Date(endTs).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
      this._postToSW({
        type: 'SCHEDULE_REST_TIMER',
        endTimestamp: endTs,
        exerciseName: t.exerciseName,
        endTimeStr
      });
    }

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
    this._postToSW({ type: 'CANCEL_REST_TIMER' });
    this._updateLockScreenMeta(t.totalSec, Math.ceil(t.remainingMs / 1000), t.exerciseName, true);
    if (this.bgAudio) this.bgAudio.pause();
    store.saveActiveWorkoutSync();
    this._tick();
  }

  resume() {
    const t = this._getTimerObj();
    if (!t || !t.paused) return;
    const rem = Math.max(1000, t.remainingMs || 0);
    const endTs = Date.now() + rem;
    t.paused = false;
    t.running = true;
    t.endTimestamp = endTs;
    t.finishedNotified = false;
    this._unlockAudio();
    this._startLockScreenSession(t.totalSec, Math.ceil(rem / 1000), t.exerciseName);

    if (this.getNotificationPermission() === 'granted' && store.state?.settings?.notificationsEnabled !== false) {
      const endTimeStr = new Date(endTs).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
      this._postToSW({
        type: 'SCHEDULE_REST_TIMER',
        endTimestamp: endTs,
        exerciseName: t.exerciseName,
        endTimeStr
      });
    }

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
      const endTs = Date.now() + nextRemaining;
      t.endTimestamp = endTs;
      t.totalSec = Math.max(t.totalSec, Math.ceil(nextRemaining / 1000));
      if (nextRemaining > 0) {
        t.finishedNotified = false;
        if (this.getNotificationPermission() === 'granted' && store.state?.settings?.notificationsEnabled !== false) {
          const endTimeStr = new Date(endTs).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
          this._postToSW({
            type: 'SCHEDULE_REST_TIMER',
            endTimestamp: endTs,
            exerciseName: t.exerciseName,
            endTimeStr
          });
        }
      }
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
    this._stopLockScreenSession();
    this._postToSW({ type: 'CANCEL_REST_TIMER' });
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

    // Update lock-screen countdown once per second while running
    if (t && snap.running && snap.remainingSec !== this.lastMediaSec) {
      this.lastMediaSec = snap.remainingSec;
      this._updateLockScreenMeta(snap.totalSec, snap.remainingSec, t.exerciseName, false);
    }

    if (t && snap.finished && !t.finishedNotified) {
      t.finishedNotified = true;
      store.saveActiveWorkoutSync();
      this._stopLockScreenSession();
      this._notifyFinished(t.exerciseName || '');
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

  _notifyFinished(exerciseName = '') {
    const settings = store.state?.settings || {};

    // System notification (works on lock screen & background)
    if (this.getNotificationPermission() === 'granted' && settings.notificationsEnabled !== false) {
      if ('serviceWorker' in navigator) {
        this._postToSW({ type: 'SHOW_REST_FINISHED', exerciseName });
      } else {
        try {
          new Notification('⏱ Recupero terminato!', {
            body: exerciseName ? `Pronto per la prossima serie di ${exerciseName}` : 'Pronto per la prossima serie!',
            icon: './icons/icon-192.png',
            tag: 'ironlog-rest-timer'
          });
        } catch (_) {}
      }
    }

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
            gain.gain.exponentialRampToValueAtTime(0.26, now + i * 0.16 + 0.02);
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
