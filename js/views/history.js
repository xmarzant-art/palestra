/* =========================================================
   Workout History View (Section 8)
   - Browse by date, search by specific exercise/routine/comment
   - Open full past session detail (sets, skipped, RPE, comments)
   - Compare any two sessions side-by-side
   ========================================================= */

import { store } from '../store.js';
import {
  escHtml,
  formatDateIt,
  formatDateTimeIt,
  formatDuration,
  formatNumber,
  formatSetCompact,
  computeSessionStats,
  computeExerciseMetrics,
  normalizeName,
  openModal,
  confirmDialog,
  showToast
} from '../utils.js';

let historySearch = '';

export function renderHistory(container, app, params = {}) {
  const all = store.getHistory();
  const q = historySearch.trim().toLowerCase();

  const filtered = all.filter((s) => {
    if (!q) return true;
    if ((s.routineName || '').toLowerCase().includes(q)) return true;
    if ((s.generalComment || '').toLowerCase().includes(q)) return true;
    return (s.exercises || []).some(
      (ex) => (ex.exerciseName || '').toLowerCase().includes(q) || (ex.comment || '').toLowerCase().includes(q)
    );
  });

  container.innerHTML = `
    <div style="display:flex;align-items:center;justify-content:space-between;gap:10px">
      <div>
        <span class="eyebrow">Registro permanente</span>
        <h2 style="margin:2px 0 0;font-size:20px;font-weight:900">Storico (${all.length})</h2>
      </div>
      ${all.length >= 2 ? `<button id="hist-compare-btn" class="btn btn-secondary btn-sm">⇄ Confronta 2</button>` : ''}
    </div>

    <div class="search-box">
      <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
      <input id="hist-search" class="input" type="search" value="${escHtml(historySearch)}" placeholder="Cerca per esercizio, scheda o commento..." />
    </div>

    ${filtered.length ? `
      <div class="stack">
        ${filtered.map((s) => {
          const stats = computeSessionStats(s);
          const matchedEx = q
            ? (s.exercises || []).filter((e) => (e.exerciseName || '').toLowerCase().includes(q))
            : [];
          return `
            <article class="card card-compact hist-card" data-id="${escHtml(s.id)}" style="cursor:pointer">
              <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px">
                <div>
                  <div style="font-weight:800;font-size:16px">${escHtml(s.routineName)}</div>
                  <div class="xs muted" style="margin-top:2px">${formatDateTimeIt(s.startedAt)}</div>
                </div>
                <span class="badge primary">${formatDuration(s.durationSec)}</span>
              </div>

              <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:9px">
                ${s.isActivity ? `<span class="badge sky">Attività sportiva</span>` : `
                  <span class="badge tabular">${stats.completedSets} serie</span>
                  ${stats.warmupSets > 0 ? `<span class="badge amber tabular">${stats.warmupSets} risc.</span>` : ''}
                  ${stats.skippedSets > 0 ? `<span class="badge danger tabular">${stats.skippedSets} saltate</span>` : ''}
                  <span class="badge sky tabular">${formatNumber(stats.totalVolume, 0)} kg vol.</span>
                `}
              </div>

              ${matchedEx.length ? `
                <div style="margin-top:8px;padding:7px 9px;border-radius:10px;background:var(--bg-elevated)">
                  ${matchedEx.map((ex) => `
                    <div class="xs">
                      <strong>${escHtml(ex.exerciseName)}:</strong>
                      <span class="muted tabular">${ex.sets.map((st) => formatSetCompact(st, ex.mode)).join(' • ')}</span>
                    </div>
                  `).join('')}
                </div>
              ` : `
                <div class="xs muted" style="margin-top:8px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">
                  ${(s.exercises || []).map((e) => escHtml(e.exerciseName)).join(' • ')}
                </div>
              `}
            </article>
          `;
        }).join('')}
      </div>
    ` : `
      <div class="empty-state">
        <p style="margin:0;font-weight:700">${all.length ? 'Nessuna sessione corrisponde alla ricerca.' : 'Nessun allenamento nello storico.'}</p>
      </div>
    `}
  `;

  const searchInp = container.querySelector('#hist-search');
  searchInp.addEventListener('input', (e) => {
    historySearch = e.target.value;
    const pos = e.target.selectionStart;
    renderHistory(container, app);
    const nextInp = container.querySelector('#hist-search');
    nextInp.focus();
    nextInp.setSelectionRange(pos, pos);
  });

  container.querySelectorAll('.hist-card').forEach((card) => {
    card.addEventListener('click', () => {
      const s = store.getHistorySessionById(card.dataset.id);
      if (s) openSessionDetailModal(s, app);
    });
  });

  container.querySelector('#hist-compare-btn')?.addEventListener('click', () => {
    openCompareSessionsModal(all);
  });

  if (params.openSessionId) {
    const s = store.getHistorySessionById(params.openSessionId);
    if (s) {
      setTimeout(() => openSessionDetailModal(s, app), 30);
    }
  }
}

export function openSessionDetailModal(session, app) {
  const stats = computeSessionStats(session);
  const all = store.getHistory();

  openModal({
    title: session.routineName,
    bodyHtml: `
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px">
        <span class="small muted">${formatDateTimeIt(session.startedAt)}</span>
        <span class="badge primary">${formatDuration(session.durationSec)}</span>
      </div>

      <div class="kpi-grid-3" style="margin-bottom:12px">
        <div class="kpi-card" style="padding:10px;text-align:center">
          <span class="kpi-value tabular" style="font-size:17px">${stats.completedSets}</span>
          <span class="xs muted">Serie fatte</span>
        </div>
        <div class="kpi-card" style="padding:10px;text-align:center">
          <span class="kpi-value tabular" style="font-size:17px">${stats.skippedSets}</span>
          <span class="xs muted">Saltate</span>
        </div>
        <div class="kpi-card" style="padding:10px;text-align:center">
          <span class="kpi-value tabular" style="font-size:17px">${formatNumber(stats.totalVolume, 0)}</span>
          <span class="xs muted">Volume kg</span>
        </div>
      </div>

      ${session.generalComment ? `
        <div class="card card-compact" style="margin-bottom:12px;background:var(--surface)">
          <span class="eyebrow">Commento generale</span>
          <p class="small" style="margin:4px 0 0">${escHtml(session.generalComment)}</p>
        </div>
      ` : ''}

      <div class="stack-sm">
        ${(session.exercises || []).map((ex) => `
          <div class="card card-compact">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;margin-bottom:6px">
              <strong style="font-size:14px">${escHtml(ex.exerciseName)}</strong>
              <div style="display:flex;gap:4px">
                ${ex.groupId ? `<span class="badge violet">SS ${escHtml(ex.groupId)}</span>` : ''}
                ${ex.rpe ? `<span class="badge amber">RPE ${ex.rpe}</span>` : ''}
                ${ex.skipped ? `<span class="badge danger">Saltato</span>` : ''}
              </div>
            </div>
            <div class="stack-sm">
              ${(ex.sets || []).map((st, idx) => `
                <div style="display:flex;justify-content:space-between;font-size:13px;padding:4px 8px;border-radius:8px;background:var(--bg-elevated)">
                  <span class="muted">${st.isWarmup ? 'Risc. (W)' : `Serie ${idx + 1}`}</span>
                  <span class="tabular" style="font-weight:700">${escHtml(formatSetCompact(st, ex.mode))}</span>
                  <span class="xs ${st.status === 'completed' ? 'delta-pos' : (st.status === 'skipped' ? 'delta-neg' : 'muted')}">
                    ${st.status === 'completed' ? 'Completata' : (st.status === 'skipped' ? 'Saltata' : 'Non fatta')}
                  </span>
                </div>
              `).join('')}
            </div>
            ${ex.comment ? `<p class="xs muted" style="margin:7px 0 0;font-style:italic">"${escHtml(ex.comment)}"</p>` : ''}
          </div>
        `).join('')}
      </div>
    `,
    footerHtml: `
      <button id="sd-edit" class="btn btn-primary btn-sm">✎ Modifica</button>
      ${all.length >= 2 && !session.isActivity ? `<button id="sd-compare" class="btn btn-secondary btn-sm">⇄ Confronta</button>` : ''}
      <button id="sd-delete" class="btn btn-danger btn-sm">Elimina</button>
    `,
    onMount: ({ footerEl, close }) => {
      footerEl.querySelector('#sd-edit').addEventListener('click', () => {
        close();
        openEditSessionModal(session, app);
      });
      footerEl.querySelector('#sd-compare')?.addEventListener('click', () => {
        close();
        openCompareSessionsModal(all, session.id);
      });
      footerEl.querySelector('#sd-delete').addEventListener('click', async () => {
        close();
        const ok = await confirmDialog({
          title: 'Elimina sessione',
          message: `Eliminare definitivamente la sessione "${session.routineName}" del ${formatDateIt(session.startedAt)}?`,
          confirmLabel: 'Elimina',
          danger: true
        });
        if (ok) {
          store.deleteHistorySession(session.id);
          showToast('Sessione eliminata dallo storico');
          app.render();
        }
      });
    }
  });
}

function openCompareSessionsModal(sessions, defaultA = null) {
  let idA = defaultA || sessions[0]?.id;
  let idB = sessions.find((s) => s.id !== idA && s.routineName === sessions.find((x) => x.id === idA)?.routineName)?.id
    || sessions.find((s) => s.id !== idA)?.id;

  const renderComparisonBody = () => {
    const sA = sessions.find((s) => s.id === idA);
    const sB = sessions.find((s) => s.id === idB);
    if (!sA || !sB) return '<p class="muted">Seleziona due sessioni valide.</p>';

    const stA = computeSessionStats(sA);
    const stB = computeSessionStats(sB);
    const volDiff = Math.round((stA.totalVolume - stB.totalVolume) * 10) / 10;

    // Match exercises present in either session
    const allExNames = new Map();
    for (const ex of sA.exercises || []) allExNames.set(normalizeName(ex.exerciseName), ex.exerciseName);
    for (const ex of sB.exercises || []) {
      const k = normalizeName(ex.exerciseName);
      if (!allExNames.has(k)) allExNames.set(k, ex.exerciseName);
    }

    return `
      <div class="compare-grid" style="margin-bottom:12px">
        <div class="kpi-card" style="padding:10px">
          <span class="eyebrow primary">Sessione A</span>
          <strong class="small" style="margin-top:2px">${escHtml(sA.routineName)}</strong>
          <span class="xs muted">${formatDateIt(sA.startedAt, { shortMonth: true })}</span>
          <div class="tabular" style="font-weight:800;margin-top:6px">${formatNumber(stA.totalVolume, 0)} kg</div>
          <span class="xs muted">${stA.completedSets} serie • ${formatDuration(sA.durationSec)}</span>
        </div>
        <div class="kpi-card" style="padding:10px">
          <span class="eyebrow">Sessione B</span>
          <strong class="small" style="margin-top:2px">${escHtml(sB.routineName)}</strong>
          <span class="xs muted">${formatDateIt(sB.startedAt, { shortMonth: true })}</span>
          <div class="tabular" style="font-weight:800;margin-top:6px">${formatNumber(stB.totalVolume, 0)} kg</div>
          <span class="xs muted">${stB.completedSets} serie • ${formatDuration(sB.durationSec)}</span>
        </div>
      </div>

      <div class="card card-compact" style="margin-bottom:12px;text-align:center">
        <span class="xs muted">Differenza volume (A rispetto a B): </span>
        <span class="${volDiff > 0 ? 'delta-pos' : (volDiff < 0 ? 'delta-neg' : 'delta-zero')} tabular">
          ${volDiff > 0 ? '+' : ''}${formatNumber(volDiff, 0)} kg
        </span>
      </div>

      <div class="stack-sm">
        ${[...allExNames.entries()].map(([norm, label]) => {
          const exA = (sA.exercises || []).find((e) => normalizeName(e.exerciseName) === norm);
          const exB = (sB.exercises || []).find((e) => normalizeName(e.exerciseName) === norm);
          const mA = exA ? computeExerciseMetrics(exA) : null;
          const mB = exB ? computeExerciseMetrics(exB) : null;
          const dW = mA && mB ? Math.round((mA.maxWeight - mB.maxWeight) * 10) / 10 : null;
          return `
            <div class="card card-compact">
              <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px">
                <strong class="small">${escHtml(label)}</strong>
                ${dW !== null ? `<span class="xs ${dW > 0 ? 'delta-pos' : (dW < 0 ? 'delta-neg' : 'delta-zero')}">${dW > 0 ? '+' : ''}${formatNumber(dW)} kg max</span>` : ''}
              </div>
              <div class="compare-grid xs tabular">
                <div style="background:var(--bg-elevated);padding:7px;border-radius:8px">
                  <div class="muted" style="margin-bottom:2px">Sessione A</div>
                  ${exA ? exA.sets.map((s) => formatSetCompact(s, exA.mode)).join('<br>') : '<span class="muted">—</span>'}
                </div>
                <div style="background:var(--bg-elevated);padding:7px;border-radius:8px">
                  <div class="muted" style="margin-bottom:2px">Sessione B</div>
                  ${exB ? exB.sets.map((s) => formatSetCompact(s, exB.mode)).join('<br>') : '<span class="muted">—</span>'}
                </div>
              </div>
            </div>
          `;
        }).join('')}
      </div>
    `;
  };

  openModal({
    title: 'Confronta due sessioni',
    bodyHtml: `
      <div class="form-row" style="margin-bottom:10px">
        <div class="form-group" style="margin-bottom:0">
          <label class="form-label" for="cmp-a">Sessione A</label>
          <select id="cmp-a" class="select">
            ${sessions.map((s) => `<option value="${escHtml(s.id)}" ${s.id === idA ? 'selected' : ''}>${formatDateIt(s.startedAt, { shortMonth: true })} • ${escHtml(s.routineName)}</option>`).join('')}
          </select>
        </div>
        <div class="form-group" style="margin-bottom:0">
          <label class="form-label" for="cmp-b">Sessione B</label>
          <select id="cmp-b" class="select">
            ${sessions.map((s) => `<option value="${escHtml(s.id)}" ${s.id === idB ? 'selected' : ''}>${formatDateIt(s.startedAt, { shortMonth: true })} • ${escHtml(s.routineName)}</option>`).join('')}
          </select>
        </div>
      </div>
      <div id="cmp-result"></div>
    `,
    onMount: ({ bodyEl }) => {
      const selA = bodyEl.querySelector('#cmp-a');
      const selB = bodyEl.querySelector('#cmp-b');
      const res = bodyEl.querySelector('#cmp-result');
      const update = () => {
        idA = selA.value;
        idB = selB.value;
        res.innerHTML = renderComparisonBody();
      };
      selA.addEventListener('change', update);
      selB.addEventListener('change', update);
      update();
    }
  });
}

function openEditSessionModal(session, app) {
  const draft = JSON.parse(JSON.stringify(session));

  openModal({
    title: `Modifica: ${draft.routineName}`,
    bodyHtml: `
      <div class="form-row">
        <div class="form-group">
          <label class="form-label" for="es-name">Nome sessione</label>
          <input id="es-name" class="input" type="text" value="${escHtml(draft.routineName)}" />
        </div>
        <div class="form-group">
          <label class="form-label" for="es-dur">Durata (min)</label>
          <input id="es-dur" class="input tabular" type="number" min="1" max="600" value="${Math.max(1, Math.round((draft.durationSec || 60) / 60))}" />
        </div>
      </div>
      <div class="form-group">
        <label class="form-label" for="es-comment">Commento generale</label>
        <textarea id="es-comment" class="textarea" style="min-height:56px">${escHtml(draft.generalComment || '')}</textarea>
      </div>

      ${(draft.exercises || []).length ? `
        <div class="stack-sm">
          ${draft.exercises.map((ex, eIdx) => `
            <div class="card card-compact">
              <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px">
                <strong class="small">${escHtml(ex.exerciseName)}</strong>
                <div style="display:flex;align-items:center;gap:4px">
                  <span class="xs muted">RPE</span>
                  <input type="number" min="1" max="10" class="input tabular es-rpe" data-e="${eIdx}" value="${ex.rpe || ''}" style="width:54px;min-height:32px;padding:4px 6px;text-align:center" />
                </div>
              </div>
              <div class="stack-sm">
                ${(ex.sets || []).map((st, sIdx) => `
                  <div style="display:grid;grid-template-columns:28px 1fr 1fr 82px;gap:6px;align-items:center">
                    <span class="xs muted tabular">${st.isWarmup ? 'W' : sIdx + 1}</span>
                    <input type="number" step="0.5" min="0" class="input tabular es-w" data-e="${eIdx}" data-s="${sIdx}" value="${st.weight}" style="min-height:34px;padding:4px 6px" aria-label="Carico" />
                    <input type="number" step="1" min="0" class="input tabular es-r" data-e="${eIdx}" data-s="${sIdx}" value="${st.reps}" style="min-height:34px;padding:4px 6px" aria-label="Ripetizioni" />
                    <select class="select es-st" data-e="${eIdx}" data-s="${sIdx}" style="min-height:34px;padding:4px 6px;font-size:12px">
                      <option value="completed" ${st.status === 'completed' ? 'selected' : ''}>Fatta</option>
                      <option value="skipped" ${st.status === 'skipped' ? 'selected' : ''}>Saltata</option>
                      <option value="pending" ${st.status === 'pending' ? 'selected' : ''}>No</option>
                    </select>
                  </div>
                `).join('')}
              </div>
              <input type="text" class="input es-ex-c" data-e="${eIdx}" value="${escHtml(ex.comment || '')}" placeholder="Commento esercizio..." style="min-height:34px;margin-top:8px;font-size:13px" />
            </div>
          `).join('')}
        </div>
      ` : ''}
    `,
    footerHtml: `<button id="es-save" class="btn btn-primary btn-block">Salva modifiche nello storico</button>`,
    onMount: ({ bodyEl, footerEl, close }) => {
      footerEl.querySelector('#es-save').addEventListener('click', () => {
        draft.routineName = bodyEl.querySelector('#es-name').value.trim() || draft.routineName;
        draft.durationSec = Math.max(60, (parseInt(bodyEl.querySelector('#es-dur').value, 10) || 30) * 60);
        draft.generalComment = bodyEl.querySelector('#es-comment').value.trim();

        bodyEl.querySelectorAll('.es-rpe').forEach((inp) => {
          const v = parseInt(inp.value, 10);
          draft.exercises[Number(inp.dataset.e)].rpe = (v >= 1 && v <= 10) ? v : null;
        });
        bodyEl.querySelectorAll('.es-ex-c').forEach((inp) => {
          draft.exercises[Number(inp.dataset.e)].comment = inp.value.trim();
        });
        bodyEl.querySelectorAll('.es-w').forEach((inp) => {
          draft.exercises[Number(inp.dataset.e)].sets[Number(inp.dataset.s)].weight = Math.max(0, parseFloat(inp.value) || 0);
        });
        bodyEl.querySelectorAll('.es-r').forEach((inp) => {
          draft.exercises[Number(inp.dataset.e)].sets[Number(inp.dataset.s)].reps = Math.max(0, parseInt(inp.value, 10) || 0);
        });
        bodyEl.querySelectorAll('.es-st').forEach((sel) => {
          draft.exercises[Number(sel.dataset.e)].sets[Number(sel.dataset.s)].status = sel.value;
        });

        store.updateHistorySession(draft.id, draft);
        showToast('Sessione storica aggiornata!');
        close();
        app.render();
      });
    }
  });
}
