// Check a bank statement (PDF) against the app: read on the phone, never
// uploaded. Shows what the bank has and the app does not, and the other way
// round, with a button to add what is missing.

import * as D from '../data.js';
import * as C from '../core/calc.js';
import * as F from './forms.js';
import { lerExtrato, conferir, movimentosDoApp } from '../core/extrato.js';
import { mascarar } from '../core/fatura.js';
import { linhasDoPdf, SenhaNecessaria } from '../pdf.js';
import { today, fmtDateShort, addDays } from '../core/dates.js';
import { icon } from './icons.js';
import { esc, money, $ } from './dom.js';
import { openSheet, closeSheet } from './overlay.js';

export function conferirExtrato(ctx) {
  const sheet = openSheet(`
    <div class="sheet-head"><h2 class="h3">Conferir extrato</h2><button class="icon-btn" data-x aria-label="Fechar">${icon('x')}</button></div>
    <div class="stack">
      <p class="small ink2" style="margin:0">Escolha o PDF do extrato da conta (do app do banco ou do app Arquivos). Ele é lido aqui no celular e não é enviado para lugar nenhum. Números de conta e documentos ficam escondidos.</p>
      <label class="btn">${icon('upload')} Escolher PDF<input type="file" id="ex-f" accept="application/pdf,.pdf" hidden></label>
      <div id="ex-senha" class="field" hidden><label for="ex-s">Senha do PDF</label><input class="input" id="ex-s" type="password" autocomplete="off"><span class="hint">A senha não é guardada.</span><button class="btn small" data-senha>Abrir</button></div>
      <div id="ex-msg" class="small"></div>
    </div>`);
  sheet.querySelector('[data-x]').onclick = () => closeSheet();
  let arquivo = null;
  const msg = (h) => { $('#ex-msg', sheet).innerHTML = h; };
  const ler = async (senha) => {
    msg('Lendo o PDF...');
    try {
      const { linhas } = await linhasDoPdf(arquivo, senha);
      closeSheet(true);
      resultado(ctx, linhas);
    } catch (e) {
      if (e instanceof SenhaNecessaria) {
        $('#ex-senha', sheet).hidden = false;
        msg(e.errada ? '<span class="bad">Senha errada.</span>' : '');
        setTimeout(() => $('#ex-s', sheet).focus(), 100);
      } else msg(`<span class="bad">${esc(e.message)}</span>`);
    }
  };
  $('#ex-f', sheet).addEventListener('change', (e) => { arquivo = e.target.files?.[0]; if (arquivo) ler(); });
  sheet.addEventListener('click', (e) => { if (e.target.closest('[data-senha]')) ler($('#ex-s', sheet).value); });
}

function resultado(ctx, linhas) {
  const hoje = today();
  const ano = Number(hoje.slice(0, 4));
  // dates written without a year far in the future are from last year (December in a January statement)
  const limite = addDays(hoje, 60);
  const movs = lerExtrato(linhas, { ano }).map(m => (m.data > limite ? { ...m, data: `${ano - 1}${m.data.slice(4)}` } : m));
  const ix = D.ix();
  const r = conferir(movs, movimentosDoApp(ix, C));
  const sinal = (m) => (m.saida ? '−' : '+');
  const linha = (m, add) => `<div class="item" ${add != null ? `data-mov data-saida="${m.saida ? 1 : 0}" data-v="${m.valor}"` : ''}><div class="grow"><div class="t">${esc(m.desc)}</div><div class="s">${esc(fmtDateShort(m.data))}${m.saida ? '' : ' · entrada'}</div></div>
    <div class="amt ${m.saida ? '' : 'good'}">${sinal(m)}&nbsp;${money(m.valor)}</div>${add ? `<button class="btn small" data-add="${esc(JSON.stringify({ valor: m.valor, data: m.data, obs: m.desc }))}">Adicionar</button>` : ''}${add != null ? `<button class="icon-btn" data-ign aria-label="Ignorar esta linha" style="width:30px;height:30px">${icon('x')}</button>` : ''}</div>`;
  const faltamSai = r.faltam.filter(m => m.saida);
  const faltamEnt = r.faltam.filter(m => !m.saida);
  const somaSai = faltamSai.reduce((t, m) => t + m.valor, 0);
  const somaEnt = faltamEnt.reduce((t, m) => t + m.valor, 0);
  const somaTxt = (sai, ent) => `No banco e não no app: <b>${money(sai)}</b> de saídas${ent ? ` e ${money(ent)} de entradas` : ''}. Toque no × para ignorar uma linha (ex.: dinheiro que vai para o mês que vem).`;
  const html = !movs.length
    ? `<p class="small" style="margin:0">Não consegui achar as movimentações neste PDF. Tire um print das linhas abaixo (números longos já estão escondidos) e me mande para eu ajustar a leitura para o seu banco.</p>
      <pre class="relatorio">${esc(linhas.slice(0, 40).map(mascarar).join('\n'))}</pre>`
    : `<p class="small ink2" style="margin:0">${movs.length} movimentações de ${esc(fmtDateShort(r.de))} a ${esc(fmtDateShort(r.ate))}. <b>${r.batem}</b> batem com o app.</p>
      ${faltamSai.length || faltamEnt.length ? `<div class="notice warn">${icon('search')} <span id="ex-soma">${somaTxt(somaSai, somaEnt)}</span></div>` : `<div class="notice good">${icon('check')} <span>Tudo que está no extrato está no app.</span></div>`}
      ${faltamSai.length ? `<h3 class="h3" style="margin:6px 0 0">Saídas que faltam no app</h3><div class="list">${faltamSai.map(m => linha(m, true)).join('')}</div>` : ''}
      ${faltamEnt.length ? `<h3 class="h3" style="margin:6px 0 0">Entradas que faltam no app</h3><div class="list">${faltamEnt.map(m => linha(m, false)).join('')}</div>` : ''}
      ${r.soNoApp.length ? `<h3 class="h3" style="margin:6px 0 0">No app e não no extrato</h3><p class="small ink2" style="margin:0">Pode ser valor ou data diferente, algo lançado duas vezes, ou que ainda não saiu da conta.</p><div class="list">${r.soNoApp.map(m => linha(m)).join('')}</div>` : ''}
      <p class="hint" style="margin:0">Compras no cartão de crédito não aparecem no extrato, só o pagamento da fatura. Nada deste extrato foi guardado.</p>`;
  const sheet = openSheet(`
    <div class="sheet-head"><h2 class="h3">Extrato x app</h2><button class="icon-btn" data-x aria-label="Fechar">${icon('x')}</button></div>
    <div class="stack">${html}</div>`);
  sheet.querySelector('[data-x]').onclick = () => closeSheet();
  sheet.addEventListener('click', (e) => {
    // ignore a line (an advance for next month): out of the list and of the total, nothing saved
    const ign = e.target.closest('[data-ign]');
    if (ign) {
      ign.closest('[data-mov]').remove();
      const restantes = [...sheet.querySelectorAll('[data-mov]')];
      const soma = (saida) => restantes.filter(x => x.dataset.saida === saida).reduce((t, x) => t + Number(x.dataset.v), 0);
      const el = $('#ex-soma', sheet);
      if (el) el.innerHTML = somaTxt(soma('1'), soma('0'));
      return;
    }
    const b = e.target.closest('[data-add]');
    if (!b) return;
    const p = JSON.parse(b.dataset.add);
    closeSheet(true);
    setTimeout(() => F.quickAdd(ctx, { tipo: 'gasto', valor: p.valor, data: p.data, obs: p.obs }), 250);
  });
}
