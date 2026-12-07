/* =========================================================
   Exercise Archive View (Section 10)
   Deduplicated personal library + quick add to routine.
   ========================================================= */

import { store } from '../store.js';
import {
  MUSCLE_GROUPS,
  EQUIPMENT_TYPES,
  TRACKING_MODES,
  escHtml,
  openModal,
  confirmDialog,
  showToast
} from '../utils.js';

let searchTerm = '';
let selectedMuscle = 'Tutti';

export function renderExercises(container, app) {
  const all = store.getExercises();
  const filtered = all.filter((ex) => {
    const mOk = selectedMuscle === 'Tutti' || ex.primaryMuscle === selectedMuscle || (ex.secondaryMuscles || []).includes(selectedMuscle);
    const q = searchTerm.trim().toLowerCase();
    const qOk = !q || ex.name.toLowerCase().includes(q) || ex.primaryMuscle.toLowerCase().includes(q) || (ex.equipment || '').toLowerCase().includes(q);
    return mOk && qOk;
  });

  container.innerHTML = `
    <div style="display:flex;align-items:center;justify-content:space-between;gap:10px">
      <div>
        <span class="eyebrow">Archivio personale</span>
        <h2 style="margin:2px 0 0;font-size:20px;font-weight:900">Esercizi (${all.length})</h2>
      </div>
      <button id="ex-add-btn" class="btn btn-primary btn-sm">+ Nuovo</button>
    </div>

    <div class="search-box">
      <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
      <input id="ex-search-input" class="input" type="search" value="${escHtml(searchTerm)}" placeholder="Cerca esercizio, muscolo o attrezzo..." />
    </div>

    <div class="chip-scroll">
      ${['Tutti', ...MUSCLE_GROUPS].map((m) => `
        <button class="chip ${selectedMuscle === m ? 'active' : ''}" data-muscle="${escHtml(m)}">${escHtml(m)}</button>
      `).join('')}
    </div>

    <div class="stack">
      ${filtered.length ? filtered.map((ex) => {
        const modeLabel = TRACKING_MODES.find((t) => t.id === ex.mode)?.label || 'Carico + Ripetizioni';
        return `
          <div class="card card-compact">
            <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px">
              <div style="min-width:0;flex:1">
                <div style="font-weight:800;font-size:15px">${escHtml(ex.name)}</div>
                <div style="display:flex;flex-wrap:wrap;gap:5px;margin-top:6px">
                  <span class="badge primary">${escHtml(ex.primaryMuscle)}</span>
                  <span class="badge">${escHtml(ex.equipment)}</span>
                  ${ex.mode !== 'weight_reps' ? `<span class="badge sky">${escHtml(modeLabel)}</span>` : ''}
                  ${(ex.secondaryMuscles || []).map((s) => `<span class="badge">${escHtml(s)}</span>`).join('')}
                </div>
                ${ex.notes ? `<p class="xs muted" style="margin:6px 0 0">${escHtml(ex.notes)}</p>` : ''}
              </div>
              <div style="display:flex;gap:4px">
                <button class="icon-btn sm ex-add-to-rt" data-id="${escHtml(ex.id)}" title="Aggiungi a una scheda" aria-label="Aggiungi a una scheda">+</button>
                <button class="icon-btn sm ex-edit-btn" data-id="${escHtml(ex.id)}" title="Modifica" aria-label="Modifica">✎</button>
                <button class="icon-btn sm danger-subtle ex-del-btn" data-id="${escHtml(ex.id)}" title="Elimina" aria-label="Elimina">✕</button>
              </div>
            </div>
          </div>
        `;
      }).join('') : `
        <div class="empty-state">
          <p style="margin:0 0 10px;font-weight:700">Nessun esercizio trovato</p>
          <button id="ex-empty-add" class="btn btn-primary btn-sm">+ Crea "${escHtml(searchTerm || 'nuovo esercizio')}"</button>
        </div>
      `}
    </div>
  `;

  container.querySelector('#ex-add-btn').addEventListener('click', () => {
    openExerciseEditorModal(null, '', () => app.render());
  });

  container.querySelector('#ex-empty-add')?.addEventListener('click', () => {
    openExerciseEditorModal(null, searchTerm, () => app.render());
  });

  const searchInput = container.querySelector('#ex-search-input');
  searchInput.addEventListener('input', (e) => {
    searchTerm = e.target.value;
    const pos = e.target.selectionStart;
    renderExercises(container, app);
    const nextInput = container.querySelector('#ex-search-input');
    nextInput.focus();
    nextInput.setSelectionRange(pos, pos);
  });

  container.querySelectorAll('.chip[data-muscle]').forEach((chip) => {
    chip.addEventListener('click', () => {
      selectedMuscle = chip.dataset.muscle;
      renderExercises(container, app);
    });
  });

  container.querySelectorAll('.ex-edit-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const ex = store.getExerciseById(btn.dataset.id);
      if (ex) openExerciseEditorModal(ex, '', () => app.render());
    });
  });

  container.querySelectorAll('.ex-del-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const ex = store.getExerciseById(btn.dataset.id);
      if (!ex) return;
      const ok = await confirmDialog({
        title: 'Elimina esercizio',
        message: `Eliminare "${ex.name}" dall'archivio? Lo storico passato resterà comunque intatto.`,
        confirmLabel: 'Elimina',
        danger: true
      });
      if (ok) {
        store.deleteExercise(ex.id);
        showToast('Esercizio eliminato');
        app.render();
      }
    });
  });

  container.querySelectorAll('.ex-add-to-rt').forEach((btn) => {
    btn.addEventListener('click', () => {
      const ex = store.getExerciseById(btn.dataset.id);
      if (!ex) return;
      const routines = store.getRoutines();
      if (!routines.length) {
        showToast('Crea prima una scheda nella sezione Schede.', 'warning');
        return;
      }
      openModal({
        title: `Aggiungi "${ex.name}"`,
        bodyHtml: `
          <p class="xs muted" style="margin:0 0 10px">Seleziona la scheda in cui inserire questo esercizio:</p>
          <div class="stack">
            ${routines.map((r) => `
              <button class="card card-compact quick-add-rt" data-rt="${escHtml(r.id)}" style="text-align:left;display:flex;justify-content:space-between;align-items:center">
                <strong>${escHtml(r.name)}</strong>
                <span class="badge primary">+ Aggiungi</span>
              </button>
            `).join('')}
          </div>
        `,
        onMount: ({ bodyEl, close }) => {
          bodyEl.querySelectorAll('.quick-add-rt').forEach((rBtn) => {
            rBtn.addEventListener('click', () => {
              const rt = store.getRoutineById(rBtn.dataset.rt);
              if (!rt) return;
              rt.items.push({
                exerciseId: ex.id,
                exerciseName: ex.name,
                mode: ex.mode || 'weight_reps',
                sets: 3,
                reps: ex.mode === 'timed' ? '45' : '8-10',
                targetWeight: 0,
                restSec: store.state.settings.defaultRestSec || 90,
                technique: '',
                groupId: '',
                notes: ex.notes || ''
              });
              store.saveRoutine(rt);
              showToast(`Aggiunto a "${rt.name}"`);
              close();
            });
          });
        }
      });
    });
  });
}

export function openExerciseEditorModal(exercise = null, prefillName = '', onSaved = null) {
  const isEdit = !!exercise;
  const secondarySet = new Set(exercise?.secondaryMuscles || []);

  openModal({
    title: isEdit ? 'Modifica esercizio' : 'Nuovo esercizio',
    bodyHtml: `
      <div class="form-group">
        <label class="form-label" for="exf-name">Nome esercizio *</label>
        <input id="exf-name" class="input" type="text" value="${escHtml(exercise?.name || prefillName)}" placeholder="Es. Panca piana bilanciere" />
      </div>
      <div class="form-row">
        <div class="form-group">
          <label class="form-label" for="exf-muscle">Muscolo principale</label>
          <select id="exf-muscle" class="select">
            ${MUSCLE_GROUPS.map((m) => `<option value="${escHtml(m)}" ${(exercise?.primaryMuscle || 'Petto') === m ? 'selected' : ''}>${escHtml(m)}</option>`).join('')}
          </select>
        </div>
        <div class="form-group">
          <label class="form-label" for="exf-equip">Tipologia</label>
          <select id="exf-equip" class="select">
            ${EQUIPMENT_TYPES.map((eq) => `<option value="${escHtml(eq)}" ${(exercise?.equipment || 'Bilanciere') === eq ? 'selected' : ''}>${escHtml(eq)}</option>`).join('')}
          </select>
        </div>
      </div>
      <div class="form-group">
        <label class="form-label" for="exf-mode">Modalità tracciamento</label>
        <select id="exf-mode" class="select">
          ${TRACKING_MODES.map((tm) => `<option value="${tm.id}" ${(exercise?.mode || 'weight_reps') === tm.id ? 'selected' : ''}>${escHtml(tm.label)}</option>`).join('')}
        </select>
      </div>
      <div class="form-group">
        <label class="form-label">Muscoli secondari (opzionale)</label>
        <div id="exf-sec-wrap" style="display:flex;flex-wrap:wrap;gap:6px">
          ${MUSCLE_GROUPS.map((m) => `
            <button type="button" class="chip ${secondarySet.has(m) ? 'active' : ''}" data-sec="${escHtml(m)}">${escHtml(m)}</button>
          `).join('')}
        </div>
      </div>
      <div class="form-group">
        <label class="form-label" for="exf-notes">Note tecniche</label>
        <textarea id="exf-notes" class="textarea" placeholder="Es. Scapole addotte, discesa controllata...">${escHtml(exercise?.notes || '')}</textarea>
      </div>
      <p id="exf-error" class="xs hidden" style="color:var(--danger);font-weight:700;margin:0"></p>
    `,
    footerHtml: `<button id="exf-save" class="btn btn-primary btn-block">${isEdit ? 'Salva modifiche' : 'Crea esercizio'}</button>`,
    onMount: ({ bodyEl, footerEl, close }) => {
      bodyEl.querySelectorAll('#exf-sec-wrap .chip').forEach((chip) => {
        chip.addEventListener('click', () => {
          const m = chip.dataset.sec;
          if (secondarySet.has(m)) {
            secondarySet.delete(m);
            chip.classList.remove('active');
          } else {
            secondarySet.add(m);
            chip.classList.add('active');
          }
        });
      });

      footerEl.querySelector('#exf-save').addEventListener('click', () => {
        const name = bodyEl.querySelector('#exf-name').value.trim();
        const primaryMuscle = bodyEl.querySelector('#exf-muscle').value;
        const equipment = bodyEl.querySelector('#exf-equip').value;
        const mode = bodyEl.querySelector('#exf-mode').value;
        const notes = bodyEl.querySelector('#exf-notes').value.trim();
        const sec = [...secondarySet].filter((m) => m !== primaryMuscle);
        const errEl = bodyEl.querySelector('#exf-error');

        try {
          let saved;
          if (isEdit) {
            saved = store.updateExercise(exercise.id, { name, primaryMuscle, secondaryMuscles: sec, equipment, mode, notes });
            showToast('Esercizio aggiornato');
          } else {
            saved = store.addExercise({ name, primaryMuscle, secondaryMuscles: sec, equipment, mode, notes });
            showToast('Esercizio aggiunto all\'archivio');
          }
          close();
          if (onSaved) onSaved(saved);
        } catch (err) {
          errEl.textContent = err.message;
          errEl.classList.remove('hidden');
        }
      });
    }
  });
}
