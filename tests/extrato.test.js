import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lerExtrato, conferir } from '../js/core/extrato.js';

test('reads a statement with dd/mm lines, signs and a balance column', () => {
  const linhas = [
    'Extrato conta corrente  agência 1234 conta 56789-0',
    '28/10  SALDO ANTERIOR                     1.234,56',
    '28/10  PIX RECEBIDO EMPRESA X     9.776,44   11.011,00',
    '29/10  PIX ENVIADO JOANA 123456789      -38,00   10.973,00',
    '29/10  COMPRA CARTAO DEBITO PADARIA     22,50-   10.950,50',
    '30/10  PAGTO FATURA CARTAO          -4.017,92    6.932,58',
  ];
  const m = lerExtrato(linhas, { ano: 2026 });
  assert.equal(m.length, 4, 'balances skipped');
  assert.deepEqual(m.map(x => [x.data, x.valor, x.saida]), [
    ['2026-10-28', 977644, false], ['2026-10-29', 3800, true], ['2026-10-29', 2250, true], ['2026-10-30', 401792, true],
  ]);
  assert.ok(!/123456789/.test(m[1].desc), 'long numbers masked');
});

test('reads a statement grouped under day headers, without signs', () => {
  const linhas = [
    '29 OUT 2026   Total de saídas   60,50',
    'Transferência enviada pelo Pix   Joana   38,00',
    'Compra no débito   Padaria   22,50',
    '30 OUT 2026',
    'Transferência recebida   Reembolso   522,00',
  ];
  const m = lerExtrato(linhas, { ano: 2026 });
  assert.deepEqual(m.map(x => [x.data, x.valor, x.saida]), [['2026-10-29', 3800, true], ['2026-10-29', 2250, true], ['2026-10-30', 52200, false]]);
});

test('compares by amount within 3 days, both ways', () => {
  const banco = [{ data: '2026-10-29', valor: 3800, saida: true, desc: 'pix' }, { data: '2026-10-29', valor: 4500, saida: true, desc: 'pix' }];
  const app = [{ id: 'a', data: '2026-10-28', valor: 3800, saida: true }, { id: 'b', data: '2026-10-29', valor: 1000, saida: true }];
  const r = conferir(banco, app);
  assert.equal(r.batem, 1);
  assert.deepEqual(r.faltam.map(x => x.valor), [4500]);
  assert.deepEqual(r.soNoApp.map(x => x.id), ['b']);
});
