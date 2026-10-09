// Import a card bill from the bank's PDF: read on the phone, review, save.
// Every purchase gets its own category. When something is off, a report
// (with long numbers hidden) can be screenshotted and sent for a fix.

import * as D from '../data.js';
import * as C from '../core/calc.js';
import * as F from '../core/fatura.js';
import { linhasDoPdf, SenhaNecessaria } from '../pdf.js';
import { fmtMoney } from '../core/money.js';
import { today, monthOf, fmtDate, fmtDateShort } from '../core/dates.js';
import { icon } from './icons.js';
import { esc, money, $, $$ } from './dom.js';
import { openSheet, closeSheet, toast } from './overlay.js';

const JUROS = 'Juros e IOF';

// Which bill: the one asked for, else the one the PDF says, else the one to pay now.
function escolherFatura(ix, cartao, hoje, vencePedido, venceLido) {
  const fs = C.faturasDoCartao(ix, cartao, hoje);
  if (vencePedido) return vencePedido;
  if (venceLido) {
    const mesmo = fs.find(f => monthOf(f.vence) === monthOf(venceLido));
    if (mesmo) return mesmo.vence;
    return C.faturaDe(C.fechamentoDe(monthOf(venceLido), cartao.fechamento, cartao.vencimento), cartao.fechamento, cartao.vencimento);
  }
  return (fs.find(f => f.status === 'fechada' || f.status === 'atrasada') || fs.find(f => f.status === 'aberta'))?.vence;
}

function memoria(ix) {
  const m = new Map();
  const ls = (ix.lanc || []).filter(l => l.obs && l.catId && !l.pendente).sort((a, b) => (a.data < b.data ? -1 : 1));
  for (const l of ls) m.set(F.chaveDe(l.obs), l.catId);
  for (const p of ix.parc || []) if (p.obs && p.catId) m.set(F.chaveDe(p.obs), p.catId);
  return m;
}

export function importarSheet(ctx, cartaoId, vence = null, { novo = false } = {}) {
  const cartao = D.get(cartaoId);
  const sheet = openSheet(`
    <div class="sheet-head"><h2 class="h3">Importar fatura</h2><button class="icon-btn" data-x aria-label="Fechar">${icon('x')}</button></div>
    <div class="stack" id="imp">
      <p class="small ink2" style="margin:0">${esc(cartao.nome)}${vence ? `, fatura que vence ${esc(fmtDate(vence))}` : ''}. Escolha o PDF da fatura (do app do banco ou do app Arquivos). Ele é lido aqui no celular e não é enviado para lugar nenhum.</p>
      ${novo ? '<p class="small" style="margin:0"><b>Importe a última fatura fechada:</b> ela traz as compras com categoria e as parcelas que ainda vão cair.</p>' : ''}
      <label class="btn">${icon('upload')} Escolher PDF<input type="file" id="imp-f" accept="application/pdf,.pdf" hidden></label>
      <button class="btn ghost" data-sempdf>Não tenho o PDF agora</button>
      <div id="imp-senha" class="field" hidden><label for="imp-s">Senha do PDF</label><input class="input" id="imp-s" type="password" autocomplete="off"><span class="hint">Muitos bancos usam parte do CPF. A senha não é guardada.</span><button class="btn small" data-senha>Abrir</button></div>
      <div id="imp-msg" class="small"></div>
    </div>`);
  sheet.querySelector('[data-x]').onclick = () => closeSheet();
  let arquivo = null;
  const msg = (h) => { $('#imp-msg', sheet).innerHTML = h; };
  const ler = async (senha) => {
    msg('Lendo o PDF...');
    try {
      const { linhas, paginas } = await linhasDoPdf(arquivo, senha);
      closeSheet(true);
      revisar(ctx, cartao, vence, linhas, paginas);
    } catch (e) {
      if (e instanceof SenhaNecessaria) {
        $('#imp-senha', sheet).hidden = false;
        msg(e.errada ? '<span class="bad">Senha errada.</span>' : '');
        setTimeout(() => $('#imp-s', sheet).focus(), 100);
      } else msg(`<span class="bad">${esc(e.message)}</span>`);
    }
  };
  $('#imp-f', sheet).addEventListener('change', (e) => { arquivo = e.target.files?.[0]; if (arquivo) ler(); });
  sheet.addEventListener('click', (e) => {
    if (e.target.closest('[data-senha]')) ler($('#imp-s', sheet).value);
    if (e.target.closest('[data-sempdf]')) { closeSheet(); setTimeout(() => ctx.act?.('saldocartao', { id: cartaoId }), 300); }
  });
}

function revisar(ctx, cartao, vencePedido, linhas, paginas) {
  const ix = D.ix();
  const hoje = today();
  const venceGuess = vencePedido || escolherFatura(ix, cartao, hoje, null, null);
  // first pass to read the due date in the PDF, then read again with the right year
  const pre = F.lerFatura(linhas, { ref: monthOf(venceGuess || hoje) });
  const vence = escolherFatura(ix, cartao, hoje, vencePedido, pre.vencimento) || venceGuess;
  const r = F.lerFatura(linhas, { ref: monthOf(vence) });
  const fecha = C.fechamentoDe(monthOf(vence), cartao.fechamento, cartao.vencimento);
  const cmAll = C.catMap(ix);
  // one A to Z list, shown as "Group › Subcategory"
  const cats = [...C.escolhiveis(ix, 'variavel'), ...C.escolhiveis(ix, 'fixo')]
    .sort((a, b) => C.nomeCat(cmAll, a.id).localeCompare(C.nomeCat(cmAll, b.id), 'pt-BR', { sensitivity: 'base' }));
  const mem = memoria(ix);
  // already in the app: on this card, or typed without a card (Pix, cash, nothing chosen) by mistake;
  // never one on another credit card
  const outroCartao = new Set((ix.pagto || []).filter(p => p.tipo === 'credito' && p.id !== cartao.id).map(p => p.id));
  const doCartao = (ix.lanc || []).filter(l => !l.pendente && (l.tipo === 'gasto' || l.tipo === 'fixa') && !outroCartao.has(l.pagto))
    .sort((a, b) => (a.pagto === cartao.id ? -1 : 0) - (b.pagto === cartao.id ? -1 : 0));
  const usados = new Set();
  const planos = (ix.parc || []).filter(p => p.pagto === cartao.id);
  let ajustadas = 0;
  const rows = r.itens.map((it, k) => {
    const sug = F.sugerirCategoria(it.desc, mem, cats);
    let dup = false;
    let mover = null;
    let data = it.data;
    if (it.parcela) {
      dup = planos.some(p => p.n === it.parcela.n && Math.abs(Math.round(p.valorTotal / p.n) - it.valor) <= 1);
    } else {
      const achado = F.acharLancado(it, doCartao, usados);
      if (achado) { usados.add(achado.id); dup = true; if (achado.pagto !== cartao.id) mover = achado.id; }
      if (C.faturaDe(data, cartao.fechamento, cartao.vencimento) !== vence) { data = fecha; ajustadas++; }
    }
    return { k, ...it, data, catId: sug.catId, novaCat: sug.catId ? null : sug.nome || null, dup, mover, usar: !dup };
  });
  const iniciais = (ix.faturaInicial || []).filter(f => f.pagto === cartao.id && f.vence === vence);
  const inicial = iniciais.reduce((a, f) => a + f.valor, 0);

  const relatorio = () => [
    `GF Finance · relatório de importação (leitor v${F.VERSAO_LEITOR}, app ${ctx.version})`,
    `Formato das datas: ${r.estilos.join(', ') || 'nenhum reconhecido'}`,
    `Páginas: ${paginas} · linhas de texto: ${linhas.length}`,
    `Fatura escolhida: vence ${fmtDate(vence)} (fecha ${fmtDate(fecha)})`,
    `Vencimento lido no PDF: ${r.vencimento ? fmtDate(r.vencimento) : 'não encontrado'}`,
    `Compras encontradas: ${r.itens.length} (parceladas: ${r.itens.filter(i => i.parcela).length}, estornos: ${r.itens.filter(i => i.valor < 0).length})`,
    `Parcelas de próximas faturas (separadas, não contam): ${r.futuras.length}${r.futuras.length ? ` · ${fmtMoney(r.futuras.reduce((a, x) => a + x.valor, 0))}` : ''}`,
    `Pagamentos ignorados: ${r.pagamentos.length}`,
    `Já lançadas antes: ${rows.filter(x => x.dup).length}`,
    `Sem categoria sugerida: ${rows.filter(x => !x.catId && !x.novaCat).length}`,
    `Total no PDF: ${r.total != null ? fmtMoney(r.total) : 'não encontrado'} · soma lida: ${fmtMoney(r.soma)}${r.diferenca != null ? ` · diferença: ${fmtMoney(r.diferenca)}` : ''}`,
    `Datas fora do ciclo, colocadas no fechamento: ${ajustadas}`,
    `Linhas com valor que não entendi: ${r.naoEntendidas.length}`,
    ...r.naoEntendidas.slice(0, 25).map(l => `  · ${F.semBanco(F.mascarar(l))}`),
    ...(r.diferenca ? ['Compras lidas (data · parcela · valor):', ...r.itens.map(i => `  · ${fmtDateShort(i.data)}${i.parcela ? ` · ${i.parcela.i}/${i.parcela.n}` : ''} · ${fmtMoney(i.valor)}`)] : []),
    ...(r.itens.length ? [] : ['Primeiras linhas do PDF com valor:', ...linhas.filter(l => /\d,\d{2}/.test(l)).slice(0, 25).map(l => `  · ${F.semBanco(F.mascarar(l))}`)]),
  ].join('\n');

  const problemas = [];
  if (!r.itens.length) problemas.push('Não encontrei nenhuma compra neste PDF.');
  if (r.diferenca) problemas.push(`A soma das compras não bate com o total da fatura (diferença de ${fmtMoney(r.diferenca)}). Pode ser saldo anterior, juros ou uma linha que não li.`);
  if (r.naoEntendidas.length) problemas.push(`${r.naoEntendidas.length} ${r.naoEntendidas.length === 1 ? 'linha com valor não foi entendida' : 'linhas com valor não foram entendidas'}.`);

  const catOpts = (sel, nova) => `${nova ? `<option value="__nova" selected>${esc(nova)} (nova)</option>` : ''}<option value="" ${!sel && !nova ? 'selected' : ''}>Sem categoria</option>${cats.map(c => `<option value="${c.id}" ${c.id === sel ? 'selected' : ''}>${esc(C.nomeCat(cmAll, c.id))}</option>`).join('')}`;
  const sheet = openSheet(`
    <div class="sheet-head"><h2 class="h3">Conferir compras</h2><button class="icon-btn" data-x aria-label="Fechar">${icon('x')}</button></div>
    <div class="stack">
      <div class="small ink2">${esc(cartao.nome)} · fatura que vence ${esc(fmtDate(vence))}. ${rows.length} ${rows.length === 1 ? 'compra lida' : 'compras lidas'}${r.total != null ? `, total do PDF ${esc(fmtMoney(r.total))}` : ''}.</div>
      ${problemas.length ? `<button class="notice warn" data-rel>${icon('alert')}<div class="grow">${problemas.map(esc).join('<br>')}<br><b>Ver relatório</b> (tire um print e mande para ajustar)</div></button>` : ''}
      ${rows.length ? `<div class="imp-list">${rows.map(x => `<div class="imp-row ${x.dup ? 'dup' : ''}" data-k="${x.k}">
        <input type="checkbox" class="imp-ok" ${x.usar ? 'checked' : ''} aria-label="Importar">
        <div class="grow">
          <input class="imp-desc" value="${esc(x.desc)}" maxlength="60" aria-label="Onde / o quê">
          <div class="s">${esc(fmtDateShort(x.data))}${x.parcela ? ` · parcela ${x.parcela.i}/${x.parcela.n}` : ''}${x.dup ? (x.mover ? ' · já lançada sem o cartão: passa para este cartão' : ' · já lançada') : ''}</div>
          <select class="imp-cat" aria-label="Categoria">${catOpts(x.catId, x.novaCat)}</select>
        </div>
        <div class="amt ${x.valor < 0 ? 'good' : ''}">${money(x.valor)}</div>
      </div>`).join('')}</div>` : ''}
      ${inicial && rows.length ? `<label class="switch"><span>Trocar o valor informado no começo (${esc(fmtMoney(inicial))}) por estas compras<br><span class="hint">Assim nada conta duas vezes</span></span><input type="checkbox" id="imp-subst" checked></label>` : ''}
      ${rows.length ? '<button class="btn" data-importar>Importar</button>' : ''}
      <button class="btn outline" data-rel>Ver relatório</button>
      <div id="imp-rel" class="stack-sm" hidden>
        <p class="small ink2" style="margin:0">Tire um print (ou copie) e mande para ajustar o leitor. Números longos (cartão, conta, CPF) e o nome do banco já aparecem escondidos.</p>
        <pre class="relatorio">${esc(relatorio())}</pre>
        <button class="btn outline small" data-copiar>Copiar texto</button>
      </div>
    </div>`);
  sheet.querySelector('[data-x]').onclick = () => closeSheet();
  const contar = () => { const n = $$('.imp-ok', sheet).filter(x => x.checked).length; const b = sheet.querySelector('[data-importar]'); if (b) b.textContent = `Importar ${n} ${n === 1 ? 'compra' : 'compras'}`; };
  contar();
  sheet.addEventListener('change', contar);
  sheet.addEventListener('click', async (e) => {
    if (e.target.closest('[data-rel]')) {
      const box = $('#imp-rel', sheet);
      box.hidden = false;
      return box.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
    if (e.target.closest('[data-copiar]')) {
      try { await navigator.clipboard.writeText(relatorio()); toast('Relatório copiado'); } catch (ex) { toast('Não consegui copiar. Tire um print.'); }
      return;
    }
    if (!e.target.closest('[data-importar]')) return;
    const todas = $$('.imp-row', sheet).map(el => {
      const x = rows[Number(el.dataset.k)];
      return { ...x, usar: el.querySelector('.imp-ok').checked, desc: el.querySelector('.imp-desc').value.trim().slice(0, 60) || x.desc, cat: el.querySelector('.imp-cat').value };
    });
    // a purchase typed without the card is the same one: it moves to this card, never counted twice
    const mover = todas.filter(x => !x.usar && x.mover).map(x => D.get(x.mover)).filter(Boolean).map(l => ({ ...l, pagto: cartao.id }));
    const escolhidas = todas.filter(x => x.usar);
    if (!escolhidas.length && !mover.length) return toast('Nenhuma compra marcada.');
    // a missing suggested category is created once
    const novas = new Map();
    for (const x of escolhidas.filter(x => x.cat === '__nova')) {
      if (!novas.has(x.novaCat)) {
        const c = await D.save({ kind: 'cat', nome: x.novaCat, grupo: 'variavel', icone: x.novaCat === JUROS ? 'receipt' : 'dots', ordem: 90, extra: false });
        novas.set(x.novaCat, c.id);
      }
    }
    const recs = escolhidas.map(x => {
      const catId = x.cat === '__nova' ? novas.get(x.novaCat) : (x.cat || null);
      if (x.parcela) return { kind: 'parc', ...F.planoDaParcela(x, fecha), catId, pagto: cartao.id, obs: x.desc, origem: 'pdf' };
      return { kind: 'lanc', tipo: 'gasto', valor: x.valor, data: x.data, catId, pagto: cartao.id, obs: x.desc, origem: 'pdf' };
    });
    await D.saveMany([...recs, ...mover]);
    if (inicial && $('#imp-subst', sheet)?.checked) for (const f of iniciais) await D.remove(f.id);
    closeSheet();
    toast(`${recs.length} ${recs.length === 1 ? 'compra importada' : 'compras importadas'}${mover.length ? `, ${mover.length} já ${mover.length === 1 ? 'lançada passou' : 'lançadas passaram'} para o cartão` : ''}`);
    // during setup, stay on the setup step (it now lists what was imported)
    if (D.settings().iniciado) ctx.go(`#/fatura/${cartao.id}~${vence}`);
  });
}
