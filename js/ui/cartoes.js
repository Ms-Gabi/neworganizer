// Credit cards, bills, installments, the 12-month limit view, the first
// setup (my real data, nothing made up) and the Google Sheet connection.

import * as D from '../data.js';
import * as C from '../core/calc.js';
import * as Sync from '../sync.js';
import { parseMoney, fmtMoney, fmtPct } from '../core/money.js';
import { today, mesDe, monthOf, addMonths, dateIn, fmtDate, fmtDateShort, fmtMonthShort, thisMonth } from '../core/dates.js';
import { icon } from './icons.js';
import { esc, money, pct, bar, topbar, notice, $, $$ } from './dom.js';
import { catIcon, tone } from './views.js';
import { moneyInput, chips } from './forms.js';
import { openSheet, closeSheet, toast, confirmSheet } from './overlay.js';
import { importarSheet } from './importar.js';

const STATUS = {
  paga: ['good', 'paga'], atrasada: ['bad', 'atrasada'], fechada: ['warn', 'fechada, a pagar'], aberta: ['', 'aberta'], futura: ['', 'futura'],
};
const tag = (st) => `<span class="tag ${STATUS[st][0]}">${STATUS[st][1]}</span>`;
const faturaLink = (f) => `#/fatura/${f.cartao.id}~${f.vence}`;

// ================================================================ Cartões (tab)

export function cartoesScreen() {
  const ix = D.ix();
  const hoje = today();
  const r = C.faturasResumo(ix, hoje);
  const ativos = C.parcelamentosAtivos(ix, hoje);
  const semDias = (ix.pagto || []).filter(p => p.tipo === 'credito' && (!p.fechamento || !p.vencimento));

  const cards = r.porCartao.map(c => {
    const pagar = c.aPagar;
    const prox = c.faturas.filter(f => f.status === 'futura' && f.total > 0).slice(0, 4);
    const at = c.atual;
    return `<div class="card">
      <div class="card-title"><h3>${esc(c.cartao.nome)}</h3><button class="link" data-act="editcartao" data-id="${c.cartao.id}">${icon('edit')}</button></div>
      ${pagar.map(f => `<div class="item">
        <button class="grow" data-act="go" data-to="${faturaLink(f)}" style="border:0;background:none;text-align:left;padding:0">
          <div class="t">${money(f.falta)} ${tag(f.status)}</div><div class="s">vence ${esc(fmtDate(f.vence))}${f.pago ? ` · já pagou ${esc(fmtMoney(f.pago))}` : ''}</div></button>
        <button class="btn small" data-act="pagarfatura" data-id="${c.cartao.id}" data-vence="${f.vence}">Paguei</button></div>`).join('')}
      ${at ? `<button class="item" data-act="go" data-to="${faturaLink(at)}">
        <div class="grow"><div class="t">Fatura aberta: ${money(at.total)}</div><div class="s">fecha ${esc(fmtDate(at.fecha))} · vence ${esc(fmtDate(at.vence))}</div></div>${icon('right', 'chev')}</button>` : ''}
      ${prox.length ? `<div class="small muted" style="margin-top:8px">Já vão cair (parcelas):</div>
        <div class="chips" style="margin-top:6px">${prox.map(f => `<button class="chip" data-act="go" data-to="${faturaLink(f)}">${esc(fmtMonthShort(monthOf(f.vence)))} <b class="num">${esc(fmtMoney(f.total, { short: true }))}</b></button>`).join('')}</div>` : ''}
      <div class="row between small ink2" style="margin-top:10px"><span>Total que ainda deve neste cartão</span><b class="${c.atrasado ? 'bad' : ''}">${money(c.deve)}</b></div>
      <div class="btns" style="margin-top:10px"><button class="btn outline small" data-act="importarpdf" data-id="${c.cartao.id}">${icon('upload')} Importar fatura (PDF)</button><button class="btn ghost small" data-act="saldocartao" data-id="${c.cartao.id}">Sem PDF: digitar</button></div>
    </div>`;
  }).join('');

  const html = `
    <div class="row between" style="margin:6px 0 12px"><h1 class="h1">Cartões</h1><button class="icon-btn" data-act="novocartao" aria-label="Novo cartão" style="background:var(--accent-soft);color:var(--primary)">${icon('plus')}</button></div>
    <div class="stack">
      <div class="card summary">
        <div class="head"><span>Faturas acumuladas</span>${r.atrasado ? '<span class="tag bad">tem atraso</span>' : ''}</div>
        <div class="big ${r.atrasado ? 'bad' : ''}">${money(r.deve)}</div>
        <div class="small ink2">Tudo que ainda falta pagar nos cartões, contando as parcelas que vão cair nos próximos meses.</div>
        ${r.atrasado ? `<div class="small bad" style="margin-top:6px">${money(r.atrasado)} de faturas que já venceram.</div>` : ''}
      </div>
      ${C.cartoes(ix).length ? tetoCard(ix, hoje) : ''}
      ${semDias.length ? notice(`Informe o dia que fecha e o dia que vence de <b>${esc(semDias.map(p => p.nome).join(', '))}</b>.`, { ic: 'card', kind: 'warn', act: 'editcartao', data: `data-id="${semDias[0].id}"` }) : ''}
      ${cards || `<div class="card lock">${icon('card')}<p class="small">Nenhum cartão ainda. Cadastre com o dia que fecha e o dia que vence (só um apelido, nunca o número).</p><button class="btn small" data-act="novocartao">${icon('plus')} Cartão</button></div>`}
      ${parcelamentosCard(ativos)}
      ${proximosMesesCard(ix, hoje)}
    </div>`;
  return { html };
}

// ================================================================ card ceiling

// The diagnosis comes first: the ceiling opens when it ends (or if there is none).
export function diagDoTeto(hoje = today()) {
  return C.diagnostico(D.settings().diagnosticoInicio, hoje);
}

function tetoCard(ix, hoje) {
  const d = diagDoTeto(hoje);
  const liberado = !d || d.concluido;
  const t = C.tetoDoCartao(ix, hoje, liberado ? D.settings().tetoCartao : 0);
  const fut = C.faturasComprometidas(ix, hoje, 3).filter(f => f.total > 0);
  const linha = (rot, v, extra = '') => v ? `<div class="kv"><span>${rot}${extra}</span><span>${money(v)}</span></div>` : '';
  return `<div class="card">
    <div class="card-title"><h3>Teto do cartão</h3>${liberado ? `<button class="link" data-act="tetocartao">${icon('edit')} ${t.teto ? 'Mudar' : 'Definir'}</button>` : ''}</div>
    <div class="small ink2" style="margin:0 0 8px">Próxima fatura até agora${t.vence ? ` (fecha ${esc(fmtDateShort(t.fecha))}, vence ${esc(fmtDateShort(t.vence))})` : ''}:</div>
    <div class="mid">${money(t.total)}${t.teto ? `<span class="small muted"> de ${money(t.teto)}</span>` : ''}</div>
    ${t.teto ? `<div style="margin:10px 0 6px">${bar(t.total, t.teto, { lg: true })}</div>
      <div class="small ${t.alerta === 'passou' ? 'bad' : t.alerta === 'perto' ? 'warn' : 'good'}">${t.livre >= 0 ? `Ainda dá para gastar ${money(t.livre)} no cartão até o fechamento.` : `Passou ${money(-t.livre)} do teto.`}</div>` : ''}
    <div class="stack-sm" style="margin-top:10px">
      ${linha('Compras', t.compras)}${linha('Parcelas', t.parcelas)}${linha('Recorrentes que ainda vão cair', t.recorrentes)}${t.faltam.length ? `<div class="hint" style="margin-top:-4px">${esc(t.faltam.map(f => f.nome).join(', '))}</div>` : ''}
    </div>
    ${fut.length ? `<div class="small muted" style="margin-top:10px">Já comprometido nas próximas, antes de qualquer compra nova (parcelas + recorrentes):</div>
      <div class="chips" style="margin-top:6px">${fut.map(f => `<span class="chip">${esc(fmtMonthShort(f.mes))} <b class="num">${esc(fmtMoney(f.total, { short: true }))}</b></span>`).join('')}</div>` : ''}
    ${liberado ? (t.teto ? '' : '<p class="small ink2" style="margin:8px 0 0">Defina um teto: o máximo que você quer que venha na fatura.</p>')
      : `<p class="small ink2" style="margin:8px 0 0">${icon('lock')} O teto libera no fim do diagnóstico, em ${esc(fmtDate(C.diagnostico(D.settings().diagnosticoInicio, hoje).fim))}. Primeiro entender, depois planejar.</p>`}
  </div>`;
}

export function tetoSheet() {
  const ix = D.ix();
  const d = diagDoTeto();
  const sugestao = d ? C.sugerirTeto(ix, d.inicio, d.fim) : 0;
  const atual = D.settings().tetoCartao || 0;
  const sheet = openSheet(`
    <div class="sheet-head"><h2 class="h3">Teto do cartão</h2><button class="icon-btn" data-x aria-label="Fechar">${icon('x')}</button></div>
    <form class="stack" id="tt">
      <p class="small ink2" style="margin:0">O máximo que você quer que venha na fatura do mês, somando todos os cartões: compras, parcelas e recorrentes (academia, assinaturas).</p>
      ${moneyInput('tt-v', atual || sugestao || null, { autofocus: true })}
      ${sugestao ? `<div class="small ink2">Sugestão pelo diagnóstico: <b>${money(sugestao)}</b> (o que foi no cartão em 30 dias, com os extras 15% mais baixos).</div>` : ''}
      <button class="btn" type="submit">Salvar</button>
      ${atual ? '<button class="btn ghost" type="button" data-tirar>Tirar o teto</button>' : ''}
    </form>`);
  sheet.addEventListener('click', async (e) => {
    if (e.target.closest('[data-x]')) return closeSheet();
    if (e.target.closest('[data-tirar]')) { await D.saveSettings({ tetoCartao: 0 }); closeSheet(); toast('Teto tirado'); }
  });
  $('#tt', sheet).addEventListener('submit', async (e) => {
    e.preventDefault();
    const v = parseMoney($('#tt-v', sheet).value) || 0;
    if (v <= 0) return;
    await D.saveSettings({ tetoCartao: v });
    closeSheet();
    toast('Teto salvo');
  });
}

// Where the next installment is: the closed bill still to pay, the open one...
function ondeParcela(a) {
  if (!a.cartao) return `em ${fmtDate(a.proximaVence)}`;
  if (a.proximaStatus === 'atrasada') return 'na fatura atrasada';
  if (a.proximaStatus === 'fechada') return 'na fatura fechada (a pagar)';
  if (a.proximaStatus === 'aberta') return 'na fatura aberta';
  return `na fatura de ${fmtDate(a.proximaVence)}`;
}

export function parcelamentosCard(ativos, { titulo = 'Parcelamentos' } = {}) {
  const cm = C.catMap(D.ix());
  const total = ativos.reduce((a, x) => a + x.falta, 0);
  return `<div class="card">
    <div class="card-title"><h3>${titulo}</h3><button class="link" data-act="parcexistente">${icon('plus')} Já existia</button></div>
    ${ativos.length ? `<div>${ativos.map(a => `<button class="drop-row" data-act="edit" data-id="${a.parc.id}" style="width:100%;background:none;border-left:0;border-right:0;border-top:0;text-align:left">
      <div class="icirc sm ${tone(a.parc.catId)}">${catIcon(cm.get(a.parc.catId))}</div>
      <div class="grow"><div class="t ellipsis">${esc(a.parc.obs || cm.get(a.parc.catId)?.nome || 'Parcelado')}</div><div class="s">${esc(D.get(a.parc.pagto)?.nome || 'sem cartão')} · ${a.atual}ª de ${a.n} ${esc(ondeParcela(a))}<br>${a.restantes === 1 ? 'é a última' : `última na ${a.cartao ? 'fatura de' : 'data'} ${esc(fmtDate(a.ultimaVence))}`}</div></div>
      <div class="r"><div class="t">${money(a.valorMes)}<span class="small muted">/mês</span></div><div class="s">faltam ${esc(fmtMoney(a.falta))}</div></div>
    </button>`).join('')}</div>
    <div class="row between small ink2" style="margin-top:10px"><span>Ainda vai sair em parcelas</span><b>${money(total)}</b></div>` : '<div class="small muted">Nenhum parcelamento. Se já existe algum de antes, toque em "Já existia".</div>'}
  </div>`;
}

// Every coming month: salary minus fixed bills minus installments.
export function proximosMesesCard(ix, hoje, { meses = 12, extra = null } = {}) {
  const m = C.proximosMeses(ix, mesDe(hoje), meses, extra);
  const base = m.find(x => x.base > 0)?.base || 0;
  if (!base) return `<div class="card"><div class="card-title"><h3>Próximos ${meses} meses</h3></div>${notice('Coloque seu <b>salário</b> para ver quanto dele as contas fixas e as parcelas já levam em cada mês.', { ic: 'coins', act: 'base' })}</div>`;
  return `<div class="card">
    <div class="card-title"><h3>Próximos ${meses} meses</h3></div>
    <p class="small ink2" style="margin:0 0 8px">Quanto do salário as contas fixas, as parcelas (no mês em que a fatura vence) e as faturas que já existiam levam. O resto é o que sobra para o dia a dia e para guardar.</p>
    <div class="legend" style="margin-bottom:8px"><span><i class="c-fixo"></i>Fixos</span><span><i class="c-parc"></i>Parcelas</span>${m.some(x => x.antigas) ? '<span><i class="c-ant"></i>Faturas de antes</span>' : ''}${extra ? '<span><i style="background:var(--bad)"></i>Esta compra</span>' : ''}</div>
    ${m.map(x => {
      const w = (v) => (x.base > 0 ? Math.min(100, (v / x.base) * 100).toFixed(1) : 0);
      return `<div style="padding:7px 0;border-bottom:1px dashed var(--line)">
        <div class="row between small"><b>${esc(fmtMonthShort(x.mes))}</b><span class="${x.estoura ? 'bad' : 'ink2'}">${x.estoura ? `passa do salário em ${money(-x.livre)}` : `sobra ${money(x.livre)}`}</span></div>
        <div class="stackbar" style="height:9px;margin-top:5px"><i class="c-fixo" style="width:${w(x.fixos)}%"></i><i class="c-parc" style="width:${w(x.parcelas - x.novo)}%"></i><i class="c-ant" style="width:${w(x.antigas)}%"></i>${x.novo ? `<i style="width:${w(x.novo)}%;background:var(--bad)"></i>` : ''}</div>
      </div>`;
    }).join('')}
  </div>`;
}

// ================================================================ one bill

export function faturaScreen(ctx, id) {
  const ix = D.ix();
  const [cid, vence] = String(id || '').split('~');
  const cartao = D.get(cid);
  if (!cartao || !vence) return { html: `${topbar('Fatura')}<div class="empty">Fatura não encontrada.</div>` };
  const f = C.faturasDoCartao(ix, cartao, today()).find(x => x.vence === vence);
  if (!f) return { html: `${topbar(cartao.nome)}<div class="empty">Nada nesta fatura.</div>` };
  const cm = C.catMap(ix);
  const html = `${topbar(cartao.nome)}
    <div class="stack">
      <div class="card summary">
        <div class="head"><span>Vence ${esc(fmtDate(f.vence))}</span>${tag(f.status)}</div>
        <div class="big">${money(f.total)}</div>
        ${f.pago ? `${bar(f.pago, f.total, { cls: 'good', lg: true })}<div class="row between small ink2" style="margin-top:8px"><span>Pago ${money(f.pago)}</span><span>falta ${money(f.falta)}</span></div>` : `<div class="small ink2">fecha ${esc(fmtDate(f.fecha))}</div>`}
      </div>
      ${f.falta > 0 && f.status !== 'futura' ? `<button class="btn" data-act="pagarfatura" data-id="${cartao.id}" data-vence="${f.vence}">Paguei esta fatura</button>` : ''}
      ${f.status !== 'futura' ? `<button class="btn outline" data-act="importarpdf" data-id="${cartao.id}" data-vence="${f.vence}">${icon('upload')} Importar fatura (PDF)</button>` : ''}
      <div class="card"><div class="card-title"><h3>Compras</h3><span class="small ink2">${money(f.compras)}</span></div>
        ${f.inicial ? `<button class="item" data-act="saldoinicial" data-id="${cartao.id}" data-vence="${f.vence}"><div class="icirc sm ic-c3">${icon('receipt')}</div><div class="grow"><div class="t">Já estava na fatura</div><div class="s">valor informado no começo</div></div><div class="amt">${money(f.inicial)}</div></button>` : ''}
        ${f.itens.length ? `<div class="list">${f.itens.map(i => `<button class="item" data-act="edit" data-id="${i.id}">
          <div class="icirc sm ${tone(i.catId)}">${catIcon(cm.get(i.catId))}</div>
          <div class="grow"><div class="t ellipsis">${esc(i.obs || cm.get(i.catId)?.nome || 'Compra')}</div><div class="s">${esc(fmtDateShort(i.data))}${i._k === 'parc' ? ` · parcela ${i.i}/${i.n}` : ''}</div></div>
          <div class="amt">${money(i.valor)}</div></button>`).join('')}</div>` : (f.inicial ? '' : '<div class="small muted">Nenhuma compra registrada nesta fatura.</div>')}
      </div>
      ${f.pagamentos.length ? `<div class="card"><div class="card-title"><h3>Pagamentos</h3></div><div class="list">${f.pagamentos.map(p => `<button class="item" data-act="apagarpagfat" data-id="${p.id}"><div class="grow"><div class="t">${esc(fmtDate(p.data))}</div><div class="s">toque para desfazer</div></div><div class="amt good">${money(p.valor)}</div></button>`).join('')}</div></div>` : ''}
      <p class="hint center">Confira com o app do banco. Se faltar alguma compra, lance com este cartão em "Como pagou".</p>
    </div>`;
  return { html };
}

export function pagarFaturaSheet(ctx, cartaoId, vence) {
  const cartao = D.get(cartaoId);
  const f = C.faturasDoCartao(D.ix(), cartao, today()).find(x => x.vence === vence);
  if (!f) return;
  const sheet = openSheet(`
    <div class="sheet-head"><h2 class="h3">Paguei a fatura</h2><button class="icon-btn" data-x aria-label="Fechar">${icon('x')}</button></div>
    <form class="stack" id="pgf">
      <p class="small ink2" style="margin:0">${esc(cartao.nome)}, vence ${esc(fmtDate(vence))}. Falta ${money(f.falta)}.</p>
      ${moneyInput('pgf-v', f.falta, { autofocus: true })}
      <div class="field"><label for="pgf-d">Pago em</label><input class="input" type="date" id="pgf-d" value="${today()}"></div>
      <div id="pgf-msg" class="small"></div>
      <button class="btn" type="submit">Salvar pagamento</button>
    </form>`);
  const v = $('#pgf-v', sheet);
  const msg = () => {
    const x = parseMoney(v.value) || 0;
    $('#pgf-msg', sheet).innerHTML = x > 0 && x < f.falta ? `<span class="warn">Pagando menos, ${money(f.falta - x)} continuam em aberto (e o banco cobra juros altos no rotativo).</span>` : '';
  };
  v.addEventListener('input', msg);
  sheet.addEventListener('click', (e) => { if (e.target.closest('[data-x]')) closeSheet(); });
  $('#pgf', sheet).addEventListener('submit', async (e) => {
    e.preventDefault();
    const x = parseMoney(v.value);
    if (!x || x <= 0) return;
    await D.save({ kind: 'pagfat', pagto: cartaoId, vence, valor: x, data: $('#pgf-d', sheet).value || today() });
    closeSheet();
    toast(x >= f.falta ? 'Fatura paga!' : `Pagamento salvo. Faltam ${fmtMoney(f.falta - x)}.`);
  });
}

// ================================================================ card form (with what is already on it)

export function cartaoForm(ctx, editing = null) {
  const hoje = today();
  const sheet = openSheet(`
    <div class="sheet-head"><h2 class="h3">${editing ? 'Editar cartão' : 'Novo cartão de crédito'}</h2><button class="icon-btn" data-x aria-label="Fechar">${icon('x')}</button></div>
    <form class="stack" id="cc">
      <div class="field"><label for="cc-nome">Apelido</label><input class="input" id="cc-nome" maxlength="30" required value="${esc(editing?.nome || '')}" placeholder="Roxinho, Cartão do trabalho..."></div>
      <div class="grid2">
        <div class="field"><label for="cc-f">Dia que fecha</label><input class="input" id="cc-f" inputmode="numeric" required value="${editing?.fechamento || ''}" placeholder="25"></div>
        <div class="field"><label for="cc-v">Dia que vence</label><input class="input" id="cc-v" inputmode="numeric" required value="${editing?.vencimento || ''}" placeholder="5"></div>
      </div>
      <span class="hint">Nunca coloque o número do cartão.</span>
      <div id="cc-err" class="err" hidden></div>
      <button class="btn" type="submit">Salvar</button>
      ${editing ? '<button class="btn danger" type="button" data-del>Apagar cartão</button>' : ''}
    </form>`);
  sheet.addEventListener('click', async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if ('x' in b.dataset) return closeSheet();
    if ('del' in b.dataset && await confirmSheet('Apagar este cartão?', 'Apaga o cartão, os valores digitados das faturas, os pagamentos e as compras importadas do PDF dele. Compras que você lançou à mão continuam nos lançamentos.', { ok: 'Apagar cartão', danger: true })) {
      const ix = D.ix();
      const ids = [editing.id,
        ...(ix.faturaInicial || []).filter(f => f.pagto === editing.id).map(f => f.id),
        ...(ix.pagfat || []).filter(f => f.pagto === editing.id).map(f => f.id),
        ...[...(ix.lanc || []), ...(ix.parc || [])].filter(r => r.pagto === editing.id && r.origem === 'pdf').map(r => r.id)];
      await D.removeMany(ids);
      closeSheet();
      toast('Cartão apagado');
    }
  });
  $('#cc', sheet).addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = $('#cc-err', sheet);
    const nome = $('#cc-nome', sheet).value.trim();
    const dia = (id) => { const v = parseInt($(id, sheet).value, 10); return v >= 1 && v <= 31 ? v : null; };
    const fechamento = dia('#cc-f');
    const vencimento = dia('#cc-v');
    if (!nome) return;
    if (/\d{4,}/.test(nome)) { err.textContent = 'Parece um número de cartão. Use só um apelido.'; err.hidden = false; return; }
    if (!fechamento || !vencimento || fechamento === vencimento) { err.textContent = 'Informe o dia que fecha e o dia que vence (de 1 a 31, diferentes).'; err.hidden = false; return; }
    const card = await D.save({ ...(editing || { kind: 'pagto' }), nome, tipo: 'credito', fechamento, vencimento });
    closeSheet();
    toast('Cartão salvo');
    // a new card: its last closed bill (PDF) brings purchases and installments at once
    if (!editing) {
      const aberta = C.faturaDe(today(), fechamento, vencimento);
      setTimeout(() => importarSheet(ctx, card.id, dateIn(addMonths(monthOf(aberta), -1), vencimento), { novo: true }), 350);
    }
  });
}

// Without the PDF: type what the bank shows. Installments already known
// (imported or added) are counted apart, so they are never counted twice.
export function saldoForm(ctx, cartaoId) {
  const cartao = D.get(cartaoId);
  const hoje = today();
  const fs = C.faturasDoCartao(D.ix(), cartao, hoje);
  const aberta = fs.find(f => f.status === 'aberta');
  const anterior = dateIn(addMonths(monthOf(aberta.vence), -1), cartao.vencimento);
  const fant = fs.find(f => f.vence === anterior);
  const jaAberta = aberta.compras;
  const jaAnt = fant ? fant.compras : 0;
  const sheet = openSheet(`
    <div class="sheet-head"><h2 class="h3">Digitar o que está no cartão</h2><button class="icon-btn" data-x aria-label="Fechar">${icon('x')}</button></div>
    <form class="stack" id="sf">
      <p class="small ink2" style="margin:0">${esc(cartao.nome)}. Use quando não tiver o PDF da fatura. O valor entra sem categoria.</p>
      <div class="field"><label for="sf-a">Fatura aberta (vence ${esc(fmtDate(aberta.vence))})</label>${moneyInput('sf-a', null, { big: false })}
        <span class="hint">O total que o app do banco mostra hoje${jaAberta ? `, <b>menos ${esc(fmtMoney(jaAberta))}</b> que já estão no app (parcelas e compras lançadas)` : ''}.</span></div>
      <div class="field"><label for="sf-p">Fatura fechada ou atrasada, ainda sem pagar (vence ${esc(fmtDate(anterior))})</label>${moneyInput('sf-p', null, { big: false })}
        <span class="hint">Deixe vazio se está paga${jaAnt ? `. ${esc(fmtMoney(jaAnt))} dela já estão no app` : ''}.</span></div>
      <button class="btn" type="submit">Salvar</button>
    </form>`);
  sheet.querySelector('[data-x]').onclick = () => closeSheet();
  $('#sf', sheet).addEventListener('submit', async (e) => {
    e.preventDefault();
    const recs = [];
    const va = parseMoney($('#sf-a', sheet).value);
    const vp = parseMoney($('#sf-p', sheet).value);
    if (va > 0) recs.push({ kind: 'faturaInicial', pagto: cartaoId, vence: aberta.vence, valor: va });
    if (vp > 0) recs.push({ kind: 'faturaInicial', pagto: cartaoId, vence: anterior, valor: vp });
    if (recs.length) await D.saveMany(recs);
    closeSheet();
    toast('Salvo');
  });
}

// The amount of one bill typed by hand (no PDF): create or change it.
// What the app already counts on that bill (imported purchases, installments)
// is shown, so the typed amount is only the rest.
export function saldoInicialSheet(ctx, cartaoId, vence) {
  const cartao = D.get(cartaoId);
  const recs = (D.ix().faturaInicial || []).filter(f => f.pagto === cartaoId && f.vence === vence);
  const atual = recs.reduce((a, r) => a + r.valor, 0);
  const f = C.faturasDoCartao(D.ix(), cartao, today()).find(x => x.vence === vence);
  const ja = f ? f.compras : 0;
  const sheet = openSheet(`
    <div class="sheet-head"><h2 class="h3">Fatura que vence ${esc(fmtDate(vence))}</h2><button class="icon-btn" data-x aria-label="Fechar">${icon('x')}</button></div>
    <form class="stack" id="si">
      <p class="small ink2" style="margin:0">${esc(cartao.nome)}. Digite o total que o app do banco mostra${ja ? `, <b>menos ${esc(fmtMoney(ja))}</b> que já estão aqui (compras importadas e parcelas)` : ''}. Deixe vazio se está paga.</p>
      ${moneyInput('si-v', atual || null, { autofocus: true })}
      <button class="btn" type="submit">Salvar</button>
    </form>`);
  sheet.querySelector('[data-x]').onclick = () => closeSheet();
  $('#si', sheet).addEventListener('submit', async (e) => {
    e.preventDefault();
    const v = parseMoney($('#si-v', sheet).value) || 0;
    const [first, ...rest] = recs;
    if (first) await D.save({ ...first, valor: v });
    else if (v > 0) await D.save({ kind: 'faturaInicial', pagto: cartaoId, vence, valor: v });
    for (const r of rest) await D.remove(r.id);
    closeSheet();
    toast('Salvo');
  });
}

// ================================================================ installments that already existed

export function parcExistenteForm(ctx) {
  const ix = D.ix();
  const cards = C.cartoes(ix);
  const cats = C.escolhiveis(ix, 'variavel');
  const st = { pagto: cards[0]?.id || null, catId: cats.find(c => c.nome === 'Outros')?.id || cats[0]?.id || null };
  const sheet = openSheet(`
    <div class="sheet-head"><h2 class="h3">Parcelamento que já existia</h2><button class="icon-btn" data-x aria-label="Fechar">${icon('x')}</button></div>
    <form class="stack" id="pe">
      <div class="field"><label for="pe-o">O que foi</label><input class="input" id="pe-o" maxlength="60" required placeholder="Notebook, celular..."></div>
      <div class="field"><label for="pe-v">Valor de cada parcela</label>${moneyInput('pe-v', null, { big: false })}</div>
      <div class="grid2">
        <div class="field"><label for="pe-n">Total de parcelas</label><input class="input" id="pe-n" inputmode="numeric" placeholder="10"></div>
        <div class="field"><label for="pe-f">Quantas ainda faltam</label><input class="input" id="pe-f" inputmode="numeric" placeholder="4"></div>
      </div>
      <span class="hint">Conte só as que ainda vão cair <b>depois</b> da fatura aberta hoje (a desta fatura já está no valor dela).</span>
      <div class="field"><span class="lbl">Em qual cartão</span><div class="chips scroll" id="pe-c"></div></div>
      <div class="field"><span class="lbl">Categoria</span><div class="chips scroll" id="pe-k"></div></div>
      <div id="pe-prev"></div>
      <div id="pe-err" class="err" hidden></div>
      <button class="btn" type="submit">Salvar</button>
    </form>`);
  const read = () => {
    const valorParcela = parseMoney($('#pe-v', sheet).value) || 0;
    const n = parseInt($('#pe-n', sheet).value, 10) || 0;
    const faltam = parseInt($('#pe-f', sheet).value, 10) || 0;
    return { valorParcela, n, faltam };
  };
  const render = () => {
    $('#pe-c', sheet).innerHTML = chips([...cards.map(c => ({ id: c.id, nome: c.nome, ic: 'card' })), { id: '', nome: 'Boleto / carnê', ic: 'receipt' }], st.pagto || '', 'pc');
    $('#pe-k', sheet).innerHTML = chips(cats.map(c => ({ id: c.id, nome: c.nome, ic: c.icone })), st.catId, 'pk');
    const x = read();
    if (x.valorParcela > 0 && x.n > 0 && x.faltam > 0 && x.faltam <= x.n) {
      const e = C.parcelamentoExistente({ ...x, cartao: D.get(st.pagto), hoje: today() });
      $('#pe-prev', sheet).innerHTML = proximosMesesCard(D.ix(), today(), { meses: Math.min(12, x.faltam + 1), extra: { id: '_novo', ...e } });
    } else $('#pe-prev', sheet).innerHTML = '';
  };
  render();
  sheet.addEventListener('input', render);
  sheet.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if ('x' in b.dataset) return closeSheet();
    if ('pc' in b.dataset) { st.pagto = b.dataset.pc || null; render(); }
    if (b.dataset.pk) { st.catId = b.dataset.pk; render(); }
  });
  $('#pe', sheet).addEventListener('submit', async (e) => {
    e.preventDefault();
    const x = read();
    const err = $('#pe-err', sheet);
    const obs = $('#pe-o', sheet).value.trim().slice(0, 60);
    if (!obs || !x.valorParcela || x.n < 1 || x.faltam < 1 || x.faltam > x.n) { err.textContent = 'Preencha o valor da parcela, o total e quantas faltam (no máximo o total).'; err.hidden = false; return; }
    const ex = C.parcelamentoExistente({ ...x, cartao: D.get(st.pagto), hoje: today() });
    await D.save({ kind: 'parc', ...ex, catId: st.catId, pagto: st.pagto, obs });
    closeSheet();
    toast('Parcelamento salvo');
  });
}

// ================================================================ first setup: my real data

export function setupStep(ctx, step) {
  const ix = D.ix();
  const hoje = today();
  const passos = ['nome', 'cartoes', 'parcelas', 'fixos', 'planilha'];
  const dots = `<div class="step-n">Passo ${passos.indexOf(step) + 1} de ${passos.length}</div>`;
  const next = passos[passos.indexOf(step) + 1] || 'fim';
  const cont = (label = 'Continuar') => `<button class="btn" data-act="setup" data-v="${next}">${label}</button>`;
  if (step === 'cartoes') {
    const r = C.faturasResumo(ix, hoje);
    const lidos = (id) => (ix.lanc || []).filter(l => l.pagto === id && l.origem === 'pdf').length + (ix.parc || []).filter(p => p.pagto === id && p.origem === 'pdf').length;
    return {
      nav: false,
      html: `<div class="stack" style="padding-top:36px">${dots}
        <h1 class="h1">Seus cartões</h1>
        <p class="ink2">Cadastre cada cartão (só um apelido, nunca o número). Para cada um, a <b>fatura fechada</b> e a <b>fatura aberta</b>: importe o PDF (traz as compras com categoria e as parcelas que ainda vão cair) ou digite o valor.</p>
        ${r.porCartao.map(c => {
          const aberta = C.faturaDe(hoje, c.cartao.fechamento, c.cartao.vencimento);
          const fechada = dateIn(addMonths(monthOf(aberta), -1), c.cartao.vencimento);
          const linha = (rotulo, vence) => {
            const f = c.faturas.find(x => x.vence === vence);
            const n = f ? f.itens.filter(i => i._k === 'lanc').length : 0;
            const det = f && f.total ? `${n ? `${n} ${n === 1 ? 'compra' : 'compras'}` : ''}${n && f.inicial ? ' + ' : ''}${f.inicial ? 'valor digitado' : ''}${!n && !f.inicial ? 'só parcelas' : ''}` : 'vazia';
            return `<div class="bill-row">
              <div class="grow"><div class="t">${rotulo}</div><div class="s">vence ${esc(fmtDate(vence))} · ${det}</div></div>
              <b>${money(f ? f.total : 0)}</b>
              <div class="btns"><button class="btn small outline" data-act="importarpdf" data-id="${c.cartao.id}" data-vence="${vence}">${icon('upload')} PDF</button><button class="btn small ghost" data-act="saldoinicial" data-id="${c.cartao.id}" data-vence="${vence}">Digitar</button></div>
            </div>`;
          };
          return `<div class="card tight">
            <div class="row"><div class="icirc sm">${icon('card')}</div><div class="grow"><b>${esc(c.cartao.nome)}</b><div class="small ink2">fecha dia ${c.cartao.fechamento}, vence dia ${c.cartao.vencimento}</div></div>
              <button class="icon-btn" data-act="editcartao" data-id="${c.cartao.id}" aria-label="Editar ou apagar ${esc(c.cartao.nome)}">${icon('edit')}</button></div>
            ${linha('Fatura fechada', fechada)}
            ${linha('Fatura aberta', aberta)}
          </div>`;
        }).join('')}
        <button class="btn outline" data-act="novocartao">${icon('plus')} Adicionar cartão</button>
        ${cont(r.porCartao.length ? 'Continuar' : 'Não uso cartão de crédito')}
      </div>`,
    };
  }
  if (step === 'parcelas') {
    const ativos = C.parcelamentosAtivos(ix, hoje);
    const temCartao = C.cartoes(ix).length > 0;
    return {
      nav: false,
      html: `<div class="stack" style="padding-top:36px">${dots}
        <h1 class="h1">Confira as parcelas</h1>
        <p class="ink2">${ativos.length ? 'Estas são as parcelas que ainda vão cair. As das faturas importadas já estão aqui.' : temCartao ? 'Nenhuma parcela encontrada nas faturas.' : 'Compras parceladas que ainda vão cair.'} Adicione só o que falta: carnê, boleto parcelado ou cartão sem PDF.</p>
        ${parcelamentosCard(ativos, { titulo: 'Parcelamentos' })}
        ${cont(ativos.length ? 'Está tudo aqui' : 'Não tenho parcelas')}
      </div>`,
    };
  }
  if (step === 'fixos') {
    const fx = C.fixosAtivos(ix, mesDe(hoje));
    return {
      nav: false,
      html: `<div class="stack" style="padding-top:36px">${dots}
        <h1 class="h1">Contas fixas e assinaturas</h1>
        <p class="ink2">O que cai todo mês: aluguel, luz, internet, celular, academia, streaming, apps...</p>
        ${fx.length ? `<div class="card tight"><div class="list">${fx.map(f => `<button class="item" data-act="editfixo" data-id="${f.id}"><div class="icirc sm ${f.assinatura ? 'ic-c3' : ''}">${f.assinatura ? icon('repeat') : catIcon(D.get(f.catId))}</div><div class="grow"><div class="t">${esc(f.nome)}</div><div class="s">dia ${f.diaVenc || '?'}${f.assinatura ? ' · assinatura' : ''}</div></div><div class="amt">${money(C.previstoDoFixo(f, thisMonth(), ix))}</div></button>`).join('')}</div></div>` : ''}
        <div class="btns"><button class="btn outline small" data-act="novofixo">${icon('plus')} Conta fixa</button><button class="btn outline small" data-act="novaassinatura">${icon('plus')} Assinatura</button></div>
        ${proximosMesesCard(ix, hoje, { meses: 6 })}
        ${cont()}
      </div>`,
    };
  }
  // planilha
  const s = D.settings();
  return {
    nav: false,
    html: `<div class="stack" style="padding-top:36px">${dots}
      <h1 class="h1">Sua planilha Google</h1>
      <p class="ink2">Uma cópia de tudo numa planilha privada sua, com abas fáceis de ler: lançamentos, faturas, parcelas, próximos meses e resumo mensal.</p>
      ${planilhaPassos(s)}
      <button class="btn" data-act="setup" data-v="fim">${s.planilhaUrl ? 'Começar o diagnóstico' : 'Conecto depois, começar'}</button>
    </div>`,
    mount: (root) => wirePlanilha(root),
  };
}

// ================================================================ Google Sheet connection

export function planilhaPassos(s) {
  const conectada = !!s.planilhaUrl;
  return `<div class="card stack" id="pl">
    ${conectada ? `<div class="row"><span class="tag good">${icon('check')} conectada</span><span class="small ink2">${s.ultimaSync ? `última cópia ${esc(fmtDate(s.ultimaSync.slice(0, 10)))} ${esc(new Date(s.ultimaSync).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }))}` : 'ainda sem cópia'}</span></div>
      ${s.syncErro ? `<div class="small bad">${esc(s.syncErro)}</div>` : ''}
      <div class="btns"><button class="btn outline small" data-act="sincronizar">${icon('refresh')} Copiar agora</button><button class="btn ghost small" data-act="desconectar">Desconectar</button></div>
      <details class="guia"><summary>${icon('refresh')} Atualizar o script da planilha</summary>
        <ol class="small ink2">
          <li>Toque em <b>Copiar código do Apps Script</b> abaixo.</li>
          <li>Na planilha: <b>Extensões → Apps Script</b>. Apague tudo, cole e salve. O código tem cerca de 300 linhas; perto do fim aparece <code>Não consegui abrir o site da nota</code>, seguido de duas linhas com <code>}</code>.</li>
          <li><b>Implantar → Gerenciar implantações</b> → lápis → Versão: <b>Nova versão</b> → <b>Implantar</b>. O link continua o mesmo.</li>
        </ol>
        <button class="btn outline small" data-act="copiarcodigo">${icon('download')} Copiar código do Apps Script</button>
      </details>` : `
      <ol class="small ink2" style="margin:0;padding-left:18px;line-height:1.6">
        <li>No computador, crie uma planilha nova no Google Sheets.</li>
        <li>Menu <b>Extensões → Apps Script</b>. Apague o que tiver e cole o código (botão abaixo).</li>
        <li><b>Implantar → Nova implantação → App da Web</b>. Executar como: <b>Eu</b>. Quem pode acessar: <b>Qualquer pessoa</b>. Autorize.</li>
        <li>Copie a URL do app da Web e cole aqui.</li>
      </ol>
      <button class="btn outline small" data-act="copiarcodigo">${icon('download')} Copiar código do Apps Script</button>
      <div class="field"><label for="pl-url">URL do app da Web</label><input class="input" id="pl-url" inputmode="url" autocomplete="off" placeholder="https://script.google.com/macros/s/.../exec" value=""></div>
      <div id="pl-err" class="small bad" hidden></div>
      <button class="btn small" data-act="conectar">Testar e conectar</button>`}
    <div class="hint">Só você tem a planilha. O código secreto fica só neste celular e no script; sem ele ninguém lê nem grava.</div>
  </div>`;
}

export function wirePlanilha() { /* inputs are read on click */ }

export async function copiarCodigo() {
  let s = D.settings();
  if (!s.planilhaSegredo) { await D.saveSettings({ planilhaSegredo: Sync.novoSegredo() }); s = D.settings(); }
  try {
    const code = await Sync.codigoDaPlanilha(s.planilhaSegredo);
    await navigator.clipboard.writeText(code);
    toast('Código copiado, com o seu código secreto dentro.');
  } catch (e) {
    // clipboard blocked: show it so it can be copied by hand
    const code = await Sync.codigoDaPlanilha(s.planilhaSegredo).catch(() => '');
    const sh = openSheet(`<div class="sheet-head"><h2 class="h3">Código do Apps Script</h2><button class="icon-btn" data-x aria-label="Fechar">${icon('x')}</button></div>
      <p class="small ink2">Selecione tudo e copie.</p>
      <textarea class="input" readonly style="min-height:50dvh;font-family:monospace;font-size:11px">${esc(code)}</textarea>`);
    sh.querySelector('[data-x]').onclick = () => closeSheet();
  }
}

export async function conectar(root) {
  const url = ($('#pl-url', root)?.value || '').trim();
  const err = $('#pl-err', root);
  const s = D.settings();
  let segredo = s.planilhaSegredo;
  if (!segredo) { segredo = Sync.novoSegredo(); await D.saveSettings({ planilhaSegredo: segredo }); }
  try {
    const r = await Sync.testar(url, segredo);
    await D.saveSettings({ planilhaUrl: url, syncErro: null });
    toast(`Conectada à planilha "${r.planilha}"`);
    Sync.sincronizar().catch(() => {});
  } catch (e) {
    if (err) { err.textContent = `${e.message} Confira se colou o código deste celular (botão "Copiar código") e se a implantação é "Qualquer pessoa".`; err.hidden = false; }
  }
}

// On a new phone: bring everything back from the sheet.
export function entrarSheet(ctx, onDone) {
  const sheet = openSheet(`
    <div class="sheet-head"><h2 class="h3">Já uso o app</h2><button class="icon-btn" data-x aria-label="Fechar">${icon('x')}</button></div>
    <div class="stack">
      <p class="small ink2" style="margin:0">Celular novo ou app reinstalado? Traga tudo da sua planilha. O código secreto está em Ajustes → Planilha Google no celular antigo (ou no começo do script, na linha SEGREDO).</p>
      <div class="field"><label for="en-url">URL do app da Web</label><input class="input" id="en-url" inputmode="url" autocomplete="off" placeholder="https://script.google.com/macros/s/.../exec"></div>
      <div class="field"><label for="en-seg">Código secreto</label><input class="input" id="en-seg" autocomplete="off" autocapitalize="off" spellcheck="false"></div>
      <div id="en-err" class="small bad" hidden></div>
      <button class="btn" data-ok>Entrar com a planilha</button>
      <label class="btn outline">Tenho um arquivo de backup<input type="file" id="en-file" accept="application/json,.json" hidden></label>
    </div>`);
  sheet.addEventListener('click', async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if ('x' in b.dataset) return closeSheet();
    if ('ok' in b.dataset) {
      const url = $('#en-url', sheet).value.trim();
      const segredo = $('#en-seg', sheet).value.trim();
      const err = $('#en-err', sheet);
      try {
        await Sync.testar(url, segredo);
        await D.saveSettings({ planilhaUrl: url, planilhaSegredo: segredo });
        await D.setupDefaults();
        await Sync.sincronizar();
        await D.saveSettings({ iniciado: true, diagnosticoInicio: D.settings().diagnosticoInicio || today() });
        closeSheet();
        toast('Tudo de volta!');
        onDone?.();
      } catch (ex) {
        err.textContent = ex.message;
        err.hidden = false;
      }
    }
  });
  $('#en-file', sheet).addEventListener('change', (e) => { closeSheet(); onDone?.(e); });
}

export function segredoInfo(s) {
  if (!s.planilhaSegredo) return '';
  return `<div class="field"><span class="lbl">Código secreto (para entrar em outro celular)</span>
    <div class="row"><input class="input num" readonly value="${esc(s.planilhaSegredo)}" id="aj-seg" style="font-size:12px"><button class="btn small outline" data-act="copiarsegredo">Copiar</button></div></div>`;
}

export { fmtPct, pct, $$ };

// ================================================================ automatic capture (Shortcuts + e-mail)

export function capturaCard() {
  const campo = (k, v) => `<div class="kv"><span><code>${k}</code></span><span>${v}</span></div>`;
  return `<div class="card stack" id="captura">
    <h3 class="h3">Captura automática</h3>
    <p class="small ink2" style="margin:0">Tudo cai em <b>Pendentes</b>, com a categoria sugerida. Os atalhos usam um <b>código de captura</b>: com ele só dá para criar pendentes, nunca ler seus dados.</p>
    <div class="btns"><button class="btn outline small" data-act="copiarurl">Copiar link da planilha</button><button class="btn outline small" data-act="copiarcaptura">Copiar código de captura</button></div>

    <details class="guia"><summary>${icon('card')} Apple Pay (automático)</summary>
      <ol class="small ink2">
        <li>App <b>Atalhos</b> → <b>Automação</b> → <b>+</b> → <b>Transação</b>.</li>
        <li>Escolha seus cartões, marque <b>Executar Imediatamente</b> e toque em <b>Seguinte</b> → <b>Nova Automação em Branco</b>.</li>
        <li>Adicione a ação <b>Obter Conteúdo do URL</b>. Em URL, cole o <b>link da planilha</b>.</li>
        <li>Toque em <b>Mostrar Mais</b>: Método <b>POST</b>, Corpo da Solicitação <b>JSON</b>.</li>
        <li>Adicione 5 campos com <b>Adicionar novo campo</b> → escolha <b>Texto</b> em todos (inclusive o valor):</li>
      </ol>
      ${campo('acao', 'capturar')}${campo('segredo', 'o código de captura')}${campo('valor', 'toque no valor → <b>Entrada do Atalho</b>, toque de novo → <b>Valor</b>')}${campo('texto', 'toque no valor → <b>Entrada do Atalho</b>, toque de novo → <b>Comerciante</b>')}${campo('origem', 'applepay')}
      <p class="hint">Nunca use o campo com o nome ou número do cartão. Só funciona para pagamentos por aproximação com o iPhone ou o Watch.</p>
    </details>

    <details class="guia"><summary>${icon('bolt')} "Anotar gasto" (Siri ou toque duplo)</summary>
      <ol class="small ink2">
        <li>App <b>Atalhos</b> → <b>+</b> → nomeie <b>Anotar gasto</b>.</li>
        <li>Ação <b>Pedir Entrada</b> (Número): "Quanto?". Outra <b>Pedir Entrada</b> (Texto): "O quê?".</li>
        <li>Ação <b>Obter Conteúdo do URL</b> com o link da planilha, Método <b>POST</b>, <b>JSON</b>, 5 campos do tipo <b>Texto</b>:</li>
      </ol>
      ${campo('acao', 'capturar')}${campo('segredo', 'o código de captura')}${campo('valor', 'a resposta de "Quanto?"')}${campo('texto', 'a resposta de "O quê?"')}${campo('origem', 'atalho')}
      <ol class="small ink2" start="4">
        <li>Para usar: "E aí Siri, anotar gasto". Ou em Ajustes do iPhone → Acessibilidade → Toque → <b>Tocar Atrás</b> → Toque Duplo → Anotar gasto.</li>
      </ol>
    </details>

    <details class="guia"><summary>${icon('inbox')} E-mails de compra (compras online)</summary>
      <ol class="small ink2">
        <li>No computador, abra a planilha → <b>Extensões → Apps Script</b>.</li>
        <li>No topo, escolha a função <b>ativarEmails</b> e toque em <b>Executar</b>. Autorize o acesso ao Gmail (é o seu próprio script, na sua conta).</li>
        <li>Pronto: a cada 30 minutos ele lê e-mails de confirmação de compra e cria pendentes com valor, loja e data. Os e-mails lidos ganham o marcador <b>gf-lido</b>.</li>
        <li>Para parar: execute <b>desativarEmails</b>.</li>
      </ol>
      <p class="hint">Tudo roda dentro da sua conta Google. Números longos (cartão, pedido, CPF) são descartados.</p>
    </details>

    <p class="hint">Já tinha colado o código antes da versão 0.5? Cole de novo (Copiar código) e em <b>Implantar → Gerenciar implantações → Editar → Nova versão</b>. O link continua o mesmo.</p>
    <button class="btn small" data-act="testarcaptura">Testar captura (cria um pendente de R$ 0,01)</button>
  </div>`;
}
