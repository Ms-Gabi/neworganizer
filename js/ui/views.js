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

export function catIcon(c) {
  return icon(c?.icone || 'dots');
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
