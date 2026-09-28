// All the money math, as pure functions over a list of records.
// No DOM, no storage: everything here runs in node tests too.
//
// Record kinds (see DATA.md): cat, lanc, parc, renda, base, plano, fixo, meta, pagto.
// Every record has an id and editadoEm, and excluidoEm when it is in the
// Lixeira (ignored here). Everything belongs to one person: me.

import { TOTAL_BPS, applyBps, installments } from './money.js';
import { monthOf, addMonths, dateIn, dayOf, daysInMonth, daysBetween, addDays } from './dates.js';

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

export function catsOf(ix, grupo) {
  return list(ix, 'cat')
    .filter(c => !grupo || c.grupo === grupo)
    .sort((a, b) => (a.ordem ?? 99) - (b.ordem ?? 99) || a.nome.localeCompare(b.nome));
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

export function rendasDoMes(ix, mes) {
  const items = list(ix, 'renda').filter(r => monthOf(r.data) === mes);
  const base = sum(items.filter(r => r.tipo !== 'freela'));
  const freela = sum(items.filter(r => r.tipo === 'freela'));
  const curtir = sum(items.filter(r => r.tipo === 'freela' && r.separado), r => r.curtir || 0);
  const pendentes = items.filter(r => r.tipo === 'freela' && !r.separado);
  return { items, base, freela, curtir, pendentes, total: base + freela };
}

function rendasEntre(ix, de, ate) {
  const items = list(ix, 'renda').filter(r => r.data >= de && r.data <= ate);
  const base = sum(items.filter(r => r.tipo !== 'freela'));
  const freela = sum(items.filter(r => r.tipo === 'freela'));
  return { items, base, freela, total: base + freela };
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

export function lancsDoMes(ix, mes) {
  return list(ix, 'lanc').filter(l => !l.pendente && monthOf(l.data) === mes);
}

export function pendentes(ix) {
  return list(ix, 'lanc').filter(l => l.pendente);
}

// Every installment of a parceled purchase, with the month it counts in.
// `dia` is the date it counts on (moves with quitar antecipado).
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
      catId: p.catId, pagto: p.pagto, obs: p.obs,
    };
  });
}

export function parcelasDoMes(ix, mes) {
  const itens = list(ix, 'parc').flatMap(parcelasDe).filter(x => x.mes === mes);
  return { itens, total: sum(itens) };
}

function fixoAtivo(f, mes) {
  if (f.arquivado) return false;
  if (f.desde && mes < f.desde) return false;
  if (f.ate && mes > f.ate) return false;
  return true;
}

export const fixosAtivos = (ix, mes) => list(ix, 'fixo').filter(f => fixoAtivo(f, mes));

// Fixed costs of a month: the real amount once a bill is entered, else the
// expected one. Yearly costs (IPVA, seguro) are spread as a monthly provisão.
export function fixosDoMes(ix, mes) {
  const lancs = lancsDoMes(ix, mes).filter(l => l.tipo === 'fixa');
  const fixos = fixosAtivos(ix, mes);
  const ids = new Set(fixos.map(f => f.id));
  const itens = fixos.map(f => {
    const pagos = lancs.filter(l => l.fixoId === f.id);
    const real = pagos.length ? sum(pagos) : null;
    const anual = !!f.anual;
    const venceEsteMes = anual ? Number(mes.slice(5, 7)) === (f.mesVenc || 1) : true;
    return {
      fixo: f, anual, venceEsteMes, previsto: f.valorPrevisto || 0, real, pago: real != null,
      valor: real != null ? real : (f.valorPrevisto || 0),
      provisao: anual ? Math.round((f.valorPrevisto || 0) / 12) : 0,
      lancs: pagos,
    };
  });
  const avulsos = lancs.filter(l => !l.fixoId || !ids.has(l.fixoId));
  const mensal = sum(itens.filter(i => !i.anual)) + sum(avulsos);
  const provisao = sum(itens, i => i.provisao);
  return { itens, avulsos, mensal, provisao, total: mensal + provisao };
}

// ---------------------------------------------------------------- spending in a period

// Every real spending between two dates (inclusive), as one flat list:
// entries typed gasto or fixa, plus installments. Each item says whether it
// is fixed, an installment or variable.
export function gastosEntre(ix, de, ate) {
  const cm = catMap(ix);
  const out = [];
  for (const l of list(ix, 'lanc')) {
    if (l.pendente || (l.tipo !== 'gasto' && l.tipo !== 'fixa')) continue;
    if (l.data < de || l.data > ate) continue;
    const fixo = l.tipo === 'fixa' || cm.get(l.catId)?.grupo === 'fixo';
    out.push({ id: l.id, _k: 'lanc', valor: l.valor, data: l.data, catId: l.catId, obs: l.obs, pagto: l.pagto, fixoId: l.fixoId, grupo: fixo ? 'fixo' : 'variavel' });
  }
  for (const p of list(ix, 'parc')) {
    for (const x of parcelasDe(p)) {
      if (x.dia < de || x.dia > ate) continue;
      out.push({ id: p.id, _k: 'parc', valor: x.valor, data: x.dia, catId: x.catId, obs: x.obs, pagto: x.pagto, i: x.i, n: x.n, grupo: 'parcela' });
    }
  }
  return out;
}

const fimDoMes = (mes) => `${mes}-${String(daysInMonth(mes)).padStart(2, '0')}`;

// The period of a month; the current month only runs until today.
export function periodoDoMes(mes, hoje) {
  const de = `${mes}-01`;
  const fim = fimDoMes(mes);
  const ate = hoje && monthOf(hoje) === mes ? hoje : fim;
  return { de, ate, fim };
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
  const guardado = sum(lancs.filter(l => l.tipo === 'invest' || l.tipo === 'aporte'));
  const porCat = new Map();
  for (const i of itens) porCat.set(i.catId || null, (porCat.get(i.catId || null) || 0) + i.valor);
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
  const ant = addMonths(mes, -1);
  const corte = dateIn(ant, dayOf(atual.ate));
  const antes = resumoEntre(ix, `${ant}-01`, atual.ate === atual.fim ? fimDoMes(ant) : corte).total;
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
  const pequenos = gastosEntre(ix, de, ate).filter(i => i.grupo === 'variavel' && i.valor <= limite);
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
export function assinaturas(ix, mes) {
  const registradas = fixosAtivos(ix, mes).filter(f => f.assinatura).map(f => {
    const mensal = f.anual ? Math.round((f.valorPrevisto || 0) / 12) : (f.valorPrevisto || 0);
    return { fixo: f, mensal, anual: mensal * 12 };
  });
  const conhecidas = new Set(list(ix, 'fixo').map(f => chave(f.nome)).filter(Boolean));
  const grupos = new Map();
  for (const l of list(ix, 'lanc')) {
    if (l.pendente || l.fixoId || (l.tipo !== 'gasto' && l.tipo !== 'fixa')) continue;
    const m = monthOf(l.data);
    if (m > mes || m < addMonths(mes, -2)) continue;
    const k = chave(l.obs);
    if (!k || conhecidas.has(k)) continue;
    if (!grupos.has(k)) grupos.set(k, []);
    grupos.get(k).push(l);
  }
  const detectadas = [];
  for (const [k, ls] of grupos) {
    const meses = new Set(ls.map(l => monthOf(l.data)));
    if (meses.size < 2 || ls.length > meses.size + 1) continue; // many charges a month = a habit, not a subscription
    const med = mediana(ls.map(l => l.valor));
    if (!ls.every(l => Math.abs(l.valor - med) <= Math.max(100, med / 20))) continue;
    const dias = ls.map(l => dayOf(l.data));
    if (Math.max(...dias) - Math.min(...dias) > 6) continue;
    const ultimo = ls.slice().sort((a, b) => (a.data < b.data ? 1 : -1))[0];
    detectadas.push({ chave: k, nome: String(ultimo.obs).trim(), valor: ultimo.valor, catId: ultimo.catId, meses: meses.size, dia: dayOf(ultimo.data), anual: ultimo.valor * 12 });
  }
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
  const parcelas = parcelasDoMes(ix, mes);
  const recorrente = fixos.total + parcelas.total;
  const rendas = rendasDoMes(ix, mes);
  const gastos = resumoDoMes(ix, mes, hoje).total;
  // what the salary could pay this month: what came in, or what is expected
  const salario = Math.max(rendas.base, base);
  const usoFreela = Math.min(rendas.freela, Math.max(0, gastos - salario));
  return {
    base, fixos: fixos.total, parcelas: parcelas.total, recorrente,
    pct: base > 0 ? Math.round((recorrente * TOTAL_BPS) / base) : null,
    sobra: base - recorrente,
    ok: base > 0 && recorrente <= base,
    semBase: base <= 0,
    gastos, freela: rendas.freela, usoFreela,
  };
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
  for (const i of gastosEntre(ix, de, ate)) {
    if (i.grupo !== 'variavel') continue;
    porCat.set(i.catId || null, (porCat.get(i.catId || null) || 0) + i.valor);
  }
  const rows = [...porCat.entries()]
    .filter(([catId]) => catId && cm.has(catId))
    .map(([catId, v]) => {
      const cat = cm.get(catId);
      const real = Math.round((v * 30) / dias);
      const sugestao = cat.extra ? arred10(real - applyBps(real, cortaExtra)) : arred10(real);
      return { catId, cat, real, sugestao };
    })
    .sort((a, b) => b.real - a.real);
  const base = baseDe(ix, mes);
  const fixos = fixosDoMes(ix, mes).total;
  const parcelas = parcelasDoMes(ix, mes).total;
  const variavel = sum(rows, r => r.sugestao);
  const realVariavel = sum(rows, r => r.real);
  return {
    rows, base, fixos, parcelas, variavel, realVariavel, dias,
    guardar: base - fixos - parcelas - variavel,
    economia: Math.max(0, realVariavel - variavel),
  };
}

export function orcamentoDoMes(ix, mes, hoje) {
  const plano = planoDe(ix, mes);
  if (!temOrcamento(plano)) return null;
  const cm = catMap(ix);
  const { de, ate } = periodoDoMes(mes, hoje);
  const gasto = new Map();
  for (const i of gastosEntre(ix, de, ate)) if (i.grupo === 'variavel') gasto.set(i.catId, (gasto.get(i.catId) || 0) + i.valor);
  const rows = Object.entries(plano.limites).map(([catId, limite]) => {
    const g = gasto.get(catId) || 0;
    return { catId, cat: cm.get(catId) || null, limite, gasto: g, resta: limite - g };
  }).sort((a, b) => b.limite - a.limite);
  const semLimite = [...gasto.entries()].filter(([k]) => !(k in plano.limites)).reduce((a, [, v]) => a + v, 0);
  const limite = sum(rows, r => r.limite);
  const gastoTotal = sum(rows, r => r.gasto) + semLimite;
  return { plano, rows, limite, gasto: gastoTotal, semLimite, resta: limite - gastoTotal };
}

// ---------------------------------------------------------------- indicators

export function guardadoExtras(ix, mes) {
  const cm = catMap(ix);
  const guardado = sum(lancsDoMes(ix, mes).filter(l => l.tipo === 'invest' || l.tipo === 'aporte'));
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
  const guardado = sum(aportes);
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
  for (const l of aportes) porMesHist.set(monthOf(l.data), (porMesHist.get(monthOf(l.data)) || 0) + l.valor);
  return { guardado, falta, pct, porMes, porMesHist, aportes };
}

// Which card bill a purchase date falls into.
export function faturaDe(date, fechamento, vencimento) {
  const m = monthOf(date);
  const closeMonth = dayOf(date) <= fechamento ? m : addMonths(m, 1);
  const dueMonth = vencimento > fechamento ? closeMonth : addMonths(closeMonth, 1);
  return dateIn(dueMonth, vencimento);
}

// Money that must still be in the bank for open card bills.
export function faturasAbertas(ix, hoje) {
  const cartoes = list(ix, 'pagto').filter(p => p.tipo === 'credito' && p.fechamento && p.vencimento);
  const out = [];
  for (const c of cartoes) {
    const bills = new Map();
    const add = (data, valor) => {
      const due = faturaDe(data, c.fechamento, c.vencimento);
      if (due < hoje) return;
      bills.set(due, (bills.get(due) || 0) + valor);
    };
    for (const l of list(ix, 'lanc')) if (l.pagto === c.id && !l.pendente) add(l.data, l.valor);
    for (const p of list(ix, 'parc').filter(p => p.pagto === c.id)) for (const x of parcelasDe(p)) add(x.data, x.valor);
    for (const [vence, total] of [...bills.entries()].sort()) out.push({ cartao: c, vence, total });
  }
  return out.sort((a, b) => (a.vence < b.vence ? -1 : 1));
}

// How much of each coming month is already committed by the salary.
export function proximosMeses(ix, desde, n = 6) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const mes = addMonths(desde, i);
    const base = baseDe(ix, mes);
    const fixos = fixosDoMes(ix, mes).total;
    const parcelas = parcelasDoMes(ix, mes).total;
    out.push({ mes, base, fixos, parcelas, livre: base - fixos - parcelas });
  }
  return out;
}

// Category totals of this month so far against the same days of last month.
export function variacaoCategorias(ix, mes, hoje) {
  const atual = periodoDoMes(mes, hoje);
  const ant = addMonths(mes, -1);
  const ateAnt = atual.ate === atual.fim ? fimDoMes(ant) : dateIn(ant, dayOf(atual.ate));
  const agora = gastoPorCategoria(ix, atual.de, atual.ate);
  const antes = gastoPorCategoria(ix, `${ant}-01`, ateAnt);
  const ids = new Set([...agora.keys(), ...antes.keys()]);
  return [...ids].filter(Boolean).map(catId => {
    const a = agora.get(catId) || 0;
    const b = antes.get(catId) || 0;
    return { catId, agora: a, antes: b, diff: a - b, pct: b > 0 ? Math.round(((a - b) * TOTAL_BPS) / b) : null };
  });
}

// Months with any real entries.
export function mesesComDados(ix) {
  return new Set(list(ix, 'lanc').filter(l => !l.pendente).map(l => monthOf(l.data))).size;
}
