// Supermarket receipt: read the QR code from a photo (on the phone, jsQR),
// fetch the receipt page through my own sheet's script, review the items by
// type, save one purchase with its items. Nothing goes anywhere else.

import * as D from '../data.js';
import * as C from '../core/calc.js';
import * as N from '../core/nfce.js';
import * as Sync from '../sync.js';
import { sugerirCategoria } from '../core/fatura.js';
import { fmtMoney } from '../core/money.js';
import { today, fmtDate, daysBetween } from '../core/dates.js';
import { icon } from './icons.js';
import { esc, money, $, $$ } from './dom.js';
import { chips } from './forms.js';
import { openSheet, closeSheet, toast } from './overlay.js';

let carregando = null;
function carregarLeitor() {
  if (window.jsQR) return Promise.resolve(window.jsQR);
  if (!carregando) {
    carregando = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'vendor/jsqr/jsQR.js';
      s.onload = () => resolve(window.jsQR);
      s.onerror = () => { carregando = null; reject(new Error('Não consegui abrir o leitor de QR code.')); };
      document.head.appendChild(s);
    });
  }
  return carregando;
}

// Tries a few sizes: phone photos are big and the QR code can be small.
async function lerQr(file) {
  const jsQR = await carregarLeitor();
  const bmp = await createImageBitmap(file);
  for (const lado of [1600, 1000, 2400]) {
    const k = Math.min(1, lado / Math.max(bmp.width, bmp.height));
    const w = Math.round(bmp.width * k);
    const h = Math.round(bmp.height * k);
    const cv = document.createElement('canvas');
    cv.width = w; cv.height = h;
    const cx = cv.getContext('2d', { willReadFrequently: true });
    cx.drawImage(bmp, 0, 0, w, h);
    const r = jsQR(cx.getImageData(0, 0, w, h).data, w, h, { inversionAttempts: 'attemptBoth' });
    if (r?.data) return r.data.trim();
  }
  return null;
}

function memoriaTipos(ix) {
  const m = new Map();
  for (const l of (ix.lanc || []).filter(l => Array.isArray(l.itens)).sort((a, b) => (a.data < b.data ? -1 : 1))) for (const i of l.itens) m.set(N.chaveItem(i.d), i.t);
  return m;
}

export function notaSheet(ctx) {
  const s = D.settings();
  const sheet = openSheet(`
    <div class="sheet-head"><h2 class="h3">Nota do mercado</h2><button class="icon-btn" data-x aria-label="Fechar">${icon('x')}</button></div>
    <div class="stack">
      <p class="small ink2" style="margin:0">Tire uma foto do <b>QR code</b> da nota (cupom fiscal). O app lê os itens direto do site da Fazenda, pela sua planilha, e separa a compra por tipo.</p>
      ${s.planilhaUrl ? '' : '<div class="notice warn">Precisa da planilha Google conectada (Mais → Ajustes).</div>'}
      <label class="btn">${icon('search')} Fotografar o QR code<input type="file" id="nt-f" accept="image/*" capture="environment" hidden></label>
      <label class="btn outline">Escolher foto já tirada<input type="file" id="nt-g" accept="image/*" hidden></label>
      <div class="field"><label for="nt-u">Ou cole o link do QR code</label><input class="input" id="nt-u" inputmode="url" autocomplete="off" placeholder="http://...fazenda...gov.br/..."><button class="btn small outline" data-link style="margin-top:6px">Usar o link</button></div>
      <div id="nt-msg" class="small"></div>
    </div>`);
  sheet.querySelector('[data-x]').onclick = () => closeSheet();
  const msg = (h) => { $('#nt-msg', sheet).innerHTML = h; };
  const seguir = async (url) => {
    if (!N.urlDeNota(url)) return msg(`<span class="bad">Esse QR code não parece ser de uma nota fiscal (${esc(String(url).slice(0, 60))}).</span>`);
    if (!D.settings().planilhaUrl) return msg('<span class="bad">Conecte a planilha Google primeiro.</span>');
    msg('Buscando a nota no site da Fazenda...');
    try {
      const html = await Sync.buscarNota(url);
      const nota = N.lerNfce(html);
      if (!nota.itens.length) return msg('<span class="bad">A página da nota abriu, mas não encontrei os itens. Tire um print desta mensagem e mande para ajustar o leitor.</span>');
      closeSheet(true);
      revisar(ctx, nota);
    } catch (e) {
      msg(`<span class="bad">${esc(e.message)}</span>`);
    }
  };
  const foto = async (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    msg('Procurando o QR code na foto...');
    try {
      const url = await lerQr(f);
      if (!url) return msg('<span class="bad">Não achei o QR code. Tente de novo mais perto, com boa luz e a nota bem esticada.</span>');
      seguir(url);
    } catch (err) { msg(`<span class="bad">${esc(err.message)}</span>`); }
  };
  $('#nt-f', sheet).addEventListener('change', foto);
  $('#nt-g', sheet).addEventListener('change', foto);
  sheet.querySelector('[data-link]').onclick = () => seguir($('#nt-u', sheet).value.trim());
}

function revisar(ctx, nota) {
  const ix = D.ix();
  const cm = C.catMap(ix);
  const cats = C.escolhiveis(ix, 'variavel');
  const mem = memoriaTipos(ix);
  const memCat = new Map();
  for (const l of (ix.lanc || []).filter(l => l.obs && l.catId)) memCat.set(C.chave(l.obs), l.catId);
  const sug = sugerirCategoria(nota.emitente || 'mercado', memCat, cats);
  const mercado = cats.find(c => c.nome === 'Mercado');
  const st = { catId: sug.catId || mercado?.id || null, pagto: null, data: nota.data || today() };
  const itens = nota.itens.map((i, k) => ({ k, d: i.desc, v: i.valor, t: N.tipoDoItem(i.desc, mem) }));
  // the same purchase already there (typed, captured by Apple Pay or e-mail)?
  const perto = (l) => l.valor === nota.total && Math.abs(daysBetween(l.data, st.data)) <= 3;
  const existente = (ix.lanc || []).find(l => !l.pendente && perto(l) && !l.itens);
  const pendente = (ix.lanc || []).find(l => l.pendente && perto(l));
  const pagtos = ix.pagto || [];
  const resumo = () => {
    const m = N.porTipo([{ valor: nota.total, itens: itens.map(i => ({ v: i.v, t: i.t })) }]);
    return [...m.entries()].sort((a, b) => b[1] - a[1]).map(([t, v]) => `<div class="kv"><span>${esc(t)}</span><span>${money(v)}</span></div>`).join('');
  };
  const sheet = openSheet(`
    <div class="sheet-head"><h2 class="h3">Conferir a nota</h2><button class="icon-btn" data-x aria-label="Fechar">${icon('x')}</button></div>
    <div class="stack">
      <div class="small ink2">${esc(nota.emitente || 'Mercado')} · ${esc(fmtDate(st.data))} · ${itens.length} itens${nota.desconto ? ` · desconto ${esc(fmtMoney(nota.desconto))}` : ''}</div>
      <div class="big">${money(nota.total)}</div>
      ${existente ? `<label class="switch"><span>Juntar com o lançamento de ${esc(fmtDate(existente.data))} (${esc(existente.obs || cm.get(existente.catId)?.nome || '')})<br><span class="hint">Mesmo valor: é a mesma compra, só ganha os itens</span></span><input type="checkbox" id="nt-junta" checked></label>` : ''}
      ${!existente && pendente ? `<div class="notice">${icon('inbox')}<div>Vai substituir o pendente de ${esc(fmtDate(pendente.data))} (${esc(pendente.texto || '')}), que é esta compra.</div></div>` : ''}
      <div class="field"><span class="lbl">Categoria da compra</span><select class="input" id="nt-cat">${cats.map(c => `<option value="${c.id}" ${c.id === st.catId ? 'selected' : ''}>${esc(C.nomeCat(cm, c.id))}</option>`).join('')}</select></div>
      ${existente ? '' : `<div class="field"><span class="lbl">Como pagou</span><div class="chips scroll" id="nt-pg">${chips(pagtos.map(p => ({ id: p.id, nome: p.nome, ic: p.tipo === 'credito' || p.tipo === 'debito' ? 'card' : p.tipo === 'pix' ? 'bolt' : 'coins' })), st.pagto, 'pg')}</div></div>`}
      <div class="card tight"><div class="card-title"><h3>Por tipo</h3></div><div id="nt-res">${resumo()}</div></div>
      <div class="imp-list">${itens.map(i => `<div class="imp-row" data-k="${i.k}" style="grid-template-columns:1fr auto">
        <div class="grow"><div class="t" style="font-weight:500">${esc(i.d)}</div>
          <select class="imp-cat nt-tipo" aria-label="Tipo">${N.TIPOS.map(t => `<option ${t === i.t ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></div>
        <div class="amt">${money(i.v)}</div></div>`).join('')}</div>
      <button class="btn" data-salvar>Salvar compra</button>
    </div>`);
  sheet.querySelector('[data-x]').onclick = () => closeSheet();
  sheet.addEventListener('change', (e) => {
    if (e.target.classList.contains('nt-tipo')) { itens[Number(e.target.closest('[data-k]').dataset.k)].t = e.target.value; $('#nt-res', sheet).innerHTML = resumo(); }
  });
  sheet.addEventListener('click', async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.pg) { st.pagto = st.pagto === b.dataset.pg ? null : b.dataset.pg; $$('[data-pg]', sheet).forEach(x => x.classList.toggle('on', x.dataset.pg === st.pagto)); return; }
    if (!('salvar' in b.dataset)) return;
    const catId = $('#nt-cat', sheet).value || null;
    const lista = itens.map(i => ({ d: i.d, v: i.v, t: i.t }));
    const loja = (nota.emitente || 'Mercado').replace(/\b(LTDA|S\/?A|EIRELI|ME|EPP)\b\.?/gi, '').replace(/\s+/g, ' ').trim().slice(0, 60);
    if (existente && $('#nt-junta', sheet)?.checked) {
      await D.save({ ...existente, itens: lista, catId: catId || existente.catId, obs: existente.obs || loja });
    } else {
      const base = pendente ? (({ texto, origem, ...r }) => r)(pendente) : { kind: 'lanc' };
      await D.save({ ...base, kind: 'lanc', tipo: 'gasto', pendente: false, valor: nota.total, data: st.data, catId, pagto: st.pagto, obs: loja, itens: lista, origem: 'nota' });
    }
    closeSheet();
    toast('Compra salva com os itens');
  });
}
