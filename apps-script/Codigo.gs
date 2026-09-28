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
// "Qualquer pessoa" só quer dizer que o app consegue chegar aqui sem login;
// sem o código secreto abaixo, nada é lido nem gravado. A planilha continua
// privada, só sua. Nunca coloque número de cartão ou conta aqui.

const SEGREDO = '__SEGREDO__';

const RAW = '_registros';   // um registro do app por linha (o app lê daqui)
const AJUSTES = '_ajustes';

function doPost(e) {
  let req;
  try { req = JSON.parse(e.postData.contents); } catch (err) { return resposta({ ok: false, erro: 'pedido inválido' }); }
  if (!req || SEGREDO.length < 16 || req.segredo !== SEGREDO) return resposta({ ok: false, erro: 'código secreto errado' });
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
