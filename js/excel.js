/* =========================================================
   Offline-First Excel (.xlsx), CSV, and JSON Engine
   - Zero CDN dependencies (works 100% offline as PWA)
   - Generates genuine multi-sheet OpenXML .xlsx workbooks
   - Parses real .xlsx files (Deflate via DecompressionStream + Store)
   - Parses Italian/International CSV (;, ,, \t) and JSON backups
   ========================================================= */

import { store } from './store.js';
import { DAYS_IT, uid, normalizeName, toDateKey } from './utils.js';

/* ---------- Low-level CRC32 & Stored-ZIP Writer (for .xlsx export) ---------- */
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function buildZip(files) {
  const enc = new TextEncoder();
  const localChunks = [];
  const centralChunks = [];
  let offset = 0;

  for (const f of files) {
    const nameBytes = enc.encode(f.name);
    const dataBytes = typeof f.content === 'string' ? enc.encode(f.content) : f.content;
    const crc = crc32(dataBytes);

    const lh = new ArrayBuffer(30 + nameBytes.length);
    const lv = new DataView(lh);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true); // UTF-8
    lv.setUint16(8, 0, true); // stored
    lv.setUint16(10, 0, true);
    lv.setUint16(12, 0, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, dataBytes.length, true);
    lv.setUint32(22, dataBytes.length, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    new Uint8Array(lh, 30).set(nameBytes);

    localChunks.push(new Uint8Array(lh), dataBytes);

    const ch = new ArrayBuffer(46 + nameBytes.length);
    const cv = new DataView(ch);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, 0, true);
    cv.setUint16(14, 0, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, dataBytes.length, true);
    cv.setUint32(24, dataBytes.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    new Uint8Array(ch, 46).set(nameBytes);
    centralChunks.push(new Uint8Array(ch));

    offset += lh.byteLength + dataBytes.length;
  }

  const centralSize = centralChunks.reduce((s, c) => s + c.byteLength, 0);
  const eocd = new ArrayBuffer(22);
  const ev = new DataView(eocd);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  return new Blob([...localChunks, ...centralChunks, new Uint8Array(eocd)], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  });
}

function xmlEsc(v) {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function colLetter(idx) {
  let s = '';
  let n = idx + 1;
  while (n > 0) {
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

function buildSheetXml(rows) {
  const rowXml = rows.map((row, rIdx) => {
    const cells = row.map((val, cIdx) => {
      const ref = `${colLetter(cIdx)}${rIdx + 1}`;
      if (typeof val === 'number' && Number.isFinite(val)) {
        return `<c r="${ref}"><v>${val}</v></c>`;
      }
      return `<c r="${ref}" t="inlineStr"><is><t>${xmlEsc(val)}</t></is></c>`;
    }).join('');
    return `<row r="${rIdx + 1}">${cells}</row>`;
  }).join('');
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rowXml}</sheetData></worksheet>`;
}

export function createXlsxBlob(sheets) {
  const files = [
    {
      name: '[Content_Types].xml',
      content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  ${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}
</Types>`
    },
    {
      name: '_rels/.rels',
      content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`
    },
    {
      name: 'xl/workbook.xml',
      content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    ${sheets.map((s, i) => `<sheet name="${xmlEsc(s.name.slice(0, 31))}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}
  </sheets>
</workbook>`
    },
    {
      name: 'xl/_rels/workbook.xml.rels',
      content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  ${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}
</Relationships>`
    }
  ];

  sheets.forEach((s, i) => {
    files.push({ name: `xl/worksheets/sheet${i + 1}.xml`, content: buildSheetXml(s.rows) });
  });

  return buildZip(files);
}

/* ---------- Export Functions ---------- */
function triggerDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    a.remove();
    URL.revokeObjectURL(url);
  }, 500);
}

export function exportToExcel() {
  const historyRows = [['Data', 'Scheda', 'Esercizio', 'Serie', 'Carico', 'Ripetizioni', 'Stato', 'RPE', 'Commento', 'Durata_Min', 'Note_Sessione']];
  for (const s of store.getHistory()) {
    const durMin = Math.round((s.durationSec || 0) / 60);
    for (const ex of s.exercises || []) {
      for (const st of ex.sets || []) {
        historyRows.push([
          s.date || toDateKey(new Date(s.startedAt)),
          s.routineName,
          ex.exerciseName,
          st.setNumber,
          Number(st.weight) || 0,
          Number(st.reps) || 0,
          st.status === 'completed' ? 'Completata' : (st.status === 'skipped' ? 'Saltata' : 'Non eseguita'),
          ex.rpe || '',
          ex.comment || '',
          durMin,
          s.generalComment || ''
        ]);
      }
    }
  }

  const routineRows = [['Scheda', 'Esercizio', 'Serie', 'Ripetizioni', 'Carico', 'Recupero_Sec', 'Gruppo', 'Tecnica', 'Modalita', 'Note']];
  for (const rt of store.getRoutines()) {
    for (const it of rt.items || []) {
      routineRows.push([
        rt.name,
        it.exerciseName,
        Number(it.sets) || 3,
        it.reps || '8-10',
        Number(it.targetWeight) || 0,
        Number(it.restSec) || 90,
        it.groupId || '',
        it.technique || '',
        it.mode || 'weight_reps',
        it.notes || ''
      ]);
    }
  }

  const exerciseRows = [['Esercizio', 'Muscolo_Principale', 'Muscoli_Secondari', 'Tipologia', 'Modalita', 'Note']];
  for (const ex of store.getExercises()) {
    exerciseRows.push([
      ex.name,
      ex.primaryMuscle,
      (ex.secondaryMuscles || []).join(', '),
      ex.equipment,
      ex.mode,
      ex.notes || ''
    ]);
  }

  const planRows = [['Piano', 'Giorno', 'Tipo', 'Scheda_O_Attivita', 'Note']];
  for (const p of store.getWeeklyPlans()) {
    for (const d of DAYS_IT) {
      const dayObj = store.getPlanDay(p, d.id);
      if (!dayObj.entries.length) {
        planRows.push([p.name, d.name, 'rest', 'Riposo', dayObj.notes || '']);
      } else {
        for (const e of dayObj.entries) {
          const rt = e.type === 'routine' ? store.getRoutineById(e.routineId) : null;
          planRows.push([
            p.name,
            d.name,
            e.type,
            rt ? rt.name : (e.activityName || 'Attività libera'),
            e.notes || ''
          ]);
        }
      }
    }
  }

  const blob = createXlsxBlob([
    { name: 'Storico', rows: historyRows },
    { name: 'Schede', rows: routineRows },
    { name: 'Esercizi', rows: exerciseRows },
    { name: 'Programmazione', rows: planRows }
  ]);
  triggerDownload(blob, `IronLog_Allenamenti_${toDateKey()}.xlsx`);
}

export function exportSampleTemplateXlsx() {
  const schede = [
    ['Scheda', 'Esercizio', 'Serie', 'Ripetizioni', 'Carico', 'Recupero_Sec', 'Gruppo', 'Tecnica', 'Note'],
    ['Petto e Bicipiti', 'Panca piana bilanciere', 4, '8-10', 70, 120, '', '', 'Fermo al petto'],
    ['Petto e Bicipiti', 'Croci ai cavi alti', 3, '12', 15, 75, 'A', 'Superset', ''],
    ['Petto e Bicipiti', 'Curl bilanciere EZ', 3, '10', 32.5, 90, 'A', 'Superset', '']
  ];
  const storico = [
    ['Data', 'Scheda', 'Esercizio', 'Serie', 'Carico', 'Ripetizioni', 'Stato', 'RPE', 'Commento'],
    [toDateKey(), 'Petto e Bicipiti', 'Panca piana bilanciere', 1, 70, 9, 'Completata', 8, 'Ottima tecnica'],
    [toDateKey(), 'Petto e Bicipiti', 'Panca piana bilanciere', 2, 70, 8, 'Completata', 8, '']
  ];
  const blob = createXlsxBlob([
    { name: 'Schede', rows: schede },
    { name: 'Storico', rows: storico }
  ]);
  triggerDownload(blob, 'IronLog_Modello_Excel.xlsx');
}

export function exportToCSV() {
  const escCsv = (v) => {
    const s = String(v ?? '');
    return /[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = ['Data;Scheda;Esercizio;Serie;Carico;Ripetizioni;Stato;RPE;Commento'];
  for (const s of store.getHistory()) {
    for (const ex of s.exercises || []) {
      for (const st of ex.sets || []) {
        lines.push([
          s.date || toDateKey(new Date(s.startedAt)),
          s.routineName,
          ex.exerciseName,
          st.setNumber,
          st.weight,
          st.reps,
          st.status === 'completed' ? 'Completata' : (st.status === 'skipped' ? 'Saltata' : 'Non eseguita'),
          ex.rpe || '',
          ex.comment || ''
        ].map(escCsv).join(';'));
      }
    }
  }
  const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
  triggerDownload(blob, `IronLog_Storico_${toDateKey()}.csv`);
}

export function exportToJSON() {
  const blob = new Blob([store.exportFullJSON()], { type: 'application/json' });
  triggerDownload(blob, `IronLog_Backup_${toDateKey()}.json`);
}

/* ---------- Pure-JS ZIP + XLSX Reader (Deflate via DecompressionStream) ---------- */
async function inflateRaw(bytes) {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('Questo browser non supporta la decompressione nativa .xlsx. Esporta il file Excel come CSV e riprova.');
  }
  const ds = new DecompressionStream('deflate-raw');
  const stream = new Blob([bytes]).stream().pipeThrough(ds);
  const buf = await new Response(stream).arrayBuffer();
  return new Uint8Array(buf);
}

async function readZipEntries(arrayBuffer) {
  const bytes = new Uint8Array(arrayBuffer);
  const view = new DataView(arrayBuffer);
  const dec = new TextDecoder('utf-8');
  const entries = new Map();

  // Locate EOCD signature 0x06054b50 from end
  let eocdOffset = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65558); i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) throw new Error('File .xlsx non valido (archivio ZIP non trovato).');

  const cdCount = view.getUint16(eocdOffset + 10, true);
  let cdOffset = view.getUint32(eocdOffset + 16, true);

  for (let i = 0; i < cdCount; i++) {
    if (view.getUint32(cdOffset, true) !== 0x02014b50) break;
    const method = view.getUint16(cdOffset + 10, true);
    const compSize = view.getUint32(cdOffset + 20, true);
    const nameLen = view.getUint16(cdOffset + 28, true);
    const extraLen = view.getUint16(cdOffset + 30, true);
    const commentLen = view.getUint16(cdOffset + 32, true);
    const localHeaderOffset = view.getUint32(cdOffset + 42, true);
    const name = dec.decode(bytes.subarray(cdOffset + 46, cdOffset + 46 + nameLen));

    const lNameLen = view.getUint16(localHeaderOffset + 26, true);
    const lExtraLen = view.getUint16(localHeaderOffset + 28, true);
    const dataStart = localHeaderOffset + 30 + lNameLen + lExtraLen;
    const compData = bytes.subarray(dataStart, dataStart + compSize);

    let outBytes;
    if (method === 0) {
      outBytes = compData;
    } else if (method === 8) {
      outBytes = await inflateRaw(compData);
    }
    if (outBytes) {
      entries.set(name, dec.decode(outBytes));
    }
    cdOffset += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

function colRefToIndex(ref) {
  const letters = String(ref || '').replace(/\d+/g, '').toUpperCase();
  let n = 0;
  for (let i = 0; i < letters.length; i++) {
    n = n * 26 + (letters.charCodeAt(i) - 64);
  }
  return Math.max(0, n - 1);
}

async function parseXlsxFile(file) {
  const buf = await file.arrayBuffer();
  const entries = await readZipEntries(buf);
  const parser = new DOMParser();

  // Shared strings
  const sharedStrings = [];
  if (entries.has('xl/sharedStrings.xml')) {
    const ssDoc = parser.parseFromString(entries.get('xl/sharedStrings.xml'), 'application/xml');
    ssDoc.querySelectorAll('si').forEach((si) => {
      const texts = [...si.querySelectorAll('t')].map((t) => t.textContent || '');
      sharedStrings.push(texts.join(''));
    });
  }

  // Workbook sheet names & paths
  const sheets = [];
  const wbXml = entries.get('xl/workbook.xml');
  const relXml = entries.get('xl/_rels/workbook.xml.rels');
  const relMap = new Map();
  if (relXml) {
    const rDoc = parser.parseFromString(relXml, 'application/xml');
    rDoc.querySelectorAll('Relationship').forEach((r) => {
      relMap.set(r.getAttribute('Id'), r.getAttribute('Target'));
    });
  }

  if (wbXml) {
    const wbDoc = parser.parseFromString(wbXml, 'application/xml');
    wbDoc.querySelectorAll('sheet').forEach((sNode) => {
      const name = sNode.getAttribute('name') || 'Foglio';
      const rId = sNode.getAttribute('r:id') || sNode.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id');
      const target = relMap.get(rId) || '';
      const path = target.startsWith('xl/') ? target : `xl/${target.replace(/^\/+/, '')}`;
      const xml = entries.get(path);
      if (!xml) return;

      const sDoc = parser.parseFromString(xml, 'application/xml');
      const rows = [];
      sDoc.querySelectorAll('sheetData > row').forEach((rowNode) => {
        const rowArr = [];
        rowNode.querySelectorAll('c').forEach((cNode) => {
          const ref = cNode.getAttribute('r');
          const cIdx = ref ? colRefToIndex(ref) : rowArr.length;
          const type = cNode.getAttribute('t');
          let val = '';
          if (type === 's') {
            const idx = parseInt(cNode.querySelector('v')?.textContent || '0', 10);
            val = sharedStrings[idx] ?? '';
          } else if (type === 'inlineStr') {
            val = [...cNode.querySelectorAll('t')].map((t) => t.textContent || '').join('');
          } else {
            val = cNode.querySelector('v')?.textContent ?? '';
          }
          rowArr[cIdx] = val;
        });
        if (rowArr.some((v) => String(v || '').trim() !== '')) {
          rows.push(rowArr.map((v) => (v === undefined ? '' : String(v))));
        }
      });
      sheets.push({ name, rows });
    });
  }

  return sheets;
}

/* ---------- CSV Parser (auto-detects ; , \t) ---------- */
function parseCsvText(text) {
  const clean = text.replace(/^\uFEFF/, '').trim();
  if (!clean) return [];
  const firstLine = clean.split(/\r?\n/)[0] || '';
  const counts = {
    ';': (firstLine.match(/;/g) || []).length,
    ',': (firstLine.match(/,/g) || []).length,
    '\t': (firstLine.match(/\t/g) || []).length
  };
  const sep = Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0];

  const rows = [];
  let row = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (inQuotes) {
      if (ch === '"' && clean[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === sep) {
      row.push(cell.trim());
      cell = '';
    } else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && clean[i + 1] === '\n') i++;
      row.push(cell.trim());
      if (row.some((v) => v !== '')) rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  row.push(cell.trim());
  if (row.some((v) => v !== '')) rows.push(row);
  return rows;
}

/* ---------- Smart Tabular -> IronLog Domain Mapper ---------- */
function excelSerialToIsoDate(val) {
  const s = String(val || '').trim();
  if (!s) return toDateKey();
  // Excel numeric date serial (e.g. 46000)
  if (/^\d{5}(\.\d+)?$/.test(s)) {
    const serial = parseFloat(s);
    const ms = Math.round((serial - 25569) * 86400 * 1000);
    return toDateKey(new Date(ms));
  }
  // DD/MM/YYYY or DD-MM-YYYY
  const dmy = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})$/);
  if (dmy) {
    const y = dmy[3].length === 2 ? `20${dmy[3]}` : dmy[3];
    return `${y}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
  }
  // YYYY-MM-DD
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const dt = new Date(s);
  return Number.isNaN(dt.getTime()) ? toDateKey() : toDateKey(dt);
}

function mapSheetsToBundle(sheets) {
  const exercisesMap = new Map();
  const routinesMap = new Map();
  const historyMap = new Map();

  const ensureEx = (name, meta = {}) => {
    const clean = String(name || '').trim();
    if (!clean) return null;
    const key = normalizeName(clean);
    if (!exercisesMap.has(key)) {
      exercisesMap.set(key, {
        id: uid('ex'),
        name: clean,
        primaryMuscle: meta.primaryMuscle || 'Petto',
        secondaryMuscles: meta.secondaryMuscles || [],
        equipment: meta.equipment || 'Bilanciere',
        mode: meta.mode || 'weight_reps',
        notes: meta.notes || '',
        createdAt: new Date().toISOString()
      });
    }
    return exercisesMap.get(key);
  };

  for (const sheet of sheets) {
    if (!sheet.rows || sheet.rows.length < 2) continue;
    const headers = sheet.rows[0].map((h) => normalizeName(h));
    const col = (...aliases) => headers.findIndex((h) => aliases.some((a) => h === a || h.includes(a)));

    const idxDate = col('data', 'date', 'giorno');
    const idxRoutine = col('scheda', 'routine', 'allenamento', 'workout', 'split');
    const idxExercise = col('esercizio', 'exercise', 'nome');
    const idxSets = col('serie', 'set');
    const idxReps = col('ripetizioni', 'reps', 'rip');
    const idxWeight = col('carico', 'peso', 'kg', 'weight');
    const idxRest = col('recupero', 'rest');
    const idxStatus = col('stato', 'status');
    const idxRpe = col('rpe', 'difficolta');
    const idxComment = col('commento', 'note', 'comment');
    const idxGroup = col('gruppo', 'superset', 'group');
    const idxTech = col('tecnica', 'technique');
    const idxMuscle = col('muscolo', 'muscle');
    const idxEquip = col('tipologia', 'attrezzo', 'equipment');

    if (idxExercise === -1) continue;

    const sheetNameNorm = normalizeName(sheet.name);
    const isExerciseCatalog = sheetNameNorm.includes('eserciz') && idxSets === -1 && idxDate === -1;
    const isHistorySheet = sheetNameNorm.includes('storic') || idxDate !== -1;

    for (let r = 1; r < sheet.rows.length; r++) {
      const row = sheet.rows[r];
      const exName = (row[idxExercise] || '').trim();
      if (!exName) continue;

      if (isExerciseCatalog) {
        ensureEx(exName, {
          primaryMuscle: idxMuscle !== -1 ? (row[idxMuscle] || 'Petto') : 'Petto',
          equipment: idxEquip !== -1 ? (row[idxEquip] || 'Bilanciere') : 'Bilanciere',
          notes: idxComment !== -1 ? (row[idxComment] || '') : ''
        });
        continue;
      }

      const exObj = ensureEx(exName);
      const routineName = (idxRoutine !== -1 && row[idxRoutine]?.trim()) ? row[idxRoutine].trim() : 'Scheda importata';
      const weightVal = idxWeight !== -1 ? (parseFloat(String(row[idxWeight]).replace(',', '.')) || 0) : 0;
      const repsRaw = idxReps !== -1 ? String(row[idxReps] || '').trim() : '8-10';
      const restVal = idxRest !== -1 ? (parseInt(row[idxRest], 10) || 90) : 90;
      const commentVal = idxComment !== -1 ? String(row[idxComment] || '').trim() : '';

      if (isHistorySheet) {
        const dateKey = idxDate !== -1 ? excelSerialToIsoDate(row[idxDate]) : toDateKey();
        const sessKey = `${dateKey}__${normalizeName(routineName)}`;
        if (!historyMap.has(sessKey)) {
          const dt = new Date(`${dateKey}T18:00:00`);
          historyMap.set(sessKey, {
            id: uid('hist'),
            date: dateKey,
            startedAt: Number.isNaN(dt.getTime()) ? new Date().toISOString() : dt.toISOString(),
            endedAt: Number.isNaN(dt.getTime()) ? new Date().toISOString() : new Date(dt.getTime() + 50 * 60000).toISOString(),
            durationSec: 50 * 60,
            routineId: null,
            routineName,
            isFreeWorkout: false,
            generalComment: '',
            exercises: []
          });
        }
        const sess = historyMap.get(sessKey);
        let sessEx = sess.exercises.find((e) => normalizeName(e.exerciseName) === normalizeName(exName));
        if (!sessEx) {
          sessEx = {
            id: uid('wex'),
            exerciseId: exObj.id,
            exerciseName: exObj.name,
            mode: exObj.mode,
            restSec: restVal,
            technique: idxTech !== -1 ? (row[idxTech] || '') : '',
            groupId: idxGroup !== -1 ? (row[idxGroup] || '').toUpperCase() : '',
            skipped: false,
            rpe: idxRpe !== -1 && row[idxRpe] ? (parseInt(row[idxRpe], 10) || null) : null,
            comment: commentVal,
            sets: []
          };
          sess.exercises.push(sessEx);
        } else if (commentVal && !sessEx.comment) {
          sessEx.comment = commentVal;
        }
        const statusRaw = idxStatus !== -1 ? normalizeName(row[idxStatus]) : 'completata';
        const status = statusRaw.includes('salt') || statusRaw.includes('skip')
          ? 'skipped'
          : (statusRaw.includes('non') || statusRaw.includes('pend') ? 'pending' : 'completed');

        sessEx.sets.push({
          setNumber: sessEx.sets.length + 1,
          targetWeight: weightVal,
          targetReps: repsRaw || '8',
          weight: weightVal,
          reps: parseInt(repsRaw, 10) || 0,
          status
        });
      } else {
        const rKey = normalizeName(routineName);
        if (!routinesMap.has(rKey)) {
          routinesMap.set(rKey, {
            id: uid('rt'),
            name: routineName,
            description: 'Importata da Excel',
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
            items: []
          });
        }
        routinesMap.get(rKey).items.push({
          id: uid('ri'),
          exerciseId: exObj.id,
          exerciseName: exObj.name,
          mode: exObj.mode,
          sets: idxSets !== -1 ? (parseInt(row[idxSets], 10) || 3) : 3,
          reps: repsRaw || '8-10',
          targetWeight: weightVal,
          restSec: restVal,
          groupId: idxGroup !== -1 ? (row[idxGroup] || '').toUpperCase() : '',
          technique: idxTech !== -1 ? (row[idxTech] || '') : '',
          notes: commentVal
        });
      }
    }
  }

  return {
    exercises: [...exercisesMap.values()],
    routines: [...routinesMap.values()],
    weeklyPlans: [],
    history: [...historyMap.values()]
  };
}

/** Map a single sheet using user-selected manual column indices */
export function mapSheetWithManualColumns(sheet, { targetType = 'history', colMap = {} }) {
  if (!sheet || !sheet.rows || sheet.rows.length < 2) {
    return { exercises: [], routines: [], weeklyPlans: [], history: [] };
  }
  // Build a synthetic normalized sheet with canonical headers so mapSheetsToBundle reuses 100% logic
  const canonicalHeaders = ['Data', 'Scheda', 'Esercizio', 'Serie', 'Ripetizioni', 'Carico', 'Recupero_Sec', 'Stato', 'RPE', 'Commento', 'Gruppo'];
  const keys = ['date', 'routine', 'exercise', 'sets', 'reps', 'weight', 'rest', 'status', 'rpe', 'comment', 'group'];
  const outRows = [canonicalHeaders];

  for (let r = 1; r < sheet.rows.length; r++) {
    const src = sheet.rows[r];
    const rowOut = keys.map((k) => {
      const idx = colMap[k];
      return (idx !== undefined && idx !== '' && Number(idx) >= 0) ? (src[Number(idx)] ?? '') : '';
    });
    if (rowOut[2] && String(rowOut[2]).trim() !== '') {
      outRows.push(rowOut);
    }
  }
  const sheetName = targetType === 'history' ? 'Storico' : 'Schede';
  return mapSheetsToBundle([{ name: sheetName, rows: outRows }]);
}

/** Main entry point for importing .xlsx, .csv, or .json files */
export async function parseImportFile(file) {
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.json')) {
    const text = await file.text();
    const parsed = JSON.parse(text);
    if (!parsed || typeof parsed !== 'object') throw new Error('File JSON non valido.');
    return {
      sourceType: 'JSON Backup',
      rawSheets: [],
      exercises: Array.isArray(parsed.exercises) ? parsed.exercises : [],
      routines: Array.isArray(parsed.routines) ? parsed.routines : [],
      weeklyPlans: Array.isArray(parsed.weeklyPlans) ? parsed.weeklyPlans : [],
      history: Array.isArray(parsed.history) ? parsed.history : [],
      settings: parsed.settings || null
    };
  }
  if (lower.endsWith('.csv') || lower.endsWith('.txt')) {
    const text = await file.text();
    const rows = parseCsvText(text);
    const rawSheets = [{ name: file.name, rows }];
    const bundle = mapSheetsToBundle(rawSheets);
    return { sourceType: 'CSV', rawSheets, ...bundle };
  }
  if (lower.endsWith('.xlsx')) {
    const rawSheets = await parseXlsxFile(file);
    const bundle = mapSheetsToBundle(rawSheets);
    return { sourceType: `Excel (${rawSheets.length} fogli)`, rawSheets, ...bundle };
  }
  throw new Error('Formato non supportato. Carica un file .xlsx, .csv oppure .json.');
}
