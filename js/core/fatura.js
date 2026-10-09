// Reading a card statement (the text of the bank's PDF) into purchases.
// Pure functions: no DOM, no PDF library, so they run in node tests.
// Everything happens on the phone; the PDF never leaves it.
//
// Handles the common Brazilian layouts:
//   "12 SET  Uber *Trip          R$ 23,90"         (Nubank style)
//   "12/09  LOJA X   03/10          123,45"         (Itaú style, installment 3 of 10)
//   "12/09/2026  Farmácia  Parcela 2 de 5   45,00"
//   "12 set. 2026  ESTORNO LOJA  -50,00"

import { dateIn, addMonths, dayOf, monthOf, daysBetween } from './dates.js';

export const VERSAO_LEITOR = '2';

const MESES = { jan: 1, fev: 2, mar: 3, abr: 4, mai: 5, jun: 6, jul: 7, ago: 8, set: 9, out: 10, nov: 11, dez: 12 };
const sem = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

// dd/mm, dd/mm/aa(aa), dd-mm, "12 SET", "12 set. 2026", "12/set"
const DATA = /^(\d{1,2})\s*[/.\- ]\s*(\d{1,2}|jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez)[a-z]*\.?(?:\s*[/.\- ]\s*(\d{4}|\d{2}))?(?=\s|$)/i;
const DATA_MEIO = /\s(\d{1,2}\s*[/.\- ]\s*(?:\d{1,2}|jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez)[a-z]*\.?(?:\s*[/.\- ]\s*(?:\d{4}|\d{2}))?)\s+(?=\D)/gi;
// money at the end: "R$ 1.234,56", "1.234,56", "-50,00", "50,00-", "- R$ 50,00"
const VALOR_FIM = /(-\s*)?(?:R\$\s*)?(-\s*)?(\d{1,3}(?:\.\d{3})*,\d{2})(\s*-)?\s*(?:[CD])?\s*$/;
const VALOR = /\d{1,3}(?:\.\d{3})*,\d{2}/;
const PARCELA = /(?:parc(?:ela)?\.?\s*)?(\d{1,2})\s*(?:\/|de)\s*(\d{1,2})\s*$/i;

const TOTAL = /(total\s+(da\s+)?fatura|total\s+a\s+pagar|valor\s+total|total\s+desta\s+fatura|saldo\s+total|valor\s+do\s+documento|lancamentos\s+atuais)/i;
// which "total" line is this bill's total: lower is better; the previous
// bill's total, the minimum payment and installment offers never are
const TOTAL_RANK = [
  [/total\s+desta\s+fatura|valor\s+do\s+documento|lancamentos\s+atuais/, 0],
  [/total\s+(da\s+)?fatura|total\s+a\s+pagar/, 1],
  [/valor\s+total|saldo\s+total/, 2],
];
const NAO_TOTAL = /anterior|minimo|parcelamento|financiad|solicitado|limite|parcelad/;
// sections that list installments of the NEXT bills: not purchases of this one
const SECAO_FUTURA = /(proxim[ao]s?\s+faturas?|lancamentos\s+futuros|parcelas?\s+(futuras|a\s+vencer)|demais\s+faturas|compras\s+parceladas\s*-?\s*proxim)/;
const SECAO_ATUAL = /(lancamentos\s*:|lancamentos\s+(nacionais|internacionais|no\s+cartao)|compras\s+e\s+saques|produtos\s+e\s+servicos|transacoes\s+(nacionais|internacionais))/;
// charges printed without a date (international IOF)
const TARIFA_SEM_DATA = /(repasse\s+de\s+iof|iof\s+(sobre|de)\s+(compras?|transac))/;
const VENC = /venc(imento|e)?[^\d]{0,20}(\d{1,2})\s*[/.\- ]\s*(\d{1,2}|jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez)[a-z]*\.?\s*[/.\- ]?\s*(\d{4}|\d{2})?/i;
const PAGAMENTO = /(pagamento|pgto|pag\s+(de\s+)?fatura|pagto)/i;
const ESTORNO = /(estorno|reembolso|credito\s+de|cashback|devolucao)/i;
const IGNORAR = /(saldo\s+anterior|total|limite|subtotal|resumo|encargos\s+financeiros\s+previstos|minimo)/i;

const BANCOS = [['nubank', /nu\s?pagamentos|nubank/i], ['itau', /ita[uú](\s+unibanco)?|unibanco/i], ['inter', /banco\s+inter|inter\s?&?\s?co/i], ['c6', /c6\s?bank/i],
  ['santander', /santander/i], ['bradesco', /bradesco/i], ['caixa', /caixa\s+econ/i], ['bb', /banco\s+do\s+brasil|ourocard/i], ['xp', /xp\s+investimentos|cartao\s+xp/i], ['btg', /btg/i], ['picpay', /picpay/i], ['mercadopago', /mercado\s*pago/i]];

// The report never names the bank.
export const semBanco = (s) => BANCOS.reduce((t, [, re]) => t.replace(new RegExp(re.source, 'gi'), '[banco]'), String(s || ''));

export const centavos = (s) => Number(String(s).replace(/\./g, '').replace(',', ''));

// Hide anything that could be a card, account or document number: CPF and
// every run of 4+ digits. Dates (dd/mm) and amounts (1.234,56) stay readable.
export const mascarar = (s) => String(s || '')
  .replace(/\d{3}\.?\d{3}\.?\d{3}-?\d{2}/g, '###.###.###-##')
  .replace(/\d{4,}/g, '####');

function lerData(m, ref) {
  const dia = Number(m[1]);
  const mesTxt = sem(m[2]).slice(0, 3);
  const mes = /^\d+$/.test(m[2]) ? Number(m[2]) : MESES[mesTxt];
  if (!mes || mes > 12 || dia < 1 || dia > 31) return null;
  let ano = m[3] ? Number(m[3].length === 2 ? `20${m[3]}` : m[3]) : null;
  if (!ano) {
    // no year: the purchase is on or before the bill's due month
    const [ry, rm] = ref.split('-').map(Number);
    ano = mes > rm ? ry - 1 : ry;
  }
  const mm = `${ano}-${String(mes).padStart(2, '0')}`;
  return dateIn(mm, dia);
}

// A text line can hold two purchases (two-column layouts): split before a
// date that starts a new "date ... value" block.
export function separarLinhas(linhas) {
  const out = [];
  // a wide gap right after an amount, then text: two columns on one line
  const colunas = linhas.flatMap(l => String(l).split(/(?<=\d,\d{2}(?:\s?-)?)\s{3,}(?=[A-Za-zÀ-ú])/));
  for (const l of colunas) {
    const t = l.replace(/\s+/g, ' ').trim();
    if (!t) continue;
    const cortes = [0];
    for (const m of t.matchAll(DATA_MEIO)) {
      const antes = t.slice(cortes[cortes.length - 1], m.index);
      if (VALOR.test(antes) && VALOR.test(t.slice(m.index))) cortes.push(m.index + 1);
    }
    cortes.push(t.length);
    for (let i = 0; i < cortes.length - 1; i++) out.push(t.slice(cortes[i], cortes[i + 1]).trim());
  }
  return out;
}

// linhas: text lines of the statement. ref: 'aaaa-mm' of the bill's due month
// (used when lines have no year). Returns purchases and a report of what
// could not be read.
export function lerFatura(linhas, { ref } = {}) {
  const texto = linhas.join('\n');
  const banco = (BANCOS.find(([, re]) => re.test(texto)) || ['desconhecido'])[0];
  let vencimento = null;
  let total = null;
  const itens = [];
  const pagamentos = [];
  const naoEntendidas = [];
  const estilos = new Set();
  const futuras = [];
  let totalRank = 99;
  let futuro = false;
  let ultimaData = null;
  for (const linha of separarLinhas(linhas)) {
    const s = sem(linha);
    // section headings (no amount on the line)
    if (!VALOR.test(linha)) {
      if (SECAO_FUTURA.test(s)) futuro = true;
      else if (SECAO_ATUAL.test(s)) futuro = false;
    }
    if (!vencimento) {
      const v = s.match(VENC);
      if (v) {
        const d = lerData([null, v[2], v[3], v[4]], ref || '2099-12');
        if (d) vencimento = d;
      }
    }
    const temValor = VALOR.test(linha);
    if (!temValor) continue;
    const d = linha.match(DATA);
    if (!d) {
      if (TOTAL.test(s) && !NAO_TOTAL.test(s)) {
        const rank = (TOTAL_RANK.find(([re]) => re.test(s)) || [null, 3])[1];
        const all = linha.match(new RegExp(VALOR.source, 'g'));
        if (rank < totalRank) { total = centavos(all[all.length - 1]); totalRank = rank; }
        continue;
      }
      if (TARIFA_SEM_DATA.test(s) && !futuro) {
        const all = linha.match(new RegExp(VALOR.source, 'g'));
        itens.push({ data: ultimaData || (ref ? `${ref}-01` : null), desc: 'Repasse de IOF', valor: centavos(all[all.length - 1]), parcela: null, semData: true });
        continue;
      }
      if (!IGNORAR.test(s) && !PAGAMENTO.test(s)) naoEntendidas.push(linha);
      continue;
    }
    const resto = linha.slice(d[0].length).trim();
    const v = resto.match(VALOR_FIM);
    if (!v) { naoEntendidas.push(linha); continue; }
    let desc = resto.slice(0, v.index).trim();
    const negativo = !!(v[1] || v[2] || v[4]);
    const valor = centavos(v[3]);
    let parcela = null;
    const p = desc.match(PARCELA);
    if (p) {
      const i = Number(p[1]);
      const n = Number(p[2]);
      if (i >= 1 && n >= 2 && i <= n && n <= 48) { parcela = { i, n }; desc = desc.slice(0, p.index).replace(/[\s\-–]+$/, '').trim(); }
    }
    desc = mascarar(desc).replace(/#[#.\-]*/g, ' ').replace(/[*]+/g, ' ').replace(/\s+/g, ' ').trim();
    const data = lerData(d, ref || '2099-12');
    if (!data || !desc) { naoEntendidas.push(linha); continue; }
    const sd = sem(desc);
    if (PAGAMENTO.test(sd) && !ESTORNO.test(sd)) { pagamentos.push({ data, valor, desc }); continue; }
    if (IGNORAR.test(sd) && !/juros|iof|anuidade|multa/.test(sd)) { naoEntendidas.push(linha); continue; }
    const item = { data, desc: desc.slice(0, 60), valor: negativo || ESTORNO.test(sd) ? -valor : valor, parcela };
    if (futuro) { futuras.push(item); continue; }
    ultimaData = data;
    itens.push(item);
    estilos.add(/^\d+$/.test(d[2]) ? (d[3] ? 'dd/mm/aaaa' : 'dd/mm') : 'dd mês');
  }
  const soma = itens.reduce((a, x) => a + x.valor, 0);
  // `banco` stays inside the app (never in the report); the date style is
  // enough to debug a layout
  for (const i of itens) if (!i.data) i.data = ultimaData;
  return { banco, estilos: [...estilos], vencimento, total, itens, futuras, pagamentos, naoEntendidas, soma, diferenca: total != null ? total - soma : null };
}

// ---------------------------------------------------------------- categories

const REGRAS = [
  [/ifood|rappi|ze delivery|aiqfome|delivery|james/, 'Delivery'],
  [/uber|\b99\b|99app|99 ?pop|99 ?taxi|cabify|indrive|taxi|bolt/, 'Carros de aplicativo'],
  [/posto|shell|ipiranga|petrobras|br mania|combust|gasolin|ale combust/, 'Combustível'],
  [/metro|metrô|bilhete|sptrans|riocard|jae\b|onibus|ônibus|cptm|supervia|brt|vlt|bom\b|top\b|recarga transporte/, 'Transporte público'],
  [/spotify|netflix|disney|hbo|\bmax\b|prime video|amazon prime|youtube|apple\.com|icloud|deezer|globoplay|paramount|crunchyroll|chatgpt|openai|canva|duolingo/, 'Assinaturas'],
  [/otica|oticas|lentes|acuvue|solotica|lenscope|e-lens|elens/, 'Lentes de contato'],
  [/petz|cobasi|pet ?shop|petlove|racao|agropet|pet center/, 'Ração e petiscos'],
  [/veterin|vet\b|clinica vet|hospital vet/, 'Veterinário e remédios'],
  [/banho e tosa|pet ?spa|tosa/, 'Banho e tosa'],
  [/tok ?stok|etna|camicado|mobly|madeira ?madeira|leroy|telhanorte|c&c|westwing|zara home|imaginarium/, 'Móveis e decoração'],
  [/fast ?shop|brastemp|electrolux|consul|arno|philco|britania|mondial eletro/, 'Eletrodomésticos'],
  [/mercadinho|minimercado|mini ?mercado|mini ?box|minuto pao|carrefour express|oxxo|\bdia\b|emporio|mercearia|conveniencia|am ?pm|select\b|hortifruti/, 'Mercadinhos'],
  [/carrefour|pao de acucar|\bextra\b|assai|atacadao|atacad|supermerc|mercado(?! ?livre| ?pago)|zona sul|prezunic|guanabara|mundial|sams club|makro/, 'Mercado'],
  [/starbucks|cafe|cafeteria|padaria|kopenhagen|cacau show|havanna|confeitaria|lanchonete/, 'Café e lanches'],
  [/restaurante|burger|mcdonald|\bbk\b|outback|pizza|sushi|\bbar\b|churrasc|madero|coco bambu|spoleto|habib/, 'Restaurantes'],
  [/shopee|shein|amazon|mercado ?livre|mercadolivre|magalu|magazine|aliexpress|americanas|temu|kabum|casas bahia/, 'Apps e compras online'],
  [/renner|riachuelo|zara|c&a|\bcea\b|hering|farm rio|marisa|centauro|nike|adidas|arezzo|havaianas/, 'Roupas'],
  [/smart ?fit|academia|gympass|wellhub|bodytech|pilates|crossfit/, 'Academia e aulas'],
  [/salao|salon|manicure|barbearia|sephora|boticario|natura|avon|estetica/, 'Beleza e cuidados'],
  [/cinema|cinemark|ingresso|sympla|eventim|teatro|show/, 'Lazer'],
  [/latam|gol linhas|azul linhas|airbnb|booking|hotel|decolar|123milhas/, 'Viagens'],
  [/seguro|protecao|prestamista|perda e roubo|cartao protegido/, 'Seguros do cartão'],
  [/anuidade/, 'Anuidade'],
  [/iof|juros|multa|encargo|tarifa|mora\b|rotativo/, 'Juros e IOF'],
];

// Suggested category: what I chose before for the same place, else a rule.
export function sugerirCategoria(desc, memoria, cats) {
  const k = chaveDe(desc);
  const lembrada = memoria.get(k);
  if (lembrada && cats.some(c => c.id === lembrada)) return { catId: lembrada, por: 'memoria' };
  const s = sem(desc);
  for (const [re, nome] of REGRAS) {
    if (!re.test(s)) continue;
    const c = cats.find(x => sem(x.nome) === sem(nome) && !x.arquivada);
    if (c) return { catId: c.id, por: 'regra' };
  }
  return { catId: null, por: null };
}

// same key the rest of the app uses to group places
export function chaveDe(texto) {
  return sem(texto).replace(/[^a-z\s]/g, ' ').split(/\s+/).filter(w => w.length > 1).slice(0, 2).join(' ');
}

// ---------------------------------------------------------------- matching the app

// An installment line "3 of 10" on a bill: the plan started 2 bills earlier.
export function planoDaParcela(item, fecha) {
  const { i, n } = item.parcela;
  const data = dateIn(addMonths(monthOf(fecha), -(i - 1)), dayOf(fecha));
  return { valorTotal: item.valor * n, n, jaPagas: i - 1, data };
}

// Already entered by hand? Same card, same amount, dates within 3 days.
export function jaLancado(item, existentes) {
  return !!acharLancado(item, existentes);
}

// The purchase already in the app for this bill line (same amount, within 3
// days), skipping the ones already matched to another line.
export function acharLancado(item, existentes, usados = new Set()) {
  return existentes.find(l => !usados.has(l.id) && l.valor === item.valor && Math.abs(daysBetween(l.data, item.data)) <= 3) || null;
}
