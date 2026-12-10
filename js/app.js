// Boot, router and global actions.

import * as D from './data.js';
import * as C from './core/calc.js';
import * as S from './ui/screens.js';
import * as F from './ui/forms.js';
import { mascaraDinheiro } from './ui/forms.js';
import * as K from './ui/cartoes.js';
import * as Sync from './sync.js';
import * as Lock from './lock.js';
import * as B from './ui/bloqueio.js';
import { importarSheet } from './ui/importar.js';
import { conferirExtrato } from './ui/extrato.js';
import { notaSheet } from './ui/nota.js';
import { thisMonth, today, fmtDate, setDiaCiclo, mesDe, addMonths } from './core/dates.js';
import { fmtMoneyPlain, parseMoney, parsePct } from './core/money.js';
import { icon } from './ui/icons.js';
import { onAct } from './ui/dom.js';
import { wireCharts } from './ui/chart.js';
import { toast, confirmSheet, closeSheet, sheetOpen } from './ui/overlay.js';
import { requestPersistence } from './store.js';

const VERSION = '0.21.0';
const view = document.getElementById('view');
const nav = document.getElementById('nav');

const state = { mes: null, periodo: 'mes', filtro: 'todos', setup: 'intro' };

const ctx = {
  state,
  version: VERSION,
  go: (to) => { if (location.hash === to) render(); else location.hash = to; },
  back: () => { if (state.canBack && history.length > 1) history.back(); else ctx.go('#/inicio'); },
  render: () => render(),
};

const ROUTES = {
  inicio: () => S.inicio(ctx),
  lancamentos: () => S.lancamentos(ctx),
  cartoes: () => K.cartoesScreen(ctx),
  fatura: (id) => K.faturaScreen(ctx, id),
  metas: () => S.metasScreen(ctx),
  meta: (id) => S.metaScreen(ctx, id),
  mais: () => S.mais(ctx),
  diagnostico: () => S.diagnosticoScreen(ctx),
  orcamento: () => S.orcamentoScreen(ctx),
  acompanhar: () => S.acompanharScreen(ctx),
  pendentes: () => S.pendentesScreen(ctx),
  renda: () => S.rendaScreen(ctx),
  fixos: () => S.fixosScreen(ctx),
  categorias: () => S.categoriasScreen(ctx),
  lixeira: () => S.lixeiraScreen(ctx),
  ajustes: () => S.ajustesScreen(ctx),
};
// the purchases list lives under Acompanhar; the budget creator has its own tab
const TABS = { inicio: 'inicio', acompanhar: 'acompanhar', lancamentos: 'acompanhar', pendentes: 'acompanhar', orcamento: 'orcamento' };

function parseHash() {
  const h = location.hash.replace(/^#\/?/, '') || 'inicio';
  const [path] = h.split('?');
  const [name, id] = path.split('/');
  return { name, id: id ? decodeURIComponent(id) : null };
}

let lastRoute = '';
let telaAtual = '';
function render() {
  const s = D.settings();
  setDiaCiclo(s.diaSalario || 1);
  document.body.classList.toggle('ocultar', !!s.ocultar);
  const route = parseHash();
  // a month picked on one screen never follows to another: each screen opens on this month
  if (route.name !== telaAtual) { if (telaAtual) state.mes = null; telaAtual = route.name; }
  if (s.iniciado) state.setup = 'intro';
  const locked = s.iniciado && Lock.estaBloqueado(s.bloqueio);
  const key = `${s.iniciado}/${locked}/${route.name}/${route.id || ''}`;
  // the lock screen is never redrawn by background changes (a sync would wipe the PIN being typed)
  if (locked && key === lastRoute) return;
  const out = !s.iniciado ? S.welcome(ctx) : locked ? B.lockScreen(ctx) : (ROUTES[route.name] || ROUTES.inicio)(route.id);
  const keepScroll = key === lastRoute;
  const y = window.scrollY;
  view.innerHTML = out.html;
  out.mount?.(view);
  wireCharts(view);
  const showNav = out.nav !== false && s.iniciado;
  nav.hidden = !showNav;
  document.body.classList.toggle('no-nav', !showNav);
  const tab = TABS[route.name] || (ROUTES[route.name] && route.name !== 'inicio' ? 'mais' : 'inicio');
  for (const a of nav.querySelectorAll('a[data-tab]')) a.classList.toggle('on', a.dataset.tab === tab);
  if (keepScroll) window.scrollTo(0, y); else window.scrollTo(0, 0);
  lastRoute = key;
}

function renderNav() {
  nav.innerHTML = `<div class="nav-inner">
    <a href="#/inicio" data-tab="inicio">${icon('home')}Início</a>
    <a href="#/acompanhar" data-tab="acompanhar">${icon('chart')}Acompanhar</a>
    <button class="fab" data-act="add" aria-label="Novo lançamento">${icon('plus')}</button>
    <a href="#/orcamento" data-tab="orcamento">${icon('sliders')}Orçamento</a>
    <a href="#/mais" data-tab="mais">${icon('dots')}Mais</a>
  </div>`;
}

// ---------------------------------------------------------------- files

function download(name, text, type) {
  const blob = new Blob([text], { type });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

// CSV for Excel / Google Sheets in Brazil: ";" separator, "," decimals.
function csv() {
  const ix = D.ix();
  const cm = C.catMap(ix);
  const pg = (id) => D.get(id)?.nome || '';
  const rows = [['Data', 'Tipo', 'Onde / o quê', 'Categoria', 'Valor', 'Como pagou', 'Parcela']];
  const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const TIPO = { gasto: 'Gasto', fixa: 'Conta fixa', invest: 'Guardei', aporte: 'Meta' };
  const all = [];
  for (const l of (ix.lanc || []).filter(l => !l.pendente)) all.push([l.data, TIPO[l.tipo] || l.tipo, l.obs || '', cm.get(l.catId)?.nome || D.get(l.metaId)?.nome || '', fmtMoneyPlain(l.valor), pg(l.pagto), '']);
  for (const p of ix.parc || []) for (const x of C.parcelasDe(p)) all.push([x.dia, 'Parcela', p.obs || '', cm.get(p.catId)?.nome || '', fmtMoneyPlain(x.valor), pg(p.pagto), `${x.i}/${x.n}`]);
  for (const r of ix.renda || []) all.push([r.data, F.TIPO_RENDA[r.tipo] || 'Salário', r.obs || '', '', fmtMoneyPlain(r.valor), '', '']);
  all.sort((a, b) => (a[0] < b[0] ? -1 : 1));
  for (const r of all) rows.push([fmtDate(r[0]), ...r.slice(1)]);
  return '﻿' + rows.map(r => r.map(q).join(';')).join('\r\n');
}

// ---------------------------------------------------------------- actions

function editRecord(id) {
  const r = D.get(id);
  if (!r) return;
  if (r.kind === 'renda') return F.recebiSheet(ctx, { editing: r });
  F.quickAdd(ctx, { editing: r });
}

const ACTIONS = {
  back: () => ctx.back(),
  go: (d) => ctx.go(d.to),
  add: () => F.quickAdd(ctx),
  guardar: () => F.quickAdd(ctx, { tipo: 'invest' }),
  periodo: (d) => { state.periodo = d.v; render(); },
  mes: (d) => { state.mes = d.mes; render(); },
  filtro: (d) => { state.filtro = d.v; render(); },
  catfiltro: (d) => { state.catFiltro = d.id || null; if (d.id) state.filtro = 'gastos'; render(); },
  txvista: (d) => { state.txVista = d.v; state.catFiltro = null; render(); },
  vercat: (d) => { state.catFiltro = d.id || null; state.filtro = 'gastos'; ctx.go('#/lancamentos'); },
  diagaba: (d) => { state.diagAba = d.v; render(); },
  metasaba: (d) => { state.metasAba = d.v; render(); },
  ocultar: () => D.saveSettings({ ocultar: !D.settings().ocultar }),
  meta: (d) => ctx.go(`#/meta/${d.id}`),
  edit: (d) => editRecord(d.id),
  editrenda: (d) => editRecord(d.id),
  classificar: (d) => F.quickAdd(ctx, { editing: D.get(d.id) }),
  freela: (d) => F.freelaSheet(ctx, D.get(d.id)),
  pagar: (d) => F.pagarFixo(ctx, D.get(d.id), state.mes || thisMonth()),
  // one tap on Home: paid the expected amount today (tap the name for another amount)
  paguei: async (d) => {
    const valor = Number(d.v);
    if (!(valor > 0)) return;
    let r;
    if (d.k === 'fatura') r = await D.save({ kind: 'pagfat', pagto: d.id, vence: d.vence, valor, data: today() });
    else {
      const f = D.get(d.id);
      if (!f) return;
      r = await D.save({ kind: 'lanc', tipo: 'fixa', fixoId: f.id, catId: f.catId || null, valor, data: today(), obs: f.nome, pendente: false });
    }
    toast('Marcado como pago', { action: 'Desfazer', onAction: () => D.remove(r.id) });
  },
  editfixo: (d) => F.fixoForm(ctx, D.get(d.id)),
  novofixo: () => F.fixoForm(ctx),
  novaassinatura: () => F.fixoForm(ctx, null, { assinatura: true }),
  apagarrepetidos: async () => {
    const ls = C.pagamentosRepetidos(D.ix(), thisMonth());
    if (!ls.length) return;
    await D.removeMany(ls.map(l => l.id));
    toast(`${ls.length} removed (they stay 30 days in Lixeira)`);
  },
  // a charge in a fixed category becomes a monthly bill, linked to it by the bill text
  tornarfixa: async (d) => {
    const l = D.get(d.id);
    if (!l) return;
    const nome = F.nomeBonito(l.obs || D.get(l.catId)?.nome || 'Conta');
    const f = await D.save({ kind: 'fixo', nome, catId: l.catId, valorPrevisto: l.valor, diaVenc: Number(l.data.slice(8, 10)) || 1, desde: C.mesDoGasto(D.ix(), l), ...(l.obs ? { cobranca: C.chave(l.obs) } : {}) });
    // straight to the form, to fix the name the bill gave it ("Wellhubsao Paulobra" -> "Wellhub")
    F.fixoForm(ctx, f);
  },
  tetocartao: () => K.tetoSheet(),
  reativarfixo: async (d) => {
    const f = D.get(d.id);
    if (!f) return;
    const { ate, ...resto } = f;
    await D.save({ ...resto, desde: f.desde && f.desde < thisMonth() ? f.desde : thisMonth() });
    toast(`${f.nome} voltou para as contas fixas`);
  },
  desocultar: async (d) => {
    await D.saveSettings({ naoAssinaturas: (D.settings().naoAssinaturas || []).filter(k => k !== d.chave) });
    toast('Voltou para a lista de assinaturas encontradas');
  },
  assinaturadet: (d) => F.assinaturaDetectadaSheet(ctx, d),
  virarassinatura: (d) => F.fixoForm(ctx, null, { assinatura: true, nome: d.nome, valor: Number(d.valor), dia: Number(d.dia), desde: thisMonth() }),
  recebi: () => F.recebiSheet(ctx),
  base: () => F.baseSheet(ctx),
  saldoantes: () => F.saldoAntesSheet(ctx),
  novameta: () => F.metaForm(ctx),
  editmeta: (d) => F.metaForm(ctx, D.get(d.id)),
  aportar: (d) => F.quickAdd(ctx, { tipo: 'aporte', metaId: d.id }),
  editcat: (d) => F.catForm(ctx, D.get(d.id)),
  novacat: () => F.catForm(ctx),
  novopagto: () => F.pagtoForm(ctx),
  editpagto: (d) => F.pagtoForm(ctx, D.get(d.id)),
  // the budget creator: the draft lives in state.orcEdit until Salvar
  orcremover: (d) => { if (!state.orcEdit) return; delete state.orcEdit.valores[d.id]; state.orcEdit.mudou = true; render(); },
  orcadd: () => {
    const sel = document.getElementById('orc-add');
    const op = sel?.selectedOptions[0];
    if (!op?.value || !state.orcEdit) return toast('Escolha uma categoria.');
    state.orcEdit.valores[op.value] = Number(op.dataset.sug) || 0;
    state.orcEdit.mudou = true;
    render();
  },
  orcdiag: () => {
    const d = C.diagnostico(D.settings().diagnosticoInicio, today());
    if (!d?.concluido) return;
    const s = C.sugerirOrcamento(D.ix(), d.inicio, d.fim, thisMonth());
    state.orcEdit = { mes: state.mes || thisMonth(), valores: Object.fromEntries(s.rows.map(r => [r.catId, r.sugestao])), mudou: true };
    render();
    toast('Valores do diagnóstico. Ajuste e toque em Salvar.');
  },
  salvarorc: async () => {
    const ed = state.orcEdit;
    if (!ed) return;
    const limites = Object.fromEntries(Object.entries(ed.valores).filter(([, v]) => v != null && v >= 0));
    const old = (D.ix().plano || []).find(p => p.mes === ed.mes);
    ed.mudou = false;
    await D.save({ ...(old || { kind: 'plano', mes: ed.mes }), limites, guardar: ed.guardar || 0 });
    toast('Orçamento salvo. Vale deste mês em diante.');
  },
  // a fixed bill that comes on the card: the card bill pays it, never count it apart
  fixocartao: async (d) => {
    const f = D.get(d.id);
    if (!f) return;
    await D.save({ ...f, pagoNoCartao: !f.pagoNoCartao });
    toast(f.pagoNoCartao ? 'Volta a contar à parte' : 'Marcada: vem na fatura do cartão');
  },
  extrato: () => conferirExtrato(ctx),
  trackdia: (d) => { state.trackDia = state.trackDia === d.d ? null : d.d; render(); },
  trackper: (d) => { state.trackPer = d.v; render(); },
  // essential (never cut) or choice (15% less): on the category itself
  alternaressencial: async (d) => {
    const cm = C.catMap(D.ix());
    const c = cm.get(d.id);
    if (!c) return;
    const virarEssencial = C.ehExtra(cm, c.id);
    const recs = [{ ...c, extra: !virarEssencial }];
    const pai = cm.get(c.pai);
    if (virarEssencial && pai?.extra) recs.push({ ...pai, extra: false });
    await D.saveMany(recs);
  },
  restaurar: async (d) => { await D.restore(d.id); toast('Restaurado'); },
  salvarregra: async () => {
    const v = parsePct(document.getElementById('rn-g').value);
    if (v == null || v > 10000) return toast('Use um número de 0 a 100.');
    await D.saveSettings({ freelaGuardar: v });
    toast(v < C.DEFAULTS.freelaGuardar ? 'Salvo. Lembrete: o combinado era guardar pelo menos 90%.' : 'Regra salva');
  },
  salvarnome: async () => {
    await D.saveSettings({ nome: document.getElementById('aj-nome').value.trim().slice(0, 20) || 'Gabi' });
    toast('Nome salvo');
  },
  // app lock
  faceid: () => B.tentarFaceId(ctx),
  ativarbloqueio: () => B.ativarSheet(ctx.temFace),
  trocarpin: () => B.confirmarSheet('Trocar o PIN', async () => B.novoPinSheet()),
  desativarbloqueio: () => B.confirmarSheet('Desativar o bloqueio', async () => { await D.saveSettings({ bloqueio: null }); toast('Bloqueio desativado'); }),
  recomecar: async () => {
    if (await confirmSheet('Recomeçar o diagnóstico?', 'Os 30 dias passam a contar a partir de hoje. Nenhum lançamento é apagado.', { ok: 'Recomeçar' })) {
      await D.saveSettings({ diagnosticoInicio: today() });
      toast('Diagnóstico recomeçado');
    }
  },
  tema: (d) => { D.saveSettings({ tema: d.v }); applyTheme(); },
  backup: () => download(`gf-finance-backup-${today()}.json`, JSON.stringify(D.exportBackup(), null, 1), 'application/json'),
  csv: () => download(`gf-finance-${today()}.csv`, csv(), 'text/csv;charset=utf-8'),
  apagartudo: async () => {
    if (await confirmSheet('Apagar tudo deste celular?', 'Baixe um backup antes. Isso não pode ser desfeito.', { ok: 'Apagar tudo', danger: true })) {
      await D.resetAll();
      state.setup = 'intro';
      ctx.go('#/inicio');
    }
  },
  // cards, bills, installments
  novocartao: () => K.cartaoForm(ctx),
  editcartao: (d) => K.cartaoForm(ctx, D.get(d.id)),
  pagarfatura: (d) => K.pagarFaturaSheet(ctx, d.id, d.vence),
  saldoinicial: (d) => K.saldoInicialSheet(ctx, d.id, d.vence),
  apagarpagfat: async (d) => {
    if (await confirmSheet('Desfazer este pagamento?', 'A fatura volta a mostrar o valor em aberto.', { ok: 'Desfazer', danger: true })) await D.remove(d.id);
  },
  parcexistente: () => K.parcExistenteForm(ctx),
  importarpdf: (d) => importarSheet(ctx, d.id, d.vence || null),
  saldocartao: (d) => K.saldoForm(ctx, d.id),
  nota: () => { closeSheet(true); notaSheet(ctx); },
  descartar: async (d) => { await D.remove(d.id); toast('Descartado', { action: 'Desfazer', onAction: () => D.restore(d.id) }); },
  copiarcaptura: async () => {
    const c = await Sync.codigoCaptura(D.settings().planilhaSegredo);
    try { await navigator.clipboard.writeText(c); toast('Código de captura copiado'); } catch (e) { toast(c); }
  },
  copiarurl: async () => {
    try { await navigator.clipboard.writeText(D.settings().planilhaUrl); toast('Link da planilha copiado'); } catch (e) { toast('Não consegui copiar'); }
  },
  testarcaptura: async () => {
    try {
      await Sync.testarCaptura(D.settings().planilhaUrl, D.settings().planilhaSegredo);
      await Sync.sincronizar();
      toast('Chegou! Veja em Pendentes (pode descartar o teste).');
    } catch (e) { toast(e.message); }
  },
  // Google Sheet
  copiarcodigo: () => K.copiarCodigo(),
  conectar: () => K.conectar(view),
  sincronizar: async () => {
    try { const r = await Sync.sincronizar(); toast(r.pulado ? 'Sem internet agora. Copio quando voltar.' : 'Planilha em dia'); } catch (e) { toast(e.message); }
  },
  desconectar: async () => {
    if (await confirmSheet('Desconectar a planilha?', 'Os dados continuam no celular e na planilha. Só param de ser copiados.', { ok: 'Desconectar' })) await D.saveSettings({ planilhaUrl: '' });
  },
  copiarsegredo: async () => {
    try { await navigator.clipboard.writeText(D.settings().planilhaSegredo); toast('Código secreto copiado'); } catch (e) { document.getElementById('aj-seg')?.select(); }
  },
  entrar: () => K.entrarSheet(ctx, (e) => {
    if (e?.target?.files) S.restoreFromFile(e, ctx, true);
    else ctx.go('#/inicio');
  }),
  // setup: my real data, step by step
  setup: async (d) => {
    if (d.v === 'fim') {
      await D.setupDefaults();
      if (!D.settings().diagnosticoInicio) await D.saveSettings({ diagnosticoInicio: today() });
      await D.saveSettings({ iniciado: true });
      requestPersistence();
      Sync.sincronizar().catch(() => {});
      ctx.go('#/inicio');
      return;
    }
    state.setup = d.v;
    render();
  },
  setupNome: async () => {
    const nome = document.getElementById('st-nome').value.trim().slice(0, 20) || 'Gabi';
    const base = parseMoney(document.getElementById('st-base').value);
    await D.saveSettings({ nome, nomeDefinido: true });
    await D.setupDefaults();
    if (base && base > 0) {
      const old = (D.ix().base || []).find(b => b.mes === thisMonth());
      await D.save({ ...(old || { kind: 'base', mes: thisMonth() }), valor: base });
    }
    state.setup = 'cartoes';
    render();
  },
};
onAct(document.body, ACTIONS);
ctx.act = (name, data = {}) => ACTIONS[name]?.(data);

// Money fields format themselves while typing. Capture phase: the value is
// already formatted when the form's own listeners read it.
document.addEventListener('input', (e) => {
  const el = e.target;
  if (!(el instanceof HTMLInputElement) || !el.hasAttribute('data-money')) return;
  const v = mascaraDinheiro(el.value);
  if (v !== el.value) { el.value = v; el.setSelectionRange(v.length, v.length); }
}, true);

window.addEventListener('hashchange', () => { closeSheet(true); state.canBack = true; render(); });

function applyTheme() {
  const t = D.settings().tema || 'auto';
  if (t === 'auto') document.documentElement.removeAttribute('data-theme');
  else document.documentElement.setAttribute('data-theme', t);
}

// ---------------------------------------------------------------- service worker + updates

function registerSW() {
  if (!('serviceWorker' in navigator)) return;
  navigator.serviceWorker.register('sw.js').then((reg) => {
    // Updates install on their own, unless I am in the middle of a form.
    const ask = (w) => {
      if (!document.querySelector('.sheet')) return w.postMessage('skipWaiting');
      toast('Nova versão disponível', { action: 'Atualizar', ms: 15000, onAction: () => w.postMessage('skipWaiting') });
    };
    if (reg.waiting && navigator.serviceWorker.controller) ask(reg.waiting);
    reg.addEventListener('updatefound', () => {
      const w = reg.installing;
      w?.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) ask(w); });
    });
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') reg.update().catch(() => {}); });
  }).catch(() => {});
  // the new version took over: reload now, or as soon as the open form closes
  let reloaded = false;
  const recarregar = () => {
    if (reloaded) return;
    if (document.querySelector('.sheet')) return setTimeout(recarregar, 1000);
    reloaded = true;
    location.reload();
  };
  navigator.serviceWorker.addEventListener('controllerchange', recarregar);
  window.addEventListener('focus', () => navigator.serviceWorker.getRegistration().then(r => r?.update()).catch(() => {}));
}

// ---------------------------------------------------------------- boot

let pendingRender = false;

// Automatic savings: on (or after) its day each month, record it as saved, as
// the bank already did. Last month too, in case the app was not opened.
async function registrarGuardarAuto() {
  const hoje = today();
  const ix = D.ix();
  const recs = [];
  for (const mes of [addMonths(mesDe(hoje), -1), mesDe(hoje)]) {
    for (const x of C.guardarAutoDoMes(ix, mes)) {
      if (x.feito || x.data > hoje || !(x.valor > 0)) continue;
      recs.push({ kind: 'lanc', tipo: x.fixo.metaId ? 'aporte' : 'invest', ...(x.fixo.metaId ? { metaId: x.fixo.metaId } : {}), fixoId: x.fixo.id, valor: x.valor, data: x.data, obs: x.fixo.nome, pendente: false });
    }
  }
  if (recs.length) await D.saveMany(recs);
}

(async function boot() {
  try {
    await D.load();
  } catch (e) {
    view.innerHTML = '<div class="empty">Não consegui abrir os dados deste celular. Feche e abra o app de novo.</div>';
    return;
  }
  setDiaCiclo(D.settings().diaSalario || 1);
  if (D.settings().ocultarPadrao) await D.saveSettings({ ocultar: true });
  ctx.temFace = await Lock.temFaceId();
  if (D.settings().iniciado) { await D.garantirGrupos(); await registrarGuardarAuto(); }
  if (!D.settings().bloqueio?.ativo) Lock.desbloquear();
  applyTheme();
  renderNav();
  D.subscribe(() => {
    if (!sheetOpen()) render(); else pendingRender = true;
    if (D.settings().planilhaUrl && !D.settings().syncErro && D.pendentesSync().length) Sync.agendar();
  });
  render();
  registerSW();
  // copy to my sheet: now, when the internet comes back, and when the app comes back to the front
  Sync.sincronizar().catch(() => {});
  window.addEventListener('online', () => Sync.sincronizar().catch(() => {}));
  // while the app is open, look for new captures (Apple Pay, e-mails) every 2 minutes
  setInterval(() => {
    if (document.visibilityState === 'visible' && D.settings().planilhaUrl && !sheetOpen()) Sync.sincronizar().catch(() => {});
  }, 120000);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      // blurred in the app switcher; the lock starts counting
      document.body.classList.add('privado');
      Lock.aoSair();
      return;
    }
    if (Lock.aoVoltar(D.settings().bloqueio)) { closeSheet(true); render(); B.tentarFaceId(ctx, { silencioso: true }); }
    document.body.classList.remove('privado');
    if (D.settings().iniciado) registrarGuardarAuto().catch(() => {});
    Sync.agendar(1500);
  });
  if (Lock.estaBloqueado(D.settings().bloqueio)) B.tentarFaceId(ctx, { silencioso: true });
})();

// re-render after a sheet closes if data changed while it was open
const obs = new MutationObserver(() => { if (pendingRender && !sheetOpen()) { pendingRender = false; render(); } });
obs.observe(document.body, { childList: true });
