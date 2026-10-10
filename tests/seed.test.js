import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaultCats, planoGrupos } from '../js/seed.js';
import * as C from '../js/core/calc.js';
const { validRec } = await import('../js/data.js');

const filhosDe = (cats, nome) => { const g = cats.find(x => x.nome === nome && !x.pai); return cats.filter(c => c.pai === g.id).map(c => c.nome).sort((a, b) => a.localeCompare(b, 'pt-BR')); };

test('default categories: the groups with their subcategories', () => {
  let n = 0;
  const cats = defaultCats(() => `c${++n}`);
  assert.ok(cats.every(validRec));
  assert.deepEqual(filhosDe(cats, 'Alimentação'), ['Café e lanches', 'Delivery', 'Restaurantes']);
  assert.deepEqual(filhosDe(cats, 'Supermercado'), ['Mercadinhos', 'Mercado']);
  assert.deepEqual(filhosDe(cats, 'Transporte'), ['Carros de aplicativo', 'Combustível', 'Estacionamento e pedágio', 'Transporte público']);
  assert.deepEqual(filhosDe(cats, 'Saúde e farmácia'), ['Emergências', 'Lentes de contato', 'Medicação contínua']);
  assert.deepEqual(filhosDe(cats, 'Casa'), ['Consertos e reformas', 'Eletrodomésticos', 'Móveis e decoração', 'Utensílios e enxoval']);
  assert.deepEqual(filhosDe(cats, 'Rajah'), ['Acessórios e brinquedos', 'Banho e tosa', 'Plano de saúde pet', 'Ração e petiscos', 'Veterinário e remédios']);
  assert.deepEqual(filhosDe(cats, 'Cartão e banco'), ['Anuidade', 'Juros e IOF', 'Seguros do cartão']);
  assert.equal(cats.find(c => c.nome === 'Mercadinhos').extra, true);
  assert.equal(cats.find(c => c.nome === 'Seguros do cartão').recorrente, true);
  assert.equal(cats.find(c => c.nome === 'Veterinário e remédios').extra, false, 'the vet is never an extra');
  assert.deepEqual(planoGrupos(cats, () => 'x'), [], 'nothing to migrate on a fresh setup');
});

test('A to Z everywhere, ignoring accents', () => {
  let n = 0;
  const ix = C.index(defaultCats(() => `c${++n}`));
  const nomes = C.escolhiveis(ix, 'variavel').map(c => c.nome);
  const ordenado = [...nomes].sort((a, b) => a.localeCompare(b, 'pt-BR', { sensitivity: 'base' }));
  assert.deepEqual(nomes, ordenado);
  assert.ok(nomes.indexOf('Eletrodomésticos') < nomes.indexOf('Emergências'), 'Eletro before Emerg');
  assert.ok(!nomes.includes('Supermercado') && !nomes.includes('Rajah'), 'groups are not picked directly');
  const lista = C.catsOf(ix, 'variavel');
  const grupos = lista.filter(c => !c.pai).map(c => c.nome);
  assert.deepEqual(grupos, [...grupos].sort((a, b) => a.localeCompare(b, 'pt-BR', { sensitivity: 'base' })));
  assert.equal(lista[lista.findIndex(c => c.nome === 'Rajah') + 1].nome, 'Acessórios e brinquedos', 'subcategories right after their group');
});

test('categories from the previous version are reorganized without losing anything', () => {
  // what the phone had in 0.6: Mercado and Mercadinhos in Alimentação, Café
  // alone, Saúde e farmácia and Casa as plain categories, "Juros e tarifas"
  // created by the PDF import
  const old = [
    { id: 'al', kind: 'cat', nome: 'Alimentação', grupo: 'variavel' },
    { id: 'me', kind: 'cat', nome: 'Mercado', grupo: 'variavel', pai: 'al' },
    { id: 'mm', kind: 'cat', nome: 'Mercadinhos', grupo: 'variavel', pai: 'al', extra: true },
    { id: 'de', kind: 'cat', nome: 'Delivery', grupo: 'variavel', pai: 'al', extra: true },
    { id: 'ca', kind: 'cat', nome: 'Café e lanches', grupo: 'variavel', extra: true },
    { id: 'sa', kind: 'cat', nome: 'Saúde e farmácia', grupo: 'variavel' },
    { id: 'cs', kind: 'cat', nome: 'Casa', grupo: 'variavel' },
    { id: 'jt', kind: 'cat', nome: 'Juros e tarifas', grupo: 'variavel' },
  ];
  let n = 0;
  const mudou = planoGrupos(old, () => `n${++n}`);
  const depois = new Map(old.map(c => [c.id, c]));
  for (const c of mudou) depois.set(c.id, c);
  const all = [...depois.values()];
  const grupo = (nome) => all.find(c => c.nome === nome && !c.pai).id;
  assert.equal(depois.get('me').pai, grupo('Supermercado'), 'Mercado moved to Supermercado');
  assert.equal(depois.get('mm').pai, grupo('Supermercado'));
  assert.equal(depois.get('de').pai, 'al', 'Delivery stays');
  assert.equal(depois.get('ca').pai, 'al', 'Café e lanches joins Alimentação');
  assert.equal(grupo('Saúde e farmácia'), 'sa', 'the old category becomes the group (its entries stay)');
  assert.equal(grupo('Casa'), 'cs');
  assert.equal(depois.get('jt').nome, 'Juros e IOF', 'renamed');
  assert.equal(depois.get('jt').pai, grupo('Cartão e banco'));
  assert.ok(all.every(validRec));
  assert.deepEqual(planoGrupos(all, () => 'y'), [], 'running it again changes nothing');
});

test('an Estacionamento created by hand moves into Transporte as Estacionamento e pedágio', () => {
  let n = 0;
  const id = () => `id${++n}`;
  const cats = [{ kind: 'cat', id: 'mine', nome: 'Estacionamento', grupo: 'variavel', icone: 'dots' }];
  const out = planoGrupos(cats, id);
  const est = out.find(c => c.id === 'mine');
  const transporte = out.find(c => c.nome === 'Transporte');
  assert.deepEqual([est.nome, est.pai], ['Estacionamento e pedágio', transporte.id], 'same id: its purchases keep their category');
});
