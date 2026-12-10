// Quick-add and the other small forms, all shown as bottom sheets.

import * as D from '../data.js';
import * as C from '../core/calc.js';
import { parseMoney, fmtMoney, fmtMoneyPlain, installments, fmtPct, TOTAL_BPS } from '../core/money.js';
import { today, mesDe, diaDoMes, setDiaCiclo, addDays, monthOf, addMonths, fmtMonthShort, fmtDate, thisMonth, dateIn } from '../core/dates.js';
import { icon } from './icons.js';
import { catIcon } from './views.js';
import { esc, money, $, $$ } from './dom.js';
import { openSheet, closeSheet, toast, confirmSheet } from './overlay.js';
import { sugerirCategoria } from '../core/fatura.js';

const TIPOS = [
  { id: 'gasto', nome: 'Gasto', ic: 'bag' },
  { id: 'fixa', nome: 'Conta fixa', ic: 'receipt' },
  { id: 'invest', nome: 'Guardei', ic: 'sprout' },
  { id: 'aporte', nome: 'Meta', ic: 'target' },
];

const NO_CARD = 'Parece um número de cartão ou conta. Use só um apelido ou o nome do lugar.';
const hasCardNumber = (s) => /\d[\d\s.-]{7,}\d/.test(s || '');

// data-money: typing only digits fills from the cents, like a bank app
// (1 -> 0,01, 1234 -> 12,34). See formatarDinheiro.
export const moneyInput = (id, cents, { autofocus = false, big = true } = {}) => big
  ? `<div class="money-in"><span>R$</span><input id="${id}" data-money inputmode="numeric" autocomplete="off" placeholder="0,00" value="${cents ? esc(fmtMoneyPlain(cents)) : ''}" ${autofocus ? 'autofocus' : ''} aria-label="Valor"></div>`
  : `<input class="input num" id="${id}" data-money inputmode="numeric" autocomplete="off" placeholder="0,00" value="${cents != null ? esc(fmtMoneyPlain(cents)) : ''}">`;

// "1" -> "0,01", "12345" -> "123,45", "123456" -> "1.234,56"
export function mascaraDinheiro(texto) {
  const digitos = String(texto || '').replace(/\D/g, '').replace(/^0+/, '').slice(0, 11);
  return digitos ? fmtMoneyPlain(Number(digitos)) : '';
}

export function chips(items, selected, name) {
  return items.map(it => `<button type="button" class="chip ${it.id === selected ? 'on' : ''}" data-${name}="${esc(it.id)}">${it.ic ? icon(it.ic) : ''}${esc(it.nome)}</button>`).join('');
}

// Card charges (juros, anuidade, seguro) come from the bill, not from typing.
const doCartao = (cm, c) => /^cart[aã]o e banco$/i.test(cm.get(c.pai)?.nome || '');

function catOptions(ix, tipo, manter = null) {
  const grupo = tipo === 'fixa' ? 'fixo' : tipo === 'gasto' ? 'variavel' : null;
  if (!grupo) return [];
  const cm = C.catMap(ix);
  const cats = C.escolhiveis(ix, grupo).filter(c => c.id === manter || !doCartao(cm, c));
  // a fixed category can still get a one-off "gasto" (and the other way round)
  const outros = tipo === 'gasto' ? C.escolhiveis(ix, 'fixo') : [];
  return [...cats, ...outros].map(c => ({ id: c.id, nome: c.nome, ic: c.icone }));
}

// What I wrote before, most recent first, with the category it went to.
function lembrancas(ix) {
  const m = new Map();
  const ls = (ix.lanc || []).filter(l => l.obs && !l.pendente && (l.tipo === 'gasto' || l.tipo === 'fixa'))
    .sort((a, b) => (a.data < b.data ? 1 : -1));
  for (const l of ls) { const k = C.chave(l.obs); if (k && !m.has(k)) m.set(k, { obs: l.obs.trim(), catId: l.catId, tipo: l.tipo, pagto: l.pagto }); }
  return m;
}

const pagtoIc = (p) => (p.tipo === 'credito' || p.tipo === 'debito' ? 'card' : p.tipo === 'pix' ? 'bolt' : 'coins');

// Changing a category: every option under its group, easier to find than a long row.
export function catSelect(ix, opts, catId, attrs = 'id="qa-cat"') {
  const cm = C.catMap(ix);
  const grupos = new Map();
  for (const o of opts) {
    const c = cm.get(o.id);
    const g = cm.get(c?.pai)?.nome || (c?.grupo === 'fixo' ? 'Contas fixas' : 'Outras');
    if (!grupos.has(g)) grupos.set(g, []);
    grupos.get(g).push(o);
  }
  const ordem = [...grupos.keys()].sort((a, b) => (a === 'Outras') - (b === 'Outras') || (a === 'Contas fixas') - (b === 'Contas fixas') || a.localeCompare(b, 'pt-BR'));
  return `<select class="input" ${attrs}><option value="" ${catId ? '' : 'selected'}>Escolha...</option>${ordem.map(g => `<optgroup label="${esc(g)}">${grupos.get(g).map(o => `<option value="${o.id}" ${o.id === catId ? 'selected' : ''}>${esc(o.nome)}</option>`).join('')}</optgroup>`).join('')}</select>`;
}

// ---------------------------------------------------------------- quick add / edit

export function quickAdd(ctx, preset = {}) {
  const ult = D.settings().ultimo || {};
  const editing = preset.editing || null;
  const isParc = editing?.kind === 'parc';
  const st = {
    tipo: editing?.tipo || preset.tipo || 'gasto',
    catId: editing?.catId || preset.catId || null,
    fixoId: editing?.fixoId || preset.fixoId || null,
    metaId: editing?.metaId || preset.metaId || null,
    data: editing?.data || preset.data || today(),
    pagto: editing?.pagto ?? ult.pagto ?? null,
    parcelado: isParc,
    daMeta: editing?.daMeta || null,
    pontual: !!editing?.pontual,
    n: editing?.n || 2,
    obs: editing?.obs || editing?.texto || preset.obs || '',
    auto: !editing?.catId,
  };
  if (editing?.pendente) st.tipo = 'gasto';
  // bills are paid from the To pay list (or Contas fixas): + is for purchases and savings
  const contaFixa = st.tipo === 'fixa';
  const valor0 = isParc ? editing.valorTotal : (editing?.valor ?? preset.valor);
  const mem = lembrancas(D.ix());
  // a captured Pendente comes with its place: suggest the category and card
  if (editing?.pendente && st.obs) {
    const lembrada = mem.get(C.chave(st.obs));
    const cats = C.catsOf(D.ix()).filter(c => !c.arquivada);
    const sg = sugerirCategoria(st.obs, new Map([...mem].map(([k, v]) => [k, v.catId])), cats);
    if (sg.catId) st.catId = sg.catId;
    if (lembrada?.pagto) st.pagto = lembrada.pagto;
  }

  const title = editing?.pendente ? 'Classificar' : editing ? 'Editar' : 'Novo lançamento';
  const sheet = openSheet(`
    <div class="sheet-head"><h2 class="h3">${title}</h2><button class="icon-btn" data-x aria-label="Fechar">${icon('x')}</button></div>
    <form id="qa" class="stack" autocomplete="off">
      ${editing ? '' : `<button type="button" class="chip soft" data-act="nota" style="align-self:flex-start">${icon('cart')} Nota do mercado (QR code)</button>`}
      ${moneyInput('qa-valor', valor0, { autofocus: !editing })}
      <div id="qa-err" class="err center" hidden></div>
      <div class="field"><label for="qa-obs">Onde / o quê</label>
        <input class="input" id="qa-obs" maxlength="60" value="${esc(st.obs)}" placeholder="iFood, cafeteria, Uber..." autocomplete="off">
        <span class="hint">Escrever o lugar ajuda o app a achar os gastos que se repetem. Nunca dados de cartão ou conta.</span></div>
      <div id="qa-dyn" class="stack"></div>
      <div class="stack-sm">
        <button class="btn" type="submit">${editing?.pendente ? 'Pronto' : 'Salvar'}</button>
        ${editing ? '' : '<button class="btn outline" type="button" data-rapido>Salvar rápido (classifico depois)</button>'}
        ${isParc ? '<button class="btn ghost" type="button" data-quitar>Quitar antecipado</button>' : ''}
        ${editing ? '<button class="btn danger" type="button" data-del>Apagar</button>' : ''}
      </div>
    </form>`);

  const dyn = $('#qa-dyn', sheet);
  const valorEl = $('#qa-valor', sheet);
  const obsEl = $('#qa-obs', sheet);
  const err = $('#qa-err', sheet);

  function render() {
    const ix = D.ix();
    const opts = catOptions(ix, st.tipo, editing?.catId);
    // a fixed bill payment takes the bill's category: only old loose ones pick one
    const avulsa = !!editing && editing.kind === 'lanc' && editing.tipo === 'fixa' && !editing.fixoId;
    if ((st.tipo === 'gasto' || st.tipo === 'fixa') && st.catId && !opts.some(o => o.id === st.catId)) st.catId = null;
    const fixos = st.tipo === 'fixa' ? C.fixosAtivos(ix, mesDe(st.data)) : [];
    const metas = st.tipo === 'aporte' ? (ix.meta || []).filter(m => !m.arquivada) : [];
    const pagtos = ix.pagto || [];
    const v = parseMoney(valorEl.value) || 0;
    const parcs = st.parcelado && st.n >= 2 && v > 0 ? installments(v, st.n) : null;
    const ontem = addDays(today(), -1);
    dyn.innerHTML = `
      ${isParc || editing?.pendente || contaFixa ? '' : `<div class="chips">${chips(TIPOS.filter(t => t.id !== 'fixa'), st.tipo, 'tipo')}</div>`}
      ${st.tipo === 'fixa' && fixos.length ? `<div class="field"><span class="lbl">Qual conta?</span><div class="chips scroll">${chips(fixos.map(f => ({ id: f.id, nome: f.nome })), st.fixoId, 'fixo')}</div></div>` : ''}
      ${st.tipo === 'fixa' && st.fixoId ? `<button type="button" class="link" data-editfixo="${st.fixoId}">${icon('edit')} Editar esta conta (valor, dia, diárias...)</button>` : ''}
      ${st.tipo === 'fixa' && !st.fixoId ? `<button type="button" class="link" data-novofixo>${icon('plus')} Cadastrar uma conta fixa (aluguel, diária...)</button>` : ''}
      ${opts.length && (st.tipo !== 'fixa' || (avulsa && !st.fixoId)) ? `<div class="field"><span class="lbl">Categoria</span>${catSelect(ix, opts, st.catId)}</div>` : ''}
      ${st.tipo === 'aporte' ? (metas.length ? `<div class="field"><span class="lbl">Para qual meta?</span><div class="chips scroll">${chips(metas.map(m => ({ id: m.id, nome: m.nome, ic: 'target' })), st.metaId, 'meta')}</div></div>` : '<div class="hint">Nenhuma meta ainda. Crie uma na aba Metas.</div>') : ''}
      <div class="field"><span class="lbl">Data</span>
        <div class="row">
          <div class="chips">
            <button type="button" class="chip ${st.data === today() ? 'on' : ''}" data-dia="${today()}">Hoje</button>
            <button type="button" class="chip ${st.data === ontem ? 'on' : ''}" data-dia="${ontem}">Ontem</button>
          </div>
          <input class="input grow" type="date" id="qa-data" value="${st.data}" style="min-width:0">
        </div></div>
      ${pagtos.length && st.tipo !== 'invest' && st.tipo !== 'aporte' ? `<div class="field"><span class="lbl">Como pagou <span class="muted">(opcional)</span></span><div class="chips scroll">${chips(pagtos.map(p => ({ id: p.id, nome: p.nome, ic: pagtoIc(p) })), st.pagto, 'pagto')}</div></div>` : ''}
      ${st.tipo === 'gasto' && (!editing || isParc || editing.kind === 'lanc') ? `
        <label class="switch"><span>Parcelado?</span><input type="checkbox" id="qa-parc" ${st.parcelado ? 'checked' : ''} ${isParc ? 'disabled' : ''}></label>
        ${st.parcelado ? `<div class="field"><span class="lbl">Número de parcelas (o valor acima é o total)</span>
          <input class="input" id="qa-n" inputmode="numeric" value="${st.n}"></div>
          ${parcs ? impactoParcelas(ix, { id: '_novo', valorTotal: v, n: st.n, data: st.data, pagto: st.pagto }) : ''}` : ''}` : ''}
      ${st.tipo === 'gasto' ? (() => {
        const ms = (ix.meta || []).filter(m => !m.arquivada || m.id === st.daMeta);
        if (!ms.length) return '';
        return `<div class="switch"><span>Paguei com dinheiro guardado?<br><span class="hint">Ex.: o carro quebrou e saiu da reserva. Não sai do salário; sai da meta.</span></span><input type="checkbox" id="qa-reserva" aria-label="Paguei com dinheiro guardado" ${st.daMeta ? 'checked' : ''}></div>
        ${st.daMeta ? `<div class="field"><span class="lbl">De qual meta?</span><div class="chips scroll">${chips(ms.map(m => ({ id: m.id, nome: m.nome, ic: 'target' })), st.daMeta, 'dameta')}</div></div>` : ''}`;
      })() : ''}
      ${st.tipo === 'gasto' ? `<div class="switch"><span>Gasto pontual?<br><span class="hint">Não se repete (ex.: conserto do carro). Conta no que você gastou no mês, mas fica fora das categorias e do orçamento sugerido.</span></span><input type="checkbox" id="qa-pontual" aria-label="Gasto pontual" ${st.pontual ? 'checked' : ''}></div>` : ''}
    `;
  }
  render();
  if (!editing) setTimeout(() => valorEl.focus(), 280);

  // typing a place I used before picks its category
  obsEl.addEventListener('input', () => {
    const m = mem.get(C.chave(obsEl.value));
    if (m && st.auto && (st.tipo === 'gasto' || st.tipo === 'fixa') && m.tipo === st.tipo) {
      st.catId = m.catId;
      if (m.pagto && !st.pagto) st.pagto = m.pagto;
      render();
    }
  });

  sheet.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    const ds = b.dataset;
    if ('x' in ds) return closeSheet();
    if ('novofixo' in ds) { closeSheet(true); return fixoForm(ctx); }
    if (ds.editfixo) { closeSheet(true); return fixoForm(ctx, D.get(ds.editfixo)); }
    if (ds.dameta) { st.daMeta = ds.dameta; render(); return; }
    if (ds.tipo) { st.tipo = ds.tipo; st.catId = null; st.fixoId = null; st.metaId = null; if (st.tipo !== 'gasto') st.parcelado = false; }
    else if (ds.cat) { st.catId = ds.cat; st.auto = false; }
    else if (ds.fixo) {
      st.fixoId = st.fixoId === ds.fixo ? null : ds.fixo;
      const f = D.get(st.fixoId);
      if (f && !valorEl.value && !f.varia) valorEl.value = fmtMoneyPlain(f.valorPrevisto);
      if (f && !obsEl.value) obsEl.value = f.nome;
    }
    else if (ds.meta) st.metaId = ds.meta;
    else if (ds.dia) st.data = ds.dia;
    else if (ds.pagto) st.pagto = st.pagto === ds.pagto ? null : ds.pagto;
    else if ('rapido' in ds) return salvarRapido();
    else if ('del' in ds) return apagar();
    else if ('quitar' in ds) return quitar();
    else return;
    render();
  });
  sheet.addEventListener('change', (e) => {
    if (e.target.id === 'qa-cat') { st.catId = e.target.value || null; st.auto = false; }
    if (e.target.id === 'qa-data' && e.target.value) { st.data = e.target.value; render(); }
    if (e.target.id === 'qa-parc') { st.parcelado = e.target.checked; render(); }
    if (e.target.id === 'qa-pontual') { st.pontual = e.target.checked; }
    if (e.target.id === 'qa-reserva') { st.daMeta = e.target.checked ? ((D.ix().meta || []).find(m => !m.arquivada)?.id || null) : null; render(); }
    if (e.target.id === 'qa-n') { st.n = Math.min(48, Math.max(2, parseInt(e.target.value, 10) || 2)); render(); }
  });
  valorEl.addEventListener('input', () => { if (st.parcelado) render(); err.hidden = true; });

  async function salvarRapido() {
    const v = parseMoney(valorEl.value);
    if (!v || v <= 0) return showErr('Digite o valor.');
    const texto = obsEl.value.trim().slice(0, 60);
    if (hasCardNumber(texto)) return showErr(NO_CARD);
    const rec = await D.save({ kind: 'lanc', pendente: true, valor: v, texto, data: st.data, origem: 'app' });
    closeSheet();
    toast('Salvo em Pendentes', { action: 'Desfazer', onAction: () => D.remove(rec.id) });
  }

  async function apagar() {
    const ok = await confirmSheet('Apagar este lançamento?', 'Ele vai para a Lixeira por 30 dias e pode ser restaurado.', { ok: 'Apagar', danger: true });
    if (!ok) return;
    await D.remove(editing.id);
    toast('Movido para a Lixeira', { action: 'Desfazer', onAction: () => D.restore(editing.id) });
  }

  async function quitar() {
    const mes = thisMonth();
    const ok = await confirmSheet('Quitar antecipado?', `As parcelas que faltam passam a contar em ${esc(fmtMonthShort(mes))}.`, { ok: 'Quitar' });
    if (!ok) return;
    await D.save({ ...editing, quitadoMes: mes });
    toast('Parcelas quitadas');
  }

  function showErr(msg) { err.textContent = msg; err.hidden = false; valorEl.focus(); }

  $('#qa', sheet).addEventListener('submit', async (e) => {
    e.preventDefault();
    const v = parseMoney(valorEl.value);
    if (!v || v <= 0) return showErr('Digite um valor maior que zero.');
    const obs = obsEl.value.trim().slice(0, 60);
    if (hasCardNumber(obs)) return showErr(NO_CARD);
    const fixo = st.fixoId ? D.get(st.fixoId) : null;
    const avulsa = !!editing && editing.kind === 'lanc' && editing.tipo === 'fixa' && !editing.fixoId;
    if (st.tipo === 'fixa' && !fixo && !avulsa) return showErr('Escolha qual conta (ou cadastre uma).');
    const catId = st.tipo === 'fixa' && fixo ? fixo.catId : st.catId;
    if ((st.tipo === 'gasto' || st.tipo === 'fixa') && !catId) return showErr('Escolha uma categoria.');
    if (st.tipo === 'aporte' && !st.metaId) return showErr('Escolha a meta.');

    let saved;
    if (isParc) {
      saved = await D.save({ ...editing, valorTotal: v, n: st.n, data: st.data, catId, pagto: st.pagto, obs, daMeta: st.daMeta || null, pontual: st.pontual });
    } else if (st.parcelado && st.tipo === 'gasto') {
      saved = await D.save({ kind: 'parc', valorTotal: v, n: st.n, data: st.data, catId, pagto: st.pagto, obs, daMeta: st.daMeta || null, pontual: st.pontual });
      // a purchase (or a captured pendente) that turned out to be in installments becomes the plan
      if (editing) await D.remove(editing.id);
    } else {
      const fields = {
        kind: 'lanc', tipo: st.tipo, valor: v, data: st.data, catId: catId || null,
        fixoId: st.tipo === 'fixa' ? st.fixoId : null, metaId: st.tipo === 'aporte' ? st.metaId : null,
        pagto: st.tipo === 'gasto' || st.tipo === 'fixa' ? st.pagto : null, obs, pendente: false,
        daMeta: st.tipo === 'gasto' ? st.daMeta || null : null,
        pontual: st.tipo === 'gasto' && st.pontual,
      };
      const { texto, origem, ...rest } = editing || {};
      saved = await D.save({ ...rest, ...fields });
    }
    await D.saveSettings({ ultimo: { pagto: st.pagto } });
    closeSheet();
    if (!editing) toast('Salvo', { action: 'Desfazer', onAction: () => D.remove(saved.id), ms: 5000 });
    else toast('Alterado');
  });
}

// A new installment plan limits every month it touches: show the tightest one.
function impactoParcelas(ix, plano) {
  const parcs = installments(plano.valorTotal, plano.n);
  const meses = C.proximosMeses(ix, monthOf(plano.data), plano.n, plano);
  const comBase = meses.filter(m => m.base > 0);
  const pior = comBase.slice().sort((a, b) => a.livre - b.livre)[0];
  const cartao = D.get(plano.pagto);
  const fat = cartao?.tipo === 'credito' && cartao.fechamento && cartao.vencimento ? C.faturaDe(plano.data, cartao.fechamento, cartao.vencimento) : null;
  const ate = fmtMonthShort(addMonths(monthOf(plano.data), plano.n - 1));
  let linha = '';
  if (pior) {
    linha = pior.estoura
      ? `<br><b class="bad">Em ${esc(fmtMonthShort(pior.mes))} as contas fixas e parcelas passam do salário em ${money(-pior.livre)}.</b>`
      : `<br>Mês mais apertado: ${esc(fmtMonthShort(pior.mes))}, sobram ${money(pior.livre)} do salário para o resto.`;
  }
  return `<div class="notice ${pior?.estoura ? 'bad' : ''}">${icon('calendar')}<div>Compromete <b>${money(parcs[1] ?? parcs[0])} por mês</b> até <b>${esc(ate)}</b>${fat ? `, a partir da fatura que vence ${esc(fmtDate(fat))}` : ''}.${linha}</div></div>`;
}

// ---------------------------------------------------------------- fixed bill payment

export function pagarFixo(ctx, fixo, mes) {
  let data = mes !== thisMonth() ? diaDoMes(mes, fixo.diaVenc || 1) : today();
  if (C.porDiaria(fixo) && (fixo.depois || fixo.fim)) {
    // one payment for last month's diárias
    const i = C.fixosDoMes(D.ix(), mes).itens.find(x => x.fixo.id === fixo.id);
    return quickAdd(ctx, { tipo: 'fixa', fixoId: fixo.id, catId: fixo.catId, valor: i?.previsto || 0, obs: fixo.nome, data });
  }
  if (C.porDiaria(fixo) && mes !== thisMonth()) {
    // another month: the next diária not paid yet
    const pagas = (C.fixosDoMes(D.ix(), mes).itens.find(i => i.fixo.id === fixo.id)?.pagas) || 0;
    const datas = C.datasDaDiaria(fixo, mes);
    data = datas[Math.min(pagas, datas.length - 1)] || data;
  }
  // a bill that varies: the amount is typed, never assumed
  quickAdd(ctx, { tipo: 'fixa', fixoId: fixo.id, catId: fixo.catId, valor: C.porDiaria(fixo) ? fixo.valorVez : fixo.varia ? 0 : fixo.valorPrevisto || 0, obs: fixo.nome, data });
}

// ---------------------------------------------------------------- income

export const TIPO_RENDA = { base: 'Salário', freela: 'Freela / extra', reembolso: 'Reembolso' };

export function recebiSheet(ctx, { editing = null, tipo = 'base' } = {}) {
  const st = { tipo: editing?.tipo || tipo, refs: new Set(editing?.refs || []), catId: editing?.catId || null, busca: '' };
  const sheet = openSheet(`
    <div class="sheet-head"><h2 class="h3">${editing ? 'Editar entrada' : 'Recebi'}</h2><button class="icon-btn" data-x aria-label="Fechar">${icon('x')}</button></div>
    <form class="stack" id="rc">
      ${moneyInput('rc-valor', editing?.valor, { autofocus: !editing })}
      <div id="rc-err" class="err center" hidden></div>
      <div class="field"><div class="seg" id="rc-tipo"></div><span class="hint" id="rc-hint"></span></div>
      <div class="field"><label for="rc-obs" id="rc-obs-l">De onde</label><input class="input" id="rc-obs" maxlength="60" value="${esc(editing?.obs || '')}" placeholder="Opcional" list="rc-quem"><datalist id="rc-quem"></datalist></div>
      <div id="rc-ref" class="stack-sm"></div>
      <div class="field"><label for="rc-data">Data</label><input class="input" type="date" id="rc-data" value="${editing?.data || today()}"></div>
      <button class="btn" type="submit">Salvar</button>
      ${editing ? '<button class="btn danger" type="button" data-del>Apagar</button>' : ''}
    </form>`);
  const ix = D.ix();
  const cm = C.catMap(ix);
  // who paid me back before, for the suggestions
  $('#rc-quem', sheet).innerHTML = [...new Set((ix.renda || []).filter(r => r.tipo === 'reembolso' && r.obs).map(r => r.obs))].map(n => `<option value="${esc(n)}"></option>`).join('');
  // purchases of the last 90 days (and the ones already chosen)
  const limite = addDays(today(), -90);
  const compras = [
    ...(ix.lanc || []).filter(l => !l.pendente && (l.tipo === 'gasto' || l.tipo === 'fixa') && l.valor > 0 && (l.data >= limite || st.refs.has(l.id))).map(l => ({ id: l.id, data: l.data, valor: l.valor, nome: l.obs || cm.get(l.catId)?.nome || 'Compra', cat: C.nomeCat(cm, l.catId) })),
    ...(ix.parc || []).filter(p => p.data >= addDays(limite, -365) || st.refs.has(p.id)).map(p => ({ id: p.id, data: p.data, valor: p.valorTotal, nome: `${p.obs || cm.get(p.catId)?.nome || 'Parcelado'} (${p.n}x)`, cat: C.nomeCat(cm, p.catId) })),
  ].sort((a, b) => (a.data < b.data ? 1 : -1));
  const listaRefs = () => {
    const q = st.busca.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    const vis = compras.filter(c => st.refs.has(c.id) || !q || `${c.nome} ${c.cat}`.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').includes(q)).slice(0, 60);
    const soma = compras.filter(c => st.refs.has(c.id)).reduce((a, c) => a + c.valor, 0);
    return `${vis.map(c => `<label class="ref-row"><input type="checkbox" data-ref="${c.id}" ${st.refs.has(c.id) ? 'checked' : ''}>
        <div class="grow"><div class="t ellipsis">${esc(c.nome)}</div><div class="s">${esc(fmtDate(c.data))} · ${esc(c.cat || 'sem categoria')}</div></div><div class="amt">${money(c.valor)}</div></label>`).join('') || '<div class="small muted">Nada encontrado.</div>'}
      ${st.refs.size ? `<div class="small ink2">${st.refs.size} ${st.refs.size === 1 ? 'compra escolhida' : 'compras escolhidas'}, somando ${money(soma)}. O reembolso é dividido entre elas pelo valor.</div>` : ''}`;
  };
  const render = () => {
    $('#rc-tipo', sheet).innerHTML = Object.entries(TIPO_RENDA).map(([k, l]) => `<button type="button" class="${st.tipo === k ? 'on' : ''}" data-tipo="${k}">${l}</button>`).join('');
    const g = D.settings().freelaGuardar ?? C.DEFAULTS.freelaGuardar;
    $('#rc-hint', sheet).textContent = st.tipo === 'base'
      ? 'O que dá para contar todo mês. Todas as contas fixas precisam caber aqui.'
      : st.tipo === 'freela' ? `Tudo acima do salário. ${fmtPct(g)} vai para guardar.`
      : 'Alguém te pagou de volta. Não é renda: diminui o custo do que você escolher abaixo.';
    $('#rc-obs-l', sheet).textContent = st.tipo === 'reembolso' ? 'Quem pagou' : 'De onde';
    $('#rc-obs', sheet).placeholder = st.tipo === 'reembolso' ? 'Mãe, namorado...' : 'Opcional';
    $('#rc-ref', sheet).innerHTML = st.tipo !== 'reembolso' ? '' : `
      <span class="lbl">De qual gasto</span>
      <div class="search">${icon('search')}<input id="rc-busca" type="search" placeholder="Buscar compra" value="${esc(st.busca)}" aria-label="Buscar compra"></div>
      <div class="ref-list" id="rc-lista">${listaRefs()}</div>
      <div class="field"><label for="rc-cat">Ou só a categoria</label><select class="input" id="rc-cat"><option value="">Escolha se não for uma compra específica</option>${C.escolhiveis(ix, 'variavel').concat(C.escolhiveis(ix, 'fixo')).map(c => `<option value="${c.id}" ${c.id === st.catId ? 'selected' : ''}>${esc(C.nomeCat(cm, c.id))}</option>`).join('')}</select></div>`;
  };
  render();
  if (!editing) setTimeout(() => $('#rc-valor', sheet).focus(), 280);
  sheet.addEventListener('input', (e) => {
    if (e.target.id === 'rc-busca') { st.busca = e.target.value; $('#rc-lista', sheet).innerHTML = listaRefs(); }
  });
  sheet.addEventListener('change', (e) => {
    if (e.target.dataset.ref) { if (e.target.checked) st.refs.add(e.target.dataset.ref); else st.refs.delete(e.target.dataset.ref); $('#rc-lista', sheet).innerHTML = listaRefs(); }
    if (e.target.id === 'rc-cat') st.catId = e.target.value || null;
  });
  sheet.addEventListener('click', async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if ('x' in b.dataset) return closeSheet();
    if (b.dataset.tipo) { st.tipo = b.dataset.tipo; render(); }
    if ('del' in b.dataset) { await D.remove(editing.id); closeSheet(); toast('Movido para a Lixeira', { action: 'Desfazer', onAction: () => D.restore(editing.id) }); }
  });
  $('#rc', sheet).addEventListener('submit', async (e) => {
    e.preventDefault();
    const v = parseMoney($('#rc-valor', sheet).value);
    const er = $('#rc-err', sheet);
    if (!v || v <= 0) { er.textContent = 'Digite o valor.'; er.hidden = false; return; }
    const obs = $('#rc-obs', sheet).value.trim().slice(0, 60);
    if (hasCardNumber(obs)) { er.textContent = NO_CARD; er.hidden = false; return; }
    if (st.tipo === 'reembolso' && !st.refs.size && !st.catId) { er.textContent = 'Escolha de qual compra (ou categoria) é o reembolso.'; er.hidden = false; return; }
    const data = $('#rc-data', sheet).value || today();
    const extra = st.tipo === 'reembolso' ? { refs: [...st.refs], catId: st.refs.size ? null : st.catId } : { refs: null, catId: null };
    const rec = await D.save({ ...(editing || {}), kind: 'renda', tipo: st.tipo, valor: v, data, obs, separado: editing?.separado || false, ...extra });
    // first salary ever: it becomes the renda base
    if (st.tipo === 'base' && !(D.ix().base || []).length) await D.save({ kind: 'base', mes: mesDe(data), valor: v });
    closeSheet();
    if (st.tipo === 'freela' && !rec.separado) setTimeout(() => freelaSheet(ctx, rec), 300);
    else toast(st.tipo === 'reembolso' ? 'Reembolso salvo: o custo dessas compras diminuiu' : 'Entrada salva');
  });
}

// Salário (renda base) from a month on.
export function baseSheet(ctx) {
  const ix = D.ix();
  const mes = thisMonth();
  const atual = C.baseDe(ix, mes);
  const sheet = openSheet(`
    <div class="sheet-head"><h2 class="h3">Meu salário</h2><button class="icon-btn" data-x aria-label="Fechar">${icon('x')}</button></div>
    <form class="stack" id="bs">
      ${moneyInput('bs-valor', atual, { autofocus: true })}
      <p class="small ink2" style="margin:0">O que cai todo mês, sem contar freelas. Vale de ${esc(fmtMonthShort(mes))} em diante; os meses passados continuam como estavam.</p>
      <div class="field"><label for="bs-dia">Dia em que o salário cai</label><input class="input num" id="bs-dia" inputmode="numeric" maxlength="2" value="${esc(String(D.settings().diaSalario || 1))}">
        <span class="hint">Deixe 1 (mês normal, do dia 1 ao fim) se o salário paga o próprio mês em que cai. Só mude se o salário for o dinheiro do mês seguinte: com 28, o mês vai de 28 a 27.</span></div>
      <button class="btn" type="submit">Salvar</button>
    </form>`);
  sheet.addEventListener('click', (e) => { if (e.target.closest('[data-x]')) closeSheet(); });
  $('#bs', sheet).addEventListener('submit', async (e) => {
    e.preventDefault();
    const v = parseMoney($('#bs-valor', sheet).value);
    if (v == null || v < 0) return;
    const dia = Math.min(28, Math.max(1, parseInt($('#bs-dia', sheet).value, 10) || 1));
    if (dia !== (D.settings().diaSalario || 1)) { await D.saveSettings({ diaSalario: dia }); setDiaCiclo(dia); }
    const m = thisMonth();
    const old = (D.ix().base || []).find(b => b.mes === m);
    await D.save({ ...(old || { kind: 'base', mes: m }), valor: v });
    closeSheet();
    toast('Salário salvo');
  });
}

// What was already in the account when the month began (before the salary),
// so the money of the month matches the bank. One per month; 0 removes it.
export function saldoAntesSheet(ctx) {
  const ix = D.ix();
  const mes = thisMonth();
  const { de } = C.periodoDoMes(mes);
  const old = (ix.renda || []).find(r => r.tipo === 'saldo' && mesDe(r.data) === mes);
  const sheet = openSheet(`
    <div class="sheet-head"><h2 class="h3">Saldo antes do salário</h2><button class="icon-btn" data-x aria-label="Fechar">${icon('x')}</button></div>
    <form class="stack" id="sa">
      ${moneyInput('sa-valor', old?.valor || 0, { autofocus: true })}
      <p class="small ink2" style="margin:0">Quanto já estava na conta no dia ${esc(fmtDate(addDays(de, -1)))}, antes do salário cair (o saldo do dia no extrato). Assim o app mostra o mesmo dinheiro que o banco. Não conta como renda.</p>
      <button class="btn" type="submit">Salvar</button>
      ${old ? '<button class="btn ghost" type="button" data-rm>Tirar</button>' : ''}
    </form>`);
  sheet.addEventListener('click', async (e) => {
    if (e.target.closest('[data-x]')) closeSheet();
    if (e.target.closest('[data-rm]') && old) { await D.remove(old.id); closeSheet(); toast('Saldo tirado'); }
  });
  $('#sa', sheet).addEventListener('submit', async (e) => {
    e.preventDefault();
    const v = parseMoney($('#sa-valor', sheet).value);
    if (v == null || v < 0) return;
    if (!v && old) await D.remove(old.id);
    else if (v) await D.save({ ...(old || { kind: 'renda', tipo: 'saldo', data: de, obs: 'Saldo antes do salário' }), valor: v });
    closeSheet();
    toast('Saldo salvo');
  });
}

// Freela: most of it goes to saving. The app nudges when curtir grows.
export function freelaSheet(ctx, renda) {
  const ix = D.ix();
  const g = D.settings().freelaGuardar ?? C.DEFAULTS.freelaGuardar;
  const s = C.separarFreela(renda.valor, g);
  const metas = (ix.meta || []).filter(m => !m.arquivada);
  let destino = metas[0]?.id || 'invest';
  const sheet = openSheet(`
    <div class="sheet-head"><h2 class="h3">Separar agora?</h2><button class="icon-btn" data-x aria-label="Fechar">${icon('x')}</button></div>
    <div class="stack">
      <p class="ink2 small" style="margin:0">Freela de ${money(renda.valor)}. Regra: ${esc(fmtPct(g))} para guardar e o resto para curtir. As contas do mês ficam com o salário.</p>
      <div class="field"><span class="lbl">Guardar</span>${moneyInput('fr-g', s.guardar, { big: false })}
        <div class="chips scroll">${chips([...metas.map(m => ({ id: m.id, nome: m.nome, ic: 'target' })), { id: 'invest', nome: 'Investimento', ic: 'sprout' }], destino, 'dc')}</div></div>
      <div class="field"><span class="lbl">Para curtir</span>${moneyInput('fr-c', s.curtir, { big: false })}</div>
      <div id="fr-msg" class="small"></div>
      <div id="fr-err" class="err" hidden></div>
      <button class="btn" data-ok>Separar</button>
      <button class="btn ghost" data-x>Depois</button>
    </div>`);
  const gEl = $('#fr-g', sheet);
  const cEl = $('#fr-c', sheet);
  const upd = (from) => {
    const a = parseMoney(from.value) || 0;
    const other = from === gEl ? cEl : gEl;
    other.value = fmtMoneyPlain(Math.max(0, renda.valor - a));
    const curtir = parseMoney(cEl.value) || 0;
    const pct = Math.round((curtir * TOTAL_BPS) / renda.valor);
    $('#fr-msg', sheet).innerHTML = curtir > s.curtir
      ? `<span class="warn">Curtir está em ${esc(fmtPct(pct))}. Guardando a regra, seriam ${money(curtir - s.curtir)} a mais para as metas.</span>`
      : curtir === 0 ? `<span class="good">${icon('check')} Tudo guardado. Arrasou!</span>` : '';
  };
  gEl.addEventListener('input', () => upd(gEl));
  cEl.addEventListener('input', () => upd(cEl));
  sheet.addEventListener('click', async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if ('x' in b.dataset) return closeSheet();
    if (b.dataset.dc) { destino = b.dataset.dc; $$('[data-dc]', sheet).forEach(x => x.classList.toggle('on', x.dataset.dc === destino)); return; }
    if ('ok' in b.dataset) {
      const guardar = parseMoney(gEl.value) || 0;
      const curtir = parseMoney(cEl.value) || 0;
      if (guardar + curtir !== renda.valor) {
        const er = $('#fr-err', sheet);
        er.textContent = `A soma precisa dar ${fmtMoney(renda.valor)} (está ${fmtMoney(guardar + curtir)}).`;
        er.hidden = false;
        return;
      }
      const recs = [];
      if (guardar > 0) recs.push({ kind: 'lanc', tipo: destino === 'invest' ? 'invest' : 'aporte', metaId: destino === 'invest' ? null : destino, valor: guardar, data: renda.data, voluntario: true, obs: 'Parte do freela' });
      recs.push({ ...renda, separado: true, curtir });
      await D.saveMany(recs);
      closeSheet();
      toast(`Separado. ${fmtMoney(guardar)} guardados, ${fmtMoney(curtir)} para curtir.`);
    }
  });
}

// ---------------------------------------------------------------- meta

export const SKETCHES = ['aviao', 'casa', 'mapa', 'cartao', 'lampada', 'hamburguer', 'grafico'];
const META_ICONS = [...SKETCHES, 'piggy', 'pulse', 'dumbbell', 'cap', 'car', 'heart', 'gift', 'sparkle'];

export function metaArt(icone) {
  if (SKETCHES.includes(icone)) return `<img class="art-img" src="assets/art/sketch/${icone}.png" alt="">`;
  return icon(icone || 'target');
}

export function metaForm(ctx, editing = null) {
  const st = { icone: editing?.icone || 'aviao' };
  const sheet = openSheet(`
    <div class="sheet-head"><h2 class="h3">${editing ? 'Editar meta' : 'Nova meta'}</h2><button class="icon-btn" data-x aria-label="Fechar">${icon('x')}</button></div>
    <form class="stack" id="mf">
      <div class="field"><label for="mf-nome">Nome</label><input class="input" id="mf-nome" required maxlength="40" value="${esc(editing?.nome || '')}" placeholder="Viagem"></div>
      <div class="field"><label for="mf-frase">Frase</label><input class="input" id="mf-frase" maxlength="60" value="${esc(editing?.frase || '')}" placeholder="Conhecer um lugar novo."></div>
      ${editing ? '' : `<div class="field"><label for="mf-ja">Já tenho guardado</label>${moneyInput('mf-ja', null, { big: false })}<span class="hint">O que já está guardado hoje (ex.: a reserva que você já tem). Não conta como guardado deste mês.</span></div>`}
      <div class="field"><label for="mf-alvo">Quanto quero juntar</label>${moneyInput('mf-alvo', editing?.alvo, { big: false })}</div>
      <div class="grid2">
        <div class="field"><label for="mf-prazo">Até quando</label><input class="input" type="month" id="mf-prazo" value="${esc(editing?.prazo || '')}"></div>
        <div class="field"><label for="mf-mensal">Por mês</label>${moneyInput('mf-mensal', editing?.aporteMensal ?? null, { big: false })}</div>
      </div>
      <div class="field"><span class="lbl">Desenho</span><div class="chips">${META_ICONS.map(i => `<button type="button" class="chip goal-ic ${i === st.icone ? 'on' : ''}" data-ic="${i}" aria-label="${i}">${SKETCHES.includes(i) ? `<img class="art-img" src="assets/art/sketch/${i}.png" alt="" style="width:26px;height:26px;object-fit:contain">` : icon(i)}</button>`).join('')}</div></div>
      <button class="btn" type="submit">Salvar</button>
      ${editing ? `<button class="btn outline" type="button" data-arq>${editing.arquivada ? 'Voltar para ativas' : 'Marcar como concluída'}</button><button class="btn danger" type="button" data-del>Apagar</button>` : ''}
    </form>`);
  sheet.addEventListener('click', async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if ('x' in b.dataset) return closeSheet();
    if (b.dataset.ic) { st.icone = b.dataset.ic; $$('[data-ic]', sheet).forEach(x => x.classList.toggle('on', x === b)); }
    if ('arq' in b.dataset) { await D.save({ ...editing, arquivada: !editing.arquivada }); closeSheet(); }
    if ('del' in b.dataset) {
      if (await confirmSheet('Apagar esta meta?', 'Os valores já guardados continuam nos lançamentos.', { ok: 'Apagar', danger: true })) { await D.remove(editing.id); ctx.go('#/metas'); }
    }
  });
  $('#mf', sheet).addEventListener('submit', async (e) => {
    e.preventDefault();
    const nome = $('#mf-nome', sheet).value.trim();
    if (!nome) return;
    const meta = await D.save({
      ...(editing || { kind: 'meta', desde: thisMonth() }),
      nome, frase: $('#mf-frase', sheet).value.trim(), icone: st.icone,
      alvo: parseMoney($('#mf-alvo', sheet).value) || 0,
      prazo: $('#mf-prazo', sheet).value || null,
      aporteMensal: parseMoney($('#mf-mensal', sheet).value) || 0,
    });
    const ja = editing ? 0 : parseMoney($('#mf-ja', sheet)?.value) || 0;
    if (ja > 0) await D.save({ kind: 'lanc', tipo: 'aporte', metaId: meta.id, valor: ja, data: today(), obs: 'Saldo inicial', inicial: true, pendente: false });
    closeSheet();
    toast('Meta salva');
  });
}

// ---------------------------------------------------------------- fixed cost / subscription

export function fixoForm(ctx, editing = null, preset = {}) {
  const st = { guardar: !!editing?.guardarAuto, metaId: editing?.metaId || null, catId: editing?.catId || preset.catId || null, anual: !!editing?.anual, assinatura: editing ? !!editing.assinatura : !!preset.assinatura, dias: new Set(editing?.diasSemana || []), diaria: !!(editing && C.porDiaria(editing)), cada: editing?.cada || 1, depois: editing ? !!(editing.depois || editing.fim) : true, fim: !!editing?.fim };
  const sheet = openSheet(`
    <div class="sheet-head"><h2 class="h3">${editing ? 'Editar conta fixa' : st.assinatura ? 'Nova assinatura' : 'Nova conta fixa'}</h2><button class="icon-btn" data-x aria-label="Fechar">${icon('x')}</button></div>
    <form class="stack" id="ff">
      <div class="field"><label for="ff-nome">Nome</label><input class="input" id="ff-nome" required maxlength="40" value="${esc(editing?.nome || preset.nome || '')}" placeholder="Aluguel, Spotify..."></div>
      <label class="switch"><span>É para guardar (automático)?<br><span class="hint">Transferência que o banco faz sozinho todo mês para a poupança ou um cofrinho. Conta como guardado, não como gasto.</span></span><input type="checkbox" id="ff-guardar" ${st.guardar ? 'checked' : ''}></label>
      <div class="field" id="ff-meta-f" ${st.guardar ? '' : 'hidden'}><span class="lbl">Vai para qual meta? <span class="muted">(opcional)</span></span><div class="chips" id="ff-metas"></div></div>
      <div class="field" id="ff-cat-f" ${st.guardar ? 'hidden' : ''}><span class="lbl">Categoria</span><div class="chips scroll" id="ff-cats"></div></div>
      <label class="switch" id="ff-diaria-l" ${st.guardar ? 'hidden' : ''}><span>Por diária?<br><span class="hint">Faxineira, cozinheira: paga a cada vez, em dias da semana</span></span><input type="checkbox" id="ff-diaria" ${st.diaria ? 'checked' : ''}></label>
      <div id="ff-dr" class="stack-sm" ${st.diaria ? '' : 'hidden'}>
        <div class="field"><span class="lbl">Em quais dias</span><div class="chips" id="ff-dias"></div></div>
        <div class="field"><span class="lbl">Com que frequência</span><div class="chips" id="ff-cada"></div></div>
        <div class="field" id="ff-pw" ${st.cada === 2 ? '' : 'hidden'}><label for="ff-prim">Uma data em que ela vem</label><input class="input" type="date" id="ff-prim" value="${editing?.primeira || ''}"><span class="hint">Pode ser a última ou a próxima vez. Daí o app conta semana sim, semana não.</span></div>
        <div class="field"><span class="lbl">Quando você paga</span><div class="chips" id="ff-quando"></div></div>
        <div class="field" id="ff-dpw" ${st.depois ? '' : 'hidden'}><label for="ff-diapg">Dia do pagamento</label><input class="input" id="ff-diapg" inputmode="numeric" value="${editing?.depois || editing?.fim ? editing.diaVenc || '' : ''}" placeholder="5"></div>
        <div class="field"><label for="ff-vez">Valor por diária</label>${moneyInput('ff-vez', editing?.valorVez ?? null, { big: false })}</div>
        <div class="small ink2" id="ff-prev"></div>
      </div>
      <label class="switch" id="ff-varia-l" ${st.diaria ? 'hidden' : ''}><span>O valor varia todo mês?<br><span class="hint">Luz, água, gás. O esperado vira a média dos últimos 3 meses pagos; o valor abaixo vale até lá.</span></span><input type="checkbox" id="ff-varia" ${editing?.varia ? 'checked' : ''}></label>
      <div class="grid2" id="ff-norm" ${st.diaria ? 'hidden' : ''}>
        <div class="field"><label for="ff-valor">Valor esperado</label>${moneyInput('ff-valor', editing?.valorPrevisto ?? preset.valor ?? null, { big: false })}</div>
        <div class="field"><label for="ff-dia">Dia do vencimento</label><input class="input" id="ff-dia" inputmode="numeric" value="${editing?.diaVenc || preset.dia || ''}" placeholder="10"></div>
      </div>
      <label class="switch" id="ff-ass-l" ${st.guardar ? 'hidden' : ''}><span>É uma assinatura?<br><span class="hint">Streaming, apps, nuvem, clube...</span></span><input type="checkbox" id="ff-ass" ${st.assinatura ? 'checked' : ''}></label>
      <div class="field"><label for="ff-desde">Começa em (mês)</label><input class="input" type="month" id="ff-desde" value="${esc(editing?.desde || preset.desde || thisMonth())}"><span class="hint">O primeiro mês em que esta conta conta. Meses antes dele ficam sem ela.</span></div>
      <label class="switch" id="ff-anual-l" ${st.diaria ? 'hidden' : ''}><span>Anual (IPVA, seguro...)<br><span class="hint">Vira uma provisão de 1/12 por mês</span></span><input type="checkbox" id="ff-anual" ${st.anual ? 'checked' : ''}></label>
      <div class="field" id="ff-mv" ${st.anual ? '' : 'hidden'}><label for="ff-mes">Mês do vencimento (1 a 12)</label><input class="input" id="ff-mes" inputmode="numeric" value="${editing?.mesVenc || ''}"></div>
      <button class="btn" type="submit">Salvar</button>
      ${editing ? '<button class="btn danger" type="button" data-del>Encerrar (cancelei)</button>' : ''}
    </form>`);
  const renderCats = () => {
    const cats = C.catsOf(D.ix(), 'fixo').filter(c => !c.arquivada);
    if (!st.catId || !cats.some(c => c.id === st.catId)) {
      st.catId = (st.assinatura && cats.find(c => /assinatura/i.test(c.nome))?.id) || cats.find(c => /^outros/i.test(c.nome))?.id || cats[0]?.id || null;
    }
    $('#ff-cats', sheet).innerHTML = chips(cats.map(c => ({ id: c.id, nome: c.nome, ic: c.icone })), st.catId, 'cat');
  };
  renderCats();
  const renderMetas = () => {
    const metas = (D.ix().meta || []).filter(m => !m.arquivada);
    $('#ff-metas', sheet).innerHTML = chips([{ id: '', nome: 'Nenhuma' }, ...metas.map(m => ({ id: m.id, nome: m.nome }))], st.metaId || '', 'meta');
  };
  renderMetas();
  // automatic savings: no category, no diária, no subscription, no yearly bill
  const modoGuardar = () => {
    for (const id of ['#ff-cat-f', '#ff-diaria-l', '#ff-ass-l', '#ff-anual-l', '#ff-varia-l']) $(id, sheet).hidden = st.guardar || (st.diaria && (id === '#ff-anual-l' || id === '#ff-varia-l'));
    $('#ff-meta-f', sheet).hidden = !st.guardar;
    if (st.guardar) {
      st.diaria = false; $('#ff-diaria', sheet).checked = false; $('#ff-dr', sheet).hidden = true; $('#ff-norm', sheet).hidden = false;
      st.anual = false; $('#ff-anual', sheet).checked = false; $('#ff-mv', sheet).hidden = true;
    }
  };
  $('#ff-guardar', sheet).addEventListener('change', (e) => { st.guardar = e.target.checked; modoGuardar(); });
  const DIAS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
  const DIAS_PL = ['domingos', 'segundas', 'terças', 'quartas', 'quintas', 'sextas', 'sábados'];
  const renderDias = () => {
    $('#ff-dias', sheet).innerHTML = DIAS.map((d, k) => `<button type="button" class="chip ${st.dias.has(k) ? 'on' : ''}" data-dow="${k}">${d}</button>`).join('');
    const vez = parseMoney($('#ff-vez', sheet).value) || 0;
    $('#ff-cada', sheet).innerHTML = chips([{ id: '1', nome: 'Toda semana' }, { id: '2', nome: 'Semana sim, semana não' }], String(st.cada), 'cada');
    $('#ff-pw', sheet).hidden = st.cada !== 2;
    $('#ff-quando', sheet).innerHTML = chips([{ id: 'fim', nome: 'No fim do mês' }, { id: 'depois', nome: 'No mês seguinte' }, { id: 'vez', nome: 'A cada diária' }], st.fim ? 'fim' : st.depois ? 'depois' : 'vez', 'quando');
    $('#ff-dpw', sheet).hidden = !st.depois;
    const dias = [...st.dias].sort();
    if (!dias.length) { $('#ff-prev', sheet).textContent = 'Escolha pelo menos um dia.'; return; }
    const prim = $('#ff-prim', sheet);
    if (st.cada === 2 && !prim.value) {
      // suggest the next of the chosen days
      for (let k = 0; k < 7; k++) { const d = addDays(today(), k); if (dias.includes(new Date(`${d}T12:00:00Z`).getUTCDay())) { prim.value = d; break; } }
    }
    const linha = (m) => {
      const ref = st.depois && !st.fim ? addMonths(m, -1) : m;
      const datas = C.datasNoMes(ref, dias, st.cada, prim.value || null);
      return `${st.depois && !st.fim ? `Paga em ${fmtMonthShort(m)}, por ${fmtMonthShort(ref)}` : st.fim ? `${fmtMonthShort(m)} (paga no fim do mês)` : fmtMonthShort(m)}: ${datas.length} ${dias.length === 1 ? DIAS_PL[dias[0]] : 'diárias'}${st.cada === 2 ? ` (dias ${datas.map(d => Number(d.slice(8))).join(', ')})` : ''}${vez ? ` = ${fmtMoney(datas.length * vez)}` : ''}`;
    };
    $('#ff-prev', sheet).innerHTML = [thisMonth(), addMonths(thisMonth(), 1), addMonths(thisMonth(), 2)].map(m => esc(linha(m))).join('<br>');
  };
  renderDias();
  $('#ff-vez', sheet).addEventListener('input', renderDias);
  $('#ff-prim', sheet).addEventListener('change', renderDias);
  $('#ff-diaria', sheet).addEventListener('change', (e) => {
    st.diaria = e.target.checked;
    $('#ff-dr', sheet).hidden = !st.diaria;
    $('#ff-norm', sheet).hidden = st.diaria;
    $('#ff-anual-l', sheet).hidden = st.diaria;
    $('#ff-varia-l', sheet).hidden = st.diaria;
    if (st.diaria) { st.anual = false; $('#ff-anual', sheet).checked = false; $('#ff-mv', sheet).hidden = true; }
  });
  sheet.addEventListener('click', async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if ('x' in b.dataset) return closeSheet();
    if (b.dataset.quando) { st.fim = b.dataset.quando === 'fim'; st.depois = st.fim || b.dataset.quando === 'depois'; renderDias(); return; }
    if (b.dataset.cada) { st.cada = Number(b.dataset.cada); renderDias(); return; }
    if (b.dataset.dow) { const k = Number(b.dataset.dow); if (st.dias.has(k)) st.dias.delete(k); else st.dias.add(k); renderDias(); return; }
    if (b.dataset.cat) { st.catId = b.dataset.cat; renderCats(); }
    if (b.dataset.meta != null && b.closest('#ff-metas')) { st.metaId = b.dataset.meta || null; renderMetas(); }
    if ('del' in b.dataset) {
      if (await confirmSheet('Encerrar esta conta?', 'Ela sai dos fixos a partir deste mês. Os pagamentos antigos continuam.', { ok: 'Encerrar', danger: true })) {
        await D.save({ ...editing, ate: addMonths(thisMonth(), -1) });
        closeSheet();
      }
    }
  });
  $('#ff-anual', sheet).addEventListener('change', (e) => { st.anual = e.target.checked; $('#ff-mv', sheet).hidden = !st.anual; });
  $('#ff', sheet).addEventListener('submit', async (e) => {
    e.preventDefault();
    const nome = $('#ff-nome', sheet).value.trim();
    if (!nome) return;
    if (hasCardNumber(nome)) return toast(NO_CARD);
    const vez = parseMoney($('#ff-vez', sheet).value) || 0;
    if (st.diaria && (!st.dias.size || !vez)) return toast('Escolha os dias e o valor por diária.');
    const prim = $('#ff-prim', sheet).value;
    if (st.diaria && st.cada === 2 && !/^\d{4}-\d{2}-\d{2}$/.test(prim)) return toast('Escolha uma data em que ela vem.');
    const { diasSemana, valorVez, cada, primeira, depois, fim, ...resto } = editing || { kind: 'fixo' };
    const desde = /^\d{4}-\d{2}$/.test($('#ff-desde', sheet).value) ? $('#ff-desde', sheet).value : (editing?.desde || preset.desde || thisMonth());
    await D.save({
      ...resto,
      desde, nome, catId: st.guardar ? null : st.catId,
      guardarAuto: st.guardar, metaId: st.guardar ? st.metaId : null,
      valorPrevisto: st.diaria ? vez : parseMoney($('#ff-valor', sheet).value) || 0,
      diaVenc: st.diaria ? (st.depois ? Math.min(31, Math.max(1, parseInt($('#ff-diapg', sheet).value, 10) || 5)) : 1) : Math.min(31, Math.max(1, parseInt($('#ff-dia', sheet).value, 10) || 1)),
      ...(st.diaria ? { diasSemana: [...st.dias].sort(), valorVez: vez, ...(st.cada === 2 ? { cada: 2, primeira: prim } : {}), ...(st.fim ? { fim: true } : st.depois ? { depois: true } : {}) } : {}),
      assinatura: !st.guardar && $('#ff-ass', sheet).checked,
      varia: !st.diaria && !st.guardar && $('#ff-varia', sheet).checked,
      anual: st.anual, mesVenc: st.anual ? Math.min(12, Math.max(1, parseInt($('#ff-mes', sheet).value, 10) || 1)) : null,
    });
    closeSheet();
    toast('Salvo');
  });
}

// ---------------------------------------------------------------- categories

export function catForm(ctx, editing = null) {
  const st = { grupo: editing?.grupo || 'variavel', icone: editing?.icone || 'dots' };
  const ICS = ['cart', 'bag', 'fork', 'coffee', 'phone', 'car', 'bus', 'fuel', 'pill', 'pulse', 'sparkle', 'shirt', 'ticket', 'plane', 'gift', 'sofa', 'home', 'bolt', 'wifi', 'play', 'dumbbell', 'book', 'cap', 'paw', 'heart', 'star', 'receipt', 'dots'];
  const sheet = openSheet(`
    <div class="sheet-head"><h2 class="h3">${editing ? 'Editar categoria' : 'Nova categoria'}</h2><button class="icon-btn" data-x aria-label="Fechar">${icon('x')}</button></div>
    <form class="stack" id="cf">
      <div class="field"><label for="cf-nome">Nome</label><input class="input" id="cf-nome" required maxlength="30" value="${esc(editing?.nome || '')}"></div>
      <div class="field"><span class="lbl">Tipo</span><div class="chips">${chips([{ id: 'variavel', nome: 'Do dia a dia' }, { id: 'fixo', nome: 'Conta fixa' }], st.grupo, 'grupo')}</div></div>
      <div class="field"><label for="cf-pai">Dentro do grupo</label><select class="input" id="cf-pai"><option value="">Nenhum (categoria principal)</option>${C.catsOf(D.ix()).filter(c => !c.pai && c.id !== editing?.id && !c.arquivada).map(c => `<option value="${c.id}" ${editing?.pai === c.id ? 'selected' : ''}>${esc(c.nome)}</option>`).join('')}</select>
        <span class="hint">Ex.: Mercadinhos dentro de Alimentação. Os relatórios somam o grupo e mostram o detalhe.</span></div>
      <label class="switch"><span>Cobrado todo mês?<br><span class="hint">Ex.: plano de saúde da Rajah no cartão. Conta como custo recorrente, que o salário precisa cobrir.</span></span><input type="checkbox" id="cf-rec" ${editing?.recorrente ? 'checked' : ''}></label>
      <label class="switch"><span>É um extra (não essencial)?<br><span class="hint">Conta no Guardado x Extras. Saúde e farmácia nunca são extras.</span></span><input type="checkbox" id="cf-extra" ${editing?.extra ? 'checked' : ''}></label>
      <div class="field"><span class="lbl">Ícone</span><div class="chips">${ICS.map(i => `<button type="button" class="chip ${i === st.icone ? 'on' : ''}" data-ic="${i}" aria-label="${i}">${catIcon({ icone: i })}</button>`).join('')}</div></div>
      <button class="btn" type="submit">Salvar</button>
      ${editing ? `<button class="btn danger" type="button" data-arq>${editing.arquivada ? 'Desarquivar' : 'Arquivar'}</button>` : ''}
    </form>`);
  sheet.addEventListener('click', async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if ('x' in b.dataset) return closeSheet();
    if (b.dataset.grupo) { st.grupo = b.dataset.grupo; $$('[data-grupo]', sheet).forEach(x => x.classList.toggle('on', x === b)); }
    if (b.dataset.ic) { st.icone = b.dataset.ic; $$('[data-ic]', sheet).forEach(x => x.classList.toggle('on', x === b)); }
    if ('arq' in b.dataset) { await D.save({ ...editing, arquivada: !editing.arquivada }); closeSheet(); }
  });
  $('#cf', sheet).addEventListener('submit', async (e) => {
    e.preventDefault();
    const nome = $('#cf-nome', sheet).value.trim();
    if (!nome) return;
    const pai = $('#cf-pai', sheet).value || null;
    const grupo = pai ? (D.get(pai)?.grupo || st.grupo) : st.grupo;
    await D.save({ ...(editing || { kind: 'cat', ordem: 100 }), nome, grupo, icone: st.icone, extra: $('#cf-extra', sheet).checked, recorrente: $('#cf-rec', sheet).checked, pai });
    closeSheet();
    toast('Categoria salva');
  });
}

// ---------------------------------------------------------------- payment methods

export function pagtoForm(ctx, editing = null) {
  const st = { tipo: editing?.tipo || 'credito' };
  const sheet = openSheet(`
    <div class="sheet-head"><h2 class="h3">${editing ? 'Editar' : 'Nova forma de pagamento'}</h2><button class="icon-btn" data-x aria-label="Fechar">${icon('x')}</button></div>
    <form class="stack" id="pf">
      <div class="field"><label for="pf-nome">Apelido</label><input class="input" id="pf-nome" maxlength="30" required value="${esc(editing?.nome || '')}" placeholder="Crédito roxinho"></div>
      <div class="chips">${[['credito', 'Crédito'], ['debito', 'Débito'], ['pix', 'Pix'], ['dinheiro', 'Dinheiro']].map(([k, l]) => `<button type="button" class="chip ${st.tipo === k ? 'on' : ''}" data-tipo="${k}">${l}</button>`).join('')}</div>
      <div class="grid2" id="pf-dias" ${st.tipo === 'credito' ? '' : 'hidden'}>
        <div class="field"><label for="pf-f">Dia que fecha</label><input class="input" id="pf-f" inputmode="numeric" value="${editing?.fechamento || ''}"></div>
        <div class="field"><label for="pf-v">Dia que vence</label><input class="input" id="pf-v" inputmode="numeric" value="${editing?.vencimento || ''}"></div>
      </div>
      <span class="hint">Nunca coloque número de cartão ou conta.</span>
      <button class="btn" type="submit">Salvar</button>
      ${editing ? '<button class="btn danger" type="button" data-del>Apagar</button>' : ''}
    </form>`);
  sheet.addEventListener('click', async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if ('x' in b.dataset) return closeSheet();
    if (b.dataset.tipo) { st.tipo = b.dataset.tipo; $$('[data-tipo]', sheet).forEach(x => x.classList.toggle('on', x === b)); $('#pf-dias', sheet).hidden = st.tipo !== 'credito'; }
    if ('del' in b.dataset) { await D.remove(editing.id); closeSheet(); }
  });
  $('#pf', sheet).addEventListener('submit', async (e) => {
    e.preventDefault();
    const n = $('#pf-nome', sheet).value.trim();
    if (!n) return;
    if (/\d{4,}/.test(n)) return toast(NO_CARD);
    const dia = (id) => { const v = parseInt($(id, sheet).value, 10); return v >= 1 && v <= 31 ? v : null; };
    await D.save({ ...(editing || { kind: 'pagto' }), nome: n, tipo: st.tipo, fechamento: st.tipo === 'credito' ? dia('#pf-f') : null, vencimento: st.tipo === 'credito' ? dia('#pf-v') : null });
    closeSheet();
  });
}

// ---------------------------------------------------------------- a subscription the app found

export const nomeBonito = (t) => String(t || '').toLowerCase().replace(/\s+/g, ' ').trim().replace(/(^|\s)\S/g, (c) => c.toUpperCase()).slice(0, 40);

// Found on the card bill: keep it (and edit it later), say I cancelled it, or say it is not one.
export function assinaturaDetectadaSheet(ctx, d) {
  const valor = Number(d.valor) || 0;
  // the charge's own category when it is a bill category (Academia e aulas), else Assinaturas
  const cats = C.catsOf(D.ix(), 'fixo').filter(c => !c.arquivada);
  const catInicial = cats.find(c => c.id === d.cat)?.id || cats.find(c => /assinatura/i.test(c.nome))?.id || cats[0]?.id || '';
  const sheet = openSheet(`
    <div class="sheet-head"><h2 class="h3">${esc(d.nome)}</h2><button class="icon-btn" data-x aria-label="Fechar">${icon('x')}</button></div>
    <div class="stack">
      <p class="small ink2" style="margin:0">${money(valor)} por mês · ${money(valor * 12)} por ano. Achei no cartão: mesmo valor, todo mês.</p>
      <div class="field"><label for="ad-nome">Nome</label><input class="input" id="ad-nome" maxlength="40" value="${esc(nomeBonito(d.nome))}"></div>
      <div class="field"><label for="ad-cat">Categoria</label><select class="input" id="ad-cat">${cats.map(c => `<option value="${c.id}" ${c.id === catInicial ? 'selected' : ''}>${esc(c.nome)}</option>`).join('')}</select></div>
      <button class="btn" data-ad="salvar">${icon('repeat')} Salvar como assinatura</button>
      <span class="hint">Vira uma assinatura que dá para editar (nome, valor, dia). A cobrança do cartão fica ligada a ela, sem contar duas vezes.</span>
      <button class="btn outline" data-ad="cancelei">Cancelei</button>
      <span class="hint">Sai da lista e não conta mais nos próximos meses. O que já foi cobrado continua nos gastos.</span>
      <button class="btn ghost" data-ad="nao">Não é assinatura</button>
    </div>`);
  sheet.addEventListener('click', async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if ('x' in b.dataset) return closeSheet();
    const acao = b.dataset.ad;
    if (!acao) return;
    if (acao === 'nao') {
      const lista = D.settings().naoAssinaturas || [];
      await D.saveSettings({ naoAssinaturas: [...new Set([...lista, d.chave])].slice(-200) });
      closeSheet();
      return toast('Ok, não é assinatura');
    }
    const nome = $('#ad-nome', sheet).value.trim() || nomeBonito(d.nome);
    if (hasCardNumber(nome)) return toast(NO_CARD);
    const ix = D.ix();
    const catId = $('#ad-cat', sheet).value || C.catsOf(ix, 'fixo').find(c => /assinatura/i.test(c.nome))?.id || null;
    const ant = addMonths(thisMonth(), -1);
    await D.save({
      kind: 'fixo', nome, catId, valorPrevisto: valor, diaVenc: Math.min(31, Math.max(1, Number(d.dia) || 1)), assinatura: true, cobranca: d.chave,
      ...(acao === 'cancelei' ? { desde: ant, ate: ant } : { desde: thisMonth() }),
    });
    closeSheet();
    toast(acao === 'cancelei' ? `${nome}: cancelada` : `${nome} salva. Toque nela para editar.`);
  });
}
