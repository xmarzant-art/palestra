/* =========================================================
   Import / Export Excel, CSV & Backup Modal (Section 11)
   Never overwrites existing data without explicit confirmation.
   ========================================================= */

import { store } from '../store.js';
import {
  exportToExcel,
  exportToCSV,
  exportToJSON,
  exportSampleTemplateXlsx,
  parseImportFile,
  mapSheetWithManualColumns
} from '../excel.js';
import { escHtml, openModal, confirmDialog, showToast } from '../utils.js';

export function openDataModal(app) {
  let pendingBundle = null;

  openModal({
    title: 'Excel, Importazione & Backup',
    bodyHtml: `
      <div class="stack">
        <!-- Export Section -->
        <section class="card card-compact">
          <span class="eyebrow primary">Esporta copia di sicurezza</span>
          <p class="xs muted" style="margin:4px 0 10px">Scarica schede, esercizi, programmazione e storico completo sul tuo dispositivo.</p>
          <div class="stack-sm">
            <button id="exp-xlsx" class="btn btn-primary btn-block">⬇ Esporta Excel (.xlsx)</button>
            <div class="btn-row">
              <button id="exp-csv" class="btn btn-secondary btn-sm">⬇ Esporta CSV</button>
              <button id="exp-json" class="btn btn-secondary btn-sm">⬇ Backup JSON</button>
            </div>
          </div>
        </section>

        <!-- Import Section -->
        <section class="card card-compact">
          <span class="eyebrow amber">Importa da Excel / CSV / Backup</span>
          <p class="xs muted" style="margin:4px 0 10px">
            Supporta <strong>.xlsx</strong>, <strong>.csv</strong> (colonne: Data, Scheda, Esercizio, Serie, Carico, Ripetizioni, Commento) e <strong>.json</strong>. I dati attuali non vengono mai sovrascritti senza tua conferma.
          </p>

          <input id="imp-file-input" type="file" accept=".xlsx,.csv,.json,.txt" class="hidden" />
          <div class="btn-row">
            <button id="imp-choose-btn" class="btn btn-secondary">⬆ Scegli file</button>
            <button id="imp-template-btn" class="btn btn-ghost btn-sm">Modello .xlsx</button>
          </div>

          <div id="imp-preview" class="hidden" style="margin-top:12px;padding:12px;border-radius:12px;background:var(--bg-elevated);border:1px solid rgba(16,185,129,0.4)">
            <div id="imp-preview-summary" class="small"></div>
            <button id="imp-open-mapper" class="btn btn-secondary btn-sm btn-block hidden" style="margin-top:10px">⚙ Mappa colonne manualmente</button>
            <div id="imp-mapper-box" class="hidden" style="margin-top:10px;padding:10px;border-radius:10px;background:var(--surface);border:1px solid var(--border)"></div>
            <div class="divider"></div>
            <div class="stack-sm">
              <button id="imp-merge-btn" class="btn btn-primary btn-sm btn-block">Unisci ai dati esistenti (Consigliato)</button>
              <button id="imp-replace-btn" class="btn btn-danger btn-sm btn-block">Sostituisci tutti i dati esistenti...</button>
            </div>
          </div>
        </section>

        <!-- Storage & Reset Info -->
        <section class="card card-compact">
          <span class="eyebrow">Gestione archivio locale</span>
          <p class="xs muted" style="margin:4px 0 10px">
            Dati salvati localmente su questo dispositivo (IndexedDB + LocalStorage):
            <strong>${store.getExercises().length}</strong> esercizi,
            <strong>${store.getRoutines().length}</strong> schede,
            <strong>${store.getHistory().length}</strong> allenamenti.
          </p>
          <div class="btn-row">
            <button id="data-clear-empty" class="btn btn-secondary btn-sm">Inizia da zero</button>
            <button id="data-reset-demo" class="btn btn-ghost btn-sm">Ripristina demo</button>
          </div>
        </section>
      </div>
    `,
    onMount: ({ bodyEl, close }) => {
      const fileInput = bodyEl.querySelector('#imp-file-input');
      const previewEl = bodyEl.querySelector('#imp-preview');
      const previewSummary = bodyEl.querySelector('#imp-preview-summary');

      bodyEl.querySelector('#exp-xlsx').addEventListener('click', () => {
        exportToExcel();
        showToast('File Excel (.xlsx) scaricato!');
      });

      bodyEl.querySelector('#exp-csv').addEventListener('click', () => {
        exportToCSV();
        showToast('File CSV scaricato!');
      });

      bodyEl.querySelector('#exp-json').addEventListener('click', () => {
        exportToJSON();
        showToast('Backup JSON scaricato!');
      });

      bodyEl.querySelector('#imp-template-btn').addEventListener('click', () => {
        exportSampleTemplateXlsx();
        showToast('Modello Excel scaricato');
      });

      bodyEl.querySelector('#imp-choose-btn').addEventListener('click', () => {
        fileInput.click();
      });

      fileInput.addEventListener('change', async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        const mapperBtn = bodyEl.querySelector('#imp-open-mapper');
        const mapperBox = bodyEl.querySelector('#imp-mapper-box');
        mapperBox.classList.add('hidden');

        const renderPreviewBadges = (bundle, fname) => {
          previewSummary.innerHTML = `
            <strong style="color:var(--primary-bright)">File analizzato (${escHtml(bundle.sourceType)})</strong>
            <div class="xs muted" style="margin-top:4px">${escHtml(fname)}</div>
            <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px">
              <span class="badge">${bundle.exercises.length} esercizi</span>
              <span class="badge">${bundle.routines.length} schede</span>
              <span class="badge primary">${bundle.history.length} allenamenti</span>
            </div>
          `;
        };

        try {
          pendingBundle = await parseImportFile(file);
          renderPreviewBadges(pendingBundle, file.name);
          previewEl.classList.remove('hidden');

          if (pendingBundle.rawSheets && pendingBundle.rawSheets.length > 0) {
            mapperBtn.classList.remove('hidden');
            mapperBtn.onclick = () => {
              mapperBox.classList.toggle('hidden');
              if (!mapperBox.classList.contains('hidden')) {
                const sheets = pendingBundle.rawSheets;
                let sIdx = 0;
                const renderMapperUI = () => {
                  const sh = sheets[sIdx];
                  const cols = sh?.rows?.[0] || [];
                  const fields = [
                    ['exercise', 'Esercizio *'],
                    ['routine', 'Scheda'],
                    ['date', 'Data'],
                    ['sets', 'Serie'],
                    ['weight', 'Carico (kg)'],
                    ['reps', 'Ripetizioni'],
                    ['rest', 'Recupero (s)'],
                    ['rpe', 'RPE'],
                    ['comment', 'Commento/Note'],
                    ['group', 'Gruppo Superset']
                  ];
                  mapperBox.innerHTML = `
                    <div class="form-row">
                      <div class="form-group">
                        <label class="form-label">Foglio</label>
                        <select id="mp-sheet" class="select" style="min-height:36px">
                          ${sheets.map((s, i) => `<option value="${i}" ${i === sIdx ? 'selected' : ''}>${escHtml(s.name)} (${s.rows.length} righe)</option>`).join('')}
                        </select>
                      </div>
                      <div class="form-group">
                        <label class="form-label">Importa come</label>
                        <select id="mp-type" class="select" style="min-height:36px">
                          <option value="history">Storico allenamenti</option>
                          <option value="routines">Schede di allenamento</option>
                        </select>
                      </div>
                    </div>
                    <div class="form-row">
                      ${fields.map(([k, lbl]) => `
                        <div class="form-group" style="margin-bottom:8px">
                          <label class="form-label">${lbl}</label>
                          <select class="select mp-col" data-k="${k}" style="min-height:34px;font-size:13px">
                            <option value="">— Ignora —</option>
                            ${cols.map((c, ci) => `<option value="${ci}">${escHtml(c || `Colonna ${ci + 1}`)}</option>`).join('')}
                          </select>
                        </div>
                      `).join('')}
                    </div>
                    <button id="mp-apply" class="btn btn-primary btn-sm btn-block">Applica mappatura colonne</button>
                  `;
                  mapperBox.querySelector('#mp-sheet').addEventListener('change', (ev) => {
                    sIdx = Number(ev.target.value);
                    renderMapperUI();
                  });
                  mapperBox.querySelector('#mp-apply').addEventListener('click', () => {
                    const colMap = {};
                    mapperBox.querySelectorAll('.mp-col').forEach((sel) => {
                      if (sel.value !== '') colMap[sel.dataset.k] = Number(sel.value);
                    });
                    if (colMap.exercise === undefined) {
                      showToast('Seleziona almeno la colonna Esercizio.', 'warning');
                      return;
                    }
                    const targetType = mapperBox.querySelector('#mp-type').value;
                    const mapped = mapSheetWithManualColumns(sheets[sIdx], { targetType, colMap });
                    pendingBundle = { ...pendingBundle, ...mapped, sourceType: 'Mappatura manuale' };
                    renderPreviewBadges(pendingBundle, file.name);
                    showToast('Mappatura applicata! Controlla l\'anteprima e conferma sotto.');
                  });
                };
                renderMapperUI();
              }
            };
          } else {
            mapperBtn.classList.add('hidden');
          }
        } catch (err) {
          pendingBundle = null;
          previewEl.classList.add('hidden');
          showToast(err.message || 'Errore nella lettura del file', 'error', 4000);
        }
        fileInput.value = '';
      });

      bodyEl.querySelector('#imp-merge-btn').addEventListener('click', () => {
        if (!pendingBundle) return;
        store.applyImport(pendingBundle, 'merge');
        showToast('Dati importati e uniti con successo!');
        close();
        app.render();
      });

      bodyEl.querySelector('#imp-replace-btn').addEventListener('click', async () => {
        if (!pendingBundle) return;
        const bundleCopy = pendingBundle;
        close();
        const ok = await confirmDialog({
          title: 'Conferma sovrascrittura totale',
          message: 'Attenzione: questa azione sostituirà TUTTE le schede, gli esercizi e lo storico attualmente salvati con il contenuto del file importato. Sei sicuro di voler continuare?',
          confirmLabel: 'Sì, sostituisci tutto',
          danger: true
        });
        if (ok) {
          store.applyImport(bundleCopy, 'replace');
          showToast('Database sostituito con i dati importati!');
          app.render();
        }
      });

      bodyEl.querySelector('#data-clear-empty').addEventListener('click', async () => {
        close();
        const ok = await confirmDialog({
          title: 'Svuota tutti i dati',
          message: 'Vuoi rimuovere tutti i dati demo e partire da un archivio completamente vuoto? (Esporta prima un backup se hai già registrato tuoi allenamenti.)',
          confirmLabel: 'Svuota tutto',
          danger: true
        });
        if (ok) {
          store.resetAllData(true);
          showToast('Archivio svuotato');
          app.navigate('dashboard');
        }
      });

      bodyEl.querySelector('#data-reset-demo').addEventListener('click', async () => {
        close();
        const ok = await confirmDialog({
          title: 'Ripristina dati di esempio',
          message: 'Vuoi ripristinare le schede e gli allenamenti dimostrativi iniziali? I dati correnti verranno sovrascritti.',
          confirmLabel: 'Ripristina demo',
          danger: true
        });
        if (ok) {
          store.resetAllData(false);
          showToast('Dati demo ripristinati');
          app.navigate('dashboard');
        }
      });
    }
  });
}
