// A fake Google Sheet that runs apps-script/Codigo.gs, for tests.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

function fakeSheets() {
  const abas = new Map();
  class Range {
    constructor(sh, r, c, nr, nc) { Object.assign(this, { sh, r, c, nr, nc }); }
    getValues() { const out = []; for (let i = 0; i < this.nr; i++) { const row = []; for (let j = 0; j < this.nc; j++) row.push(this.sh.cell(this.r + i, this.c + j)); out.push(row); } return out; }
    setValues(v) { assert.equal(v.length, this.nr); v.forEach((row, i) => { assert.equal(row.length, this.nc); row.forEach((x, j) => this.sh.set(this.r + i, this.c + j, x)); }); return this; }
    clearContent() { for (let i = 0; i < this.nr; i++) for (let j = 0; j < this.nc; j++) this.sh.set(this.r + i, this.c + j, ''); return this; }
    setNumberFormat(f) { this.sh.formats.push(f); return this; }
    setFontWeight() { return this; }
  }
  class Sheet {
    constructor(name) { this.name = name; this.data = []; this.formats = []; }
    cell(r, c) { return this.data[r - 1]?.[c - 1] ?? ''; }
    set(r, c, v) { (this.data[r - 1] ||= [])[c - 1] = v; }
    getLastRow() { let n = 0; this.data.forEach((row, i) => { if (row && row.some(x => x !== '' && x != null)) n = i + 1; }); return n; }
    getRange(r, c, nr = 1, nc = 1) { return new Range(this, r, c, nr, nc); }
    setFrozenRows() {}
    appendRow(row) { this.data[this.getLastRow()] = [...row]; }
    deleteRows(r, n) { this.data.splice(r - 1, n); }
    clearContents() { this.data = []; }
  }
  const ss = {
    getName: () => 'Minhas finanças',
    getSheetByName: (n) => abas.get(n) || null,
    insertSheet: (n) => { const s = new Sheet(n); abas.set(n, s); return s; },
  };
  return { abas, ss };
}

export function loadScript(segredo, { captura = '', emails = [], paginas = {} } = {}) {
  const { abas, ss } = fakeSheets();
  const src = readFileSync(new URL('../../apps-script/Codigo.gs', import.meta.url), 'utf8').replace('__SEGREDO__', segredo).replace('__CAPTURA__', captura);
  let uuid = 0;
  const gmail = { labels: new Map(), triggers: [] };
  const threads = emails.map((e) => ({
    labels: [],
    getMessages: () => [{ getSubject: () => e.assunto, getPlainBody: () => e.corpo, getFrom: () => e.de, getDate: () => new Date(e.data || '2026-09-28T12:00:00-03:00') }],
    addLabel(l) { this.labels.push(l.name); },
  }));
  const g = {
    SpreadsheetApp: { getActiveSpreadsheet: () => ss },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: (t) => ({ setMimeType: () => JSON.parse(t) }) },
    Utilities: {
      getUuid: () => `0000-${String(++uuid).padStart(8, '0')}-abcd`,
      formatDate: (d) => new Date(d.getTime() - 3 * 3600000).toISOString().slice(0, 10),
    },
    GmailApp: {
      search: (q) => { gmail.busca = q; return threads.filter(t => !t.labels.includes('gf-lido')); },
      getUserLabelByName: (n) => gmail.labels.get(n) || null,
      createLabel: (n) => { const l = { name: n }; gmail.labels.set(n, l); return l; },
    },
    UrlFetchApp: {
      fetch: (u) => {
        gmail.buscas = (gmail.buscas || []).concat(u);
        const html = paginas[u];
        if (html instanceof Error) throw html;
        return { getResponseCode: () => (html == null ? 404 : 200), getContentText: () => html || '' };
      },
    },
    ScriptApp: {
      getProjectTriggers: () => gmail.triggers,
      deleteTrigger: (t) => { gmail.triggers = gmail.triggers.filter(x => x !== t); },
      newTrigger: (fn) => ({ timeBased: () => ({ everyMinutes: (m) => ({ create: () => { gmail.triggers.push({ getHandlerFunction: () => fn, m }); } }) }) }),
    },
  };
  const fn = new Function(...Object.keys(g), `${src}\nreturn { doPost, doGet, lerEmails, ativarEmails, desativarEmails, lerCompraDoEmail, paraCentavos };`);
  const api = fn(...Object.values(g));
  const post = (body) => api.doPost({ postData: { contents: JSON.stringify(body) } });
  return { post, abas, api, gmail, threads };
}
