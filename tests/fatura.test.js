import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lerFatura, separarLinhas, sugerirCategoria, planoDaParcela, jaLancado, mascarar, semBanco } from '../js/core/fatura.js';

test('Nubank style: "12 SET  place  R$ value", installments, refunds, payments', () => {
  const linhas = [
    'Nu Pagamentos S.A. Fatura',
    'Vencimento: 05 OUT 2026',
    'Total a pagar R$ 1.304,40',
    '14 AGO Pagamento recebido - R$ 900,00',
    '02 SET Uber *Trip R$ 23,90',
    '03 SET Ifood *Ifood 12345678 R$ 58,50',
    '05 SET Notebook Loja - Parcela 3/10 R$ 380,00',
    '10 SET Estorno Loja X -R$ 50,00',
    '11 SET Smart Fit R$ 119,90',
    '20 SET IOF de compra internacional R$ 2,10',
    '21 SET Mercado Livre R$ 770,00',
    'Limite total R$ 5.000,00',
    'Algo estranho 12,00',
  ];
  const r = lerFatura(linhas, { ref: '2026-10' });
  assert.deepEqual(r.estilos, ['dd mês']);
  assert.equal(r.vencimento, '2026-10-05');
  assert.equal(r.total, 130440);
  assert.equal(r.pagamentos.length, 1);
  assert.deepEqual(r.itens.map(i => [i.data, i.desc, i.valor]), [
    ['2026-09-02', 'Uber Trip', 2390],
    ['2026-09-03', 'Ifood Ifood', 5850],
    ['2026-09-05', 'Notebook Loja', 38000],
    ['2026-09-10', 'Estorno Loja X', -5000],
    ['2026-09-11', 'Smart Fit', 11990],
    ['2026-09-20', 'IOF de compra internacional', 210],
    ['2026-09-21', 'Mercado Livre', 77000],
  ]);
  assert.deepEqual(r.itens[2].parcela, { i: 3, n: 10 });
  assert.equal(r.diferenca, 0, 'all read, the sum matches the bill total');
  assert.deepEqual(r.naoEntendidas, ['Algo estranho 12,00']);
});

test('Itaú style: "dd/mm  PLACE  03/10  value", previous year when the month is after the due month', () => {
  const r = lerFatura([
    'Itaú Unibanco - fatura com vencimento em 10/01/2027',
    '28/12 FARMACIA PACHECO 45,90',
    '02/01 MAGAZINE LUIZA 02/05 199,90',
    '05/01/2027 CAFETERIA DO CENTRO 12,50',
    'Total desta fatura 258,30',
  ], { ref: '2027-01' });
  assert.deepEqual(r.estilos.sort(), ['dd/mm', 'dd/mm/aaaa']);
  assert.deepEqual(r.itens.map(i => [i.data, i.valor, i.parcela]), [
    ['2026-12-28', 4590, null],
    ['2027-01-02', 19990, { i: 2, n: 5 }],
    ['2027-01-05', 1250, null],
  ]);
  assert.equal(r.diferenca, 0);
});

test('two purchases on one text line (two-column PDFs) are split', () => {
  assert.deepEqual(separarLinhas(['02/09 UBER 23,90 03/09 IFOOD 58,50']), ['02/09 UBER 23,90', '03/09 IFOOD 58,50']);
  const r = lerFatura(['02/09 UBER 23,90   03/09 IFOOD 58,50'], { ref: '2026-10' });
  assert.equal(r.itens.length, 2);
});

test('the report never shows long numbers', () => {
  assert.equal(mascarar('Cartão 5502 1234 5678 9012 total'), 'Cartão #### #### #### #### total');
  assert.equal(mascarar('CPF 123.456.789-00'), 'CPF ###.###.###-##');
  assert.equal(mascarar('Uber 23,90'), 'Uber 23,90');
  assert.equal(mascarar('02/09 TV 1.234,56'), '02/09 TV 1.234,56');
  assert.equal(semBanco('Nu Pagamentos S.A. 12,00'), '[banco] S.A. 12,00');
  assert.equal(semBanco('Itaú Unibanco'), '[banco]');
});

test('categories: my past choice first, then a rule', () => {
  const cats = [{ id: 'd', nome: 'Delivery' }, { id: 't', nome: 'Carros de aplicativo' }, { id: 'r', nome: 'Restaurantes' },
    { id: 'm', nome: 'Mercado' }, { id: 'mm', nome: 'Mercadinhos' }, { id: 'c', nome: 'Combustível' }, { id: 'p', nome: 'Transporte público' }];
  assert.equal(sugerirCategoria('IFOOD *IFOOD', new Map(), cats).catId, 'd');
  assert.equal(sugerirCategoria('Uber Trip', new Map(), cats).catId, 't');
  assert.equal(sugerirCategoria('Uber Trip', new Map([['uber trip', 'r']]), cats).catId, 'r');
  assert.deepEqual(sugerirCategoria('IOF compra', new Map(), cats), { catId: null, por: 'regra', nome: 'Juros e tarifas' });
  assert.equal(sugerirCategoria('Loja qualquer', new Map(), cats).catId, null);
  assert.equal(sugerirCategoria('Posto Shell', new Map(), cats).catId, 'c');
  assert.equal(sugerirCategoria('Riocard recarga', new Map(), cats).catId, 'p');
  assert.equal(sugerirCategoria('Carrefour Express', new Map(), cats).catId, 'mm', 'express stores are mercadinhos');
  assert.equal(sugerirCategoria('Carrefour Hiper', new Map(), cats).catId, 'm');
  assert.equal(sugerirCategoria('Minimercado da esquina', new Map(), cats).catId, 'mm');
});

test('installment 3 of 10 on a bill: the plan started 2 bills before', () => {
  const p = planoDaParcela({ valor: 38000, parcela: { i: 3, n: 10 } }, '2026-09-25');
  assert.deepEqual(p, { valorTotal: 380000, n: 10, jaPagas: 2, data: '2026-07-25' });
  assert.equal(jaLancado({ valor: 2390, data: '2026-09-02' }, [{ valor: 2390, data: '2026-09-04' }]), true);
  assert.equal(jaLancado({ valor: 2390, data: '2026-09-02' }, [{ valor: 2390, data: '2026-09-09' }]), false);
});
