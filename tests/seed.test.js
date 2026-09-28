import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaultCats } from '../js/seed.js';
import * as C from '../js/core/calc.js';
const { validRec } = await import('../js/data.js');

test('default categories: Alimentação and Transporte with their subcategories', () => {
  let n = 0;
  const cats = defaultCats(() => `c${++n}`);
  assert.ok(cats.every(validRec));
  const ix = C.index(cats);
  const cm = C.catMap(ix);
  const filhos = (nome) => cats.filter(c => c.pai === cats.find(x => x.nome === nome).id).map(c => c.nome);
  assert.deepEqual(filhos('Alimentação'), ['Delivery', 'Mercado', 'Mercadinhos', 'Restaurantes']);
  assert.deepEqual(filhos('Transporte'), ['Combustível', 'Transporte público', 'Carros de aplicativo']);
  assert.equal(cats.find(c => c.nome === 'Mercadinhos').extra, true, 'mercadinhos count as extra');
  const escolha = C.escolhiveis(ix, 'variavel').map(c => c.nome);
  assert.ok(!escolha.includes('Alimentação') && !escolha.includes('Transporte'), 'groups are not picked directly');
  assert.ok(escolha.includes('Mercadinhos') && escolha.includes('Café e lanches'));
  assert.equal(C.nomeCat(cm, cats.find(c => c.nome === 'Delivery').id), 'Alimentação › Delivery');
});
