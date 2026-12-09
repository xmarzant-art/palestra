/* =========================================================
   Active Workout Screen (Sections 5, 6, 7)
   - Dedicated mobile focus mode, huge one-hand buttons
   - Superset detection & round-by-round alternation
   - Cross-routine Previous Session comparison card
   - Explicit Completed / Skipped / Pending set states
   - Timestamp-based Rest Timer dock
   - RPE 1-10 + Comments per exercise + Quick chips
   - End-of-workout Summary Screen with comparison & save
   ========================================================= */

import { store } from '../store.js';
import { restTimer } from '../timer.js';
import {
  escHtml,
  formatClock,
  formatDateIt,
  formatDuration,
  formatNumber,
  formatSetCompact,
  computeSessionStats,
  calculateBarbellPlates,
  openModal,
  confirmDialog,
  showToast
} from '../utils.js';
import { openExercisePickerModal } from './routines.js';

let elapsedInterval = null;
let timerUnsub = null;
let showingSummary = false;
let setCountdownId = null;

export function cleanupWorkoutView() {
  if (elapsedInterval) {
    clearInterval(elapsedInterval);
    elapsedInterval = null;
  }
  if (timerUnsub) {
    timerUnsub();
    timerUnsub = null;
  }
  if (setCountdownId) {
    clearInterval(setCountdownId);
    setCountdownId = null;
  }
}

export function resetWorkoutSummaryFlag() {
  showingSummary = false;
}

export function renderWorkout(container, app) {
  cleanupWorkoutView();
  const wk = store.getActiveWorkout();
  if (!wk) {
    showingSummary = false;
    app.navigate('dashboard');
    return;
  }

  restTimer.resumeLoopIfNeeded();
  restTimer.requestWakeLock();

  if (showingSummary) {
    renderWorkoutSummary(container, wk, app);
    return;
  }

  if (wk.currentExerciseIndex >= wk.exercises.length) {
    wk.currentExerciseIndex = Math.max(0, wk.exercises.length - 1);
  }

  const ex = wk.exercises[wk.currentExerciseIndex] || null;
  const elapsedSec = Math.max(0, Math.floor((Date.now() - new Date(wk.startedAt).getTime()) / 1000));
  const timerSnap = restTimer.getSnapshot();

  // Superset peers if current exercise belongs to a group
  const supersetPeers = ex && ex.groupId
    ? wk.exercises.map((item, idx) => ({ item, idx })).filter(({ item }) => item.groupId === ex.groupId)
    : [];

  const prevPerf = ex ? store.getLastExercisePerformance(ex.exerciseId, ex.exerciseName) : null;
  const exPR = ex ? store.getExercisePersonalRecord(ex.exerciseId, ex.exerciseName) : null;
  const nextPendingIdx = ex ? ex.sets.findIndex((s) => s.status === 'pending') : -1;
  const isSingleCol = ex && (ex.mode === 'timed' || ex.mode === 'bodyweight');

  const isSetPR = (s) => {
    if (!ex || !exPR || !exPR.hasHistory || s.status !== 'completed' || s.isWarmup || ex.mode === 'timed') return false;
    const w = Number(s.weight) || 0;
    const r = Number(s.reps) || 0;
    if (w <= 0 || r <= 0) return false;
    const e1rm = r === 1 ? w : w * (1 + r / 30);
    return w > exPR.maxWeight || e1rm > exPR.best1RM + 0.5;
  };

  const commentPresets = [
    'Esecuzione buona',
    'Aumentare carico prossima volta',
    'Possibile +1 ripetizione',
    'Ultima serie molto difficile',
    'Persa tecnica nel finale',
    'Fastidio articolare'
  ];

  container.innerHTML = `
    <!-- Sticky Active Workout Top Bar -->
    <div class="workout-topbar">
      <button id="wk-minimize" class="icon-btn sm" title="Torna alla Home (sessione resta attiva)" aria-label="Riduci">←</button>
      <div class="workout-topbar-meta">
        <h2 class="workout-topbar-title">${escHtml(wk.routineName)}</h2>
        <div class="workout-topbar-sub tabular">
          <span id="wk-elapsed">${formatDuration(elapsedSec)}</span>
          ${ex ? ` • Esercizio ${wk.currentExerciseIndex + 1}/${wk.exercises.length}` : ' • Nessun esercizio'}
        </div>
      </div>
      <button id="wk-add-ex-top" class="icon-btn sm" title="Aggiungi esercizio" aria-label="Aggiungi esercizio">+</button>
      <button id="wk-finish-top" class="btn btn-primary btn-sm">Termina</button>
    </div>

    <div class="workout-body">
      ${wk.exercises.length ? `
        <!-- Quick Exercise Stepper + Reorder/Remove -->
        <div style="display:flex;align-items:center;gap:6px">
          <div class="ex-stepper" style="flex:1" aria-label="Elenco esercizi">
            ${wk.exercises.map((item, idx) => {
              const allDone = item.sets.length > 0 && item.sets.every((s) => s.status !== 'pending');
              const cls = idx === wk.currentExerciseIndex ? 'current' : (item.skipped ? 'skipped' : (allDone ? 'done' : ''));
              return `<button class="ex-step-pill ${cls}" data-ex-idx="${idx}">${idx + 1}${item.groupId ? `·${escHtml(item.groupId)}` : ''}</button>`;
            }).join('')}
          </div>
          <button id="wk-manage-ex" class="icon-btn sm" title="Riordina o rimuovi esercizi" aria-label="Riordina o rimuovi esercizi">☰</button>
        </div>

        <!-- Integrated Rest Timer Dock -->
        <div id="wk-timer-dock" class="timer-dock ${timerSnap.active ? '' : 'hidden'} ${timerSnap.finished ? 'finished' : ''}">
          <div class="timer-top">
            <div>
              <span class="eyebrow ${timerSnap.finished ? 'primary' : 'amber'}" id="wk-timer-label">
                ${timerSnap.finished ? 'Recupero terminato!' : (timerSnap.paused ? 'Recupero in pausa' : 'Recupero in corso')}
              </span>
              <div class="timer-clock tabular" id="wk-timer-clock">${formatClock(timerSnap.remainingSec)}</div>
            </div>
            <button id="wk-timer-next" class="btn btn-primary btn-sm">Prossima serie →</button>
          </div>
          <div class="progress-track">
            <div id="wk-timer-bar" class="progress-fill" style="width:${timerSnap.progress}%"></div>
          </div>
          <div class="timer-controls">
            <button id="wk-timer-minus" class="timer-btn">-15s</button>
            <button id="wk-timer-toggle" class="timer-btn">${timerSnap.paused ? '▶ Riprendi' : '⏸ Pausa'}</button>
            <button id="wk-timer-plus" class="timer-btn">+15s</button>
            <button id="wk-timer-skip" class="timer-btn">Salta</button>
          </div>
          ${restTimer.getNotificationPermission() === 'default' ? `
            <button id="wk-enable-notif" class="btn btn-secondary btn-sm btn-block" style="margin-top:2px;font-size:12px">
              🔔 Attiva notifiche e timer a schermo spento
            </button>
          ` : restTimer.getNotificationPermission() === 'granted' ? `
            <div class="xs" style="color:var(--primary-bright);text-align:center">🔔 Notifica e schermo bloccato attivi</div>
          ` : ''}
        </div>

        <!-- Superset Context Banner -->
        ${supersetPeers.length > 1 ? `
          <div class="superset-banner">
            <div style="display:flex;justify-content:space-between;align-items:center">
              <span class="eyebrow violet">Superset ${escHtml(ex.groupId)} • Alternanza automatica</span>
              <span class="xs muted">${supersetPeers.length} esercizi</span>
            </div>
            <div class="superset-pills">
              ${supersetPeers.map(({ item, idx }) => `
                <button class="superset-switch ${idx === wk.currentExerciseIndex ? 'active' : ''}" data-ex-idx="${idx}">
                  ${escHtml(item.exerciseName)}
                </button>
              `).join('')}
            </div>
          </div>
        ` : ''}

        <!-- Main Exercise Card -->
        <section class="workout-ex-card">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
            <span class="eyebrow primary">Esercizio ${wk.currentExerciseIndex + 1} / ${wk.exercises.length}</span>
            <div style="display:flex;gap:5px;flex-wrap:wrap">
              ${ex.technique ? `<span class="badge violet">${escHtml(ex.technique)}</span>` : ''}
              <span class="badge amber tabular">Recupero: ${ex.restSec}s</span>
              ${ex.skipped ? `<span class="badge danger">Saltato</span>` : ''}
            </div>
          </div>

          <h3 class="workout-ex-title">${escHtml(ex.exerciseName)}</h3>

          <div class="xs muted" style="display:flex;gap:10px;flex-wrap:wrap;margin-bottom:10px">
            <span>Previste: <strong>${ex.sets.length} serie × ${escHtml(ex.sets[0]?.targetReps || '8-10')}${ex.mode === 'timed' ? 's' : ''}</strong></span>
            ${ex.routineNotes ? `<span>• ${escHtml(ex.routineNotes)}</span>` : ''}
          </div>

          <!-- Previous Session Comparison Box (Section 5.3) -->
          <div class="prev-session-box" style="margin-bottom:12px">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px">
              <span class="eyebrow" style="color:#7DD3FC">Ultima sessione</span>
              ${prevPerf ? `<span class="xs muted">${formatDateIt(prevPerf.date, { shortMonth: true })} • ${escHtml(prevPerf.routineName)}</span>` : ''}
            </div>
            ${prevPerf ? `
              <div class="prev-sets-chips">
                ${prevPerf.sets.map((ps, i) => `
                  <span class="prev-set-chip tabular ${ps.status === 'skipped' ? 'skipped' : ''}">
                    S${i + 1}: ${escHtml(formatSetCompact(ps, prevPerf.mode || ex.mode))}
                  </span>
                `).join('')}
              </div>
              ${prevPerf.rpe || prevPerf.comment ? `
                <div class="xs muted" style="margin-top:7px">
                  ${prevPerf.rpe ? `<strong style="color:#FBBF24">RPE ${prevPerf.rpe}/10</strong>` : ''}
                  ${prevPerf.comment ? ` — "${escHtml(prevPerf.comment)}"` : ''}
                </div>
              ` : ''}
            ` : `
              <p class="xs muted" style="margin:5px 0 0">Prima volta che registri questo esercizio. I risultati di oggi diventeranno il tuo riferimento!</p>
            `}
          </div>

          <!-- Sets Registration Table (Section 5.1) -->
          <div class="sets-table">
            <div class="sets-header ${isSingleCol ? 'single-col' : ''}">
              <span>#</span>
              ${ex.mode === 'weight_reps' ? `<span>Carico (kg)</span><span>Ripetizioni</span>` : ''}
              ${ex.mode === 'bodyweight' ? `<span>Ripetizioni (CL)</span>` : ''}
              ${ex.mode === 'timed' ? `<span>Durata (sec)</span>` : ''}
              <span style="text-align:right">Stato</span>
            </div>

            ${ex.sets.map((s, sIdx) => {
              const isNext = sIdx === nextPendingIdx;
              const prHit = isSetPR(s);
              const statusCls = s.status === 'completed' ? 'status-completed' : (s.status === 'skipped' ? 'status-skipped' : (isNext ? 'next-up' : ''));
              return `
                <div class="set-row ${statusCls} ${isSingleCol ? 'single-col' : ''}" data-set-idx="${sIdx}">
                  <button type="button" class="set-num tabular st-toggle-warm" data-s="${sIdx}" title="Tocca per serie di riscaldamento (W)" style="${s.isWarmup ? 'background:var(--amber);color:#1A1202' : ''}">
                    ${s.isWarmup ? 'W' : (prHit ? '🏆' : sIdx + 1)}
                  </button>

                  ${ex.mode === 'weight_reps' ? `
                    <div class="stepper-input">
                      <button type="button" class="st-dec-w" data-s="${sIdx}" aria-label="Riduci carico">−</button>
                      <input type="number" step="0.5" min="0" inputmode="decimal" class="st-in-w tabular" data-s="${sIdx}" value="${s.weight}" aria-label="Carico serie ${sIdx + 1}" />
                      <button type="button" class="st-inc-w" data-s="${sIdx}" aria-label="Aumenta carico">+</button>
                    </div>
                  ` : ''}

                  <div class="stepper-input">
                    <button type="button" class="st-dec-r" data-s="${sIdx}" aria-label="Riduci ripetizioni">−</button>
                    <input type="number" step="1" min="0" inputmode="numeric" class="st-in-r tabular" data-s="${sIdx}" value="${s.reps}" aria-label="Ripetizioni serie ${sIdx + 1}" />
                    <button type="button" class="st-inc-r" data-s="${sIdx}" aria-label="Aumenta ripetizioni">+</button>
                  </div>

                  <div class="set-actions">
                    <button type="button" class="set-action-btn complete ${s.status === 'completed' ? 'active' : ''}" data-s="${sIdx}" title="Segna completata" aria-label="Completa serie ${sIdx + 1}">✓</button>
                    <button type="button" class="set-action-btn skip ${s.status === 'skipped' ? 'active' : ''}" data-s="${sIdx}" title="Salta serie" aria-label="Salta serie ${sIdx + 1}">✕</button>
                  </div>
                </div>
              `;
            }).join('')}
          </div>

          <div style="display:flex;justify-content:space-between;align-items:center;margin-top:10px;gap:6px;flex-wrap:wrap">
            <div style="display:flex;gap:6px;flex-wrap:wrap">
              <button id="wk-add-set" class="btn btn-secondary btn-sm">+ Serie</button>
              ${ex.mode === 'weight_reps' ? `<button id="wk-plate-calc" class="btn btn-secondary btn-sm">🏋️ Dischi</button>` : ''}
              ${ex.mode === 'timed' ? `<button id="wk-timed-exec" class="btn btn-amber btn-sm">⏱ Cronometro serie</button>` : ''}
            </div>
            <button id="wk-edit-rest" class="btn btn-ghost btn-sm tabular">⏱ Rec: ${ex.restSec}s ✎</button>
          </div>
          <div class="xs muted" style="margin-top:6px">Tocca il numero della serie (<strong>1, 2...</strong>) per marcarla come <strong>W</strong> (riscaldamento).</div>
        </section>

        <!-- Primary Giant One-Hand Controls -->
        <div class="stack-sm">
          ${nextPendingIdx !== -1 ? `
            <button id="wk-complete-next" class="btn btn-primary btn-xl btn-block">
              ✓ Completa Serie ${nextPendingIdx + 1}
            </button>
          ` : `
            <button id="wk-next-ex-big" class="btn btn-primary btn-xl btn-block">
              ${wk.currentExerciseIndex < wk.exercises.length - 1 ? 'Passa all\'esercizio successivo →' : 'Vai al riepilogo finale ✓'}
            </button>
          `}

          <div class="btn-row">
            <button id="wk-start-rest" class="btn btn-amber btn-sm">⏱ Avvia recupero (${ex.restSec}s)</button>
            ${nextPendingIdx !== -1 ? `<button id="wk-skip-next-set" class="btn btn-secondary btn-sm">Salta serie ${nextPendingIdx + 1}</button>` : ''}
          </div>

          <div class="btn-row">
            <button id="wk-prev-ex" class="btn btn-secondary btn-sm" ${wk.currentExerciseIndex === 0 ? 'disabled' : ''}>← Prec.</button>
            <button id="wk-skip-ex" class="btn btn-danger btn-sm">${ex.skipped ? 'Ripristina es.' : 'Salta esercizio'}</button>
            <button id="wk-next-ex" class="btn btn-secondary btn-sm">
              ${wk.currentExerciseIndex < wk.exercises.length - 1 ? 'Succ. →' : 'Fine ✓'}
            </button>
          </div>
        </div>

        <!-- RPE & Personal Comments Card (Section 6) -->
        <section class="card card-compact">
          <div class="section-header" style="margin-bottom:8px">
            <span class="eyebrow">Difficoltà percepita (RPE)</span>
            <span class="badge ${ex.rpe ? 'amber' : ''}">${ex.rpe ? `RPE ${ex.rpe}/10` : 'Opzionale'}</span>
          </div>
          <div class="rpe-grid">
            ${Array.from({ length: 10 }, (_, i) => i + 1).map((val) => {
              const tier = val <= 6 ? 'low' : (val >= 9 ? 'high' : '');
              return `<button type="button" class="rpe-btn ${tier} ${ex.rpe === val ? 'active' : ''}" data-rpe="${val}">${val}</button>`;
            }).join('')}
          </div>

          <div class="divider"></div>

          <label class="form-label" for="wk-ex-comment" style="display:block;margin-bottom:6px">Commento esercizio</label>
          <textarea id="wk-ex-comment" class="textarea" style="min-height:64px" placeholder="Es. Ultima serie dura, aumentare carico prossima volta...">${escHtml(ex.comment || '')}</textarea>
          <div class="chip-scroll" style="margin-top:8px">
            ${commentPresets.map((p) => `<button type="button" class="chip wk-comment-chip" data-text="${escHtml(p)}">+ ${escHtml(p)}</button>`).join('')}
          </div>
        </section>
      ` : `
        <div class="empty-state" style="margin-top:16px">
          <h3 style="margin:0 0 8px">Allenamento libero avviato</h3>
          <p class="small muted" style="margin:0 0 14px">Aggiungi il primo esercizio dall'archivio o creane uno nuovo al volo.</p>
          <button id="wk-empty-add-ex" class="btn btn-primary btn-xl">+ Aggiungi esercizio</button>
        </div>
      `}
    </div>
  `;

  // Live elapsed timer
  elapsedInterval = setInterval(() => {
    const el = container.querySelector('#wk-elapsed');
    if (el) {
      const s = Math.max(0, Math.floor((Date.now() - new Date(wk.startedAt).getTime()) / 1000));
      el.textContent = formatDuration(s);
    }
  }, 1000);

  // Live rest timer updates
  timerUnsub = restTimer.onTick((snap) => {
    const dock = container.querySelector('#wk-timer-dock');
    if (!dock) return;
    dock.classList.toggle('hidden', !snap.active);
    dock.classList.toggle('finished', snap.finished);
    const clk = container.querySelector('#wk-timer-clock');
    const lbl = container.querySelector('#wk-timer-label');
    const bar = container.querySelector('#wk-timer-bar');
    const tog = container.querySelector('#wk-timer-toggle');
    if (clk) clk.textContent = formatClock(snap.remainingSec);
    if (lbl) lbl.textContent = snap.finished ? 'Recupero terminato!' : (snap.paused ? 'Recupero in pausa' : 'Recupero in corso');
    if (bar) bar.style.width = `${snap.progress}%`;
    if (tog) tog.textContent = snap.paused ? '▶ Riprendi' : '⏸ Pausa';
  });

  // Top bar events
  container.querySelector('#wk-minimize').addEventListener('click', () => {
    app.navigate('dashboard');
  });

  const handleAddEx = () => {
    openExercisePickerModal((chosen) => {
      store.addExerciseToActiveWorkout(chosen.id);
      showToast(`Aggiunto: ${chosen.name}`);
      renderWorkout(container, app);
    });
  };
  container.querySelector('#wk-add-ex-top').addEventListener('click', handleAddEx);
  container.querySelector('#wk-empty-add-ex')?.addEventListener('click', handleAddEx);

  container.querySelector('#wk-finish-top').addEventListener('click', () => {
    showingSummary = true;
    renderWorkout(container, app);
  });

  if (!ex) return;

  // Stepper & Superset switching
  container.querySelectorAll('[data-ex-idx]').forEach((btn) => {
    btn.addEventListener('click', () => {
      wk.currentExerciseIndex = Number(btn.dataset.exIdx);
      store.saveActiveWorkoutSync();
      renderWorkout(container, app);
    });
  });

  // Timer dock controls
  container.querySelector('#wk-timer-minus')?.addEventListener('click', () => restTimer.adjust(-15));
  container.querySelector('#wk-timer-plus')?.addEventListener('click', () => restTimer.adjust(15));
  container.querySelector('#wk-timer-toggle')?.addEventListener('click', () => {
    const snap = restTimer.getSnapshot();
    if (snap.paused) restTimer.resume();
    else restTimer.pause();
  });
  container.querySelector('#wk-timer-skip')?.addEventListener('click', () => restTimer.skip());
  container.querySelector('#wk-enable-notif')?.addEventListener('click', async () => {
    const res = await restTimer.requestNotificationPermission();
    if (res === 'granted') {
      store.updateSettings({ notificationsEnabled: true });
      showToast('Notifiche timer attivate!');
      // Re-schedule current running timer in SW immediately
      const snap = restTimer.getSnapshot();
      if (snap.running) restTimer.start(snap.remainingSec, ex.exerciseName);
    } else if (res === 'denied') {
      showToast('Notifiche bloccate dal browser: attivale dalle impostazioni del sito.', 'warning', 4000);
    }
    renderWorkout(container, app);
  });
  container.querySelector('#wk-timer-next')?.addEventListener('click', () => {
    restTimer.skip();
    if (nextPendingIdx === -1 && wk.currentExerciseIndex < wk.exercises.length - 1) {
      wk.currentExerciseIndex += 1;
      store.saveActiveWorkoutSync();
      renderWorkout(container, app);
    }
  });

  // Helper: complete a set with Superset auto-alternation + optional auto-timer
  const markSetStatus = (sIdx, newStatus) => {
    const targetSet = ex.sets[sIdx];
    if (!targetSet) return;
    targetSet.status = targetSet.status === newStatus ? 'pending' : newStatus;
    if (targetSet.status === 'completed') {
      ex.skipped = false;
      if (isSetPR(targetSet)) {
        showToast(`🏆 Nuovo Record Personale su ${ex.exerciseName}!`, 'success', 3400);
      }
    }
    store.saveActiveWorkoutSync();

    if (targetSet.status === 'completed') {
      // Superset handling: if this exercise is part of a superset group, check if another peer has pending set at same or lower round
      if (supersetPeers.length > 1) {
        const myPosInGroup = supersetPeers.findIndex((p) => p.idx === wk.currentExerciseIndex);
        const nextPeer = supersetPeers[(myPosInGroup + 1) % supersetPeers.length];
        const isLastInGroup = myPosInGroup === supersetPeers.length - 1;
        const peerHasPending = nextPeer && nextPeer.item.sets.some((s) => s.status === 'pending');

        if (!isLastInGroup && peerHasPending) {
          wk.currentExerciseIndex = nextPeer.idx;
          store.saveActiveWorkoutSync();
          showToast(`Superset ${ex.groupId}: passa a ${nextPeer.item.exerciseName}`);
          renderWorkout(container, app);
          return;
        }
        // Completed last exercise in superset round -> start rest & jump back to first peer if pending
        if (store.state.settings.autoStartTimer !== false && ex.restSec > 0) {
          restTimer.start(ex.restSec, ex.exerciseName);
        }
        if (isLastInGroup && peerHasPending) {
          wk.currentExerciseIndex = nextPeer.idx;
          store.saveActiveWorkoutSync();
        }
      } else if (store.state.settings.autoStartTimer !== false && ex.restSec > 0) {
        restTimer.start(ex.restSec, ex.exerciseName);
      }
    }
    renderWorkout(container, app);
  };

  // Set inputs & buttons
  container.querySelectorAll('.st-in-w').forEach((inp) => {
    inp.addEventListener('change', (e) => {
      const i = Number(e.target.dataset.s);
      ex.sets[i].weight = Math.max(0, parseFloat(e.target.value) || 0);
      store.saveActiveWorkoutSync();
    });
  });

  container.querySelectorAll('.st-in-r').forEach((inp) => {
    inp.addEventListener('change', (e) => {
      const i = Number(e.target.dataset.s);
      ex.sets[i].reps = Math.max(0, parseInt(e.target.value, 10) || 0);
      store.saveActiveWorkoutSync();
    });
  });

  container.querySelectorAll('.st-dec-w').forEach((btn) => {
    btn.addEventListener('click', () => {
      const i = Number(btn.dataset.s);
      ex.sets[i].weight = Math.max(0, Math.round(((Number(ex.sets[i].weight) || 0) - 2.5) * 10) / 10);
      store.saveActiveWorkoutSync();
      renderWorkout(container, app);
    });
  });

  container.querySelectorAll('.st-inc-w').forEach((btn) => {
    btn.addEventListener('click', () => {
      const i = Number(btn.dataset.s);
      ex.sets[i].weight = Math.round(((Number(ex.sets[i].weight) || 0) + 2.5) * 10) / 10;
      store.saveActiveWorkoutSync();
      renderWorkout(container, app);
    });
  });

  container.querySelectorAll('.st-dec-r').forEach((btn) => {
    btn.addEventListener('click', () => {
      const i = Number(btn.dataset.s);
      const step = ex.mode === 'timed' ? 5 : 1;
      ex.sets[i].reps = Math.max(0, (Number(ex.sets[i].reps) || 0) - step);
      store.saveActiveWorkoutSync();
      renderWorkout(container, app);
    });
  });

  container.querySelectorAll('.st-inc-r').forEach((btn) => {
    btn.addEventListener('click', () => {
      const i = Number(btn.dataset.s);
      const step = ex.mode === 'timed' ? 5 : 1;
      ex.sets[i].reps = (Number(ex.sets[i].reps) || 0) + step;
      store.saveActiveWorkoutSync();
      renderWorkout(container, app);
    });
  });

  container.querySelectorAll('.st-toggle-warm').forEach((btn) => {
    btn.addEventListener('click', () => {
      const i = Number(btn.dataset.s);
      ex.sets[i].isWarmup = !ex.sets[i].isWarmup;
      store.saveActiveWorkoutSync();
      showToast(ex.sets[i].isWarmup ? `Serie ${i + 1}: Riscaldamento (W)` : `Serie ${i + 1}: Serie allenante`);
      renderWorkout(container, app);
    });
  });

  container.querySelector('#wk-plate-calc')?.addEventListener('click', () => {
    const refSet = ex.sets[nextPendingIdx !== -1 ? nextPendingIdx : 0];
    openPlateCalculatorModal(refSet ? Number(refSet.weight) || 60 : 60);
  });

  container.querySelector('#wk-timed-exec')?.addEventListener('click', () => {
    const targetIdx = nextPendingIdx !== -1 ? nextPendingIdx : 0;
    const targetSet = ex.sets[targetIdx];
    const targetSec = Math.max(5, Number(targetSet?.reps) || 60);
    openTimedSetModal(ex.exerciseName, targetSec, (elapsedDone) => {
      if (targetSet) {
        targetSet.reps = elapsedDone;
        markSetStatus(targetIdx, 'completed');
      }
    });
  });

  container.querySelector('#wk-manage-ex')?.addEventListener('click', () => {
    openManageWorkoutExercisesModal(wk, () => renderWorkout(container, app));
  });

  container.querySelectorAll('.set-action-btn.complete').forEach((btn) => {
    btn.addEventListener('click', () => markSetStatus(Number(btn.dataset.s), 'completed'));
  });

  container.querySelectorAll('.set-action-btn.skip').forEach((btn) => {
    btn.addEventListener('click', () => markSetStatus(Number(btn.dataset.s), 'skipped'));
  });

  container.querySelector('#wk-complete-next')?.addEventListener('click', () => {
    if (nextPendingIdx !== -1) markSetStatus(nextPendingIdx, 'completed');
  });

  container.querySelector('#wk-skip-next-set')?.addEventListener('click', () => {
    if (nextPendingIdx !== -1) markSetStatus(nextPendingIdx, 'skipped');
  });

  container.querySelector('#wk-start-rest')?.addEventListener('click', () => {
    restTimer.start(ex.restSec || 90, ex.exerciseName);
  });

  container.querySelector('#wk-add-set')?.addEventListener('click', () => {
    const last = ex.sets[ex.sets.length - 1] || { weight: 0, reps: 10, targetWeight: 0, targetReps: '10' };
    ex.sets.push({
      setNumber: ex.sets.length + 1,
      targetWeight: last.targetWeight,
      targetReps: last.targetReps,
      weight: last.weight,
      reps: last.reps,
      status: 'pending'
    });
    store.saveActiveWorkoutSync();
    renderWorkout(container, app);
  });

  container.querySelector('#wk-edit-rest')?.addEventListener('click', () => {
    openModal({
      title: 'Tempo di recupero esercizio',
      bodyHtml: `
        <div class="form-group">
          <label class="form-label" for="wk-rest-val">Secondi di recupero</label>
          <input id="wk-rest-val" class="input tabular" type="number" min="0" max="600" step="5" value="${ex.restSec}" />
        </div>
        <div style="display:flex;gap:6px;flex-wrap:wrap">
          ${[30, 45, 60, 75, 90, 120, 150, 180].map((v) => `<button type="button" class="chip rest-preset" data-v="${v}">${v}s</button>`).join('')}
        </div>
      `,
      footerHtml: `<button id="wk-rest-save" class="btn btn-primary btn-block">Applica</button>`,
      onMount: ({ bodyEl, footerEl, close }) => {
        const inp = bodyEl.querySelector('#wk-rest-val');
        bodyEl.querySelectorAll('.rest-preset').forEach((p) => {
          p.addEventListener('click', () => { inp.value = p.dataset.v; });
        });
        footerEl.querySelector('#wk-rest-save').addEventListener('click', () => {
          ex.restSec = Math.max(0, parseInt(inp.value, 10) || 60);
          store.saveActiveWorkoutSync();
          close();
          renderWorkout(container, app);
        });
      }
    });
  });

  const goNextEx = () => {
    if (wk.currentExerciseIndex < wk.exercises.length - 1) {
      wk.currentExerciseIndex += 1;
      store.saveActiveWorkoutSync();
      renderWorkout(container, app);
    } else {
      showingSummary = true;
      renderWorkout(container, app);
    }
  };

  container.querySelector('#wk-prev-ex')?.addEventListener('click', () => {
    if (wk.currentExerciseIndex > 0) {
      wk.currentExerciseIndex -= 1;
      store.saveActiveWorkoutSync();
      renderWorkout(container, app);
    }
  });
  container.querySelector('#wk-next-ex')?.addEventListener('click', goNextEx);
  container.querySelector('#wk-next-ex-big')?.addEventListener('click', goNextEx);

  container.querySelector('#wk-skip-ex')?.addEventListener('click', () => {
    ex.skipped = !ex.skipped;
    if (ex.skipped) {
      for (const s of ex.sets) {
        if (s.status === 'pending') s.status = 'skipped';
      }
      store.saveActiveWorkoutSync();
      showToast(`Esercizio saltato: ${ex.exerciseName}`, 'warning');
      if (wk.currentExerciseIndex < wk.exercises.length - 1) {
        wk.currentExerciseIndex += 1;
        store.saveActiveWorkoutSync();
      }
    } else {
      for (const s of ex.sets) {
        if (s.status === 'skipped') s.status = 'pending';
      }
      store.saveActiveWorkoutSync();
    }
    renderWorkout(container, app);
  });

  // RPE buttons
  container.querySelectorAll('.rpe-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const val = Number(btn.dataset.rpe);
      ex.rpe = ex.rpe === val ? null : val;
      store.saveActiveWorkoutSync();
      renderWorkout(container, app);
    });
  });

  // Comment input & quick chips
  const commentEl = container.querySelector('#wk-ex-comment');
  commentEl.addEventListener('input', (e) => {
    ex.comment = e.target.value;
    store.saveActiveWorkoutSync();
  });

  container.querySelectorAll('.wk-comment-chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      const txt = chip.dataset.text;
      ex.comment = ex.comment ? `${ex.comment.trim()}. ${txt}` : txt;
      commentEl.value = ex.comment;
      store.saveActiveWorkoutSync();
    });
  });
}

/* =========================================================
   Workout Completion Summary Screen (Section 7)
   ========================================================= */
function renderWorkoutSummary(container, wk, app) {
  const durationSec = Math.max(1, Math.round((Date.now() - new Date(wk.startedAt).getTime()) / 1000));
  const stats = computeSessionStats(wk);
  const prevRoutineSession = store.getPreviousRoutineSession(wk.routineId, wk.routineName);
  const prevStats = prevRoutineSession ? computeSessionStats(prevRoutineSession) : null;
  const volDelta = prevStats ? Math.round((stats.totalVolume - prevStats.totalVolume) * 10) / 10 : null;

  container.innerHTML = `
    <div class="workout-topbar">
      <button id="sum-back" class="btn btn-secondary btn-sm">← Riprendi</button>
      <strong style="font-size:15px">Riepilogo allenamento</strong>
      <button id="sum-discard" class="btn btn-danger btn-sm">Annulla</button>
    </div>

    <div class="workout-body">
      <section class="card card-hero">
        <span class="eyebrow primary">Sessione conclusa</span>
        <h2 style="margin:4px 0 4px;font-size:22px;font-weight:900">${escHtml(wk.routineName)}</h2>
        <p class="small muted" style="margin:0">Durata complessiva: <strong style="color:var(--text)">${formatDuration(durationSec)}</strong></p>
      </section>

      <section class="kpi-grid">
        <div class="kpi-card">
          <span class="kpi-label">Esercizi completati</span>
          <span class="kpi-value tabular">${stats.completedExercises} / ${stats.totalExercises}</span>
          <span class="xs muted">${stats.skippedExercises} saltati</span>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">Serie completate</span>
          <span class="kpi-value tabular">${stats.completedSets}</span>
          <span class="xs muted">${stats.skippedSets} saltate${stats.pendingSets ? ` • ${stats.pendingSets} non fatte` : ''}</span>
        </div>
        <div class="kpi-card" style="grid-column:span 2">
          <span class="kpi-label">Volume totale sollevato</span>
          <div style="display:flex;align-items:baseline;justify-content:space-between;gap:8px">
            <span class="kpi-value tabular">${formatNumber(stats.totalVolume, 0)} kg</span>
            ${volDelta !== null ? `
              <span class="small ${volDelta > 0 ? 'delta-pos' : (volDelta < 0 ? 'delta-neg' : 'delta-zero')}">
                ${volDelta > 0 ? '+' : ''}${formatNumber(volDelta, 0)} kg vs ultima volta
              </span>
            ` : '<span class="xs muted">Prima sessione di questa scheda</span>'}
          </div>
        </div>
      </section>

      <section class="card card-compact">
        <span class="eyebrow">Dettaglio esercizi</span>
        <div class="stack-sm" style="margin-top:8px">
          ${wk.exercises.map((ex) => {
            const comp = ex.sets.filter((s) => s.status === 'completed');
            const skip = ex.sets.filter((s) => s.status === 'skipped');
            return `
              <div style="padding:8px 0;border-bottom:1px solid var(--border)">
                <div style="display:flex;justify-content:space-between;align-items:center;gap:6px">
                  <strong class="small">${escHtml(ex.exerciseName)}</strong>
                  <div style="display:flex;gap:4px">
                    ${ex.rpe ? `<span class="badge amber">RPE ${ex.rpe}</span>` : ''}
                    ${ex.skipped ? `<span class="badge danger">Saltato</span>` : `<span class="badge primary">${comp.length} serie</span>`}
                  </div>
                </div>
                <div class="xs muted tabular" style="margin-top:3px">
                  ${comp.length ? comp.map((s) => formatSetCompact(s, ex.mode)).join(' • ') : 'Nessuna serie completata'}
                  ${skip.length ? ` (${skip.length} saltate)` : ''}
                </div>
                ${ex.comment ? `<div class="xs muted" style="margin-top:2px;font-style:italic">"${escHtml(ex.comment)}"</div>` : ''}
              </div>
            `;
          }).join('')}
        </div>
      </section>

      <section class="card card-compact">
        <label class="form-label" for="sum-general-comment" style="display:block;margin-bottom:6px">Commento generale allenamento</label>
        <textarea id="sum-general-comment" class="textarea" placeholder="Sensazioni generali, energia, sonno, note per la prossima volta...">${escHtml(wk.generalComment || '')}</textarea>
      </section>

      ${wk.routineId ? `
        <section class="card card-compact" style="display:flex;align-items:center;justify-content:space-between;gap:10px">
          <div>
            <strong class="small">Aggiorna anche la scheda "${escHtml(wk.routineName)}"</strong>
            <div class="xs muted">Salva i nuovi carichi, numero serie ed eventuali esercizi aggiunti nella scheda (lo storico passato resta intatto).</div>
          </div>
          <input id="sum-update-routine" type="checkbox" style="width:22px;height:22px;accent-color:var(--primary);flex-shrink:0" />
        </section>
      ` : ''}

      <button id="sum-confirm-save" class="btn btn-primary btn-xl btn-block">
        ✓ Conferma e Salva Allenamento
      </button>
    </div>
  `;

  const commentBox = container.querySelector('#sum-general-comment');
  commentBox.addEventListener('input', (e) => {
    wk.generalComment = e.target.value;
    store.saveActiveWorkoutSync();
  });

  container.querySelector('#sum-back').addEventListener('click', () => {
    showingSummary = false;
    renderWorkout(container, app);
  });

  container.querySelector('#sum-discard').addEventListener('click', async () => {
    const ok = await confirmDialog({
      title: 'Annulla allenamento',
      message: 'Vuoi eliminare questa sessione in corso senza salvarla nello storico?',
      confirmLabel: 'Scarta sessione',
      danger: true
    });
    if (ok) {
      restTimer.skip();
      restTimer.releaseWakeLock();
      showingSummary = false;
      store.discardActiveWorkout();
      showToast('Allenamento scartato', 'warning');
      app.navigate('dashboard');
    }
  });

  container.querySelector('#sum-confirm-save').addEventListener('click', () => {
    const updateRoutine = !!container.querySelector('#sum-update-routine')?.checked;
    restTimer.skip();
    restTimer.releaseWakeLock();
    const saved = store.finishActiveWorkout(commentBox.value, updateRoutine);
    showingSummary = false;
    showToast(updateRoutine ? 'Allenamento salvato e scheda aggiornata!' : 'Allenamento salvato nello storico!');
    app.navigate('history', { openSessionId: saved.id });
  });
}

/* =========================================================
   Helper Modals: Plate Calculator, Timed Exercise, Reorder
   ========================================================= */
function openPlateCalculatorModal(initialWeight) {
  let barKg = 20;
  let totalKg = initialWeight || 60;

  openModal({
    title: 'Calcolatore dischi bilanciere',
    bodyHtml: `
      <div class="form-row">
        <div class="form-group">
          <label class="form-label" for="pc-total">Carico totale (kg)</label>
          <input id="pc-total" class="input tabular" type="number" step="0.5" min="0" value="${totalKg}" />
        </div>
        <div class="form-group">
          <label class="form-label" for="pc-bar">Bilanciere</label>
          <select id="pc-bar" class="select">
            <option value="20" selected>Olimpionico (20 kg)</option>
            <option value="15">Medio (15 kg)</option>
            <option value="10">EZ / Corto (10 kg)</option>
            <option value="0">Solo dischi (0 kg)</option>
          </select>
        </div>
      </div>
      <div id="pc-output" class="card card-compact" style="background:var(--surface)"></div>
    `,
    onMount: ({ bodyEl }) => {
      const inpTotal = bodyEl.querySelector('#pc-total');
      const selBar = bodyEl.querySelector('#pc-bar');
      const out = bodyEl.querySelector('#pc-output');

      const update = () => {
        totalKg = parseFloat(inpTotal.value) || 0;
        barKg = parseFloat(selBar.value) || 0;
        const res = calculateBarbellPlates(totalKg, barKg);
        if (totalKg <= barKg) {
          out.innerHTML = `<p class="small muted" style="margin:0;text-align:center">Solo bilanciere (${barKg} kg), nessun disco necessario.</p>`;
          return;
        }
        out.innerHTML = `
          <span class="eyebrow primary">Carica per ogni lato:</span>
          <div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:10px">
            ${res.perSide.length
              ? res.perSide.map((p) => `<span class="badge primary tabular" style="font-size:14px;padding:6px 11px">${p} kg</span>`).join('')
              : '<span class="xs muted">Nessun disco standard applicabile</span>'
            }
          </div>
          <div class="xs muted tabular" style="margin-top:10px">
            Totale effettivo: <strong>${res.achievable} kg</strong>
            ${res.remainder > 0 ? ` • Resto non caricabile: ${res.remainder} kg` : ''}
          </div>
        `;
      };
      inpTotal.addEventListener('input', update);
      selBar.addEventListener('change', update);
      update();
    }
  });
}

function openTimedSetModal(exerciseName, targetSec, onComplete) {
  let remaining = targetSec;
  let running = false;
  let endTs = null;
  let elapsed = 0;

  openModal({
    title: `Timer serie: ${exerciseName}`,
    bodyHtml: `
      <div style="text-align:center;padding:12px 0">
        <span class="eyebrow amber" id="ts-status">Obiettivo: ${targetSec} secondi</span>
        <div id="ts-clock" class="timer-clock tabular" style="font-size:48px;margin:10px 0">${formatClock(targetSec)}</div>
        <div class="progress-track" style="margin:12px 0">
          <div id="ts-bar" class="progress-fill" style="width:0%"></div>
        </div>
        <div class="btn-row" style="margin-top:14px">
          <button id="ts-start-pause" class="btn btn-primary btn-xl">▶ Avvia</button>
          <button id="ts-finish" class="btn btn-secondary">✓ Completa ora</button>
        </div>
      </div>
    `,
    onMount: ({ bodyEl, close }) => {
      const clk = bodyEl.querySelector('#ts-clock');
      const bar = bodyEl.querySelector('#ts-bar');
      const statusEl = bodyEl.querySelector('#ts-status');
      const spBtn = bodyEl.querySelector('#ts-start-pause');

      const tick = () => {
        if (!running || !endTs) return;
        const leftMs = Math.max(0, endTs - Date.now());
        remaining = Math.ceil(leftMs / 1000);
        elapsed = Math.min(targetSec, Math.round((targetSec * 1000 - leftMs) / 1000));
        clk.textContent = formatClock(remaining);
        bar.style.width = `${Math.min(100, (elapsed / targetSec) * 100)}%`;
        if (leftMs <= 0) {
          clearInterval(setCountdownId);
          setCountdownId = null;
          running = false;
          statusEl.textContent = 'Serie completata!';
          if (navigator.vibrate) try { navigator.vibrate([250, 100, 250]); } catch (_) {}
          close();
          onComplete(targetSec);
        }
      };

      spBtn.addEventListener('click', () => {
        if (!running) {
          running = true;
          endTs = Date.now() + remaining * 1000;
          spBtn.textContent = '⏸ Pausa';
          statusEl.textContent = 'In esecuzione...';
          setCountdownId = setInterval(tick, 200);
        } else {
          running = false;
          clearInterval(setCountdownId);
          setCountdownId = null;
          spBtn.textContent = '▶ Riprendi';
          statusEl.textContent = 'In pausa';
        }
      });

      bodyEl.querySelector('#ts-finish').addEventListener('click', () => {
        if (setCountdownId) { clearInterval(setCountdownId); setCountdownId = null; }
        close();
        onComplete(elapsed > 0 ? elapsed : targetSec);
      });
    },
    onClose: () => {
      if (setCountdownId) { clearInterval(setCountdownId); setCountdownId = null; }
    }
  });
}

function openManageWorkoutExercisesModal(wk, onChanged) {
  const renderList = () => {
    openModal({
      title: 'Ordina o rimuovi esercizi',
      bodyHtml: `
        <div class="stack-sm">
          ${wk.exercises.map((item, idx) => `
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:9px 10px;border-radius:10px;background:var(--surface);border:1px solid var(--border)">
              <div style="min-width:0;flex:1">
                <strong class="small">${idx + 1}. ${escHtml(item.exerciseName)}</strong>
                <div class="xs muted">${item.sets.filter((s) => s.status === 'completed').length}/${item.sets.length} serie fatte</div>
              </div>
              <div style="display:flex;gap:4px">
                <button class="icon-btn sm mw-up" data-i="${idx}" ${idx === 0 ? 'disabled' : ''}>↑</button>
                <button class="icon-btn sm mw-down" data-i="${idx}" ${idx === wk.exercises.length - 1 ? 'disabled' : ''}>↓</button>
                <button class="icon-btn sm danger-subtle mw-del" data-i="${idx}">✕</button>
              </div>
            </div>
          `).join('')}
        </div>
      `,
      footerHtml: `<button id="mw-done" class="btn btn-primary btn-block">Fatto</button>`,
      onMount: ({ bodyEl, footerEl, close }) => {
        bodyEl.querySelectorAll('.mw-up').forEach((b) => {
          b.addEventListener('click', () => {
            const i = Number(b.dataset.i);
            store.moveActiveWorkoutExercise(i, i - 1);
            onChanged();
            renderList();
          });
        });
        bodyEl.querySelectorAll('.mw-down').forEach((b) => {
          b.addEventListener('click', () => {
            const i = Number(b.dataset.i);
            store.moveActiveWorkoutExercise(i, i + 1);
            onChanged();
            renderList();
          });
        });
        bodyEl.querySelectorAll('.mw-del').forEach((b) => {
          b.addEventListener('click', () => {
            const i = Number(b.dataset.i);
            store.removeExerciseFromActiveWorkout(i);
            showToast('Esercizio rimosso dalla sessione');
            onChanged();
            if (wk.exercises.length) renderList();
            else close();
          });
        });
        footerEl.querySelector('#mw-done').addEventListener('click', () => close());
      }
    });
  };
  renderList();
}
