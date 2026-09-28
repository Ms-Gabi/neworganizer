// Default categories and payment methods created on first use (no amounts:
// credit cards are added by me at setup, with their real closing days). Everything
// here is editable later; ids are random, so renaming never breaks entries.
// `extra` marks non-essential spending (Guardado x Extras, budget cuts).
// Health and pharmacy are essentials, never extras.

// Groups with subcategories: spending goes to the subcategory; reports
// show the group total and the detail underneath.
export const GRUPOS = [
  ['Alimentação', 'fork', [['Delivery', 'bag', true], ['Mercado', 'cart'], ['Mercadinhos', 'bag', true], ['Restaurantes', 'fork', true]]],
  ['Transporte', 'car', [['Combustível', 'fuel'], ['Transporte público', 'bus'], ['Carros de aplicativo', 'car']]],
];

export function defaultCats(newId) {
  const out = [];
  let ordem = 0;
  const add = (nome, grupo, icone, extra = false, pai = null) => {
    const c = { kind: 'cat', id: newId(), nome, grupo, icone, ordem: ++ordem, extra: !!extra };
    if (pai) c.pai = pai;
    out.push(c);
    return c;
  };
  // fixed (the monthly bills)
  for (const [nome, icone] of [['Moradia', 'home'], ['Contas da casa', 'bolt'], ['Internet e celular', 'wifi'], ['Assinaturas', 'play'],
    ['Academia e aulas', 'dumbbell'], ['Plano de saúde', 'pulse'], ['Cursos', 'book'], ['Outros fixos', 'receipt']]) add(nome, 'fixo', icone);
  // variable (day to day), with the two groups first
  for (const [nome, icone, filhos] of GRUPOS) {
    const g = add(nome, 'variavel', icone);
    for (const [n, i, extra] of filhos) add(n, 'variavel', i, extra, g.id);
  }
  for (const [nome, icone, extra] of [['Café e lanches', 'coffee', true], ['Apps e compras online', 'phone', true], ['Saúde e farmácia', 'pill'],
    ['Beleza e cuidados', 'sparkle', true], ['Roupas', 'shirt', true], ['Lazer', 'ticket', true], ['Viagens', 'plane', true],
    ['Presentes', 'gift'], ['Casa', 'sofa'], ['Outros', 'dots']]) add(nome, 'variavel', icone, extra);
  return out;
}

export const DEFAULT_PAGTOS = () => [
  { kind: 'pagto', nome: 'Débito', tipo: 'debito' },
  { kind: 'pagto', nome: 'Pix', tipo: 'pix' },
  { kind: 'pagto', nome: 'Dinheiro', tipo: 'dinheiro' },
];
