// Every screen: a function (ctx, params) -> { html, mount?(root), nav? }.
// Everything is in Brazilian Portuguese, except the slogan ("keeping up with
// my girls' math"): the joke only works in English.

import * as D from '../data.js';
import * as C from '../core/calc.js';
import { fmtMoney, fmtPct, parseMoney, fmtMoneyPlain, TOTAL_BPS } from '../core/money.js';
import { today, thisMonth, mesDe, diaDoMes, monthOf, addMonths, addDays, fmtDate, fmtDateShort, fmtMonth, fmtMonthShort, monthLabel, daysBetween, dateIn } from '../core/dates.js';
import { icon } from './icons.js';
import { esc, money, pct, bar, topbar, notice, $, $$ } from './dom.js';
import { barChart } from './chart.js';
import { monthPicker, catIcon, tone, slices, donut, legend, goalCard, emptyArt, PALETA, capaArte } from './views.js';
import * as V from './views.js';
import { metaArt, moneyInput, TIPO_RENDA, catSelect } from './forms.js';
import { confirmSheet, toast } from './overlay.js';
import { setupStep, planilhaPassos, segredoInfo, capturaCard } from './cartoes.js';
import { sugerirCategoria, chaveDe } from '../core/fatura.js';
import { porTipo } from '../core/nfce.js';
import { bloqueioCard } from './bloqueio.js';

// The diagnosis period: from its first day until today (or its last day).
function diagPeriodo(hoje = today()) {
  const d = C.diagnostico(D.settings().diagnosticoInicio, hoje);
  if (!d) return null;
  return { ...d, de: d.inicio, ate: d.concluido ? d.fim : hoje };
}

// ================================================================ Welcome (English) + setup (pt-BR)

// sketch drawings around a dashed path: [file, left %, top %, width %, rotation]
export function welcome(ctx) {
  const step = ctx.state.setup || 'intro';
  if (step === 'intro') {
    return {
      nav: false,
      html: `<div class="welcome">
        <h1>GF Finance<br>Tracker</h1>
        <div class="tagline">keeping up with my girls' math ${icon('heart')}</div>
        ${capaArte()}
        <p class="claim">Understand your money.<br>Plan for what matters.</p>
        <div class="actions stack-sm">
          <button class="btn" data-act="setup" data-v="nome">Get started</button>
          <button class="btn ghost" data-act="entrar">I already use GF Finance</button>
        </div>
      </div>`,
    };
  }
  if (step !== 'nome') return setupStep(ctx, step);
  if (step === 'nome') {
    return {
      nav: false,
      html: `<div class="stack" style="padding-top:36px">
        <div class="step-n">Passo 1 de 5</div>
        <h1 class="h1">Primeiro, o básico</h1>
        <p class="ink2">Só números reais seus. Nos próximos 30 dias você registra tudo, sem orçamento e sem culpa; depois o app mostra para onde o dinheiro vai.</p>
        <div class="field"><label for="st-nome">Como você quer ser chamada?</label><input class="input" id="st-nome" maxlength="20" value="${esc(D.nome())}"></div>
        <div class="field"><label for="st-base">Seu salário por mês</label>${moneyInput('st-base', C.baseDe(D.ix(), thisMonth()) || null, { big: false })}
          <span class="hint">Só o que cai todo mês, sem freelas. As contas fixas precisam caber aqui.</span></div>
        <button class="btn" data-act="setupNome">Continuar</button>
      </div>`,
    };
  }
}

export async function restoreFromFile(e, ctx, first = false) {
  const file = e.target.files?.[0];
  if (!file) return;
  try {
    const obj = JSON.parse(await file.text());
    const pv = D.previewBackup(obj);
    const ok = await confirmSheet('Restaurar backup?', `Backup de ${esc(fmtDate((pv.exportadoEm || '').slice(0, 10)))}: <b>${pv.novos}</b> novos, <b>${pv.atualizados}</b> mais recentes que os do celular, ${pv.iguais} iguais${pv.ignorados ? `, ${pv.ignorados} ignorados` : ''}. Nada será apagado.`, { ok: 'Restaurar' });
    if (ok) {
      const n = await D.restoreBackup(obj);
      if (first) await D.saveSettings({ iniciado: true, diagnosticoInicio: D.settings().diagnosticoInicio || today() });
      toast(`${n} registros restaurados`);
      if (first) ctx.go('#/inicio');
    }
  } catch (err) {
    toast(err.message || 'Não consegui ler esse arquivo.');
  }
  e.target.value = '';
}

// ================================================================ Início

function periodoHome(p, hoje) {
  const mes = mesDe(hoje);
  if (p === 'ant') {
    const m = addMonths(mes, -1);
    const r = C.periodoDoMes(m, hoje);
    return { ...r, mes: m, label: fmtMonth(m), cmp: C.comparar(D.ix(), m, hoje), sub: 'o mês passado' };
  }
  if (p === 'ano') {
    const de = `${hoje.slice(0, 4)}-01-01`;
    const ly = String(Number(hoje.slice(0, 4)) - 1);
    const antes = C.resumoEntre(D.ix(), `${ly}-01-01`, `${ly}${hoje.slice(4)}`).total;
    const agora = C.resumoEntre(D.ix(), de, hoje).total;
    return { de, ate: hoje, mes, label: hoje.slice(0, 4), cmp: { agora, antes, diff: agora - antes, pct: antes > 0 ? Math.round(((agora - antes) * TOTAL_BPS) / antes) : null }, sub: 'o ano passado' };
  }
  const r = C.periodoDoMes(mes, hoje);
  return { ...r, mes, label: fmtMonth(mes), cmp: C.comparar(D.ix(), mes, hoje), sub: 'o mês passado' };
}

export function inicio(ctx) {
  const ix = D.ix();
  const hoje = today();
  const mes = mesDe(hoje);
  const p = ctx.state.periodo || 'mes';
  const per = periodoHome(p, hoje);
  const r = C.resumoEntre(ix, per.de, per.ate);
  const cm = C.catMap(ix);
  const ocultar = D.settings().ocultar;

  // spending of the last 6 months, for the mini bars
  const serie = [];
  for (let i = 5; i >= 0; i--) serie.push(C.resumoDoMes(ix, addMonths(mes, -i), hoje).total);
  const maxS = Math.max(1, ...serie);
  const hl = p === 'ant' ? 4 : 5;

  const c = per.cmp;
  const chg = c.antes > 0 && c.pct != null
    ? `<div class="chg ${c.diff > 0 ? 'up' : 'down'}">${icon(c.diff > 0 ? 'up' : 'down')}<span>${esc(fmtPct(Math.abs(c.pct)))}</span></div>
       <div class="small ink2" style="margin-top:4px">${money(Math.abs(c.diff))} ${c.diff > 0 ? 'a mais' : 'a menos'} que ${esc(per.sub)}</div>`
    : `<div class="small ink2">${r.dias} ${r.dias === 1 ? 'dia' : 'dias'} · ${money(r.porDia)} por dia</div>`;

  const sl = slices(C.porGrupo(r.porCat, cm), cm, { outros: 'Outros' });
  const metas = (ix.meta || []).filter(m => !m.arquivada);
  const top = metas.map(m => ({ m, p: C.metaProgresso(ix, m, mes) })).sort((a, b) => b.p.pct - a.p.pct).slice(0, 2);
  const cob = C.coberturaBase(ix, mes, hoje);
  const sm = C.sobraDoMes(ix, mes, hoje);
  // the salary going down with every expense (this month only)
  const sobraCard = p !== 'mes' ? '' : sm.salario <= 0
    ? notice('Coloque seu <b>salário</b> para ver o dinheiro do mês diminuindo a cada gasto.', { ic: 'coins', act: 'base' })
    : `<div class="card summary sobra">
        <div class="head"><span>Este mês</span>${sm.recebido ? '' : '<span class="tag">salário previsto</span>'}</div>
        <div class="duo">
          <div><div class="lbl">Você tem</div><div class="mid ${sm.tenho < 0 ? 'bad' : ''}">${money(sm.tenho)}</div><div class="hint">${money(sm.salario + sm.saldoAntes)} entrou − ${money(sm.gastos + sm.guardado)} saiu</div></div>
          <div><div class="lbl">Livre para gastar</div><div class="mid ${sm.sobra < 0 ? 'bad' : 'good'}">${money(sm.sobra)}</div><div class="hint">depois de ${money(sm.aVir)} a pagar</div></div>
        </div>
        <div class="stackbar" aria-hidden="true">${[[sm.gastos, 'c-var'], [sm.aVir, 'c-fixo'], [sm.guardado, 'c-good']].map(([v, c], i, arr) => { const antes = arr.slice(0, i).reduce((a, [x]) => a + Math.max(0, x), 0); const tot = sm.salario + sm.saldoAntes; const w = Math.max(0, Math.min(100 - (antes / tot) * 100, (Math.max(0, v) / tot) * 100)); return `<i class="${c}" style="width:${w.toFixed(1)}%"></i>`; }).join('')}</div>
        <div class="small ink2" style="margin-top:8px">${money(sm.gastos)} gastos${sm.aVir ? ` · ${money(sm.aVir)} a pagar` : ''}${sm.guardado ? ` · ${money(sm.guardado)} guardados` : ''}</div>
        ${sm.faturasPagas || sm.faturasAPagar ? `<div class="small ink2" style="margin-top:4px">Faturas do mês: ${money(sm.faturasPagas + sm.faturasAPagar)}${sm.faturasAPagar ? ` (${money(sm.faturasAPagar)} a pagar)` : ' (pagas)'}</div>` : ''}
        ${sm.daReserva ? `<div class="small ink2" style="margin-top:4px">${money(sm.daReserva)} pagos com dinheiro guardado este mês: saiu das metas, não do salário.</div>` : ''}
        ${sm.noCartao ? `<div class="small ink2" style="margin-top:4px">${money(sm.noCartao)} comprados no cartão este mês: saem quando a fatura for paga.</div>` : ''}
        ${sm.sobra < 0 ? `<div class="small bad" style="margin-top:6px">${money(-sm.sobra)} acima do salário este mês.</div>` : ''}
        ${sm.freela ? `<div class="small good" style="margin-top:6px">+ ${money(sm.freela)} de freela, à parte: esse é para guardar.</div>` : ''}
        ${sm.reembolso ? `<div class="small ink2" style="margin-top:6px">${money(sm.reembolso)} de reembolso este mês (já descontado dessas compras).</div>` : ''}
        <button class="link" data-act="saldoantes" style="margin-top:6px">${sm.saldoAntes ? `Inclui ${money(sm.saldoAntes)} que já estavam na conta antes do salário · editar` : 'Já tinha dinheiro na conta antes do salário? Coloque aqui'}</button>
        ${sm.recebido ? '' : '<button class="link" data-act="recebi">O salário caiu? Toque para registrar</button>'}
      </div>`;
  // every bill still to pay this month, one tap each
  const ap = p === 'mes' ? C.aPagarDoMes(ix, mes, hoje) : [];
  const temFatura = ap.some(x => x.tipo === 'fatura');
  const aPagarCard = !ap.length ? '' : `<div class="card">
      <div class="card-title"><h3>A pagar</h3><span class="small ink2">${ap.length} ${ap.length === 1 ? 'conta' : 'contas'}</span></div>
      <div class="list">${ap.map(x => {
        const sub = x.tipo === 'fatura'
          ? `fatura · ${x.status === 'atrasada' ? '<span class="bad">atrasada</span>' : `vence ${esc(fmtDateShort(x.vence))}`}${x.status === 'aberta' ? ' · ainda aberta' : ''}`
          : x.tipo === 'parcela' ? `parcela ${x.i} de ${x.n} · ${esc(fmtDateShort(x.vence))}${x.daMeta ? ' · da reserva' : ''}`
          : x.porVez ? `diária ${x.pagas + 1} de ${x.vezes}${x.vence ? ` · ${esc(fmtDateShort(x.vence))}` : ''}`
          : x.ref ? `diárias de ${esc(fmtMonthShort(x.ref))} · vence ${esc(fmtDateShort(x.vence))}`
          : `vence ${esc(fmtDateShort(x.vence))}`;
        if (x.tipo === 'guardar') return `<div class="item"><button class="grow" data-act="editfixo" data-id="${x.id}" style="border:0;background:none;text-align:left;padding:0"><div class="t">${esc(x.nome)}</div><div class="s">guardar · ${esc(fmtDateShort(x.vence))}</div></button><div class="amt">${money(x.valor)}</div><span class="tag good">auto</span></div>`;
        if (x.tipo === 'parcela') return `<div class="item"><button class="grow" data-act="edit" data-id="${x.id}" style="border:0;background:none;text-align:left;padding:0"><div class="t">${esc(x.nome)}</div><div class="s">${sub}</div></button><div class="amt">${money(x.valor)}</div><span class="tag">auto</span></div>`;
        return `<div class="item">
          <button class="grow" data-act="${x.tipo === 'fatura' ? 'pagarfatura' : 'pagar'}" data-id="${x.id}" ${x.tipo === 'fatura' ? `data-vence="${x.vence}"` : ''} style="border:0;background:none;text-align:left;padding:0">
            <div class="t">${esc(x.nome)}</div><div class="s">${sub}</div></button>
          <div class="amt">${x.varia ? '~' : ''}${money(x.valor)}</div>
          ${x.varia ? `<button class="btn small" data-act="pagar" data-id="${x.id}">Paguei</button>` : `<button class="btn small" data-act="paguei" data-k="${x.tipo}" data-id="${x.id}" data-v="${x.valor}" ${x.vence ? `data-vence="${x.vence}"` : ''}>Paguei</button>`}
        </div>`;
      }).join('')}</div>
      ${temFatura ? '<div class="hint" style="margin-top:8px">As faturas que vencem este mês já estão no total. Ao pagar, elas saem de "a pagar" e vão para "gastos".</div>' : ''}
      ${ap.some(x => x.tipo === 'parcela' || x.tipo === 'guardar') ? '<div class="hint" style="margin-top:8px">O que tem "auto" sai sozinho na data: parcelas fora do cartão e o guardar automático (esse vira guardado no dia). Não precisa tocar em Paguei.</div>' : ''}
    </div>`;
  const d = diagPeriodo(hoje);
  const orc = C.orcamentoDoMes(ix, mes, hoje);
  const fr = C.faturasResumo(ix, hoje, 1);
  const proxFat = fr.porCartao.flatMap(c => c.faturas.filter(f => f.falta > 0 && f.status !== 'futura' && f.status !== 'aberta'))
    .sort((a, b) => (a.vence < b.vence ? -1 : 1))[0];

  const avisos = [];
  // card ceiling: warn from 80%
  const tetoV = D.settings().tetoCartao || 0;
  const dTeto = C.diagnostico(D.settings().diagnosticoInicio, hoje);
  if (p === 'mes' && tetoV > 0 && (!dTeto || dTeto.concluido)) {
    const t = C.tetoDoCartao(ix, hoje, tetoV);
    if (t.alerta) avisos.push(notice(t.alerta === 'passou' ? `<b>Passou do teto do cartão</b> em ${money(-t.livre)}: a próxima fatura já está em ${money(t.total)}.` : `<b>Teto do cartão em ${esc(fmtPct(t.pct))}</b>: ainda cabem ${money(t.livre)} até a fatura fechar.`, { ic: 'card', kind: t.alerta === 'passou' ? 'bad' : 'warn', act: 'go', data: 'data-to="#/cartoes"' }));
  }
  const repetidos = p === 'mes' ? C.pagamentosRepetidos(ix, mes) : [];
  if (repetidos.length) avisos.push(notice(`<b>${repetidos.length} ${repetidos.length === 1 ? 'assinatura do cartão também marcada como paga' : 'assinaturas do cartão também marcadas como pagas'}</b> (${money(repetidos.reduce((a, l) => a + l.valor, 0))}). A fatura já paga. <b>Toque para tirar as repetidas.</b>`, { ic: 'alert', kind: 'warn', act: 'apagarrepetidos' }));
  const pend = C.pendentes(ix);
  if (pend.length) avisos.push(notice(`<b>${pend.length} ${pend.length === 1 ? 'pendente' : 'pendentes'}</b> para classificar`, { ic: 'inbox', act: 'go', data: 'data-to="#/pendentes"' }));
  for (const f of C.rendasDoMes(ix, mes).pendentes) avisos.push(notice(`Freela de ${money(f.valor)}: <b>guardar agora?</b>`, { ic: 'sprout', kind: 'good', act: 'freela', data: `data-id="${f.id}"` }));
  const ult = D.settings().ultimaAtividade;
  if (ult && Date.now() - Date.parse(ult) > 3 * 86400000) avisos.push(notice('Nada registrado há 3 dias. <b>Anotou tudo?</b>', { ic: 'clock', act: 'add' }));

  let diagCard = '';
  if (d && !d.concluido) {
    diagCard = `<button class="card diag" data-act="go" data-to="#/diagnostico">
      <div class="row between"><span class="step">Mês de diagnóstico</span>${icon('right', 'chev')}</div>
      <div class="h3" style="margin:4px 0 10px">Dia ${d.dia} de ${d.dias}</div>
      ${bar(d.dia, d.dias, { cls: 'x', lg: true })}
      <div class="small ink2" style="margin-top:8px">Só registre tudo. Sem orçamento ainda, sem culpa.</div>
    </button>`;
  } else if (d && !orc) {
    diagCard = `<button class="card diag" data-act="go" data-to="#/diagnostico">
      <div class="row between"><span class="step">Diagnóstico pronto</span>${icon('right', 'chev')}</div>
      <div class="h3" style="margin:4px 0 6px">Veja para onde seu dinheiro vai</div>
      <div class="small ink2">Sua sugestão de orçamento está pronta, com base no que aconteceu de verdade.</div>
    </button>`;
  }

  const cobCard = cob.semBase
    ? notice('Coloque seu <b>salário</b> para ver se ele cobre todas as contas fixas.', { ic: 'coins', act: 'base' })
    : `<button class="card tight" data-act="go" data-to="#/diagnostico" style="width:100%;text-align:left">
        <div class="row between"><b>Salário x contas que se repetem</b><span class="tag ${cob.ok ? 'good' : 'bad'}">${cob.ok ? 'cobre' : 'não cobre'}</span></div>
        <div style="margin:10px 0 6px">${bar(cob.recorrente, cob.base, { lg: true })}</div>
        <div class="small ink2">Contas fixas e parcelas usam <b>${esc(fmtPct(cob.pct))}</b> do salário.${cob.usoFreela > 0 ? ` <span class="bad">${money(cob.usoFreela)} do freela foi para o dia a dia.</span>` : cob.freela > 0 ? ' Freela money is free to be saved.' : ''}</div>
      </button>`;

  const html = `
    <div class="hello-row">
      <div><h1 class="h1">Oi, ${esc(D.nome())} ${icon('sun')}</h1><div class="sub">keeping up with my girls' math ${icon('heart')}</div></div>
      <div class="row" style="gap:0">
        <button class="icon-btn" data-act="ocultar" aria-label="${ocultar ? 'Show values' : 'Hide values'}">${icon(ocultar ? 'eyeoff' : 'eye')}</button>
        <button class="icon-btn" data-act="go" data-to="#/ajustes" aria-label="Ajustes">${icon('gear')}</button>
      </div>
    </div>
    <div class="seg soft" style="margin-bottom:14px">
      ${[['mes', 'Este mês'], ['ant', 'Mês passado'], ['ano', 'Este ano']].map(([k, l]) => `<button class="${p === k ? 'on' : ''}" data-act="periodo" data-v="${k}">${l}</button>`).join('')}
    </div>
    <div class="stack">
      ${sobraCard}
      ${p === 'mes' && orc ? (() => {
        // the same numbers as Acompanhar: free for choices, then choices and essentials
        const a = C.acompanhamentoDoMes(ix, mes, hoje);
        const totEsc = a.livreEscolhas + a.gastoEsc;
        const totEss = a.reservaEss + a.gastoEss;
        const linha = (nome, g, t, cls) => `<div style="margin-top:10px"><div class="row between small"><b>${nome}</b><span class="num nowrap">${money(g, { short: true })} <span class="muted">de ${money(Math.max(0, t), { short: true })}</span></span></div>
          <div class="pbar ${cls}" style="margin:5px 0 0"><i style="width:${(t > 0 ? Math.min(100, Math.max(g > 0 ? 3 : 0, (g / t) * 100)) : 0).toFixed(1)}%"></i></div></div>`;
        const esc2 = a.gastoEsc > totEsc ? 'passou' : a.gastoEsc > totEsc * a.ritmo ? 'atencao' : '';
        return `<button class="card" data-act="go" data-to="#/acompanhar" style="width:100%;text-align:left">
          <div class="card-title"><h3>Orçamento</h3><span class="link">Ver tudo</span></div>
          ${a.resta < 0 ? `<div class="mid bad">Passou ${money(-a.resta)}</div><div class="small ink2">Por enquanto, só o essencial.</div>`
            : `<div class="small ink2">Livre para escolhas</div><div class="mid ${a.livreEscolhas < 0 ? 'bad' : ''}">${money(a.livreEscolhas)}</div>
              ${a.porDiaPode != null && a.livreEscolhas >= 0 ? `<div class="small"><b>${money(a.porDiaPode)} por dia</b> <span class="ink2">nos ${a.restam} ${a.restam === 1 ? 'dia que falta' : 'dias que faltam'}</span></div>` : ''}`}
          ${linha('Escolhas', a.gastoEsc, totEsc, esc2)}
          ${totEss ? linha('Essenciais', a.gastoEss, totEss, `ess ${a.gastoEss > totEss ? 'acima' : ''}`) : ''}
        </button>`;
      })() : ''}
      ${aPagarCard}
      ${avisos.join('')}
      ${diagCard}
      <div class="card spend">
        <div>
          <div class="lbl">Total gasto</div>
          <div class="big">${money(r.total)}</div>
          ${chg}
        </div>
        <div class="minibars" aria-hidden="true">${serie.map((v, i) => `<i class="${i === hl && p !== 'ano' ? 'hl' : ''}" style="height:${Math.max(4, Math.round((v / maxS) * 100))}%"></i>`).join('')}</div>
      </div>
      <div class="tiles3">
        <div class="t3 inc"><div class="l">Entradas</div><div class="n">${money(r.renda, { short: true })}</div></div>
        <div class="t3 exp"><div class="l">Gastos</div><div class="n">${money(r.total, { short: true })}</div></div>
        <button class="t3 sav" data-act="guardar" style="border:0;text-align:left;font:inherit;color:inherit"><div class="l">Guardado</div><div class="n">${money(r.guardado, { short: true })}</div></button>
      </div>
      ${p === 'mes' && !r.guardado && sm.sobra > 0 && sm.salario > 0 ? notice(`Nada guardado ainda este mês. <b>Separar um pouco agora?</b> Só conta como guardado o que vai para a poupança ou uma meta.`, { ic: 'sprout', kind: 'good', act: 'guardar' }) : ''}
      ${cobCard}
      ${fr.porCartao.length ? `<button class="card tight" data-act="go" data-to="#/cartoes" style="width:100%;text-align:left">
        <div class="row between"><b>Faturas acumuladas</b>${fr.atrasado ? '<span class="tag bad">atrasada</span>' : icon('right', 'chev')}</div>
        <div class="mid ${fr.atrasado ? 'bad' : ''}" style="margin:6px 0 2px">${money(fr.deve)}</div>
        <div class="small ink2">${proxFat ? `Próxima: ${money(proxFat.falta)} no ${esc(proxFat.cartao.nome)}, vence ${esc(fmtDate(proxFat.vence))}` : 'Nada para pagar agora.'}</div>
      </button>` : ''}
      ${orc && p !== 'mes' ? `<button class="card tight" data-act="go" data-to="#/acompanhar" style="width:100%;text-align:left">
        <div class="row between"><b>Orçamento de ${esc(fmtMonth(mes))}</b>${icon('right', 'chev')}</div>
        <div style="margin:10px 0 6px">${bar(orc.gasto, orc.limite, { lg: true })}</div>
        <div class="small ink2">${orc.resta >= 0 ? `resta ${money(orc.resta)} de ${money(orc.limite)}` : `<span class="bad">${money(-orc.resta)} acima do orçamento</span>`}</div>
      </button>` : ''}
      <div class="card">
        <div class="card-title"><h3>Gastos por categoria</h3><button class="link" data-act="go" data-to="#/diagnostico">Ver tudo</button></div>
        ${sl.length ? `<div class="donut-wrap">${donut(sl, money(r.total, { short: true }), p === 'ano' ? 'este ano' : p === 'ant' ? 'mês passado' : 'este mês')}${legend(sl)}</div>` : emptyArt('Nenhum gasto ainda. Toque no + para anotar o primeiro.')}
      </div>
      <div class="card">
        <div class="card-title"><h3>Metas</h3><button class="link" data-act="go" data-to="#/metas">Ver tudo</button></div>
        ${top.length ? `<div class="stack-sm">${top.map(x => goalCard(ix, x.m, mes, { compact: true })).join('')}</div>` : `<button class="btn outline small" data-act="novameta" style="width:100%">${icon('plus')} Criar uma meta</button>`}
      </div>
    </div>`;
  return { html };
}

// ================================================================ Lançamentos

// Lançamentos "Por categoria": every group with its subcategories and what
// went to each this month. Tapping one lists its purchases, to move them.
const SEM_CAT = '__sem';
function porCategoria(ix, cm, mes) {
  const { de, fim } = C.periodoDoMes(mes);
  const itens = C.gastosEntre(ix, de, fim).filter(i => !i.reembolso && i.valor > 0);
  if (!itens.length) return emptyArt('Nenhum gasto neste mês.');
  const tot = new Map();
  const qtd = new Map();
  let sem = 0; let semN = 0;
  for (const i of itens) {
    if (!i.catId || !cm.get(i.catId)) { sem += i.valor; semN++; continue; }
    tot.set(i.catId, (tot.get(i.catId) || 0) + i.valor);
    qtd.set(i.catId, (qtd.get(i.catId) || 0) + 1);
  }
  const grupos = new Map();
  for (const [id] of tot) {
    const r = C.raiz(cm, id);
    if (!grupos.has(r)) grupos.set(r, []);
    if (r !== id) grupos.get(r).push(id);
  }
  const n = (k) => `${k} ${k === 1 ? 'compra' : 'compras'}`;
  const totalG = (r) => (tot.get(r) || 0) + grupos.get(r).reduce((a, id) => a + tot.get(id), 0);
  const linhaSub = (id, rotulo, aviso = '') => { const k = id.replace(/^=/, ''); return `<button class="catrow cr sub" data-act="catfiltro" data-id="${id}"><span></span><div class="name"><span>${esc(rotulo)}</span><span class="small ${aviso ? 'bad' : 'muted'}">${n(qtd.get(k))}${aviso ? ` · ${aviso}` : ''}</span></div><span class="amt">${money(tot.get(k))}</span>${icon('right', 'chev')}</button>`; };
  const cards = [...grupos.keys()].sort((a, b) => totalG(b) - totalG(a)).map(r => {
    const c = cm.get(r);
    const subs = grupos.get(r).sort((a, b) => tot.get(b) - tot.get(a));
    const temFilhos = [...cm.values()].some(x => x.pai === r && !x.arquivada);
    return `<div class="card tight">
      <button class="catrow cr" data-act="catfiltro" data-id="${r}"><div class="icirc sm ${tone(r)}">${catIcon(c)}</div><div class="name"><b>${esc(c.nome)}</b>${c.arquivada ? ' <span class="tag warn">arquivada</span>' : ''}</div><span class="amt"><b>${money(totalG(r))}</b></span>${icon('right', 'chev')}</button>
      ${tot.has(r) && subs.length + (temFilhos ? 1 : 0) > 0 ? linhaSub(temFilhos ? `=${r}` : r, temFilhos ? `Direto em ${c.nome}` : c.nome, temFilhos ? 'escolha uma subcategoria' : '') : ''}
      ${subs.map(id => linhaSub(id, `${cm.get(id).nome}${cm.get(id).recorrente ? ' · todo mês' : ''}${cm.get(id).arquivada ? ' (arquivada)' : ''}`)).join('')}
    </div>`;
  }).join('');
  return `<div class="stack" style="margin-top:12px">
    ${semN ? `<button class="card tight catrow cr" data-act="catfiltro" data-id="${SEM_CAT}" style="width:100%"><div class="icirc sm">${icon('dots')}</div><div class="name"><b>Sem categoria</b><span class="small bad">${n(semN)} para organizar</span></div><span class="amt">${money(sem)}</span>${icon('right', 'chev')}</button>` : ''}
    ${cards}
    <p class="hint center">Para criar, renomear ou juntar categorias: Mais → Categorias.</p>
  </div>`;
}

// One purchase to another category; the others from the same place can follow.
async function moverCategoria(id, catId) {
  const rec = D.get(id);
  if (!rec || !catId || rec.catId === catId) return;
  const ix = D.ix();
  const k = C.chave(rec.obs);
  const iguais = !k ? [] : [...(ix.lanc || []).filter(l => !l.pendente && (l.tipo === 'gasto' || l.tipo === 'fixa')), ...(ix.parc || [])]
    .filter(x => x.id !== id && x.catId !== catId && C.chave(x.obs) === k);
  await D.save({ ...rec, catId });
  const nome = C.catMap(D.ix()).get(catId)?.nome || '';
  if (iguais.length && await confirmSheet(`Mover também as outras ${iguais.length}?`, `Há mais ${iguais.length === 1 ? '1 compra' : `${iguais.length} compras`} de "${rec.obs}" em outras categorias ou meses. Todas vão para ${nome}.`, { ok: 'Mover todas', cancel: 'Só esta' })) {
    await D.saveMany(iguais.map(x => ({ ...x, catId })));
    toast(`${iguais.length + 1} compras em ${nome}`);
  } else toast(`Movida para ${nome}`);
}

export function lancamentos(ctx) {
  const ix = D.ix();
  const hoje = today();
  const mes = ctx.state.mes || thisMonth();
  const f = ctx.state.filtro || 'todos';
  const catF = ctx.state.catFiltro || null;
  const cm = C.catMap(ix);
  const pg = new Map((ix.pagto || []).map(p => [p.id, p]));
  const { de, fim } = C.periodoDoMes(mes);
  let items = [];
  if (f === 'todos' || f === 'gastos') {
    items.push(...C.gastosEntre(ix, de, fim).filter(i => !i.reembolso).map(i => ({ ...i, sinal: -1 })));
  }
  if (f === 'todos' || f === 'entradas') {
    items.push(...(ix.renda || []).filter(r => mesDe(r.data) === mes).map(r => ({ id: r.id, _k: 'renda', valor: r.valor, data: r.data, obs: r.obs, tipo: r.tipo, sinal: 1 })));
  }
  if (f === 'todos' || f === 'guardado') {
    items.push(...C.lancsDoMes(ix, mes).filter(l => l.tipo === 'invest' || l.tipo === 'aporte').map(l => ({ id: l.id, _k: 'lanc', valor: l.valor, data: l.data, obs: l.obs, metaId: l.metaId, tipo: l.tipo, voluntario: l.voluntario, sinal: 0 })));
  }
  const semCat = (i) => !i.catId || !cm.get(i.catId);
  // "=id": only what is right on that category, not its subcategories
  const exato = catF && catF.startsWith('=') ? catF.slice(1) : null;
  const catNome = catF === SEM_CAT ? 'Sem categoria' : exato ? `Direto em ${cm.get(exato)?.nome || ''}` : cm.get(catF)?.nome || '';
  if (catF === SEM_CAT) items = items.filter(semCat);
  else if (exato) items = items.filter(i => i.catId === exato);
  else if (catF) items = items.filter(i => i.catId === catF || cm.get(i.catId)?.pai === catF);
  const vista = ctx.state.txVista || 'dia';
  const porCat = vista === 'cat' && !catF;
  // grouped by the day of the purchase (a card purchase sits in the month its bill is paid)
  const diaDe = (i) => i.compra || i.data;
  items.sort((a, b) => (diaDe(a) < diaDe(b) ? 1 : diaDe(a) > diaDe(b) ? -1 : 0));
  const byDay = new Map();
  for (const i of items) { const d = diaDe(i); if (!byDay.has(d)) byDay.set(d, []); byDay.get(d).push(i); }
  const deOutroMes = items.some(i => i.compra && C.periodoDoMes(mes).de > i.compra);
  const pend = C.pendentes(ix);
  const ontem = addDays(hoje, -1);
  const dia = (d) => (d === hoje ? 'Hoje' : d === ontem ? 'Ontem' : fmtDate(d));

  // organizing a category: each purchase gets its category picker right there
  const opcoes = catF ? [...C.escolhiveis(ix, 'variavel'), ...C.escolhiveis(ix, 'fixo')].map(c => ({ id: c.id, nome: c.nome })) : [];
  const rowOrganizar = (i) => {
    const titulo = i.obs || cm.get(i.catId)?.nome || 'Gasto';
    const q = titulo.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
    return `<div class="item tx reorg" data-q="${esc(q)}">
      <button class="grow" data-act="edit" data-id="${i.id}" style="border:0;background:none;text-align:left;padding:0;min-width:0">
        <div class="t ellipsis">${esc(titulo)}</div><div class="s">${i._k === 'parc' ? `parcela ${i.i}/${i.n}` : ''}</div></button>
      <div class="amt">- ${money(i.valor)}</div>
      ${catSelect(ix, opcoes, cm.has(i.catId) ? i.catId : null, `data-catsel="${i.id}" aria-label="Categoria de ${esc(titulo)}"`)}
    </div>`;
  };
  const row = (i) => {
    if (catF && i.sinal === -1 && !i.reembolso) return rowOrganizar(i);
    const c = cm.get(i.catId);
    const meta = i.metaId ? D.get(i.metaId) : null;
    let titulo, sub, ic, key;
    if (i._k === 'renda') {
      titulo = i.obs || TIPO_RENDA[i.tipo] || 'Salário';
      sub = TIPO_RENDA[i.tipo] || 'Salário';
      ic = icon('coins'); key = 'renda';
    } else if (i.sinal === 0) {
      titulo = meta?.nome || 'Investimento';
      sub = [i.tipo === 'aporte' ? 'Meta' : 'Guardei', i.voluntario ? 'do freela' : ''].filter(Boolean).join(' · ');
      ic = i.tipo === 'aporte' ? icon('target') : icon('sprout'); key = 'guardado';
    } else {
      titulo = i.obs || c?.nome || 'Gasto';
      sub = [i.obs ? c?.nome : '', i._k === 'parc' ? `parcela ${i.i}/${i.n}` : i.grupo === 'fixo' ? 'fixo' : '', pg.get(i.pagto)?.nome || '', i.compra && i.compra !== i.data ? 'na fatura deste mês' : '', i.daMeta ? `da meta ${D.get(i.daMeta)?.nome || ''}` : '', i.pontual ? 'pontual' : ''].filter(Boolean).join(' · ');
      ic = catIcon(c); key = i.catId;
    }
    const q = `${titulo} ${sub}`.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
    const act = i._k === 'renda' ? 'editrenda' : 'edit';
    return `<button class="item tx" data-act="${act}" data-id="${i.id}" data-q="${esc(q)}">
      <div class="icirc sm ${i._k === 'renda' || i.sinal === 0 ? 'ic-c1' : tone(key)}">${ic}</div>
      <div class="grow"><div class="t ellipsis">${esc(titulo)}</div><div class="s ellipsis">${esc(sub)}</div></div>
      <div class="amt ${i.sinal > 0 ? 'in' : ''}">${i.sinal > 0 ? '+ ' : i.sinal < 0 ? '- ' : ''}${money(i.valor)}</div>
    </button>`;
  };

  const html = `
    <div class="row between" style="margin:6px 0 12px"><h1 class="h1">Lançamentos</h1><button class="icon-btn" data-act="add" aria-label="Novo lançamento">${icon('plus')}</button></div>
    <div class="stack">
      <div class="seg">${[['dia', 'Por dia'], ['cat', 'Por categoria']].map(([k, l]) => `<button class="${vista === k ? 'on' : ''}" data-act="txvista" data-v="${k}">${l}</button>`).join('')}</div>
      ${porCat ? '' : `<div class="search">${icon('search')}<input id="tx-q" type="search" placeholder="Buscar lugar, categoria ou forma de pagamento" aria-label="Buscar" value="${esc(ctx.state.busca || '')}"></div>
      <div class="seg soft">${[['todos', 'Todos'], ['entradas', 'Entradas'], ['gastos', 'Gastos'], ['guardado', 'Guardado']].map(([k, l]) => `<button class="${f === k ? 'on' : ''}" data-act="filtro" data-v="${k}">${l}</button>`).join('')}</div>`}
      ${catF ? `<button class="chip soft" data-act="catfiltro" data-id="">${catF === SEM_CAT ? icon('dots') : catIcon(cm.get(exato || catF))}${esc(catNome)} ${icon('x')}</button>
        <div class="hint">Mude a categoria direto na lista. Se houver outras compras do mesmo lugar, o app pergunta se move todas.</div>` : ''}
      ${pend.length ? notice(`<b>${pend.length} ${pend.length === 1 ? 'pendente' : 'pendentes'}</b> para classificar`, { ic: 'inbox', act: 'go', data: 'data-to="#/pendentes"' }) : ''}
    </div>
    ${monthPicker(mes)}
    ${deOutroMes ? '<p class="hint" style="margin:-4px 0 8px">Compras no cartão aparecem no mês em que a fatura é paga, com a data da compra.</p>' : ''}
    ${porCat ? porCategoria(ix, cm, mes) : `<div id="tx-list">
      ${items.length ? [...byDay.entries()].map(([d, list]) => {
        const saldo = list.reduce((a, i) => a + i.sinal * i.valor, 0);
        return `<section class="tx-day">
          <div class="dayhead"><b>${esc(dia(d))}</b><span>${saldo ? `${saldo > 0 ? '+ ' : '- '}${money(Math.abs(saldo))}` : ''}</span></div>
          <div class="card tight"><div class="list">${list.map(row).join('')}</div></div>
        </section>`;
      }).join('') : emptyArt('Nada por aqui neste mês.')}
      <div class="empty" id="tx-none" hidden>Nada encontrado.</div>
    </div>`}`;
  return {
    html,
    mount(root) {
      // on the list itself: it is redrawn each time, the view is not
      $('#tx-list', root)?.addEventListener('change', (e) => { if (e.target.dataset.catsel) moverCategoria(e.target.dataset.catsel, e.target.value || null); });
      const q = $('#tx-q', root);
      if (!q) return;
      const apply = () => {
        const t = q.value.trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
        ctx.state.busca = q.value;
        let any = false;
        for (const sec of $$('.tx-day', root)) {
          let vis = 0;
          for (const it of $$('.tx', sec)) { const ok = !t || it.dataset.q.includes(t); it.hidden = !ok; if (ok) vis++; }
          sec.hidden = vis === 0;
          if (vis) any = true;
        }
        $('#tx-none', root).hidden = any || !items.length;
      };
      q.addEventListener('input', apply);
      if (q.value) apply();
    },
  };
}

// ================================================================ Pendentes

const ORIGEM = { applepay: ['Apple Pay', 'card'], atalho: ['Atalho', 'bolt'], email: ['E-mail', 'inbox'], app: ['Salvo rápido', 'inbox'] };

export function pendentesScreen() {
  const ix = D.ix();
  const pend = C.pendentes(ix).sort((a, b) => (a.data < b.data ? -1 : 1));
  const cm = C.catMap(ix);
  const cats = [...cm.values()].filter(c => !c.arquivada);
  const mem = new Map();
  for (const l of (ix.lanc || []).filter(l => l.obs && l.catId && !l.pendente).sort((a, b) => (a.data < b.data ? -1 : 1))) mem.set(chaveDe(l.obs), l.catId);
  const lancs = (ix.lanc || []).filter(l => !l.pendente);
  // the same purchase captured twice (Apple Pay and the store's e-mail, say)
  const duplicado = (p) => p.valor > 0 && [...pend, ...lancs].some(o => o.id !== p.id && o.valor === p.valor && Math.abs(daysBetween(o.data, p.data)) <= 2);
  const html = `${topbar('Pendentes')}
    <div class="stack">
      <p class="ink2 small" style="margin:0">O que chegou do Apple Pay, dos atalhos, dos e-mails de compra ou do "salvar rápido". Só entra nas contas depois de classificado.</p>
      ${pend.length ? pend.map(p => {
        const o = ORIGEM[p.origem] || ORIGEM.app;
        const sug = p.texto ? sugerirCategoria(p.texto, mem, cats) : {};
        const dup = duplicado(p);
        return `<div class="pend-card">
          <div class="row">
            <div class="icirc">${icon(o[1])}</div>
            <div class="grow"><div class="mid">${p.valor > 0 ? money(p.valor) : '<span class="warn">Sem valor: toque e digite</span>'}</div><div class="small ink2">${esc(p.texto || 'Sem descrição')} · ${esc(fmtDate(p.data))} · ${o[0]}</div>
              ${sug.catId ? `<div class="small" style="margin-top:2px">${icon('sparkle', 'tiny-ic')} ${esc(cm.get(sug.catId)?.nome || '')}</div>` : ''}
              ${dup ? '<div class="small warn" style="margin-top:2px">Pode ser repetido: tem outro com o mesmo valor perto desta data.</div>' : ''}</div>
          </div>
          <div class="btns" style="margin-top:10px"><button class="btn small" data-act="classificar" data-id="${p.id}">Classificar</button><button class="btn small ghost" data-act="descartar" data-id="${p.id}">Descartar</button></div>
        </div>`;
      }).join('') : emptyArt('Nenhum pendente. Tudo em dia!')}
      <button class="btn outline small" data-act="sincronizar" style="width:100%">${icon('refresh')} Buscar novos da planilha</button>
    </div>`;
  return { html };
}

// ================================================================ Metas + insights

// Short, specific observations from the numbers (pt-BR).
export function insights(ix, hoje = today()) {
  const out = [];
  const mes = mesDe(hoje);
  const cm = C.catMap(ix);
  const nomeG = (g) => g.rotulo || cm.get(g.catId)?.nome || 'Pequenos gastos';
  const { de } = C.periodoDoMes(mes);
  const g = C.gotinhas(ix, addDays(hoje, -29), hoje);
  if (g.grupos[0]) {
    const x = g.grupos[0];
    out.push({ art: 'hamburguer', html: `${esc(nomeG(x))}: ${x.vezes} vezes em 30 dias, ${money(x.total)}. Em um ano, <b>${money(x.porAno)}</b>.` });
  }
  const varia = C.variacaoCategorias(ix, mes, hoje).filter(v => cm.get(v.catId)?.extra && v.antes > 0 && v.pct != null);
  const melhor = varia.filter(v => v.pct < 0 && v.agora > 0).sort((a, b) => a.pct - b.pct)[0];
  const pior = varia.filter(v => v.pct > 0 && v.diff >= 5000).sort((a, b) => b.diff - a.diff)[0];
  if (melhor) out.push({ art: 'lampada', html: `Você está gastando ${esc(fmtPct(-melhor.pct))} menos em ${esc(cm.get(melhor.catId).nome)} este mês. Continue assim!` });
  if (pior) out.push({ art: 'grafico', html: `${esc(cm.get(pior.catId).nome)} subiu ${money(pior.diff)} em relação aos mesmos dias do mês passado.` });
  const mercadinho = [...cm.values()].find(c => chaveDe(c.nome) === 'mercadinhos');
  if (mercadinho) {
    const itens = C.gastosEntre(ix, addDays(hoje, -29), hoje).filter(i => i.catId === mercadinho.id && i.valor > 0);
    const total = itens.reduce((acc, i) => acc + i.valor, 0);
    if (itens.length >= 3) out.push({ art: 'hamburguer', html: `${itens.length} idas ao mercadinho em 30 dias, ${money(total)}. Mercadinho costuma ser mais caro: uma lista para o mercado do mês ajuda a cortar essas idas.` });
  }
  const a = C.assinaturas(ix, mes, D.settings().naoAssinaturas || []);
  if (a.totalMensal > 0) out.push({ art: 'cartao', html: `Suas assinaturas somam ${money(a.totalMensal)} por mês, <b>${money(a.totalAnual)}</b> por ano.${a.detectadas.length ? ` ${a.detectadas.length} ${a.detectadas.length === 1 ? 'parece nova' : 'parecem novas'}.` : ''}` });
  const cob = C.coberturaBase(ix, mes, hoje);
  if (cob.usoFreela > 0) out.push({ art: 'grafico', html: `<span class="bad">${money(cob.usoFreela)} do freela pagou o dia a dia</span> este mês. O ideal é o salário cobrir tudo.` });
  else if (!cob.semBase && !cob.ok) out.push({ art: 'casa', html: `As contas fixas e parcelas passam do salário em ${money(-cob.sobra)}. Vale rever o que dá para cortar.` });
  const r = C.resumoEntre(ix, de, hoje);
  if (r.total > 0) out.push({ art: 'mapa', html: `Seu custo por dia este mês é ${money(r.porDia)}. Só os variáveis: ${money(r.variavelPorDia)} por dia.` });
  return out;
}

function insightRows(list) {
  return list.map(x => `<div class="card tight insight"><img class="art-img" src="assets/art/sketch/${x.art}.png" alt=""><div class="small">${x.html}</div><span></span></div>`).join('');
}

export function metasScreen(ctx) {
  const ix = D.ix();
  const mes = thisMonth();
  const aba = ctx.state.metasAba || 'ativas';
  const all = ix.meta || [];
  const lista = all.filter(m => (aba === 'ativas' ? !m.arquivada : m.arquivada));
  const ins = insights(ix).slice(0, 3);
  const html = `
    <div class="row between" style="margin:6px 0 12px"><h1 class="h1">Metas</h1><button class="icon-btn" data-act="novameta" aria-label="Nova meta" style="background:var(--accent-soft);color:var(--primary)">${icon('plus')}</button></div>
    <div class="stack">
      <div class="seg soft">${[['ativas', 'Ativas'], ['concluidas', 'Concluídas']].map(([k, l]) => `<button class="${aba === k ? 'on' : ''}" data-act="metasaba" data-v="${k}">${l}</button>`).join('')}</div>
      ${lista.length ? lista.map(m => goalCard(ix, m, mes)).join('') : emptyArt(aba === 'ativas' ? 'Nenhuma meta ainda. Que tal uma viagem?' : 'Nenhuma meta concluída ainda.', 'aviao')}
      ${ins.length ? `<div class="card-title" style="margin:22px 0 0"><h3>Insights</h3><button class="link" data-act="go" data-to="#/diagnostico">Ver todos</button></div>${insightRows(ins)}` : ''}
    </div>`;
  return { html };
}

export function metaScreen(ctx, id) {
  const ix = D.ix();
  const m = D.get(id);
  if (!m || m.excluidoEm) return { html: `${topbar('Meta')}<div class="empty">Meta não encontrada.</div>` };
  const mes = thisMonth();
  const p = C.metaProgresso(ix, m, mes);
  const months = [];
  for (let i = 11; i >= 0; i--) months.push(addMonths(mes, -i));
  const pts = months.map(mm => ({ label: monthLabel(mm), value: [...p.porMesHist.entries()].filter(([k]) => k <= mm).reduce((a, [, v]) => a + v, 0) }));
  const html = `${topbar('', { right: `<button class="icon-btn" data-act="editmeta" data-id="${m.id}" aria-label="Editar">${icon('dots')}</button>` })}
    <div class="center stack-sm">
      <div class="goal" style="display:block"><div class="art" style="width:110px;height:110px;margin:0 auto">${metaArt(m.icone)}</div></div>
      <h1 class="h1" style="margin-top:10px">${esc(m.nome)}</h1>
      ${m.frase ? `<div class="ink2">${esc(m.frase)}</div>` : ''}
    </div>
    <div class="stack" style="margin-top:16px">
      <div class="card">
        <div><span class="mid">${money(p.guardado)}</span> <span class="muted">de ${money(m.alvo || 0)}</span></div>
        <div class="row" style="margin-top:12px"><div class="grow">${bar(p.guardado, m.alvo || 1, { cls: 'dark', lg: true })}</div><b>${pct(p.pct)}</b></div>
        <div class="tiles" style="margin-top:14px">
          <div class="tile">${icon('calendar')}<div>Meta até<b>${m.prazo ? esc(fmtMonthShort(m.prazo)) : 'sem prazo'}</b></div></div>
          <div class="tile">${icon('coins')}<div>${p.porMes ? 'Precisa por mês' : 'Por mês'}<b>${money(p.porMes || m.aporteMensal || 0)}</b></div></div>
        </div>
      </div>
      <div class="card"><div class="card-title"><h3>Evolução</h3></div>
        ${barChart(pts, { height: 150, line: m.alvo || null, lineLabel: fmtMoney(m.alvo || 0, { short: true }), fmt: (v) => fmtMoney(v), hl: 11 })}
      </div>
      ${p.aportes.length ? `<div class="card"><div class="card-title"><h3>Aportes</h3></div><div class="list">${p.aportes.slice().sort((a, b) => (a.data < b.data ? 1 : -1)).slice(0, 12).map(a => `
        <button class="item" data-act="edit" data-id="${a.id}"><div class="grow"><div class="t">${esc(fmtDate(a.data))}</div><div class="s">${a.voluntario ? 'do freela' : esc(a.obs || '')}</div></div><div class="amt">${money(a.valor)}</div></button>`).join('')}</div></div>` : ''}
      ${p.usos.length ? `<div class="card"><div class="card-title"><h3>Usado</h3><span class="small ink2">${money(p.usado)}</span></div><div class="list">${p.usos.slice(0, 12).map(u => `
        <button class="item" data-act="edit" data-id="${u.id}"><div class="grow"><div class="t">${esc(u.obs || D.get(u.catId)?.nome || 'Gasto')}</div><div class="s">${esc(fmtDate(u.data))} · ${esc(D.get(u.catId)?.nome || '')}</div></div><div class="amt">- ${money(u.valor)}</div></button>`).join('')}</div></div>` : ''}
      <button class="btn" data-act="aportar" data-id="${m.id}">Adicionar valor</button>
    </div>`;
  return { html };
}

// ================================================================ Diagnóstico

export function diagnosticoScreen(ctx) {
  const ix = D.ix();
  const hoje = today();
  const mes = mesDe(hoje);
  const cm = C.catMap(ix);
  const d = diagPeriodo(hoje);
  const aba = ctx.state.diagAba || (d && !d.concluido ? 'diag' : 'mes');
  let de, ate, rot;
  if (aba === 'diag' && d) { de = d.de; ate = d.ate; rot = d.concluido ? `${fmtDate(d.inicio)} a ${fmtDate(d.fim)}` : `desde ${fmtDate(d.inicio)}`; }
  else if (aba === 'ant') { const m = addMonths(mes, -1); ({ de, ate } = C.periodoDoMes(m)); rot = fmtMonth(m); }
  else { ({ de, ate } = C.periodoDoMes(mes, hoje)); rot = `${fmtMonth(mes)} até hoje`; }

  const r = C.resumoEntre(ix, de, ate);
  const g = C.gotinhas(ix, de, ate);
  const a = C.assinaturas(ix, aba === 'ant' ? addMonths(mes, -1) : mes, D.settings().naoAssinaturas || []);
  const cob = C.coberturaBase(ix, mes, hoje);
  const sob = C.sobrouPorMes(ix, mes, 6, hoje);
  const orc = C.orcamentoDoMes(ix, mes, hoje);
  const nomeG = (x) => x.rotulo || cm.get(x.catId)?.nome || 'Sem categoria';
  const p = (v) => (r.total ? Math.round((v * TOTAL_BPS) / r.total) : 0);
  const w = (v) => (r.total ? ((v / r.total) * 100).toFixed(1) : 0);

  const status = d ? (d.concluido
    ? notice(`Diagnóstico concluído em ${esc(fmtDate(d.fim))}. Agora dá para montar um orçamento com o que aconteceu de verdade.`, { ic: 'check', kind: 'good' })
    : `<div class="card diag"><div class="step">Mês de diagnóstico</div><div class="h3" style="margin:4px 0 10px">Dia ${d.dia} de ${d.dias}</div>${bar(d.dia, d.dias, { cls: 'x', lg: true })}
        <div class="small ink2" style="margin-top:8px">Só registre tudo. Faltam ${d.faltam} ${d.faltam === 1 ? 'dia' : 'dias'} para a sugestão de orçamento.</div></div>`)
    : '';

  // --- suggested budget
  let sugestao = '';
  if (!d || !d.concluido) {
    sugestao = `<div class="card lock">${icon('lock')}<h3 class="h3" style="margin:6px 0">Orçamento sugerido</h3>
      <p class="small" style="margin:0">Libera no fim do diagnóstico${d ? `, em ${esc(fmtDate(addDays(d.fim, 1)))}` : ''}. Primeiro a gente entende, depois planeja.</p></div>`;
  } else {
    sugestao = `<button class="card" data-act="go" data-to="#/orcamento" style="width:100%;text-align:left">
      <div class="card-title"><h3>${orc ? 'Orçamento ativo' : 'Orçamento sugerido pronto'}</h3><span class="link">Abrir</span></div>
      <div class="small ink2">${orc ? 'Ajuste categoria por categoria na aba Orçamento.' : 'Na aba Orçamento, toque em "Começar pelo diagnóstico" e ajuste cada categoria vendo os totais mudarem.'}</div></button>`;
  }

  const html = `${topbar('Diagnóstico')}
    <div class="stack">
      ${status}
      <div class="seg soft">${[...(d ? [['diag', 'Diagnóstico']] : []), ['mes', 'Este mês'], ['ant', 'Mês passado']].map(([k, l]) => `<button class="${aba === k ? 'on' : ''}" data-act="diagaba" data-v="${k}">${l}</button>`).join('')}</div>
      <div class="small muted center">${esc(rot)}</div>

      <div class="card">
        <div class="card-title"><h3>Para onde foi</h3></div>
        <div class="big">${money(r.total)}</div>
        <div class="small ink2" style="margin:6px 0 14px">${money(r.porDia)} por dia · só os variáveis: ${money(r.variavelPorDia)} por dia</div>
        <div class="stackbar" aria-hidden="true"><i class="c-fixo" style="width:${w(r.fixo)}%"></i><i class="c-parc" style="width:${w(r.parcelas)}%"></i><i class="c-var" style="width:${w(r.variavel)}%"></i></div>
        <div style="margin-top:10px">
          <div class="kv"><span><i class="sw c-fixo"></i>Fixos</span><span>${money(r.fixo)} <span class="muted">${pct(p(r.fixo))}</span></span></div>
          <div class="kv"><span><i class="sw c-parc"></i>Parcelas</span><span>${money(r.parcelas)} <span class="muted">${pct(p(r.parcelas))}</span></span></div>
          <div class="kv"><span><i class="sw c-var"></i>Variáveis</span><span>${money(r.variavel)} <span class="muted">${pct(p(r.variavel))}</span></span></div>
        </div>
      </div>

      <div class="card">
        <div class="card-title"><h3>Gotinhas</h3><span class="tag">até ${esc(fmtMoney(g.limite, { short: true }))} cada</span></div>
        <p class="small ink2" style="margin:0 0 6px">Pequenos gastos que se repetem. Sozinhos parecem nada; juntos, <b>${money(g.porMes)} por mês</b> e <b>${money(g.porAno)} por ano</b>.</p>
        ${g.grupos.length ? `<div>${g.grupos.slice(0, 8).map(x => `<div class="drop-row">
          <div class="icirc sm ${tone(x.catId)}">${catIcon(cm.get(x.catId))}</div>
          <div class="grow"><div class="t ellipsis">${esc(nomeG(x))}</div><div class="s">${x.vezes}x · média ${esc(fmtMoney(x.media))}</div></div>
          <div class="r"><div class="t">${money(x.total)}</div><div class="s">≈ ${esc(fmtMoney(x.porAno, { short: true }))}/ano</div></div>
        </div>`).join('')}</div>` : '<div class="small muted">Ainda não apareceu nenhum hábito repetido. Escreva o lugar em cada gasto para ele aparecer aqui.</div>'}
      </div>

      <div class="card">
        <div class="card-title"><h3>Assinaturas</h3><button class="link" data-act="novaassinatura">${icon('plus')} Nova</button></div>
        <div class="row between" style="margin-bottom:6px"><span class="mid">${money(a.totalMensal)}<span class="small muted"> /mês</span></span><span class="small ink2">${money(a.totalAnual)} por ano</span></div>
        ${a.registradas.map(x => `<button class="item" data-act="editfixo" data-id="${x.fixo.id}"><div class="icirc sm ic-c3">${icon('repeat')}</div><div class="grow"><div class="t">${esc(x.fixo.nome)}</div><div class="s">${x.fixo.anual ? 'anual' : `todo dia ${x.fixo.diaVenc || '?'}`}</div></div><div class="amt">${money(x.mensal)}</div></button>`).join('')}
        ${a.detectadas.length ? `<div class="small muted" style="margin-top:10px">Parecem assinaturas (mesmo valor, todo mês). Toque para salvar, marcar como cancelada ou dizer que não é:</div>${a.detectadas.map(x => `<button class="item" data-act="assinaturadet" data-chave="${esc(x.chave)}" data-nome="${esc(x.nome)}" data-valor="${x.valor}" data-dia="${x.dia}" data-cat="${x.catId || ''}">
          <div class="icirc sm ic-c2">${icon('search')}</div>
          <div class="grow"><div class="t">${esc(x.nome)} · ${money(x.valor)}</div><div class="s">${x.cobranca ? `cobrança do cartão${x.parcela ? ` · parcela ${x.parcela}` : ''}` : `${x.meses} meses`} · ${esc(fmtMoney(x.anual, { short: true }))}/ano</div></div>${icon('right', 'chev')}</button>`).join('')}` : ''}
        ${!a.registradas.length && !a.detectadas.length ? '<div class="small muted">Nenhuma assinatura ainda.</div>' : ''}
      </div>

      <div class="card">
        <div class="card-title"><h3>Salário x contas que se repetem</h3></div>
        ${cob.semBase ? notice('Coloque seu <b>salário</b> para conferir se ele cobre todas as contas fixas.', { ic: 'coins', act: 'base' }) : `
        ${bar(cob.recorrente, cob.base, { lg: true })}
        <div style="margin-top:10px">
          <div class="kv"><span>Salário</span><span>${money(cob.base)}</span></div>
          <div class="kv"><span>Fixos e assinaturas</span><span>- ${money(cob.fixos)}</span></div>
          <div class="kv"><span>Parcelas do mês</span><span>- ${money(cob.parcelas)}</span></div>
          <div class="kv total"><span>Sobra do salário para o dia a dia</span><span class="${cob.sobra < 0 ? 'bad' : ''}">${money(cob.sobra)}</span></div>
        </div>
        <p class="small" style="margin:10px 0 0">${cob.ok ? `<span class="good">${icon('check')} O salário cobre tudo que se repete (${esc(fmtPct(cob.pct))}).</span>` : '<span class="bad">As contas que se repetem passam do salário.</span>'}
          ${cob.usoFreela > 0 ? `<br><span class="bad">Este mês ${money(cob.usoFreela)} do freela foi para o dia a dia.</span>` : cob.freela > 0 ? '<br>O freela deste mês está livre para ser guardado.' : ''}</p>`}
      </div>

      <div class="card">
        <div class="card-title"><h3>Quanto sobrou de verdade</h3></div>
        ${barChart(sob.map(x => ({ label: monthLabel(x.mes), value: Math.max(0, x.sobrou) })), { height: 120, fmt: (v) => fmtMoney(v), hl: 5 })}
        <table class="table" style="margin-top:8px"><tr><th>Mês</th><th class="r">Entrou</th><th class="r">Saiu</th><th class="r">Sobrou</th></tr>
          ${sob.slice().reverse().map(x => `<tr><td>${esc(fmtMonthShort(x.mes))}</td><td class="r">${money(x.renda, { short: true })}</td><td class="r">${money(x.gastos, { short: true })}</td><td class="r ${x.sobrou < 0 ? 'bad' : 'good'}">${money(x.sobrou, { short: true })}${x.taxa != null ? ` <span class="muted small">${esc(fmtPct(x.taxa))}</span>` : ''}</td></tr>`).join('')}
        </table>
        <p class="hint" style="margin:8px 0 0">Entrou: salário e freelas. Saiu: todos os gastos, fixos e parcelas. O mês atual vai até hoje.</p>
      </div>

      ${(() => {
        const comItens = (ix.lanc || []).filter(l => Array.isArray(l.itens) && !l.pendente && l.data >= de && l.data <= ate);
        if (!comItens.length) return '';
        const m = porTipo(comItens);
        const tot = [...m.values()].reduce((a, v) => a + v, 0);
        return `<div class="card">
          <div class="card-title"><h3>No supermercado, por tipo</h3><span class="tag">${comItens.length} ${comItens.length === 1 ? 'nota' : 'notas'}</span></div>
          ${[...m.entries()].sort((a, b) => b[1] - a[1]).map(([t, v], i) => `<div class="catrow" style="cursor:default"><span></span><div class="name"><span>${esc(t)}</span></div><div class="val">${money(v)} <span class="muted">${pct(tot ? Math.round((v * TOTAL_BPS) / tot) : 0)}</span></div><div class="bar"><i style="width:${tot ? ((v / tot) * 100).toFixed(1) : 0}%;background:${PALETA[i % PALETA.length]}"></i></div></div>`).join('')}
          <p class="hint" style="margin:8px 0 0">Das compras com a nota lida pelo QR code.</p>
        </div>`;
      })()}
      <div class="card">
        <div class="card-title"><h3>Por categoria</h3></div>
        <div class="list">${[...C.porGrupo(r.porCat, cm).entries()].sort((x, y) => y[1] - x[1]).map(([catId, v], i) => {
          const subs = [...r.porCat.entries()].filter(([k]) => k && cm.get(k)?.pai === catId).sort((x, y) => y[1] - x[1]);
          return `<button class="catrow" data-act="vercat" data-id="${catId || ''}">
          ${catIcon(cm.get(catId))}<div class="name"><span>${esc(cm.get(catId)?.nome || 'Sem categoria')}</span>${cm.get(catId)?.extra ? '<span class="tag">extra</span>' : ''}</div>
          <div class="val">${money(v)} <span class="muted">${pct(p(v))}</span></div>
          <div class="bar"><i style="width:${w(v)}%;background:${PALETA[i % PALETA.length]}"></i></div></button>
          ${subs.map(([k, sv]) => `<button class="catrow sub" data-act="vercat" data-id="${k}"><span></span><div class="name"><span>${esc(cm.get(k).nome)}</span>${cm.get(k).extra ? '<span class="tag">extra</span>' : ''}</div>
            <div class="val">${money(sv)} <span class="muted">${pct(v ? Math.round((sv * TOTAL_BPS) / v) : 0)}</span></div></button>`).join('')}`;
        }).join('') || '<div class="small muted">Nada neste período.</div>'}</div>
      </div>

      ${sugestao}
    </div>`;
  return { html };
}

// ================================================================ Orçamento (the creator)

// Every category open; amounts typed recalculate the totals as you go.
// What is typed stays as a draft (this session) until Salvar.
function rascunhoOrc(ctx, ix, mes) {
  let ed = ctx.state.orcEdit;
  if (ed && ed.mes === mes) return ed;
  const plano = C.planoDe(ix, mes);
  const sug = sugestaoOrc(ix);
  const valores = C.temOrcamento(plano) ? { ...plano.limites } : Object.fromEntries((sug?.rows || []).map(r => [r.catId, r.sugestao]));
  ed = ctx.state.orcEdit = { mes, valores, guardar: plano?.guardar || 0, mudou: false };
  return ed;
}

function sugestaoOrc(ix, hoje = today()) {
  const d = C.diagnostico(D.settings().diagnosticoInicio, hoje);
  return d && d.concluido ? C.sugerirOrcamento(ix, d.inicio, d.fim, thisMonth()) : null;
}

const anelSimples = (pctV, cls = '', rotulo = 'do salário') => {
  const R = 15.915;
  const v = Math.max(0, Math.min(100, pctV));
  return `<div class="anel" style="width:84px;height:84px"><svg viewBox="0 0 42 42" aria-hidden="true"><circle r="${R}" cx="21" cy="21" fill="none" stroke="var(--track)" stroke-width="5"/><circle id="orc-anel" r="${R}" cx="21" cy="21" fill="none" stroke="var(--primary)" stroke-width="5" stroke-dasharray="${v.toFixed(2)} ${(100 - v).toFixed(2)}" stroke-linecap="round"/></svg><div class="c"><b id="orc-pct" class="${cls}" style="font-size:17px">${Math.round(pctV)}%</b><span class="small muted">${rotulo}</span></div></div>`;
};

export function orcamentoScreen(ctx) {
  const ix = D.ix();
  const mes = ctx.state.mes || thisMonth();
  const cm = C.catMap(ix);
  const ed = rascunhoOrc(ctx, ix, mes);
  const sug = sugestaoOrc(ix);
  const sugMap = new Map((sug?.rows || []).map(r => [r.catId, r]));
  // the real money of the month, as on Home: salary minus the card bill and the fixed bills
  const dd = C.paraODiaADia(ix, mes, mes === thisMonth() ? today() : null);
  const livre = dd.livre;
  // every category in the draft, under its group, in the usual order
  const ordem = C.catsOf(ix, 'variavel');
  const ids = ordem.map(c => c.id).filter(id => id in ed.valores);
  const grupos = [];
  for (const id of ids) {
    const r = C.raiz(cm, id);
    const g = grupos.find(x => x.id === r) || (grupos.push({ id: r, nome: r === id ? 'Outras' : cm.get(r)?.nome || '', ids: [] }), grupos[grupos.length - 1]);
    g.ids.push(id);
  }
  const variavel = ids.reduce((a, id) => a + (ed.valores[id] || 0), 0);
  // what I decide to save comes off first; the categories split the rest
  const pote = livre - (ed.guardar || 0);
  const falta = pote - variavel;
  const pctLivre = pote > 0 ? (variavel / pote) * 100 : 0;
  const faltaTxt = (v) => (v < 0 ? `passou ${fmtMoney(-v)}` : `${fmtMoney(v)} sem destino`);
  const pctDe = (v) => (variavel > 0 ? Math.round((v / variavel) * 100) : 0);
  const linha = (id) => {
    const c = cm.get(id);
    const v = ed.valores[id] || 0;
    const ess = !C.ehExtra(cm, id);
    const sg = sugMap.get(id);
    return `<div class="orc-cat" data-row="${id}">
      <div class="icirc ${tone(id)}">${catIcon(c)}</div>
      <div class="grow" style="min-width:0">
        <div class="row between" style="gap:8px"><b class="ellipsis">${esc(c.nome)}</b>
          <span class="money-mini">R$ <input class="num" data-orc="${id}" data-money inputmode="numeric" value="${esc(fmtMoneyPlain(v))}" aria-label="Orçamento de ${esc(c.nome)}"></span></div>
        <div class="orc-barra"><div class="pbar ${ess ? 'ess' : ''}"><i data-bar="${id}" style="width:${pctDe(v)}%"></i></div><b data-pct="${id}">${pctDe(v)}%</b></div>
        <div class="orc-meta"><button class="tag ${ess ? '' : 'warn'}" data-act="alternaressencial" data-id="${id}">${ess ? 'essencial' : 'escolha'} ⇄</button>${sg ? `<span class="muted ellipsis">gastou ${money(sg.real, { short: true })}/mês</span>` : '<span></span>'}<button class="orc-x" data-act="orcremover" data-id="${id}" aria-label="Tirar ${esc(c.nome)}">${icon('x')}</button></div>
      </div>
    </div>`;
  };
  const faltam = C.escolhiveis(ix, 'variavel').filter(c => !(c.id in ed.valores));
  const html = `${topbar('Orçamento', { back: false, right: ed.mudou ? '<span class="tag warn">não salvo</span>' : '' })}
    ${monthPicker(mes)}
    <div class="stack orc-criador">
      <div class="card" id="orc-hero">
        <div class="row between" style="gap:12px">
          <div style="min-width:0"><div class="small ink2">Para gastar no dia a dia</div><div class="big" id="orc-total" style="margin:4px 0 2px">${money(pote)}</div>
            <div class="small ink2">depois do cartão, das contas e do que vai guardar</div></div>
          ${anelSimples(pctLivre, falta < 0 ? 'bad' : '', 'distribuído')}
        </div>
        <div class="pbar" style="margin:12px 0 6px"><i id="orc-barra" style="width:${Math.min(100, pctLivre).toFixed(1)}%;background:var(--primary)"></i></div>
        <div class="row between small ink2"><span>distribuído <b id="orc-var">${money(variavel, { short: true })}</b></span><span id="orc-sobra" class="${falta < 0 ? 'bad' : 'good'}">${esc(faltaTxt(falta))}</span></div>
      </div>
      ${sug ? `<div class="btns"><button class="btn outline small" data-act="orcdiag">${icon('refresh')} Começar pelo diagnóstico</button></div>` : ''}
      <div class="card">
        <div class="card-title"><h3>De onde vem</h3></div>
        <div class="kv"><span>Salário</span><span class="num">${money(dd.salario)}</span></div>
        ${dd.saldoAntes ? `<div class="kv"><span>Saldo antes do salário <button class="link" data-act="saldoantes">editar</button></span><span class="num nowrap">+&nbsp;${money(dd.saldoAntes)}</span></div>` : ''}
        <div class="kv"><span>Fatura do cartão ${dd.faturas > dd.faturasPagas ? '(a pagar)' : dd.faturas ? '(paga)' : ''} <button class="link" data-act="go" data-to="#/cartoes">ver</button></span><span class="num nowrap">−&nbsp;${money(dd.faturas)}</span></div>
        <div class="kv"><span>Contas fixas fora do cartão</span><span class="num nowrap">−&nbsp;${money(dd.fixos)}</span></div>
        ${dd.fixosItens.length ? `<div class="orc-fixos">${dd.fixosItens.slice().sort((a, b) => a.noCartao - b.noCartao || b.valor - a.valor).map(i => `<div class="orc-fx ${i.noCartao ? 'fora' : ''}"><span class="ellipsis">${esc(i.fixo.nome)}</span><span class="num">${money(i.valor, { short: true })}</span>${i.noCartao && !i.marcado ? '<span class="tag">no cartão</span>' : `<button class="tag ${i.noCartao ? '' : 'warn'}" data-act="fixocartao" data-id="${i.fixo.id}">${i.noCartao ? 'no cartão ✓' : 'vem no cartão?'}</button>`}</div>`).join('')}
          <div class="hint" style="margin-top:6px">Toque em "vem no cartão?" nas contas que já estão na fatura, para não contar duas vezes.</div></div>` : ''}
        ${dd.parcelas ? `<div class="kv"><span>Parcelas fora do cartão</span><span class="num nowrap">−&nbsp;${money(dd.parcelas)}</span></div>` : ''}
        ${dd.guardarAuto ? `<div class="kv"><span>Guardar automático <button class="link" data-act="go" data-to="#/fixos">ver</button></span><span class="num nowrap">−&nbsp;${money(dd.guardarAuto)}</span></div>` : ''}
        <div class="kv"><span>${dd.guardarAuto ? 'Guardar a mais este mês' : 'Guardar este mês'}</span><span class="money-mini">−&nbsp;R$ <input class="num" id="orc-guardar" data-money inputmode="numeric" value="${esc(fmtMoneyPlain(ed.guardar || 0))}" aria-label="Quanto guardar este mês"></span></div>
        <div class="kv total"><span>Para gastar no dia a dia</span><span id="orc-pote" class="${pote < 0 ? 'bad' : ''}">${money(pote)}</span></div>
        <p class="hint" style="margin:8px 0 0">As parcelas já estão dentro da fatura. O que você comprar no cartão a partir de agora entra na fatura do mês que vem.</p>
      </div>
      <div class="card">
        <div class="card-title"><h3>Dia a dia</h3><span class="small ink2">toque no valor para mudar</span></div>
        ${grupos.map(g => `<div class="orc-grupo">${esc(g.nome)}</div>${g.ids.map(linha).join('')}`).join('') || '<div class="small muted">Nenhuma categoria ainda.</div>'}
        ${faltam.length ? `<div class="row" style="gap:8px;margin-top:12px"><select class="input" id="orc-add" aria-label="Categoria para adicionar"><option value="">+ Adicionar categoria...</option>${faltam.map(c => `<option value="${c.id}" data-sug="${sugMap.get(c.id)?.sugestao || 0}">${esc(c.nome)}</option>`).join('')}</select><button class="btn small" data-act="orcadd">Adicionar</button></div>` : ''}
      </div>
      <div class="orc-fixo" id="orc-fixo" aria-hidden="true">
        <div class="orc-fixo-in">
          <div><span>Para gastar</span><b id="orc-rod-pote">${money(pote, { short: true })}</b></div>
          <div><span>Distribuído</span><b id="orc-rod-plan">${money(variavel, { short: true })}</b></div>
          <div><span>${falta < 0 ? 'Passou' : 'Falta'}</span><b id="orc-rod-sobra" class="${falta < 0 ? 'bad' : 'good'}">${money(Math.abs(falta), { short: true })}</b></div>
        </div>
        <div class="pbar" style="margin:6px 0 0;height:6px"><i id="orc-rod-barra" style="width:${Math.min(100, pctLivre).toFixed(1)}%;background:var(--primary)"></i></div>
      </div>
      <button class="btn" data-act="salvarorc">Salvar orçamento de ${esc(fmtMonth(mes))}</button>
      ${dd.salario <= 0 ? notice('Coloque seu salário para ver quanto sobra para o dia a dia.', { ic: 'coins', act: 'base' }) : ''}
    </div>`;
  return {
    html,
    mount(root) {
      const box = $('.orc-criador', root);
      if (!box) return;
      // the totals stay pinned to the top of the screen once the big card scrolls away
      const fixo = $('#orc-fixo', box);
      new IntersectionObserver(([e]) => fixo.classList.toggle('on', !e.isIntersecting)).observe($('#orc-hero', box));
      box.addEventListener('input', (e) => {
        const id = e.target.dataset?.orc;
        if (e.target.id === 'orc-guardar') ed.guardar = Math.max(0, parseMoney(e.target.value) ?? 0);
        else if (id) ed.valores[id] = parseMoney(e.target.value) ?? 0;
        else return;
        ed.mudou = true;
        const pt = livre - (ed.guardar || 0);
        $('#orc-total', box).textContent = fmtMoney(pt);
        const po = $('#orc-pote', box); po.textContent = fmtMoney(pt); po.className = pt < 0 ? 'bad' : '';
        $('#orc-rod-pote', box).textContent = fmtMoney(pt, { short: true });
        // totals, %, bars and ring follow every keystroke, without redrawing the page
        const vari = Object.entries(ed.valores).filter(([k]) => cm.has(k)).reduce((a, [, v]) => a + (v || 0), 0);
        const sob = pt - vari;
        const pr = pt > 0 ? (vari / pt) * 100 : 0;
        $('#orc-var', box).textContent = fmtMoney(vari, { short: true });
        $('#orc-rod-plan', box).textContent = fmtMoney(vari, { short: true });
        const rs = $('#orc-rod-sobra', box); rs.textContent = fmtMoney(Math.abs(sob), { short: true }); rs.className = sob < 0 ? 'bad' : 'good';
        rs.previousElementSibling.textContent = sob < 0 ? 'Passou' : 'Falta';
        const so = $('#orc-sobra', box); so.textContent = faltaTxt(sob); so.className = sob < 0 ? 'bad' : 'good';
        $('#orc-barra', box).style.width = `${Math.min(100, pr).toFixed(1)}%`;
        $('#orc-rod-barra', box).style.width = `${Math.min(100, pr).toFixed(1)}%`;
        $('#orc-anel', box).setAttribute('stroke-dasharray', `${Math.min(100, pr).toFixed(2)} ${(100 - Math.min(100, pr)).toFixed(2)}`);
        const op = $('#orc-pct', box); op.textContent = `${Math.round(pr)}%`; op.className = sob < 0 ? 'bad' : '';
        for (const [k, v] of Object.entries(ed.valores)) {
          const p = vari > 0 ? Math.round(((v || 0) / vari) * 100) : 0;
          const b = box.querySelector(`[data-bar="${k}"]`); if (b) b.style.width = `${p}%`;
          const t = box.querySelector(`[data-pct="${k}"]`); if (t) t.textContent = `${p}%`;
        }
      });
    },
  };
}



// ================================================================ Acompanhar (the tracker)

// Where the money goes: by purchase date (card included), like the budget.
export function acompanharScreen(ctx) {
  if ((ctx.state.trackPer || 'mes') !== 'ano') return acompanharMes(ctx);
  return acompanharAno(ctx);
}

const abasTrack = (per) => `<div class="row between" style="margin:6px 0 4px"><div><h1 class="h1">Acompanhar</h1><div class="small ink2">Para onde seu dinheiro vai</div></div>
      <button class="icon-btn" data-act="go" data-to="#/lancamentos" aria-label="Ver lançamentos">${icon('list')}</button></div>
    <div class="seg soft" style="margin:12px 0 14px">${[['mes', 'Este mês'], ['ant', 'Mês passado'], ['ano', 'Este ano']].map(([k, l]) => `<button class="${per === k ? 'on' : ''}" data-act="trackper" data-v="${k}">${l}</button>`).join('')}</div>`;

// This month (or last month) against the budget made in Orçamento.
function acompanharMes(ctx) {
  const ix = D.ix();
  const hoje = today();
  const per = ctx.state.trackPer || 'mes';
  const atual = per === 'mes';
  const mes = atual ? thisMonth() : addMonths(thisMonth(), -1);
  const cm = C.catMap(ix);
  const a = C.acompanhamentoDoMes(ix, mes, atual ? hoje : null);
  const temPlano = C.temOrcamento(a.plano);
  const pctDe = (v, t) => (t > 0 ? Math.min(100, (v / t) * 100) : 0);

  // 1. the top: what there is to spend, what went, what is left per day
  // the top: free for choices in big, then two bars (choices and essentials), the sum in one small line
  const totEsc = a.livreEscolhas + a.gastoEsc;
  const totEss = a.reservaEss + a.gastoEss;
  const barraTopo = (gasto, total, cls, tick) => {
    const w = total > 0 ? Math.min(100, (gasto / total) * 100) : 0;
    return `<div class="pbar lg ${cls}"><i style="width:${(gasto > 0 ? Math.max(3, w) : 0).toFixed(1)}%"></i>${tick != null ? `<b style="left:${(tick * 100).toFixed(1)}%"></b>` : ''}</div>`;
  };
  const passouEsc = a.livreEscolhas < 0;
  const topo = `<div class="card">
      ${a.resta < 0 ? `<div class="small ink2">Este mês</div><div class="big bad" style="margin:2px 0">Passou ${money(-a.resta)}</div><div class="small ink2">${atual ? 'do dinheiro do mês. Por enquanto, só o essencial.' : 'do dinheiro do mês.'}</div>`
        : `<div class="small ink2">${atual ? 'Livre para escolhas' : 'Sobrou para escolhas'}</div>
          <div class="big ${passouEsc ? 'bad' : ''}" style="margin:2px 0">${passouEsc ? `− ${money(-a.livreEscolhas)}` : money(a.livreEscolhas)}</div>
          <div class="small ${passouEsc ? 'bad' : 'ink2'}">${passouEsc ? 'As escolhas já passaram: o que resta é dos essenciais.' : atual && a.restam ? `<b class="track-pordia">${money(a.porDiaPode)} por dia</b> nos ${a.restam} ${a.restam === 1 ? 'dia que falta' : 'dias que faltam'}` : ''}</div>`}
      <div class="track-barra">
        <div class="row between small"><b>Escolhas</b><span class="num nowrap">${money(a.gastoEsc, { short: true })} <span class="muted">de ${money(Math.max(0, totEsc), { short: true })}</span></span></div>
        ${barraTopo(a.gastoEsc, totEsc, a.gastoEsc > totEsc ? 'passou' : atual && a.gastoEsc > totEsc * a.ritmo ? 'atencao' : '', null)}
      </div>
      ${totEss ? `<div class="track-barra">
        <div class="row between small"><b>Essenciais</b><span class="num nowrap">${money(a.gastoEss, { short: true })} <span class="muted">de ${money(totEss, { short: true })}</span></span></div>
        ${barraTopo(a.gastoEss, totEss, 'ess', null)}
        <div class="small muted" style="margin-top:4px">${a.essenciais.length ? `Ainda separado: ${a.essenciais.map(x => `${esc(x.cat?.nome || '')} ${esc(fmtMoney(x.falta, { short: true }))}`).join(' · ')}` : 'Tudo pago.'}</div>
      </div>` : temPlano && !a.limEss ? '<div class="small ink2" style="margin-top:10px">Coloque mercado, combustível e outros essenciais no orçamento para eles ficarem separados das escolhas.</div>' : ''}
      ${a.resta >= 0 ? `<div class="track-soma">Resta no mês <b>${money(a.resta)}</b> (igual à Início) = essenciais ${money(a.reservaEss, { short: true })} + escolhas ${money(Math.max(0, a.livreEscolhas), { short: true })}</div>` : ''}
      ${a.pontuais ? `<div class="small ink2" style="margin-top:6px">Inclui ${money(a.pontuais)} de gastos pontuais (${a.pontuaisItens.map(i => esc(i.obs || cm.get(i.catId)?.nome || '')).join(', ')}).</div>` : ''}
      ${a.noCartao ? `<div class="small ink2" style="margin-top:4px">${money(a.noCartao)} no cartão este mês: saem na próxima fatura, não daqui.</div>` : ''}
      ${a.guardarFalta > 0 ? `<div class="small ink2" style="margin-top:4px">Os ${money(a.guardarFalta)} que você ainda vai guardar já estão fora daqui.</div>` : ''}
      ${temPlano ? '' : '<button class="link" data-act="go" data-to="#/orcamento" style="margin-top:6px">Monte o orçamento para ver cada categoria</button>'}
      ${atual && a.pendentes ? `<button class="notice warn" data-act="go" data-to="#/pendentes" style="width:100%;text-align:left;margin-top:8px">${icon('inbox')} <span><b>${a.pendentes} ${a.pendentes === 1 ? 'compra' : 'compras'} em Pendentes</b> ainda não ${a.pendentes === 1 ? 'entra' : 'entram'} aqui. Toque para classificar.</span></button>` : ''}
      ${atual ? '<div class="hint" style="margin-top:6px">Conta o que já saiu da conta (Pix, débito, dinheiro). Barra amarela: gastando mais rápido que o mês; vermelha: passou.</div>' : ''}
    </div>`;

  // 2. day by day: the last 7 days as a list, then the weeks of the month, against one reference per day
  const ref = atual && a.porDiaPode != null && a.livreEscolhas >= 0 ? a.porDiaPode : a.metaDia;
  const sel = ctx.state.trackDia && a.serie.some(x => x.dia === ctx.state.trackDia) ? ctx.state.trackDia : null;
  const doDia = sel ? C.gastosEntre(ix, sel, sel, { porCompra: true }).filter(i => i.grupo === 'variavel') : [];
  const SEM = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
  const nomeDia = (d) => (d === hoje ? 'hoje' : `${SEM[new Date(`${d}T12:00:00`).getDay()]} ${esc(fmtDateShort(d))}`);
  // the full bar is the limit: under it, filled in proportion; over it, full and red
  const barra = (v, r) => `<span class="dr-barra"><i class="${r > 0 && v > r ? 'acima' : ''}" style="width:${(r > 0 ? Math.min(100, (v / r) * 100) : v > 0 ? 100 : 0).toFixed(1)}%"></i></span>`;
  const passadosSerie = a.serie.filter(x => !x.futuro);
  const ultimos = (atual ? passadosSerie.slice(-7) : []).reverse();
  const semanas = [];
  for (let k = 0; k < a.serie.length; k += 7) {
    const sem = a.serie.slice(k, k + 7);
    const dias = sem.filter(x => !x.futuro);
    if (!dias.length) break;
    semanas.push({ de: sem[0].dia, ate: sem[sem.length - 1].dia, valor: dias.reduce((t, x) => t + x.valor, 0), ess: dias.reduce((t, x) => t + x.essencial, 0), limite: a.metaDia * sem.length, atual: dias.length < sem.length || sem.some(x => x.dia === hoje) });
  }
  const porDiaCard = `<div class="card">
      <div class="card-title"><h3>${atual ? 'Últimos 7 dias' : 'Semana a semana'}</h3><span class="small ink2">escolhas</span></div>
      ${ultimos.length ? `<div class="dias-lista">${ultimos.map(x => `<button class="dia-row ${x.dia === sel ? 'sel' : ''}" data-act="trackdia" data-d="${x.dia}">
          <span class="dr-dia">${nomeDia(x.dia)}</span>${barra(x.valor, ref)}<span class="dr-v num ${ref > 0 && x.valor > ref ? 'bad' : ''}">${money(x.valor, { short: true })}</span>
          ${x.essencial ? `<span class="dr-ess">+ ${money(x.essencial, { short: true })} em essenciais</span>` : ''}</button>`).join('')}</div>
        <div class="hint" style="margin-top:6px">A barra cheia é o seu limite de ${money(ref, { short: true })} por dia; vermelho passou dele. Aqui entram também as compras no cartão. Toque num dia para ver as compras.</div>` : ''}
      ${sel ? `<div class="track-sel"><div class="row between"><b>${nomeDia(sel)}</b><span class="num">${money(doDia.reduce((t, i) => t + i.valor, 0))}</span></div>
        ${doDia.length ? doDia.map(i => `<button class="item" data-act="edit" data-id="${i.id}"><div class="icirc sm ${tone(i.catId)}">${catIcon(cm.get(i.catId))}</div><div class="grow"><div class="t">${esc(i.obs || cm.get(i.catId)?.nome || 'Gasto')}</div><div class="s">${esc(cm.get(i.catId)?.nome || '')}${i.pontual ? ' · pontual' : ''}</div></div><div class="amt">${money(i.valor)}</div></button>`).join('') : '<div class="small muted">Nada neste dia.</div>'}</div>` : ''}
      ${semanas.length ? `<div class="small ink2" style="margin:${ultimos.length ? '14px' : '0'} 0 4px"><b>Semanas do mês</b></div><div class="dias-lista">${semanas.map(w => `<div class="dia-row">
          <span class="dr-dia">${w.atual ? '<b>' : ''}${w.de.slice(5, 7) === w.ate.slice(5, 7) ? Number(w.de.slice(8)) : esc(fmtDateShort(w.de))}–${esc(fmtDateShort(w.ate))}${w.atual ? '</b>' : ''}</span>${barra(w.valor, w.limite)}<span class="dr-v num ${w.limite > 0 && w.valor > w.limite ? 'bad' : ''}">${money(w.valor, { short: true })}</span>
          ${w.ess ? `<span class="dr-ess">+ ${money(w.ess, { short: true })} em essenciais</span>` : ''}</div>`).join('')}</div>
        <div class="hint" style="margin-top:6px">Na semana, a barra cheia é o planejado para as escolhas (${money(a.metaDia * 7, { short: true })}).</div>` : ''}
    </div>`;

  // 3. categories: planned x spent, the ones that passed first, then the ones without a budget
  const maxSem = Math.max(1, ...a.cats.filter(c => c.limite == null).map(c => c.gasto));
  const seta = (c) => {
    if (!c.gasto) return '';
    if (!c.antes) return '<span class="muted">novo este mês</span>';
    const d = Math.round(((c.gasto - c.antes) / c.antes) * 100);
    if (!d) return '<span class="muted">igual ao mês passado</span>';
    return `<span class="${d > 0 ? 'bad' : 'good'}">${d > 0 ? '↑' : '↓'} ${Math.abs(d)}% vs mês passado</span>`;
  };
  let semTitulo = false;
  const linhaCat = (c) => {
    const titulo = c.limite == null && !semTitulo ? (semTitulo = true, '<div class="orc-grupo">Sem orçamento</div>') : '';
    return `${titulo}<button class="orc-cat" data-act="vercat" data-id="${c.catId || ''}" style="width:100%;text-align:left;border:0;background:none;color:inherit">
      <div class="icirc ${tone(c.catId)}">${catIcon(c.cat)}</div>
      <div class="grow" style="min-width:0">
        <div class="row between" style="gap:8px"><b class="ellipsis">${esc(c.cat?.nome || 'Sem categoria')}</b><span class="num nowrap">${money(c.gasto, { short: true })}${c.limite != null ? `<span class="muted"> / ${money(c.limite, { short: true })}</span>` : ''}</span></div>
        <div style="margin:5px 0 3px">${c.limite != null ? V.barraRitmo(c, atual ? a.ritmo : 1) : `<div class="pbar"><i style="width:${pctDe(c.gasto, maxSem).toFixed(1)}%;background:var(--accent)"></i></div>`}</div>
        <div class="row between small" style="gap:8px"><span class="${c.resta != null && c.resta < 0 ? 'bad' : 'ink2'}">${c.limite == null ? 'sem limite' : c.resta < 0 ? `passou ${money(-c.resta)}` : `resta ${money(c.resta)}`}</span>${seta(c)}</div>
      </div></button>`;
  };
  const catsCard = `<div class="card">
      <div class="card-title"><h3>Categorias</h3><button class="link" data-act="go" data-to="#/orcamento">Ajustar</button></div>
      ${a.cats.length ? a.cats.map(linhaCat).join('') : '<div class="small muted">Nenhum gasto neste mês.</div>'}
    </div>`;

  // 4. savings, 5. the bills of the month, 6. the next card bill
  const metaGuardar = a.guardarPlano + a.guardarAuto;
  const guardarCard = metaGuardar || a.guardado ? `<div class="card">
      <div class="card-title"><h3>Guardar</h3><button class="link" data-act="go" data-to="#/metas">Metas</button></div>
      <div class="row between"><span class="small ink2">Guardei</span><span class="num"><b>${money(a.guardado)}</b>${metaGuardar ? `<span class="muted"> de ${money(metaGuardar)}</span>` : ''}</span></div>
      <div class="pbar ess" style="margin:6px 0 2px"><i style="width:${(metaGuardar ? pctDe(a.guardado, metaGuardar) : 100).toFixed(1)}%"></i></div>
      <div class="small ink2">${metaGuardar ? (a.guardado >= metaGuardar ? '<span class="good">Meta do mês cumprida.</span>' : `Faltam ${money(metaGuardar - a.guardado)} para o que você planejou${a.guardarAuto ? ` (${money(a.guardarAuto)} automático)` : ''}.`) : 'Sem valor planejado no orçamento.'}</div>
    </div>` : '';
  const totC = a.contas.pagas + a.contas.faltam;
  const contasCard = totC ? `<div class="card">
      <div class="card-title"><h3>Contas do mês</h3>${atual ? '<button class="link" data-act="go" data-to="#/inicio">A pagar</button>' : ''}</div>
      <div class="row between small"><span class="ink2">Pagas <b class="num">${money(a.contas.pagas)}</b></span><span class="${a.contas.faltam ? 'warn' : 'good'}">${a.contas.faltam ? `faltam ${money(a.contas.faltam)}` : 'tudo pago'}</span></div>
      <div class="pbar ess" style="margin:6px 0 2px"><i style="width:${pctDe(a.contas.pagas, totC).toFixed(1)}%"></i></div>
      <div class="hint">Contas fixas, fatura do cartão e parcelas fora do cartão.</div>
    </div>` : '';
  let faturaCard = '';
  if (atual && C.cartoes(ix).length) {
    const tetoV = D.settings().tetoCartao || 0;
    const t = C.tetoDoCartao(ix, hoje, tetoV);
    faturaCard = `<div class="card">
      <div class="card-title"><h3>Próxima fatura</h3><button class="link" data-act="go" data-to="#/cartoes">Cartões</button></div>
      <div class="row between"><span class="small ink2">Comprei no cartão este mês</span><b class="num">${money(a.noCartao)}</b></div>
      <div class="row between" style="margin-top:4px"><span class="small ink2">Fatura até agora${t.vence ? `<br>vence ${esc(fmtDateShort(t.vence))}` : ''}</span><b class="num nowrap">${money(t.total, { short: true })}${tetoV ? `<span class="muted"> / ${money(tetoV, { short: true })}</span>` : ''}</b></div>
      ${tetoV ? `<div class="pbar ${t.alerta || ''}" style="margin:6px 0 2px"><i style="width:${pctDe(t.total, tetoV).toFixed(1)}%"></i></div><div class="small ${t.livre < 0 ? 'bad' : 'ink2'}">${t.livre < 0 ? `Passou ${money(-t.livre)} do teto` : `Ainda cabem ${money(t.livre)} até o teto`}</div>`
        : '<button class="link" data-act="go" data-to="#/cartoes" style="margin-top:4px">Definir um teto para o cartão</button>'}
      <div class="hint" style="margin-top:6px">Sai do salário do mês que vem.</div>
    </div>`;
  }
  const pp = C.periodoDoMes(mes, atual ? hoje : null);
  const pont = C.gastosEntre(ix, pp.de, pp.ate, { porCompra: true }).filter(i => i.pontual);
  const html = `${abasTrack(per)}
    <div class="stack">
      ${topo}
      ${porDiaCard}
      ${catsCard}
      ${guardarCard}
      ${contasCard}
      ${faturaCard}
      ${pont.length ? `<div class="card tight"><div class="row between"><b>Pontuais</b><span class="num">${money(pont.reduce((t, i) => t + i.valor, 0))}</span></div><div class="small ink2">Fora das categorias, mas já contam em "Já gastei": ${pont.map(i => esc(i.obs || cm.get(i.catId)?.nome || '')).join(', ')}.</div></div>` : ''}
      <p class="hint center">Aqui as compras contam pela data em que você comprou (no cartão também).</p>
    </div>`;
  return { html };
}

function acompanharAno(ctx) {
  const ix = D.ix();
  const hoje = today();
  const mes = thisMonth();
  const cm = C.catMap(ix);
  const per = ctx.state.trackPer || 'mes';
  let de; let ate; let mesRef = mes; let rotuloAnt;
  if (per === 'ano') { de = `${hoje.slice(0, 4)}-01-01`; ate = hoje; rotuloAnt = 'que no ano passado até hoje'; }
  else if (per === 'ant') { mesRef = addMonths(mes, -1); ({ de, ate } = C.periodoDoMes(mesRef)); rotuloAnt = 'que no mês anterior'; }
  else { ({ de, ate } = C.periodoDoMes(mes, hoje)); rotuloAnt = 'que nos mesmos dias do mês passado'; }
  const soma = (a, b) => C.gastosEntre(ix, a, b, { porCompra: true }).filter(i => !i.pontual).reduce((t, i) => t + i.valor, 0);
  const total = soma(de, ate);
  // the same stretch before: last year (year), the previous month (cut to the same days)
  let antes;
  if (per === 'ano') antes = soma(`${Number(hoje.slice(0, 4)) - 1}-01-01`, `${Number(hoje.slice(0, 4)) - 1}${hoje.slice(4)}`);
  else { const pa = C.periodoDoMes(addMonths(mesRef, -1)); const corte = addDays(pa.de, daysBetween(de, ate)); antes = soma(pa.de, corte < pa.fim ? corte : pa.fim); }
  const diff = antes > 0 ? Math.round(((total - antes) / antes) * 100) : null;
  // small bars: the last 6 months, or the months of this year
  const meses = [];
  if (per === 'ano') { const y = hoje.slice(0, 4); for (let m = 1; m <= Number(hoje.slice(5, 7)); m++) meses.push(`${y}-${String(m).padStart(2, '0')}`); }
  else for (let i = 5; i >= 0; i--) meses.push(addMonths(mesRef, -i));
  const serie = meses.map(m => { const pp = C.periodoDoMes(m, m === mes ? hoje : null); return { m, v: soma(pp.de, pp.ate) }; });
  const maxS = Math.max(1, ...serie.map(x => x.v));
  // categories (subcategories), net of reimbursements, never below zero
  const porCat = new Map();
  for (const i of C.gastosEntre(ix, de, ate, { porCompra: true })) { if (i.pontual) continue; porCat.set(i.catId || null, (porCat.get(i.catId || null) || 0) + i.valor); }
  const cats = [...porCat.entries()].filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
  const maxC = Math.max(1, ...cats.map(([, v]) => v));
  const orc = per !== 'ano' ? C.orcamentoDoMes(ix, mesRef, per === 'mes' ? hoje : null) : null;
  const lim = orc?.plano.limites || {};
  const linhaCat = ([catId, v]) => {
    const c = cm.get(catId);
    const l = lim[catId];
    const row = orc?.rows.find(r => r.catId === catId);
    return `<button class="orc-cat" data-act="vercat" data-id="${catId || ''}" style="width:100%;text-align:left;border:0;background:none;color:inherit">
      <div class="icirc ${tone(catId)}">${catIcon(c)}</div>
      <div class="grow" style="min-width:0">
        <div class="row between" style="gap:8px"><b class="ellipsis">${esc(c?.nome || 'Sem categoria')}</b><span class="num">${money(v)}${l ? `<span class="muted"> / ${money(l, { short: true })}</span>` : ''}</span></div>
        ${row && per === 'mes' ? V.barraRitmo(row, orc.ritmo) : `<div class="pbar ${l && v > l ? 'passou' : ''}" style="margin:6px 0 2px"><i style="width:${(l ? Math.min(100, (v / l) * 100) : (v / maxC) * 100).toFixed(1)}%;${l ? '' : 'background:var(--accent)'}"></i></div>`}
        <div class="small ink2">${total > 0 ? Math.round((v / total) * 100) : 0}% do total${l ? ` · ${v > l ? `<span class="bad">passou ${money(v - l)}</span>` : `resta ${money(l - v)}`}` : ''}</div>
      </div>${icon('right', 'chev')}</button>`;
  };
  const pont = C.gastosEntre(ix, de, ate, { porCompra: true }).filter(i => i.pontual);
  const html = `<div class="row between" style="margin:6px 0 4px"><div><h1 class="h1">Acompanhar</h1><div class="small ink2">Para onde seu dinheiro vai</div></div>
      <button class="icon-btn" data-act="go" data-to="#/lancamentos" aria-label="Ver lançamentos">${icon('list')}</button></div>
    <div class="seg soft" style="margin:12px 0 14px">${[['mes', 'Este mês'], ['ant', 'Mês passado'], ['ano', 'Este ano']].map(([k, l]) => `<button class="${per === k ? 'on' : ''}" data-act="trackper" data-v="${k}">${l}</button>`).join('')}</div>
    <div class="stack">
      <div class="card">
        <div class="row between" style="gap:12px;align-items:flex-end">
          <div><div class="small ink2">Total gasto</div><div class="big" style="margin:4px 0">${money(total)}</div>
            ${diff != null ? `<div class="small ${diff > 0 ? 'bad' : 'good'}">${icon(diff > 0 ? 'up' : 'down')} ${Math.abs(diff)}% ${diff > 0 ? 'a mais' : 'a menos'} ${rotuloAnt}</div>` : ''}</div>
          <div class="mini-bars" aria-hidden="true">${serie.map((x, k) => `<i style="height:${Math.max(4, (x.v / maxS) * 64).toFixed(0)}px" class="${k === serie.length - 1 ? 'on' : ''}" title="${esc(fmtMonthShort(x.m))}"></i>`).join('')}</div>
        </div>
      </div>
      ${orc && per !== 'ano' ? `<div class="card"><div class="card-title"><h3>Orçamento</h3><button class="link" data-act="go" data-to="#/orcamento">Ajustar</button></div>
        <div class="orc-top">${V.anelOrcamento(orc, { tamanho: 120 })}
          <div class="orc-leg"><div><i style="background:var(--sage)"></i>Essenciais <b class="num">${money(orc.essenciais.gasto, { short: true })}</b> <span class="muted">/ ${money(orc.essenciais.limite, { short: true })}</span></div>
            <div><i style="background:var(--primary)"></i>Escolhas <b class="num">${money(orc.escolhas.gasto + orc.semLimite, { short: true })}</b> <span class="muted">/ ${money(orc.escolhas.limite, { short: true })}</span></div>
            ${per === 'mes' ? `<div class="small ink2">Dia ${orc.passados} de ${orc.dias}.</div>` : ''}</div></div>
        <div style="margin-top:10px">${V.linhaOrcamento(orc)}</div>
        <p class="hint" style="margin:6px 0 0">Linha acima do tracejado: gastando mais rápido que o planejado.</p></div>`
      : per !== 'ano' ? `<button class="card tight" data-act="go" data-to="#/orcamento" style="width:100%;text-align:left">${icon('sliders')} <b>Monte seu orçamento</b><div class="small ink2">Para ver aqui quanto ainda dá para gastar em cada categoria.</div></button>` : ''}
      <div class="card">
        <div class="card-title"><h3>Categorias</h3><button class="link" data-act="go" data-to="#/lancamentos">Ver compras</button></div>
        ${cats.length ? cats.map(linhaCat).join('') : '<div class="small muted">Nenhum gasto neste período.</div>'}
        ${per === 'mes' && orc ? '<p class="hint" style="margin:6px 0 0">Barra amarela: gastando mais rápido que o mês; vermelha: passou.</p>' : ''}
      </div>
      ${pont.length ? `<div class="card tight"><div class="row between"><b>Pontuais</b><span class="num">${money(pont.reduce((a, i) => a + i.valor, 0))}</span></div><div class="small ink2">Fora das contas acima: ${pont.map(i => esc(i.obs || cm.get(i.catId)?.nome || '')).join(', ')}.</div></div>` : ''}
      <p class="hint center">Aqui as compras contam pela data em que você comprou (no cartão também). O dinheiro do salário fica na Início.</p>
    </div>`;
  return { html };
}

// ================================================================ Mais

export function mais() {
  const ix = D.ix();
  const pend = C.pendentes(ix).length;
  const it = (to, ic, t, s = '') => `<button class="item" data-act="go" data-to="${to}"><div class="icirc sm">${icon(ic)}</div><div class="grow"><div class="t">${t}</div>${s ? `<div class="s">${s}</div>` : ''}</div>${icon('right', 'chev')}</button>`;
  const html = `
    <h1 class="h1" style="margin:6px 0 14px">Mais</h1>
    <div class="stack">
      <div class="card tight"><div class="list">
        ${it('#/diagnostico', 'search', 'Diagnóstico', 'Gotinhas, assinaturas, fixos x variáveis, quanto sobrou')}
        ${it('#/lancamentos', 'list', 'Lançamentos', 'Todas as compras e entradas, por dia ou por categoria')}
        ${it('#/cartoes', 'card', 'Cartões', 'Faturas, parcelas e teto do cartão')}
        <button class="item" data-act="extrato"><div class="icirc sm">${icon('search')}</div><div class="grow"><div class="t">Conferir extrato</div><div class="s">PDF do banco x app: o que está faltando</div></div>${icon('right', 'chev')}</button>
        ${it('#/metas', 'heart', 'Metas', 'Viagem, reserva, apartamento...')}
        ${it('#/pendentes', 'inbox', 'Pendentes', pend ? `${pend} para classificar` : 'Nada pendente')}
        <button class="item" data-act="nota"><div class="icirc sm">${icon('cart')}</div><div class="grow"><div class="t">Nota do mercado</div><div class="s">QR code do cupom: itens separados por tipo</div></div>${icon('right', 'chev')}</button>
      </div></div>
      <div class="card tight"><div class="list">
        ${it('#/renda', 'coins', 'Salário e freelas', 'Recebi, salário e regra do freela')}
        ${it('#/fixos', 'receipt', 'Contas fixas e assinaturas', 'Checklist do mês')}
        ${it('#/categorias', 'list', 'Categorias', 'O que é fixo, o que é extra')}
      </div></div>
      <div class="card tight"><div class="list">
        ${it('#/lixeira', 'trash', 'Lixeira', 'Apagados nos últimos 30 dias')}
        ${it('#/ajustes', 'gear', 'Ajustes', 'Nome, planilha Google, formas de pagamento, backup')}
      </div></div>
    </div>`;
  return { html };
}

// ================================================================ Salário e freelas

export function rendaScreen(ctx) {
  const ix = D.ix();
  const mes = ctx.state.mes || thisMonth();
  const r = C.rendasDoMes(ix, mes);
  const base = C.baseDe(ix, mes);
  const g = D.settings().freelaGuardar ?? C.DEFAULTS.freelaGuardar;
  const html = `${topbar('Salário e freelas')}
    ${monthPicker(mes)}
    <div class="stack">
      <button class="card tight row" data-act="base" style="width:100%;text-align:left">
        <div class="icirc">${icon('coins')}</div>
        <div class="grow"><div class="small muted">Salário (renda base)</div><div class="mid">${money(base)}</div></div>${icon('edit', 'chev')}
      </button>
      <div class="card">
        <div class="card-title"><h3>Recebido</h3><span class="small ink2">${money(r.total)}</span></div>
        ${bar(r.base, base, { cls: r.base >= base ? 'good' : '' })}
        <div class="row between small ink2" style="margin:6px 0 8px"><span>Salário ${money(r.base)} de ${money(base)}</span>${r.freela ? `<span class="good">+ ${money(r.freela)} freela</span>` : ''}</div>
        ${r.items.length ? `<div class="list">${r.items.sort((a, b) => (a.data < b.data ? 1 : -1)).map(x => `
          <button class="item" data-act="editrenda" data-id="${x.id}"><div class="grow"><div class="t">${esc(x.obs || TIPO_RENDA[x.tipo] || 'Salário')}${x.tipo === 'reembolso' ? ' <span class="tag">reembolso</span>' : ''}</div><div class="s">${esc(fmtDate(x.data))}${x.tipo === 'freela' ? (x.separado ? ` · separado, curtir ${esc(fmtMoney(x.curtir || 0))}` : ' · falta separar') : ''}</div></div><div class="amt">${money(x.valor)}</div></button>`).join('')}</div>` : '<div class="small muted">Nada recebido neste mês ainda.</div>'}
        ${r.pendentes.map(f => notice(`Freela de ${money(f.valor)}: <b>separar agora?</b>`, { ic: 'sprout', kind: 'good', act: 'freela', data: `data-id="${f.id}"` })).join('')}
      </div>
      <button class="btn" data-act="recebi">${icon('plus')} Recebi</button>
      <div class="card stack-sm">
        <h3 class="h3">Regra do freela</h3>
        <p class="small ink2" style="margin:0">As contas do mês ficam com o salário. De cada freela, <b>${esc(fmtPct(g))}</b> vai para guardar e o resto é para curtir.</p>
        <div class="row"><input class="input num" id="rn-g" inputmode="decimal" value="${esc(String(g / 100).replace('.', ','))}" style="max-width:110px" aria-label="Porcentagem para guardar"><span>% para guardar</span>
          <button class="btn small outline" data-act="salvarregra">Salvar</button></div>
        <span class="hint">Mínimo recomendado: 90%. Quanto mais, melhor.</span>
      </div>
    </div>`;
  return { html };
}

// ================================================================ Contas fixas e assinaturas

export function fixosScreen(ctx) {
  const ix = D.ix();
  const hoje = today();
  const mes = ctx.state.mes || thisMonth();
  const fx = C.fixosDoMes(ix, mes);
  const base = C.baseDe(ix, mes);
  const pagos = fx.itens.filter(i => i.pago && !i.anual).length;
  const mensais = fx.itens.filter(i => !i.anual).length;
  const autos = C.guardarAutoDoMes(ix, mes);
  const autoCard = autos.length ? `<div class="card">
      <div class="card-title"><h3>Guardar automático</h3><span class="small ink2">${money(autos.reduce((t, x) => t + x.valor, 0))}</span></div>
      <div class="list">${autos.map(x => `<button class="item" data-act="editfixo" data-id="${x.fixo.id}"><div class="icirc sm ic-c1">${icon('sprout')}</div><div class="grow"><div class="t">${esc(x.fixo.nome)}</div><div class="s">${x.feito ? `guardado em ${esc(fmtDateShort(x.lanc.data))}` : `guarda sozinho em ${esc(fmtDateShort(x.data))}`}${x.fixo.metaId ? ` · ${esc(D.get(x.fixo.metaId)?.nome || 'meta')}` : ''}</div></div><div class="amt">${money(x.valor)}</div>${x.feito ? `<span class="tag good">${icon('check')}</span>` : '<span class="tag">auto</span>'}</button>`).join('')}</div>
      <div class="hint" style="margin-top:6px">Não conta como gasto: no dia, vira guardado sozinho.</div>
    </div>` : '';
  const html = `${topbar('Contas fixas e assinaturas')}
    ${monthPicker(mes)}
    <div class="stack">
      <p class="small ink2" style="margin:0">Toque numa conta para marcar como paga e informar o valor que veio. Diárias: um toque por diária paga.</p>
      <div class="card">
        <div class="card-title"><h3>Do mês</h3><span class="small ink2">${pagos} de ${mensais} pagas</span></div>
        ${fx.itens.length || fx.avulsos.length ? `<div class="list">${fx.itens.sort((a, b) => (a.anual - b.anual) || (a.fixo.diaVenc || 0) - (b.fixo.diaVenc || 0)).map(i => {
          const diff = i.real != null ? i.real - i.previsto : 0;
          const diaria = i.vezes != null && !i.depois;
          const st = i.anual && !i.venceEsteMes
            ? '<span class="tag">anual</span>'
            : diaria ? `<span class="tag ${i.pago ? 'good' : ''}">${i.pago ? icon('check') + ' ' : ''}${i.pagas}/${i.vezes}</span>`
            : i.pago ? `<span class="tag good">${icon('check')} ${i.cartao ? 'na fatura' : 'pago'}</span>` : i.cartao ? `<span class="tag">${icon('card')} no cartão</span>` : `<span class="tag ${daysBetween(hoje, diaDoMes(mes, i.fixo.diaVenc || 1)) < 0 && mes <= thisMonth() ? 'bad' : ''}">dia ${i.fixo.diaVenc || '?'}</span>`;
          const sub = i.depois
            ? `${i.pago && i.real != null ? `veio ${esc(fmtMoney(i.real))} · ` : ''}por ${esc(fmtMonthShort(i.ref))}: ${i.vezes} × ${esc(fmtMoney(i.fixo.valorVez))} = ${esc(fmtMoney(i.previsto))}`
            : diaria
            ? `${i.pagas} de ${i.vezes} diárias pagas · ${i.vezes} × ${esc(fmtMoney(i.fixo.valorVez))} = ${esc(fmtMoney(i.previsto))}`
            : i.cartao && !i.pago ? `${esc(fmtMoney(i.previsto))} · vem na fatura do cartão, não precisa marcar`
            : i.pago ? `veio ${esc(fmtMoney(i.real))}${diff ? ` (${diff > 0 ? '+' : ''}${esc(fmtMoney(diff))})` : ''}` : i.anual ? `${esc(fmtMoney(i.previsto))} por ano · ${esc(fmtMoney(i.provisao))}/mês` : i.varia ? `esperado ~${esc(fmtMoney(i.previsto))} (média dos últimos meses)` : `esperado ${esc(fmtMoney(i.previsto))}`;
          const acao = i.pago && i.lancs.length ? 'edit' : i.cartao ? 'editfixo' : 'pagar';
          const alvo = acao === 'edit' ? i.lancs[i.lancs.length - 1].id : i.fixo.id;
          return `<div class="item">
            <button class="icirc sm ${i.fixo.assinatura ? 'ic-c3' : ''}" data-act="editfixo" data-id="${i.fixo.id}" aria-label="Editar ${esc(i.fixo.nome)}" style="border:0">${i.fixo.assinatura ? icon('repeat') : catIcon(D.get(i.fixo.catId))}</button>
            <button class="grow" data-act="${acao}" data-id="${alvo}" style="border:0;background:none;text-align:left;padding:0">
              <div class="t">${esc(i.fixo.nome)}${i.fixo.assinatura ? ' <span class="tag">assinatura</span>' : ''}</div>
              <div class="s">${sub}</div>
            </button>
            ${st}
            <button class="icon-btn" data-act="editfixo" data-id="${i.fixo.id}" aria-label="Editar ${esc(i.fixo.nome)}">${icon('edit')}</button>
          </div>`;
        }).join('')}${fx.avulsos.map(l => `<div class="item"><div class="icirc sm">${icon('receipt')}</div><button class="grow" data-act="edit" data-id="${l.id}" style="border:0;background:none;text-align:left;padding:0;min-width:0"><div class="t ellipsis">${esc(l.obs || D.get(l.catId)?.nome || 'Conta')}</div><div class="s">${esc(D.get(l.catId)?.nome || '')} · ${l.tipo === 'gasto' ? 'cobrança' : 'avulsa'} de ${esc(fmtDate(l.data))} · ${money(l.valor)}</div></button><button class="btn small outline" data-act="tornarfixa" data-id="${l.id}">Tornar conta fixa</button></div>`).join('')}</div>` : '<div class="small muted">Nenhuma conta fixa ainda.</div>'}
        <div class="row between small ink2" style="margin-top:10px"><span>Total do mês</span><span>${money(fx.mensal)}${fx.provisao ? ` + provisão ${money(fx.provisao)}` : ''}</span></div>
        ${base > 0 ? `<div class="row between small" style="margin-top:4px"><span class="ink2">do salário</span><span class="${fx.total > base ? 'bad' : ''}">${pct(Math.round((fx.total * TOTAL_BPS) / base))}</span></div>` : ''}
        <div class="btns" style="margin-top:6px"><button class="link" data-act="novofixo">${icon('plus')} Conta fixa</button><button class="link" data-act="novaassinatura">${icon('plus')} Assinatura</button></div>
      </div>
      ${autoCard}
      ${(() => {
        // bills that do not count this month (ended, cancelled, or starting later) and charges marked "não é assinatura"
        const fora = (ix.fixo || []).filter(f => !f.arquivado && ((f.ate && f.ate < mes) || (f.desde && f.desde > mes)));
        const ocultas = D.settings().naoAssinaturas || [];
        if (!fora.length && !ocultas.length) return '';
        return `<div class="card">
          <div class="card-title"><h3>Fora deste mês</h3></div>
          <p class="small ink2" style="margin:0 0 6px">Encerradas, canceladas ou que começam depois. Não contam neste mês.</p>
          <div class="list">${fora.map(f => `<div class="item"><button class="grow" data-act="editfixo" data-id="${f.id}" style="border:0;background:none;text-align:left;padding:0"><div class="t">${esc(f.nome)}</div><div class="s">${f.ate && f.ate < mes ? `encerrada em ${esc(fmtMonthShort(f.ate))}` : `começa em ${esc(fmtMonthShort(f.desde))}`} · ${esc(fmtMoney(f.valorPrevisto || 0))}</div></button>${f.ate && f.ate < mes ? `<button class="btn small outline" data-act="reativarfixo" data-id="${f.id}">Reativar</button>` : ''}</div>`).join('')}
          ${ocultas.map(k => `<div class="item"><div class="grow"><div class="t">${esc(k.replace(/^cat:.*/, 'Cobrança de categoria'))}</div><div class="s">marcada como "não é assinatura"</div></div><button class="btn small outline" data-act="desocultar" data-chave="${esc(k)}">Desfazer</button></div>`).join('')}</div>
        </div>`;
      })()}
    </div>`;
  return { html };
}

// ================================================================ Categorias

const ordemComSubs = (cats) => {
  const ids = new Set(cats.map(c => c.id));
  const out = [];
  for (const c of cats.filter(c => !c.pai || !ids.has(c.pai))) { out.push(c); out.push(...cats.filter(x => x.pai === c.id)); }
  return out;
};

export function categoriasScreen() {
  const ix = D.ix();
  const bloco = (grupo, titulo) => `<div class="card">
    <div class="card-title"><h3>${titulo}</h3></div>
    <div class="list">${ordemComSubs(C.catsOf(ix, grupo)).map(c => `<button class="item ${c.pai ? 'sub' : ''}" data-act="editcat" data-id="${c.id}">
      <div class="icirc sm ${tone(c.id)}">${catIcon(c)}</div>
      <div class="grow"><div class="t">${esc(c.nome)} ${c.extra ? '<span class="tag">extra</span>' : ''} ${c.arquivada ? '<span class="tag warn">arquivada</span>' : ''}</div></div>${icon('right', 'chev')}</button>`).join('')}</div>
  </div>`;
  const html = `${topbar('Categorias', { right: `<button class="icon-btn" data-act="novacat" aria-label="Nova categoria">${icon('plus')}</button>` })}
    <div class="stack">
      <p class="small ink2" style="margin:0">"Extra" é o que não é essencial (delivery, roupas, lazer). Saúde e farmácia nunca são extras. Grupos (como Alimentação e Transporte) somam as subcategorias nos relatórios.</p>
      ${bloco('variavel', 'Do dia a dia')}
      ${bloco('fixo', 'Contas fixas')}
    </div>`;
  return { html };
}

// ================================================================ Lixeira

export function lixeiraScreen() {
  const items = D.lixeira();
  const cm = C.catMap(D.ix());
  const label = (r) => {
    if (r.kind === 'meta') return `Meta: ${r.nome}`;
    if (r.kind === 'renda') return TIPO_RENDA[r.tipo] || 'Salário';
    if (r.kind === 'fixo') return `Conta fixa: ${r.nome}`;
    if (r.pendente) return `Pendente: ${r.texto || ''}`;
    return r.obs || cm.get(r.catId)?.nome || 'Lançamento';
  };
  const html = `${topbar('Lixeira')}
    <div class="stack">
      <p class="small ink2" style="margin:0">Fica aqui por 30 dias.</p>
      ${items.length ? `<div class="card tight"><div class="list">${items.map(r => `
        <div class="item"><div class="grow"><div class="t ellipsis">${esc(label(r))}</div><div class="s">${r.data ? esc(fmtDate(r.data)) : ''} · apagado ${esc(fmtDate(r.excluidoEm.slice(0, 10)))}</div></div>
        ${r.valor || r.valorTotal ? `<div class="amt">${money(r.valor || r.valorTotal)}</div>` : ''}
        <button class="btn small outline" data-act="restaurar" data-id="${r.id}">Restaurar</button></div>`).join('')}</div></div>` : emptyArt('A lixeira está vazia.')}
    </div>`;
  return { html };
}

// ================================================================ Ajustes

export function ajustesScreen(ctx) {
  const s = D.settings();
  const ix = D.ix();
  const pagtos = ix.pagto || [];
  const tema = s.tema || 'auto';
  const d = C.diagnostico(s.diagnosticoInicio, today());
  const html = `${topbar('Ajustes')}
    <div class="stack">
      <div class="card stack">
        <h3 class="h3">Aparência</h3>
        <div class="small ink2">Tema</div>
        <div class="seg">${[['auto', 'Automático'], ['light', 'Claro'], ['dark', 'Escuro']].map(([k, l]) => `<button class="${tema === k ? 'on' : ''}" data-act="tema" data-v="${k}">${l}</button>`).join('')}</div>
        <div class="kv"><span>Idioma</span><span>Português</span></div>
        <label class="switch"><span>Abrir com valores escondidos</span><input type="checkbox" id="aj-ocultar" ${s.ocultarPadrao ? 'checked' : ''}></label>
      </div>
      <div class="card stack">
        <h3 class="h3">Você</h3>
        <div class="field"><label for="aj-nome">Nome</label><input class="input" id="aj-nome" maxlength="20" value="${esc(D.nome())}"></div>
        <button class="btn outline small" data-act="salvarnome">Salvar nome</button>
      </div>
      ${bloqueioCard(ctx.temFace)}
      <div class="card stack">
        <h3 class="h3">Diagnóstico</h3>
        <p class="small ink2" style="margin:0">${d ? `Começou em ${esc(fmtDate(d.inicio))}${d.concluido ? `, terminou em ${esc(fmtDate(d.fim))}` : `, termina em ${esc(fmtDate(d.fim))}`}.` : 'Ainda não começou.'}</p>
        <button class="btn outline small" data-act="recomecar">Recomeçar o diagnóstico hoje</button>
      </div>
      <div class="card stack">
        <div class="row between"><h3 class="h3">Como pagou</h3><button class="link" data-act="novopagto">${icon('plus')} Novo</button></div>
        <p class="small ink2" style="margin:0">Só apelidos. Nunca número de cartão ou conta.</p>
        <div class="list">${pagtos.map(p => `<button class="item" data-act="${p.tipo === 'credito' ? 'editcartao' : 'editpagto'}" data-id="${p.id}"><div class="icirc sm">${icon(p.tipo === 'pix' ? 'bolt' : p.tipo === 'dinheiro' ? 'coins' : 'card')}</div>
          <div class="grow"><div class="t">${esc(p.nome)}</div><div class="s">${esc({ credito: 'Crédito', debito: 'Débito', pix: 'Pix', dinheiro: 'Dinheiro' }[p.tipo] || '')}${p.tipo === 'credito' ? (p.fechamento ? ` · fecha dia ${p.fechamento}, vence dia ${p.vencimento}` : ' · sem dias de fatura') : ''}</div></div>${icon('right', 'chev')}</button>`).join('')}</div>
      </div>
      <div class="card stack">
        <h3 class="h3">Backup</h3>
        <p class="small ink2" style="margin:0">Tudo fica só neste celular. Apagar o ícone do app apaga os dados, então baixe um backup de vez em quando e guarde num lugar privado.</p>
        <div class="btns"><button class="btn outline small" data-act="backup">${icon('download')} JSON</button><button class="btn outline small" data-act="csv">${icon('download')} CSV</button></div>
        <label class="btn outline small" style="width:100%">${icon('upload')} Restaurar backup<input type="file" id="aj-file" accept="application/json,.json" hidden></label>
      </div>
      <h3 class="h3" style="margin-top:22px">Planilha Google</h3>
      ${planilhaPassos(s)}
      ${segredoInfo(s)}
      ${s.planilhaUrl ? capturaCard() : ''}
      <p class="hint">Nenhum banco conectado, nunca.</p>
      <button class="btn danger" data-act="apagartudo">Apagar tudo deste celular</button>
      <p class="hint center">GF Finance Tracker · versão ${esc(ctx.version)}</p>
    </div>`;
  return {
    html,
    mount(root) {
      $('#aj-ocultar', root).addEventListener('change', (e) => D.saveSettings({ ocultarPadrao: e.target.checked }));
      $('#aj-file', root).addEventListener('change', (e) => restoreFromFile(e, ctx));
    },
  };
}
