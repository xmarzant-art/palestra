/* =========================================================
   Persistent Data Store (IndexedDB + LocalStorage Mirror)
   Guarantees zero data loss even on accidental tab close.
   ========================================================= */

import { uid, normalizeName, getWeekStartDate, toDateKey, parseDefaultReps } from './utils.js';
import { cloud } from './cloud.js';

const DB_NAME = 'IronLogGymDB';
const DB_VERSION = 1;
const STORE_KV = 'kv';
const LS_DATA_KEY = 'ironlog_db_v1';
const LS_ACTIVE_KEY = 'ironlog_active_workout_v1';

class GymStore {
  constructor() {
    this.db = null;
    this.state = null;
    this.listeners = new Set();
  }

  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  notify() {
    for (const fn of this.listeners) {
      try { fn(this.state); } catch (err) { console.error(err); }
    }
  }

  async init() {
    this.db = await this._openIndexedDB().catch(() => null);

    let loaded = null;
    if (this.db) {
      loaded = await this._idbGet('state').catch(() => null);
    }
    if (!loaded) {
      try {
        const raw = localStorage.getItem(LS_DATA_KEY);
        if (raw) loaded = JSON.parse(raw);
      } catch (e) {
        console.warn('localStorage load failed', e);
      }
    }

    if (!loaded || !Array.isArray(loaded.exercises)) {
      this.state = this._createSeedData();
      await this._persist();
    } else {
      this.state = this._normalizeState(loaded);
    }

    // Recover active workout snapshot if present in localStorage (freshest sync write)
    try {
      const rawActive = localStorage.getItem(LS_ACTIVE_KEY);
      if (rawActive) {
        const parsed = JSON.parse(rawActive);
        if (parsed && parsed.id) {
          this.state.activeWorkout = parsed;
        }
      }
    } catch (_) { /* ignore */ }

    return this.state;
  }

  _normalizeState(s) {
    const weeklyPlans = Array.isArray(s.weeklyPlans) && s.weeklyPlans.length
      ? s.weeklyPlans.map((p) => this._normalizePlan(p))
      : [this._createEmptyPlan('Piano principale', true)];
    return {
      version: 1,
      exercises: Array.isArray(s.exercises) ? s.exercises : [],
      routines: Array.isArray(s.routines) ? s.routines : [],
      weeklyPlans,
      history: Array.isArray(s.history) ? s.history : [],
      activeWorkout: s.activeWorkout || null,
      settings: {
        weeklyGoal: 4,
        weightUnit: 'kg',
        autoStartTimer: true,
        soundEnabled: true,
        vibrationEnabled: true,
        defaultRestSec: 90,
        ...(s.settings || {})
      }
    };
  }

  _normalizeDay(raw) {
    if (!raw) return { entries: [], notes: '' };
    if (Array.isArray(raw.entries)) {
      return {
        entries: raw.entries.map((e) => ({
          id: e.id || uid('de'),
          type: e.type === 'routine' ? 'routine' : 'activity',
          routineId: e.type === 'routine' ? (e.routineId || null) : null,
          activityName: e.type === 'activity' ? String(e.activityName || 'Attività libera').trim() : '',
          notes: String(e.notes || '').trim()
        })),
        notes: String(raw.notes || '').trim()
      };
    }
    // Migrate legacy single-activity day format
    if (raw.type === 'routine' && raw.routineId) {
      return {
        entries: [{ id: uid('de'), type: 'routine', routineId: raw.routineId, activityName: '', notes: String(raw.notes || '').trim() }],
        notes: ''
      };
    }
    if (raw.type === 'activity') {
      return {
        entries: [{ id: uid('de'), type: 'activity', routineId: null, activityName: String(raw.activityName || 'Attività libera').trim(), notes: String(raw.notes || '').trim() }],
        notes: ''
      };
    }
    return { entries: [], notes: String(raw.notes || '').trim() };
  }

  _normalizePlan(plan) {
    const days = {};
    for (let i = 1; i <= 7; i++) {
      days[i] = this._normalizeDay(plan?.days?.[i]);
    }
    return { ...plan, days };
  }

  _openIndexedDB() {
    return new Promise((resolve, reject) => {
      if (!('indexedDB' in window)) return reject(new Error('No IndexedDB'));
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = (e) => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains(STORE_KV)) {
          db.createObjectStore(STORE_KV);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  _idbGet(key) {
    return new Promise((resolve, reject) => {
      const tx = this.db.transaction(STORE_KV, 'readonly');
      const req = tx.objectStore(STORE_KV).get(key);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  _idbSet(key, value) {
    return new Promise((resolve, reject) => {
      const tx = this.db.transaction(STORE_KV, 'readwrite');
      const req = tx.objectStore(STORE_KV).put(value, key);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  }

  async _persist(silent = false) {
    try {
      localStorage.setItem(LS_DATA_KEY, JSON.stringify(this.state));
      if (this.state.activeWorkout) {
        localStorage.setItem(LS_ACTIVE_KEY, JSON.stringify(this.state.activeWorkout));
      } else {
        localStorage.removeItem(LS_ACTIVE_KEY);
      }
    } catch (e) {
      console.warn('localStorage quota/error:', e);
    }
    if (this.db) {
      this._idbSet('state', this.state).catch((e) => console.warn('IDB write error:', e));
    }
    if (cloud.isConfigured() && cloud.isAuthenticated()) {
      cloud.schedulePush(this.state);
    }
    if (!silent) this.notify();
  }

  /** Replace local state with cloud payload after login */
  async loadFromCloudOrPush() {
    if (!cloud.isConfigured() || !cloud.isAuthenticated()) return;
    const remote = await cloud.pullState();
    if (remote && remote.payload && Array.isArray(remote.payload.exercises)) {
      this.state = this._normalizeState(remote.payload);
      try {
        localStorage.setItem(LS_DATA_KEY, JSON.stringify(this.state));
      } catch (_) {}
      if (this.db) {
        this._idbSet('state', this.state).catch(() => {});
      }
      this.notify();
    } else {
      // First login for a brand-new account -> initialize cloud with user's starter state
      await cloud.pushStateNow(this.state);
    }
  }

  /** Instant synchronous save for active workout inputs */
  saveActiveWorkoutSync() {
    try {
      if (this.state.activeWorkout) {
        localStorage.setItem(LS_ACTIVE_KEY, JSON.stringify(this.state.activeWorkout));
      } else {
        localStorage.removeItem(LS_ACTIVE_KEY);
      }
      localStorage.setItem(LS_DATA_KEY, JSON.stringify(this.state));
    } catch (_) { /* ignore */ }
    if (this.db) {
      this._idbSet('state', this.state).catch(() => {});
    }
  }

  /* =========================================================
     EXERCISES LIBRARY (Deduplicated)
     ========================================================= */

  getExercises() {
    return [...this.state.exercises].sort((a, b) => a.name.localeCompare(b.name, 'it'));
  }

  getExerciseById(id) {
    return this.state.exercises.find((e) => e.id === id) || null;
  }

  findExerciseByName(name) {
    const norm = normalizeName(name);
    return this.state.exercises.find((e) => normalizeName(e.name) === norm) || null;
  }

  addExercise(data) {
    const name = String(data.name || '').trim();
    if (!name) throw new Error('Inserisci il nome dell\'esercizio.');
    const existing = this.findExerciseByName(name);
    if (existing) {
      throw new Error(`Esiste già un esercizio chiamato "${existing.name}" nell'archivio.`);
    }
    const ex = {
      id: data.id || uid('ex'),
      name,
      primaryMuscle: data.primaryMuscle || 'Petto',
      secondaryMuscles: Array.isArray(data.secondaryMuscles) ? data.secondaryMuscles : [],
      equipment: data.equipment || 'Bilanciere',
      mode: data.mode || 'weight_reps',
      notes: String(data.notes || '').trim(),
      createdAt: new Date().toISOString()
    };
    this.state.exercises.push(ex);
    this._persist();
    return ex;
  }

  /** Ensures an exercise exists without duplicating (used during import) */
  ensureExercise(name, defaults = {}) {
    const existing = this.findExerciseByName(name);
    if (existing) return existing;
    return this.addExercise({ name, ...defaults });
  }

  updateExercise(id, patch) {
    const ex = this.getExerciseById(id);
    if (!ex) throw new Error('Esercizio non trovato.');
    if (patch.name !== undefined) {
      const nextName = String(patch.name).trim();
      if (!nextName) throw new Error('Il nome non può essere vuoto.');
      const dup = this.findExerciseByName(nextName);
      if (dup && dup.id !== id) {
        throw new Error(`Esiste già un esercizio chiamato "${dup.name}".`);
      }
      ex.name = nextName;
    }
    if (patch.primaryMuscle !== undefined) ex.primaryMuscle = patch.primaryMuscle;
    if (patch.secondaryMuscles !== undefined) ex.secondaryMuscles = patch.secondaryMuscles;
    if (patch.equipment !== undefined) ex.equipment = patch.equipment;
    if (patch.mode !== undefined) ex.mode = patch.mode;
    if (patch.notes !== undefined) ex.notes = String(patch.notes || '').trim();
    this._persist();
    return ex;
  }

  deleteExercise(id) {
    this.state.exercises = this.state.exercises.filter((e) => e.id !== id);
    this._persist();
  }

  /* =========================================================
     ROUTINES (Workout Templates — editing never alters history)
     ========================================================= */

  getRoutines() {
    return this.state.routines;
  }

  getRoutineById(id) {
    return this.state.routines.find((r) => r.id === id) || null;
  }

  saveRoutine(routineData) {
    const cleanItems = (routineData.items || []).map((item) => {
      const ex = this.getExerciseById(item.exerciseId);
      return {
        id: item.id || uid('ri'),
        exerciseId: item.exerciseId,
        exerciseName: ex ? ex.name : (item.exerciseName || 'Esercizio'),
        mode: item.mode || (ex ? ex.mode : 'weight_reps'),
        sets: Math.max(1, parseInt(item.sets, 10) || 3),
        reps: String(item.reps || '8-10').trim(),
        targetWeight: Number(item.targetWeight) || 0,
        restSec: Math.max(0, parseInt(item.restSec, 10) || 90),
        technique: item.technique || '',
        groupId: String(item.groupId || '').trim().toUpperCase(),
        notes: String(item.notes || '').trim()
      };
    });

    if (routineData.id) {
      const idx = this.state.routines.findIndex((r) => r.id === routineData.id);
      if (idx !== -1) {
        this.state.routines[idx] = {
          ...this.state.routines[idx],
          name: String(routineData.name || 'Scheda senza nome').trim(),
          description: String(routineData.description || '').trim(),
          items: cleanItems,
          updatedAt: new Date().toISOString()
        };
        this._persist();
        return this.state.routines[idx];
      }
    }

    const created = {
      id: uid('rt'),
      name: String(routineData.name || 'Nuova scheda').trim(),
      description: String(routineData.description || '').trim(),
      items: cleanItems,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
    this.state.routines.push(created);
    this._persist();
    return created;
  }

  duplicateRoutine(id) {
    const orig = this.getRoutineById(id);
    if (!orig) return null;
    const copy = {
      ...JSON.parse(JSON.stringify(orig)),
      id: uid('rt'),
      name: `${orig.name} (Copia)`,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
    copy.items = copy.items.map((it) => ({ ...it, id: uid('ri') }));
    this.state.routines.push(copy);
    this._persist();
    return copy;
  }

  deleteRoutine(id) {
    this.state.routines = this.state.routines.filter((r) => r.id !== id);
    // Remove deleted routine entries from weekly plans without touching other activities or history
    for (const plan of this.state.weeklyPlans) {
      for (const dayKey of Object.keys(plan.days)) {
        const day = this._normalizeDay(plan.days[dayKey]);
        day.entries = day.entries.filter((e) => !(e.type === 'routine' && e.routineId === id));
        plan.days[dayKey] = day;
      }
    }
    this._persist();
  }

  /* =========================================================
     WEEKLY PLANS (Multiple saveable schedules, Mon-Sun)
     ========================================================= */

  _createEmptyPlan(name, active = false) {
    const days = {};
    for (let i = 1; i <= 7; i++) {
      days[i] = { entries: [], notes: '' };
    }
    return { id: uid('wp'), name, active, days, createdAt: new Date().toISOString() };
  }

  getPlanDay(plan, dayIso) {
    return this._normalizeDay(plan?.days?.[dayIso]);
  }

  getWeeklyPlans() {
    return this.state.weeklyPlans;
  }

  getActiveWeeklyPlan() {
    return this.state.weeklyPlans.find((p) => p.active) || this.state.weeklyPlans[0];
  }

  setActiveWeeklyPlan(planId) {
    for (const p of this.state.weeklyPlans) {
      p.active = p.id === planId;
    }
    this._persist();
  }

  createWeeklyPlan(name, copyFromPlanId = null) {
    let plan;
    if (copyFromPlanId) {
      const src = this.state.weeklyPlans.find((p) => p.id === copyFromPlanId);
      plan = src
        ? { ...JSON.parse(JSON.stringify(src)), id: uid('wp'), name: name.trim(), active: true, createdAt: new Date().toISOString() }
        : this._createEmptyPlan(name.trim(), true);
    } else {
      plan = this._createEmptyPlan(name.trim() || 'Nuova programmazione', true);
    }
    for (const p of this.state.weeklyPlans) p.active = false;
    this.state.weeklyPlans.push(plan);
    this._persist();
    return plan;
  }

  renameWeeklyPlan(planId, newName) {
    const plan = this.state.weeklyPlans.find((p) => p.id === planId);
    if (!plan) return;
    plan.name = String(newName || '').trim() || plan.name;
    this._persist();
  }

  deleteWeeklyPlan(planId) {
    if (this.state.weeklyPlans.length <= 1) return false;
    this.state.weeklyPlans = this.state.weeklyPlans.filter((p) => p.id !== planId);
    if (!this.state.weeklyPlans.some((p) => p.active)) {
      this.state.weeklyPlans[0].active = true;
    }
    this._persist();
    return true;
  }

  setPlanDayEntries(planId, dayIso, entries, notes = '') {
    const plan = this.state.weeklyPlans.find((p) => p.id === planId);
    if (!plan) return;
    plan.days[dayIso] = {
      entries: (entries || []).map((e) => ({
        id: e.id || uid('de'),
        type: e.type === 'routine' ? 'routine' : 'activity',
        routineId: e.type === 'routine' ? (e.routineId || null) : null,
        activityName: e.type === 'activity' ? String(e.activityName || 'Attività libera').trim() : '',
        notes: String(e.notes || '').trim()
      })),
      notes: String(notes || '').trim()
    };
    this._persist();
  }

  addPlanDayEntry(planId, dayIso, entry) {
    const plan = this.state.weeklyPlans.find((p) => p.id === planId);
    if (!plan) return;
    const day = this._normalizeDay(plan.days[dayIso]);
    day.entries.push({
      id: entry.id || uid('de'),
      type: entry.type === 'routine' ? 'routine' : 'activity',
      routineId: entry.type === 'routine' ? (entry.routineId || null) : null,
      activityName: entry.type === 'activity' ? String(entry.activityName || 'Attività libera').trim() : '',
      notes: String(entry.notes || '').trim()
    });
    plan.days[dayIso] = day;
    this._persist();
  }

  removePlanDayEntry(planId, dayIso, entryId) {
    const plan = this.state.weeklyPlans.find((p) => p.id === planId);
    if (!plan) return;
    const day = this._normalizeDay(plan.days[dayIso]);
    day.entries = day.entries.filter((e) => e.id !== entryId);
    plan.days[dayIso] = day;
    this._persist();
  }

  setPlanDayRest(planId, dayIso, notes = '') {
    this.setPlanDayEntries(planId, dayIso, [], notes);
  }

  swapPlanDays(planId, fromDayIso, toDayIso) {
    const plan = this.state.weeklyPlans.find((p) => p.id === planId);
    if (!plan || fromDayIso === toDayIso) return;
    const tmp = plan.days[fromDayIso];
    plan.days[fromDayIso] = plan.days[toDayIso];
    plan.days[toDayIso] = tmp;
    this._persist();
  }

  /* =========================================================
     ACTIVE WORKOUT SESSION
     ========================================================= */

  getActiveWorkout() {
    return this.state.activeWorkout;
  }

  startWorkoutFromRoutine(routineId) {
    const routine = this.getRoutineById(routineId);
    if (!routine) throw new Error('Scheda non trovata.');

    const exercises = routine.items.map((item) => {
      const exLib = this.getExerciseById(item.exerciseId);
      const prev = this.getLastExercisePerformance(item.exerciseId, item.exerciseName);
      const defaultReps = parseDefaultReps(item.reps);
      const sets = [];
      for (let i = 0; i < item.sets; i++) {
        // Pre-fill suggested load from previous session's corresponding set (or last set), else routine targetWeight
        const prevSet = prev?.sets?.[i] || prev?.sets?.find((s) => s.status === 'completed');
        const suggestedWeight = prevSet && Number(prevSet.weight) > 0 ? Number(prevSet.weight) : (Number(item.targetWeight) || 0);
        const suggestedReps = prevSet && Number(prevSet.reps) > 0 ? Number(prevSet.reps) : defaultReps;
        sets.push({
          setNumber: i + 1,
          targetWeight: Number(item.targetWeight) || suggestedWeight,
          targetReps: item.reps,
          weight: suggestedWeight,
          reps: suggestedReps,
          status: 'pending' // Never auto-completed!
        });
      }
      return {
        id: uid('wex'),
        exerciseId: item.exerciseId,
        exerciseName: exLib ? exLib.name : item.exerciseName,
        mode: item.mode || (exLib ? exLib.mode : 'weight_reps'),
        restSec: item.restSec ?? this.state.settings.defaultRestSec,
        technique: item.technique || '',
        groupId: item.groupId || '',
        routineNotes: item.notes || '',
        skipped: false,
        rpe: null,
        comment: '',
        sets
      };
    });

    this.state.activeWorkout = {
      id: uid('wk'),
      routineId: routine.id,
      routineName: routine.name,
      isFreeWorkout: false,
      startedAt: new Date().toISOString(),
      currentExerciseIndex: 0,
      generalComment: '',
      timer: {
        running: false,
        paused: false,
        totalSec: exercises[0]?.restSec || 90,
        endTimestamp: null,
        remainingMs: 0,
        finishedNotified: false
      },
      exercises
    };
    this._persist();
    return this.state.activeWorkout;
  }

  startFreeWorkout(name = 'Allenamento libero') {
    this.state.activeWorkout = {
      id: uid('wk'),
      routineId: null,
      routineName: String(name || 'Allenamento libero').trim(),
      isFreeWorkout: true,
      startedAt: new Date().toISOString(),
      currentExerciseIndex: 0,
      generalComment: '',
      timer: {
        running: false,
        paused: false,
        totalSec: this.state.settings.defaultRestSec || 90,
        endTimestamp: null,
        remainingMs: 0,
        finishedNotified: false
      },
      exercises: []
    };
    this._persist();
    return this.state.activeWorkout;
  }

  addExerciseToActiveWorkout(exerciseId, config = {}) {
    const wk = this.state.activeWorkout;
    if (!wk) return null;
    const exLib = this.getExerciseById(exerciseId);
    if (!exLib) return null;
    const prev = this.getLastExercisePerformance(exLib.id, exLib.name);
    const numSets = Math.max(1, parseInt(config.sets, 10) || 3);
    const repTarget = String(config.reps || (exLib.mode === 'timed' ? '45' : '8-10'));
    const defaultReps = parseDefaultReps(repTarget);
    const restSec = config.restSec !== undefined ? Number(config.restSec) : (this.state.settings.defaultRestSec || 90);
    const sets = [];
    for (let i = 0; i < numSets; i++) {
      const prevSet = prev?.sets?.[i] || prev?.sets?.find((s) => s.status === 'completed');
      sets.push({
        setNumber: i + 1,
        targetWeight: Number(config.targetWeight) || (prevSet ? Number(prevSet.weight) || 0 : 0),
        targetReps: repTarget,
        weight: Number(config.targetWeight) || (prevSet ? Number(prevSet.weight) || 0 : 0),
        reps: prevSet && Number(prevSet.reps) > 0 ? Number(prevSet.reps) : defaultReps,
        status: 'pending'
      });
    }
    const newEx = {
      id: uid('wex'),
      exerciseId: exLib.id,
      exerciseName: exLib.name,
      mode: exLib.mode || 'weight_reps',
      restSec,
      technique: config.technique || '',
      groupId: String(config.groupId || '').toUpperCase(),
      routineNotes: config.notes || exLib.notes || '',
      skipped: false,
      rpe: null,
      comment: '',
      sets
    };
    wk.exercises.push(newEx);
    wk.currentExerciseIndex = wk.exercises.length - 1;
    this._persist();
    return newEx;
  }

  removeExerciseFromActiveWorkout(idx) {
    const wk = this.state.activeWorkout;
    if (!wk || idx < 0 || idx >= wk.exercises.length) return;
    wk.exercises.splice(idx, 1);
    if (wk.currentExerciseIndex >= wk.exercises.length) {
      wk.currentExerciseIndex = Math.max(0, wk.exercises.length - 1);
    }
    this._persist();
  }

  moveActiveWorkoutExercise(fromIdx, toIdx) {
    const wk = this.state.activeWorkout;
    if (!wk || fromIdx === toIdx || toIdx < 0 || toIdx >= wk.exercises.length) return;
    const [moved] = wk.exercises.splice(fromIdx, 1);
    wk.exercises.splice(toIdx, 0, moved);
    if (wk.currentExerciseIndex === fromIdx) {
      wk.currentExerciseIndex = toIdx;
    }
    this._persist();
  }

  finishActiveWorkout(generalComment = '', updateSourceRoutine = false) {
    const wk = this.state.activeWorkout;
    if (!wk) return null;
    const endedAt = new Date().toISOString();
    const durationSec = Math.max(1, Math.round((new Date(endedAt) - new Date(wk.startedAt)) / 1000));

    // Optionally update the original routine template's target weights, set counts & added exercises
    if (updateSourceRoutine && wk.routineId) {
      const rt = this.getRoutineById(wk.routineId);
      if (rt) {
        rt.items = wk.exercises.map((ex) => {
          const workingSets = (ex.sets || []).filter((s) => !s.isWarmup);
          const compWorking = workingSets.filter((s) => s.status === 'completed');
          const topWeight = compWorking.length
            ? Math.max(...compWorking.map((s) => Number(s.weight) || 0))
            : (Number(workingSets[0]?.weight) || 0);
          const existingItem = rt.items.find((it) => it.exerciseId === ex.exerciseId);
          return {
            id: existingItem?.id || uid('ri'),
            exerciseId: ex.exerciseId,
            exerciseName: ex.exerciseName,
            mode: ex.mode || 'weight_reps',
            sets: Math.max(1, workingSets.length || ex.sets.length),
            reps: existingItem?.reps || String(workingSets[0]?.targetReps || workingSets[0]?.reps || '8-10'),
            targetWeight: topWeight > 0 ? topWeight : (existingItem?.targetWeight || 0),
            restSec: ex.restSec ?? existingItem?.restSec ?? 90,
            technique: ex.technique || existingItem?.technique || '',
            groupId: ex.groupId || existingItem?.groupId || '',
            notes: ex.routineNotes || existingItem?.notes || ''
          };
        });
        rt.updatedAt = new Date().toISOString();
      }
    }

    const record = {
      id: wk.id,
      date: toDateKey(new Date(wk.startedAt)),
      startedAt: wk.startedAt,
      endedAt,
      durationSec,
      routineId: wk.routineId,
      routineName: wk.routineName,
      isFreeWorkout: !!wk.isFreeWorkout,
      isActivity: false,
      generalComment: String(generalComment || wk.generalComment || '').trim(),
      exercises: JSON.parse(JSON.stringify(wk.exercises))
    };

    this.state.history.unshift(record);
    this.state.history.sort((a, b) => new Date(b.startedAt) - new Date(a.startedAt));
    this.state.activeWorkout = null;
    this._persist();
    return record;
  }

  /** Log a completed alternative activity (Corsa, Beach volley, etc.) directly to History */
  logActivitySession({ name, durationMin = 45, notes = '' }) {
    const now = new Date();
    const durSec = Math.max(60, Math.round((Number(durationMin) || 30) * 60));
    const startedAt = new Date(now.getTime() - durSec * 1000).toISOString();
    const record = {
      id: uid('act'),
      date: toDateKey(now),
      startedAt,
      endedAt: now.toISOString(),
      durationSec: durSec,
      routineId: null,
      routineName: String(name || 'Attività libera').trim(),
      isFreeWorkout: false,
      isActivity: true,
      generalComment: String(notes || '').trim(),
      exercises: []
    };
    this.state.history.unshift(record);
    this.state.history.sort((a, b) => new Date(b.startedAt) - new Date(a.startedAt));
    this._persist();
    return record;
  }

  updateHistorySession(id, updated) {
    const idx = this.state.history.findIndex((h) => h.id === id);
    if (idx === -1) return null;
    this.state.history[idx] = {
      ...this.state.history[idx],
      ...updated,
      id
    };
    this._persist();
    return this.state.history[idx];
  }

  /** Returns historical Personal Record (maxWeight & best est1RM) across all completed working sets */
  getExercisePersonalRecord(exerciseId, exerciseName = '') {
    const hist = this.getExerciseHistory(exerciseId, exerciseName);
    let maxWeight = 0;
    let best1RM = 0;
    let bestReps = 0;
    for (const entry of hist) {
      for (const s of entry.exercise.sets || []) {
        if (s.status !== 'completed' || s.isWarmup) continue;
        const w = Number(s.weight) || 0;
        const r = Number(s.reps) || 0;
        if (w > maxWeight) maxWeight = w;
        if (r > bestReps) bestReps = r;
        const e1rm = w > 0 && r > 0 ? (r === 1 ? w : w * (1 + r / 30)) : 0;
        if (e1rm > best1RM) best1RM = e1rm;
      }
    }
    return { maxWeight, best1RM: Math.round(best1RM * 10) / 10, bestReps, hasHistory: hist.length > 0 };
  }

  discardActiveWorkout() {
    this.state.activeWorkout = null;
    this._persist();
  }

  /* =========================================================
     HISTORY & PREVIOUS-SESSION LOOKUP (Cross-routine!)
     ========================================================= */

  getHistory() {
    return [...this.state.history].sort((a, b) => new Date(b.startedAt) - new Date(a.startedAt));
  }

  getHistorySessionById(id) {
    return this.state.history.find((h) => h.id === id) || null;
  }

  deleteHistorySession(id) {
    this.state.history = this.state.history.filter((h) => h.id !== id);
    this._persist();
  }

  /**
   * Finds the most recent completed occurrence of an exercise across ALL routines.
   * Matches by exerciseId first, and falls back to normalized name so imported history also matches!
   */
  getLastExercisePerformance(exerciseId, exerciseName = '', excludeSessionId = null) {
    const norm = normalizeName(exerciseName);
    const sorted = this.getHistory();
    for (const session of sorted) {
      if (excludeSessionId && session.id === excludeSessionId) continue;
      for (const ex of session.exercises || []) {
        const idMatch = exerciseId && ex.exerciseId === exerciseId;
        const nameMatch = norm && normalizeName(ex.exerciseName) === norm;
        if (idMatch || nameMatch) {
          const hasCompleted = (ex.sets || []).some((s) => s.status === 'completed');
          if (hasCompleted) {
            return {
              sessionId: session.id,
              date: session.startedAt || session.date,
              routineName: session.routineName,
              sets: ex.sets,
              rpe: ex.rpe,
              comment: ex.comment,
              mode: ex.mode
            };
          }
        }
      }
    }
    return null;
  }

  /** Returns chronological history entries (oldest -> newest) for a specific exercise across all routines */
  getExerciseHistory(exerciseId, exerciseName = '') {
    const norm = normalizeName(exerciseName);
    const results = [];
    const sortedAsc = [...this.state.history].sort((a, b) => new Date(a.startedAt) - new Date(b.startedAt));
    for (const session of sortedAsc) {
      for (const ex of session.exercises || []) {
        const idMatch = exerciseId && ex.exerciseId === exerciseId;
        const nameMatch = norm && normalizeName(ex.exerciseName) === norm;
        if (idMatch || nameMatch) {
          const completedSets = (ex.sets || []).filter((s) => s.status === 'completed');
          if (completedSets.length > 0) {
            results.push({
              sessionId: session.id,
              date: session.startedAt || session.date,
              dateKey: session.date || toDateKey(new Date(session.startedAt)),
              routineName: session.routineName,
              exercise: ex
            });
          }
        }
      }
    }
    return results;
  }

  /** Previous session with the same routineId (or routineName) */
  getPreviousRoutineSession(routineId, routineName = '', excludeSessionId = null) {
    const norm = normalizeName(routineName);
    for (const session of this.getHistory()) {
      if (excludeSessionId && session.id === excludeSessionId) continue;
      if ((routineId && session.routineId === routineId) || (norm && normalizeName(session.routineName) === norm)) {
        return session;
      }
    }
    return null;
  }

  /** Count unique workout days completed in the current ISO week */
  getCurrentWeekCompletedDays() {
    const start = getWeekStartDate(new Date());
    const startMs = start.getTime();
    const endMs = startMs + 7 * 86400000;
    const completedIsoDays = new Set();
    let sessionsThisWeek = 0;

    for (const s of this.state.history) {
      const dt = new Date(s.startedAt || s.date);
      const t = dt.getTime();
      if (t >= startMs && t < endMs) {
        sessionsThisWeek += 1;
        const d = dt.getDay();
        completedIsoDays.add(d === 0 ? 7 : d);
      }
    }
    return { completedIsoDays, sessionsThisWeek };
  }

  /* =========================================================
     SETTINGS & IMPORT/REPLACE
     ========================================================= */

  updateSettings(patch) {
    this.state.settings = { ...this.state.settings, ...patch };
    this._persist();
  }

  exportFullJSON() {
    return JSON.stringify(this.state, null, 2);
  }

  /** Merge or Replace imported bundle safely */
  applyImport({ exercises = [], routines = [], weeklyPlans = [], history = [], settings = null }, mode = 'merge') {
    if (mode === 'replace') {
      this.state = this._normalizeState({
        exercises: [],
        routines: [],
        weeklyPlans: weeklyPlans.length ? weeklyPlans : [this._createEmptyPlan('Piano principale', true)],
        history: [],
        activeWorkout: null,
        settings: settings || this.state.settings
      });
    }

    // 1. Merge exercises with deduplication by normalized name
    const exIdMap = new Map();
    for (const ex of exercises) {
      const existing = this.findExerciseByName(ex.name);
      if (existing) {
        exIdMap.set(ex.id, existing.id);
      } else {
        const newId = ex.id || uid('ex');
        this.state.exercises.push({
          id: newId,
          name: String(ex.name || '').trim(),
          primaryMuscle: ex.primaryMuscle || 'Petto',
          secondaryMuscles: Array.isArray(ex.secondaryMuscles) ? ex.secondaryMuscles : [],
          equipment: ex.equipment || 'Bilanciere',
          mode: ex.mode || 'weight_reps',
          notes: ex.notes || '',
          createdAt: ex.createdAt || new Date().toISOString()
        });
        exIdMap.set(ex.id, newId);
      }
    }

    // 2. Merge routines
    for (const rt of routines) {
      const exists = this.state.routines.find((r) => normalizeName(r.name) === normalizeName(rt.name));
      const remappedItems = (rt.items || []).map((it) => {
        let targetExId = exIdMap.get(it.exerciseId) || it.exerciseId;
        if (!this.getExerciseById(targetExId) && it.exerciseName) {
          const ensured = this.findExerciseByName(it.exerciseName);
          if (ensured) targetExId = ensured.id;
        }
        return { ...it, id: it.id || uid('ri'), exerciseId: targetExId };
      });
      if (exists && mode === 'merge') {
        exists.items = remappedItems;
        exists.updatedAt = new Date().toISOString();
      } else {
        this.state.routines.push({
          ...rt,
          id: rt.id && !this.getRoutineById(rt.id) ? rt.id : uid('rt'),
          items: remappedItems
        });
      }
    }

    // 3. Merge weeklyPlans (in merge mode, add plans with non-duplicate names)
    if (mode === 'merge' && weeklyPlans.length) {
      for (const wp of weeklyPlans) {
        const dup = this.state.weeklyPlans.find((p) => normalizeName(p.name) === normalizeName(wp.name));
        if (!dup) {
          this.state.weeklyPlans.push({ ...wp, id: uid('wp'), active: false });
        }
      }
    }

    // 4. Merge history (avoid duplicate session IDs)
    const existingIds = new Set(this.state.history.map((h) => h.id));
    for (const h of history) {
      if (existingIds.has(h.id)) continue;
      const mappedExercises = (h.exercises || []).map((ex) => {
        let targetExId = exIdMap.get(ex.exerciseId) || ex.exerciseId;
        if (!this.getExerciseById(targetExId) && ex.exerciseName) {
          const found = this.findExerciseByName(ex.exerciseName);
          if (found) targetExId = found.id;
        }
        return { ...ex, exerciseId: targetExId };
      });
      this.state.history.push({ ...h, exercises: mappedExercises });
      existingIds.add(h.id);
    }

    this.state.history.sort((a, b) => new Date(b.startedAt) - new Date(a.startedAt));
    if (settings && mode === 'replace') {
      this.state.settings = { ...this.state.settings, ...settings };
    }
    this._persist();
  }

  resetAllData(withEmptyLibrary = false) {
    if (withEmptyLibrary) {
      this.state = this._normalizeState({
        exercises: [],
        routines: [],
        weeklyPlans: [this._createEmptyPlan('Settimana Base', true)],
        history: [],
        activeWorkout: null
      });
    } else {
      this.state = this._createSeedData();
    }
    this._persist();
  }

  /* =========================================================
     SEED DATA (Realistic Italian Gym Setup)
     ========================================================= */

  _createSeedData() {
    const exList = [
      ['ex_panca', 'Panca piana bilanciere', 'Petto', ['Tricipiti', 'Spalle'], 'Bilanciere', 'weight_reps', 'Scapole addotte, discesa controllata al petto.'],
      ['ex_panca_inc', 'Spinte manubri panca inclinata', 'Petto', ['Spalle', 'Tricipiti'], 'Manubri', 'weight_reps', 'Inclinazione 30°, gomiti a 45°.'],
      ['ex_croci', 'Croci ai cavi alti', 'Petto', [], 'Cavi', 'weight_reps', 'Focus sullo stretch e contrazione di picco.'],
      ['ex_curl_bil', 'Curl bilanciere EZ', 'Bicipiti', ['Avambracci'], 'Bilanciere', 'weight_reps', 'Gomiti fermi ai fianchi, zero slancio.'],
      ['ex_curl_man', 'Curl manubri alternato', 'Bicipiti', ['Avambracci'], 'Manubri', 'weight_reps', 'Supinazione completa in salita.'],
      ['ex_trazioni', 'Trazioni alla sbarra', 'Schiena', ['Bicipiti'], 'Corpo libero', 'bodyweight', 'Petto verso la sbarra, discesa lenta.'],
      ['ex_rematore', 'Rematore bilanciere', 'Schiena', ['Bicipiti'], 'Bilanciere', 'weight_reps', 'Schiena neutra a 45°, tira verso l\'ombelico.'],
      ['ex_lat', 'Lat Machine presa larga', 'Schiena', ['Bicipiti'], 'Macchina', 'weight_reps', 'Porta la barra allo sterno senza dondolare.'],
      ['ex_pulley', 'Pulley basso', 'Schiena', ['Bicipiti'], 'Cavi', 'weight_reps', 'Allungamento completo e chiusura scapolare.'],
      ['ex_military', 'Military Press bilanciere', 'Spalle', ['Tricipiti'], 'Bilanciere', 'weight_reps', 'Addome e glutei contratti, traiettoria verticale.'],
      ['ex_alzate', 'Alzate laterali manubri', 'Spalle', [], 'Manubri', 'weight_reps', 'Leggera flessione del gomito, sali fino alle spalle.'],
      ['ex_facepull', 'Face Pull ai cavi', 'Spalle', ['Schiena'], 'Cavi', 'weight_reps', 'Extrarotazione finale verso la fronte.'],
      ['ex_squat', 'Squat bilanciere', 'Gambe', ['Glutei', 'Addominali'], 'Bilanciere', 'weight_reps', 'Scendi almeno al parallelo, ginocchia in linea.'],
      ['ex_legpress', 'Leg Press 45°', 'Gambe', ['Glutei'], 'Macchina', 'weight_reps', 'Non bloccare le ginocchia in estensione.'],
      ['ex_rdl', 'Stacco rumeno manubri', 'Gambe', ['Glutei', 'Schiena'], 'Manubri', 'weight_reps', 'Spingi il bacino indietro mantenendo i manubri vicini.'],
      ['ex_legcurl', 'Leg Curl seduto', 'Gambe', [], 'Macchina', 'weight_reps', 'Contrazione 1 secondo in chiusura.'],
      ['ex_calf', 'Calf Raise in piedi', 'Polpacci', [], 'Macchina', 'weight_reps', 'Pausa 2 secondi in allungamento in basso.'],
      ['ex_plank', 'Plank isometrico', 'Addominali', ['Spalle'], 'Corpo libero', 'timed', 'Bacino in retroversione, glutei e core attivi.'],
      ['ex_crunch', 'Crunch ai cavi', 'Addominali', [], 'Cavi', 'weight_reps', 'Flessione spinale controllata, espira in chiusura.'],
      ['ex_french', 'French Press bilanciere EZ', 'Tricipiti', [], 'Bilanciere', 'weight_reps', 'Gomiti stretti e stabili.'],
      ['ex_pushdown', 'Pushdown tricipiti corda', 'Tricipiti', [], 'Cavi', 'weight_reps', 'Apri la corda in fondo per massima contrazione.'],
      ['ex_dip', 'Dip alle parallele', 'Petto', ['Tricipiti', 'Spalle'], 'Corpo libero', 'bodyweight', 'Busto leggermente inclinato in avanti.']
    ].map(([id, name, primaryMuscle, secondaryMuscles, equipment, mode, notes]) => ({
      id, name, primaryMuscle, secondaryMuscles, equipment, mode, notes, createdAt: '2026-11-01T10:00:00.000Z'
    }));

    const routines = [
      {
        id: 'rt_petto_bic',
        name: 'Petto e Bicipiti',
        description: 'Focus spinta pettorali + superset finale braccia',
        createdAt: '2026-11-01T10:00:00.000Z',
        updatedAt: '2026-11-01T10:00:00.000Z',
        items: [
          { id: 'ri_1', exerciseId: 'ex_panca', exerciseName: 'Panca piana bilanciere', mode: 'weight_reps', sets: 4, reps: '8-9', targetWeight: 70, restSec: 120, technique: '', groupId: '', notes: 'Fermo al petto 1 sec' },
          { id: 'ri_2', exerciseId: 'ex_panca_inc', exerciseName: 'Spinte manubri panca inclinata', mode: 'weight_reps', sets: 3, reps: '10', targetWeight: 26, restSec: 90, technique: '', groupId: '', notes: 'Panca 30 gradi' },
          { id: 'ri_3', exerciseId: 'ex_croci', exerciseName: 'Croci ai cavi alti', mode: 'weight_reps', sets: 3, reps: '12-15', targetWeight: 15, restSec: 75, technique: 'Superset', groupId: 'A', notes: 'Controllo eccentrica' },
          { id: 'ri_4', exerciseId: 'ex_curl_bil', exerciseName: 'Curl bilanciere EZ', mode: 'weight_reps', sets: 3, reps: '10', targetWeight: 32.5, restSec: 90, technique: 'Superset', groupId: 'A', notes: 'Eseguire subito dopo le croci' },
          { id: 'ri_5', exerciseId: 'ex_curl_man', exerciseName: 'Curl manubri alternato', mode: 'weight_reps', sets: 3, reps: '12', targetWeight: 14, restSec: 75, technique: 'Dropset', groupId: '', notes: 'Ultimo set dropset -30%' }
        ]
      },
      {
        id: 'rt_schiena_spalle',
        name: 'Schiena e Spalle',
        description: 'Tirata verticale/orizzontale e deltoidi completi',
        createdAt: '2026-11-01T10:00:00.000Z',
        updatedAt: '2026-11-01T10:00:00.000Z',
        items: [
          { id: 'ri_6', exerciseId: 'ex_trazioni', exerciseName: 'Trazioni alla sbarra', mode: 'bodyweight', sets: 4, reps: '8', targetWeight: 0, restSec: 120, technique: '', groupId: '', notes: 'Presa prona media' },
          { id: 'ri_7', exerciseId: 'ex_rematore', exerciseName: 'Rematore bilanciere', mode: 'weight_reps', sets: 4, reps: '8-10', targetWeight: 65, restSec: 120, technique: '', groupId: '', notes: '' },
          { id: 'ri_8', exerciseId: 'ex_pulley', exerciseName: 'Pulley basso', mode: 'weight_reps', sets: 3, reps: '12', targetWeight: 55, restSec: 90, technique: '', groupId: '', notes: '' },
          { id: 'ri_9', exerciseId: 'ex_military', exerciseName: 'Military Press bilanciere', mode: 'weight_reps', sets: 4, reps: '8', targetWeight: 45, restSec: 120, technique: '', groupId: '', notes: '' },
          { id: 'ri_10', exerciseId: 'ex_alzate', exerciseName: 'Alzate laterali manubri', mode: 'weight_reps', sets: 4, reps: '12-15', targetWeight: 10, restSec: 60, technique: 'Rest-Pause', groupId: '', notes: '' }
        ]
      },
      {
        id: 'rt_gambe_abs',
        name: 'Gambe e Addominali',
        description: 'Forza arti inferiori e core',
        createdAt: '2026-11-01T10:00:00.000Z',
        updatedAt: '2026-11-01T10:00:00.000Z',
        items: [
          { id: 'ri_11', exerciseId: 'ex_squat', exerciseName: 'Squat bilanciere', mode: 'weight_reps', sets: 4, reps: '6-8', targetWeight: 95, restSec: 150, technique: '', groupId: '', notes: 'Cintura sulle ultime 2 serie' },
          { id: 'ri_12', exerciseId: 'ex_rdl', exerciseName: 'Stacco rumeno manubri', mode: 'weight_reps', sets: 3, reps: '10', targetWeight: 30, restSec: 120, technique: '', groupId: '', notes: '' },
          { id: 'ri_13', exerciseId: 'ex_legpress', exerciseName: 'Leg Press 45°', mode: 'weight_reps', sets: 3, reps: '12', targetWeight: 160, restSec: 90, technique: '', groupId: '', notes: '' },
          { id: 'ri_14', exerciseId: 'ex_calf', exerciseName: 'Calf Raise in piedi', mode: 'weight_reps', sets: 4, reps: '15', targetWeight: 50, restSec: 60, technique: '', groupId: '', notes: '' },
          { id: 'ri_15', exerciseId: 'ex_plank', exerciseName: 'Plank isometrico', mode: 'timed', sets: 3, reps: '60', targetWeight: 0, restSec: 45, technique: '', groupId: '', notes: '60 secondi a serie' }
        ]
      },
      {
        id: 'rt_petto_braccia',
        name: 'Petto e Braccia',
        description: 'Richiamo petto + superset bicipiti/tricipiti',
        createdAt: '2026-11-01T10:00:00.000Z',
        updatedAt: '2026-11-01T10:00:00.000Z',
        items: [
          { id: 'ri_16', exerciseId: 'ex_panca', exerciseName: 'Panca piana bilanciere', mode: 'weight_reps', sets: 3, reps: '8', targetWeight: 70, restSec: 120, technique: '', groupId: '', notes: 'Serie pulite e veloci' },
          { id: 'ri_17', exerciseId: 'ex_dip', exerciseName: 'Dip alle parallele', mode: 'bodyweight', sets: 3, reps: '10', targetWeight: 0, restSec: 90, technique: '', groupId: '', notes: '' },
          { id: 'ri_18', exerciseId: 'ex_curl_bil', exerciseName: 'Curl bilanciere EZ', mode: 'weight_reps', sets: 3, reps: '10', targetWeight: 32.5, restSec: 60, technique: 'Superset', groupId: 'A', notes: '' },
          { id: 'ri_19', exerciseId: 'ex_pushdown', exerciseName: 'Pushdown tricipiti corda', mode: 'weight_reps', sets: 3, reps: '12', targetWeight: 25, restSec: 90, technique: 'Superset', groupId: 'A', notes: '' }
        ]
      }
    ];

    const weeklyPlans = [
      {
        id: 'wp_default',
        name: 'Split 4 Giorni (Ipertrofia)',
        active: true,
        createdAt: '2026-11-01T10:00:00.000Z',
        days: {
          1: { entries: [{ id: 'de_1', type: 'routine', routineId: 'rt_petto_bic', activityName: '', notes: 'Focus progressione panca' }], notes: '' },
          2: { entries: [{ id: 'de_2', type: 'routine', routineId: 'rt_schiena_spalle', activityName: '', notes: '' }], notes: '' },
          3: { entries: [], notes: 'Stretching 15 min' },
          4: { entries: [{ id: 'de_4', type: 'routine', routineId: 'rt_gambe_abs', activityName: '', notes: '' }], notes: '' },
          5: { entries: [{ id: 'de_5', type: 'routine', routineId: 'rt_petto_braccia', activityName: '', notes: '' }], notes: '' },
          6: { entries: [{ id: 'de_6', type: 'activity', routineId: null, activityName: 'Beach volley', notes: 'Partita con amici' }], notes: '' },
          7: { entries: [], notes: 'Recupero completo' }
        }
      }
    ];

    // Create 3 realistic historical sessions relative to today so charts & previous-session comparisons work immediately
    const now = new Date();
    const daysAgo = (n) => {
      const d = new Date(now.getTime() - n * 86400000);
      d.setHours(18, 0, 0, 0);
      return d;
    };

    const d10 = daysAgo(10);
    const d5 = daysAgo(5);
    const d2 = daysAgo(2);

    const history = [
      {
        id: 'hist_demo_3',
        date: toDateKey(d2),
        startedAt: d2.toISOString(),
        endedAt: new Date(d2.getTime() + 58 * 60000).toISOString(),
        durationSec: 58 * 60,
        routineId: 'rt_petto_bic',
        routineName: 'Petto e Bicipiti',
        isFreeWorkout: false,
        generalComment: 'Ottime sensazioni, pronta progressione sulla panca.',
        exercises: [
          {
            id: 'h3_e1', exerciseId: 'ex_panca', exerciseName: 'Panca piana bilanciere', mode: 'weight_reps', restSec: 120, technique: '', groupId: '', skipped: false, rpe: 8, comment: 'Ultima serie impegnativa ma tecnica buona. Provare 4×9 la prossima volta.',
            sets: [
              { setNumber: 1, targetWeight: 70, targetReps: '8-9', weight: 70, reps: 9, status: 'completed' },
              { setNumber: 2, targetWeight: 70, targetReps: '8-9', weight: 70, reps: 9, status: 'completed' },
              { setNumber: 3, targetWeight: 70, targetReps: '8-9', weight: 70, reps: 8, status: 'completed' },
              { setNumber: 4, targetWeight: 70, targetReps: '8-9', weight: 70, reps: 8, status: 'completed' }
            ]
          },
          {
            id: 'h3_e2', exerciseId: 'ex_panca_inc', exerciseName: 'Spinte manubri panca inclinata', mode: 'weight_reps', restSec: 90, technique: '', groupId: '', skipped: false, rpe: 8, comment: 'Esecuzione fluida.',
            sets: [
              { setNumber: 1, targetWeight: 26, targetReps: '10', weight: 26, reps: 10, status: 'completed' },
              { setNumber: 2, targetWeight: 26, targetReps: '10', weight: 26, reps: 10, status: 'completed' },
              { setNumber: 3, targetWeight: 26, targetReps: '10', weight: 26, reps: 9, status: 'completed' }
            ]
          },
          {
            id: 'h3_e3', exerciseId: 'ex_croci', exerciseName: 'Croci ai cavi alti', mode: 'weight_reps', restSec: 75, technique: 'Superset', groupId: 'A', skipped: false, rpe: 7, comment: '',
            sets: [
              { setNumber: 1, targetWeight: 15, targetReps: '12-15', weight: 15, reps: 14, status: 'completed' },
              { setNumber: 2, targetWeight: 15, targetReps: '12-15', weight: 15, reps: 13, status: 'completed' },
              { setNumber: 3, targetWeight: 15, targetReps: '12-15', weight: 15, reps: 12, status: 'completed' }
            ]
          },
          {
            id: 'h3_e4', exerciseId: 'ex_curl_bil', exerciseName: 'Curl bilanciere EZ', mode: 'weight_reps', restSec: 90, technique: 'Superset', groupId: 'A', skipped: false, rpe: 9, comment: 'Pump intenso nel superset.',
            sets: [
              { setNumber: 1, targetWeight: 32.5, targetReps: '10', weight: 32.5, reps: 10, status: 'completed' },
              { setNumber: 2, targetWeight: 32.5, targetReps: '10', weight: 32.5, reps: 10, status: 'completed' },
              { setNumber: 3, targetWeight: 32.5, targetReps: '10', weight: 32.5, reps: 9, status: 'completed' }
            ]
          },
          {
            id: 'h3_e5', exerciseId: 'ex_curl_man', exerciseName: 'Curl manubri alternato', mode: 'weight_reps', restSec: 75, technique: 'Dropset', groupId: '', skipped: false, rpe: 8, comment: 'Saltata ultima serie per stanchezza avambracci.',
            sets: [
              { setNumber: 1, targetWeight: 14, targetReps: '12', weight: 14, reps: 12, status: 'completed' },
              { setNumber: 2, targetWeight: 14, targetReps: '12', weight: 14, reps: 11, status: 'completed' },
              { setNumber: 3, targetWeight: 14, targetReps: '12', weight: 0, reps: 0, status: 'skipped' }
            ]
          }
        ]
      },
      {
        id: 'hist_demo_2',
        date: toDateKey(d5),
        startedAt: d5.toISOString(),
        endedAt: new Date(d5.getTime() + 62 * 60000).toISOString(),
        durationSec: 62 * 60,
        routineId: 'rt_gambe_abs',
        routineName: 'Gambe e Addominali',
        isFreeWorkout: false,
        generalComment: 'Squat solido, aumentare 2.5 kg la prossima settimana.',
        exercises: [
          {
            id: 'h2_e1', exerciseId: 'ex_squat', exerciseName: 'Squat bilanciere', mode: 'weight_reps', restSec: 150, technique: '', groupId: '', skipped: false, rpe: 8, comment: 'Profondità ottima.',
            sets: [
              { setNumber: 1, targetWeight: 95, targetReps: '6-8', weight: 95, reps: 8, status: 'completed' },
              { setNumber: 2, targetWeight: 95, targetReps: '6-8', weight: 95, reps: 8, status: 'completed' },
              { setNumber: 3, targetWeight: 95, targetReps: '6-8', weight: 95, reps: 7, status: 'completed' },
              { setNumber: 4, targetWeight: 95, targetReps: '6-8', weight: 95, reps: 7, status: 'completed' }
            ]
          },
          {
            id: 'h2_e2', exerciseId: 'ex_rdl', exerciseName: 'Stacco rumeno manubri', mode: 'weight_reps', restSec: 120, technique: '', groupId: '', skipped: false, rpe: 7, comment: '',
            sets: [
              { setNumber: 1, targetWeight: 30, targetReps: '10', weight: 30, reps: 10, status: 'completed' },
              { setNumber: 2, targetWeight: 30, targetReps: '10', weight: 30, reps: 10, status: 'completed' },
              { setNumber: 3, targetWeight: 30, targetReps: '10', weight: 30, reps: 10, status: 'completed' }
            ]
          },
          {
            id: 'h2_e3', exerciseId: 'ex_plank', exerciseName: 'Plank isometrico', mode: 'timed', restSec: 45, technique: '', groupId: '', skipped: false, rpe: 7, comment: 'Tenuta stabile.',
            sets: [
              { setNumber: 1, targetWeight: 0, targetReps: '60', weight: 0, reps: 60, status: 'completed' },
              { setNumber: 2, targetWeight: 0, targetReps: '60', weight: 0, reps: 60, status: 'completed' },
              { setNumber: 3, targetWeight: 0, targetReps: '60', weight: 0, reps: 55, status: 'completed' }
            ]
          }
        ]
      },
      {
        id: 'hist_demo_1',
        date: toDateKey(d10),
        startedAt: d10.toISOString(),
        endedAt: new Date(d10.getTime() + 55 * 60000).toISOString(),
        durationSec: 55 * 60,
        routineId: 'rt_petto_bic',
        routineName: 'Petto e Bicipiti',
        isFreeWorkout: false,
        generalComment: 'Prima settimana del nuovo ciclo.',
        exercises: [
          {
            id: 'h1_e1', exerciseId: 'ex_panca', exerciseName: 'Panca piana bilanciere', mode: 'weight_reps', restSec: 120, technique: '', groupId: '', skipped: false, rpe: 8, comment: 'Buona spinta, passare a 70 kg.',
            sets: [
              { setNumber: 1, targetWeight: 67.5, targetReps: '8-9', weight: 67.5, reps: 9, status: 'completed' },
              { setNumber: 2, targetWeight: 67.5, targetReps: '8-9', weight: 67.5, reps: 9, status: 'completed' },
              { setNumber: 3, targetWeight: 67.5, targetReps: '8-9', weight: 67.5, reps: 8, status: 'completed' },
              { setNumber: 4, targetWeight: 67.5, targetReps: '8-9', weight: 67.5, reps: 8, status: 'completed' }
            ]
          },
          {
            id: 'h1_e2', exerciseId: 'ex_panca_inc', exerciseName: 'Spinte manubri panca inclinata', mode: 'weight_reps', restSec: 90, technique: '', groupId: '', skipped: false, rpe: 7, comment: '',
            sets: [
              { setNumber: 1, targetWeight: 24, targetReps: '10', weight: 24, reps: 10, status: 'completed' },
              { setNumber: 2, targetWeight: 24, targetReps: '10', weight: 24, reps: 10, status: 'completed' },
              { setNumber: 3, targetWeight: 24, targetReps: '10', weight: 24, reps: 10, status: 'completed' }
            ]
          },
          {
            id: 'h1_e3', exerciseId: 'ex_curl_bil', exerciseName: 'Curl bilanciere EZ', mode: 'weight_reps', restSec: 90, technique: 'Superset', groupId: 'A', skipped: false, rpe: 8, comment: '',
            sets: [
              { setNumber: 1, targetWeight: 30, targetReps: '10', weight: 30, reps: 10, status: 'completed' },
              { setNumber: 2, targetWeight: 30, targetReps: '10', weight: 30, reps: 10, status: 'completed' },
              { setNumber: 3, targetWeight: 30, targetReps: '10', weight: 30, reps: 10, status: 'completed' }
            ]
          }
        ]
      }
    ];

    return {
      version: 1,
      exercises: exList,
      routines,
      weeklyPlans,
      history,
      activeWorkout: null,
      settings: {
        weeklyGoal: 4,
        weightUnit: 'kg',
        autoStartTimer: true,
        soundEnabled: true,
        vibrationEnabled: true,
        defaultRestSec: 90
      }
    };
  }
}

export const store = new GymStore();
