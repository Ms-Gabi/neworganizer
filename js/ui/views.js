// Building blocks shared by several screens.

import { icon } from './icons.js';
import { esc, money, pct, bar } from './dom.js';
import { fmtMonth, fmtDateShort, addMonths, dateIn, thisMonth, getDiaCiclo } from '../core/dates.js';
import { TOTAL_BPS } from '../core/money.js';
import * as C from '../core/calc.js';
import { metaArt } from './forms.js';

// the mockup's category colors: sage, rose, peach, dusty rose, blush, mauve, tan
export const PALETA = ['#8E9E8C', '#D98A95', '#F2B48C', '#C9A1A7', '#EBC3C8', '#A9909A', '#D8B79A'];
export const OUTROS = '#CDBFBC';

export function monthPicker(mes, { act = 'mes' } = {}) {
  const next = addMonths(mes, 1);
  const canNext = next <= thisMonth();
  return `<div class="monthpick">
    <button class="icon-btn" data-act="${act}" data-mes="${addMonths(mes, -1)}" aria-label="Mês anterior">${icon('left')}</button>
    <div class="m">${esc(fmtMonth(mes, { cap: true }))}${getDiaCiclo() > 1 ? `<div class="small ink2" style="font-family:var(--sans)">${esc(fmtDateShort(dateIn(addMonths(mes, -1), getDiaCiclo())))} a ${esc(fmtDateShort(dateIn(mes, getDiaCiclo() - 1)))}</div>` : ''}</div>
    <button class="icon-btn" data-act="${act}" data-mes="${next}" aria-label="Próximo mês" ${canNext ? '' : 'disabled style="opacity:.3"'}>${icon('right')}</button>
  </div>`;
}

// Canva illustrations (assets/art/cat), one per icon name; the line icon stays as the fallback.
export const CAT_ART = new Set(['alert', 'bag', 'bolt', 'book', 'bus', 'cap', 'car', 'card', 'cart', 'coffee', 'dots', 'dumbbell', 'eye', 'fork', 'fuel', 'gift', 'heart', 'home', 'lock', 'parking', 'paw', 'phone', 'pill', 'plane', 'play', 'pulse', 'receipt', 'shirt', 'sofa', 'sparkle', 'star', 'ticket', 'wifi', 'wrench']);
export function catIcon(c) {
  const k = c?.icone || 'dots';
  return CAT_ART.has(k) ? `<img class="cat-art" src="assets/art/cat/${k}.png" alt="">` : icon(k);
}

// A stable soft color per category, for the icon circles in lists.
export function tone(key) {
  let h = 0;
  for (const ch of String(key || '')) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return `ic-c${h % 4}`;
}

// Top categories plus "Outros", as slices with a color each.
export function slices(porCat, cm, { max = 6, outros = 'Outros' } = {}) {
  const arr = [...porCat.entries()].filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
  const total = arr.reduce((a, [, v]) => a + v, 0);
  const top = arr.slice(0, max).map(([catId, v], i) => ({ catId, nome: cm.get(catId)?.nome || 'Sem categoria', valor: v, cor: PALETA[i % PALETA.length] }));
  const resto = arr.slice(max).reduce((a, [, v]) => a + v, 0);
  if (resto > 0) top.push({ catId: null, nome: outros, valor: resto, cor: OUTROS });
  return top.map(s => ({ ...s, pct: total ? Math.round((s.valor * TOTAL_BPS) / total) : 0 }));
}

export function donut(sl, centro, sub) {
  const R = 15.915; // circumference 100
  const total = sl.reduce((a, s) => a + s.valor, 0);
  let off = 0;
  const gap = sl.length > 1 ? 0.8 : 0;
  const arcs = total ? sl.map(s => {
    const len = (s.valor / total) * 100;
    const out = `<circle r="${R}" cx="21" cy="21" fill="none" stroke="${s.cor}" stroke-width="6.5" stroke-dasharray="${Math.max(0, len - gap).toFixed(3)} ${(100 - Math.max(0, len - gap)).toFixed(3)}" stroke-dashoffset="${(-off).toFixed(3)}"/>`;
    off += len;
    return out;
  }).join('') : `<circle r="${R}" cx="21" cy="21" fill="none" stroke="var(--track)" stroke-width="6.5"/>`;
  return `<div class="donut"><svg viewBox="0 0 42 42" aria-hidden="true">${arcs}</svg><div class="c"><b>${centro}</b><span>${esc(sub)}</span></div></div>`;
}

export function legend(sl) {
  return `<div class="legend-list">${sl.map(s => `<div><i style="background:${s.cor}"></i><span>${esc(s.nome)}</span><b class="num small">${pct(s.pct)}</b></div>`).join('')}</div>`;
}

export function goalCard(ix, meta, hojeMes, { compact = false } = {}) {
  const p = C.metaProgresso(ix, meta, hojeMes);
  return `<button class="card tight goal" data-act="meta" data-id="${meta.id}">
    <div class="art">${metaArt(meta.icone)}</div>
    <div class="grow">
      <b class="ellipsis" style="display:block">${esc(meta.nome)}</b>
      <div class="small ink2" style="margin:2px 0 8px">${money(p.guardado)} de ${money(meta.alvo || 0)}</div>
      <div class="row" style="gap:10px"><div class="grow">${bar(p.guardado, meta.alvo || 1, { cls: 'dark' })}</div><span class="small">${pct(p.pct)}</span></div>
    </div>
    ${compact ? '' : icon('right', 'chev')}
  </button>`;
}

export function emptyArt(msg, art = 'lampada') {
  return `<div class="empty"><img class="art-img" src="assets/art/sketch/${art}.png" alt="" width="84" style="width:84px"><div>${esc(msg)}</div></div>`;
}

// The cover drawing (welcome and lock screen): sketches around a dashed path.
const SKETCH = [
  ['aviao', 4, 2, 38, -8], ['mapa', 64, 4, 30, 6], ['casa', 2, 30, 30, -3], ['cartao', 58, 34, 34, -10],
  ['lampada', 6, 64, 20, 4], ['grafico', 70, 68, 24, 0], ['hamburguer', 38, 70, 24, 3],
];

export function capaArte() {
  return `<div class="art" aria-hidden="true">
    <div class="path"></div>
    ${SKETCH.map(([n, x, y, w, r]) => `<img class="art-img" src="assets/art/sketch/${n}.png" alt="" style="left:${x}%;top:${y}%;width:${w}%;transform:rotate(${r}deg)">`).join('')}
    <span class="hrt" style="left:46%;top:14%">${icon('heart')}</span>
    <span class="hrt" style="left:46%;top:50%">${icon('heart')}</span>
    <span class="hrt" style="left:90%;top:58%">${icon('heart')}</span>
  </div>`;
}

// ---------------------------------------------------------------- budget charts

// Ring of the month's budget: essentials (sage) and choices (pink) spent,
// against the whole budget. The small tick marks how far the month is.
export function anelOrcamento(o, { tamanho = 150, en = false } = {}) {
  const mini = tamanho < 130;
  const R = 15.915; // circumference 100
  const L = Math.max(1, o.limite);
  const ess = Math.min(100, (o.essenciais.gasto / L) * 100);
  const esc2 = Math.min(100 - ess, ((o.escolhas.gasto + o.semLimite) / L) * 100);
  const arco = (len, off, cor) => (len > 0.05 ? `<circle r="${R}" cx="21" cy="21" fill="none" stroke="${cor}" stroke-width="5" stroke-dasharray="${len.toFixed(3)} ${(100 - len).toFixed(3)}" stroke-dashoffset="${(-off).toFixed(3)}"/>` : '');
  const ang = o.ritmo * 2 * Math.PI;
  const tick = `<line x1="${(21 + 12 * Math.cos(ang)).toFixed(2)}" y1="${(21 + 12 * Math.sin(ang)).toFixed(2)}" x2="${(21 + 20.5 * Math.cos(ang)).toFixed(2)}" y2="${(21 + 20.5 * Math.sin(ang)).toFixed(2)}" stroke="var(--ink)" stroke-width="0.9" stroke-linecap="round"/>`;
  const passou = o.resta < 0;
  return `<div class="anel" style="width:${tamanho}px;height:${tamanho}px">
    <svg viewBox="0 0 42 42" aria-hidden="true"><circle r="${R}" cx="21" cy="21" fill="none" stroke="var(--track)" stroke-width="5"/>${arco(ess, 0, 'var(--sage)')}${arco(esc2, ess, 'var(--primary)')}${tick}</svg>
    <div class="c ${mini ? 'mini' : ''}"><span class="small ink2">${passou ? 'passou' : mini ? (en ? 'left' : 'resta') : 'ainda dá'}</span><b class="${passou ? 'bad' : ''}">${money(Math.abs(Math.round(o.resta / 100) * 100), { short: true })}</b>${mini ? '' : `<span class="small muted">de ${money(o.limite, { short: true })}</span>`}</div>
  </div>`;
}

// The month day by day: what was spent so far (line) against the even path
// to the budget (dashed). Above the dashed line = spending faster than planned.
export function linhaOrcamento(o) {
  const W = 300; const H = 130; const P = 6;
  const max = Math.max(o.limite, o.serie.length ? o.serie[o.serie.length - 1].acum : 0, 1) * 1.08;
  const x = (k) => P + (k / Math.max(1, o.dias - 1)) * (W - 2 * P);
  const y = (v) => H - P - (v / max) * (H - 2 * P);
  const pts = o.serie.map((s, k) => `${x(k).toFixed(1)},${y(s.acum).toFixed(1)}`).join(' ');
  const ult = o.serie[o.serie.length - 1];
  const k = o.serie.length - 1;
  const acima = ult && ult.acum > o.limite * ((k + 1) / o.dias);
  return `<svg class="linha" viewBox="0 0 ${W} ${H}" role="img" aria-label="Gasto acumulado do mês contra o orçamento">
    <line x1="${P}" y1="${y(o.limite).toFixed(1)}" x2="${W - P}" y2="${y(o.limite).toFixed(1)}" stroke="var(--line)" stroke-width="1"/>
    <line x1="${x(0).toFixed(1)}" y1="${y(0).toFixed(1)}" x2="${x(o.dias - 1).toFixed(1)}" y2="${y(o.limite).toFixed(1)}" stroke="var(--muted)" stroke-width="1.4" stroke-dasharray="4 4"/>
    ${o.serie.length > 1 ? `<polyline points="${pts}" fill="none" stroke="${acima ? 'var(--warn)' : 'var(--primary)'}" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"/>` : ''}
    ${ult ? `<circle cx="${x(k).toFixed(1)}" cy="${y(ult.acum).toFixed(1)}" r="4" fill="${acima ? 'var(--warn)' : 'var(--primary)'}"/>` : ''}
  </svg>
  <div class="row between small muted"><span>${esc(fmtDateShort(o.de))}</span><span>orçamento ${money(o.limite, { short: true })}</span><span>${esc(fmtDateShort(o.fim))}</span></div>`;
}

// A category bar with where it should be by today (the small mark).
export function barraRitmo(r, ritmo) {
  const w = r.limite > 0 ? Math.min(100, (r.gasto / r.limite) * 100) : r.gasto > 0 ? 100 : 0;
  // the full bar is the limit; being ahead of the pace shows in the color, no mark
  return `<div class="pbar ${r.essencial ? 'ess' : ''} ${r.estado}"><i style="width:${w.toFixed(1)}%"></i></div>`;
}
