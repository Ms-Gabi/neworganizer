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
    clearContents() { this.data = []; }
  }
  const ss = {
    getName: () => 'Minhas finanças',
    getSheetByName: (n) => abas.get(n) || null,
    insertSheet: (n) => { const s = new Sheet(n); abas.set(n, s); return s; },
  };
  return { abas, ss };
}

export function loadScript(segredo) {
  const { abas, ss } = fakeSheets();
  const src = readFileSync(new URL('../../apps-script/Codigo.gs', import.meta.url), 'utf8').replace('__SEGREDO__', segredo);
  const g = {
    SpreadsheetApp: { getActiveSpreadsheet: () => ss },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: (t) => ({ setMimeType: () => JSON.parse(t) }) },
  };
  const fn = new Function(...Object.keys(g), `${src}\nreturn { doPost, doGet };`);
  const api = fn(...Object.values(g));
  const post = (body) => api.doPost({ postData: { contents: JSON.stringify(body) } });
  return { post, abas };
}

