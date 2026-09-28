// Three fictional months plus this month so far, built so every part of the
// diagnosis has something to show: small habits (delivery, coffee, Uber),
// subscriptions (two of them never registered), a notebook in installments,
// a freela already separated and one waiting, and goals with contributions.

import { today, addMonths, dateIn, daysInMonth, dayOf } from './core/dates.js';
import { separarFreela } from './core/calc.js';

export const inicioExemplo = (hoje = today()) => `${addMonths(hoje.slice(0, 7), -3)}-01`;

export function buildSample({ newId, cats, pagtos = [], hoje = today() }) {
  const out = [];
  const add = (r) => { const x = { id: newId(), ...r }; out.push(x); return x; };
  const cat = (nome) => cats.find(c => c.nome === nome && !c.excluidoEm)?.id || null;
  const pix = pagtos.find(p => p.tipo === 'pix')?.id || null;
  const debito = pagtos.find(p => p.tipo === 'debito')?.id || null;
  const cartao = add({ kind: 'pagto', nome: 'Crédito (exemplo)', tipo: 'credito', fechamento: 25, vencimento: 5 }).id;

  // deterministic "random" so the sample looks the same every time
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const between = (a, b) => Math.round((a + rnd() * (b - a)) / 10) * 10;

  const m0 = hoje.slice(0, 7);
  const meses = [addMonths(m0, -3), addMonths(m0, -2), addMonths(m0, -1), m0];
  const noPeriodo = (d) => d <= hoje;
  const gasto = (mes, dia, valor, catNome, obs, pagto = cartao) => {
    const data = dateIn(mes, dia);
    if (noPeriodo(data)) add({ kind: 'lanc', tipo: 'gasto', valor, data, catId: cat(catNome), obs, pagto });
  };

  add({ kind: 'base', mes: meses[0], valor: 650000 });

  const fixos = [
    ['Aluguel', 'Moradia', 190000, 10], ['Condomínio', 'Moradia', 45000, 10], ['Luz', 'Contas da casa', 15000, 15],
    ['Internet', 'Internet e celular', 11000, 20], ['Celular', 'Internet e celular', 5500, 20], ['Pilates', 'Academia e aulas', 28000, 5],
    ['Spotify', 'Assinaturas', 2190, 12, true], ['Netflix', 'Assinaturas', 4490, 18, true], ['iCloud', 'Assinaturas', 590, 3, true],
  ].map(([nome, c, valorPrevisto, diaVenc, assinatura]) => add({ kind: 'fixo', nome, catId: cat(c), valorPrevisto, diaVenc, desde: meses[0], assinatura: !!assinatura }));

  const metas = {
    viagem: add({ kind: 'meta', nome: 'Viagem', frase: 'Conhecer um lugar novo.', icone: 'aviao', alvo: 1000000, prazo: addMonths(m0, 8), aporteMensal: 60000, desde: meses[0] }),
    ape: add({ kind: 'meta', nome: 'Apartamento', frase: 'Entrada do meu cantinho.', icone: 'casa', alvo: 8000000, prazo: addMonths(m0, 36), aporteMensal: 80000, desde: meses[0] }),
    reserva: add({ kind: 'meta', nome: 'Reserva de emergência', frase: 'Seis meses de tranquilidade.', icone: 'piggy', alvo: 2400000, aporteMensal: 50000, desde: meses[0] }),
  };

  meses.forEach((mes, mi) => {
    const dim = daysInMonth(mes);
    const salario = dateIn(mes, 5);
    if (noPeriodo(salario)) add({ kind: 'renda', tipo: 'base', valor: 650000, data: salario });

    // fixed bills, paid on their due day (the light bill changes every month)
    for (const f of fixos) {
      const data = dateIn(mes, f.diaVenc);
      if (!noPeriodo(data)) continue;
      const valor = f.nome === 'Luz' ? between(12800, 19800) : f.valorPrevisto;
      add({ kind: 'lanc', tipo: 'fixa', valor, data, catId: f.catId, fixoId: f.id, pagto: f.assinatura ? cartao : debito, obs: f.nome });
    }

    // subscriptions nobody registered: the diagnosis should find them
    gasto(mes, 7, 2990, 'Apps e compras online', 'Duolingo');
    gasto(mes, 22, 1990, 'Apps e compras online', 'Amazon Prime');

    // the small habits
    for (let d = 1; d <= dim; d++) {
      const wd = new Date(Date.UTC(Number(mes.slice(0, 4)), Number(mes.slice(5, 7)) - 1, d)).getUTCDay();
      if (wd >= 1 && wd <= 4 && rnd() < 0.8) gasto(mes, d, between(900, 1800), 'Café e lanches', 'Cafeteria', debito);
      if ((wd === 5 || wd === 0) && rnd() < 0.85) gasto(mes, d, between(3800, 5900), 'Delivery', 'iFood');
      if (wd === 3 && rnd() < 0.5) gasto(mes, d, between(2800, 4500), 'Delivery', 'iFood');
      if ((wd === 2 || wd === 4 || wd === 6) && rnd() < 0.6) gasto(mes, d, between(1600, 3400), 'Transporte', 'Uber');
      if (wd === 6) gasto(mes, d, between(18000, 32000), 'Mercado', 'Mercado', debito);
    }
    gasto(mes, 9, between(9000, 16000), 'Restaurantes', ['Japonês', 'Pizzaria', 'Bistrô', 'Hamburgueria'][mi]);
    gasto(mes, 23 - mi * 3, between(8000, 14000), 'Restaurantes', 'Jantar com amigas');
    gasto(mes, 11, 6000, 'Beleza e cuidados', 'Manicure', pix);
    gasto(mes, 25, 6000, 'Beleza e cuidados', 'Manicure', pix);
    gasto(mes, 14, between(4000, 9000), 'Apps e compras online', 'Shopee');
    gasto(mes, 27, between(3000, 7000), 'Apps e compras online', 'Shein');
    gasto(mes, 8 + mi * 5, between(2500, 6500), 'Saúde e farmácia', 'Farmácia', debito);
    if (mi === 1) gasto(mes, 19, 34900, 'Roupas', 'Vestido para o casamento');
    if (mi === 2) gasto(mes, 12, 12000, 'Lazer', 'Show');
    if (mi === 2) gasto(mes, 20, 8900, 'Presentes', 'Presente da mãe', pix);

    // goals: a bit every month, right after the salary
    const aporte = dateIn(mes, 6);
    if (noPeriodo(aporte)) {
      add({ kind: 'lanc', tipo: 'aporte', metaId: metas.viagem.id, valor: 40000, data: aporte, obs: 'Aporte do mês' });
      add({ kind: 'lanc', tipo: 'aporte', metaId: metas.reserva.id, valor: mi === 2 ? 20000 : 50000, data: aporte, obs: 'Aporte do mês' });
    }
  });

  // a notebook in 10 installments, bought two months ago
  add({ kind: 'parc', valorTotal: 380000, n: 10, data: dateIn(meses[1], 14), catId: cat('Casa'), pagto: cartao, obs: 'Notebook' });

  // freelas: one already separated (90% saved), one waiting to be separated
  const f1 = { valor: 180000, data: dateIn(meses[1], 21) };
  const s1 = separarFreela(f1.valor);
  add({ kind: 'renda', tipo: 'freela', valor: f1.valor, data: f1.data, separado: true, curtir: s1.curtir, obs: 'Freela de design' });
  add({ kind: 'lanc', tipo: 'aporte', metaId: metas.ape.id, valor: s1.guardar, data: f1.data, voluntario: true, obs: 'Parte do freela' });
  const f2 = dateIn(m0, Math.min(dayOf(hoje), 16));
  add({ kind: 'renda', tipo: 'freela', valor: 120000, data: f2, separado: false, obs: 'Freela de social media' });

  // two quick captures waiting to be classified
  add({ kind: 'lanc', pendente: true, valor: 2350, texto: 'Uber', data: hoje, origem: 'app' });
  add({ kind: 'lanc', pendente: true, valor: 4790, texto: 'Farmácia', data: hoje, origem: 'app' });

  return out;
}
