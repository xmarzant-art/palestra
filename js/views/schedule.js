/* =========================================================
   Weekly Schedule View (Section 3)
   Mon-Sun flexible view supporting MULTIPLE activities/routines
   per day, rest days, swap days, and multiple saved weekly plans.
   ========================================================= */

import { store } from '../store.js';
import {
  DAYS_IT,
  escHtml,
  getIsoWeekday,
  openModal,
  confirmDialog,
  showToast
} from '../utils.js';

export function renderSchedule(container, app) {
  const plans = store.getWeeklyPlans();
  const activePlan = store.getActiveWeeklyPlan();
  const routines = store.getRoutines();
  const todayIso = getIsoWeekday(new Date());

  container.innerHTML = `
    <!-- Plan Selector & Management -->
    <section class="card card-compact">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px">
        <span class="eyebrow">Programmazione attiva</span>
        <div style="display:flex;gap:6px">
          <button id="wp-new" class="btn btn-primary btn-sm">+ Nuovo piano</button>
          <button id="wp-manage" class="icon-btn sm" title="Rinomina o elimina piano" aria-label="Gestisci piano">✎</button>
        </div>
      </div>
      <select id="wp-select" class="select">
        ${plans.map((p) => `<option value="${escHtml(p.id)}" ${p.id === activePlan.id ? 'selected' : ''}>${escHtml(p.name)}</option>`).join('')}
      </select>
    </section>

    <!-- Mon-Sun Days List -->
    <div class="stack-sm">
      ${DAYS_IT.map((day) => {
        const dayObj = store.getPlanDay(activePlan, day.id);
        const entries = dayObj.entries || [];
        const isToday = day.id === todayIso;

        return `
          <div class="day-card ${isToday ? 'today' : ''}" style="flex-direction:column;align-items:stretch;gap:10px">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:10px">
              <div style="display:flex;align-items:center;gap:10px;min-width:0">
                <div class="day-badge">
                  <span>${day.short}</span>
                  ${isToday ? '<span style="font-size:9px;opacity:0.8">OGGI</span>' : ''}
                </div>
                <div>
                  <div style="font-weight:800;font-size:15px">${day.name}</div>
                  <div class="xs muted">
                    ${entries.length === 0 ? 'Riposo' : (entries.length === 1 ? '1 attività' : `${entries.length} attività`)}
                    ${entries.length === 0 && dayObj.notes ? ` • ${escHtml(dayObj.notes)}` : ''}
                  </div>
                </div>
              </div>
              <div style="display:flex;gap:5px;flex-shrink:0">
                <button class="icon-btn sm accent-subtle day-edit" data-day="${day.id}" title="Aggiungi o modifica attività" aria-label="Aggiungi o modifica attività">+</button>
                <button class="icon-btn sm day-swap" data-day="${day.id}" title="Sposta o scambia giorno" aria-label="Sposta giorno">⇄</button>
              </div>
            </div>

            ${entries.length ? `
              <div class="stack-sm">
                ${entries.map((entry) => {
                  const rt = entry.type === 'routine' ? store.getRoutineById(entry.routineId) : null;
                  const title = rt ? rt.name : (entry.activityName || 'Attività libera');
                  return `
                    <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:8px 10px;border-radius:10px;background:var(--bg-elevated);border:1px solid var(--border)">
                      <div style="min-width:0;flex:1">
                        <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
                          ${rt
                            ? `<span class="badge primary">Scheda • ${rt.items.length} es</span>`
                            : `<span class="badge sky">Attività</span>`
                          }
                          <strong class="small" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escHtml(title)}</strong>
                        </div>
                        ${entry.notes ? `<div class="xs muted" style="margin-top:3px">${escHtml(entry.notes)}</div>` : ''}
                      </div>
                      <div style="display:flex;gap:4px;flex-shrink:0">
                        ${rt
                          ? `<button class="icon-btn sm accent-subtle day-start" data-rt="${escHtml(rt.id)}" title="Avvia scheda">▶</button>`
                          : `<button class="icon-btn sm accent-subtle day-complete-act" data-name="${escHtml(title)}" data-notes="${escHtml(entry.notes || '')}" title="Segna attività completata">✓</button>`
                        }
                        <button class="icon-btn sm danger-subtle day-del-entry" data-day="${day.id}" data-entry="${escHtml(entry.id)}" title="Rimuovi attività" aria-label="Rimuovi">✕</button>
                      </div>
                    </div>
                  `;
                }).join('')}
              </div>
            ` : `
              <div style="display:flex;align-items:center;justify-content:space-between;padding:7px 10px;border-radius:10px;background:var(--bg-elevated);border:1px dashed var(--border)">
                <span class="xs muted">Nessuna attività — Giorno di riposo</span>
                <button class="btn btn-ghost btn-sm day-edit" data-day="${day.id}" style="min-height:28px;padding:0 8px;font-size:12px">+ Aggiungi</button>
              </div>
            `}
          </div>
        `;
      }).join('')}
    </div>
  `;

  container.querySelector('#wp-select').addEventListener('change', (e) => {
    store.setActiveWeeklyPlan(e.target.value);
    showToast('Programmazione cambiata');
    app.render();
  });

  container.querySelector('#wp-new').addEventListener('click', () => {
    openModal({
      title: 'Nuova programmazione settimanale',
      bodyHtml: `
        <div class="form-group">
          <label class="form-label" for="new-wp-name">Nome del piano</label>
          <input id="new-wp-name" class="input" type="text" placeholder="Es. Fase Forza 3 Giorni" />
        </div>
        <div class="form-group" style="flex-direction:row;align-items:center;gap:10px">
          <input id="new-wp-copy" type="checkbox" checked style="width:20px;height:20px;accent-color:var(--primary)" />
          <label for="new-wp-copy" class="small">Parti copiando la programmazione attuale</label>
        </div>
      `,
      footerHtml: `<button id="create-wp-ok" class="btn btn-primary btn-block">Crea programmazione</button>`,
      onMount: ({ bodyEl, footerEl, close }) => {
        footerEl.querySelector('#create-wp-ok').addEventListener('click', () => {
          const name = bodyEl.querySelector('#new-wp-name').value.trim();
          if (!name) {
            showToast('Inserisci un nome per il piano.', 'warning');
            return;
          }
          const copy = bodyEl.querySelector('#new-wp-copy').checked;
          store.createWeeklyPlan(name, copy ? activePlan.id : null);
          showToast(`Creato piano "${name}"`);
          close();
          app.render();
        });
      }
    });
  });

  container.querySelector('#wp-manage').addEventListener('click', () => {
    openModal({
      title: 'Gestisci programmazione',
      bodyHtml: `
        <div class="form-group">
          <label class="form-label" for="ren-wp-name">Nome piano attuale</label>
          <input id="ren-wp-name" class="input" type="text" value="${escHtml(activePlan.name)}" />
        </div>
        ${plans.length > 1 ? `
          <div class="divider"></div>
          <button id="del-wp-btn" class="btn btn-danger btn-block">Elimina questa programmazione</button>
        ` : `<p class="xs muted">Hai una sola programmazione salvata (non eliminabile).</p>`}
      `,
      footerHtml: `<button id="ren-wp-ok" class="btn btn-primary btn-block">Salva nome</button>`,
      onMount: ({ bodyEl, footerEl, close }) => {
        footerEl.querySelector('#ren-wp-ok').addEventListener('click', () => {
          const name = bodyEl.querySelector('#ren-wp-name').value.trim();
          if (name) {
            store.renameWeeklyPlan(activePlan.id, name);
            showToast('Piano rinominato');
            close();
            app.render();
          }
        });
        bodyEl.querySelector('#del-wp-btn')?.addEventListener('click', async () => {
          close();
          const ok = await confirmDialog({
            title: 'Elimina programmazione',
            message: `Eliminare "${activePlan.name}"? Le schede e lo storico resteranno intatti.`,
            confirmLabel: 'Elimina',
            danger: true
          });
          if (ok) {
            store.deleteWeeklyPlan(activePlan.id);
            showToast('Programmazione eliminata');
            app.render();
          }
        });
      }
    });
  });

  container.querySelectorAll('.day-start').forEach((btn) => {
    btn.addEventListener('click', () => app.launchRoutineWorkout(btn.dataset.rt));
  });

  container.querySelectorAll('.day-complete-act').forEach((btn) => {
    btn.addEventListener('click', () => {
      openLogActivityModal(btn.dataset.name, btn.dataset.notes, () => app.render());
    });
  });

  container.querySelectorAll('.day-del-entry').forEach((btn) => {
    btn.addEventListener('click', () => {
      store.removePlanDayEntry(activePlan.id, Number(btn.dataset.day), btn.dataset.entry);
      showToast('Attività rimossa dal giorno');
      app.render();
    });
  });

  container.querySelectorAll('.day-edit').forEach((btn) => {
    btn.addEventListener('click', () => {
      const dayIso = Number(btn.dataset.day);
      openEditDayModal(activePlan.id, dayIso, routines, () => app.render());
    });
  });

  container.querySelectorAll('.day-swap').forEach((btn) => {
    btn.addEventListener('click', () => {
      const fromDay = Number(btn.dataset.day);
      const fromName = DAYS_IT[fromDay - 1].name;
      openModal({
        title: `Sposta ${fromName}`,
        bodyHtml: `
          <p class="small muted" style="margin:0 0 12px">Seleziona il giorno con cui scambiare tutte le attività di <strong>${escHtml(fromName)}</strong>:</p>
          <div class="stack-sm">
            ${DAYS_IT.filter((d) => d.id !== fromDay).map((d) => {
              const dObj = store.getPlanDay(activePlan, d.id);
              const desc = dObj.entries.length
                ? dObj.entries.map((e) => (e.type === 'routine' ? (store.getRoutineById(e.routineId)?.name || 'Scheda') : e.activityName)).join(' + ')
                : 'Riposo';
              return `
                <button class="card card-compact swap-target" data-to="${d.id}" style="text-align:left;display:flex;justify-content:space-between;align-items:center;gap:8px">
                  <strong>${d.name}</strong>
                  <span class="xs muted" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escHtml(desc)}</span>
                </button>
              `;
            }).join('')}
          </div>
        `,
        onMount: ({ bodyEl, close }) => {
          bodyEl.querySelectorAll('.swap-target').forEach((tBtn) => {
            tBtn.addEventListener('click', () => {
              const toDay = Number(tBtn.dataset.to);
              store.swapPlanDays(activePlan.id, fromDay, toDay);
              showToast(`Scambiati ${fromName} e ${DAYS_IT[toDay - 1].name}`);
              close();
              app.render();
            });
          });
        }
      });
    });
  });
}

function openEditDayModal(planId, dayIso, routines, onDone) {
  const dayName = DAYS_IT[dayIso - 1].name;
  const presets = ['Corsa', 'Beach volley', 'Nuoto', 'Calcetto', 'Bici', 'Camminata', 'Stretching / Mobilità', 'Cardio'];

  const renderModal = () => {
    const plan = store.getWeeklyPlans().find((p) => p.id === planId) || store.getActiveWeeklyPlan();
    const dayObj = store.getPlanDay(plan, dayIso);
    const entries = dayObj.entries || [];

    openModal({
      title: `Attività di ${dayName}`,
      bodyHtml: `
        <!-- Current Activities List -->
        <div style="margin-bottom:14px">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px">
            <span class="eyebrow">Programmate (${entries.length})</span>
            ${entries.length ? `<button type="button" id="day-set-rest" class="btn btn-ghost btn-sm" style="min-height:28px;color:var(--danger)">Imposta Riposo</button>` : ''}
          </div>
          ${entries.length ? `
            <div class="stack-sm">
              ${entries.map((entry) => {
                const rt = entry.type === 'routine' ? store.getRoutineById(entry.routineId) : null;
                const label = rt ? rt.name : (entry.activityName || 'Attività libera');
                return `
                  <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:9px 10px;border-radius:10px;background:var(--surface);border:1px solid var(--border)">
                    <div style="min-width:0;flex:1">
                      <div style="display:flex;align-items:center;gap:6px">
                        <span class="badge ${rt ? 'primary' : 'sky'}">${rt ? 'Scheda' : 'Attività'}</span>
                        <strong class="small">${escHtml(label)}</strong>
                      </div>
                      ${entry.notes ? `<div class="xs muted" style="margin-top:2px">${escHtml(entry.notes)}</div>` : ''}
                    </div>
                    <button type="button" class="icon-btn sm danger-subtle m-del-entry" data-id="${escHtml(entry.id)}" aria-label="Rimuovi">✕</button>
                  </div>
                `;
              }).join('')}
            </div>
          ` : `
            <div style="padding:10px;border-radius:10px;background:var(--surface);border:1px dashed var(--border);text-align:center" class="xs muted">
              Giorno di riposo. Aggiungi una o più schede o attività qui sotto.
            </div>
          `}
        </div>

        <div class="divider"></div>

        <!-- Add New Activity to this Day -->
        <span class="eyebrow primary" style="display:block;margin-bottom:8px">+ Aggiungi a ${dayName}</span>
        <div class="form-group">
          <div class="btn-row">
            <button type="button" class="btn btn-sm add-type-opt btn-primary" data-type="routine">Scheda palestra</button>
            <button type="button" class="btn btn-sm add-type-opt btn-secondary" data-type="activity">Attività / Sport</button>
          </div>
        </div>

        <div id="day-routine-box" class="form-group">
          <label class="form-label" for="day-rt-sel">Scegli scheda</label>
          <select id="day-rt-sel" class="select">
            ${routines.length
              ? routines.map((r) => `<option value="${escHtml(r.id)}">${escHtml(r.name)}</option>`).join('')
              : '<option value="">Nessuna scheda disponibile</option>'
            }
          </select>
        </div>

        <div id="day-activity-box" class="hidden">
          <div class="form-group">
            <label class="form-label" for="day-act-input">Nome attività</label>
            <input id="day-act-input" class="input" type="text" placeholder="Es. Corsa 5km, Beach volley, Stretching..." />
          </div>
          <div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:12px">
            ${presets.map((p) => `<button type="button" class="chip act-preset" data-val="${escHtml(p)}">${escHtml(p)}</button>`).join('')}
          </div>
        </div>

        <div class="form-group" style="margin-bottom:10px">
          <label class="form-label" for="day-notes">Nota attività (opzionale)</label>
          <input id="day-notes" class="input" type="text" placeholder="Es. Mattina, sera, 30 minuti..." />
        </div>

        <button type="button" id="add-entry-btn" class="btn btn-primary btn-block">+ Aggiungi a ${dayName}</button>
      `,
      footerHtml: `<button id="close-day-modal" class="btn btn-secondary btn-block">Fatto</button>`,
      onMount: ({ bodyEl, footerEl, close }) => {
        let addType = routines.length ? 'routine' : 'activity';
        const rtBox = bodyEl.querySelector('#day-routine-box');
        const actBox = bodyEl.querySelector('#day-activity-box');
        const actInput = bodyEl.querySelector('#day-act-input');

        const syncTypeUI = () => {
          bodyEl.querySelectorAll('.add-type-opt').forEach((b) => {
            b.classList.toggle('btn-primary', b.dataset.type === addType);
            b.classList.toggle('btn-secondary', b.dataset.type !== addType);
          });
          rtBox.classList.toggle('hidden', addType !== 'routine');
          actBox.classList.toggle('hidden', addType !== 'activity');
        };
        syncTypeUI();

        bodyEl.querySelectorAll('.add-type-opt').forEach((btn) => {
          btn.addEventListener('click', () => {
            addType = btn.dataset.type;
            syncTypeUI();
          });
        });

        bodyEl.querySelectorAll('.act-preset').forEach((p) => {
          p.addEventListener('click', () => {
            actInput.value = p.dataset.val;
          });
        });

        bodyEl.querySelector('#add-entry-btn').addEventListener('click', () => {
          const notes = bodyEl.querySelector('#day-notes').value.trim();
          if (addType === 'routine') {
            const routineId = bodyEl.querySelector('#day-rt-sel')?.value || null;
            if (!routineId) {
              showToast('Crea prima una scheda nella sezione Schede.', 'warning');
              return;
            }
            store.addPlanDayEntry(planId, dayIso, { type: 'routine', routineId, notes });
          } else {
            const actName = actInput.value.trim();
            if (!actName) {
              showToast('Inserisci il nome dell\'attività.', 'warning');
              return;
            }
            store.addPlanDayEntry(planId, dayIso, { type: 'activity', activityName: actName, notes });
          }
          showToast(`Aggiunto a ${dayName}`);
          onDone();
          renderModal();
        });

        bodyEl.querySelectorAll('.m-del-entry').forEach((btn) => {
          btn.addEventListener('click', () => {
            store.removePlanDayEntry(planId, dayIso, btn.dataset.id);
            onDone();
            renderModal();
          });
        });

        bodyEl.querySelector('#day-set-rest')?.addEventListener('click', () => {
          store.setPlanDayRest(planId, dayIso, '');
          showToast(`${dayName} impostato come riposo`);
          onDone();
          renderModal();
        });

        footerEl.querySelector('#close-day-modal').addEventListener('click', () => {
          close();
        });
      }
    });
  };

  renderModal();
}

export function openLogActivityModal(activityName, defaultNotes = '', onSaved = null) {
  openModal({
    title: `Registra: ${activityName}`,
    bodyHtml: `
      <div class="form-group">
        <label class="form-label" for="act-log-name">Attività</label>
        <input id="act-log-name" class="input" type="text" value="${escHtml(activityName)}" />
      </div>
      <div class="form-group">
        <label class="form-label" for="act-log-dur">Durata (minuti)</label>
        <input id="act-log-dur" class="input tabular" type="number" min="1" max="600" value="45" />
      </div>
      <div class="form-group" style="margin-bottom:0">
        <label class="form-label" for="act-log-notes">Note / Sensazioni (opzionale)</label>
        <textarea id="act-log-notes" class="textarea" placeholder="Es. Ritmo costante, 7 km...">${escHtml(defaultNotes)}</textarea>
      </div>
    `,
    footerHtml: `<button id="act-log-save" class="btn btn-primary btn-block">✓ Segna come completata</button>`,
    onMount: ({ bodyEl, footerEl, close }) => {
      footerEl.querySelector('#act-log-save').addEventListener('click', () => {
        const name = bodyEl.querySelector('#act-log-name').value.trim() || activityName;
        const durationMin = Math.max(1, parseInt(bodyEl.querySelector('#act-log-dur').value, 10) || 30);
        const notes = bodyEl.querySelector('#act-log-notes').value.trim();
        store.logActivitySession({ name, durationMin, notes });
        showToast(`"${name}" registrata nello storico!`);
        close();
        if (onSaved) onSaved();
      });
    }
  });
}
