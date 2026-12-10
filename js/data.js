// In-memory data layer over IndexedDB. Screens read `ix()` (an index of the
// visible records) and write through save / remove; every write re-renders.

import * as store from './store.js';
import { index } from './core/calc.js';
import { defaultCats, DEFAULT_PAGTOS, planoGrupos } from './seed.js';

export const APP_ID = 'gf-organizer';

const DEFAULT_SETTINGS = {
  planilhaUrl: '',          // my Apps Script web app (Google Sheet)
  planilhaSegredo: '',      // secret code that only my sheet knows
  nome: 'Gabi',
  iniciado: false,
  ocultar: false,
  ultimo: {},                // last tipo / categoria / pagto used on quick-add
  diagnosticoInicio: null,   // 'aaaa-mm-dd': the first day of the 30-day diagnosis
};

const state = { recs: new Map(), settings: { ...DEFAULT_SETTINGS }, ix: null };
const listeners = new Set();

export function newId() {
  const b = new Uint8Array(9);
  crypto.getRandomValues(b);
  return Array.from(b, x => x.toString(36).padStart(2, '0')).join('').slice(0, 14);
}

const nowIso = () => new Date().toISOString();

export async function load() {
  const [all, settings] = await Promise.all([store.recs.all(), store.kv.get('settings')]);
  state.recs = new Map(all.map(r => [r.id, r]));
  state.settings = { ...DEFAULT_SETTINGS, ...(settings || {}) };
  state.ix = null;
}

export function subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); }
function emit() { state.ix = null; for (const fn of listeners) fn(); }

export function ix() {
  if (!state.ix) state.ix = index([...state.recs.values()]);
  return state.ix;
}

export function get(id) { return state.recs.get(id) || null; }
export function allRecs() { return [...state.recs.values()]; }

export function settings() { return state.settings; }
export async function saveSettings(patch) {
  state.settings = { ...state.settings, ...patch };
  await store.kv.set('settings', state.settings);
  emit();
}

export const nome = () => state.settings.nome || 'Gabi';

function stamp(rec) {
  const t = nowIso();
  const out = { ...rec };
  if (!out.id) out.id = newId();
  if (!out.criadoEm) out.criadoEm = t;
  out.editadoEm = t;
  out._pendente = true;
  return out;
}

export async function save(rec) {
  const r = stamp(rec);
  state.recs.set(r.id, r);
  await store.recs.put(r);
  await touchActivity(r);
  emit();
  return r;
}

export async function saveMany(list) {
  const out = list.map(stamp);
  for (const r of out) state.recs.set(r.id, r);
  await store.recs.putMany(out);
  if (out.length) await touchActivity(out[0]);
  emit();
  return out;
}

async function touchActivity(r) {
  if (r.kind !== 'lanc' && r.kind !== 'parc') return;
  state.settings.ultimaAtividade = nowIso();
  await store.kv.set('settings', state.settings);
}

// Deleting is a tombstone (Lixeira, 30 days), never a hard delete.
export async function remove(id) {
  const r = state.recs.get(id);
  if (!r) return;
  await save({ ...r, excluidoEm: nowIso() });
}

export async function removeMany(ids) {
  const t = nowIso();
  await saveMany(ids.map(id => state.recs.get(id)).filter(Boolean).map(r => ({ ...r, excluidoEm: t })));
}

export async function restore(id) {
  const r = state.recs.get(id);
  if (!r) return;
  const { excluidoEm, ...rest } = r;
  await save(rest);
}

export function lixeira() {
  const limite = Date.now() - 30 * 86400000;
  return [...state.recs.values()]
    .filter(r => r.excluidoEm && Date.parse(r.excluidoEm) > limite && ['lanc', 'parc', 'meta', 'renda', 'fixo', 'pagfat', 'faturaInicial', 'pagto'].includes(r.kind))
    .sort((a, b) => (a.excluidoEm < b.excluidoEm ? 1 : -1));
}

// ---------------------------------------------------------------- setup

export async function setupDefaults() {
  const live = [...state.recs.values()].filter(r => !r.excluidoEm);
  const novos = [];
  if (!live.some(r => r.kind === 'cat')) novos.push(...defaultCats(newId));
  if (!live.some(r => r.kind === 'pagto')) novos.push(...DEFAULT_PAGTOS());
  if (novos.length) await saveMany(novos);
  await garantirGrupos();
}

// Keeps the categories on the phone in the current shape: every group
// exists, each subcategory sits in its group (moving it if it was elsewhere,
// renaming an old name), and nothing ever loses its entries. A category that
// became a group (Casa, Saúde e farmácia) keeps what was recorded on it.
export async function garantirGrupos() {
  const cats = [...state.recs.values()].filter(r => r.kind === 'cat' && !r.excluidoEm);
  if (!cats.length) return;
  const mudar = planoGrupos(cats, newId);
  if (mudar.length) await saveMany(mudar);
}

// ---------------------------------------------------------------- validation

// Records that come from outside the phone (backup files now, the sheet
// later) are untrusted: check every field the screens rely on.
const KINDS = new Set(['cat', 'lanc', 'parc', 'renda', 'base', 'plano', 'fixo', 'meta', 'pagto', 'pagfat', 'faturaInicial']);
const ID = /^[A-Za-z0-9_-]{1,40}$/;
const REFS = ['catId', 'fixoId', 'metaId', 'pagto', 'pai', 'daMeta'];
const INTS = ['valor', 'valorTotal', 'valorPrevisto', 'alvo', 'aporteMensal', 'curtir', 'n', 'diaVenc', 'mesVenc', 'fechamento', 'vencimento', 'ordem', 'freelaGuardar', 'guardarMensal', 'jaPagas', 'valorVez', 'guardar'];
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const MONTH = /^\d{4}-\d{2}$/;
const TEXTS = ['nome', 'obs', 'texto', 'frase', 'icone', 'origem', 'tipo', 'grupo', 'cobranca'];
const BOOLS = ['pendente', 'voluntario', 'separado', 'extra', 'anual', 'assinatura', 'arquivada', 'arquivado', 'exemplo', 'recorrente', 'depois', 'fim', 'varia', 'inicial', 'pontual', 'pagoNoCartao', 'guardarAuto'];

export function validRec(r) {
  if (!r || typeof r !== 'object' || Array.isArray(r)) return false;
  if (typeof r.id !== 'string' || !ID.test(r.id) || !KINDS.has(r.kind)) return false;
  for (const k of REFS) if (r[k] != null && !(typeof r[k] === 'string' && ID.test(r[k]))) return false;
  for (const k of INTS) if (r[k] != null && !Number.isSafeInteger(r[k])) return false;
  for (const k of ['data', 'vence', 'primeira']) if (r[k] != null && !(typeof r[k] === 'string' && DATE.test(r[k]))) return false;
  for (const k of ['mes', 'prazo', 'desde', 'ate', 'quitadoMes']) if (r[k] != null && !(typeof r[k] === 'string' && MONTH.test(r[k]))) return false;
  for (const k of TEXTS) if (r[k] != null && (typeof r[k] !== 'string' || r[k].length > 200)) return false;
  for (const k of BOOLS) if (r[k] != null && typeof r[k] !== 'boolean') return false;
  if (r.diasSemana != null && (!Array.isArray(r.diasSemana) || r.diasSemana.length > 7 || !r.diasSemana.every(d => Number.isInteger(d) && d >= 0 && d <= 6))) return false;
  if (r.cada != null && r.cada !== 1 && r.cada !== 2) return false;
  if (r.refs != null && (!Array.isArray(r.refs) || r.refs.length > 50 || !r.refs.every(x => typeof x === 'string' && ID.test(x)))) return false;
  if (r.itens != null) {
    if (!Array.isArray(r.itens) || r.itens.length > 300) return false;
    for (const i of r.itens) if (!i || typeof i.d !== 'string' || i.d.length > 80 || !Number.isSafeInteger(i.v) || typeof i.t !== 'string' || i.t.length > 30) return false;
  }
  if (r.limites != null) {
    if (typeof r.limites !== 'object' || Array.isArray(r.limites)) return false;
    for (const [k, v] of Object.entries(r.limites)) if (!ID.test(k) || !Number.isSafeInteger(v) || v < 0) return false;
  }
  return true;
}

// ---------------------------------------------------------------- backup

export function exportBackup() {
  return {
    app: APP_ID,
    schemaVersion: store.SCHEMA_VERSION,
    exportadoEm: nowIso(),
    settings: ajustesParaCopia(),
    recs: [...state.recs.values()].map(({ _pendente, ...r }) => r),
  };
}

export const ajustesParaCopia = () => ({ nome: state.settings.nome, diagnosticoInicio: state.settings.diagnosticoInicio, freelaGuardar: state.settings.freelaGuardar });

// Compare a backup with what is on the phone, without changing anything.
export function previewBackup(obj) {
  if (!obj || obj.app !== APP_ID || !Array.isArray(obj.recs)) throw new Error('Esse arquivo não é um backup deste app.');
  if (obj.schemaVersion > store.SCHEMA_VERSION) throw new Error('Backup de uma versão mais nova do app. Atualize o app primeiro.');
  let novos = 0, atualizados = 0, iguais = 0, ignorados = 0;
  for (const r of obj.recs) {
    if (!validRec(r)) { ignorados++; continue; }
    const cur = state.recs.get(r.id);
    if (!cur) novos++;
    else if ((r.editadoEm || '') > (cur.editadoEm || '')) atualizados++;
    else iguais++;
  }
  return { novos, atualizados, iguais, ignorados, total: obj.recs.length, exportadoEm: obj.exportadoEm };
}

// Merge by id: the most recent edit wins. Nothing is deleted.
export async function restoreBackup(obj) {
  previewBackup(obj);
  const out = [];
  for (const r of obj.recs) {
    if (!validRec(r)) continue;
    const cur = state.recs.get(r.id);
    if (!cur || (r.editadoEm || '') > (cur.editadoEm || '')) out.push({ ...r, _pendente: true });
  }
  for (const r of out) state.recs.set(r.id, r);
  await store.recs.putMany(out);
  const s = obj.settings || {};
  const patch = {};
  if (typeof s.nome === 'string' && s.nome.trim()) patch.nome = s.nome.trim().slice(0, 20);
  if (!state.settings.diagnosticoInicio && typeof s.diagnosticoInicio === 'string' && DATE.test(s.diagnosticoInicio)) patch.diagnosticoInicio = s.diagnosticoInicio;
  state.settings = { ...state.settings, ...patch };
  await store.kv.set('settings', state.settings);
  emit();
  return out.length;
}

// ---------------------------------------------------------------- sheet sync

export const pendentesSync = () => [...state.recs.values()].filter(r => r._pendente);

// Records coming back from my sheet: the most recent edit wins. What was
// sent and did not change meanwhile stops being pending.
export async function aplicarSync(enviados, remotos, ajustes) {
  const out = [];
  for (const r of remotos || []) {
    if (!validRec(r)) continue;
    const cur = state.recs.get(r.id);
    if (!cur || (r.editadoEm || '') > (cur.editadoEm || '')) out.push({ ...r });
  }
  for (const e of enviados) {
    const cur = state.recs.get(e.id);
    if (cur && cur._pendente && cur.editadoEm === e.editadoEm) {
      const { _pendente, ...rest } = cur;
      out.push(rest);
    }
  }
  for (const r of out) state.recs.set(r.id, r);
  if (out.length) await store.recs.putMany(out);
  const patch = { ultimaSync: nowIso() };
  const a = ajustes || {};
  if (typeof a.nome === 'string' && a.nome.trim() && !state.settings.nomeDefinido) patch.nome = a.nome.trim().slice(0, 20);
  if (!state.settings.diagnosticoInicio && typeof a.diagnosticoInicio === 'string' && DATE.test(a.diagnosticoInicio)) patch.diagnosticoInicio = a.diagnosticoInicio;
  if (state.settings.freelaGuardar == null && Number.isSafeInteger(a.freelaGuardar)) patch.freelaGuardar = a.freelaGuardar;
  state.settings = { ...state.settings, ...patch };
  await store.kv.set('settings', state.settings);
  emit();
  return out.length;
}

export async function resetAll() {
  await store.recs.clear();
  state.recs.clear();
  state.settings = { ...DEFAULT_SETTINGS };
  await store.kv.set('settings', state.settings);
  emit();
}
