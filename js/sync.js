// Copy of everything in MY private Google Sheet, through a small Apps Script
// web app that lives inside the sheet (apps-script/Codigo.gs).
// The phone is the source of truth while offline; every sync sends what is
// pending and brings back everything the sheet has (most recent edit wins).
// It also rebuilds readable tabs in pt-BR, computed here in the app.

import * as D from './data.js';
import * as C from './core/calc.js';
import { today, monthOf, mesDe, addMonths } from './core/dates.js';

export const URL_OK = /^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/;

export function novoSegredo() {
  const b = new Uint8Array(18);
  crypto.getRandomValues(b);
  return Array.from(b, x => x.toString(16).padStart(2, '0')).join('');
}

// The capture-only code (for the iPhone Shortcuts), derived from the main
// secret so a new phone gets it back without storing anything else. It can
// only create Pendentes.
export async function codigoCaptura(segredo) {
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${segredo}:captura`));
  return Array.from(new Uint8Array(h), x => x.toString(16).padStart(2, '0')).join('').slice(0, 24);
}

// The script with my secret codes already in it, ready to paste.
export async function codigoDaPlanilha(segredo) {
  const res = await fetch('apps-script/Codigo.gs');
  const txt = await res.text();
  return txt.replace('__SEGREDO__', segredo).replace('__CAPTURA__', await codigoCaptura(segredo));
}

// A supermarket receipt page (NFC-e), fetched by my sheet's script.
export async function buscarNota(url) {
  const st = D.settings();
  if (!st.planilhaUrl || !st.planilhaSegredo) throw new Error('Conecte a planilha Google primeiro.');
  const out = await post(st.planilhaUrl, st.planilhaSegredo, { acao: 'nfce', url }, 45000);
  return out.html;
}

// Sends a test capture exactly like the Shortcuts do.
export async function testarCaptura(url, segredo) {
  return post(url, await codigoCaptura(segredo), { acao: 'capturar', valor: '0,01', texto: 'Teste de captura', origem: 'atalho' }, 30000);
}

async function post(url, segredo, body, ms = 45000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    // text/plain keeps it a "simple" request: no CORS preflight, which Apps Script can't answer
    const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ ...body, segredo }), signal: ctrl.signal, redirect: 'follow' });
    const out = await res.json();
    if (!out.ok) throw new Error(out.erro || 'A planilha recusou.');
    return out;
  } catch (e) {
    if (e.name === 'AbortError') throw new Error('A planilha demorou demais para responder.');
    if (e instanceof SyntaxError) throw new Error('A URL não parece ser do app da Web da planilha.');
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

export async function testar(url, segredo) {
  if (!URL_OK.test(url)) throw new Error('Cole a URL do app da Web (termina em /exec).');
  return post(url, segredo, { acao: 'testar' }, 30000);
}

let rodando = null;
let timer = null;

// Sync now (or join the one already running).
export function sincronizar() {
  if (!rodando) rodando = rodar().finally(() => { rodando = null; });
  return rodando;
}

async function rodar() {
  const s = D.settings();
  if (!s.planilhaUrl || !s.planilhaSegredo) return { pulado: true };
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return { pulado: true, offline: true };
  const enviados = D.pendentesSync();
  const recs = enviados.map(({ _pendente, ...r }) => r);
  try {
    const out = await post(s.planilhaUrl, s.planilhaSegredo, { acao: 'sync', recs, ajustes: D.ajustesParaCopia(), tabelas: tabelas(D.ix(), today()) });
    const n = await D.aplicarSync(enviados, out.recs, out.ajustes);
    if (s.syncErro) await D.saveSettings({ syncErro: null });
    return { ok: true, enviados: enviados.length, recebidos: n };
  } catch (e) {
    await D.saveSettings({ syncErro: e.message || 'Não consegui falar com a planilha.' });
    throw e;
  }
}

// After a change: wait a little so a burst of saves goes in one trip.
export function agendar(ms = 8000) {
  clearTimeout(timer);
  timer = setTimeout(() => { sincronizar().catch(() => {}); }, ms);
}

// ---------------------------------------------------------------- readable tabs

const PAGTO_TIPO = { credito: 'Crédito', debito: 'Débito', pix: 'Pix', dinheiro: 'Dinheiro' };
const TIPO = { gasto: 'Gasto', fixa: 'Conta fixa', invest: 'Guardei', aporte: 'Meta' };
const STATUS = { paga: 'Paga', atrasada: 'Atrasada', fechada: 'Fechada, a pagar', aberta: 'Aberta', futura: 'Futura' };

export function tabelas(ix, hoje) {
  const cm = C.catMap(ix);
  const nome = (id) => ix.byId.get(id)?.nome || '';
  const mes0 = mesDe(hoje);

  const lanc = [];
  for (const l of (ix.lanc || []).filter(l => !l.pendente)) lanc.push([l.data, TIPO[l.tipo] || l.tipo, l.obs || '', C.nomeCat(cm, l.catId) || nome(l.metaId), l.valor, nome(l.pagto), '']);
  for (const p of ix.parc || []) for (const x of C.parcelasAtivas(p)) lanc.push([x.dia, 'Parcela', p.obs || '', C.nomeCat(cm, p.catId), x.valor, nome(p.pagto), `${x.i}/${x.n}`]);
  lanc.sort((a, b) => (a[0] < b[0] ? 1 : -1));

  const entradas = (ix.renda || []).slice().sort((a, b) => (a.data < b.data ? 1 : -1))
    .map(r => [r.data, { freela: 'Freela / extra', reembolso: 'Reembolso' }[r.tipo] || 'Salário', r.obs || '', r.valor, r.tipo === 'freela' ? (r.separado ? 'Sim' : 'Não') : '', r.tipo === 'freela' ? (r.curtir || 0) : null]);

  const parcs = C.parcelamentosAtivos(ix, hoje).map(a => [a.parc.obs || cm.get(a.parc.catId)?.nome || 'Parcelado', nome(a.parc.pagto) || 'Sem cartão', a.valorMes, `${a.atual} de ${a.n}`, a.restantes, a.falta, a.termina]);

  const fr = C.faturasResumo(ix, hoje);
  const faturas = [];
  for (const c of fr.porCartao) for (const f of c.faturas) if (f.total > 0 || f.pago > 0) faturas.push([c.cartao.nome, f.vence, f.fecha, f.compras, f.inicial, f.pago, f.falta, STATUS[f.status]]);

  const proximos = C.proximosMeses(ix, mes0, 12).map((m, i) => [m.mes, m.base, m.fixos, m.parcelas, m.antigas, fr.porMes[i]?.total || 0, m.livre, m.pct]);

  const meses = new Set((ix.lanc || []).filter(l => !l.pendente).map(l => mesDe(l.data)));
  for (const r of ix.renda || []) meses.add(mesDe(r.data));
  const primeiro = [...meses].filter(m => m <= mes0).sort()[0];
  const resumo = [];
  if (primeiro) {
    for (let m = mes0; m >= primeiro; m = addMonths(m, -1)) {
      const r = C.resumoDoMes(ix, m, hoje);
      resumo.push([m, r.renda, r.total, r.fixo, r.parcelas, r.variavel, r.sobrou, r.guardado, r.porDia]);
    }
  }

  const fixos = C.fixosAtivos(ix, mes0).map(f => [f.nome, cm.get(f.catId)?.nome || '', C.previstoDoFixo(f, mes0, ix), f.diaVenc || '', f.assinatura ? 'Sim' : 'Não', f.anual ? 'Sim' : 'Não']);
  const metas = (ix.meta || []).map(m => { const p = C.metaProgresso(ix, m, mes0); return [m.nome, m.alvo || 0, p.guardado, p.falta, m.prazo || '', m.arquivada ? 'Concluída' : 'Ativa']; });
  const cartoes = (ix.pagto || []).map(p => [p.nome, PAGTO_TIPO[p.tipo] || p.tipo, p.fechamento || '', p.vencimento || '']);

  const itensMercado = [];
  for (const l of (ix.lanc || []).filter(l => Array.isArray(l.itens) && !l.pendente).sort((a, b) => (a.data < b.data ? 1 : -1))) {
    for (const i of l.itens) itensMercado.push([l.data, l.obs || '', i.d, i.t, i.v]);
  }

  return {
    'Itens do mercado': { cab: ['Data', 'Loja', 'Item', 'Tipo', 'Valor'], tipos: ['data', 'texto', 'texto', 'texto', 'dinheiro'], linhas: itensMercado },
    'Lançamentos': { cab: ['Data', 'Tipo', 'Onde / o quê', 'Categoria', 'Valor', 'Como pagou', 'Parcela'], tipos: ['data', 'texto', 'texto', 'texto', 'dinheiro', 'texto', 'texto'], linhas: lanc },
    'Entradas': { cab: ['Data', 'Tipo', 'De onde', 'Valor', 'Separado', 'Para curtir'], tipos: ['data', 'texto', 'texto', 'dinheiro', 'texto', 'dinheiro'], linhas: entradas },
    'Faturas': { cab: ['Cartão', 'Vence', 'Fecha', 'Compras', 'Saldo inicial', 'Pago', 'Falta', 'Situação'], tipos: ['texto', 'data', 'data', 'dinheiro', 'dinheiro', 'dinheiro', 'dinheiro', 'texto'], linhas: faturas },
    'Parcelamentos': { cab: ['Compra', 'Cartão', 'Parcela', 'Atual', 'Faltam', 'Falta pagar', 'Termina'], tipos: ['texto', 'texto', 'dinheiro', 'texto', 'numero', 'dinheiro', 'mes'], linhas: parcs },
    'Próximos meses': { cab: ['Mês', 'Salário', 'Contas fixas', 'Parcelas', 'Faturas de antes', 'Total das faturas', 'Sobra do salário', 'Comprometido'], tipos: ['mes', 'dinheiro', 'dinheiro', 'dinheiro', 'dinheiro', 'dinheiro', 'dinheiro', 'pct'], linhas: proximos },
    'Resumo mensal': { cab: ['Mês', 'Entrou', 'Gastos', 'Fixos', 'Parcelas', 'Variáveis', 'Sobrou', 'Guardado', 'Custo por dia'], tipos: ['mes', 'dinheiro', 'dinheiro', 'dinheiro', 'dinheiro', 'dinheiro', 'dinheiro', 'dinheiro', 'dinheiro'], linhas: resumo },
    'Contas fixas': { cab: ['Nome', 'Categoria', 'Valor', 'Dia', 'Assinatura', 'Anual'], tipos: ['texto', 'texto', 'dinheiro', 'numero', 'texto', 'texto'], linhas: fixos },
    'Metas': { cab: ['Meta', 'Alvo', 'Guardado', 'Falta', 'Prazo', 'Situação'], tipos: ['texto', 'dinheiro', 'dinheiro', 'dinheiro', 'mes', 'texto'], linhas: metas },
    'Formas de pagamento': { cab: ['Apelido', 'Tipo', 'Fecha dia', 'Vence dia'], tipos: ['texto', 'texto', 'numero', 'numero'], linhas: cartoes },
  };
}
