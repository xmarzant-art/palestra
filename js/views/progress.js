/* =========================================================
   Progress & Statistics View (Section 9)
   - Exercise selector with Load, Reps, and Volume progression charts
   - Best performance (max load, est. 1RM, max volume), total sessions, last load
   - Overall training volume trend
   ========================================================= */

import { store } from '../store.js';
import { renderLineChart } from '../charts.js';
import {
  escHtml,
  formatDateIt,
  formatNumber,
  formatSetCompact,
  computeSessionStats,
  computeExerciseMetrics
} from '../utils.js';

let selectedExerciseId = '';
let activeMetricTab = 'weight'; // 'weight' | 'reps' | 'volume'

export function renderProgress(container) {
  const history = store.getHistory();
  const exercises = store.getExercises();

  // Build list of exercises that have history first, then rest
  const withHistoryIds = new Set();
  for (const s of history) {
    for (const ex of s.exercises || []) {
      if ((ex.sets || []).some((st) => st.status === 'completed')) {
        withHistoryIds.add(ex.exerciseId);
      }
    }
  }

  const orderedExercises = [
    ...exercises.filter((e) => withHistoryIds.has(e.id)),
    ...exercises.filter((e) => !withHistoryIds.has(e.id))
  ];

  if (!selectedExerciseId || !orderedExercises.some((e) => e.id === selectedExerciseId)) {
    selectedExerciseId = orderedExercises[0]?.id || '';
  }

  const chosenEx = orderedExercises.find((e) => e.id === selectedExerciseId) || null;
  const exHist = chosenEx ? store.getExerciseHistory(chosenEx.id, chosenEx.name) : [];

  // Aggregate exercise stats
  let bestWeight = 0;
  let best1RM = 0;
  let bestSetLabel = '—';
  let lastWeight = 0;
  let lastDate = null;

  const chartSeries = exHist.map((entry) => {
    const m = computeExerciseMetrics(entry.exercise);
    if (m.maxWeight >= bestWeight) bestWeight = m.maxWeight;
    if (m.est1RM > best1RM) {
      best1RM = m.est1RM;
      bestSetLabel = m.bestSet ? formatSetCompact(m.bestSet, entry.exercise.mode) : '—';
    } else if (bestSetLabel === '—' && m.bestSet) {
      bestSetLabel = formatSetCompact(m.bestSet, entry.exercise.mode);
    }
    lastWeight = m.maxWeight;
    lastDate = entry.date;
    return {
      label: formatDateIt(entry.date, { shortMonth: true }),
      weight: m.maxWeight,
      reps: m.totalReps,
      volume: m.volume,
      detail: m.bestSet ? `Top: ${formatSetCompact(m.bestSet, entry.exercise.mode)}` : ''
    };
  });

  // Global volume trend (oldest -> newest, last 12 sessions)
  const sessionVolPoints = [...history]
    .reverse()
    .slice(-12)
    .map((s) => {
      const st = computeSessionStats(s);
      return {
        label: formatDateIt(s.startedAt, { shortMonth: true }),
        value: st.totalVolume,
        detail: s.routineName
      };
    });

  const totalVolumeAll = history.reduce((acc, s) => acc + computeSessionStats(s).totalVolume, 0);

  container.innerHTML = `
    <div>
      <span class="eyebrow">Analisi prestazioni</span>
      <h2 style="margin:2px 0 0;font-size:20px;font-weight:900">Progressi &amp; Statistiche</h2>
    </div>

    <!-- Exercise Selector -->
    <section class="card card-compact">
      <label class="form-label" for="prog-ex-select" style="display:block;margin-bottom:6px">Seleziona esercizio</label>
      <select id="prog-ex-select" class="select">
        ${orderedExercises.map((ex) => `
          <option value="${escHtml(ex.id)}" ${ex.id === selectedExerciseId ? 'selected' : ''}>
            ${escHtml(ex.name)}${withHistoryIds.has(ex.id) ? ' ★' : ''}
          </option>
        `).join('')}
      </select>
    </section>

    ${chosenEx ? `
      <!-- Exercise KPIs -->
      <section class="kpi-grid">
        <div class="kpi-card">
          <span class="kpi-label">Miglior prestazione</span>
          <span class="kpi-value tabular" style="font-size:17px">${escHtml(bestSetLabel)}</span>
          <span class="xs muted">${best1RM > 0 ? `1RM stimato: ${formatNumber(best1RM)} kg` : 'Record serie'}</span>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">Ultimo carico usato</span>
          <span class="kpi-value tabular" style="font-size:18px">${exHist.length ? `${formatNumber(lastWeight)} kg` : '—'}</span>
          <span class="xs muted">${lastDate ? formatDateIt(lastDate, { shortMonth: true }) : 'Nessun dato'}</span>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">Carico massimo</span>
          <span class="kpi-value tabular" style="font-size:18px">${exHist.length ? `${formatNumber(bestWeight)} kg` : '—'}</span>
          <span class="xs muted">${escHtml(chosenEx.primaryMuscle)}</span>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">Sessioni effettuate</span>
          <span class="kpi-value tabular" style="font-size:18px">${exHist.length}</span>
          <span class="xs muted">In tutte le schede</span>
        </div>
      </section>

      <!-- Exercise Progression Chart -->
      <section class="chart-card">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap">
          <h3 class="section-title">Andamento esercizio</h3>
          <div style="display:flex;gap:5px">
            <button class="chip ${activeMetricTab === 'weight' ? 'active' : ''}" data-metric="weight">Carico</button>
            <button class="chip ${activeMetricTab === 'reps' ? 'active' : ''}" data-metric="reps">Ripetizioni</button>
            <button class="chip ${activeMetricTab === 'volume' ? 'active' : ''}" data-metric="volume">Volume</button>
          </div>
        </div>
        <div id="prog-ex-chart"></div>
      </section>

      <!-- Recent Log for this Exercise -->
      ${exHist.length ? `
        <section class="card card-compact">
          <span class="eyebrow">Cronologia "${escHtml(chosenEx.name)}"</span>
          <div class="stack-sm" style="margin-top:8px">
            ${[...exHist].reverse().slice(0, 8).map((entry) => `
              <div style="padding:8px 0;border-bottom:1px solid var(--border)">
                <div style="display:flex;justify-content:space-between;align-items:center">
                  <strong class="xs">${formatDateIt(entry.date, { shortMonth: true, withYear: true })}</strong>
                  <span class="xs muted">${escHtml(entry.routineName)} ${entry.exercise.rpe ? `• RPE ${entry.exercise.rpe}` : ''}</span>
                </div>
                <div class="xs tabular" style="margin-top:3px;color:var(--primary-bright)">
                  ${entry.exercise.sets.map((s) => formatSetCompact(s, entry.exercise.mode)).join(' • ')}
                </div>
                ${entry.exercise.comment ? `<div class="xs muted" style="margin-top:2px;font-style:italic">"${escHtml(entry.exercise.comment)}"</div>` : ''}
              </div>
            `).join('')}
          </div>
        </section>
      ` : ''}
    ` : ''}

    <!-- Global Volume Chart -->
    <section class="chart-card">
      <div style="display:flex;justify-content:space-between;align-items:center">
        <div>
          <span class="eyebrow">Panoramica generale</span>
          <h3 class="section-title" style="margin-top:2px">Volume totale sessioni</h3>
        </div>
        <span class="badge sky tabular">${formatNumber(totalVolumeAll, 0)} kg tot.</span>
      </div>
      <div id="prog-global-chart"></div>
    </section>
  `;

  // Render charts
  const exChartEl = container.querySelector('#prog-ex-chart');
  if (exChartEl) {
    const mapCfg = {
      weight: { key: 'weight', unit: 'kg', color: '#10B981' },
      reps: { key: 'reps', unit: chosenEx?.mode === 'timed' ? 'sec' : 'rip tot.', color: '#38BDF8' },
      volume: { key: 'volume', unit: 'kg', color: '#8B5CF6' }
    }[activeMetricTab];

    renderLineChart(exChartEl, {
      points: chartSeries.map((c) => ({ label: c.label, value: c[mapCfg.key], detail: c.detail })),
      unit: mapCfg.unit,
      color: mapCfg.color,
      emptyText: 'Registra almeno un allenamento con questo esercizio per vedere il grafico.'
    });
  }

  const globChartEl = container.querySelector('#prog-global-chart');
  if (globChartEl) {
    renderLineChart(globChartEl, {
      points: sessionVolPoints,
      unit: 'kg',
      color: '#F59E0B',
      emptyText: 'Completa il tuo primo allenamento per monitorare il volume.'
    });
  }

  container.querySelector('#prog-ex-select')?.addEventListener('change', (e) => {
    selectedExerciseId = e.target.value;
    renderProgress(container);
  });

  container.querySelectorAll('.chip[data-metric]').forEach((chip) => {
    chip.addEventListener('click', () => {
      activeMetricTab = chip.dataset.metric;
      renderProgress(container);
    });
  });
}
