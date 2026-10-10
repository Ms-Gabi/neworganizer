// Default categories and payment methods created on first use (no amounts:
// credit cards are added by me at setup, with their real closing days). Everything
// here is editable later; ids are random, so renaming never breaks entries.
// `extra` marks non-essential spending (Guardado x Extras, budget cuts).
// Health and pharmacy are essentials, never extras.

// Groups with subcategories: spending goes to the subcategory; reports
// show the group total and the detail underneath.
// Groups with subcategories: spending goes to the subcategory; reports
// show the group total and the detail underneath.
// [name, icon, [[child, icon, extra, aliases, recorrente]], extra of the group]
export const GRUPOS = [
  ['Alimentação', 'fork', [['Delivery', 'bag', true], ['Restaurantes', 'fork', true], ['Café e lanches', 'coffee', true]]],
  ['Supermercado', 'cart', [['Mercado', 'cart'], ['Mercadinhos', 'bag', true]]],
  ['Transporte', 'car', [['Combustível', 'fuel'], ['Transporte público', 'bus'], ['Carros de aplicativo', 'car'], ['Estacionamento e pedágio', 'parking', false, ['Estacionamento', 'Pedágio', 'Estacionamento e pedagio']]]],
  ['Saúde e farmácia', 'pill', [['Emergências', 'alert'], ['Medicação contínua', 'pill'], ['Lentes de contato', 'eye']]],
  ['Casa', 'sofa', [['Móveis e decoração', 'sofa', true], ['Utensílios e enxoval', 'home'], ['Eletrodomésticos', 'bolt'], ['Consertos e reformas', 'wrench']]],
  ['Rajah', 'paw', [['Ração e petiscos', 'paw'], ['Veterinário e remédios', 'pulse'], ['Banho e tosa', 'sparkle'], ['Acessórios e brinquedos', 'gift', true], ['Plano de saúde pet', 'pulse', false, [], true]]],
  ['Cartão e banco', 'card', [['Juros e IOF', 'receipt', true, ['Juros e tarifas']], ['Anuidade', 'card', true, [], true], ['Seguros do cartão', 'lock', true, [], true]]],
];

export function defaultCats(newId) {
  const out = [];
  let ordem = 0;
  const add = (nome, grupo, icone, extra = false, pai = null, recorrente = false) => {
    const c = { kind: 'cat', id: newId(), nome, grupo, icone, ordem: ++ordem, extra: !!extra };
    if (pai) c.pai = pai;
    if (recorrente) c.recorrente = true;
    out.push(c);
    return c;
  };
  // fixed (the monthly bills)
  for (const [nome, icone] of [['Moradia', 'home'], ['Contas da casa', 'bolt'], ['Internet e celular', 'wifi'], ['Assinaturas', 'play'],
    ['Academia e aulas', 'dumbbell'], ['Plano de saúde', 'pulse'], ['Cursos', 'book'], ['Outros fixos', 'receipt']]) add(nome, 'fixo', icone);
  // variable (day to day): the groups, then the single categories
  for (const [nome, icone, filhos] of GRUPOS) {
    const g = add(nome, 'variavel', icone);
    for (const [n, i, extra, , recorrente] of filhos) add(n, 'variavel', i, extra, g.id, recorrente);
  }
  for (const [nome, icone, extra] of [['Apps e compras online', 'phone', true], ['Beleza e cuidados', 'sparkle', true], ['Roupas', 'shirt', true],
    ['Lazer', 'ticket', true], ['Viagens', 'plane', true], ['Presentes', 'gift'], ['Outros', 'dots']]) add(nome, 'variavel', icone, extra);
  return out;
}

// Keeps categories already on the phone in the current shape: every group
// exists, each subcategory sits in its group (moved or renamed if needed).
// Returns only the records to save; entries never change (they point to ids).
// A category that became a group (Casa, Saúde e farmácia) keeps its entries.
export function planoGrupos(catsAtuais, newId) {
  const sem = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  const cats = new Map(catsAtuais.map(c => [c.id, { ...c }]));
  const mudou = new Set();
  const nomesGrupo = new Set(GRUPOS.map(([n]) => sem(n)));
  const todas = () => [...cats.values()];
  const put = (c) => { cats.set(c.id, c); mudou.add(c.id); };
  for (const [nome, icone, filhos] of GRUPOS) {
    let pai = todas().find(c => sem(c.nome) === sem(nome));
    if (!pai) { pai = { kind: 'cat', id: newId(), nome, grupo: 'variavel', icone, ordem: 20, extra: false }; put(pai); }
    else if (pai.pai || pai.grupo !== 'variavel' || pai.extra) put({ ...pai, pai: null, grupo: 'variavel', extra: false });
    for (const [n, i, extra, aliases = [], recorrente] of filhos) {
      const nomes = [n, ...aliases].map(sem);
      const c = todas().find(x => nomes.includes(sem(x.nome)) && !nomesGrupo.has(sem(x.nome)));
      if (!c) put({ kind: 'cat', id: newId(), nome: n, grupo: 'variavel', icone: i, ordem: 21, extra: !!extra, pai: pai.id, ...(recorrente ? { recorrente: true } : {}) });
      else if (c.pai !== pai.id || c.nome !== n || (recorrente && !c.recorrente)) put({ ...c, nome: n, pai: pai.id, grupo: 'variavel', ...(recorrente ? { recorrente: true } : {}) });
    }
  }
  return [...mudou].map(id => cats.get(id));
}

export const DEFAULT_PAGTOS = () => [
  { kind: 'pagto', nome: 'Débito', tipo: 'debito' },
  { kind: 'pagto', nome: 'Pix', tipo: 'pix' },
  { kind: 'pagto', nome: 'Dinheiro', tipo: 'dinheiro' },
];
