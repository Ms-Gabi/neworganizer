// Supermarket receipts (NFC-e): the QR code on the receipt points to the
// state's tax (SEFAZ) page that lists every item. The page is fetched by the
// script in my own Google Sheet and read here. Pure functions, node-testable.

// Types of item inside a supermarket purchase (the report splits by these).
export const TIPOS = ['Carnes e peixes', 'Hortifruti', 'Laticínios e frios', 'Padaria', 'Mercearia', 'Bebidas', 'Lanches e doces', 'Limpeza', 'Higiene e beleza', 'Pet'];

const sem = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase();

// Receipts abbreviate a lot ("PEITO FGO", "DETERG", "IOG"): look for word starts.
const REGRAS = [
  ['Pet', /\b(RACAO|PETISCO|AREIA (P\/ )?GATO|PET\b|WHISKAS|PEDIGREE|GOLDEN|PREMIER PET|DOG ?CHOW|FRISKIES)/],
  ['Limpeza', /\b(DETERG|SABAO|LAVA ROUPA|AMACIANTE|DESINF|AGUA SANIT|ALVEJ|ESPONJA|LIMPA|LIMPADOR|VEJA\b|PINHO|SACO (P\/ )?LIXO|SACO LIXO|PAPEL TOALHA|MULTIUSO|LUSTRA|CLORO|YPE\b|OMO\b|BOMBRIL|INSETIC|RODO|VASSOURA|PANO)/],
  ['Higiene e beleza', /\b(SHAMPOO|SH\b|CONDIC|SABONETE|SAB\b|CREME DENT|CR DENT|ESCOVA DENT|DESOD|PAPEL HIG|P\.? ?HIG|ABSORV|FIO DENT|HIDRAT|PROTETOR|FRALDA|COTONETE|ALGODAO|BARBEAR|GILETTE|ENXAG)/],
  ['Carnes e peixes', /\b(CARNE|FRANGO|FGO\b|PEITO|COXA|SOBRECOXA|ASA\b|PATINHO|ALCATRA|PICANHA|CONTRA ?FILE|FILE|MAMINHA|ACEM|MUSCULO|COSTELA|LINGUICA|LING\b|BACON|PEIXE|TILAPIA|SALMAO|ATUM|SARDINHA|CAMARAO|BIFE|MOIDA|SUINO|LOMBO|HAMBURG|NUGGET|SALSICHA)/],
  ['Laticínios e frios', /\b(LEITE|LTE\b|QUEIJO|QJO|IOGURTE|IOG\b|MANTEIGA|MARGARINA|REQUEIJ|REQ\b|PRESUNTO|PRES\b|MUSSARELA|MUCARELA|MUSS\b|PEITO PERU|CREME DE LEITE|CR LEITE|OVOS?\b|RICOTA|COALHADA|SALAME|MORTADELA)/],
  ['Hortifruti', /\b(BANANA|TOMATE|ALFACE|CEBOLA|BATATA|MACA\b|LIMAO|LARANJA|CENOURA|ABOBRINHA|ABOBORA|PEPINO|PIMENTAO|BROCOLIS|COUVE|ALHO|MAMAO|MELAO|MELANCIA|UVA|MORANGO|ABACAXI|MANGA|PERA\b|KIWI|RUCULA|AGRIAO|ESPINAFRE|BERINJELA|CHUCHU|VAGEM|MANDIOCA|AIPIM|INHAME|GENGIBRE|SALSA|CEBOLINHA|COENTRO|HORTI|FLV\b|KG\b.*(FRUTA|LEGUME|VERDURA))/],
  ['Padaria', /\b(PAO|PAES|BISNAG|BOLO|CROISSANT|TORRADA|BAGUETE|BRIOCHE|SONHO|ROSCA)/],
  ['Bebidas', /\b(AGUA|SUCO|REFRIG|REFRI\b|COCA|GUARANA|FANTA|SPRITE|PEPSI|CAFE|CHA\b|CERVEJA|CERV\b|VINHO|ESPUMANTE|VODKA|GIN\b|WHISKY|ENERG|ISOTON|GATORADE|KOMBUCHA|ACHOCOLAT|NESCAU|TODDY)/],
  ['Lanches e doces', /\b(CHOC|BISC|BISCOITO|BOLACHA|SALGADINHO|DORITOS|RUFFLES|CHEETOS|PRINGLES|SORVETE|BALA|CHICLETE|DOCE|WAFER|NUTELLA|PIPOCA|BARRA|BOMBOM|KITKAT|TRENTO|OREO|TORTINHA|CUPCAKE|PACOCA|BRIGADEIRO|GELATINA|PUDIM|MOUSSE)/],
];

export function tipoDoItem(desc, memoria) {
  const s = sem(desc);
  const k = s.replace(/[^A-Z ]/g, ' ').split(/\s+/).filter(w => w.length > 1).slice(0, 2).join(' ');
  if (memoria && memoria.has(k)) return memoria.get(k);
  for (const [tipo, re] of REGRAS) if (re.test(s)) return tipo;
  return 'Mercearia';
}

export const chaveItem = (desc) => sem(desc).replace(/[^A-Z ]/g, ' ').split(/\s+/).filter(w => w.length > 1).slice(0, 2).join(' ');

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ordm: 'º', ordf: 'ª' };
const MARCA = { acute: '\u0301', grave: '\u0300', circ: '\u0302', tilde: '\u0303', cedil: '\u0327', uml: '\u0308' };
// &Atilde; &ccedil; ... -> Ã ç
const entidade = (e) => {
  if (ENT[e.toLowerCase()] != null) return ENT[e.toLowerCase()];
  const m = e.match(/^([A-Za-z])(acute|grave|circ|tilde|cedil|uml)$/);
  return m ? (m[1] + MARCA[m[2]]).normalize('NFC') : null;
};
const texto = (h) => String(h || '')
  .replace(/<[^>]+>/g, ' ')
  .replace(/&(#\d+|#x[0-9a-f]+|\w+);/gi, (m, e) => (e[0] === '#' ? String.fromCharCode(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : (entidade(e) ?? m)))
  .replace(/\s+/g, ' ').trim();
const centavos = (s) => { const m = String(s).match(/\d{1,3}(?:\.\d{3})*,\d{2}|\d+,\d{2}/); return m ? Number(m[0].replace(/\./g, '').replace(',', '')) : null; };

// The SEFAZ "portal da NFC-e" page (same layout in most states).
export function lerNfce(html) {
  const h = String(html || '');
  const emitente = texto((h.match(/id=["']?u20["']?[^>]*>([\s\S]*?)<\//i) || h.match(/class=["'][^"']*txtTopo[^"']*["'][^>]*>([\s\S]*?)<\//i) || [])[1]);
  const itens = [];
  const blocos = h.split(/<tr[^>]*id=["']?Item/i).slice(1);
  for (const b of blocos) {
    const desc = texto((b.match(/class=["'][^"']*txtTit[^"']*["'][^>]*>([\s\S]*?)<\/span>/i) || [])[1]);
    const valor = centavos(texto((b.match(/class=["'][^"']*\bvalor\b[^"']*["'][^>]*>([\s\S]*?)<\/span>/i) || [])[1]));
    const qtd = texto((b.match(/class=["'][^"']*Rqtd[^"']*["'][^>]*>([\s\S]*?)<\/span>/i) || [])[1]).replace(/^.*:/, '').replace(/[^\d.,]/g, '');
    if (desc && valor != null) itens.push({ desc: desc.slice(0, 80), valor, qtd: qtd || null });
  }
  const linha = (re) => { const m = h.match(re); return m ? centavos(texto(m[1])) : null; };
  const total = linha(/Valor a pagar[^<]*<\/label>\s*<span[^>]*>([\s\S]*?)<\/span>/i) ?? linha(/Valor total[^<]*<\/label>\s*<span[^>]*>([\s\S]*?)<\/span>/i);
  const desconto = linha(/Descontos?[^<]*<\/label>\s*<span[^>]*>([\s\S]*?)<\/span>/i) || 0;
  const em = texto(h).match(/Emiss[aã]o:?\s*(\d{2})\/(\d{2})\/(\d{4})/i);
  const data = em ? `${em[3]}-${em[2]}-${em[1]}` : null;
  const soma = itens.reduce((a, i) => a + i.valor, 0);
  return { emitente: emitente.slice(0, 60), data, total: total ?? (soma - desconto), desconto, itens, soma };
}

// Only real receipt pages: an https or http address on a .gov.br host.
export const urlDeNota = (s) => /^https?:\/\/[a-z0-9.-]+\.gov\.br\//i.test(String(s || '').trim());

// Spending by type inside supermarket purchases. Items are scaled so each
// purchase adds up to what was actually paid (discounts included).
export function porTipo(lancs) {
  const out = new Map();
  for (const l of lancs) {
    if (!Array.isArray(l.itens) || !l.itens.length) continue;
    const soma = l.itens.reduce((a, i) => a + i.v, 0);
    if (soma <= 0) continue;
    for (const i of l.itens) out.set(i.t, (out.get(i.t) || 0) + Math.round((i.v * l.valor) / soma));
  }
  return out;
}
