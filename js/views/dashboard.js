/* =========================================================
   Dashboard / Home View (Section 2)
   ========================================================= */

import { store } from '../store.js';
import { restTimer } from '../timer.js';
import {
  DAYS_IT,
  escHtml,
  getIsoWeekday,
  formatDateIt,
  formatDuration,
  formatNumber,
  computeSessionStats,
  openModal,
  showToast
} from '../utils.js';
import { openLogActivityModal } from './schedule.js';

export function renderDashboard(container, app) {
  const plan = store.getActiveWeeklyPlan();
  const routines = store.getRoutines();
  const history = store.getHistory();
  const settings = store.state.settings;
  const todayIso = getIsoWeekday(new Date());
  const todayDay = store.getPlanDay(plan, todayIso);
  const todayEntries = todayDay.entries || [];
  const todayRoutines = todayEntries
    .filter((e) => e.type === 'routine')
    .map((e) => ({ entry: e, routine: store.getRoutineById(e.routineId) }))
    .filter((x) => x.routine);
  const todayActivities = todayEntries.filter((e) => e.type === 'activity');
  const primaryTodayRoutine = todayRoutines[0]?.routine || null;

  // Find next scheduled routine (tomorrow..+7 days)
  let nextWorkout = null;
  for (let offset = 1; offset <= 7; offset++) {
    const dayIso = ((todayIso - 1 + offset) % 7) + 1;
    const dObj = store.getPlanDay(plan, dayIso);
    const firstRtEntry = (dObj.entries || []).find((e) => e.type === 'routine' && store.getRoutineById(e.routineId));
    if (firstRtEntry) {
      nextWorkout = {
        dayName: DAYS_IT[dayIso - 1].name,
        offset,
        routine: store.getRoutineById(firstRtEntry.routineId)
      };
      break;
    }
  }

  const lastSession = history[0] || null;
  const lastStats = lastSession ? computeSessionStats(lastSession) : null;

  const { completedIsoDays, sessionsThisWeek } = store.getCurrentWeekCompletedDays();
  const weeklyGoal = Math.max(1, Number(settings.weeklyGoal) || 4);
  const goalPct = Math.min(100, Math.round((completedIsoDays.size / weeklyGoal) * 100));
  const todayName = DAYS_IT[todayIso - 1].name;

  container.innerHTML = `
    <!-- Hero: Today's Scheduled Workout -->
    <section class="card card-hero">
      <div class="section-header" style="margin-bottom:6px">
        <span class="eyebrow primary">Oggi • ${escHtml(todayName)}</span>
        <span class="badge">${escHtml(plan?.name || 'Programmazione')}</span>
      </div>

      ${todayRoutines.length ? `
        <h2 style="margin:2px 0 4px;font-size:22px;font-weight:900;letter-spacing:-0.02em">${escHtml(primaryTodayRoutine.name)}</h2>
        <p class="small muted" style="margin:0 0 12px">
          ${primaryTodayRoutine.items.length} esercizi
          ${todayRoutines[0].entry.notes ? ` • ${escHtml(todayRoutines[0].entry.notes)}` : (primaryTodayRoutine.description ? ` • ${escHtml(primaryTodayRoutine.description)}` : '')}
        </p>
        ${(todayRoutines.length > 1 || todayActivities.length > 0) ? `
          <div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:12px">
            ${todayRoutines.slice(1).map((x) => `<button class="badge primary dash-extra-rt" data-rt="${escHtml(x.routine.id)}">▶ ${escHtml(x.routine.name)}</button>`).join('')}
            ${todayActivities.map((a) => `<button class="badge sky dash-log-act" data-name="${escHtml(a.activityName)}" data-notes="${escHtml(a.notes || '')}">✓ Completa: ${escHtml(a.activityName)}</button>`).join('')}
          </div>
        ` : ''}
        <button id="dash-start-today" class="btn btn-primary btn-xl btn-block">
          ▶ Inizia allenamento di oggi
        </button>
      ` : todayActivities.length ? `
        <h2 style="margin:2px 0 4px;font-size:21px;font-weight:900">${todayActivities.map((a) => escHtml(a.activityName)).join(' + ')}</h2>
        <p class="small muted" style="margin:0 0 12px">${escHtml(todayActivities[0].notes || 'Attività programmate per oggi.')}</p>
        <div class="stack-sm" style="margin-bottom:10px">
          ${todayActivities.map((a) => `
            <button class="btn btn-primary btn-block dash-log-act" data-name="${escHtml(a.activityName)}" data-notes="${escHtml(a.notes || '')}">✓ Segna completata: ${escHtml(a.activityName)}</button>
          `).join('')}
        </div>
        <div class="btn-row">
          <button id="dash-pick-routine" class="btn btn-secondary">Scegli scheda</button>
          <button id="dash-start-free" class="btn btn-secondary">Allenamento libero</button>
        </div>
      ` : `
        <h2 style="margin:2px 0 4px;font-size:21px;font-weight:900">Giorno di riposo</h2>
        <p class="small muted" style="margin:0 0 14px">${escHtml(todayDay.notes || 'Recupero programmato. Vuoi allenarti comunque?')}</p>
        <div class="btn-row">
          <button id="dash-pick-routine" class="btn btn-primary">Scegli scheda</button>
          <button id="dash-start-free" class="btn btn-secondary">Allenamento libero</button>
        </div>
      `}
    </section>

    <!-- Quick Start Actions (when today already has a routine CTA) -->
    ${todayRoutines.length ? `
      <div class="btn-row">
        <button id="dash-pick-routine" class="btn btn-secondary">Scegli altra scheda</button>
        <button id="dash-start-free" class="btn btn-secondary">+ Allenamento libero</button>
      </div>
    ` : ''}

    <!-- Weekly Progress & Goal -->
    <section class="card">
      <div class="section-header">
        <div>
          <span class="eyebrow">Obiettivo settimanale</span>
          <h3 class="section-title" style="margin-top:2px">
            <span class="tabular">${completedIsoDays.size}</span> / <span class="tabular">${weeklyGoal}</span> giorni completati
          </h3>
        </div>
        <button id="dash-edit-goal" class="btn btn-secondary btn-sm">Obiettivo ✎</button>
      </div>
      <div class="progress-track">
        <div class="progress-fill" style="width:${goalPct}%"></div>
      </div>
      <div class="week-strip">
        ${DAYS_IT.map((d) => {
          const isDone = completedIsoDays.has(d.id);
          const isToday = d.id === todayIso;
          const dObj = store.getPlanDay(plan, d.id);
          const isPlanned = (dObj.entries || []).length > 0;
          return `
            <div class="week-dot-item ${isDone ? 'done' : ''} ${isToday ? 'today' : ''}">
              <span>${d.short}</span>
              <div class="week-dot-indicator">${isDone ? '✓' : (isPlanned ? '•' : '')}</div>
            </div>
          `;
        }).join('')}
      </div>
    </section>

    <!-- KPI Row -->
    <section class="kpi-grid">
      <div class="kpi-card">
        <span class="kpi-label">Allenamenti totali</span>
        <span class="kpi-value tabular">${history.length}</span>
        <span class="xs muted">${sessionsThisWeek} questa settimana</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">Prossimo allenamento</span>
        ${nextWorkout ? `
          <span class="kpi-value" style="font-size:16px;line-height:1.2">${escHtml(nextWorkout.routine.name)}</span>
          <span class="xs" style="color:var(--primary-bright)">${nextWorkout.offset === 1 ? 'Domani' : escHtml(nextWorkout.dayName)}</span>
        ` : `
          <span class="kpi-value" style="font-size:15px">Non impostato</span>
          <span class="xs muted">Imposta in Settimana</span>
        `}
      </div>
    </section>

    <!-- Last Completed Workout -->
    <section class="card">
      <div class="section-header">
        <span class="eyebrow">Ultimo allenamento effettuato</span>
        ${lastSession ? `<button id="dash-view-last" class="btn btn-ghost btn-sm">Dettagli →</button>` : ''}
      </div>
      ${lastSession ? `
        <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px">
          <div>
            <strong style="font-size:16px">${escHtml(lastSession.routineName)}</strong>
            <div class="xs muted" style="margin-top:2px">${formatDateIt(lastSession.startedAt, { withYear: true })}</div>
          </div>
          <span class="badge primary">${formatDuration(lastSession.durationSec)}</span>
        </div>
        <div class="kpi-grid-3" style="margin-top:12px">
          <div style="background:var(--bg-elevated);padding:9px;border-radius:10px;text-align:center">
            <div class="tabular" style="font-weight:800;font-size:15px">${lastStats.completedSets}</div>
            <div class="xs muted">Serie</div>
          </div>
          <div style="background:var(--bg-elevated);padding:9px;border-radius:10px;text-align:center">
            <div class="tabular" style="font-weight:800;font-size:15px">${lastStats.completedExercises}/${lastStats.totalExercises}</div>
            <div class="xs muted">Esercizi</div>
          </div>
          <div style="background:var(--bg-elevated);padding:9px;border-radius:10px;text-align:center">
            <div class="tabular" style="font-weight:800;font-size:15px">${formatNumber(lastStats.totalVolume, 0)} kg</div>
            <div class="xs muted">Volume</div>
          </div>
        </div>
        ${lastSession.generalComment ? `<p class="xs muted" style="margin:10px 0 0;font-style:italic">"${escHtml(lastSession.generalComment)}"</p>` : ''}
      ` : `
        <p class="small muted" style="margin:0">Nessun allenamento ancora registrato. Avvia la tua prima sessione qui sopra!</p>
      `}
    </section>

    <!-- Quick Shortcuts -->
    <section class="kpi-grid">
      <button id="dash-go-exercises" class="card card-compact" style="text-align:left">
        <span class="eyebrow">Archivio</span>
        <div style="font-weight:800;font-size:15px;margin-top:3px">Esercizi (${store.getExercises().length})</div>
        <div class="xs muted">Gestisci libreria personale</div>
      </button>
      <button id="dash-go-data" class="card card-compact" style="text-align:left">
        <span class="eyebrow amber">Excel &amp; Backup</span>
        <div style="font-weight:800;font-size:15px;margin-top:3px">Importa / Esporta</div>
        <div class="xs muted">.xlsx, .csv e .json</div>
      </button>
    </section>
  `;

  // Bindings
  container.querySelector('#dash-start-today')?.addEventListener('click', () => {
    if (primaryTodayRoutine) app.launchRoutineWorkout(primaryTodayRoutine.id);
  });

  container.querySelectorAll('.dash-extra-rt').forEach((btn) => {
    btn.addEventListener('click', () => app.launchRoutineWorkout(btn.dataset.rt));
  });

  container.querySelectorAll('.dash-log-act').forEach((btn) => {
    btn.addEventListener('click', () => {
      openLogActivityModal(btn.dataset.name, btn.dataset.notes, () => app.render());
    });
  });

  container.querySelector('#dash-pick-routine')?.addEventListener('click', () => {
    openPickRoutineModal(routines, app);
  });

  container.querySelector('#dash-start-free')?.addEventListener('click', () => {
    openFreeWorkoutModal(app);
  });

  container.querySelector('#dash-edit-goal')?.addEventListener('click', () => {
    openModal({
      title: 'Obiettivo settimanale',
      bodyHtml: `
        <div class="form-group">
          <label class="form-label" for="goal-days-input">Giorni di allenamento a settimana</label>
          <input id="goal-days-input" class="input tabular" type="number" min="1" max="7" value="${weeklyGoal}" />
        </div>
        <div class="form-group">
          <label class="form-label" for="default-rest-input">Recupero predefinito (secondi)</label>
          <input id="default-rest-input" class="input tabular" type="number" min="15" max="600" step="5" value="${settings.defaultRestSec || 90}" />
        </div>
        <div class="form-group" style="flex-direction:row;align-items:center;justify-content:space-between;background:var(--surface);padding:12px;border-radius:12px">
          <span class="small" style="font-weight:700">Avvia timer automaticamente dopo una serie</span>
          <input id="auto-timer-toggle" type="checkbox" ${settings.autoStartTimer !== false ? 'checked' : ''} style="width:20px;height:20px;accent-color:var(--primary)" />
        </div>
        <div class="form-group" style="flex-direction:row;align-items:center;justify-content:space-between;background:var(--surface);padding:12px;border-radius:12px">
          <span class="small" style="font-weight:700">Suono fine recupero</span>
          <input id="sound-toggle" type="checkbox" ${settings.soundEnabled !== false ? 'checked' : ''} style="width:20px;height:20px;accent-color:var(--primary)" />
        </div>
        <div class="form-group" style="flex-direction:row;align-items:center;justify-content:space-between;background:var(--surface);padding:12px;border-radius:12px">
          <span class="small" style="font-weight:700">Vibrazione fine recupero</span>
          <input id="vib-toggle" type="checkbox" ${settings.vibrationEnabled !== false ? 'checked' : ''} style="width:20px;height:20px;accent-color:var(--primary)" />
        </div>
        <div class="form-group" style="flex-direction:row;align-items:center;justify-content:space-between;background:var(--surface);padding:12px;border-radius:12px;gap:8px">
          <div>
            <div class="small" style="font-weight:700">Notifiche e timer su schermo bloccato</div>
            <div class="xs muted">Stato: ${restTimer.getNotificationPermission() === 'granted' ? 'Attive' : (restTimer.getNotificationPermission() === 'denied' ? 'Bloccate dal browser' : 'Non ancora autorizzate')}</div>
          </div>
          <button type="button" id="dash-req-notif" class="btn btn-primary btn-sm">
            ${restTimer.getNotificationPermission() === 'granted' ? '✓ Attive' : '🔔 Attiva'}
          </button>
        </div>
      `,
      footerHtml: `<button id="save-goal-btn" class="btn btn-primary btn-block">Salva preferenze</button>`,
      onMount: ({ bodyEl, footerEl, close }) => {
        bodyEl.querySelector('#dash-req-notif').addEventListener('click', async () => {
          const res = await restTimer.requestNotificationPermission();
          if (res === 'granted') {
            store.updateSettings({ notificationsEnabled: true });
            showToast('Notifiche timer attivate!');
            bodyEl.querySelector('#dash-req-notif').textContent = '✓ Attive';
          } else if (res === 'denied') {
            showToast('Notifiche bloccate nelle impostazioni del browser.', 'warning', 3500);
          } else {
            showToast('Notifiche non supportate su questo browser.', 'warning');
          }
        });
        footerEl.querySelector('#save-goal-btn').addEventListener('click', () => {
          const val = Math.min(7, Math.max(1, parseInt(bodyEl.querySelector('#goal-days-input').value, 10) || 4));
          const rest = Math.min(600, Math.max(15, parseInt(bodyEl.querySelector('#default-rest-input').value, 10) || 90));
          store.updateSettings({
            weeklyGoal: val,
            defaultRestSec: rest,
            autoStartTimer: bodyEl.querySelector('#auto-timer-toggle').checked,
            soundEnabled: bodyEl.querySelector('#sound-toggle').checked,
            vibrationEnabled: bodyEl.querySelector('#vib-toggle').checked
          });
          showToast('Preferenze salvate');
          close();
          app.render();
        });
      }
    });
  });

  container.querySelector('#dash-view-last')?.addEventListener('click', () => {
    app.navigate('history', { openSessionId: lastSession.id });
  });

  container.querySelector('#dash-go-exercises')?.addEventListener('click', () => {
    app.navigate('exercises');
  });

  container.querySelector('#dash-go-data')?.addEventListener('click', () => {
    app.openDataModal();
  });
}

export function openPickRoutineModal(routines, app) {
  if (!routines.length) {
    showToast('Crea prima una scheda nella sezione Schede.', 'warning');
    app.navigate('routines');
    return;
  }
  openModal({
    title: 'Scegli scheda da avviare',
    bodyHtml: `
      <div class="stack">
        ${routines.map((rt) => `
          <button class="card card-compact pick-rt-btn" data-id="${escHtml(rt.id)}" style="text-align:left;display:flex;justify-content:space-between;align-items:center;gap:10px">
            <div>
              <div style="font-weight:800;font-size:15px">${escHtml(rt.name)}</div>
              <div class="xs muted">${rt.items.length} esercizi${rt.description ? ` • ${escHtml(rt.description)}` : ''}</div>
            </div>
            <span class="badge primary">Avvia ▶</span>
          </button>
        `).join('')}
      </div>
    `,
    onMount: ({ bodyEl, close }) => {
      bodyEl.querySelectorAll('.pick-rt-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          const id = btn.dataset.id;
          close();
          app.launchRoutineWorkout(id);
        });
      });
    }
  });
}

export function openFreeWorkoutModal(app) {
  openModal({
    title: 'Nuovo allenamento libero',
    bodyHtml: `
      <div class="form-group">
        <label class="form-label" for="free-wk-name">Nome della sessione</label>
        <input id="free-wk-name" class="input" type="text" value="Allenamento libero" placeholder="Es. Full Body veloce" />
      </div>
      <p class="xs muted" style="margin:0">Potrai aggiungere gli esercizi direttamente durante l'allenamento dall'archivio o crearne di nuovi al volo.</p>
    `,
    footerHtml: `<button id="start-free-confirm" class="btn btn-primary btn-block">▶ Avvia allenamento libero</button>`,
    onMount: ({ bodyEl, footerEl, close }) => {
      footerEl.querySelector('#start-free-confirm').addEventListener('click', () => {
        const name = bodyEl.querySelector('#free-wk-name').value.trim() || 'Allenamento libero';
        close();
        app.launchFreeWorkout(name);
      });
    }
  });
}
