/* =========================================================
   Zero-Dependency Mobile SVG Line & Area Chart Engine
   High-DPI, dark theme, interactive tap inspection, 100% offline.
   ========================================================= */

import { escHtml, formatNumber } from './utils.js';

/**
 * Renders a responsive SVG line/area chart into containerEl.
 * points: [{ label: '4 dic', value: 70, detail: '70 kg × 9' }, ...]
 */
export function renderLineChart(containerEl, {
  points = [],
  unit = '',
  color = '#10B981',
  emptyText = 'Servono almeno 1 sessione con dati per visualizzare il grafico.'
}) {
  if (!points.length) {
    containerEl.innerHTML = `<div class="xs muted" style="padding:18px 8px;text-align:center">${escHtml(emptyText)}</div>`;
    return;
  }

  const width = 340;
  const height = 165;
  const padL = 42;
  const padR = 16;
  const padT = 16;
  const padB = 28;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const vals = points.map((p) => Number(p.value) || 0);
  let minV = Math.min(...vals);
  let maxV = Math.max(...vals);
  if (minV === maxV) {
    minV = Math.max(0, minV - (minV === 0 ? 0 : Math.max(2, minV * 0.15)));
    maxV = maxV + Math.max(2, maxV * 0.15 || 10);
  } else {
    const pad = (maxV - minV) * 0.15;
    minV = Math.max(0, minV - pad);
    maxV = maxV + pad;
  }

  const xFor = (i) => (points.length === 1 ? padL + plotW / 2 : padL + (i / (points.length - 1)) * plotW);
  const yFor = (v) => padT + plotH - ((v - minV) / (maxV - minV)) * plotH;

  const coords = points.map((p, i) => ({ x: xFor(i), y: yFor(Number(p.value) || 0), ...p }));
  const polyPoints = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ');
  const areaPath = coords.length > 1
    ? `M ${coords[0].x.toFixed(1)},${(padT + plotH).toFixed(1)} L ${coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' L ')} L ${coords[coords.length - 1].x.toFixed(1)},${(padT + plotH).toFixed(1)} Z`
    : '';

  const gradId = `cg_${Math.random().toString(36).slice(2, 8)}`;
  const yTicks = [minV, (minV + maxV) / 2, maxV];

  // Show at most 4 X labels so mobile never crowds
  const labelIndices = new Set([0, points.length - 1]);
  if (points.length >= 3) labelIndices.add(Math.floor(points.length / 2));

  const last = coords[coords.length - 1];

  containerEl.innerHTML = `
    <div class="chart-canvas-wrap">
      <svg class="chart-svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="Grafico andamento">
        <defs>
          <linearGradient id="${gradId}" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="${color}" stop-opacity="0.35" />
            <stop offset="100%" stop-color="${color}" stop-opacity="0.02" />
          </linearGradient>
        </defs>

        <!-- Horizontal grid lines + Y labels -->
        ${yTicks.map((tv) => {
          const y = yFor(tv);
          return `
            <line x1="${padL}" y1="${y.toFixed(1)}" x2="${width - padR}" y2="${y.toFixed(1)}" stroke="rgba(255,255,255,0.08)" stroke-dasharray="3 3" />
            <text x="${padL - 6}" y="${(y + 4).toFixed(1)}" text-anchor="end" fill="#94A3B8" font-size="10" font-weight="600">${formatNumber(tv, 0)}</text>
          `;
        }).join('')}

        <!-- Area fill -->
        ${areaPath ? `<path d="${areaPath}" fill="url(#${gradId})" />` : ''}

        <!-- Line -->
        ${coords.length > 1 ? `<polyline fill="none" stroke="${color}" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" points="${polyPoints}" />` : ''}

        <!-- Data points (tappable) -->
        ${coords.map((c, idx) => `
          <g class="chart-pt" data-idx="${idx}" style="cursor:pointer">
            <circle cx="${c.x.toFixed(1)}" cy="${c.y.toFixed(1)}" r="12" fill="transparent" />
            <circle cx="${c.x.toFixed(1)}" cy="${c.y.toFixed(1)}" r="4.5" fill="#0B0E14" stroke="${color}" stroke-width="2.5" />
          </g>
        `).join('')}

        <!-- X labels -->
        ${coords.map((c, idx) => labelIndices.has(idx) ? `
          <text x="${c.x.toFixed(1)}" y="${height - 6}" text-anchor="middle" fill="#94A3B8" font-size="10" font-weight="600">${escHtml(c.label)}</text>
        ` : '').join('')}
      </svg>
    </div>
    <div class="chart-tooltip">
      <span class="muted" id="tt-lbl">${escHtml(last.label)}${last.detail ? ` • ${escHtml(last.detail)}` : ''}</span>
      <strong class="tabular" id="tt-val" style="color:${color}">${formatNumber(last.value, 1)}${unit ? ` ${escHtml(unit)}` : ''}</strong>
    </div>
  `;

  const ttLbl = containerEl.querySelector('#tt-lbl');
  const ttVal = containerEl.querySelector('#tt-val');
  containerEl.querySelectorAll('.chart-pt').forEach((pt) => {
    pt.addEventListener('click', () => {
      const c = coords[Number(pt.dataset.idx)];
      if (!c) return;
      ttLbl.textContent = `${c.label}${c.detail ? ` • ${c.detail}` : ''}`;
      ttVal.textContent = `${formatNumber(c.value, 1)}${unit ? ` ${unit}` : ''}`;
    });
  });
}
