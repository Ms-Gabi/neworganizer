// A bank statement (PDF) against what is in the app. Read on the phone only:
// each line with a date and an amount becomes { data, desc, valor, saida };
// account numbers and documents are masked, balances are skipped.

import { mascarar, centavos } from './fatura.js';
import { daysBetween } from './dates.js';

const MESES = { jan: 1, fev: 2, mar: 3, abr: 4, mai: 5, jun: 6, jul: 7, ago: 8, set: 9, out: 10, nov: 11, dez: 12 };
const sem = (t) => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const VALOR = /([-+]?)\s?(?:R\$\s?)?(\d{1,3}(?:\.\d{3})*,\d{2})(\s?[-+DC])?(?![\d,])/gi;
const DATA = /^\s*(\d{1,2})[/.\s-](\d{1,2}|[a-zç]{3})[a-z]*(?:[/.\s-](\d{4}|\d{2}))?\b/i;
const SALDO = /\bsaldo\b|\btotal\b|saldo anterior|saldo do dia|saldo final|limite/i;
const ENTRADA = /recebid|recebimento|\bsalario|\bcredito\b|deposito|estorno|rendimento|reembolso|transferencia recebida|pix recebido|devolucao|\bted recebida/;
const SAIDA = /enviad|pagamento|\bcompra|\bdebito\b|saque|tarifa|transferencia enviada|pix enviado|boleto|\bted\b|\bdoc\b|aplicacao/;

function dataDe(m, ano) {
  const dia = Number(m[1]);
  const mes = /^\d+$/.test(m[2]) ? Number(m[2]) : MESES[sem(m[2]).slice(0, 3)];
  if (!mes || mes > 12 || dia < 1 || dia > 31) return null;
  const a = m[3] ? Number(m[3].length === 2 ? `20${m[3]}` : m[3]) : ano;
  return `${a}-${String(mes).padStart(2, '0')}-${String(dia).padStart(2, '0')}`;
}

// `ano`: the year for dates written without one (dd/mm).
export function lerExtrato(linhas, { ano }) {
  const out = [];
  let dataAtual = null;
  // statements that print the sign (-45,00 or 45,00 D) are read by it; the others by words
  const comSinal = linhas.some(l => /-\s?(?:R\$\s?)?\d{1,3}(?:\.\d{3})*,\d{2}|\d,\d{2}\s?[-D]\b/.test(l));
  for (const bruta of linhas) {
    const l = bruta.trim();
    const md = l.match(DATA);
    const d = md ? dataDe(md, ano) : null;
    if (d) dataAtual = d;
    const valores = [...l.matchAll(VALOR)];
    if (!valores.length || !dataAtual) continue;
    if (SALDO.test(sem(l))) continue;
    // "date  description  amount  balance": the movement is the first amount
    const v = valores[0];
    const valor = centavos(v[2]);
    if (!valor) continue;
    const marca = `${v[1] || ''}${(v[3] || '').trim().toUpperCase()}`;
    let desc = l.slice(md && d ? md[0].length : 0, v.index).replace(/\s+/g, ' ').trim();
    if (!desc) desc = l.slice(v.index + v[0].length).replace(VALOR, '').replace(/\s+/g, ' ').trim();
    const t = sem(desc);
    let saida;
    if (marca.includes('-') || marca.includes('D')) saida = true;
    else if (marca.includes('+') || marca.includes('C')) saida = false;
    else if (ENTRADA.test(t)) saida = false;
    else if (SAIDA.test(t)) saida = true;
    else saida = comSinal ? false : true;
    out.push({ data: dataAtual, desc: mascarar(desc).slice(0, 80) || 'Sem descrição', valor, saida });
  }
  return out;
}

// What the bank shows and the app does not (and the other way round), by
// amount within 3 days. Card purchases are left out: on the statement they
// appear only as the bill payment.
export function conferir(movs, app) {
  const usados = new Set();
  const acha = (m) => {
    let melhor = null;
    for (const a of app) {
      if (usados.has(a.id) || a.saida !== m.saida || a.valor !== m.valor) continue;
      const dif = Math.abs(daysBetween(a.data, m.data));
      if (dif > 3) continue;
      if (!melhor || dif < melhor.dif) melhor = { a, dif };
    }
    if (melhor) usados.add(melhor.a.id);
    return melhor?.a || null;
  };
  const faltam = [];
  let batem = 0;
  for (const m of movs) { if (acha(m)) batem++; else faltam.push(m); }
  const de = movs.reduce((x, m) => (!x || m.data < x ? m.data : x), null);
  const ate = movs.reduce((x, m) => (!x || m.data > x ? m.data : x), null);
  const soNoApp = de ? app.filter(a => !usados.has(a.id) && a.data >= de && a.data <= ate) : [];
  return { batem, faltam, soNoApp, de, ate };
}

// Everything in the app that moves the bank account: purchases and bills off
// the card, installments off the card, card bill payments, savings, and money in.
export function movimentosDoApp(ix, C) {
  const cards = new Set(C.cartoes(ix).map(c => c.id));
  const out = [];
  for (const l of ix.lanc || []) {
    if (l.pendente || cards.has(l.pagto) || l.daMeta) continue;
    if (['gasto', 'fixa', 'invest', 'aporte'].includes(l.tipo) && l.valor > 0) out.push({ id: l.id, data: l.data, valor: l.valor, saida: true, desc: l.obs || '' });
  }
  for (const p of ix.parc || []) {
    if (cards.has(p.pagto) || p.daMeta) continue;
    for (const x of C.parcelasAtivas(p)) out.push({ id: `${p.id}:${x.i}`, data: x.dia, valor: x.valor, saida: true, desc: `${p.obs || 'Parcela'} ${x.i}/${x.n}` });
  }
  for (const f of ix.pagfat || []) out.push({ id: f.id, data: f.data, valor: f.valor, saida: true, desc: 'Pagamento da fatura' });
  for (const r of ix.renda || []) if (r.valor > 0 && r.tipo !== 'saldo') out.push({ id: r.id, data: r.data, valor: r.valor, saida: false, desc: r.obs || (r.tipo === 'base' ? 'Salário' : r.tipo) });
  return out;
}
