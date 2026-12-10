// All the money math, as pure functions over a list of records.
// No DOM, no storage: everything here runs in node tests too.
//
// Record kinds (see DATA.md): cat, lanc, parc, renda, base, plano, fixo, meta, pagto.
// Every record has an id and editadoEm, and excluidoEm when it is in the
// Lixeira (ignored here). Everything belongs to one person: me.

import { TOTAL_BPS, applyBps, installments, allocate } from './money.js';
import { monthOf, mesDe, diaDoMes, getDiaCiclo, addMonths, dateIn, dayOf, daysInMonth, daysBetween, addDays } from './dates.js';

export const DEFAULTS = {
  freelaGuardar: 9000,   // 90% of every freela is saved, 10% is for fun
  limiteGotinha: 6000,   // "small" spending: up to R$ 60
  minGotinha: 3,         // a small spending is a habit from 3 times in the period
  diasDiagnostico: 30,   // the first month: just record, no budget
  cortaExtra: 1500,      // suggested budget: 15% less in "extra" categories
};

// ---------------------------------------------------------------- indexing

export function index(recs) {
  const ix = { all: [], byId: new Map() };
  for (const r of recs) {
    if (!r || r.excluidoEm) continue;
    ix.all.push(r);
    ix.byId.set(r.id, r);
    (ix[r.kind] ||= []).push(r);
  }
  return ix;
}

const list = (ix, kind) => ix[kind] || [];
const sum = (arr, f = (x) => x.valor) => arr.reduce((a, x) => a + f(x), 0);

// the record with the greatest .mes <= mes; before the first one, the first one
function latestFor(recs, mes) {
  let best = null;
  let first = null;
  for (const r of recs) {
    if (!first || r.mes < first.mes) first = r;
    // same month: the most recently edited wins
    if (r.mes <= mes && (!best || r.mes > best.mes || (r.mes === best.mes && (r.editadoEm || '') > (best.editadoEm || '')))) best = r;
  }
  return best || first;
}

export function catMap(ix) {
  const m = new Map();
  for (const c of list(ix, 'cat')) m.set(c.id, c);
  return m;
}

// Subcategories: a category with `pai` belongs to that group.
export const raiz = (cm, catId) => { const c = cm.get(catId); return c?.pai && cm.has(c.pai) ? c.pai : catId; };
export const nomeCat = (cm, catId) => { const c = cm.get(catId); if (!c) return ''; const p = c.pai && cm.get(c.pai); return p ? `${p.nome} › ${c.nome}` : c.nome; };

// Totals by group (subcategories added into their group).
export function porGrupo(porCat, cm) {
  const out = new Map();
  for (const [k, v] of porCat) { const r = raiz(cm, k); out.set(r, (out.get(r) || 0) + v); }
  return out;
}

// What can be picked for an entry: groups show their subcategories instead.
// A to Z, ignoring accents and case (Ótica sorts as Otica).
export const porNome = (a, b) => a.nome.localeCompare(b.nome, 'pt-BR', { sensitivity: 'base' });

// What can be picked for an entry, A to Z: groups show their subcategories
// instead of themselves.
export function escolhiveis(ix, grupo) {
  const todas = catsOf(ix, grupo).filter(c => !c.arquivada);
  const temFilhos = new Set(todas.filter(c => c.pai).map(c => c.pai));
  return todas.filter(c => !temFilhos.has(c.id)).sort(porNome);
}

// Groups A to Z, each followed by its subcategories A to Z.
export function catsOf(ix, grupo) {
  const todas = list(ix, 'cat').filter(c => !grupo || c.grupo === grupo);
  const ids = new Set(todas.map(c => c.id));
  const out = [];
  for (const c of todas.filter(c => !c.pai || !ids.has(c.pai)).sort(porNome)) {
    out.push(c);
    out.push(...todas.filter(x => x.pai === c.id).sort(porNome));
  }
  return out;
}

// "iFood *Pedido 123" and "ifood pedido" -> "ifood pedido"
export function chave(texto) {
  return String(texto || '')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z\s]/g, ' ')
    .split(/\s+/).filter(w => w.length > 1).slice(0, 2).join(' ');
}

// ---------------------------------------------------------------- income

export function baseDe(ix, mes) {
  const r = latestFor(list(ix, 'base'), mes);
  return r ? r.valor : 0;
}

// Income: salary (base) and freelas. A reimbursement (someone paying me
// back) is never income: it lowers the cost of what it refers to.
const ehSalario = (r) => r.tipo !== 'freela' && r.tipo !== 'reembolso' && r.tipo !== 'saldo';

export function rendasDoMes(ix, mes) {
  const items = list(ix, 'renda').filter(r => mesDe(r.data) === mes);
  const base = sum(items.filter(ehSalario));
  const freela = sum(items.filter(r => r.tipo === 'freela'));
  const reembolso = sum(items.filter(r => r.tipo === 'reembolso'));
  // money already in the account when the month began (before the salary): not income, but it is there
  const saldoAntes = sum(items.filter(r => r.tipo === 'saldo'));
  const curtir = sum(items.filter(r => r.tipo === 'freela' && r.separado), r => r.curtir || 0);
  const pendentes = items.filter(r => r.tipo === 'freela' && !r.separado);
  return { items, base, freela, reembolso, saldoAntes, curtir, pendentes, total: base + freela };
}

function rendasEntre(ix, de, ate) {
  const items = list(ix, 'renda').filter(r => r.data >= de && r.data <= ate);
  const base = sum(items.filter(ehSalario));
  const freela = sum(items.filter(r => r.tipo === 'freela'));
  return { items, base, freela, total: base + freela };
}

// Each reimbursement split over what it refers to, as negative spending:
// on a purchase, on that purchase's date and category (its real cost);
// on a category only, on the day it came in.
export function reembolsos(ix) {
  const cm = catMap(ix);
  const out = [];
  for (const r of list(ix, 'renda').filter(r => r.tipo === 'reembolso')) {
    const alvos = (r.refs || []).map(id => ix.byId.get(id)).filter(x => x && (x.kind === 'lanc' || x.kind === 'parc'));
    if (!alvos.length) {
      out.push({ id: r.id, _k: 'renda', valor: -r.valor, data: r.data, catId: r.catId || null, obs: r.obs ? `Reembolso: ${r.obs}` : 'Reembolso', grupo: cm.get(r.catId)?.grupo === 'fixo' ? 'fixo' : 'variavel', reembolso: true });
      continue;
    }
    const pesos = alvos.map(a => (a.kind === 'parc' ? a.valorTotal : a.valor));
    const partes = allocate(r.valor, pesos);
    alvos.forEach((a, i) => {
      if (!partes[i]) return;
      const fixo = a.kind === 'lanc' && (a.tipo === 'fixa' || cm.get(a.catId)?.grupo === 'fixo');
      out.push({ id: r.id, _k: 'renda', valor: -partes[i], data: a.kind === 'lanc' ? a.data : r.data, catId: a.catId || null, obs: r.obs ? `Reembolso: ${r.obs}` : 'Reembolso', grupo: fixo ? 'fixo' : 'variavel', reembolso: true, ref: a.id, pagto: a.kind === 'lanc' ? a.pagto : null });
    });
  }
  return out;
}

// ---------------------------------------------------------------- plan (only after the diagnosis)

export function planoDe(ix, mes) {
  const r = latestFor(list(ix, 'plano'), mes);
  return { ...(r || {}), limites: { ...(r?.limites || {}) } };
}

export const temOrcamento = (plano) => Object.keys(plano.limites || {}).length > 0;

// Freela: 90% guardar and 10% curtir by default. Rounding favours saving.
export function separarFreela(valor, guardarBps = DEFAULTS.freelaGuardar) {
  const bps = Math.min(TOTAL_BPS, Math.max(0, guardarBps));
  const curtir = Math.floor((valor * (TOTAL_BPS - bps)) / TOTAL_BPS);
  return { guardar: valor - curtir, curtir };
}

// ---------------------------------------------------------------- entries

// Card purchases count in the money month their bill is paid in; everything
// else (Pix, debit, cash) on its own day.
const cartaoDe = (ix, pagto) => { const c = pagto ? ix.byId.get(pagto) : null; return c && c.tipo === 'credito' && c.fechamento && c.vencimento ? c : null; };
export function mesDoGasto(ix, l) {
  const c = cartaoDe(ix, l.pagto);
  return c ? mesDe(faturaDe(l.data, c.fechamento, c.vencimento)) : mesDe(l.data);
}
// The day it counts on: its own date, or for a card purchase the first day of
// the month its bill is paid in.
export function diaDoGasto(ix, l) {
  if (!cartaoDe(ix, l.pagto)) return l.data;
  const de = periodoDoMes(mesDoGasto(ix, l)).de;
  return de > l.data ? de : l.data;
}

export function lancsDoMes(ix, mes) {
  return list(ix, 'lanc').filter(l => !l.pendente && mesDoGasto(ix, l) === mes);
}

export function pendentes(ix) {
  return list(ix, 'lanc').filter(l => l.pendente);
}

// Every installment of a parceled purchase, with the month it counts in.
// `dia` is the date it counts on (moves with quitar antecipado).
// `anterior`: paid before I started using the app (jaPagas); it never
// counts as spending nor enters a card bill.
export function parcelasDe(p) {
  const amounts = installments(p.valorTotal, p.n);
  const start = monthOf(p.data);
  return amounts.map((valor, i) => {
    const natural = addMonths(start, i);
    const mes = p.quitadoMes && natural > p.quitadoMes ? p.quitadoMes : natural;
    const data = dateIn(natural, dayOf(p.data));
    return {
      parcId: p.id, i: i + 1, n: p.n, valor, mes, data,
      dia: mes === natural ? data : dateIn(mes, dayOf(p.data)),
      catId: p.catId, pagto: p.pagto, obs: p.obs, anterior: i < (p.jaPagas || 0),
    };
  });
}

export const parcelasAtivas = (p) => parcelasDe(p).filter(x => !x.anterior);

// An installment plan that was already running before the app: n in total,
// `faltam` still to come after the bill that is open today. The first one to
// come lands in the next card bill (or next month, without a card).
export function parcelamentoExistente({ valorParcela, n, faltam, cartao, hoje }) {
  const jaPagas = Math.max(0, Math.min(n, n - faltam));
  let proxima;
  if (cartao?.fechamento && cartao?.vencimento) {
    const aberta = faturaDe(hoje, cartao.fechamento, cartao.vencimento);
    proxima = fechamentoDe(addMonths(monthOf(aberta), 1), cartao.fechamento, cartao.vencimento);
  } else {
    proxima = dateIn(addMonths(monthOf(hoje), 1), dayOf(hoje));
  }
  const data = dateIn(addMonths(monthOf(proxima), -jaPagas), dayOf(proxima));
  return { valorTotal: valorParcela * n, n, jaPagas, data };
}

export function parcelasDoMes(ix, mes) {
  const itens = list(ix, 'parc').flatMap(parcelasAtivas).filter(x => x.mes === mes);
  return { itens, total: sum(itens) };
}

function fixoAtivo(f, mes) {
  if (f.arquivado) return false;
  if (f.desde && mes < f.desde) return false;
  if (f.ate && mes > f.ate) return false;
  return true;
}

// Installments by the month the money leaves: on a card, the month its bill
// is due; without a card (boleto, carnê), its own month. This is what limits
// the salary of each coming month.
export function mesDePagamento(ix, x) {
  const c = x.pagto ? ix.byId.get(x.pagto) : null;
  if (c && c.tipo === 'credito' && c.fechamento && c.vencimento) return mesDe(faturaDe(x.data, c.fechamento, c.vencimento));
  return x.mes;
}

export function parcelasAPagar(ix, mes, extra = null) {
  const planos = extra ? [...list(ix, 'parc'), extra] : list(ix, 'parc');
  const itens = planos.flatMap(parcelasAtivas).filter(x => mesDePagamento(ix, x) === mes);
  return { itens, total: sum(itens) };
}

export const fixosAtivos = (ix, mes) => list(ix, 'fixo').filter(f => fixoAtivo(f, mes));

// Automatic savings (a transfer the bank does by itself every month): like a
// fixed bill it is money that cannot be spent, but it is saved, not spent.
// On its day the app records it on its own (tipo invest, or aporte to a goal).
export function guardarAutoDoMes(ix, mes) {
  const feitos = lancsDoMes(ix, mes).filter(l => (l.tipo === 'invest' || l.tipo === 'aporte') && l.fixoId);
  return fixosAtivos(ix, mes).filter(f => f.guardarAuto).map(f => {
    const lanc = feitos.find(l => l.fixoId === f.id) || null;
    return { fixo: f, data: diaDoMes(mes, f.diaVenc || 1), valor: lanc ? lanc.valor : (f.valorPrevisto || 0), feito: !!lanc, lanc };
  });
}

// Fixed costs of a month: the real amount once a bill is entered, else the
// expected one. Yearly costs (IPVA, seguro) are spread as a monthly provisão.
// Diária dates in a month: given weekdays (0 = Sunday ... 6 = Saturday), every
// week or every other week. Every other week counts from one known visit date.
export function datasNoMes(mes, diasSemana, cada = 1, primeira = null) {
  const [y, m] = mes.split('-').map(Number);
  const out = [];
  for (let d = 1; d <= daysInMonth(mes); d++) {
    if (!diasSemana.includes(new Date(Date.UTC(y, m - 1, d)).getUTCDay())) continue;
    const data = dateIn(mes, d);
    if (cada === 2 && primeira) {
      // weeks counted from the Sunday that starts the known visit's week
      const [py, pm, pd] = primeira.split('-').map(Number);
      const domingo = addDays(primeira, -new Date(Date.UTC(py, pm - 1, pd)).getUTCDay());
      if (Math.floor(daysBetween(domingo, data) / 7) % 2 !== 0) continue;
    }
    out.push(data);
  }
  return out;
}
export const vezesNoMes = (mes, diasSemana, cada, primeira) => datasNoMes(mes, diasSemana, cada, primeira).length;
export function datasDaDiaria(f, mes) {
  if (f.depois || f.fim || getDiaCiclo() === 1) return datasNoMes(mes, f.diasSemana, f.cada || 1, f.primeira || null);
  // one by one: the visits inside the money month (28/09 to 27/10)
  const { de, fim } = periodoDoMes(mes);
  return [...datasNoMes(monthOf(de), f.diasSemana, f.cada || 1, f.primeira || null), ...datasNoMes(monthOf(fim), f.diasSemana, f.cada || 1, f.primeira || null)]
    .filter(d => d >= de && d <= fim);
}

export const porDiaria = (f) => Array.isArray(f.diasSemana) && f.diasSemana.length > 0 && f.valorVez > 0;

// What a fixed bill should cost in a given month (diárias change with the calendar).
// One payment for a month of diárias: "depois" pays last month's (in the next
// month), "fim" pays this month's (at the end of it).
export const mesDasDiarias = (f, mes) => (f.depois ? addMonths(mes, -1) : mes);
export const previstoDoFixo = (f, mes, ix = null) => (porDiaria(f) ? datasDaDiaria(f, mesDasDiarias(f, mes)).length * f.valorVez
  : f.varia && ix ? mediaDoFixo(ix, f, mes) : (f.valorPrevisto || 0));

// A bill that changes every month (light, water): expect the average of the
// last 3 months paid before this one; the typed value until there are any.
export function mediaDoFixo(ix, f, mes) {
  const porMes = new Map();
  for (const l of list(ix, 'lanc')) {
    if (l.pendente || l.fixoId !== f.id || l.tipo !== 'fixa') continue;
    const m = mesDe(l.data);
    if (m < mes) porMes.set(m, (porMes.get(m) || 0) + l.valor);
  }
  const ultimos = [...porMes.entries()].sort((a, b) => (a[0] < b[0] ? 1 : -1)).slice(0, 3).map(([, v]) => v);
  return ultimos.length ? Math.round(sum(ultimos, v => v) / ultimos.length) : (f.valorPrevisto || 0);
}

// Same name, allowing the extra words bills add ("NETFLIX.COM" is Netflix).
// Bills often glue words ("WELLHUBSAO PAULOBRA" is Wellhub): a name of 5+ letters at the start counts too.
const mesmoNome = (a, b) => !!a && !!b && (a === b || b.startsWith(`${a} `) || a.startsWith(`${b} `)
  || (a.length >= 5 && b.startsWith(a)) || (b.length >= 5 && a.startsWith(b)));

// A fixed bill that comes on the credit card (a subscription found on the
// bill, or one whose charges were on a card in the last months).
export function noCartaoFixo(ix, f, mes) {
  if (f.cobranca || f.pagoNoCartao) return true;
  const ids = new Set(cartoes(ix).map(c => c.id));
  if (!ids.size) return false;
  const de = periodoDoMes(addMonths(mes, -3)).de;
  const { fim } = periodoDoMes(mes);
  const k = chave(f.nome);
  return list(ix, 'lanc').some(l => !l.pendente && ids.has(l.pagto) && l.data >= de && l.data <= fim
    && (l.fixoId === f.id || (!l.fixoId && l.tipo === 'gasto' && mesmoNome(k, chave(l.obs)))));
}

// Payments marked by hand for bills that come on the card: the card bill
// already pays them, so they are counted twice.
export function pagamentosRepetidos(ix, mes) {
  const ids = new Set(cartoes(ix).map(c => c.id));
  return fixosDoMes(ix, mes).itens.filter(i => i.cartao).flatMap(i => i.lancs.filter(l => l.fixoId === i.fixo.id && !ids.has(l.pagto)));
}

export function fixosDoMes(ix, mes) {
  const lancs = lancsDoMes(ix, mes).filter(l => l.tipo === 'fixa');
  const fixos = fixosAtivos(ix, mes).filter(f => !f.guardarAuto);
  // a bill charged on the card (a subscription in the imported bill) is
  // already paid by it: link it by name, never ask to pay it again
  const soltos = lancsDoMes(ix, mes).filter(l => l.tipo === 'gasto' && !l.fixoId && l.valor > 0);
  const usados = new Set();
  const noCartao = (f) => {
    const k = chave(f.nome);
    // by name, or by the bill's own text saved when it was turned into a subscription
    const l = soltos.find(x => !usados.has(x.id) && (mesmoNome(k, chave(x.obs)) || (!!f.cobranca && chave(x.obs) === f.cobranca)));
    if (l) usados.add(l.id);
    return l || null;
  };
  const ids = new Set(fixos.map(f => f.id));
  const cartao = (f) => noCartaoFixo(ix, f, mes);
  const itens = fixos.map(f => {
    const pagos = lancs.filter(l => l.fixoId === f.id);
    const cobranca = !pagos.length && !porDiaria(f) ? noCartao(f) : null;
    if (cobranca) pagos.push(cobranca);
    const real = pagos.length ? sum(pagos) : null;
    const anual = !!f.anual;
    const venceEsteMes = anual ? Number(mes.slice(5, 7)) === (f.mesVenc || 1) : true;
    // per visit (diária every Wednesday): 4 or 5 a month, paid one by one
    if (porDiaria(f) && (f.depois || f.fim)) {
      // one payment on the pay day, for all of last month's diárias
      const ref = mesDasDiarias(f, mes);
      const vezes = datasDaDiaria(f, ref).length;
      const previsto = vezes * f.valorVez;
      return {
        fixo: f, anual: false, venceEsteMes: true, previsto, real, pago: real != null || vezes === 0, vezes, ref, depois: true,
        valor: real != null ? real : previsto, provisao: 0, lancs: pagos,
      };
    }
    if (porDiaria(f)) {
      const vezes = datasDaDiaria(f, mes).length;
      const previsto = vezes * f.valorVez;
      const pago = pagos.length >= vezes;
      return {
        fixo: f, anual: false, venceEsteMes: true, previsto, real, pago, vezes, pagas: pagos.length,
        valor: pago ? real : Math.max(previsto, real || 0), provisao: 0, lancs: pagos,
      };
    }
    return {
      // charged on the card: the card bill pays it, it is never paid apart
      fixo: f, anual, venceEsteMes, previsto: f.varia ? mediaDoFixo(ix, f, mes) : (f.valorPrevisto || 0), real, pago: real != null, noCartao: !!cobranca, varia: !!f.varia, cartao: !porDiaria(f) && cartao(f),
      valor: real != null ? real : (f.varia ? mediaDoFixo(ix, f, mes) : (f.valorPrevisto || 0)),
      provisao: anual ? Math.round((f.valorPrevisto || 0) / 12) : 0,
      lancs: pagos,
    };
  });
  // charges in a fixed-bill category (Academia, Moradia...) that no bill claimed are fixed costs too
  const cmFix = catMap(ix);
  const emCatFixa = soltos.filter(l => !usados.has(l.id) && cmFix.get(l.catId)?.grupo === 'fixo');
  const avulsos = [...lancs.filter(l => !l.fixoId || !ids.has(l.fixoId)), ...emCatFixa];
  const mensal = sum(itens.filter(i => !i.anual)) + sum(avulsos);
  const provisao = sum(itens, i => i.provisao);
  return { itens, avulsos, mensal, provisao, total: mensal + provisao };
}

// ---------------------------------------------------------------- spending in a period

// Every real spending between two dates (inclusive), as one flat list:
// entries typed gasto or fixa, plus installments. Each item says whether it
// is fixed, an installment or variable.
// A category charged every month (pet health plan, card insurance), itself or its group.
export const catRecorrente = (cm, catId) => { const c = cm.get(catId); return !!c && (!!c.recorrente || !!cm.get(c.pai)?.recorrente); };

// `porCompra`: by the purchase date even on the card (habits: the diagnosis
// and the budget); by default a card purchase counts in its bill's month.
export function gastosEntre(ix, de, ate, { porCompra = false } = {}) {
  const cm = catMap(ix);
  const out = [];
  for (const l of list(ix, 'lanc')) {
    if (l.pendente || (l.tipo !== 'gasto' && l.tipo !== 'fixa')) continue;
    const dia = porCompra ? l.data : diaDoGasto(ix, l);
    if (dia < de || dia > ate) continue;
    const fixo = l.tipo === 'fixa' || cm.get(l.catId)?.grupo === 'fixo' || catRecorrente(cm, l.catId);
    out.push({ id: l.id, _k: 'lanc', valor: l.valor, data: dia, compra: l.data, catId: l.catId, obs: l.obs, pagto: l.pagto, fixoId: l.fixoId, daMeta: l.daMeta || null, pontual: !!l.pontual, grupo: fixo ? 'fixo' : 'variavel' });
  }
  for (const p of list(ix, 'parc')) {
    for (const x of parcelasAtivas(p)) {
      const dia = porCompra ? x.dia : diaDoGasto(ix, { pagto: x.pagto, data: x.dia });
      if (dia < de || dia > ate) continue;
      out.push({ id: p.id, _k: 'parc', valor: x.valor, data: dia, compra: x.dia, catId: x.catId, obs: x.obs, pagto: x.pagto, i: x.i, n: x.n, daMeta: p.daMeta || null, pontual: !!p.pontual, grupo: 'parcela' });
    }
  }
  // a reimbursement lands in the same month as the purchase it pays back (a card purchase: its bill's month)
  for (const r of reembolsos(ix)) {
    const dia = porCompra || !r.ref ? r.data : diaDoGasto(ix, { pagto: r.pagto, data: r.data });
    if (dia >= de && dia <= ate) out.push({ ...r, data: dia });
  }
  return out;
}

// The period of a (money) month; the current one only runs until today.
// With a salary day (28), October runs from 28/09 to 27/10.
export function periodoDoMes(mes, hoje) {
  const dia = getDiaCiclo();
  const de = dia > 1 ? dateIn(addMonths(mes, -1), dia) : `${mes}-01`;
  const fim = dia > 1 ? dateIn(mes, dia - 1) : `${mes}-${String(daysInMonth(mes)).padStart(2, '0')}`;
  const ate = hoje && mesDe(hoje) === mes ? hoje : fim;
  return { de, ate, fim };
}

// The previous month cut at the same number of days as this one so far.
function mesmoTrechoAnterior(mes, atual) {
  const ant = periodoDoMes(addMonths(mes, -1));
  if (atual.ate === atual.fim) return ant;
  const corte = addDays(ant.de, daysBetween(atual.de, atual.ate));
  return { de: ant.de, ate: corte < ant.fim ? corte : ant.fim };
}

// Fixed x variable, cost per day, income and what was left, for any period.
export function resumoEntre(ix, de, ate) {
  const itens = gastosEntre(ix, de, ate);
  const fixo = sum(itens.filter(i => i.grupo === 'fixo'));
  const parcelas = sum(itens.filter(i => i.grupo === 'parcela'));
  const variavel = sum(itens.filter(i => i.grupo === 'variavel'));
  const total = fixo + parcelas + variavel;
  const dias = Math.max(1, daysBetween(de, ate) + 1);
  const rendas = rendasEntre(ix, de, ate);
  const lancs = list(ix, 'lanc').filter(l => !l.pendente && l.data >= de && l.data <= ate);
  const guardado = sum(lancs.filter(l => (l.tipo === 'invest' || l.tipo === 'aporte') && !l.inicial));
  const porCat = new Map();
  for (const i of itens) porCat.set(i.catId || null, (porCat.get(i.catId || null) || 0) + i.valor);
  for (const [k, v] of porCat) if (v < 0) porCat.set(k, 0); // paid back more than spent: zero, never negative
  return {
    de, ate, dias, itens, total, fixo, parcelas, variavel,
    porDia: Math.round(total / dias),
    variavelPorDia: Math.round(variavel / dias),
    renda: rendas.total, rendaBase: rendas.base, freela: rendas.freela,
    sobrou: rendas.total - total,
    taxa: rendas.total > 0 ? Math.round(((rendas.total - total) * TOTAL_BPS) / rendas.total) : null,
    guardado, porCat,
  };
}

export function resumoDoMes(ix, mes, hoje) {
  const { de, ate } = periodoDoMes(mes, hoje);
  return { mes, ...resumoEntre(ix, de, ate) };
}

// How much was actually left each month: income minus every spending.
export function sobrouPorMes(ix, ateMes, n = 6, hoje) {
  const out = [];
  for (let i = n - 1; i >= 0; i--) {
    const mes = addMonths(ateMes, -i);
    const r = resumoDoMes(ix, mes, hoje);
    out.push({ mes, renda: r.renda, gastos: r.total, sobrou: r.sobrou, taxa: r.taxa, guardado: r.guardado });
  }
  return out;
}

// This period against the same number of days of the previous one.
export function comparar(ix, mes, hoje) {
  const atual = periodoDoMes(mes, hoje);
  const a = mesmoTrechoAnterior(mes, atual);
  const antes = resumoEntre(ix, a.de, a.ate).total;
  const agora = resumoEntre(ix, atual.de, atual.ate).total;
  return { agora, antes, diff: agora - antes, pct: antes > 0 ? Math.round(((agora - antes) * TOTAL_BPS) / antes) : null };
}

export function gastoPorCategoria(ix, de, ate) {
  return resumoEntre(ix, de, ate).porCat;
}

// ---------------------------------------------------------------- the diagnosis

// The first 30 days: record everything, no budget.
export function diagnostico(inicio, hoje, dias = DEFAULTS.diasDiagnostico) {
  if (!inicio) return null;
  const fim = addDays(inicio, dias - 1);
  const dia = Math.min(dias, Math.max(1, daysBetween(inicio, hoje) + 1));
  return { inicio, fim, dias, dia, concluido: hoje > fim, faltam: Math.max(0, daysBetween(hoje, fim)) };
}

// Small spending that repeats (delivery, apps, coffee): grouped by what was
// written in "Onde / o quê", or by category when nothing was written.
export function gotinhas(ix, de, ate, { limite = DEFAULTS.limiteGotinha, minVezes = DEFAULTS.minGotinha } = {}) {
  const dias = Math.max(1, daysBetween(de, ate) + 1);
  const pequenos = gastosEntre(ix, de, ate).filter(i => i.grupo === 'variavel' && i.valor > 0 && i.valor <= limite);
  const grupos = new Map();
  for (const i of pequenos) {
    const k = chave(i.obs) || `cat:${i.catId || ''}`;
    let g = grupos.get(k);
    if (!g) { g = { chave: k, rotulo: k.startsWith('cat:') ? null : String(i.obs).trim(), catId: i.catId || null, vezes: 0, total: 0, itens: [] }; grupos.set(k, g); }
    g.vezes += 1;
    g.total += i.valor;
    g.itens.push(i);
  }
  const porMes = (v) => Math.round((v * 30) / dias);
  const lista = [...grupos.values()]
    .filter(g => g.vezes >= minVezes)
    .map(g => ({ ...g, media: Math.round(g.total / g.vezes), porMes: porMes(g.total), porAno: porMes(g.total) * 12 }))
    .sort((a, b) => b.total - a.total);
  const total = sum(lista, g => g.total);
  return { grupos: lista, total, vezes: sum(lista, g => g.vezes), porMes: porMes(total), porAno: porMes(total) * 12, dias, limite };
}

const mediana = (vals) => {
  const s = [...vals].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2);
};

// Every subscription: the fixed costs marked as assinatura, plus charges that
// look like one: same name, almost the same amount (5%) and about the same
// day, in 2 or more of the last 3 months.
// `ignorar`: bill texts I said are not subscriptions.
export function assinaturas(ix, mes, ignorar = []) {
  const registradas = fixosAtivos(ix, mes).filter(f => f.assinatura).map(f => {
    // no expected amount typed: the last payment says what it costs
    const ultimo = list(ix, 'lanc').filter(l => l.fixoId === f.id && !l.pendente && l.valor > 0 && mesDe(l.data) <= mes).sort((a, b) => (a.data < b.data ? 1 : -1))[0];
    const valor = f.valorPrevisto || ultimo?.valor || 0;
    const mensal = f.anual ? Math.round(valor / 12) : valor;
    return { fixo: f, mensal, anual: mensal * 12 };
  });
  const conhecidas = new Set([...list(ix, 'fixo').flatMap(f => [chave(f.nome), f.cobranca]), ...ignorar].filter(Boolean));
  const grupos = new Map();
  for (const l of list(ix, 'lanc')) {
    if (l.pendente || l.fixoId || (l.tipo !== 'gasto' && l.tipo !== 'fixa')) continue;
    const m = mesDe(l.data);
    if (m > mes || m < addMonths(mes, -2)) continue;
    const k = chave(l.obs);
    if (!k || conhecidas.has(k)) continue;
    if (!grupos.has(k)) grupos.set(k, []);
    grupos.get(k).push(l);
  }
  const detectadas = [];
  for (const [k, ls] of grupos) {
    const meses = new Set(ls.map(l => mesDe(l.data)));
    if (meses.size < 2 || ls.length > meses.size + 1) continue; // many charges a month = a habit, not a subscription
    const med = mediana(ls.map(l => l.valor));
    if (!ls.every(l => Math.abs(l.valor - med) <= Math.max(100, med / 20))) continue;
    const dias = ls.map(l => dayOf(l.data));
    if (Math.max(...dias) - Math.min(...dias) > 6) continue;
    const ultimo = ls.slice().sort((a, b) => (a.data < b.data ? 1 : -1))[0];
    detectadas.push({ chave: k, nome: String(ultimo.obs).trim(), valor: ultimo.valor, catId: ultimo.catId, meses: meses.size, dia: dayOf(ultimo.data), anual: ultimo.valor * 12 });
  }
  // charges in "recurring" categories (card insurance, annual fee): one bill is
  // enough to know they come every month
  const cm = catMap(ix);
  // the Assinaturas category counts too: putting a charge there says it is one
  const ehAssinatura = (c) => !!c && (c.recorrente || /assinatura/i.test(c.nome));
  const recorrente = (catId) => { const c = cm.get(catId); return ehAssinatura(c) || ehAssinatura(cm.get(c?.pai)); };
  const ja = new Set(detectadas.map(d => d.chave));
  const cobr = new Map();
  const janela = (m) => m <= mes && m >= addMonths(mes, -1);
  for (const l of list(ix, 'lanc')) {
    if (l.pendente || l.fixoId || !recorrente(l.catId) || !janela(mesDe(l.data)) || l.valor <= 0) continue;
    const k = chave(l.obs) || `cat:${l.catId}`;
    if (!conhecidas.has(k) && !ja.has(k) && (!cobr.has(k) || cobr.get(k).data < l.data)) cobr.set(k, { data: l.data, nome: String(l.obs || cm.get(l.catId).nome).trim(), valor: l.valor, catId: l.catId });
  }
  for (const p of list(ix, 'parc')) {
    if (!recorrente(p.catId)) continue;
    const x = parcelasAtivas(p).find(y => janela(y.mes));
    const k = chave(p.obs) || `cat:${p.catId}`;
    if (x && !conhecidas.has(k) && !ja.has(k)) cobr.set(k, { data: x.data, nome: String(p.obs || cm.get(p.catId).nome).trim(), valor: x.valor, catId: p.catId, parcela: `${x.i}/${x.n}` });
  }
  for (const [k, c] of cobr) detectadas.push({ chave: k, nome: c.nome, valor: c.valor, catId: c.catId, meses: 1, dia: dayOf(c.data), anual: c.valor * 12, cobranca: true, parcela: c.parcela || null });
  detectadas.sort((a, b) => b.valor - a.valor);
  registradas.sort((a, b) => b.mensal - a.mensal);
  const totalMensal = sum(registradas, a => a.mensal) + sum(detectadas);
  return { registradas, detectadas, totalMensal, totalAnual: totalMensal * 12 };
}

// Rule: every recurring cost (fixed bills, subscriptions, installments) must
// fit inside the main salary. Freelas are for saving, never for living.
export function coberturaBase(ix, mes, hoje) {
  const base = baseDe(ix, mes);
  const fixos = fixosDoMes(ix, mes);
  const parcelas = parcelasAPagar(ix, mes);
  // charges in "every month" categories (on the card, no bill to mark) are recurring too
  const cm = catMap(ix);
  const ligados = new Set(fixos.itens.flatMap(i => i.lancs.map(l => l.id)));
  const jaNosFixos = new Set(fixos.avulsos.map(l => l.id));
  const mensais = sum(lancsDoMes(ix, mes).filter(l => !l.pendente && l.tipo === 'gasto' && !l.fixoId && !ligados.has(l.id) && !jaNosFixos.has(l.id) && catRecorrente(cm, l.catId)));
  const recorrente = fixos.total + parcelas.total + mensais;
  const rendas = rendasDoMes(ix, mes);
  const gastos = resumoDoMes(ix, mes, hoje).total;
  // what the salary could pay this month: what came in, or what is expected
  const salario = Math.max(rendas.base, base);
  const usoFreela = Math.min(rendas.freela, Math.max(0, gastos - salario));
  return {
    base, fixos: fixos.total, parcelas: parcelas.total, mensais, recorrente,
    pct: base > 0 ? Math.round((recorrente * TOTAL_BPS) / base) : null,
    sobra: base - recorrente,
    ok: base > 0 && recorrente <= base,
    semBase: base <= 0,
    gastos, freela: rendas.freela, usoFreela,
  };
}

// What is left of the salary this month, going down with every expense:
// salary (received, or the expected one) minus everything spent so far minus
// the fixed bills still to come this month. Freelas stay apart (for saving).
// The money of the month, as it leaves the salary: what I paid by Pix, debit
// or cash, the card bills paid (or still due) this month, and the bills still
// to come. Card purchases made now go into a coming bill, so they count when
// that bill is paid; they show apart as "on the card".
export function sobraDoMes(ix, mes, hoje) {
  const rendas = rendasDoMes(ix, mes);
  const base = baseDe(ix, mes);
  const salario = rendas.base || base;
  const { de, ate, fim } = periodoDoMes(mes, hoje);
  const ids = new Set(cartoes(ix).map(c => c.id));
  const itens = gastosEntre(ix, de, ate);
  // paid with saved money (the emergency fund): a real cost, but never out of the salary
  const daReserva = sum(itens.filter(i => i.daMeta));
  const foraDoCartao = sum(itens.filter(i => !ids.has(i.pagto) && !i.daMeta));
  const noCartao = sum(list(ix, 'lanc').filter(l => !l.pendente && !l.daMeta && (l.tipo === 'gasto' || l.tipo === 'fixa') && ids.has(l.pagto) && l.data >= de && l.data <= ate));
  // card bills: payments made this month, and what is still due this month
  const atual = hoje && mesDe(hoje) === mes;
  let faturasPagas = 0; let faturasAPagar = 0;
  for (const c of cartoes(ix)) {
    for (const f of faturasDoCartao(ix, c, hoje || fim)) {
      // the part of the bill covered by saved money does not come out of the salary
      let reserva = sum(f.itens.filter(it => ix.byId.get(it.id)?.daMeta));
      const aPagar = f.falta > 0 && (mesDe(f.vence) === mes || (atual && f.vence < de)) ? f.falta : 0;
      const tiraA = Math.min(reserva, aPagar);
      faturasAPagar += aPagar - tiraA;
      reserva -= tiraA;
      const pagos = sum(f.pagamentos.filter(pg => mesDe(pg.data) === mes), pg => pg.valor);
      faturasPagas += pagos - Math.min(reserva, pagos);
    }
  }
  const aVirFixos = sum(fixosDoMes(ix, mes).itens.filter(i => !i.pago && !i.cartao && (!i.anual || i.venceEsteMes)), i => Math.max(0, i.previsto - (i.real || 0)));
  // installments off the card (boleto, carnê) due later this month
  const parcAVir = atual && hoje < fim ? sum(gastosEntre(ix, addDays(hoje, 1), fim).filter(i => i.grupo === 'parcela' && !ids.has(i.pagto) && !i.daMeta)) : 0;
  // what I put aside from the salary is no longer there to spend (freela savings never came from it)
  const guardado = sum(list(ix, 'lanc').filter(l => !l.pendente && !l.voluntario && !l.inicial && (l.tipo === 'invest' || l.tipo === 'aporte') && l.data >= de && l.data <= ate));
  const gastos = foraDoCartao + faturasPagas;
  const autos = guardarAutoDoMes(ix, mes);
  const guardarAVir = sum(autos.filter(x => !x.feito), x => x.valor);
  const guardadoAuto = sum(autos.filter(x => x.feito), x => x.valor);
  const aVir = aVirFixos + parcAVir + faturasAPagar + guardarAVir;
  const total = gastos + aVir;
  const usado = total + guardado;
  return {
    // what I have now (came in − went out), and what is left once the bills still to come are paid
    salario, recebido: rendas.base > 0, saldoAntes: rendas.saldoAntes, gastos, aVir, total, guardado,
    tenho: salario + rendas.saldoAntes - gastos - guardado, sobra: salario + rendas.saldoAntes - usado,
    faturasPagas, faturasAPagar, noCartao, daReserva, guardarAVir, guardadoAuto, guardarAuto: guardarAVir + guardadoAuto,
    pct: salario > 0 ? Math.round((usado * TOTAL_BPS) / salario) : null,
    freela: rendas.freela, reembolso: rendas.reembolso,
  };
}

// The money for the day-to-day this month, fixed for the whole month: the
// salary minus the card bills of the month (paid or due; last month's card
// spending and the installments are in them) minus the fixed bills paid apart
// and installments off the card. Pix and debit spending is what the budget
// splits, so it never makes this go down.
export function paraODiaADia(ix, mes, hoje) {
  const s = sobraDoMes(ix, mes, hoje);
  const ids = new Set(cartoes(ix).map(c => c.id));
  const { de, ate } = periodoDoMes(mes);
  const doMes = fixosDoMes(ix, mes).itens.filter(i => !i.anual || i.venceEsteMes);
  // the ones that come on the card are inside the bill already
  const fixosItens = doMes.map(i => ({ fixo: i.fixo, valor: i.valor, noCartao: !!(i.cartao || i.noCartao), marcado: !!i.fixo.pagoNoCartao }));
  const fixos = sum(fixosItens.filter(i => !i.noCartao), i => i.valor);
  const parcelas = sum(gastosEntre(ix, de, ate).filter(i => i.grupo === 'parcela' && !ids.has(i.pagto) && !i.daMeta));
  const faturas = s.faturasPagas + s.faturasAPagar;
  return { salario: s.salario, saldoAntes: s.saldoAntes, faturas, faturasPagas: s.faturasPagas, fixos, fixosItens, parcelas, guardarAuto: s.guardarAuto, livre: s.salario + s.saldoAntes - faturas - fixos - parcelas - s.guardarAuto };
}

// Everything still to pay this month, in one list: fixed bills (and diárias)
// and card bills due this month (they count in the Total until paid).
export function aPagarDoMes(ix, mes, hoje) {
  const out = [];
  for (const i of fixosDoMes(ix, mes).itens) {
    if (i.pago || i.cartao || (i.anual && !i.venceEsteMes)) continue;
    const falta = Math.max(0, i.previsto - (i.real || 0));
    if (!falta) continue;
    const porVez = i.vezes != null && !i.depois;
    out.push({
      tipo: 'fixo', id: i.fixo.id, nome: i.fixo.nome, fixo: i.fixo, falta,
      valor: porVez ? i.fixo.valorVez : falta, varia: !!i.varia,
      vence: porVez ? (datasDaDiaria(i.fixo, mes)[i.pagas] || null) : diaDoMes(mes, i.fixo.diaVenc || 1),
      porVez, pagas: i.pagas, vezes: i.vezes, ref: i.ref || null,
    });
  }
  const { fim } = periodoDoMes(mes);
  for (const c of cartoes(ix)) {
    for (const f of faturasDoCartao(ix, c, hoje)) {
      if (f.falta <= 0 || f.status === 'futura' || f.status === 'paga' || f.vence > fim) continue;
      out.push({ tipo: 'fatura', id: c.id, nome: c.nome, vence: f.vence, valor: f.falta, falta: f.falta, status: f.status, cartao: c });
    }
  }
  // automatic savings still to happen this month (recorded on their own on the day)
  for (const x of guardarAutoDoMes(ix, mes)) if (!x.feito) out.push({ tipo: 'guardar', id: x.fixo.id, nome: x.fixo.nome, vence: x.data, valor: x.valor, falta: x.valor });
  // installments off the card (debit, boleto) still to come this month: they leave on their own date
  const ids = new Set(cartoes(ix).map(c => c.id));
  const cm = catMap(ix);
  if (hoje && hoje < fim) {
    for (const i of gastosEntre(ix, addDays(hoje, 1), fim).filter(x => x.grupo === 'parcela' && !ids.has(x.pagto))) {
      out.push({ tipo: 'parcela', id: i.id, nome: i.obs || cm.get(i.catId)?.nome || 'Parcela', vence: i.data, valor: i.valor, falta: i.valor, i: i.i, n: i.n, daMeta: !!i.daMeta });
    }
  }
  return out.sort((a, b) => ((a.vence || '9') < (b.vence || '9') ? -1 : 1));
}

// ---------------------------------------------------------------- the budget (after the diagnosis)

const arred10 = (v) => Math.ceil(v / 1000) * 1000;

// A budget from what really happened in a period: each variable category at
// its real monthly amount (rounded up to R$ 10), extras a bit lower.
// Fixed bills and installments stay as they are; what is left of the salary
// is the monthly saving.
export function sugerirOrcamento(ix, de, ate, mes, { cortaExtra = DEFAULTS.cortaExtra } = {}) {
  const cm = catMap(ix);
  const dias = Math.max(1, daysBetween(de, ate) + 1);
  const porCat = new Map();
  // the diagnosis is about habits: card purchases by their own date (the bill came later)
  // one-offs (the car repair) and what saved money paid are not habits: out of the suggestion
  for (const i of gastosEntre(ix, de, ate, { porCompra: true })) {
    if (i.grupo !== 'variavel' || i.pontual || i.daMeta) continue;
    porCat.set(i.catId || null, (porCat.get(i.catId || null) || 0) + i.valor);
  }
  const rows = [...porCat.entries()]
    .filter(([catId, v]) => catId && cm.has(catId) && v > 0)
    .map(([catId, v]) => {
      const cat = cm.get(catId);
      const real = Math.round((v * 30) / dias);
      const sugestao = ehExtra(cm, catId) ? arred10(real - applyBps(real, cortaExtra)) : arred10(real);
      // essentials (mercado, combustível, ração) keep what they really cost; choices get 15% less
      return { catId, cat, real, sugestao, essencial: !ehExtra(cm, catId) };
    })
    .sort((a, b) => b.real - a.real);
  const base = baseDe(ix, mes);
  const fixos = fixosDoMes(ix, mes).total;
  const parcelas = parcelasAPagar(ix, mes).total;
  const variavel = sum(rows, r => r.sugestao);
  const realVariavel = sum(rows, r => r.real);
  return {
    rows, base, fixos, parcelas, variavel, realVariavel, dias,
    guardar: base - fixos - parcelas - variavel,
    economia: Math.max(0, realVariavel - variavel),
  };
}

// A choice ("extra") or an essential, by the category or its group.
export const ehExtra = (cm, catId) => !!cm.get(catId)?.extra || !!cm.get(cm.get(catId)?.pai)?.extra;

// The month's budget, by purchase date (what I am spending now), with the
// pace of the month: where each category should be by today.
export function orcamentoDoMes(ix, mes, hoje) {
  const plano = planoDe(ix, mes);
  if (!temOrcamento(plano)) return null;
  const cm = catMap(ix);
  const { de, ate, fim } = periodoDoMes(mes, hoje);
  const dias = daysBetween(de, fim) + 1;
  const passados = Math.min(dias, daysBetween(de, ate) + 1);
  const ritmo = passados / dias;
  const todos = gastosEntre(ix, de, ate, { porCompra: true }).filter(i => i.grupo === 'variavel' && !i.daMeta);
  // a one-off (the car broke down) is real spending, but not judged against the budget
  const pontuais = todos.filter(i => i.pontual);
  const itens = todos.filter(i => !i.pontual);
  const gasto = new Map();
  for (const i of itens) gasto.set(i.catId, (gasto.get(i.catId) || 0) + i.valor);
  // being paid back more than was spent in a month never makes a category "earn" money
  for (const [k, v] of gasto) if (v < 0) gasto.set(k, 0);
  const rows = Object.entries(plano.limites).map(([catId, limite]) => {
    const g = gasto.get(catId) || 0;
    const essencial = !ehExtra(cm, catId);
    const esperado = Math.round(limite * ritmo);
    const estado = essencial ? (g > limite ? 'acima' : 'ok') : g > limite ? 'passou' : g > esperado ? 'atencao' : 'ok';
    return { catId, cat: cm.get(catId) || null, limite, gasto: g, resta: limite - g, essencial, esperado, estado, pct: limite > 0 ? Math.round((g * TOTAL_BPS) / limite) : null };
  }).sort((a, b) => b.limite - a.limite);
  const semLimite = [...gasto.entries()].filter(([k]) => !(k in plano.limites)).reduce((a, [, v]) => a + v, 0);
  const limite = sum(rows, r => r.limite);
  const gastoTotal = sum(rows, r => r.gasto) + semLimite;
  const parte = (ess) => { const rs = rows.filter(r => r.essencial === ess); return { limite: sum(rs, r => r.limite), gasto: sum(rs, r => r.gasto) }; };
  // spending day by day (accumulated), against the even path to the limit
  const porDia = new Map();
  for (const i of itens) porDia.set(i.data, (porDia.get(i.data) || 0) + i.valor);
  const serie = [];
  let acum = 0;
  for (let k = 0; k < passados; k++) { const d = addDays(de, k); acum += porDia.get(d) || 0; serie.push({ dia: d, acum }); }
  return {
    plano, rows, limite, gasto: gastoTotal, semLimite, resta: limite - gastoTotal, pontuais: sum(pontuais), pontuaisItens: pontuais,
    essenciais: parte(true), escolhas: parte(false),
    de, fim, dias, passados, ritmo, esperado: Math.round(limite * ritmo), serie,
  };
}

// The tracker: the month against what was planned in the budget creator.
// Day-to-day spending by purchase date (one-offs and saved money apart),
// what is left per day, each category against its limit and last month,
// savings, the bills of the month and what went on the card.
export function acompanhamentoDoMes(ix, mes, hoje) {
  const cm = catMap(ix);
  const plano = planoDe(ix, mes);
  const lim = plano?.limites || {};
  const guardarPlano = plano?.guardar || 0;
  const { de, ate, fim } = periodoDoMes(mes, hoje);
  // the money as in the bank (same as Home): what is left after everything that
  // left the account and the bills still to come, minus what I still plan to save.
  // Card purchases come out with next month's bill, so they are not spent yet here.
  const s = sobraDoMes(ix, mes, hoje);
  const idsC = new Set(cartoes(ix).map(c => c.id));
  const caixa = gastosEntre(ix, de, ate).filter(i => i.grupo === 'variavel' && !idsC.has(i.pagto) && !i.daMeta && !i.reembolso);
  const gastoCaixa = sum(caixa);
  // the plan's "guardar" is on top of the automatic savings (those are in sobra already)
  const resta = s.sobra - Math.max(0, guardarPlano - (s.guardado - s.guardadoAuto));
  const pote = resta + gastoCaixa;
  const dias = daysBetween(de, fim) + 1;
  const passados = Math.min(dias, daysBetween(de, ate) + 1);
  const ritmo = passados / dias;
  const doDia = (a, b) => gastosEntre(ix, a, b, { porCompra: true }).filter(i => i.grupo === 'variavel' && !i.daMeta && !i.pontual);
  const itens = doDia(de, ate);
  // by category, each never below zero: a refund lowers only its own category
  const g = new Map();
  for (const i of itens) g.set(i.catId || null, (g.get(i.catId || null) || 0) + i.valor);
  // one-offs (a gift, the car repair) stay out of the categories, but the money is gone all the same
  const pontuaisItens = gastosEntre(ix, de, ate, { porCompra: true }).filter(i => i.grupo === 'variavel' && !i.daMeta && i.pontual && !i.reembolso);
  const pontuais = sum(pontuaisItens);
  const gasto = gastoCaixa;
  // days left counting today: today can still be spent
  const restam = hoje && hoje <= fim ? daysBetween(hoje, fim) + 1 : 0;
  // essentials (market, fuel) are paid no matter what: day by day only splits the choices
  const ehEss = (catId) => !!catId && !ehExtra(cm, catId);
  const porDia = new Map();
  const porDiaEss = new Map();
  // a refund is not a day with negative spending: it only lowers its category
  for (const i of [...itens, ...pontuaisItens]) {
    if (i.reembolso) continue;
    const m = ehEss(i.catId) ? porDiaEss : porDia;
    m.set(i.data, (m.get(i.data) || 0) + i.valor);
  }
  const serie = [];
  for (let k = 0; k < dias; k++) {
    const d = addDays(de, k);
    serie.push({ dia: d, valor: Math.max(0, porDia.get(d) || 0), essencial: Math.max(0, porDiaEss.get(d) || 0), futuro: d > ate });
  }
  // last month, cut to the same number of days
  const pa = periodoDoMes(addMonths(mes, -1));
  const corte = addDays(pa.de, passados - 1);
  const antes = new Map();
  for (const i of doDia(pa.de, corte < pa.fim ? corte : pa.fim)) antes.set(i.catId || null, (antes.get(i.catId || null) || 0) + i.valor);
  const ids = [...new Set([...Object.keys(lim), ...g.keys()])].filter(id => (id in lim) || (g.get(id) || 0) > 0);
  const limEss = sum(Object.entries(lim).filter(([id]) => ehEss(id)), ([, v]) => v);
  const cats = ids.map(catId => {
    const gc = Math.max(0, g.get(catId) || 0);
    const limite = catId in lim ? lim[catId] : null;
    const essencial = !!catId && !ehExtra(cm, catId);
    const esperado = limite != null ? Math.round(limite * ritmo) : null;
    const estado = limite == null ? 'sem' : gc > limite ? (essencial ? 'acima' : 'passou') : !essencial && gc > esperado ? 'atencao' : 'ok';
    return { catId, cat: cm.get(catId) || null, limite, gasto: gc, resta: limite != null ? limite - gc : null, essencial, esperado, estado, antes: Math.max(0, antes.get(catId) || 0) };
  }).sort((a, b) => (a.limite == null) - (b.limite == null)
    || ((b.estado === 'passou' || b.estado === 'acima') - (a.estado === 'passou' || a.estado === 'acima'))
    || (a.limite != null ? b.gasto / (b.limite || 1) - a.gasto / (a.limite || 1) : b.gasto - a.gasto));
  // what the essentials still need from this month's money stays reserved
  const caixaCat = new Map();
  for (const i of caixa) caixaCat.set(i.catId || null, (caixaCat.get(i.catId || null) || 0) + i.valor);
  const essenciais = cats.filter(c => c.essencial && c.limite != null).map(c => ({ cat: c.cat, falta: Math.max(0, c.limite - (caixaCat.get(c.catId) || 0)) })).filter(x => x.falta > 0);
  const reservaEss = sum(essenciais, x => x.falta);
  const livreEscolhas = resta - reservaEss;
  // what already left the account, split: essentials and choices
  const gastoEss = sum(caixa.filter(i => ehEss(i.catId)));
  const gastoEsc = gastoCaixa - gastoEss;
  const porDiaPode = restam > 0 ? Math.floor(Math.max(0, livreEscolhas) / restam) : null;
  const metaDia = dias > 0 ? Math.round(Math.max(0, pote - limEss) / dias) : 0;
  // the bills of the month: what already left and what is still to come
  const fx = fixosDoMes(ix, mes).itens.filter(i => !i.cartao && !i.noCartao && (!i.anual || i.venceEsteMes));
  const parcPagas = sum(gastosEntre(ix, de, ate).filter(i => i.grupo === 'parcela' && !idsC.has(i.pagto) && !i.daMeta));
  const contasPagas = sum(fx.filter(i => i.pago), i => i.real || 0) + s.faturasPagas + parcPagas;
  return {
    plano, pote, guardarPlano, gasto, resta, restam, porDiaPode, dias, passados, ritmo, serie, metaDia, cats,
    essenciais, reservaEss, livreEscolhas, limEss, gastoEss, gastoEsc, pendentes: pendentes(ix).length, pontuais, pontuaisItens,
    guardado: s.guardado, guardarAuto: s.guardarAuto,
    // still to save this month: the plan's extra not done yet + automatic ones not happened yet
    guardarFalta: Math.max(0, guardarPlano - (s.guardado - s.guardadoAuto)) + s.guardarAVir, contas: { pagas: contasPagas, faltam: s.aVir }, noCartao: s.noCartao,
  };
}

// ---------------------------------------------------------------- indicators

export function guardadoExtras(ix, mes) {
  const cm = catMap(ix);
  const guardado = sum(lancsDoMes(ix, mes).filter(l => (l.tipo === 'invest' || l.tipo === 'aporte') && !l.inicial));
  const porCat = new Map();
  let extras = 0;
  const { de, ate } = periodoDoMes(mes);
  for (const i of gastosEntre(ix, de, ate)) {
    if (!cm.get(i.catId)?.extra) continue;
    extras += i.valor;
    porCat.set(i.catId, (porCat.get(i.catId) || 0) + i.valor);
  }
  const maior = [...porCat.entries()].sort((a, b) => b[1] - a[1])[0];
  return { guardado, extras, ganhando: guardado >= extras && guardado > 0, maiorExtra: maior ? { cat: cm.get(maior[0]), valor: maior[1] } : null };
}

export function metaProgresso(ix, meta, hojeMes) {
  const aportes = list(ix, 'lanc').filter(l => l.tipo === 'aporte' && l.metaId === meta.id && !l.pendente);
  // expenses paid with this goal's money (the car broke down: paid with the emergency fund)
  const usos = [...list(ix, 'lanc').filter(l => !l.pendente && l.daMeta === meta.id), ...list(ix, 'parc').filter(p => p.daMeta === meta.id).map(p => ({ ...p, valor: p.valorTotal }))]
    .sort((a, b) => (a.data < b.data ? 1 : -1));
  const usado = sum(usos);
  const guardado = sum(aportes) - usado;
  const falta = Math.max(0, (meta.alvo || 0) - guardado);
  let porMes = null;
  if (meta.prazo && falta > 0 && hojeMes) {
    const [ya, ma] = hojeMes.split('-').map(Number);
    const [yb, mb] = meta.prazo.split('-').map(Number);
    const meses = Math.max(1, (yb * 12 + mb) - (ya * 12 + ma) + 1);
    porMes = Math.ceil(falta / meses);
  }
  const pct = meta.alvo ? Math.min(TOTAL_BPS, Math.round((guardado * TOTAL_BPS) / meta.alvo)) : 0;
  const porMesHist = new Map();
  for (const l of aportes) porMesHist.set(mesDe(l.data), (porMesHist.get(mesDe(l.data)) || 0) + l.valor);
  return { guardado, falta, pct, porMes, porMesHist, aportes, usos, usado };
}

// Which card bill a purchase date falls into.
export function faturaDe(date, fechamento, vencimento) {
  const m = monthOf(date);
  const closeMonth = dayOf(date) <= fechamento ? m : addMonths(m, 1);
  const dueMonth = vencimento > fechamento ? closeMonth : addMonths(closeMonth, 1);
  return dateIn(dueMonth, vencimento);
}

// The closing day of the bill that is due on `vence`.
export function fechamentoDe(venceMes, fechamento, vencimento) {
  const m = monthOf(`${venceMes}-01`);
  return dateIn(vencimento > fechamento ? m : addMonths(m, -1), fechamento);
}

// Every bill of one card: purchases (installments land on the bill of their
// own date), the starting balance typed at setup, and what I paid.
// status: 'paga' | 'atrasada' (due date passed, not fully paid) |
//         'fechada' (closed, waiting to be paid) | 'aberta' (still taking purchases) | 'futura'
export function faturasDoCartao(ix, cartao, hoje) {
  const bills = new Map();
  // the open bill always exists, even before the first purchase
  const bill = (vence) => {
    let b = bills.get(vence);
    if (!b) {
      const fecha = fechamentoDe(monthOf(vence), cartao.fechamento, cartao.vencimento);
      b = { cartao, vence, fecha, compras: 0, inicial: 0, pago: 0, itens: [], pagamentos: [] };
      bills.set(vence, b);
    }
    return b;
  };
  const due = (data) => faturaDe(data, cartao.fechamento, cartao.vencimento);
  for (const l of list(ix, 'lanc')) {
    if (l.pagto !== cartao.id || l.pendente || (l.tipo !== 'gasto' && l.tipo !== 'fixa')) continue;
    const b = bill(due(l.data));
    b.compras += l.valor;
    b.itens.push({ id: l.id, _k: 'lanc', data: l.data, valor: l.valor, obs: l.obs, catId: l.catId });
  }
  for (const p of list(ix, 'parc').filter(p => p.pagto === cartao.id)) {
    for (const x of parcelasAtivas(p)) {
      const b = bill(due(x.data));
      b.compras += x.valor;
      b.itens.push({ id: p.id, _k: 'parc', data: x.data, valor: x.valor, obs: p.obs, catId: p.catId, i: x.i, n: x.n });
    }
  }
  for (const f of list(ix, 'faturaInicial').filter(f => f.pagto === cartao.id)) bill(f.vence).inicial += f.valor;
  for (const pg of list(ix, 'pagfat').filter(f => f.pagto === cartao.id)) { const b = bill(pg.vence); b.pago += pg.valor; b.pagamentos.push(pg); }
  bill(faturaDe(hoje, cartao.fechamento, cartao.vencimento));
  return [...bills.values()].map(b => {
    const total = b.compras + b.inicial;
    const falta = Math.max(0, total - b.pago);
    let status;
    if (total > 0 && falta === 0) status = 'paga';
    else if (hoje > b.vence) status = falta > 0 ? 'atrasada' : 'paga';
    else if (hoje > b.fecha) status = 'fechada';
    else if (b.vence === faturaDe(hoje, cartao.fechamento, cartao.vencimento)) status = 'aberta';
    else status = 'futura';
    b.itens.sort((x, y) => (x.data < y.data ? 1 : -1));
    return { ...b, total, falta, status };
  }).sort((x, y) => (x.vence < y.vence ? -1 : 1));
}

export const cartoes = (ix) => list(ix, 'pagto').filter(p => p.tipo === 'credito' && p.fechamento && p.vencimento && !p.arquivado);

// The pile of card bills: everything I still owe on every card, what is
// overdue, and how much each coming month's bills take from the salary.
export function faturasResumo(ix, hoje, meses = 12) {
  const porCartao = cartoes(ix).map(c => {
    const fs = faturasDoCartao(ix, c, hoje);
    const abertas = fs.filter(f => f.falta > 0);
    return {
      cartao: c, faturas: fs,
      atual: fs.find(f => f.status === 'aberta') || null,
      aPagar: fs.filter(f => f.status === 'fechada' || f.status === 'atrasada'),
      deve: sum(abertas, f => f.falta),
      atrasado: sum(fs.filter(f => f.status === 'atrasada'), f => f.falta),
    };
  });
  const mes0 = mesDe(hoje);
  const porMes = [];
  for (let i = 0; i < meses; i++) {
    const mes = addMonths(mes0, i);
    const base = baseDe(ix, mes);
    const total = sum(porCartao.flatMap(c => c.faturas.filter(f => mesDe(f.vence) === mes && f.status !== 'paga')), f => f.falta);
    porMes.push({ mes, total, base, pct: base > 0 ? Math.round((total * TOTAL_BPS) / base) : null });
  }
  return {
    porCartao, porMes,
    deve: sum(porCartao, c => c.deve),
    atrasado: sum(porCartao, c => c.atrasado),
    parcelasFuturas: sum(list(ix, 'parc').flatMap(parcelasAtivas).filter(x => x.mes > mes0)),
  };
}

// Every installment plan still running: which one is next, where it is (the
// closed bill to pay, the open one, a later one), how many are left, how much
// is still to pay and the due date of the last one. On a card, an installment
// stops counting when its bill is paid; without a card, when its month passes.
export function parcelamentosAtivos(ix, hoje) {
  const mes0 = mesDe(hoje);
  const bills = new Map();
  const onde = (p, x) => {
    const c = p.pagto ? ix.byId.get(p.pagto) : null;
    if (c && c.tipo === 'credito' && c.fechamento && c.vencimento) {
      if (!bills.has(c.id)) bills.set(c.id, new Map(faturasDoCartao(ix, c, hoje).map(f => [f.vence, f])));
      const vence = faturaDe(x.data, c.fechamento, c.vencimento);
      const status = bills.get(c.id).get(vence)?.status || 'futura';
      return { vence, status, paga: status === 'paga' };
    }
    return { vence: x.dia, status: x.mes < mes0 ? 'passada' : 'futura', paga: x.mes < mes0 };
  };
  return list(ix, 'parc').map(p => {
    const futuras = parcelasAtivas(p).map(x => ({ ...x, ...onde(p, x) })).filter(x => !x.paga);
    if (!futuras.length) return null;
    const prox = futuras[0];
    const ult = futuras[futuras.length - 1];
    return {
      parc: p, valorMes: prox.valor, atual: prox.i, n: p.n, restantes: futuras.length, falta: sum(futuras),
      proximaVence: prox.vence, proximaStatus: prox.status, ultimaVence: ult.vence, termina: monthOf(ult.vence),
      cartao: !!(p.pagto && ix.byId.get(p.pagto)?.tipo === 'credito'),
    };
  }).filter(Boolean).sort((a, b) => (a.ultimaVence < b.ultimaVence ? -1 : 1));
}

// How much of each coming month is already taken from the salary by fixed
// bills and installments: the limit every installment puts on its months.
// `extra` simulates a new installment plan before saving it.
export function proximosMeses(ix, desde, n = 12, extra = null) {
  const extraPorMes = new Map();
  if (extra) for (const x of parcelasAtivas(extra)) { const m = mesDePagamento(ix, x); extraPorMes.set(m, (extraPorMes.get(m) || 0) + x.valor); }
  // what was already on the cards when I started, still unpaid: it comes out
  // of the salary of the month it is due (overdue ones: right now)
  const antigasPorMes = new Map();
  const hoje = `${desde}-01`;
  for (const c of cartoes(ix)) {
    for (const f of faturasDoCartao(ix, c, hoje)) {
      const v = Math.min(f.inicial, f.falta);
      if (v <= 0) continue;
      const m = mesDe(f.vence) < desde ? desde : mesDe(f.vence);
      antigasPorMes.set(m, (antigasPorMes.get(m) || 0) + v);
    }
  }
  const out = [];
  for (let i = 0; i < n; i++) {
    const mes = addMonths(desde, i);
    const base = baseDe(ix, mes);
    const fixos = fixosDoMes(ix, mes).total;
    const parcelas = parcelasAPagar(ix, mes).total + (extraPorMes.get(mes) || 0);
    const antigas = antigasPorMes.get(mes) || 0;
    const livre = base - fixos - parcelas - antigas;
    out.push({ mes, base, fixos, parcelas, antigas, novo: extraPorMes.get(mes) || 0, livre, pct: base > 0 ? Math.round(((fixos + parcelas + antigas) * TOTAL_BPS) / base) : null, estoura: base > 0 && livre < 0 });
  }
  return out;
}

// Category totals of this month so far against the same days of last month.
export function variacaoCategorias(ix, mes, hoje) {
  const atual = periodoDoMes(mes, hoje);
  const a = mesmoTrechoAnterior(mes, atual);
  const agora = gastoPorCategoria(ix, atual.de, atual.ate);
  const antes = gastoPorCategoria(ix, a.de, a.ate);
  const ids = new Set([...agora.keys(), ...antes.keys()]);
  return [...ids].filter(Boolean).map(catId => {
    const a = agora.get(catId) || 0;
    const b = antes.get(catId) || 0;
    return { catId, agora: a, antes: b, diff: a - b, pct: b > 0 ? Math.round(((a - b) * TOTAL_BPS) / b) : null };
  });
}

// Months with any real entries.
export function mesesComDados(ix) {
  return new Set(list(ix, 'lanc').filter(l => !l.pendente).map(l => mesDe(l.data))).size;
}

// ---------------------------------------------------------------- card ceiling (after the diagnosis)

// What is already headed to the next card bill, all cards summed: purchases
// in the open bill, installments in it, and recurring card bills (gym,
// subscriptions) expected in it and not charged yet.
export function proximaFatura(ix, hoje) {
  let compras = 0; let parcelas = 0; let inicial = 0; let fecha = null; let vence = null;
  for (const c of cartoes(ix)) {
    const f = faturasDoCartao(ix, c, hoje).find(x => x.status === 'aberta');
    if (!f) continue;
    if (!fecha || f.fecha < fecha) fecha = f.fecha;
    if (!vence || f.vence < vence) vence = f.vence;
    for (const it of f.itens) { if (it._k === 'parc') parcelas += it.valor; else compras += it.valor; }
    inicial += f.inicial;
  }
  const faltam = vence ? fixosDoMes(ix, mesDe(vence)).itens.filter(i => i.cartao && !i.pago).map(i => ({ nome: i.fixo.nome, valor: i.previsto })) : [];
  const recorrentes = sum(faltam);
  return { compras: compras + inicial, parcelas, recorrentes, faltam, total: compras + inicial + parcelas + recorrentes, fecha, vence };
}

// The bills after the open one: what is already committed before any new
// purchase (installments + recurring card bills).
export function faturasComprometidas(ix, hoje, n = 3) {
  const porVence = new Map();
  for (const c of cartoes(ix)) {
    for (const f of faturasDoCartao(ix, c, hoje).filter(x => x.status === 'futura')) {
      const m = mesDe(f.vence);
      const cur = porVence.get(m) || { mes: m, parcelas: 0 };
      cur.parcelas += f.total;
      porVence.set(m, cur);
    }
  }
  const prox = proximaFatura(ix, hoje);
  const out = [];
  for (let i = 1; i <= n && prox.vence; i++) {
    const mes = addMonths(mesDe(prox.vence), i);
    const recorrentes = sum(fixosAtivos(ix, mes).filter(f => !porDiaria(f) && noCartaoFixo(ix, f, mes)), f => previstoDoFixo(f, mes, ix));
    const parcelas = porVence.get(mes)?.parcelas || 0;
    out.push({ mes, parcelas, recorrentes, total: parcelas + recorrentes });
  }
  return out;
}

// A ceiling from what the diagnosis really put on the card: per 30 days,
// extras 15% lower (like the suggested budget), rounded up to R$ 10.
export function sugerirTeto(ix, de, ate, { cortaExtra = DEFAULTS.cortaExtra } = {}) {
  const ids = new Set(cartoes(ix).map(c => c.id));
  if (!ids.size) return 0;
  const cm = catMap(ix);
  const extra = (catId) => !!cm.get(catId)?.extra || !!cm.get(cm.get(catId)?.pai)?.extra;
  const itens = [
    ...list(ix, 'lanc').filter(l => !l.pendente && (l.tipo === 'gasto' || l.tipo === 'fixa') && ids.has(l.pagto) && l.data >= de && l.data <= ate),
    ...list(ix, 'parc').filter(p => ids.has(p.pagto)).flatMap(p => parcelasAtivas(p).map(x => ({ ...x, catId: p.catId }))).filter(x => x.data >= de && x.data <= ate),
  ];
  const dias = Math.max(1, daysBetween(de, ate) + 1);
  const bruto = sum(itens, i => (extra(i.catId) ? applyBps(i.valor, TOTAL_BPS - cortaExtra) : i.valor));
  return arred10(Math.round((bruto * 30) / dias));
}

export function tetoDoCartao(ix, hoje, teto) {
  const prox = proximaFatura(ix, hoje);
  const pct = teto > 0 ? Math.round((prox.total * TOTAL_BPS) / teto) : null;
  return { ...prox, teto: teto || 0, livre: teto > 0 ? teto - prox.total : null, pct, alerta: pct == null ? null : pct > TOTAL_BPS ? 'passou' : pct >= 8000 ? 'perto' : null };
}
