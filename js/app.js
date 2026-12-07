/* =========================================================
   Main Application Controller & Router (PWA Entry Point)
   ========================================================= */

import { store } from './store.js';
import { cloud } from './cloud.js';
import { restTimer } from './timer.js';
import { formatClock, confirmDialog, showToast } from './utils.js';
import { renderDashboard } from './views/dashboard.js';
import { renderSchedule } from './views/schedule.js';
import { renderRoutines, clearRoutineEditorDraft } from './views/routines.js';
import { renderWorkout, cleanupWorkoutView, resetWorkoutSummaryFlag } from './views/workout.js';
import { renderHistory } from './views/history.js';
import { renderProgress } from './views/progress.js';
import { renderExercises } from './views/exercises.js';
import { openDataModal } from './views/dataModal.js';
import { renderAuthScreen, openAccountModal } from './views/authModal.js';

const ROUTE_TITLES = {
  dashboard: ['IronLog', 'Palestra & Progressi'],
  schedule: ['Programmazione', 'Organizza la tua settimana'],
  routines: ['Schede', 'Gestisci allenamenti e superset'],
  history: ['Storico', 'Sessioni e confronti'],
  progress: ['Progressi', 'Grafici e statistiche'],
  exercises: ['Archivio Esercizi', 'Libreria personale'],
  workout: ['Allenamento attivo', '']
};

class IronLogApp {
  constructor() {
    this.route = 'dashboard';
    this.routeParams = {};
    this.deferredInstallPrompt = null;
  }

  async init() {
    await store.init();
    this._bindGlobalUI();
    this._registerServiceWorker();
    this._setupPwaInstallPrompt();

    // Update active-workout floating banner when timer ticks
    restTimer.onTick((snap) => this._updateActiveBanner(snap));
    restTimer.resumeLoopIfNeeded();

    // Auto-sync when coming back online
    window.addEventListener('online', () => {
      if (cloud.isConfigured() && cloud.isAuthenticated()) {
        cloud.pushStateNow(store.state);
      }
    });

    if (cloud.isConfigured() && cloud.isAuthenticated()) {
      await store.loadFromCloudOrPush();
    }

    // If an active workout was recovered after browser close/refresh, inform user & resume cleanly
    if (store.getActiveWorkout() && !cloud.requiresLogin()) {
      this.route = 'workout';
      showToast('Sessione in corso recuperata automaticamente!', 'success', 3200);
    }

    this.render();
  }

  async onUserSignedIn() {
    await store.loadFromCloudOrPush();
    showToast('Accesso effettuato! Dati sincronizzati.');
    this.route = 'dashboard';
    this.render();
  }

  _bindGlobalUI() {
    document.querySelectorAll('#bottom-nav .nav-item').forEach((btn) => {
      btn.addEventListener('click', () => {
        clearRoutineEditorDraft();
        this.navigate(btn.dataset.route);
      });
    });

    document.getElementById('btn-open-exercises').addEventListener('click', () => {
      clearRoutineEditorDraft();
      this.navigate('exercises');
    });

    document.getElementById('btn-open-data').addEventListener('click', () => {
      this.openDataModal();
    });

    document.getElementById('btn-open-account').addEventListener('click', () => {
      openAccountModal(this);
    });

    const banner = document.getElementById('active-workout-banner');
    banner.addEventListener('click', () => this.navigate('workout'));
    banner.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        this.navigate('workout');
      }
    });
  }

  _registerServiceWorker() {
    if ('serviceWorker' in navigator && location.protocol !== 'file:') {
      navigator.serviceWorker.register('./sw.js').catch((err) => {
        console.warn('SW registration skipped:', err);
      });
    }
  }

  _setupPwaInstallPrompt() {
    const installBtn = document.getElementById('btn-install-pwa');
    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      this.deferredInstallPrompt = e;
      installBtn.classList.remove('hidden');
    });
    installBtn.addEventListener('click', async () => {
      if (!this.deferredInstallPrompt) return;
      this.deferredInstallPrompt.prompt();
      const res = await this.deferredInstallPrompt.userChoice;
      if (res?.outcome === 'accepted') {
        installBtn.classList.add('hidden');
        showToast('App installata sulla schermata iniziale!');
      }
      this.deferredInstallPrompt = null;
    });
  }

  openDataModal() {
    openDataModal(this);
  }

  async launchRoutineWorkout(routineId) {
    const existing = store.getActiveWorkout();
    if (existing) {
      const ok = await confirmDialog({
        title: 'Allenamento già in corso',
        message: `Hai già "${existing.routineName}" in corso. Vuoi scartarlo e avviarne uno nuovo?`,
        confirmLabel: 'Avvia nuovo',
        danger: true
      });
      if (!ok) {
        this.navigate('workout');
        return;
      }
      restTimer.skip();
    }
    resetWorkoutSummaryFlag();
    store.startWorkoutFromRoutine(routineId);
    this.navigate('workout');
  }

  async launchFreeWorkout(name) {
    const existing = store.getActiveWorkout();
    if (existing) {
      const ok = await confirmDialog({
        title: 'Allenamento già in corso',
        message: `Hai già "${existing.routineName}" in corso. Vuoi scartarlo e avviare "${name}"?`,
        confirmLabel: 'Avvia nuovo',
        danger: true
      });
      if (!ok) {
        this.navigate('workout');
        return;
      }
      restTimer.skip();
    }
    resetWorkoutSummaryFlag();
    store.startFreeWorkout(name);
    this.navigate('workout');
  }

  navigate(route, params = {}) {
    if (this.route === 'workout' && route !== 'workout') {
      cleanupWorkoutView();
    }
    this.route = route;
    this.routeParams = params;
    window.scrollTo({ top: 0, behavior: 'instant' });
    this.render();
  }

  _updateActiveBanner(timerSnap = null) {
    const banner = document.getElementById('active-workout-banner');
    const wk = store.getActiveWorkout();
    if (!wk || this.route === 'workout') {
      banner.classList.add('hidden');
      return;
    }
    banner.classList.remove('hidden');
    document.getElementById('banner-workout-name').textContent = wk.routineName;
    const compSets = wk.exercises.reduce((a, e) => a + e.sets.filter((s) => s.status === 'completed').length, 0);
    document.getElementById('banner-workout-meta').textContent = `${compSets} serie completate • Tocca per riprendere`;
    const snap = timerSnap || restTimer.getSnapshot();
    const pill = document.getElementById('banner-timer-pill');
    pill.textContent = snap.active ? `⏱ ${formatClock(snap.remainingSec)}` : 'Riprendi →';
  }

  render() {
    const header = document.getElementById('app-header');
    const bottomNav = document.getElementById('bottom-nav');
    const main = document.getElementById('main-content');

    // Enforce authentication gate when Supabase is configured
    if (cloud.requiresLogin()) {
      header.classList.add('hidden');
      bottomNav.classList.add('hidden');
      document.getElementById('active-workout-banner').classList.add('hidden');
      main.classList.remove('workout-mode');
      renderAuthScreen(main, this);
      return;
    }

    const isWorkout = this.route === 'workout';

    // Highlight account button when signed in
    const accBtn = document.getElementById('btn-open-account');
    if (accBtn) {
      accBtn.classList.toggle('accent-subtle', cloud.isAuthenticated());
    }

    header.classList.toggle('hidden', isWorkout);
    bottomNav.classList.toggle('hidden', isWorkout);
    main.classList.toggle('workout-mode', isWorkout);

    const [title, subtitle] = ROUTE_TITLES[this.route] || ROUTE_TITLES.dashboard;
    document.getElementById('header-title').textContent = title;
    document.getElementById('header-subtitle').textContent = subtitle;

    document.querySelectorAll('#bottom-nav .nav-item').forEach((item) => {
      item.classList.toggle('active', item.dataset.route === this.route);
    });

    this._updateActiveBanner();

    switch (this.route) {
      case 'dashboard':
        renderDashboard(main, this);
        break;
      case 'schedule':
        renderSchedule(main, this);
        break;
      case 'routines':
        renderRoutines(main, this);
        break;
      case 'workout':
        renderWorkout(main, this);
        break;
      case 'history':
        renderHistory(main, this, this.routeParams);
        break;
      case 'progress':
        renderProgress(main, this);
        break;
      case 'exercises':
        renderExercises(main, this);
        break;
      default:
        renderDashboard(main, this);
    }
  }
}

const app = new IronLogApp();
app.init();
