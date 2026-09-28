// Default categories and payment methods created on first use (no amounts:
// credit cards are added by me at setup, with their real closing days). Everything
// here is editable later; ids are random, so renaming never breaks entries.
// `extra` marks non-essential spending (Guardado x Extras, budget cuts).
// Health and pharmacy are essentials, never extras.

export function defaultCats() {
  return [
    // fixed (the monthly bills)
    ['Moradia', 'fixo', 'home'], ['Contas da casa', 'fixo', 'bolt'], ['Internet e celular', 'fixo', 'wifi'],
    ['Assinaturas', 'fixo', 'play'], ['Academia e aulas', 'fixo', 'dumbbell'], ['Plano de saúde', 'fixo', 'pulse'],
    ['Cursos', 'fixo', 'book'], ['Outros fixos', 'fixo', 'receipt'],
    // variable (day to day)
    ['Mercado', 'variavel', 'cart'], ['Delivery', 'variavel', 'bag', true], ['Restaurantes', 'variavel', 'fork', true],
    ['Café e lanches', 'variavel', 'coffee', true], ['Apps e compras online', 'variavel', 'phone', true],
    ['Transporte', 'variavel', 'car'], ['Saúde e farmácia', 'variavel', 'pill'], ['Beleza e cuidados', 'variavel', 'sparkle', true],
    ['Roupas', 'variavel', 'shirt', true], ['Lazer', 'variavel', 'ticket', true], ['Viagens', 'variavel', 'plane', true],
    ['Presentes', 'variavel', 'gift'], ['Casa', 'variavel', 'sofa'], ['Outros', 'variavel', 'dots'],
  ].map(([nome, grupo, icone, extra], i) => ({ kind: 'cat', nome, grupo, icone, ordem: i + 1, extra: !!extra }));
}

export const DEFAULT_PAGTOS = () => [
  { kind: 'pagto', nome: 'Débito', tipo: 'debito' },
  { kind: 'pagto', nome: 'Pix', tipo: 'pix' },
  { kind: 'pagto', nome: 'Dinheiro', tipo: 'dinheiro' },
];
