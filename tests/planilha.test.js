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

const CAP = 'c'.repeat(24);

test('capture code: only creates a Pendente, never reads', () => {
  const { post, abas } = loadScript(SEG, { captura: CAP });
  assert.equal(post({ segredo: 'x', acao: 'capturar', valor: 10 }).ok, false);
  assert.equal(post({ segredo: CAP, acao: 'sync' }).ok, false, 'the capture code cannot sync');
  assert.equal(post({ segredo: CAP, acao: 'testar' }).ok, false, 'nor test the connection');
  const r = post({ segredo: CAP, acao: 'capturar', valor: 'R$ 1.234,56', texto: 'Loja 5502123412341234 Centro', origem: 'applepay' });
  assert.deepEqual(r, { ok: true, valor: 1234.56, texto: 'Loja Centro' });
  assert.equal(post({ segredo: CAP, acao: 'capturar', valor: 'abc' }).ok, false);
  const all = post({ segredo: SEG, acao: 'sync' }).recs;
  assert.equal(all.length, 1);
  // every attempt is written down, without the codes
  const log = abas.get('_capturas').data;
  assert.deepEqual(log.slice(1).map(l => l[1]), ['código de captura errado', 'ok', 'valor inválido']);
  assert.equal(log[2][2], 'R$ 1.234,56');
  assert.ok(!JSON.stringify(log).includes(CAP), 'the capture code is never logged');
  assert.equal(all[0].pendente, true);
  assert.equal(all[0].valor, 123456);
  assert.equal(all[0].origem, 'applepay');
  assert.match(all[0].data, /^\d{4}-\d{2}-\d{2}$/);
});

test('amounts in every shape a Shortcut may send', () => {
  const { api } = loadScript(SEG, { captura: CAP });
  for (const [v, c] of [[23.9, 2390], ['23,90', 2390], ['R$ 23,90', 2390], ['23.9', 2390], ['1.234,56', 123456], ['1,234.56', 123456], ['R$1.234', 123400], [' 7 ', 700]]) {
    assert.equal(api.paraCentavos(v), c, `${v}`);
  }
});

test('purchase e-mails become Pendentes; the rest is skipped; never read twice', () => {
  const emails = [
    { assunto: 'Compra aprovada', corpo: 'Compra aprovada no cartão final 1234\nCompra de R$ 89,90 em LOJA DO BAIRRO no dia 27/09.', de: 'Banco <avisos@banco.com.br>' },
    { assunto: 'Seu pedido #123456789 foi confirmado', corpo: 'Subtotal R$ 100,00\nFrete R$ 15,00\nDesconto R$ 10,00\nTotal do pedido: R$ 105,00', de: 'Loja Online <pedidos@lojaonline.com>' },
    { assunto: 'Recibo', corpo: 'Obrigado! Valor pago R$ 34,90', de: '"Spotify" <no-reply@spotify.com>' },
    { assunto: 'Pedido cancelado', corpo: 'Seu pedido de R$ 50,00 foi cancelado', de: 'Loja <x@loja.com>' },
    { assunto: 'Compra', corpo: 'Itens: R$ 10,00, R$ 20,00, R$ 30,00', de: 'Mercado <m@m.com>' },
  ];
  const { api, post, gmail, threads } = loadScript(SEG, { captura: CAP, emails });
  assert.equal(api.ativarEmails(), 3);
  assert.equal(gmail.triggers.length, 1);
  assert.match(gmail.busca, /-label:gf-lido/);
  const recs = post({ segredo: SEG, acao: 'sync' }).recs;
  assert.deepEqual(recs.map(r => [r.valor, r.texto, r.origem]), [[8990, 'LOJA DO BAIRRO', 'email'], [10500, 'Loja Online', 'email'], [3490, 'Spotify', 'email']]);
  assert.ok(threads.every(t => t.labels.includes('gf-lido')), 'every e-mail read is labelled');
  assert.equal(api.lerEmails(), 0, 'labelled e-mails are not read again');
  api.ativarEmails();
  assert.equal(gmail.triggers.length, 1, 'turning on twice keeps one trigger');
  api.desativarEmails();
  assert.equal(gmail.triggers.length, 0);
});

test('receipt pages: only with the main code, only from .gov.br', () => {
  const url = 'http://www4.fazenda.rj.gov.br/consultaNFCe/QRCode?p=33260912345678000190650010000123451000123456|2|1|1|ABCDEF';
  const { post, gmail } = loadScript(SEG, { captura: CAP, paginas: { [url]: '<div id="u20">MERCADO</div>' } });
  assert.equal(post({ segredo: CAP, acao: 'nfce', url }).ok, false, 'the capture code cannot fetch pages');
  assert.deepEqual(post({ segredo: SEG, acao: 'nfce', url }), { ok: true, html: '<div id="u20">MERCADO</div>' });
  assert.equal(post({ segredo: SEG, acao: 'nfce', url: 'https://evil.com/?gov.br/' }).ok, false);
  assert.equal(post({ segredo: SEG, acao: 'nfce', url: url.replace('p=', 'q=') }).ok, false, 'error pages are reported');
  // the real reason comes back, without the address
  const caiu = 'https://www.fazenda.rj.gov.br/x?p=1';
  const { post: post2 } = loadScript(SEG, { paginas: { [caiu]: new Error('Address unavailable: ' + caiu) } });
  assert.equal(post2({ segredo: SEG, acao: 'nfce', url: caiu }).erro, 'Não consegui abrir o site da nota (Address unavailable: ).');
  assert.deepEqual(gmail.buscas, [url, url.replace('p=', 'q=')], 'nothing else is ever fetched');
});

test('capture without an amount still becomes a Pendente to fill in', () => {
  const { post, abas } = loadScript(SEG, { captura: CAP });
  const r = post({ segredo: CAP, acao: 'capturar', valor: '', texto: 'Padaria Real', origem: 'applepay' });
  assert.deepEqual(r, { ok: true, valor: 0, texto: 'Padaria Real' });
  assert.equal(post({ segredo: SEG, acao: 'sync' }).recs[0].valor, 0);
  assert.equal(abas.get('_capturas').data[1][1], 'ok, sem valor');
  for (let i = 0; i < 60; i++) post({ segredo: CAP, acao: 'capturar', valor: '1,00', texto: 'x' });
  assert.equal(abas.get('_capturas').getLastRow(), 51, 'keeps only the last 50');
});
