/* =========================================================
   Utility & Formatting Helpers (Italian Locale)
   ========================================================= */

export const DAYS_IT = [
  { id: 1, name: 'Lunedì', short: 'Lun' },
  { id: 2, name: 'Martedì', short: 'Mar' },
  { id: 3, name: 'Mercoledì', short: 'Mer' },
  { id: 4, name: 'Giovedì', short: 'Gio' },
  { id: 5, name: 'Venerdì', short: 'Ven' },
  { id: 6, name: 'Sabato', short: 'Sab' },
  { id: 7, name: 'Domenica', short: 'Dom' }
];

export const MUSCLE_GROUPS = [
  'Petto',
  'Schiena',
  'Spalle',
  'Bicipiti',
  'Tricipiti',
  'Gambe',
  'Glutei',
  'Polpacci',
  'Addominali',
  'Avambracci',
  'Cardio / Altro'
];

export const EQUIPMENT_TYPES = [
  'Bilanciere',
  'Manubri',
  'Macchina',
  'Cavi',
  'Corpo libero',
  'Kettlebell',
  'Elastici',
  'Cardio / Altro'
];

export const TRACKING_MODES = [
  { id: 'weight_reps', label: 'Carico + Ripetizioni' },
  { id: 'bodyweight', label: 'Corpo libero (Ripetizioni)' },
  { id: 'timed', label: 'A tempo (Secondi)' }
];

export const INTENSITY_TECHNIQUES = [
  '',
  'Superset',
  'Dropset',
  'Rest-Pause',
  'Myo-Reps',
  'Piramide',
  'Stripping',
  'Tempo controllato',
  'Isometria'
];

export function uid(prefix = 'id') {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function normalizeName(str) {
  return String(str || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ');
}

export function escHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** ISO day of week: 1 = Monday ... 7 = Sunday */
export function getIsoWeekday(date = new Date()) {
  const d = date.getDay();
  return d === 0 ? 7 : d;
}

/** Local YYYY-MM-DD */
export function toDateKey(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** Start of current ISO week (Monday 00:00) */
export function getWeekStartDate(date = new Date()) {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  const iso = getIsoWeekday(d);
  d.setDate(d.getDate() - (iso - 1));
  return d;
}

export function formatDateIt(isoOrDate, opts = {}) {
  const d = isoOrDate instanceof Date ? isoOrDate : new Date(isoOrDate);
  if (Number.isNaN(d.getTime())) return String(isoOrDate || '');
  return d.toLocaleDateString('it-IT', {
    day: 'numeric',
    month: opts.shortMonth ? 'short' : 'long',
    year: opts.withYear ? 'numeric' : undefined
  });
}

export function formatDateTimeIt(isoOrDate) {
  const d = isoOrDate instanceof Date ? isoOrDate : new Date(isoOrDate);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('it-IT', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit'
  });
}

export function formatDuration(totalSec) {
  const sec = Math.max(0, Math.floor(Number(totalSec) || 0));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  if (h > 0) return `${h}h ${String(m).padStart(2, '0')}m`;
  if (m > 0) return `${m}m ${String(s).padStart(2, '0')}s`;
  return `${s}s`;
}

export function formatClock(totalSec) {
  const sec = Math.max(0, Math.ceil(Number(totalSec) || 0));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function formatNumber(n, maxDecimals = 1) {
  const num = Number(n) || 0;
  return num.toLocaleString('it-IT', {
    minimumFractionDigits: 0,
    maximumFractionDigits: maxDecimals
  });
}

/** Parse a rep target string like "8-10" or "12" or "45s" into a default integer */
export function parseDefaultReps(repStr) {
  const s = String(repStr || '').trim();
  const match = s.match(/(\d+)/);
  return match ? parseInt(match[1], 10) : 10;
}

/** Calculate session summary metrics cleanly (excludes warm-up sets from working volume) */
export function computeSessionStats(session) {
  let completedExercises = 0;
  let skippedExercises = 0;
  let completedSets = 0;
  let warmupSets = 0;
  let skippedSets = 0;
  let pendingSets = 0;
  let totalVolume = 0;
  let totalReps = 0;

  for (const ex of session.exercises || []) {
    const sets = ex.sets || [];
    const workingComp = sets.filter((s) => s.status === 'completed' && !s.isWarmup).length;
    const warmComp = sets.filter((s) => s.status === 'completed' && s.isWarmup).length;
    const exComp = workingComp + warmComp;
    const exSkip = sets.filter((s) => s.status === 'skipped').length;
    const exPend = sets.filter((s) => s.status === 'pending').length;
    completedSets += workingComp;
    warmupSets += warmComp;
    skippedSets += exSkip;
    pendingSets += exPend;

    if (ex.skipped || (exComp === 0 && exSkip > 0)) {
      skippedExercises += 1;
    } else if (exComp > 0) {
      completedExercises += 1;
    }

    for (const s of sets) {
      if (s.status === 'completed' && !s.isWarmup) {
        const w = Number(s.weight) || 0;
        const r = Number(s.reps) || 0;
        if (ex.mode !== 'timed') {
          totalReps += r;
          if (w > 0 && r > 0) {
            totalVolume += w * r;
          }
        }
      }
    }
  }

  return {
    completedExercises,
    skippedExercises,
    totalExercises: (session.exercises || []).length,
    completedSets,
    warmupSets,
    skippedSets,
    pendingSets,
    totalVolume: Math.round(totalVolume * 10) / 10,
    totalReps
  };
}

/** Calculate exercise performance metrics within one session (working sets only) */
export function computeExerciseMetrics(exRecord) {
  const completed = (exRecord.sets || []).filter((s) => s.status === 'completed' && !s.isWarmup);
  let maxWeight = 0;
  let totalReps = 0;
  let bestReps = 0;
  let volume = 0;
  let bestSet = null;
  let est1RM = 0;

  for (const s of completed) {
    const w = Number(s.weight) || 0;
    const r = Number(s.reps) || 0;
    if (w > maxWeight) maxWeight = w;
    if (r > bestReps) bestReps = r;
    totalReps += r;
    const setVol = w * r;
    volume += setVol;
    const e1rm = w > 0 && r > 0 ? (r === 1 ? w : w * (1 + r / 30)) : 0;
    if (e1rm > est1RM) {
      est1RM = e1rm;
      bestSet = s;
    } else if (!bestSet && r > 0) {
      bestSet = s;
    }
  }

  return {
    completedCount: completed.length,
    maxWeight,
    totalReps,
    bestReps,
    volume: Math.round(volume * 10) / 10,
    est1RM: Math.round(est1RM * 10) / 10,
    bestSet
  };
}

/** Calculate barbell plate breakdown per side */
export function calculateBarbellPlates(totalKg, barKg = 20, availablePlates = [25, 20, 15, 10, 5, 2.5, 1.25]) {
  const total = Math.max(0, Number(totalKg) || 0);
  const bar = Math.max(0, Number(barKg) || 0);
  if (total <= bar) return { perSide: [], remainder: 0, achievable: bar };
  let side = (total - bar) / 2;
  const perSide = [];
  for (const p of availablePlates) {
    while (side + 1e-6 >= p) {
      perSide.push(p);
      side = Math.round((side - p) * 1000) / 1000;
    }
  }
  const loaded = bar + perSide.reduce((a, b) => a + b, 0) * 2;
  return {
    perSide,
    remainder: Math.round(side * 2 * 100) / 100,
    achievable: Math.round(loaded * 100) / 100
  };
}

export function formatSetCompact(set, mode = 'weight_reps') {
  if (set.status === 'skipped') return 'Saltata';
  if (mode === 'timed') return `${set.reps || 0}s`;
  if (mode === 'bodyweight') {
    const w = Number(set.weight) || 0;
    return w > 0 ? `+${formatNumber(w)} kg × ${set.reps || 0}` : `CL × ${set.reps || 0}`;
  }
  return `${formatNumber(set.weight || 0)} kg × ${set.reps || 0}`;
}

/* =========================================================
   UI Toast & Modal Helpers
   ========================================================= */

export function showToast(message, type = 'success', duration = 2600) {
  const container = document.getElementById('toast-container');
  if (!container) return;
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.textContent = message;
  container.appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    el.style.transform = 'translateY(-10px)';
    el.style.transition = 'opacity 0.2s, transform 0.2s';
    setTimeout(() => el.remove(), 220);
  }, duration);
}

let currentModalCleanup = null;

export function openModal({ title, bodyHtml, footerHtml = '', onMount = null, onClose = null }) {
  const backdrop = document.getElementById('modal-backdrop');
  const titleEl = document.getElementById('modal-title');
  const bodyEl = document.getElementById('modal-body');
  const footerEl = document.getElementById('modal-footer');
  const closeBtn = document.getElementById('modal-close');

  if (currentModalCleanup) {
    currentModalCleanup();
    currentModalCleanup = null;
  }

  titleEl.textContent = title;
  bodyEl.innerHTML = bodyHtml;

  if (footerHtml) {
    footerEl.innerHTML = footerHtml;
    footerEl.classList.remove('hidden');
  } else {
    footerEl.innerHTML = '';
    footerEl.classList.add('hidden');
  }

  backdrop.classList.remove('hidden');
  backdrop.setAttribute('aria-hidden', 'false');
  document.body.style.overflow = 'hidden';

  const close = () => {
    backdrop.classList.add('hidden');
    backdrop.setAttribute('aria-hidden', 'true');
    document.body.style.overflow = '';
    backdrop.removeEventListener('click', onBackdropClick);
    closeBtn.removeEventListener('click', close);
    document.removeEventListener('keydown', onKeyDown);
    if (onClose) onClose();
    currentModalCleanup = null;
  };

  const onBackdropClick = (e) => {
    if (e.target === backdrop) close();
  };
  const onKeyDown = (e) => {
    if (e.key === 'Escape') close();
  };

  backdrop.addEventListener('click', onBackdropClick);
  closeBtn.addEventListener('click', close);
  document.addEventListener('keydown', onKeyDown);

  currentModalCleanup = close;

  if (onMount) {
    onMount({ bodyEl, footerEl, close });
  }

  return close;
}

export function closeModal() {
  if (currentModalCleanup) currentModalCleanup();
}

export function confirmDialog({ title, message, confirmLabel = 'Conferma', danger = false }) {
  return new Promise((resolve) => {
    let resolved = false;
    openModal({
      title,
      bodyHtml: `<p style="margin:0;color:var(--text-secondary);line-height:1.5">${escHtml(message)}</p>`,
      footerHtml: `
        <button id="dlg-cancel" class="btn btn-secondary">Annulla</button>
        <button id="dlg-ok" class="btn ${danger ? 'btn-danger-solid' : 'btn-primary'}">${escHtml(confirmLabel)}</button>
      `,
      onMount: ({ footerEl, close }) => {
        footerEl.querySelector('#dlg-cancel').addEventListener('click', () => {
          resolved = true;
          close();
          resolve(false);
        });
        footerEl.querySelector('#dlg-ok').addEventListener('click', () => {
          resolved = true;
          close();
          resolve(true);
        });
      },
      onClose: () => {
        if (!resolved) resolve(false);
      }
    });
  });
}
