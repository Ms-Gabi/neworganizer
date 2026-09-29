import { test } from 'node:test';
import assert from 'node:assert/strict';

// data.js touches IndexedDB only when called, so importing it in node is safe.
const { validRec, APP_ID } = await import('../js/data.js');

test('validRec accepts normal records and rejects injected ones', () => {
  assert.equal(validRec({ id: 'abc123', kind: 'lanc', tipo: 'gasto', valor: 1250, data: '2026-09-25', catId: 'x1', obs: 'iFood' }), true);
  assert.equal(validRec({ id: '"><img src=x onerror=alert(1)>', kind: 'lanc' }), false);
  assert.equal(validRec({ id: 'a', kind: 'lanc', catId: '" onclick="x' }), false);
  assert.equal(validRec({ id: 'a', kind: 'lanc', valor: '10' }), false);
  assert.equal(validRec({ id: 'a', kind: 'lanc', valor: 10.5 }), false);
  assert.equal(validRec({ id: 'a', kind: 'fixo', diaVenc: '5<b>' }), false);
  assert.equal(validRec({ id: 'a', kind: 'fixo', assinatura: 'sim' }), false);
  assert.equal(validRec({ id: 'a', kind: 'lanc', data: '25/09/2026' }), false);
  assert.equal(validRec({ id: 'a', kind: 'plano', mes: '2026-09', limites: { x: 1000 } }), true);
  assert.equal(validRec({ id: 'a', kind: 'plano', mes: '2026-09', limites: { x: -1 } }), false);
  assert.equal(validRec({ id: 'a', kind: 'evil' }), false);
  assert.equal(validRec({ id: 'a', kind: 'acerto' }), false, 'couple records are gone');
});

test('own app id, never the couple app', () => {
  assert.equal(APP_ID, 'gf-organizer');
});

test('diária fields: every 1 or 2 weeks, a real date', () => {
  const f = { id: 'f1', kind: 'fixo', nome: 'Faxineira', diasSemana: [3], valorVez: 20000 };
  assert.equal(validRec({ ...f, cada: 2, primeira: '2026-09-02' }), true);
  assert.equal(validRec({ ...f, cada: 3 }), false);
  assert.equal(validRec({ ...f, primeira: '02/09/2026' }), false);
});
