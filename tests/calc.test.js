import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseMoney, fmtMoney, allocate, installments, applyBps, parsePct } from '../js/core/money.js';
import { addMonths, dateIn, today, fmtDate, parseDate } from '../js/core/dates.js';
import * as C from '../js/core/calc.js';

let n = 0;
const id = () => `t${++n}`;
const rec = (kind, fields) => ({ id: id(), kind, ...fields });

// One person, one month of September 2026 (plus a bit of August).
function eu() {
  const cats = {
    moradia: rec('cat', { nome: 'Moradia', grupo: 'fixo', ordem: 1 }),
    assin: rec('cat', { nome: 'Assinaturas', grupo: 'fixo', ordem: 2 }),
    mercado: rec('cat', { nome: 'Mercado', grupo: 'variavel', ordem: 3 }),
    delivery: rec('cat', { nome: 'Delivery', grupo: 'variavel', extra: true, ordem: 4 }),
    cafe: rec('cat', { nome: 'Café', grupo: 'variavel', extra: true, ordem: 5 }),
    apps: rec('cat', { nome: 'Apps', grupo: 'variavel', extra: true, ordem: 6 }),
    farmacia: rec('cat', { nome: 'Farmácia', grupo: 'variavel', ordem: 7 }),
  };
  const aluguel = rec('fixo', { nome: 'Aluguel', catId: cats.moradia.id, valorPrevisto: 200000, diaVenc: 10 });
  const spotify = rec('fixo', { nome: 'Spotify', catId: cats.assin.id, valorPrevisto: 2190, diaVenc: 12, assinatura: true });
  const seguro = rec('fixo', { nome: 'Seguro', catId: cats.moradia.id, valorPrevisto: 120000, anual: true, mesVenc: 3 });
  const recs = [
    ...Object.values(cats), aluguel, spotify, seguro,
    rec('base', { mes: '2026-01', valor: 500000 }),
  ];
  return { cats, aluguel, spotify, seguro, recs };
}

const lanc = (fields) => rec('lanc', { tipo: 'gasto', ...fields });

// ---------------------------------------------------------------- money & dates

test('parseMoney understands pt-BR and en inputs', () => {
  assert.equal(parseMoney('12,50'), 1250);
  assert.equal(parseMoney('12.50'), 1250);
  assert.equal(parseMoney('1.234,56'), 123456);
  assert.equal(parseMoney('1,234.56'), 123456);
  assert.equal(parseMoney('1.234'), 123400);
  assert.equal(parseMoney('R$ 30'), 3000);
  assert.equal(parseMoney(''), null);
  assert.equal(parseMoney('abc'), null);
  assert.equal(parseMoney('12,345'), null);
});

test('fmtMoney formats R$ 1.234,56', () => {
  assert.equal(fmtMoney(123456).replace(/ /g, ' '), 'R$ 1.234,56');
  assert.equal(fmtMoney(-500).replace(/ /g, ' '), '-R$ 5,00');
  assert.equal(parsePct('12,5'), 1250);
});

test('allocate and installments always add up exactly', () => {
  assert.deepEqual(allocate(100, [1, 1, 1]), [34, 33, 33]);
  assert.deepEqual(installments(100000, 3), [33334, 33333, 33333]);
  assert.equal(installments(99999, 7).reduce((a, b) => a + b), 99999);
  assert.equal(applyBps(5, 5000), 3);
});

test('dates in Brazil time, dd/mm/aaaa', () => {
  assert.equal(addMonths('2026-11', 3), '2027-02');
  assert.equal(dateIn('2026-02', 31), '2026-02-28');
  assert.equal(fmtDate('2026-09-25'), '25/09/2026');
  assert.equal(parseDate('5/9/2026'), '2026-09-05');
  assert.equal(today(new Date('2026-09-26T01:00:00Z')), '2026-09-25');
});

// ---------------------------------------------------------------- freelas

test('freela: 90% guardar, 10% curtir, rounding favours saving', () => {
  assert.deepEqual(C.separarFreela(100000), { guardar: 90000, curtir: 10000 });
  assert.deepEqual(C.separarFreela(12345), { guardar: 11111, curtir: 1234 });
  assert.deepEqual(C.separarFreela(50000, 10000), { guardar: 50000, curtir: 0 });
  const s = C.separarFreela(99999, 7000);
  assert.equal(s.guardar + s.curtir, 99999);
});

test('income of the month: base and freela apart, curtir only once separated', () => {
  const { recs } = eu();
  recs.push(rec('renda', { tipo: 'base', valor: 500000, data: '2026-09-05' }));
  recs.push(rec('renda', { tipo: 'freela', valor: 100000, data: '2026-09-15', separado: true, curtir: 10000 }));
  recs.push(rec('renda', { tipo: 'freela', valor: 40000, data: '2026-09-20' }));
  const r = C.rendasDoMes(C.index(recs), '2026-09');
  assert.equal(r.base, 500000);
  assert.equal(r.freela, 140000);
  assert.equal(r.curtir, 10000);
  assert.equal(r.pendentes.length, 1);
});

// ---------------------------------------------------------------- spending

test('fixed vs variable, installments apart, cost per day', () => {
  const { recs, cats, aluguel } = eu();
  recs.push(lanc({ tipo: 'fixa', valor: 200000, data: '2026-09-10', catId: cats.moradia.id, fixoId: aluguel.id }));
  recs.push(lanc({ valor: 30000, data: '2026-09-03', catId: cats.mercado.id }));
  recs.push(lanc({ valor: 5000, data: '2026-09-04', catId: cats.delivery.id }));
  recs.push(rec('parc', { valorTotal: 90000, n: 3, data: '2026-08-20', catId: cats.apps.id }));
  recs.push(lanc({ valor: 99900, data: '2026-10-01', catId: cats.mercado.id })); // next month: ignored
  recs.push(lanc({ pendente: true, valor: 7000, data: '2026-09-05' }));          // pendente: ignored
  const ix = C.index(recs);
  const r = C.resumoDoMes(ix, '2026-09', '2026-09-30');
  assert.equal(r.fixo, 200000);
  assert.equal(r.parcelas, 30000);
  assert.equal(r.variavel, 35000);
  assert.equal(r.total, 265000);
  assert.equal(r.dias, 30);
  assert.equal(r.porDia, Math.round(265000 / 30));
  // the current month only counts the days so far
  const parcial = C.resumoDoMes(ix, '2026-09', '2026-09-10');
  assert.equal(parcial.dias, 10);
  assert.equal(parcial.total, 200000 + 35000);
  assert.equal(parcial.porDia, 23500);
  // a variable category spent as "fixa" type still counts as fixed
  assert.equal(C.gastosEntre(ix, '2026-09-10', '2026-09-10')[0].grupo, 'fixo');
});

test('what was actually left each month', () => {
  const { recs, cats } = eu();
  recs.push(rec('renda', { tipo: 'base', valor: 500000, data: '2026-08-05' }));
  recs.push(lanc({ valor: 420000, data: '2026-08-10', catId: cats.mercado.id }));
  recs.push(rec('renda', { tipo: 'base', valor: 500000, data: '2026-09-05' }));
  recs.push(rec('renda', { tipo: 'freela', valor: 100000, data: '2026-09-06' }));
  recs.push(lanc({ valor: 350000, data: '2026-09-10', catId: cats.mercado.id }));
  recs.push(lanc({ tipo: 'invest', valor: 90000, data: '2026-09-07' }));
  const s = C.sobrouPorMes(C.index(recs), '2026-09', 2, '2026-09-28');
  assert.deepEqual(s.map(x => x.sobrou), [80000, 250000]);
  assert.equal(s[1].guardado, 90000);
  assert.equal(s[1].taxa, Math.round((250000 * 10000) / 600000));
  assert.equal(s[0].taxa, 1600);
});

test('comparison with the same days of last month', () => {
  const { recs, cats } = eu();
  recs.push(lanc({ valor: 10000, data: '2026-08-05', catId: cats.mercado.id }));
  recs.push(lanc({ valor: 50000, data: '2026-08-25', catId: cats.mercado.id })); // after day 10: not compared
  recs.push(lanc({ valor: 8000, data: '2026-09-04', catId: cats.mercado.id }));
  const c = C.comparar(C.index(recs), '2026-09', '2026-09-10');
  assert.equal(c.antes, 10000);
  assert.equal(c.agora, 8000);
  assert.equal(c.pct, -2000);
});

// ---------------------------------------------------------------- the diagnosis

test('diagnosis: 30 days from the first day', () => {
  const d = C.diagnostico('2026-09-01', '2026-09-12');
  assert.equal(d.dia, 12);
  assert.equal(d.fim, '2026-09-30');
  assert.equal(d.concluido, false);
  assert.equal(d.faltam, 18);
  assert.equal(C.diagnostico('2026-09-01', '2026-10-01').concluido, true);
  assert.equal(C.diagnostico('2026-09-01', '2026-11-01').dia, 30);
  assert.equal(C.diagnostico(null, '2026-09-01'), null);
});

test('small repeated spending adds up (gotinhas)', () => {
  const { recs, cats } = eu();
  for (let d = 1; d <= 20; d++) recs.push(lanc({ valor: 1200, data: dateIn('2026-09', d), catId: cats.cafe.id, obs: d % 2 ? 'Cafeteria' : 'cafeteria!' }));
  for (let d = 1; d <= 6; d++) recs.push(lanc({ valor: 4500, data: dateIn('2026-09', d * 4), catId: cats.delivery.id, obs: `iFood *${d}` }));
  recs.push(lanc({ valor: 9000, data: '2026-09-02', catId: cats.delivery.id, obs: 'iFood' }));   // too big to be small
  recs.push(lanc({ valor: 2000, data: '2026-09-03', catId: cats.farmacia.id, obs: 'Farmácia' })); // only twice
  recs.push(lanc({ valor: 2000, data: '2026-09-09', catId: cats.farmacia.id, obs: 'Farmacia' }));
  for (let d = 1; d <= 3; d++) recs.push(lanc({ valor: 3000, data: dateIn('2026-09', d), catId: cats.apps.id })); // no text: by category
  const g = C.gotinhas(C.index(recs), '2026-09-01', '2026-09-30');
  assert.deepEqual(g.grupos.map(x => x.chave), ['ifood', 'cafeteria', `cat:${cats.apps.id}`]);
  const cafe = g.grupos[1];
  assert.equal(cafe.vezes, 20);
  assert.equal(cafe.total, 24000);
  assert.equal(cafe.media, 1200);
  assert.equal(cafe.porMes, 24000);
  assert.equal(cafe.porAno, 288000);
  assert.equal(g.grupos[0].total, 27000);
  assert.equal(g.total, 24000 + 27000 + 9000);
  // a 10-day period projects to a month
  const g10 = C.gotinhas(C.index(recs), '2026-09-01', '2026-09-10');
  assert.equal(g10.grupos.find(x => x.chave === 'cafeteria').porMes, 36000);
});

test('subscriptions: registered ones and the ones that look like one', () => {
  const { recs, cats } = eu();
  for (const m of ['2026-07', '2026-08', '2026-09']) {
    recs.push(lanc({ valor: 2990, data: `${m}-07`, catId: cats.apps.id, obs: 'Duolingo' }));
    recs.push(lanc({ valor: 1200, data: `${m}-08`, catId: cats.cafe.id, obs: 'Cafeteria' }));
    recs.push(lanc({ valor: 1500, data: `${m}-15`, catId: cats.cafe.id, obs: 'Cafeteria' }));
    recs.push(lanc({ valor: 1100, data: `${m}-22`, catId: cats.cafe.id, obs: 'Cafeteria' }));
  }
  recs.push(lanc({ valor: 1990, data: '2026-08-22', catId: cats.apps.id, obs: 'Amazon Prime' }));
  recs.push(lanc({ valor: 1990, data: '2026-09-22', catId: cats.apps.id, obs: 'Amazon Prime' }));
  recs.push(lanc({ valor: 5000, data: '2026-08-02', catId: cats.apps.id, obs: 'Shopee' }));
  recs.push(lanc({ valor: 12000, data: '2026-09-02', catId: cats.apps.id, obs: 'Shopee' })); // amounts too different
  recs.push(lanc({ valor: 2190, data: '2026-09-12', catId: cats.assin.id, obs: 'Spotify' }));  // already registered
  const a = C.assinaturas(C.index(recs), '2026-09');
  assert.deepEqual(a.registradas.map(x => x.fixo.nome), ['Spotify']);
  assert.deepEqual(a.detectadas.map(x => x.nome), ['Duolingo', 'Amazon Prime']);
  assert.equal(a.totalMensal, 2190 + 2990 + 1990);
  assert.equal(a.totalAnual, (2190 + 2990 + 1990) * 12);
});

test('rule: recurring costs must fit in the salary, freelas are not for living', () => {
  const { recs, cats } = eu();
  recs.push(rec('parc', { valorTotal: 60000, n: 2, data: '2026-09-01', catId: cats.apps.id }));
  const ix = C.index(recs);
  const c = C.coberturaBase(ix, '2026-09', '2026-09-28');
  // aluguel 2000 + spotify 21,90 + seguro 1/12 (100) + parcela 300
  assert.equal(c.recorrente, 200000 + 2190 + 10000 + 30000);
  assert.equal(c.ok, true);
  assert.equal(c.pct, Math.round((242190 * 10000) / 500000));
  assert.equal(c.usoFreela, 0);

  // spending more than the salary eats the freela
  recs.push(rec('renda', { tipo: 'base', valor: 500000, data: '2026-09-05' }));
  recs.push(rec('renda', { tipo: 'freela', valor: 100000, data: '2026-09-06' }));
  recs.push(lanc({ valor: 530000, data: '2026-09-07', catId: cats.mercado.id }));
  const c2 = C.coberturaBase(C.index(recs), '2026-09', '2026-09-28');
  assert.equal(c2.usoFreela, 30000 + 30000); // 5.300 + the 300 installment over a 5.000 salary
  // and bills above the salary are flagged
  recs.push(rec('base', { mes: '2026-09', valor: 200000 }));
  assert.equal(C.coberturaBase(C.index(recs), '2026-09', '2026-09-28').ok, false);
  assert.equal(C.coberturaBase(C.index(recs), '2026-09', '2026-09-28').semBase, false);
});

test('suggested budget comes from what really happened', () => {
  const { recs, cats } = eu();
  recs.push(lanc({ valor: 80000, data: '2026-09-03', catId: cats.mercado.id }));
  recs.push(lanc({ valor: 20000, data: '2026-09-20', catId: cats.mercado.id }));
  recs.push(lanc({ valor: 43210, data: '2026-09-04', catId: cats.delivery.id }));
  recs.push(rec('parc', { valorTotal: 60000, n: 2, data: '2026-09-01', catId: cats.apps.id })); // commitment, not budget
  const s = C.sugerirOrcamento(C.index(recs), '2026-09-01', '2026-09-30', '2026-10');
  assert.deepEqual(s.rows.map(r => [r.cat.nome, r.real, r.sugestao]), [
    ['Mercado', 100000, 100000],
    ['Delivery', 43210, 37000], // 15% less, rounded up to R$ 10
  ]);
  assert.equal(s.fixos, 200000 + 2190 + 10000);
  assert.equal(s.parcelas, 30000);
  assert.equal(s.guardar, 500000 - 212190 - 30000 - 137000);
  assert.equal(s.economia, 6210);
  // a 15-day diagnosis projects to 30 days
  const s15 = C.sugerirOrcamento(C.index(recs), '2026-09-01', '2026-09-15', '2026-10');
  assert.equal(s15.rows.find(r => r.cat.nome === 'Mercado').real, 160000);
});

test('budget of the month, once accepted', () => {
  const { recs, cats } = eu();
  assert.equal(C.orcamentoDoMes(C.index(recs), '2026-10', '2026-10-10'), null);
  recs.push(rec('plano', { mes: '2026-10', limites: { [cats.mercado.id]: 100000, [cats.delivery.id]: 30000 } }));
  recs.push(lanc({ valor: 35000, data: '2026-10-02', catId: cats.delivery.id }));
  recs.push(lanc({ valor: 4000, data: '2026-10-03', catId: cats.cafe.id }));
  const o = C.orcamentoDoMes(C.index(recs), '2026-10', '2026-10-10');
  assert.equal(o.limite, 130000);
  assert.equal(o.gasto, 39000);
  assert.equal(o.semLimite, 4000);
  assert.equal(o.rows.find(r => r.catId === cats.delivery.id).resta, -5000);
  // the plan keeps applying to the next months
  assert.ok(C.orcamentoDoMes(C.index(recs), '2026-12', '2026-12-01'));
});

// ---------------------------------------------------------------- kept from the base app

test('fixed costs: real amount once paid, yearly ones as a provisão', () => {
  const { recs, cats, aluguel } = eu();
  recs.push(lanc({ tipo: 'fixa', valor: 210000, data: '2026-09-10', catId: cats.moradia.id, fixoId: aluguel.id }));
  const f = C.fixosDoMes(C.index(recs), '2026-09');
  assert.equal(f.mensal, 210000 + 2190);
  assert.equal(f.provisao, 10000);
  assert.equal(f.itens.find(i => i.fixo.id === aluguel.id).pago, true);
});

test('installments commit future months and quitar moves the rest', () => {
  const { recs, cats } = eu();
  const p = rec('parc', { valorTotal: 120000, n: 4, data: '2026-01-20', catId: cats.apps.id });
  recs.push(p);
  assert.equal(C.parcelasDoMes(C.index(recs), '2026-04').total, 30000);
  assert.equal(C.parcelasDoMes(C.index(recs), '2026-05').total, 0);
  p.quitadoMes = '2026-02';
  assert.equal(C.parcelasDoMes(C.index(recs), '2026-02').total, 90000);
  assert.equal(C.parcelasDe(p)[3].dia, '2026-02-20');
});

test('card bills: purchases, installments, starting balance and payments', () => {
  assert.equal(C.faturaDe('2026-01-05', 3, 10), '2026-02-10');
  assert.equal(C.faturaDe('2026-01-20', 25, 5), '2026-02-05');
  assert.equal(C.faturaDe('2026-01-28', 25, 5), '2026-03-05');
  assert.equal(C.fechamentoDe('2026-02', 25, 5), '2026-01-25');
  assert.equal(C.fechamentoDe('2026-02', 3, 10), '2026-02-03');
  const cartao = { id: 'c1', kind: 'pagto', tipo: 'credito', fechamento: 25, vencimento: 5 };
  const recs = [cartao,
    { id: 'l1', kind: 'lanc', tipo: 'gasto', valor: 10000, data: '2026-01-20', pagto: 'c1' },
    { id: 'l2', kind: 'lanc', tipo: 'gasto', valor: 999, data: '2026-01-20', pagto: 'pix' },
    { id: 'p1', kind: 'parc', valorTotal: 30000, n: 3, data: '2026-01-10', pagto: 'c1' },
    { id: 'f0', kind: 'faturaInicial', pagto: 'c1', vence: '2026-01-05', valor: 50000 },
    { id: 'g0', kind: 'pagfat', pagto: 'c1', vence: '2026-01-05', valor: 20000, data: '2026-01-05' }];
  let fs = C.faturasDoCartao(C.index(recs), cartao, '2026-01-21');
  assert.deepEqual(fs.map(f => [f.vence, f.total, f.falta, f.status]), [
    ['2026-01-05', 50000, 30000, 'atrasada'],
    ['2026-02-05', 20000, 20000, 'aberta'],
    ['2026-03-05', 10000, 10000, 'futura'],
    ['2026-04-05', 10000, 10000, 'futura'],
  ]);
  const r = C.faturasResumo(C.index(recs), '2026-01-21');
  assert.equal(r.deve, 70000);
  assert.equal(r.atrasado, 30000);
  assert.equal(r.porMes[1].total, 20000);
  // after the closing day the bill waits to be paid; paying it all closes it
  fs = C.faturasDoCartao(C.index(recs), cartao, '2026-01-27');
  assert.equal(fs.find(f => f.vence === '2026-02-05').status, 'fechada');
  assert.equal(fs.find(f => f.vence === '2026-03-05').status, 'aberta');
  recs.push({ id: 'g1', kind: 'pagfat', pagto: 'c1', vence: '2026-02-05', valor: 20000, data: '2026-02-01' });
  fs = C.faturasDoCartao(C.index(recs), cartao, '2026-02-02');
  assert.equal(fs.find(f => f.vence === '2026-02-05').status, 'paga');
  // a card with nothing yet still shows its open bill
  assert.equal(C.faturasDoCartao(C.index([cartao]), cartao, '2026-01-21')[0].status, 'aberta');
});

test('an installment plan already running when I start', () => {
  const cartao = { id: 'c1', kind: 'pagto', tipo: 'credito', fechamento: 25, vencimento: 5 };
  const e = C.parcelamentoExistente({ valorParcela: 38000, n: 10, faltam: 4, cartao, hoje: '2026-09-28' });
  assert.deepEqual(e, { valorTotal: 380000, n: 10, jaPagas: 6, data: '2026-05-25' });
  const p = { id: 'p1', kind: 'parc', ...e, pagto: 'c1', catId: 'x' };
  const ix = C.index([cartao, p]);
  // the first one to come is on the bill after the open one
  const fs = C.faturasDoCartao(ix, cartao, '2026-09-28').filter(f => f.total > 0);
  assert.deepEqual(fs.map(f => [f.vence, f.total]), [['2026-12-05', 38000], ['2027-01-05', 38000], ['2027-02-05', 38000], ['2027-03-05', 38000]]);
  // installments paid before the app never count as spending
  assert.equal(C.resumoEntre(ix, '2026-01-01', '2026-10-31').total, 0);
  const a = C.parcelamentosAtivos(ix, '2026-09-28');
  assert.equal(a[0].restantes, 4);
  assert.equal(a[0].atual, 7);
  assert.equal(a[0].falta, 152000);
  assert.equal(a[0].termina, '2027-03', 'the last one is paid on the bill of 05/03');
  assert.equal(a[0].ultimaVence, '2027-03-05');
  assert.equal(a[0].proximaVence, '2026-12-05');
  // without a card: starts next month
  assert.equal(C.parcelamentoExistente({ valorParcela: 100, n: 3, faltam: 3, hoje: '2026-09-28' }).data, '2026-10-28');
});

test('installments limit every month they touch', () => {
  const { recs, cats } = eu();
  recs.push(rec('parc', { valorTotal: 300000, n: 3, data: '2026-10-10', catId: cats.apps.id }));
  const ix = C.index(recs);
  const m = C.proximosMeses(ix, '2026-10', 4);
  assert.deepEqual(m.map(x => x.parcelas), [100000, 100000, 100000, 0]);
  assert.equal(m[0].livre, 500000 - 212190 - 100000);
  assert.equal(m[3].livre, 500000 - 212190);
  // simulating a new plan before saving it
  const sim = C.proximosMeses(ix, '2026-10', 4, { id: 'novo', valorTotal: 600000, n: 2, data: '2026-10-15' });
  assert.deepEqual(sim.map(x => x.novo), [300000, 300000, 0, 0]);
  assert.equal(sim[0].estoura, true);
  assert.equal(sim[2].estoura, false);
  // on a card, each installment weighs on the month its bill is due
  const cartao = rec('pagto', { tipo: 'credito', fechamento: 25, vencimento: 5 });
  recs.push(cartao);
  const ix2 = C.index(recs);
  const noCartao = C.proximosMeses(ix2, '2026-09', 4, { id: 'cel', valorTotal: 240000, n: 10, data: '2026-09-28', pagto: cartao.id });
  assert.deepEqual(noCartao.map(x => x.novo), [0, 0, 24000, 24000], 'bought 28/09, first bill due 05/11');
  // bills that were already there at the start weigh on their month too
  recs.push(rec('faturaInicial', { pagto: cartao.id, vence: '2026-10-05', valor: 123456 }));
  recs.push(rec('faturaInicial', { pagto: cartao.id, vence: '2026-08-05', valor: 50000 })); // overdue: now
  const ant = C.proximosMeses(C.index(recs), '2026-09', 3);
  assert.deepEqual(ant.map(x => x.antigas), [50000, 123456, 0]);
  assert.equal(ant[1].livre, 500000 - 212190 - 100000 - 123456);
});

test('guardado x extras', () => {
  const { recs, cats } = eu();
  recs.push(lanc({ valor: 20000, data: '2026-09-02', catId: cats.delivery.id }));
  recs.push(lanc({ valor: 50000, data: '2026-09-02', catId: cats.farmacia.id })); // essential: never an extra
  recs.push(lanc({ tipo: 'invest', valor: 30000, data: '2026-09-06' }));
  const g = C.guardadoExtras(C.index(recs), '2026-09');
  assert.equal(g.extras, 20000);
  assert.equal(g.guardado, 30000);
  assert.equal(g.ganhando, true);
});

test('meta progress and monthly need', () => {
  const meta = { id: 'm1', kind: 'meta', alvo: 1200000, prazo: '2026-12' };
  const recs = [meta, { id: 'a1', kind: 'lanc', tipo: 'aporte', metaId: 'm1', valor: 200000, data: '2026-09-01' }];
  const p = C.metaProgresso(C.index(recs), meta, '2026-09');
  assert.equal(p.falta, 1000000);
  assert.equal(p.porMes, 250000);
  assert.equal(p.pct, 1667);
});

test('deleted records are ignored', () => {
  const { recs, cats } = eu();
  recs.push(lanc({ valor: 20000, data: '2026-09-02', catId: cats.mercado.id, excluidoEm: '2026-09-03T00:00:00Z' }));
  assert.equal(C.resumoDoMes(C.index(recs), '2026-09').total, 0);
});

test('chave groups the same place written in different ways', () => {
  assert.equal(C.chave('iFood *Pedido 123'), 'ifood pedido');
  assert.equal(C.chave('Café da Esquina'), 'cafe da');
  assert.equal(C.chave('  '), '');
});

test('subcategories: spending by leaf, reports by group, only leaves are picked', () => {
  const g = rec('cat', { nome: 'Transporte', grupo: 'variavel' });
  const comb = rec('cat', { nome: 'Combustível', grupo: 'variavel', pai: g.id });
  const app = rec('cat', { nome: 'Carros de aplicativo', grupo: 'variavel', pai: g.id });
  const outro = rec('cat', { nome: 'Lazer', grupo: 'variavel' });
  const recs = [g, comb, app, outro,
    lanc({ valor: 20000, data: '2026-09-02', catId: comb.id }),
    lanc({ valor: 3000, data: '2026-09-03', catId: app.id }),
    lanc({ valor: 1000, data: '2026-09-04', catId: g.id }), // old entry straight on the group
    lanc({ valor: 5000, data: '2026-09-05', catId: outro.id })];
  const ix = C.index(recs);
  const cm = C.catMap(ix);
  const r = C.resumoEntre(ix, '2026-09-01', '2026-09-30');
  const grupos = C.porGrupo(r.porCat, cm);
  assert.equal(grupos.get(g.id), 24000);
  assert.equal(grupos.get(outro.id), 5000);
  assert.equal(r.porCat.get(comb.id), 20000, 'detail kept');
  assert.deepEqual(C.escolhiveis(ix, 'variavel').map(c => c.nome).sort(), ['Carros de aplicativo', 'Combustível', 'Lazer']);
  assert.equal(C.nomeCat(cm, comb.id), 'Transporte › Combustível');
  assert.equal(C.nomeCat(cm, outro.id), 'Lazer');
});

test('card insurance and annual fee count as subscriptions from the first bill', () => {
  const seg = rec('cat', { nome: 'Seguros do cartão', grupo: 'variavel', recorrente: true });
  const anu = rec('cat', { nome: 'Anuidade', grupo: 'variavel', recorrente: true });
  const recs = [seg, anu,
    lanc({ valor: 990, data: '2026-09-10', catId: seg.id, obs: 'Seguro Cartão Protegido' }),
    rec('parc', { valorTotal: 36000, n: 12, jaPagas: 2, data: '2026-07-10', catId: anu.id, obs: 'Anuidade' })];
  const a = C.assinaturas(C.index(recs), '2026-09');
  assert.deepEqual(a.detectadas.map(d => [d.nome, d.valor, d.anual, d.parcela]), [['Anuidade', 3000, 36000, '3/12'], ['Seguro Cartão Protegido', 990, 11880, null]]);
  assert.equal(a.totalMensal, 3990);
});

test('installments: the one on the closed bill counts until that bill is paid', () => {
  const cartao = { id: 'c1', kind: 'pagto', tipo: 'credito', fechamento: 26, vencimento: 2 };
  // 10 installments of 457,93; the 8th is on the bill that closed 26/09 (due 02/10)
  const p = { id: 'p1', kind: 'parc', valorTotal: 457930, n: 10, jaPagas: 7, data: '2026-02-20', pagto: 'c1', obs: 'Consultora' };
  let a = C.parcelamentosAtivos(C.index([cartao, p]), '2026-09-29')[0];
  assert.deepEqual([a.atual, a.restantes, a.falta, a.proximaStatus, a.ultimaVence], [8, 3, 137379, 'fechada', '2026-12-02']);
  const pago = { id: 'g1', kind: 'pagfat', pagto: 'c1', vence: '2026-10-02', valor: 45793, data: '2026-09-30' };
  a = C.parcelamentosAtivos(C.index([cartao, p, pago]), '2026-09-30')[0];
  assert.deepEqual([a.atual, a.restantes, a.falta, a.proximaStatus], [9, 2, 91586, 'aberta']);
});

test('money left this month goes down with every expense and counts bills still to come', () => {
  const { recs, cats, aluguel } = eu();
  let s = C.sobraDoMes(C.index(recs), '2026-09', '2026-09-05');
  assert.equal(s.salario, 500000, 'expected salary while not received');
  assert.equal(s.recebido, false);
  assert.equal(s.aVir, 200000 + 2190, 'rent and Spotify still to come (yearly insurance is not due in September)');
  assert.equal(s.sobra, 500000 - 202190);
  recs.push(rec('renda', { tipo: 'base', valor: 480000, data: '2026-09-05' }));
  recs.push(rec('renda', { tipo: 'freela', valor: 100000, data: '2026-09-06' }));
  recs.push(lanc({ valor: 5000, data: '2026-09-06', catId: cats.delivery.id }));
  recs.push(lanc({ tipo: 'fixa', valor: 210000, data: '2026-09-10', catId: cats.moradia.id, fixoId: aluguel.id }));
  s = C.sobraDoMes(C.index(recs), '2026-09', '2026-09-12');
  assert.equal(s.salario, 480000, 'what really came in');
  assert.equal(s.gastos, 215000);
  assert.equal(s.aVir, 2190, 'rent is paid now');
  assert.equal(s.sobra, 480000 - 215000 - 2190);
  assert.equal(s.freela, 100000, 'freela apart, never part of what is left');
  recs.push(lanc({ tipo: 'invest', valor: 50000, data: '2026-09-11' }));
  recs.push(lanc({ tipo: 'aporte', valor: 90000, data: '2026-09-11', voluntario: true }));
  s = C.sobraDoMes(C.index(recs), '2026-09', '2026-09-12');
  assert.equal(s.guardado, 50000, 'saved from the salary; the freela part is not');
  assert.equal(s.sobra, 480000 - 215000 - 2190 - 50000);
});

test('the day-to-day money of the month is salary minus bills, and spending does not lower it', () => {
  const { recs, cats, aluguel } = eu();
  let d = C.paraODiaADia(C.index(recs), '2026-09', '2026-09-05');
  assert.equal(d.livre, 500000 - 202190, 'rent and Spotify come off; yearly insurance is not due');
  recs.push(rec('renda', { tipo: 'base', valor: 480000, data: '2026-09-05' }));
  recs.push(lanc({ valor: 5000, data: '2026-09-06', catId: cats.delivery.id }));
  recs.push(lanc({ tipo: 'fixa', valor: 210000, data: '2026-09-10', catId: cats.moradia.id, fixoId: aluguel.id }));
  d = C.paraODiaADia(C.index(recs), '2026-09', '2026-09-12');
  assert.equal(d.livre, 480000 - 210000 - 2190, 'the rent as paid; the delivery is what the budget splits');
});

test('installments off the card still to come show in the to-pay list and in what is still to pay', () => {
  const { recs } = eu();
  recs.push({ id: 'pz', kind: 'parc', valorTotal: 100000, n: 10, data: '2026-08-20', obs: 'Conserto do carro' });
  const ix = C.index(recs);
  const ap = C.aPagarDoMes(ix, '2026-09', '2026-09-05').filter(x => x.tipo === 'parcela');
  assert.equal(ap.length, 1);
  assert.deepEqual([ap[0].nome, ap[0].valor, ap[0].i, ap[0].n], ['Conserto do carro', 10000, 2, 10]);
  assert.equal(C.aPagarDoMes(ix, '2026-09', '2026-09-25').filter(x => x.tipo === 'parcela').length, 0, 'gone once its date passed');
});

test('the tracker shows what is left per day and each category against its limit', () => {
  const { recs, cats } = eu();
  recs.push(rec('plano', { mes: '2026-09', limites: { [cats.delivery.id]: 30000 }, guardar: 100000 }));
  recs.push(lanc({ valor: 40000, data: '2026-09-03', catId: cats.delivery.id }));
  const a = C.acompanhamentoDoMes(C.index(recs), '2026-09', '2026-09-10');
  assert.equal(a.pote, 500000 - 202190 - 100000, 'salary minus bills minus what I plan to save');
  assert.equal(a.gasto, 40000);
  assert.equal(a.restam, 21, '10 to 30 September, today included');
  assert.equal(a.porDiaPode, Math.floor((a.pote - 40000) / 21));
  assert.equal(a.cats[0].estado, 'passou');
  assert.equal(a.serie.find(x => x.dia === '2026-09-03').valor, 40000);
  assert.equal(a.serie.find(x => x.dia === '2026-09-20').futuro, true);
});

test('the money per day leaves what the essentials still need aside', () => {
  const { recs, cats } = eu();
  recs.push(rec('plano', { mes: '2026-09', limites: { [cats.mercado.id]: 100000, [cats.delivery.id]: 30000 } }));
  recs.push(lanc({ valor: 30000, data: '2026-09-03', catId: cats.mercado.id }));
  recs.push(lanc({ valor: 10000, data: '2026-09-04', catId: cats.delivery.id }));
  const a = C.acompanhamentoDoMes(C.index(recs), '2026-09', '2026-09-10');
  assert.equal(a.reservaEss, 70000, 'the market still needs 700');
  assert.equal(a.livreEscolhas, a.pote - 100000 - 10000);
  assert.equal(a.porDiaPode, Math.floor(a.livreEscolhas / 21));
  assert.equal(a.serie.find(x => x.dia === '2026-09-03').essencial, 30000, 'the market shows apart in the daily bars');
});

test('a refund lowers only its own category in the tracker, never the whole spending', () => {
  const { recs, cats } = eu();
  recs.push(lanc({ valor: 790, data: '2026-09-03', catId: cats.mercado.id }));
  recs.push(rec('renda', { tipo: 'reembolso', valor: 5000, data: '2026-09-04', catId: cats.delivery.id }));
  const a = C.acompanhamentoDoMes(C.index(recs), '2026-09', '2026-09-10');
  assert.equal(a.gasto, 790);
  recs.push(lanc({ valor: 2250, data: '2026-09-04', catId: cats.cafe.id }));
  const b = C.acompanhamentoDoMes(C.index(recs), '2026-09', '2026-09-10');
  assert.equal(b.serie.find(x => x.dia === '2026-09-04').valor, 2250, 'the coffee shows on its day even with a refund that day');
});

test('a one-off stays out of the categories but counts in what was spent and what is left', () => {
  const { recs, cats } = eu();
  recs.push(lanc({ valor: 3800, data: '2026-09-04', catId: cats.apps.id, pontual: true, obs: 'Presente' }));
  const a = C.acompanhamentoDoMes(C.index(recs), '2026-09', '2026-09-10');
  assert.equal(a.gasto, 3800);
  assert.equal(a.resta, a.pote - 3800);
  assert.equal(a.cats.length, 0, 'not judged against a category');
  assert.equal(a.serie.find(x => x.dia === '2026-09-04').valor, 3800);
});

test('the tracker matches Home: card purchases wait for the bill, money paid back counts', () => {
  const { recs, cats } = eu();
  recs.push({ id: 'cc', kind: 'pagto', tipo: 'credito', nome: 'Cartão', fechamento: 26, vencimento: 2 });
  recs.push(rec('plano', { mes: '2026-09', limites: { [cats.mercado.id]: 100000 }, guardar: 50000 }));
  recs.push(lanc({ valor: 790, data: '2026-09-03', catId: cats.mercado.id, pagto: 'cc' }));
  recs.push(lanc({ valor: 2250, data: '2026-09-04', catId: cats.cafe.id }));
  recs.push(rec('renda', { tipo: 'reembolso', valor: 52200, data: '2026-09-05' }));
  const ix = C.index(recs);
  const a = C.acompanhamentoDoMes(ix, '2026-09', '2026-09-10');
  const h = C.sobraDoMes(ix, '2026-09', '2026-09-10');
  assert.equal(a.resta, h.sobra - 50000, 'same money as Home, minus what I still plan to save');
  assert.equal(a.gasto, 2250, 'the card purchase is not spent yet');
  assert.equal(a.noCartao, 790);
  assert.equal(a.reservaEss, 100000, 'the market still needs its whole budget from this month');
});

test('money already in the account before the salary counts in what I have, never as income', () => {
  const { recs } = eu();
  const antes = C.sobraDoMes(C.index(recs), '2026-09', '2026-09-05');
  recs.push(rec('renda', { tipo: 'saldo', valor: 53836, data: '2026-09-01' }));
  const ix = C.index(recs);
  const s = C.sobraDoMes(ix, '2026-09', '2026-09-05');
  assert.equal(s.tenho - antes.tenho, 53836);
  assert.equal(s.sobra - antes.sobra, 53836);
  assert.equal(s.salario, antes.salario, 'not salary');
  assert.equal(C.rendasDoMes(ix, '2026-09').total, C.rendasDoMes(C.index(recs.slice(0, -1)), '2026-09').total, 'not income');
  assert.equal(C.paraODiaADia(ix, '2026-09', '2026-09-05').saldoAntes, 53836);
});

test('automatic savings: money I cannot spend, saved (not spent) on its day', () => {
  const { recs } = eu();
  const antes = C.sobraDoMes(C.index(recs), '2026-09', '2026-09-05');
  const auto = rec('fixo', { nome: 'Poupança', valorPrevisto: 50000, diaVenc: 10, guardarAuto: true, desde: '2026-01' });
  recs.push(auto);
  let ix = C.index(recs);
  let s = C.sobraDoMes(ix, '2026-09', '2026-09-05');
  assert.equal(antes.sobra - s.sobra, 50000, 'before its day: still to save, already out of what I can spend');
  assert.equal(s.gastos, antes.gastos, 'not spending');
  assert.ok(C.aPagarDoMes(ix, '2026-09', '2026-09-05').some(x => x.tipo === 'guardar'));
  assert.ok(!C.fixosDoMes(ix, '2026-09').itens.some(i => i.fixo.id === auto.id), 'not a fixed cost');
  assert.equal(C.paraODiaADia(ix, '2026-09', '2026-09-05').livre, C.paraODiaADia(C.index(recs.slice(0, -1)), '2026-09', '2026-09-05').livre - 50000);
  recs.push(lanc({ tipo: 'invest', valor: 50000, data: '2026-09-10', fixoId: auto.id }));
  ix = C.index(recs);
  s = C.sobraDoMes(ix, '2026-09', '2026-09-12');
  assert.equal(s.guardado, 50000);
  assert.equal(s.guardarAVir, 0);
  assert.equal(antes.sobra - s.sobra, 50000, 'once done: saved, same money out');
  assert.ok(!C.aPagarDoMes(ix, '2026-09', '2026-09-12').some(x => x.tipo === 'guardar'));
});

test('a fixed bill marked as coming on the card is not counted apart from the bill', () => {
  const { recs, aluguel } = eu();
  recs.push({ id: 'cc', kind: 'pagto', tipo: 'credito', nome: 'Cartão', fechamento: 26, vencimento: 2 });
  const antes = C.paraODiaADia(C.index(recs), '2026-09', '2026-09-05');
  recs[recs.indexOf(aluguel)] = { ...aluguel, pagoNoCartao: true };
  const depois = C.paraODiaADia(C.index(recs), '2026-09', '2026-09-05');
  assert.equal(depois.livre - antes.livre, 200000, 'rent leaves the fixed bills');
  assert.equal(depois.fixosItens.find(i => i.fixo.id === aluguel.id).noCartao, true);
});

test('reimbursements lower the cost of what they refer to and are never income', () => {
  const { recs, cats } = eu();
  const jantar = lanc({ valor: 20000, data: '2026-09-10', catId: cats.delivery.id, obs: 'Restaurante' });
  const mercado = lanc({ valor: 10000, data: '2026-09-12', catId: cats.mercado.id, obs: 'Mercado' });
  recs.push(jantar, mercado);
  recs.push(rec('renda', { tipo: 'base', valor: 500000, data: '2026-09-05' }));
  recs.push(rec('renda', { tipo: 'reembolso', valor: 15000, data: '2026-10-02', obs: 'namorado', refs: [jantar.id, mercado.id] }));
  recs.push(rec('renda', { tipo: 'reembolso', valor: 3000, data: '2026-09-20', obs: 'mãe', catId: cats.farmacia.id }));
  const ix = C.index(recs);
  const set = C.resumoDoMes(ix, '2026-09', '2026-09-30');
  // split by value: 100 of the dinner, 50 of the market, on the purchases' dates
  assert.equal(set.porCat.get(cats.delivery.id), 10000);
  assert.equal(set.porCat.get(cats.mercado.id), 5000);
  assert.equal(set.porCat.get(cats.farmacia.id), 0, 'category only, on the day it came in: never below zero');
  assert.equal(set.total, 30000 - 15000 - 3000);
  assert.equal(set.renda, 500000, 'never income');
  assert.equal(C.rendasDoMes(ix, '2026-10').reembolso, 15000);
  assert.equal(C.rendasDoMes(ix, '2026-10').base, 0, 'not salary either');
  assert.equal(C.gotinhas(ix, '2026-09-01', '2026-09-30', { minVezes: 1 }).grupos.every(g => g.total > 0), true);
});

test('assinaturas: charges put in the Assinaturas category count right away', () => {
  const ass = rec('cat', { nome: 'Assinaturas', grupo: 'fixo' });
  const spot = rec('fixo', { nome: 'Spotify', catId: ass.id, assinatura: true, valorPrevisto: 0 });
  const recs = [ass, spot,
    lanc({ tipo: 'gasto', valor: 5590, data: '2026-09-12', catId: ass.id, obs: 'NETFLIX.COM' }),
    lanc({ tipo: 'fixa', valor: 2190, data: '2026-09-03', catId: ass.id, fixoId: spot.id, obs: 'Spotify' })];
  const a = C.assinaturas(C.index(recs), '2026-09');
  assert.equal(a.registradas[0].mensal, 2190, 'no expected amount: uses the last payment');
  assert.deepEqual(a.detectadas.map(d => [d.nome, d.valor]), [['NETFLIX.COM', 5590]]);
  assert.equal(a.totalMensal, 7780);
});

test('diárias: every Wednesday, 4 or 5 a month, paid one by one', () => {
  const casa = rec('cat', { nome: 'Ajuda em casa', grupo: 'fixo' });
  const fax = rec('fixo', { nome: 'Faxineira', catId: casa.id, diasSemana: [3], valorVez: 20000 });
  const recs = [casa, fax, rec('base', { mes: '2026-01', valor: 500000 })];
  assert.equal(C.vezesNoMes('2026-09', [3]), 5, 'September 2026 has 5 Wednesdays');
  assert.equal(C.vezesNoMes('2026-10', [3]), 4);
  assert.equal(C.vezesNoMes('2026-09', [1, 3]), 9, 'Mondays and Wednesdays');
  // every other Wednesday, known visit on 2026-09-02: 02, 16, 30 in Sept; 14, 28 in Oct
  assert.deepEqual(C.datasNoMes('2026-09', [3], 2, '2026-09-02'), ['2026-09-02', '2026-09-16', '2026-09-30']);
  assert.deepEqual(C.datasNoMes('2026-10', [3], 2, '2026-09-02'), ['2026-10-14', '2026-10-28']);
  // paid after the month is done: October pays September's 5 Wednesdays, in one go
  const coz = rec('fixo', { nome: 'Cozinheira', catId: casa.id, diasSemana: [3], valorVez: 15000, depois: true, diaVenc: 5 });
  let cz = C.fixosDoMes(C.index([casa, coz]), '2026-10').itens[0];
  assert.deepEqual([cz.ref, cz.vezes, cz.previsto, cz.pago], ['2026-09', 5, 75000, false]);
  cz = C.fixosDoMes(C.index([casa, coz, lanc({ tipo: 'fixa', valor: 75000, data: '2026-10-05', catId: casa.id, fixoId: coz.id })]), '2026-10').itens[0];
  assert.deepEqual([cz.pago, cz.valor], [true, 75000]);
  assert.equal(C.previstoDoFixo(coz, '2026-11'), 60000, 'November pays October: 4 Wednesdays');
  assert.deepEqual(C.datasNoMes('2026-08', [3], 2, '2026-09-02'), ['2026-08-05', '2026-08-19'], 'works before the known date too');
  assert.equal(C.previstoDoFixo({ diasSemana: [5], valorVez: 15000, cada: 2, primeira: '2026-10-09' }, '2026-10'), 30000, 'every other Friday: Oct 9 and 23');
  let f = C.fixosDoMes(C.index(recs), '2026-09').itens[0];
  assert.deepEqual([f.vezes, f.previsto, f.pago, f.valor], [5, 100000, false, 100000]);
  assert.equal(C.fixosDoMes(C.index(recs), '2026-10').itens[0].previsto, 80000);
  recs.push(lanc({ tipo: 'fixa', valor: 20000, data: '2026-09-02', catId: casa.id, fixoId: fax.id }));
  recs.push(lanc({ tipo: 'fixa', valor: 20000, data: '2026-09-09', catId: casa.id, fixoId: fax.id }));
  f = C.fixosDoMes(C.index(recs), '2026-09').itens[0];
  assert.deepEqual([f.pagas, f.pago, f.valor], [2, false, 100000]);
  const s = C.sobraDoMes(C.index(recs), '2026-09', '2026-09-10');
  assert.equal(s.aVir, 60000, '3 diárias still to come');
  assert.equal(s.gastos, 40000);
  const prox = C.proximosMeses(C.index(recs), '2026-10', 3);
  assert.deepEqual(prox.map(x => x.fixos), [80000, 80000, 100000], 'Oct 4, Nov 4, Dec 5 Wednesdays');
});

test('card charges pay subscriptions; the month total and what is left to pay', () => {
  const ass = rec('cat', { nome: 'Assinaturas', grupo: 'fixo' });
  const casa = rec('cat', { nome: 'Moradia', grupo: 'fixo' });
  const card = rec('pagto', { nome: 'Cartão', tipo: 'credito', fechamento: 3, vencimento: 10 });
  const net = rec('fixo', { nome: 'Netflix', catId: ass.id, assinatura: true, valorPrevisto: 5590, diaVenc: 12 });
  const alu = rec('fixo', { nome: 'Aluguel', catId: casa.id, valorPrevisto: 200000, diaVenc: 20 });
  const recs = [ass, casa, card, net, alu, rec('base', { mes: '2026-01', valor: 650000 }),
    lanc({ tipo: 'gasto', valor: 5590, data: '2026-09-12', catId: ass.id, obs: 'NETFLIX.COM', pagto: card.id }),
    lanc({ tipo: 'gasto', valor: 10000, data: '2026-09-05', catId: null, obs: 'Padaria' })];
  const ix = C.index(recs);
  const n = C.fixosDoMes(ix, '2026-10').itens.find(i => i.fixo.id === net.id);
  assert.deepEqual([n.pago, n.noCartao, n.real], [true, true, 5590], 'the card charge paid it, in the month of its bill (October)');
  const nSet = C.fixosDoMes(ix, '2026-09').itens.find(i => i.fixo.id === net.id);
  assert.deepEqual([nSet.pago, nSet.cartao], [false, true], 'in September it is on the card, nothing to pay apart');
  const s = C.sobraDoMes(ix, '2026-09', '2026-09-15');
  assert.equal(s.gastos, 10000, 'the card purchase goes to the October bill');
  assert.equal(s.noCartao, 5590);
  assert.equal(s.aVir, 200000, 'only the rent is still to pay, Netflix is not counted twice');
  assert.equal(s.total, 210000);
  assert.equal(s.sobra, 650000 - 210000);
  const ap = C.aPagarDoMes(ix, '2026-09', '2026-09-15');
  assert.deepEqual(ap.filter(x => x.tipo === 'fixo').map(x => [x.nome, x.valor]), [['Aluguel', 200000]]);
});

test('every-month categories count as recurring costs, once', () => {
  const rajah = rec('cat', { nome: 'Rajah', grupo: 'variavel' });
  const plano = rec('cat', { nome: 'Plano de saúde pet', grupo: 'variavel', pai: rajah.id, recorrente: true });
  const racao = rec('cat', { nome: 'Ração e petiscos', grupo: 'variavel', pai: rajah.id });
  const recs = [rajah, plano, racao, rec('base', { mes: '2026-01', valor: 500000 }),
    lanc({ tipo: 'gasto', valor: 9900, data: '2026-09-08', catId: plano.id, obs: 'PETLOVE SAUDE' }),
    lanc({ tipo: 'gasto', valor: 20000, data: '2026-09-09', catId: racao.id, obs: 'Petz' })];
  const ix = C.index(recs);
  const cob = C.coberturaBase(ix, '2026-09', '2026-09-30');
  assert.equal(cob.mensais, 9900);
  assert.equal(cob.recorrente, 9900, 'the food is not recurring');
  const r = C.resumoDoMes(ix, '2026-09', '2026-09-30');
  assert.deepEqual([r.fixo, r.variavel, r.total], [9900, 20000, 29900], 'counted once, as fixed');
});

test('salary day 28: the money month runs 28 to 27, named after the month it pays', async () => {
  const Dt = await import('../js/core/dates.js');
  Dt.setDiaCiclo(28);
  try {
    assert.equal(Dt.mesDe('2026-09-29'), '2026-10');
    assert.equal(Dt.mesDe('2026-09-27'), '2026-09');
    assert.deepEqual(C.periodoDoMes('2026-10'), { de: '2026-09-28', ate: '2026-10-27', fim: '2026-10-27' });
    const recs = [rec('base', { mes: '2026-09', valor: 650000 }),
      rec('renda', { tipo: 'base', valor: 650000, data: '2026-09-28' }),
      lanc({ tipo: 'gasto', valor: 5000, data: '2026-09-29', catId: null, obs: 'Padaria' }),
      lanc({ tipo: 'gasto', valor: 7000, data: '2026-09-20', catId: null, obs: 'Antes' })];
    const ix = C.index(recs);
    const s = C.sobraDoMes(ix, '2026-10', '2026-09-29');
    assert.deepEqual([s.recebido, s.gastos], [true, 5000], 'October has its salary and only what came after the 28th');
    assert.equal(C.rendasDoMes(ix, '2026-09').base, 0);
    assert.equal(Dt.diaDoMes('2026-10', 30), '2026-09-30');
    assert.equal(Dt.diaDoMes('2026-10', 5), '2026-10-05');
  } finally { Dt.setDiaCiclo(1); }
});

test('diárias paid at the end of the same month: one payment for this month', () => {
  const casa = rec('cat', { nome: 'Moradia', grupo: 'fixo' });
  const fax = rec('fixo', { nome: 'Faxineira', catId: casa.id, diasSemana: [3], valorVez: 20000, fim: true, diaVenc: 29 });
  let i = C.fixosDoMes(C.index([casa, fax]), '2026-09').itens[0];
  assert.deepEqual([i.ref, i.vezes, i.previsto, i.pago], ['2026-09', 5, 100000, false], 'September pays September');
  i = C.fixosDoMes(C.index([casa, fax, lanc({ tipo: 'fixa', valor: 100000, data: '2026-09-29', catId: casa.id, fixoId: fax.id })]), '2026-09').itens[0];
  assert.equal(i.pago, true);
  const ap = C.aPagarDoMes(C.index([casa, fax]), '2026-09', '2026-09-29');
  assert.deepEqual(ap.map(x => [x.valor, x.vence]), [[100000, '2026-09-29']]);
});

test('Left to spend: the card bill paid with this month salary comes out of it', async () => {
  const Dt = await import('../js/core/dates.js');
  Dt.setDiaCiclo(28);
  try {
    const card = rec('pagto', { nome: 'Cartão', tipo: 'credito', fechamento: 25, vencimento: 5 });
    const recs = [card, rec('base', { mes: '2026-09', valor: 650000 }),
      rec('renda', { tipo: 'base', valor: 650000, data: '2026-09-28' }),
      // September purchases, in the bill due 05/10
      lanc({ tipo: 'gasto', valor: 300000, data: '2026-09-10', catId: null, obs: 'Compras', pagto: card.id }),
      rec('pagfat', { pagto: card.id, vence: '2026-10-05', valor: 300000, data: '2026-09-29' }),
      lanc({ tipo: 'gasto', valor: 4000, data: '2026-09-29', catId: null, obs: 'Padaria' }),
      lanc({ tipo: 'gasto', valor: 9000, data: '2026-09-29', catId: null, obs: 'Loja', pagto: card.id })];
    const s = C.sobraDoMes(C.index(recs), '2026-10', '2026-09-29');
    assert.deepEqual([s.faturasPagas, s.faturasAPagar, s.noCartao], [300000, 0, 9000]);
    assert.equal(s.total, 304000, 'bill paid + padaria; the new card purchase is for the next bill');
    assert.equal(s.sobra, 650000 - 304000);
  } finally { Dt.setDiaCiclo(1); }
});

test('a found subscription: saved with its bill text, cancelled, or not one', () => {
  const ass = rec('cat', { nome: 'Assinaturas', grupo: 'fixo' });
  const card = rec('pagto', { nome: 'Cartão', tipo: 'credito', fechamento: 3, vencimento: 10 });
  const cobr = lanc({ tipo: 'gasto', valor: 11681, data: '2026-09-15', catId: ass.id, obs: 'ANTHROPIC CLAUDE SUBSA', pagto: card.id });
  const base = [ass, card, cobr, lanc({ tipo: 'gasto', valor: 5780, data: '2026-09-15', catId: ass.id, obs: 'NETFLIX ENTRETENIMENTOB', pagto: card.id })];
  assert.equal(C.assinaturas(C.index(base), '2026-09').detectadas.length, 2);
  // saved as "Claude": a different name, still linked to the charge by its bill text
  const claude = rec('fixo', { nome: 'Claude', catId: ass.id, assinatura: true, valorPrevisto: 11681, diaVenc: 15, desde: '2026-09', cobranca: 'anthropic claude' });
  let ix = C.index([...base, claude]);
  const a = C.assinaturas(ix, '2026-09');
  assert.deepEqual(a.detectadas.map(d => d.nome), ['NETFLIX ENTRETENIMENTOB'], 'no longer listed as found');
  assert.deepEqual(a.registradas.map(r => r.fixo.nome), ['Claude']);
  const i = C.fixosDoMes(ix, '2026-10').itens[0];
  assert.deepEqual([i.pago, i.noCartao], [true, true], 'the card charge paid it in the bill month, no double count');
  // "não é assinatura"
  assert.equal(C.assinaturas(C.index(base), '2026-09', ['netflix entretenimentob']).detectadas.length, 1);
  // cancelled: known, but not active from now on
  ix = C.index([...base, { ...claude, desde: '2026-08', ate: '2026-08' }]);
  assert.deepEqual([C.assinaturas(ix, '2026-09').registradas.length, C.assinaturas(ix, '2026-09').detectadas.length], [0, 1]);
});

test('a subscription on the card is never in To pay; a hand-marked payment is a duplicate', () => {
  const ass = rec('cat', { nome: 'Assinaturas', grupo: 'fixo' });
  const card = rec('pagto', { nome: 'Cartão', tipo: 'credito', fechamento: 3, vencimento: 10 });
  const claude = rec('fixo', { nome: 'Claude', catId: ass.id, assinatura: true, valorPrevisto: 11681, diaVenc: 15, desde: '2026-09', cobranca: 'anthropic claude' });
  const recs = [ass, card, claude, rec('base', { mes: '2026-01', valor: 650000 })];
  let ix = C.index(recs);
  const i = C.fixosDoMes(ix, '2026-10').itens[0];
  assert.deepEqual([i.cartao, i.pago], [true, false]);
  assert.equal(C.aPagarDoMes(ix, '2026-10', '2026-10-02').length, 0, 'not in To pay');
  assert.equal(C.sobraDoMes(ix, '2026-10', '2026-10-02').aVir, 0, 'not still to pay: the bill pays it');
  // marked Paid by hand (no card): that is the duplicate to remove
  const dup = lanc({ tipo: 'fixa', valor: 11681, data: '2026-10-02', catId: ass.id, fixoId: claude.id, obs: 'Claude' });
  ix = C.index([...recs, dup]);
  assert.deepEqual(C.pagamentosRepetidos(ix, '2026-10').map(l => l.id), [dup.id]);
  // a plain bill paid by Pix is not a duplicate
  const aluguel = rec('fixo', { nome: 'Aluguel', catId: ass.id, valorPrevisto: 200000, diaVenc: 5, desde: '2026-09' });
  ix = C.index([...recs, aluguel, lanc({ tipo: 'fixa', valor: 200000, data: '2026-10-02', catId: ass.id, fixoId: aluguel.id })]);
  assert.equal(C.pagamentosRepetidos(ix, '2026-10').length, 0);
});

test('a bill that varies: expected is the average of the last 3 months paid', () => {
  const casa = rec('cat', { nome: 'Contas da casa', grupo: 'fixo' });
  const luz = rec('fixo', { nome: 'Luz', catId: casa.id, valorPrevisto: 20000, diaVenc: 10, varia: true, desde: '2026-05' });
  const pg = (valor, data) => lanc({ tipo: 'fixa', valor, data, catId: casa.id, fixoId: luz.id });
  let ix = C.index([casa, luz]);
  assert.equal(C.fixosDoMes(ix, '2026-06').itens[0].previsto, 20000, 'typed value until there are payments');
  ix = C.index([casa, luz, pg(18000, '2026-06-10'), pg(24000, '2026-07-10'), pg(21000, '2026-08-10'), pg(30000, '2026-09-10')]);
  const i = C.fixosDoMes(ix, '2026-10').itens[0];
  assert.deepEqual([i.previsto, i.varia, i.pago], [25000, true, false], '(24000 + 21000 + 30000) / 3');
  assert.equal(C.aPagarDoMes(ix, '2026-10', '2026-10-02')[0].valor, 25000);
  assert.equal(C.fixosDoMes(ix, '2026-09').itens[0].real, 30000, 'the real amount when paid');
});

test('a bill typed by hand matches the card text even with glued words', () => {
  const ass = rec('cat', { nome: 'Academia e aulas', grupo: 'fixo' });
  const card = rec('pagto', { nome: 'Cartão', tipo: 'credito', fechamento: 26, vencimento: 5 });
  const wh = rec('fixo', { nome: 'Wellhub', catId: ass.id, assinatura: true, valorPrevisto: 9990, diaVenc: 15, desde: '2026-09' });
  const luz = rec('fixo', { nome: 'Luz', catId: ass.id, valorPrevisto: 20000, diaVenc: 10, desde: '2026-09' });
  const ix = C.index([ass, card, wh, luz,
    lanc({ tipo: 'gasto', valor: 9990, data: '2026-09-15', catId: ass.id, obs: 'WellhubSao PauloBRA', pagto: card.id }),
    lanc({ tipo: 'gasto', valor: 3000, data: '2026-09-16', catId: ass.id, obs: 'Luzia Doces', pagto: card.id })]);
  const it = C.fixosDoMes(ix, '2026-10').itens;
  assert.deepEqual([it[0].pago, it[0].cartao], [true, true], 'Wellhub found on the card, in the month its bill is paid');
  assert.deepEqual([it[1].pago, it[1].cartao], [false, false], 'short names never match by prefix (Luz is not Luzia)');
});

test('card purchases count in the month their bill is paid', async () => {
  const Dt = await import('../js/core/dates.js');
  Dt.setDiaCiclo(28);
  try {
    const cat = rec('cat', { nome: 'Lazer', grupo: 'variavel' });
    const card = rec('pagto', { nome: 'Cartão', tipo: 'credito', fechamento: 26, vencimento: 5 });
    const recs = [cat, card,
      lanc({ tipo: 'gasto', valor: 1000, data: '2026-09-10', catId: cat.id, obs: 'Cinema', pagto: card.id }),   // bill 05/10: October
      lanc({ tipo: 'gasto', valor: 2000, data: '2026-09-27', catId: cat.id, obs: 'Show', pagto: card.id }),     // bill 05/11: November
      lanc({ tipo: 'gasto', valor: 500, data: '2026-09-20', catId: cat.id, obs: 'Pipoca' })];                  // Pix: September
    const ix = C.index(recs);
    const out = C.periodoDoMes('2026-10');
    const itens = C.gastosEntre(ix, out.de, out.fim);
    assert.deepEqual(itens.map(i => [i.obs, i.compra]), [['Cinema', '2026-09-10']], 'only the purchase in the October bill');
    assert.equal(C.resumoDoMes(ix, '2026-09', '2026-10-30').total, 500, 'September keeps only the Pix');
    assert.equal(C.resumoDoMes(ix, '2026-11', '2026-11-30').total, 2000);
    assert.equal(C.mesDoGasto(ix, recs[3]), '2026-11');
  } finally { Dt.setDiaCiclo(1); }
});

test('a charge in a fixed category is a fixed cost, even without a bill registered', () => {
  const ac = rec('cat', { nome: 'Academia e aulas', grupo: 'fixo' });
  const lz = rec('cat', { nome: 'Lazer', grupo: 'variavel' });
  const wh = lanc({ tipo: 'gasto', valor: 9990, data: '2026-09-15', catId: ac.id, obs: 'WellhubSao PauloBRA' });
  const ix = C.index([ac, lz, wh, rec('base', { mes: '2026-01', valor: 650000 }), lanc({ tipo: 'gasto', valor: 3000, data: '2026-09-16', catId: lz.id, obs: 'Cinema' })]);
  const fx = C.fixosDoMes(ix, '2026-09');
  assert.deepEqual(fx.avulsos.map(l => l.id), [wh.id]);
  assert.equal(fx.total, 9990);
  assert.equal(C.coberturaBase(ix, '2026-09', '2026-09-30').recorrente, 9990, 'counted once in recurring costs');
  // once turned into a bill, the charge pays it and is no longer loose
  const fixo = rec('fixo', { nome: 'Wellhubsao Paulobra', catId: ac.id, valorPrevisto: 9990, diaVenc: 15, desde: '2026-09', cobranca: 'wellhubsao paulobra' });
  const fx2 = C.fixosDoMes(C.index([ac, lz, wh, fixo]), '2026-09');
  assert.deepEqual([fx2.avulsos.length, fx2.itens[0].pago, fx2.total], [0, true, 9990]);
});

test('a cost paid with the emergency fund: a real cost, out of the fund, never out of the salary', () => {
  const carro = rec('cat', { nome: 'Consertos', grupo: 'variavel' });
  const reserva = rec('meta', { nome: 'Reserva de emergência', alvo: 2000000 });
  const card = rec('pagto', { nome: 'Cartão', tipo: 'credito', fechamento: 26, vencimento: 5 });
  const base = [carro, reserva, card, rec('base', { mes: '2026-01', valor: 650000 }),
    lanc({ tipo: 'aporte', valor: 1000000, data: '2026-10-01', metaId: reserva.id, inicial: true })];
  // the starting balance was saved before: it never comes out of this month's salary
  let s = C.sobraDoMes(C.index(base), '2026-10', '2026-10-09');
  assert.deepEqual([s.guardado, s.sobra], [0, 650000]);
  // paid by Pix from the fund
  const pix = lanc({ tipo: 'gasto', valor: 250000, data: '2026-10-05', catId: carro.id, obs: 'Mecânico', daMeta: reserva.id });
  let ix = C.index([...base, pix]);
  s = C.sobraDoMes(ix, '2026-10', '2026-10-09');
  assert.deepEqual([s.gastos, s.sobra, s.daReserva], [0, 650000, 250000]);
  assert.equal(C.resumoDoMes(ix, '2026-10', '2026-10-09').total, 250000, 'still a real cost in the month');
  const p = C.metaProgresso(ix, reserva, '2026-10');
  assert.deepEqual([p.guardado, p.usado], [750000, 250000]);
  // on the card: the part of the bill it covers does not come out of the salary either
  const peca = lanc({ tipo: 'gasto', valor: 80000, data: '2026-09-20', catId: carro.id, obs: 'Peça', pagto: card.id, daMeta: reserva.id });
  const outra = lanc({ tipo: 'gasto', valor: 20000, data: '2026-09-21', catId: carro.id, obs: 'Lanche', pagto: card.id });
  ix = C.index([...base, peca, outra]);
  s = C.sobraDoMes(ix, '2026-10', '2026-10-01');
  assert.equal(s.faturasAPagar, 20000, 'bill of 05/10: R$ 1.000, R$ 800 from the fund');
});

test('card ceiling: next bill so far = purchases + installments + recurring still to come', () => {
  const ac = rec('cat', { nome: 'Academia e aulas', grupo: 'fixo' });
  const del = rec('cat', { nome: 'Delivery', grupo: 'variavel', extra: true });
  const mer = rec('cat', { nome: 'Mercado', grupo: 'variavel' });
  const card = rec('pagto', { nome: 'Cartão', tipo: 'credito', fechamento: 26, vencimento: 5 });
  const wh = rec('fixo', { nome: 'Wellhub', catId: ac.id, valorPrevisto: 9990, diaVenc: 15, desde: '2026-09', cobranca: 'wellhub' });
  const recs = [ac, del, mer, card, wh,
    rec('parc', { valorTotal: 60000, n: 3, data: '2026-09-28', catId: mer.id, pagto: card.id, obs: 'Fogão' }),   // 200/mês, first in the 05/11 bill
    lanc({ tipo: 'gasto', valor: 4000, data: '2026-10-03', catId: del.id, obs: 'iFood', pagto: card.id }),
    lanc({ tipo: 'gasto', valor: 30000, data: '2026-10-08', catId: mer.id, obs: 'Mercado', pagto: card.id })];
  const ix = C.index(recs);
  const t = C.tetoDoCartao(ix, '2026-10-09', 150000);
  // open bill closes 26/10, due 05/11: iFood + Mercado + 1st installment + Wellhub not charged yet
  assert.deepEqual([t.vence, t.compras, t.parcelas, t.recorrentes, t.total], ['2026-11-05', 34000, 20000, 9990, 63990]);
  assert.deepEqual([t.livre, t.alerta], [150000 - 63990, null]);
  assert.equal(C.tetoDoCartao(ix, '2026-10-09', 70000).alerta, 'perto');
  assert.equal(C.tetoDoCartao(ix, '2026-10-09', 60000).alerta, 'passou');
  // the bills after it: installments + recurring before any new purchase
  const fut = C.faturasComprometidas(ix, '2026-10-09', 2);
  assert.deepEqual(fut.map(f => [f.mes, f.parcelas, f.recorrentes]), [['2026-12', 20000, 9990], ['2027-01', 20000, 9990]]);
  // suggestion from the diagnosis: extras 15% lower, per 30 days, up to R$ 10
  assert.equal(C.sugerirTeto(ix, '2026-10-01', '2026-10-30'), 54000, 'iFood 40*0.85=34 + Mercado 300 + installment 200 = 534 -> R$ 540');
});

test('budget: by purchase date, with the month pace; essentials are never cut', () => {
  const merc = rec('cat', { nome: 'Mercado', grupo: 'variavel' });
  const del = rec('cat', { nome: 'Delivery', grupo: 'variavel', extra: true });
  const card = rec('pagto', { nome: 'Cartão', tipo: 'credito', fechamento: 26, vencimento: 5 });
  const base = [merc, del, card, rec('base', { mes: '2026-01', valor: 650000 })];
  // diagnosis in September: card purchases count by their own date
  const diag = [...base,
    lanc({ tipo: 'gasto', valor: 100000, data: '2026-09-10', catId: merc.id, obs: 'Mercado', pagto: card.id }),
    lanc({ tipo: 'gasto', valor: 40000, data: '2026-09-12', catId: del.id, obs: 'iFood', pagto: card.id })];
  const s = C.sugerirOrcamento(C.index(diag), '2026-09-01', '2026-09-30', '2026-10');
  const by = Object.fromEntries(s.rows.map(r => [r.cat.nome, [r.real, r.sugestao, r.essencial]]));
  assert.deepEqual(by.Mercado, [100000, 100000, true], 'essential: what it really costs');
  assert.deepEqual(by.Delivery, [40000, 34000, false], 'choice: 15% less');
  // October budget, on the 10th (pace 10/31)
  const plano = rec('plano', { mes: '2026-10', limites: { [merc.id]: 100000, [del.id]: 31000 } });
  const ix = C.index([...base, plano,
    lanc({ tipo: 'gasto', valor: 50000, data: '2026-10-05', catId: merc.id, obs: 'Mercado', pagto: card.id }),
    lanc({ tipo: 'gasto', valor: 20000, data: '2026-10-08', catId: del.id, obs: 'iFood', pagto: card.id })]);
  const o = C.orcamentoDoMes(ix, '2026-10', '2026-10-10');
  const r = Object.fromEntries(o.rows.map(x => [x.cat.nome, x]));
  assert.deepEqual([o.passados, o.dias], [10, 31]);
  assert.deepEqual([r.Delivery.esperado, r.Delivery.estado], [10000, 'atencao'], 'R$ 200 by day 10, more than the R$ 100 pace');
  assert.equal(r.Mercado.estado, 'ok', 'essentials are not judged by pace');
  assert.deepEqual([o.essenciais.gasto, o.escolhas.gasto], [50000, 20000]);
  assert.deepEqual([o.serie.length, o.serie[4].acum, o.serie[9].acum], [10, 50000, 70000]);
});

test('a one-off cost (car repair) stays out of the suggestion and the budget control', () => {
  const cons = rec('cat', { nome: 'Consertos', grupo: 'variavel' });
  const merc = rec('cat', { nome: 'Mercado', grupo: 'variavel' });
  const recs = [cons, merc,
    lanc({ tipo: 'gasto', valor: 95000, data: '2026-09-10', catId: cons.id, obs: 'Mecânico', pontual: true }),
    lanc({ tipo: 'gasto', valor: 100000, data: '2026-09-12', catId: merc.id, obs: 'Mercado' })];
  const s = C.sugerirOrcamento(C.index(recs), '2026-09-01', '2026-09-30', '2026-10');
  assert.deepEqual(s.rows.map(r => r.cat.nome), ['Mercado']);
  const plano = rec('plano', { mes: '2026-10', limites: { [merc.id]: 100000 } });
  const ix = C.index([cons, merc, plano,
    lanc({ tipo: 'gasto', valor: 30000, data: '2026-10-05', catId: cons.id, obs: 'Pneu', pontual: true }),
    lanc({ tipo: 'gasto', valor: 20000, data: '2026-10-06', catId: merc.id, obs: 'Mercado' })]);
  const o = C.orcamentoDoMes(ix, '2026-10', '2026-10-10');
  assert.deepEqual([o.gasto, o.semLimite, o.pontuais], [20000, 0, 30000]);
  assert.equal(C.resumoDoMes(ix, '2026-10', '2026-10-10').total, 50000, 'still real spending');
});

test('reimbursements never make a category negative; a card one follows its bill month', () => {
  const lz = rec('cat', { nome: 'Lazer', grupo: 'variavel', extra: true });
  const card = rec('pagto', { nome: 'Cartão', tipo: 'credito', fechamento: 26, vencimento: 5 });
  const bar = lanc({ tipo: 'gasto', valor: 30000, data: '2026-09-20', catId: lz.id, obs: 'Bar', pagto: card.id }); // bill 05/10: October
  const plano = rec('plano', { mes: '2026-10', limites: { [lz.id]: 20000 } });
  const recs = [lz, card, plano, bar,
    // friends paid back their part of the bar: linked to it
    rec('renda', { tipo: 'reembolso', valor: 20000, data: '2026-10-02', refs: [bar.id] }),
    // and someone paid back an older outing, not linked, in a month with little Lazer
    rec('renda', { tipo: 'reembolso', valor: 9000, data: '2026-10-03', catId: lz.id }),
    lanc({ tipo: 'gasto', valor: 3000, data: '2026-10-10', catId: lz.id, obs: 'Cinema' })];
  const ix = C.index(recs);
  // bill view: the bar (300) and its reimbursement (-200) both in October
  const out = C.periodoDoMes('2026-10');
  assert.equal(C.resumoEntre(ix, out.de, out.fim).porCat.get(lz.id), 30000 - 20000 - 9000 + 3000);
  assert.equal(C.resumoEntre(ix, '2026-09-01', '2026-09-30').porCat.get(lz.id) ?? 0, 0, 'September is not negative');
  // budget (purchase dates): October has the cinema (30) minus 90 paid back: zero, not -60
  const o = C.orcamentoDoMes(ix, '2026-10', '2026-10-20');
  assert.equal(o.rows[0].gasto, 0);
});
