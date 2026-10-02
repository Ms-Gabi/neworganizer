// GF Finance Tracker: a ponte entre o app e a SUA planilha Google.
//
// Como instalar (uma vez, de preferência no computador):
// 1. Crie uma planilha nova e privada no Google Sheets.
// 2. Extensões > Apps Script. Apague o que estiver lá e cole este código
//    inteiro (o botão "Copiar código" do app já coloca o seu código secreto).
// 3. Salve. Implantar > Nova implantação > tipo "App da Web".
//    Executar como: Eu. Quem pode acessar: Qualquer pessoa.
// 4. Autorize com a sua conta Google e copie a URL do app da Web.
// 5. Cole a URL no app, em Ajustes > Planilha Google (ou na configuração inicial).
//
// Captura automática (opcional):
// - Atalhos do iPhone (Apple Pay e "Anotar gasto") mandam só valor, texto e
//   data com o CÓDIGO DE CAPTURA, que só consegue criar Pendentes.
// - E-mails de compra: no editor do Apps Script, escolha a função
//   ativarEmails e toque em Executar (uma vez). A cada 30 minutos ela lê os
//   e-mails de confirmação de compra da SUA conta e cria Pendentes com valor,
//   loja e data. Para parar: execute desativarEmails.
//
// "Qualquer pessoa" só quer dizer que o app consegue chegar aqui sem login;
// sem o código secreto abaixo, nada é lido nem gravado. A planilha continua
// privada, só sua. Nunca coloque número de cartão ou conta aqui.

const SEGREDO = '__SEGREDO__';
const SEGREDO_CAPTURA = '__CAPTURA__';

// E-mails que parecem confirmação de compra (dá para ajustar esta busca).
const EMAIL_BUSCA = 'newer_than:3d -label:gf-lido -category:promotions -category:social ' +
  '{subject:compra subject:pedido subject:recibo subject:"pagamento aprovado" subject:"pagamento confirmado" subject:transação subject:transacao subject:"order confirmation" subject:receipt}';
const EMAIL_ROTULO = 'gf-lido';

const RAW = '_registros';   // um registro do app por linha (o app lê daqui)
const AJUSTES = '_ajustes';

function doPost(e) {
  let req;
  try { req = JSON.parse(e.postData.contents); } catch (err) { return resposta({ ok: false, erro: 'pedido inválido' }); }
  if (req && req.acao === 'capturar') {
    // the capture code can only create a Pendente: it never reads anything
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    if (SEGREDO_CAPTURA.length < 16 || (req.segredo !== SEGREDO_CAPTURA && req.segredo !== SEGREDO)) {
      anotarCaptura(ss, req, 'código de captura errado');
      return resposta({ ok: false, erro: 'código de captura errado' });
    }
    const trava = LockService.getScriptLock();
    trava.waitLock(25000);
    try {
      const rec = capturar(ss, req);
      anotarCaptura(ss, req, rec ? (rec.valor ? 'ok' : 'ok, sem valor') : 'valor inválido');
      return rec ? resposta({ ok: true, valor: rec.valor / 100, texto: rec.texto }) : resposta({ ok: false, erro: 'valor inválido' });
    } finally {
      trava.releaseLock();
    }
  }
  if (!req || SEGREDO.length < 16 || req.segredo !== SEGREDO) return resposta({ ok: false, erro: 'código secreto errado' });
  // a supermarket receipt: the app cannot open the government page itself
  // (the browser blocks it), so the script fetches it and hands it back
  if (req.acao === 'nfce') return resposta(buscarNota(req.url));
  const lock = LockService.getScriptLock();
  lock.waitLock(25000);
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    if (req.acao === 'testar') return resposta({ ok: true, planilha: ss.getName() });
    const recs = gravarRegistros(ss, Array.isArray(req.recs) ? req.recs : []);
    const ajustes = gravarAjustes(ss, req.ajustes);
    if (req.tabelas && typeof req.tabelas === 'object') gravarTabelas(ss, req.tabelas);
    return resposta({ ok: true, recs, ajustes });
  } finally {
    lock.releaseLock();
  }
}

function doGet() {
  return resposta({ ok: true, app: 'gf-organizer' });
}

function resposta(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function aba(ss, nome, cab) {
  let sh = ss.getSheetByName(nome);
  if (!sh) {
    sh = ss.insertSheet(nome);
    if (cab) {
      sh.getRange(1, 1, 1, cab.length).setValues([cab]).setFontWeight('bold');
      sh.setFrozenRows(1);
    }
  }
  return sh;
}

// Upsert by id: the most recent edit wins. Nothing is ever deleted here
// (deleted records carry excluidoEm). Returns every record.
function gravarRegistros(ss, novos) {
  const cab = ['id', 'kind', 'editadoEm', 'excluidoEm', 'json'];
  const sh = aba(ss, RAW, cab);
  const n = sh.getLastRow() - 1;
  const linhas = n > 0 ? sh.getRange(2, 1, n, 5).getValues() : [];
  const pos = {};
  linhas.forEach((l, i) => { pos[String(l[0])] = i; });
  const extra = [];
  let mudou = false;
  for (const r of novos) {
    if (!r || typeof r.id !== 'string' || !/^[A-Za-z0-9_-]{1,40}$/.test(r.id)) continue;
    const linha = [r.id, String(r.kind || ''), String(r.editadoEm || ''), String(r.excluidoEm || ''), JSON.stringify(r)];
    const i = pos[r.id];
    if (i == null) { pos[r.id] = linhas.length + extra.length; extra.push(linha); }
    else if (String(r.editadoEm || '') > String(linhas[i][2] || '')) { linhas[i] = linha; mudou = true; }
  }
  // plain text, so Sheets never turns dates or ids into something else
  if (mudou && linhas.length) sh.getRange(2, 1, linhas.length, 5).setNumberFormat('@').setValues(linhas);
  if (extra.length) sh.getRange(linhas.length + 2, 1, extra.length, 5).setNumberFormat('@').setValues(extra);
  const todas = linhas.concat(extra);
  const out = [];
  for (const l of todas) { try { out.push(JSON.parse(l[4])); } catch (err) { /* linha editada à mão */ } }
  return out;
}

function gravarAjustes(ss, ajustes) {
  const sh = aba(ss, AJUSTES, ['chave', 'valor']);
  const n = sh.getLastRow() - 1;
  const atual = {};
  if (n > 0) sh.getRange(2, 1, n, 2).getValues().forEach(l => { try { atual[l[0]] = JSON.parse(l[1]); } catch (err) { /* ignore */ } });
  if (ajustes && typeof ajustes === 'object') {
    for (const k of Object.keys(ajustes)) if (ajustes[k] != null) atual[k] = ajustes[k];
    const linhas = Object.keys(atual).map(k => [k, JSON.stringify(atual[k])]);
    if (n > 0) sh.getRange(2, 1, n, 2).clearContent();
    if (linhas.length) sh.getRange(2, 1, linhas.length, 2).setNumberFormat('@').setValues(linhas);
  }
  return atual;
}

// Readable tabs, rebuilt by the app on every sync (the app does the math).
// tabela = { cab: [...], tipos: ['data'|'mes'|'dinheiro'|'pct'|'texto'|'numero'], linhas: [[...]] }
function gravarTabelas(ss, tabelas) {
  for (const nome of Object.keys(tabelas)) {
    const t = tabelas[nome];
    if (!t || !Array.isArray(t.cab) || !Array.isArray(t.linhas) || nome.charAt(0) === '_') continue;
    const sh = aba(ss, nome);
    sh.clearContents();
    const cols = t.cab.length;
    const linhas = [t.cab].concat(t.linhas.map(l => l.slice(0, cols).map((v, j) => celula(v, (t.tipos || [])[j]))));
    for (const l of linhas) while (l.length < cols) l.push('');
    sh.getRange(1, 1, linhas.length, cols).setValues(linhas);
    sh.getRange(1, 1, 1, cols).setFontWeight('bold');
    sh.setFrozenRows(1);
    (t.tipos || []).forEach((tipo, j) => {
      if (linhas.length < 2) return;
      const r = sh.getRange(2, j + 1, linhas.length - 1, 1);
      if (tipo === 'dinheiro') r.setNumberFormat('"R$" #,##0.00');
      else if (tipo === 'data') r.setNumberFormat('dd/mm/yyyy');
      else if (tipo === 'mes') r.setNumberFormat('mm/yyyy');
      else if (tipo === 'pct') r.setNumberFormat('0.0%');
      else if (tipo === 'texto') r.setNumberFormat('@');
    });
  }
}

function celula(v, tipo) {
  if (v == null) return '';
  if (tipo === 'dinheiro') return Number(v) / 100;          // centavos -> reais
  if (tipo === 'pct') return Number(v) / 10000;             // pontos-base -> fração
  if ((tipo === 'data' || tipo === 'mes') && typeof v === 'string') {
    const p = v.split('-').map(Number);
    if (p.length >= 2) return new Date(p[0], p[1] - 1, p[2] || 1);
  }
  // text that looks like a formula stays text
  if (typeof v === 'string' && /^[=+\-@]/.test(v)) return "'" + v;
  return v;
}

// ---------------------------------------------------------------- captura (atalhos e e-mails)

// "R$ 1.234,56", "1234,56", "23.9", 23.9, "R$23" -> centavos
function paraCentavos(v) {
  if (typeof v === 'number') return isFinite(v) ? Math.round(v * 100) : null;
  let s = String(v == null ? '' : v).replace(/[^\d.,-]/g, '');
  if (!s) return null;
  const virg = s.lastIndexOf(',');
  const ponto = s.lastIndexOf('.');
  if (virg > ponto) s = s.replace(/\./g, '').replace(',', '.');
  else if (ponto > virg && s.length - ponto - 1 === 3 && virg < 0) s = s.replace(/\./g, '');
  else s = s.replace(/,/g, '');
  const n = parseFloat(s);
  return isFinite(n) ? Math.round(n * 100) : null;
}

// never keep card, account, order or document numbers
function limparTexto(t) {
  return String(t == null ? '' : t).replace(/\d{3}\.?\d{3}\.?\d{3}-?\d{2}/g, ' ').replace(/\d{4,}/g, ' ')
    .replace(/[<>"]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
}

function hojeBR() {
  return Utilities.formatDate(new Date(), 'America/Sao_Paulo', 'yyyy-MM-dd');
}

function dataOk(d) {
  if (d instanceof Date) return Utilities.formatDate(d, 'America/Sao_Paulo', 'yyyy-MM-dd');
  const s = String(d || '');
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  return m ? m[3] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[1]).slice(-2) : null;
}

function pendente(valor, texto, data, origem) {
  const agora = new Date().toISOString();
  return {
    id: 'cap' + Utilities.getUuid().replace(/-/g, '').slice(0, 24), kind: 'lanc', pendente: true,
    valor: valor, texto: limparTexto(texto), data: dataOk(data) || hojeBR(), origem: origem,
    criadoEm: agora, editadoEm: agora,
  };
}

// The last 50 capture attempts, to see what the iPhone really sent (never the code).
function anotarCaptura(ss, req, resultado) {
  try {
    const sh = aba(ss, '_capturas', ['quando', 'resultado', 'valor recebido', 'texto recebido', 'origem']);
    const quando = Utilities.formatDate(new Date(), 'America/Sao_Paulo', 'dd/MM/yyyy HH:mm:ss');
    sh.appendRow([quando, resultado, String(req && req.valor != null ? req.valor : '(vazio)').slice(0, 40), limparTexto(req && req.texto) || '(vazio)', String((req && req.origem) || '').slice(0, 20)]);
    const n = sh.getLastRow() - 1;
    if (n > 50) sh.deleteRows(2, n - 50);
  } catch (err) { /* the log never blocks a capture */ }
}

function capturar(ss, req) {
  let valor = paraCentavos(req.valor);
  if (valor > 10000000) return null;
  // no amount but a store: still a Pendente, the amount is typed in the app
  if (!valor || valor <= 0) {
    if (!limparTexto(req.texto)) return null;
    valor = 0;
  }
  const origem = ['applepay', 'atalho', 'email'].indexOf(req.origem) >= 0 ? req.origem : 'atalho';
  const rec = pendente(valor, req.texto, req.data, origem);
  gravarRegistros(ss, [rec]);
  return rec;
}

// A purchase in a confirmation e-mail: the amount on a "total / valor /
// compra aprovada" line (or the only amount), and the store.
function lerCompraDoEmail(assunto, corpo, de) {
  const tudo = (assunto || '') + '\n' + (corpo || '');
  if (/cancelad|estorn|reembols|devolu|fatura (est[aá] )?dispon|boleto gerado|pix recebido|voc[eê] recebeu|transfer[eê]ncia recebida/i.test(tudo)) return null;
  const RS = /R\$\s?(\d{1,3}(?:\.\d{3})*,\d{2}|\d+,\d{2})/;
  const linhas = tudo.split(/\r?\n/);
  let valor = null;
  const chave = /(total|valor|compra aprovada|compra de|pagamento de|pago|cobrad)/i;
  for (const l of linhas) {
    const m = l.match(RS);
    if (m && chave.test(l) && !/frete|desconto|subtotal|economi|cashback|parcela de/i.test(l)) { valor = m[1]; if (/total/i.test(l)) break; }
  }
  if (!valor) {
    const todos = tudo.match(new RegExp(RS.source, 'g')) || [];
    const unicos = todos.filter((x, i) => todos.indexOf(x) === i);
    if (unicos.length !== 1) return null;
    valor = unicos[0].match(RS)[1];
  }
  let loja = null;
  const NOME = "([A-Za-zÀ-ú0-9*&' .-]{3,40}?)(?:\\s+(?:no|na|em|com|dia|às|as|foi|,)\\b|[.\\n,]|$)";
  const emLoja = tudo.match(new RegExp('R\\$\\s?[\\d.,]+\\s+(?:em|no|na)\\s+' + NOME, 'i')) ||
    tudo.match(new RegExp('compra[^\\n]*?\\s(?:em|no|na)\\s+(?!cart[aã]o|app\\b|site\\b)' + NOME, 'i'));
  if (emLoja) loja = emLoja[1];
  if (!loja) {
    const nome = String(de || '').replace(/<.*>/, '').replace(/"/g, '').trim();
    loja = nome && !/@/.test(nome) ? nome : String(de || '').replace(/.*@/, '').replace(/>.*/, '').split('.')[0];
  }
  return { valor: paraCentavos(valor), texto: limparTexto(loja) };
}

function lerEmails() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const rotulo = GmailApp.getUserLabelByName(EMAIL_ROTULO) || GmailApp.createLabel(EMAIL_ROTULO);
  const recs = [];
  for (const t of GmailApp.search(EMAIL_BUSCA, 0, 40)) {
    for (const m of t.getMessages()) {
      const c = lerCompraDoEmail(m.getSubject(), m.getPlainBody(), m.getFrom());
      if (c && c.valor > 0) recs.push(pendente(c.valor, c.texto, m.getDate(), 'email'));
    }
    t.addLabel(rotulo);
  }
  if (recs.length) {
    const lock = LockService.getScriptLock();
    lock.waitLock(25000);
    try { gravarRegistros(ss, recs); } finally { lock.releaseLock(); }
  }
  return recs.length;
}

function ativarEmails() {
  desativarEmails();
  ScriptApp.newTrigger('lerEmails').timeBased().everyMinutes(30).create();
  return lerEmails();
}

function desativarEmails() {
  for (const t of ScriptApp.getProjectTriggers()) if (t.getHandlerFunction() === 'lerEmails') ScriptApp.deleteTrigger(t);
}

// ---------------------------------------------------------------- nota fiscal (NFC-e)

// Only the state tax pages (.gov.br) that the receipt's QR code points to.
function buscarNota(url) {
  const u = String(url || '').trim();
  if (!/^https?:\/\/[a-z0-9.-]+\.gov\.br\//i.test(u)) return { ok: false, erro: 'Esse QR code não é de uma nota fiscal.' };
  try {
    const r = UrlFetchApp.fetch(u, { followRedirects: true, muteHttpExceptions: true, headers: { 'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)' } });
    const status = r.getResponseCode();
    if (status >= 400) return { ok: false, erro: 'O site da nota respondeu com erro ' + status + '. Tente de novo mais tarde.' };
    return { ok: true, html: r.getContentText().slice(0, 600000) };
  } catch (err) {
    // the real reason (no permission yet, site blocked, timeout), to know what to fix
    const motivo = String((err && err.message) || err).replace(/https?:\/\/\S+/g, '').slice(0, 160);
    return { ok: false, erro: 'Não consegui abrir o site da nota (' + motivo + ').' };
  }
}
