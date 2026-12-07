/* =========================================================
   Routines / Workout Templates Management (Section 4)
   Full CRUD, duplicate, reorder, supersets, techniques,
   timed/bodyweight exercises. Editing never alters history.
   ========================================================= */

import { store } from '../store.js';
import {
  INTENSITY_TECHNIQUES,
  TRACKING_MODES,
  escHtml,
  uid,
  openModal,
  confirmDialog,
  showToast
} from '../utils.js';
import { openExerciseEditorModal } from './exercises.js';

let editingRoutineDraft = null;

export function renderRoutines(container, app) {
  if (editingRoutineDraft) {
    renderRoutineEditor(container, app);
    return;
  }

  const routines = store.getRoutines();

  container.innerHTML = `
    <div style="display:flex;align-items:center;justify-content:space-between;gap:10px">
      <div>
        <span class="eyebrow">Le tue schede</span>
        <h2 style="margin:2px 0 0;font-size:20px;font-weight:900">Schede (${routines.length})</h2>
      </div>
      <div style="display:flex;gap:6px">
        <button id="rt-open-ex" class="btn btn-secondary btn-sm">Esercizi</button>
        <button id="rt-new-btn" class="btn btn-primary btn-sm">+ Nuova</button>
      </div>
    </div>

    ${routines.length ? `
      <div class="stack">
        ${routines.map((rt) => {
          const totalSets = rt.items.reduce((acc, it) => acc + (Number(it.sets) || 0), 0);
          const groups = [...new Set(rt.items.map((it) => it.groupId).filter(Boolean))];
          return `
            <article class="card">
              <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px">
                <div style="min-width:0;flex:1">
                  <h3 style="margin:0;font-size:17px;font-weight:800">${escHtml(rt.name)}</h3>
                  ${rt.description ? `<p class="xs muted" style="margin:3px 0 0">${escHtml(rt.description)}</p>` : ''}
                </div>
                <span class="badge">${rt.items.length} es • ${totalSets} serie</span>
              </div>

              <div class="stack-sm" style="margin-top:10px">
                ${rt.items.slice(0, 5).map((it) => `
                  <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;font-size:13px">
                    <span style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">
                      ${it.groupId ? `<span class="badge violet" style="padding:1px 6px;margin-right:4px">SS ${escHtml(it.groupId)}</span>` : ''}
                      ${escHtml(it.exerciseName)}
                    </span>
                    <span class="muted tabular" style="white-space:nowrap">
                      ${it.sets} × ${escHtml(it.reps)}${it.mode === 'timed' ? 's' : ''}
                      ${it.targetWeight > 0 ? ` • ${it.targetWeight}kg` : ''}
                    </span>
                  </div>
                `).join('')}
                ${rt.items.length > 5 ? `<div class="xs muted">+ altri ${rt.items.length - 5} esercizi...</div>` : ''}
              </div>

              ${groups.length ? `<div style="margin-top:8px"><span class="badge violet">Include Superset ${groups.join(', ')}</span></div>` : ''}

              <div class="btn-row" style="margin-top:12px">
                <button class="btn btn-primary btn-sm rt-start" data-id="${escHtml(rt.id)}">▶ Avvia</button>
                <button class="btn btn-secondary btn-sm rt-edit" data-id="${escHtml(rt.id)}">Modifica</button>
                <button class="icon-btn sm rt-dup" data-id="${escHtml(rt.id)}" title="Duplica scheda" aria-label="Duplica">⧉</button>
                <button class="icon-btn sm danger-subtle rt-del" data-id="${escHtml(rt.id)}" title="Elimina scheda" aria-label="Elimina">✕</button>
              </div>
            </article>
          `;
        }).join('')}
      </div>
    ` : `
      <div class="empty-state">
        <p style="margin:0 0 12px;font-weight:700">Non hai ancora nessuna scheda di allenamento.</p>
        <button id="rt-empty-new" class="btn btn-primary">+ Crea la prima scheda</button>
      </div>
    `}
  `;

  const startNew = () => {
    editingRoutineDraft = {
      id: null,
      name: '',
      description: '',
      items: []
    };
    renderRoutineEditor(container, app);
  };

  container.querySelector('#rt-new-btn').addEventListener('click', startNew);
  container.querySelector('#rt-empty-new')?.addEventListener('click', startNew);
  container.querySelector('#rt-open-ex').addEventListener('click', () => app.navigate('exercises'));

  container.querySelectorAll('.rt-start').forEach((btn) => {
    btn.addEventListener('click', () => app.launchRoutineWorkout(btn.dataset.id));
  });

  container.querySelectorAll('.rt-edit').forEach((btn) => {
    btn.addEventListener('click', () => {
      const rt = store.getRoutineById(btn.dataset.id);
      if (!rt) return;
      editingRoutineDraft = JSON.parse(JSON.stringify(rt));
      renderRoutineEditor(container, app);
    });
  });

  container.querySelectorAll('.rt-dup').forEach((btn) => {
    btn.addEventListener('click', () => {
      const dup = store.duplicateRoutine(btn.dataset.id);
      if (dup) {
        showToast(`Scheda duplicata: ${dup.name}`);
        app.render();
      }
    });
  });

  container.querySelectorAll('.rt-del').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const rt = store.getRoutineById(btn.dataset.id);
      if (!rt) return;
      const ok = await confirmDialog({
        title: 'Elimina scheda',
        message: `Eliminare "${rt.name}"? Lo storico degli allenamenti già svolti resterà comunque salvato.`,
        confirmLabel: 'Elimina',
        danger: true
      });
      if (ok) {
        store.deleteRoutine(rt.id);
        showToast('Scheda eliminata');
        app.render();
      }
    });
  });
}

function renderRoutineEditor(container, app) {
  const draft = editingRoutineDraft;

  container.innerHTML = `
    <div style="display:flex;align-items:center;justify-content:space-between;gap:10px">
      <button id="rte-back" class="btn btn-secondary btn-sm">← Indietro</button>
      <strong style="font-size:16px">${draft.id ? 'Modifica scheda' : 'Nuova scheda'}</strong>
      <button id="rte-save" class="btn btn-primary btn-sm">Salva</button>
    </div>

    <section class="card">
      <div class="form-group">
        <label class="form-label" for="rte-name">Nome scheda *</label>
        <input id="rte-name" class="input" type="text" value="${escHtml(draft.name)}" placeholder="Es. Petto e Bicipiti" />
      </div>
      <div class="form-group" style="margin-bottom:0">
        <label class="form-label" for="rte-desc">Descrizione / Note (opzionale)</label>
        <input id="rte-desc" class="input" type="text" value="${escHtml(draft.description)}" placeholder="Es. Focus ipertrofia parte alta" />
      </div>
    </section>

    <div class="section-header" style="margin-bottom:0">
      <h3 class="section-title">Esercizi (${draft.items.length})</h3>
      <button id="rte-add-ex" class="btn btn-primary btn-sm">+ Aggiungi esercizio</button>
    </div>

    <div class="stack-sm">
      ${draft.items.length ? draft.items.map((it, idx) => {
        const isSuperset = !!it.groupId;
        return `
          <div class="routine-ex-item ${isSuperset ? 'superset-grouped' : ''}">
            <div style="min-width:0;flex:1">
              <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
                <span class="badge">${idx + 1}</span>
                ${isSuperset ? `<span class="badge violet">Superset ${escHtml(it.groupId)}</span>` : ''}
                ${it.technique && it.technique !== 'Superset' ? `<span class="badge amber">${escHtml(it.technique)}</span>` : ''}
                <strong style="font-size:14px">${escHtml(it.exerciseName)}</strong>
              </div>
              <div class="xs muted tabular" style="margin-top:5px">
                ${it.sets} serie × ${escHtml(it.reps)}${it.mode === 'timed' ? ' sec' : ' rip'}
                ${it.targetWeight > 0 ? ` • ${it.targetWeight} kg` : (it.mode === 'bodyweight' ? ' • Corpo libero' : '')}
                • Rec ${it.restSec}s
              </div>
              ${it.notes ? `<div class="xs muted" style="margin-top:3px;font-style:italic">${escHtml(it.notes)}</div>` : ''}
            </div>
            <div style="display:flex;flex-direction:column;gap:4px">
              <div style="display:flex;gap:4px">
                <button class="icon-btn sm rte-up" data-idx="${idx}" ${idx === 0 ? 'disabled' : ''} title="Sposta su">↑</button>
                <button class="icon-btn sm rte-down" data-idx="${idx}" ${idx === draft.items.length - 1 ? 'disabled' : ''} title="Sposta giù">↓</button>
              </div>
              <div style="display:flex;gap:4px">
                <button class="icon-btn sm rte-edit-item" data-idx="${idx}" title="Modifica parametri">✎</button>
                <button class="icon-btn sm danger-subtle rte-rem-item" data-idx="${idx}" title="Rimuovi">✕</button>
              </div>
            </div>
          </div>
        `;
      }).join('') : `
        <div class="empty-state">
          <p class="small" style="margin:0">Nessun esercizio inserito. Tocca <strong>+ Aggiungi esercizio</strong> per iniziare.</p>
        </div>
      `}
    </div>

    <div class="card card-compact" style="background:rgba(139,92,246,0.08);border-color:rgba(139,92,246,0.28)">
      <div class="xs" style="color:#DDD6FE">
        <strong>Consiglio Superset:</strong> assegna la stessa lettera di gruppo (es. <strong>A</strong>) a due o più esercizi consecutivi. Durante l'allenamento l'app gestirà automaticamente l'alternanza delle serie!
      </div>
    </div>

    <button id="rte-save-bottom" class="btn btn-primary btn-xl btn-block">Salva scheda</button>
  `;

  const syncHeaderInputs = () => {
    draft.name = container.querySelector('#rte-name').value;
    draft.description = container.querySelector('#rte-desc').value;
  };

  container.querySelector('#rte-name').addEventListener('input', syncHeaderInputs);
  container.querySelector('#rte-desc').addEventListener('input', syncHeaderInputs);

  container.querySelector('#rte-back').addEventListener('click', () => {
    editingRoutineDraft = null;
    renderRoutines(container, app);
  });

  const doSave = () => {
    syncHeaderInputs();
    if (!draft.name.trim()) {
      showToast('Inserisci un nome per la scheda.', 'error');
      return;
    }
    if (!draft.items.length) {
      showToast('Aggiungi almeno un esercizio alla scheda.', 'warning');
      return;
    }
    store.saveRoutine(draft);
    showToast('Scheda salvata!');
    editingRoutineDraft = null;
    app.render();
  };

  container.querySelector('#rte-save').addEventListener('click', doSave);
  container.querySelector('#rte-save-bottom').addEventListener('click', doSave);

  container.querySelector('#rte-add-ex').addEventListener('click', () => {
    syncHeaderInputs();
    openExercisePickerModal((ex) => {
      const newItem = {
        id: uid('ri'),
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
      };
      openRoutineItemConfigModal(newItem, true, (configured) => {
        draft.items.push(configured);
        renderRoutineEditor(container, app);
      });
    });
  });

  container.querySelectorAll('.rte-up').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.dataset.idx);
      if (idx > 0) {
        [draft.items[idx - 1], draft.items[idx]] = [draft.items[idx], draft.items[idx - 1]];
        renderRoutineEditor(container, app);
      }
    });
  });

  container.querySelectorAll('.rte-down').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.dataset.idx);
      if (idx < draft.items.length - 1) {
        [draft.items[idx + 1], draft.items[idx]] = [draft.items[idx], draft.items[idx + 1]];
        renderRoutineEditor(container, app);
      }
    });
  });

  container.querySelectorAll('.rte-edit-item').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.dataset.idx);
      openRoutineItemConfigModal(draft.items[idx], false, (updated) => {
        draft.items[idx] = updated;
        renderRoutineEditor(container, app);
      });
    });
  });

  container.querySelectorAll('.rte-rem-item').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.dataset.idx);
      draft.items.splice(idx, 1);
      renderRoutineEditor(container, app);
    });
  });
}

/** Reusable Exercise Picker Modal (also used in Active Workout) */
export function openExercisePickerModal(onSelect) {
  let query = '';
  const buildList = (exercises) => {
    const q = query.trim().toLowerCase();
    const list = exercises.filter((e) => !q || e.name.toLowerCase().includes(q) || e.primaryMuscle.toLowerCase().includes(q));
    if (!list.length) {
      return `
        <div class="empty-state" style="padding:18px">
          <p class="small" style="margin:0 0 10px">Nessun esercizio trovato per "${escHtml(query)}"</p>
          <button id="picker-create-inline" class="btn btn-primary btn-sm">+ Crea nuovo esercizio</button>
        </div>
      `;
    }
    return list.map((ex) => `
      <button class="card card-compact picker-ex-row" data-id="${escHtml(ex.id)}" style="text-align:left;display:flex;justify-content:space-between;align-items:center;gap:8px;width:100%">
        <div>
          <div style="font-weight:800;font-size:14px">${escHtml(ex.name)}</div>
          <div class="xs muted">${escHtml(ex.primaryMuscle)} • ${escHtml(ex.equipment)}</div>
        </div>
        <span class="badge primary">Scegli</span>
      </button>
    `).join('');
  };

  openModal({
    title: 'Seleziona esercizio',
    bodyHtml: `
      <div style="display:flex;gap:8px;margin-bottom:12px">
        <input id="picker-search" class="input" type="search" placeholder="Cerca nell'archivio..." />
        <button id="picker-new-btn" class="btn btn-secondary btn-sm" style="white-space:nowrap">+ Nuovo</button>
      </div>
      <div id="picker-list" class="stack-sm"></div>
    `,
    onMount: ({ bodyEl, close }) => {
      const listEl = bodyEl.querySelector('#picker-list');
      const searchEl = bodyEl.querySelector('#picker-search');

      const renderList = () => {
        const exercises = store.getExercises();
        listEl.innerHTML = buildList(exercises);
        listEl.querySelectorAll('.picker-ex-row').forEach((row) => {
          row.addEventListener('click', () => {
            const ex = store.getExerciseById(row.dataset.id);
            close();
            if (ex) onSelect(ex);
          });
        });
        listEl.querySelector('#picker-create-inline')?.addEventListener('click', () => {
          close();
          openExerciseEditorModal(null, query, (created) => {
            if (created) onSelect(created);
          });
        });
      };

      searchEl.addEventListener('input', (e) => {
        query = e.target.value;
        renderList();
      });

      bodyEl.querySelector('#picker-new-btn').addEventListener('click', () => {
        close();
        openExerciseEditorModal(null, query, (created) => {
          if (created) onSelect(created);
        });
      });

      renderList();
      setTimeout(() => searchEl.focus(), 60);
    }
  });
}

function openRoutineItemConfigModal(item, isNew, onConfirm) {
  openModal({
    title: item.exerciseName,
    bodyHtml: `
      <div class="form-row-3">
        <div class="form-group">
          <label class="form-label" for="ric-sets">Serie</label>
          <input id="ric-sets" class="input tabular" type="number" min="1" max="20" value="${item.sets}" />
        </div>
        <div class="form-group">
          <label class="form-label" for="ric-reps">${item.mode === 'timed' ? 'Secondi' : 'Ripetizioni'}</label>
          <input id="ric-reps" class="input tabular" type="text" value="${escHtml(item.reps)}" placeholder="es. 8-10" />
        </div>
        <div class="form-group">
          <label class="form-label" for="ric-weight">Carico (kg)</label>
          <input id="ric-weight" class="input tabular" type="number" min="0" step="0.5" value="${item.targetWeight || 0}" />
        </div>
      </div>

      <div class="form-row">
        <div class="form-group">
          <label class="form-label" for="ric-rest">Recupero (sec)</label>
          <input id="ric-rest" class="input tabular" type="number" min="0" max="600" step="5" value="${item.restSec}" />
        </div>
        <div class="form-group">
          <label class="form-label" for="ric-mode">Modalità</label>
          <select id="ric-mode" class="select">
            ${TRACKING_MODES.map((m) => `<option value="${m.id}" ${item.mode === m.id ? 'selected' : ''}>${escHtml(m.label)}</option>`).join('')}
          </select>
        </div>
      </div>

      <div class="form-row">
        <div class="form-group">
          <label class="form-label" for="ric-tech">Tecnica intensità</label>
          <select id="ric-tech" class="select">
            ${INTENSITY_TECHNIQUES.map((t) => `<option value="${escHtml(t)}" ${item.technique === t ? 'selected' : ''}>${t || 'Nessuna'}</option>`).join('')}
          </select>
        </div>
        <div class="form-group">
          <label class="form-label" for="ric-group">Gruppo Superset</label>
          <select id="ric-group" class="select">
            <option value="">Nessun gruppo</option>
            ${['A', 'B', 'C', 'D'].map((g) => `<option value="${g}" ${item.groupId === g ? 'selected' : ''}>Superset ${g}</option>`).join('')}
          </select>
        </div>
      </div>

      <div class="form-group" style="margin-bottom:0">
        <label class="form-label" for="ric-notes">Note / Indicazioni tecniche</label>
        <textarea id="ric-notes" class="textarea" placeholder="Es. Discesa controllata 3 sec, fermo al petto...">${escHtml(item.notes || '')}</textarea>
      </div>
    `,
    footerHtml: `<button id="ric-save" class="btn btn-primary btn-block">${isNew ? 'Aggiungi alla scheda' : 'Aggiorna esercizio'}</button>`,
    onMount: ({ bodyEl, footerEl, close }) => {
      const techSel = bodyEl.querySelector('#ric-tech');
      const groupSel = bodyEl.querySelector('#ric-group');
      techSel.addEventListener('change', () => {
        if (techSel.value === 'Superset' && !groupSel.value) {
          groupSel.value = 'A';
        }
      });
      groupSel.addEventListener('change', () => {
        if (groupSel.value && !techSel.value) {
          techSel.value = 'Superset';
        }
      });

      footerEl.querySelector('#ric-save').addEventListener('click', () => {
        const updated = {
          ...item,
          sets: Math.max(1, parseInt(bodyEl.querySelector('#ric-sets').value, 10) || 3),
          reps: bodyEl.querySelector('#ric-reps').value.trim() || '8-10',
          targetWeight: Math.max(0, parseFloat(bodyEl.querySelector('#ric-weight').value) || 0),
          restSec: Math.max(0, parseInt(bodyEl.querySelector('#ric-rest').value, 10) || 0),
          mode: bodyEl.querySelector('#ric-mode').value,
          technique: techSel.value,
          groupId: groupSel.value,
          notes: bodyEl.querySelector('#ric-notes').value.trim()
        };
        close();
        onConfirm(updated);
      });
    }
  });
}

export function clearRoutineEditorDraft() {
  editingRoutineDraft = null;
}
