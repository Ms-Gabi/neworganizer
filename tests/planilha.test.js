// The Apps Script (apps-script/Codigo.gs) run against a fake Google Sheet,
// plus the round trip with the app's merge logic.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadScript } from './helpers/planilha.js';
import * as C from '../js/core/calc.js';
import { tabelas } from '../js/sync.js';

const SEG = 'a'.repeat(36);

test('the sheet refuses a wrong secret and an unset one', () => {
  const { post } = loadScript(SEG);
  assert.equal(post({ segredo: 'x', acao: 'testar' }).ok, false);
  assert.deepEqual(post({ segredo: SEG, acao: 'testar' }), { ok: true, planilha: 'Minhas finanças' });
  const nao = loadScript('__SEGREDO__'.replace('__SEGREDO__', ''));
  assert.equal(nao.post({ segredo: '', acao: 'testar' }).ok, false);
});

test('records: upsert by id, the most recent edit wins, all come back', () => {
  const { post, abas } = loadScript(SEG);
  const a = { id: 'a1', kind: 'lanc', valor: 100, data: '2026-09-01', editadoEm: '2026-09-01T10:00:00Z' };
  const b = { id: 'b1', kind: 'lanc', valor: 200, data: '2026-09-02', editadoEm: '2026-09-02T10:00:00Z' };
  let out = post({ segredo: SEG, acao: 'sync', recs: [a, b], ajustes: { nome: 'Gabi', diagnosticoInicio: '2026-09-01' } });
  assert.equal(out.recs.length, 2);
  assert.equal(out.ajustes.nome, 'Gabi');
  out = post({ segredo: SEG, acao: 'sync', recs: [{ ...a, valor: 1, editadoEm: '2026-08-01T00:00:00Z' }, { ...b, valor: 250, editadoEm: '2026-09-03T00:00:00Z' }, { id: 'bad id!', kind: 'lanc' }] });
  const byId = Object.fromEntries(out.recs.map(r => [r.id, r]));
  assert.equal(byId.a1.valor, 100, 'older edit ignored');
  assert.equal(byId.b1.valor, 250, 'newer edit kept');
  assert.equal(out.recs.length, 2, 'invalid id never stored');
  assert.equal(out.ajustes.diagnosticoInicio, '2026-09-01', 'settings kept between syncs');
  assert.ok(abas.get('_registros').formats.includes('@'), 'raw rows are plain text');
});

test('readable tabs: money in reais, dates as dates, formulas stay text', () => {
  const { post, abas } = loadScript(SEG);
  const cartao = { id: 'c1', kind: 'pagto', nome: 'Roxinho', tipo: 'credito', fechamento: 25, vencimento: 5 };
  const cat = { id: 'k1', kind: 'cat', nome: 'Delivery', grupo: 'variavel', extra: true };
  const recs = [cartao, cat,
    { id: 'l1', kind: 'lanc', tipo: 'gasto', valor: 4590, data: '2026-09-20', catId: 'k1', pagto: 'c1', obs: '=IMPORTXML("x")' },
    { id: 'p1', kind: 'parc', valorTotal: 380000, n: 10, jaPagas: 6, data: '2026-05-25', catId: 'k1', pagto: 'c1', obs: 'Notebook' },
    { id: 'b1', kind: 'base', mes: '2026-09', valor: 500000 },
    { id: 'r1', kind: 'renda', tipo: 'base', valor: 500000, data: '2026-09-05' }];
  const t = tabelas(C.index(recs), '2026-09-28');
  post({ segredo: SEG, acao: 'sync', recs: [], tabelas: t });
  const l = abas.get('Lançamentos');
  assert.deepEqual(l.data[0], ['Data', 'Tipo', 'Onde / o quê', 'Categoria', 'Valor', 'Como pagou', 'Parcela']);
  const gasto = l.data.find(r => r[1] === 'Gasto');
  assert.equal(gasto[4], 45.9);
  assert.equal(gasto[2], '\'=IMPORTXML("x")');
  assert.ok(gasto[0] instanceof Date);
  assert.equal(l.data.filter(r => r[1] === 'Parcela').length, 4, 'only the installments still to come');
  const parc = abas.get('Parcelamentos').data[1];
  assert.deepEqual(parc.slice(0, 6), ['Notebook', 'Roxinho', 380, '7 de 10', 4, 1520]);
  const fat = abas.get('Faturas').data.slice(1);
  assert.equal(fat[0][0], 'Roxinho');
  assert.equal(fat[0][6], 45.9);
  assert.equal(fat[0][7], 'Fechada, a pagar', 'bought 20/09, the bill closed 25/09');
  const prox = abas.get('Próximos meses').data;
  assert.equal(prox.length, 13);
  assert.equal(prox[1][1], 5000);
  // tabs starting with "_" are never overwritten by tables
  post({ segredo: SEG, acao: 'sync', tabelas: { _registros: { cab: ['x'], linhas: [] } } });
  assert.equal(abas.get('_registros').data[0][0], 'id');
});
