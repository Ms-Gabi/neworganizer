import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaultCats, DEFAULT_PAGTOS } from '../js/seed.js';
import { buildSample, inicioExemplo } from '../js/sample.js';
import * as C from '../js/core/calc.js';
import { addMonths } from '../js/core/dates.js';
const { validRec, newId: realId } = await import('../js/data.js');

let k = 0;
const newId = () => (k++ % 2 ? `s${k}` : realId());

for (const hoje of ['2026-09-28', '2026-10-01', '2027-02-14']) {
  test(`sample data shows every part of the diagnosis (${hoje})`, () => {
    const cats = defaultCats().map(c => ({ ...c, id: newId() }));
    const pagtos = DEFAULT_PAGTOS().map(p => ({ ...p, id: newId() }));
    const sample = buildSample({ newId, cats, pagtos, hoje }).map(r => ({ ...r, exemplo: true }));
    assert.ok(sample.every(r => !('catId' in r) || r.catId), 'every category name in the sample exists');
    for (const r of [...cats, ...pagtos, ...sample]) assert.ok(validRec(r), `valid ${JSON.stringify(r).slice(0, 90)}`);
    assert.ok(sample.every(r => !r.data || r.data <= hoje), 'nothing in the future');
    const ix = C.index([...cats, ...pagtos, ...sample]);
    const mes = hoje.slice(0, 7);
    const inicio = inicioExemplo(hoje);
    const d = C.diagnostico(inicio, hoje);
    assert.equal(d.concluido, true);
    const g = C.gotinhas(ix, d.inicio, d.fim);
    const nomes = g.grupos.map(x => x.rotulo);
    for (const n of ['Cafeteria', 'iFood', 'Uber']) assert.ok(nomes.includes(n), `gotinha ${n}`);
    const a = C.assinaturas(ix, addMonths(mes, -1));
    assert.deepEqual(a.detectadas.map(x => x.nome).sort(), ['Amazon Prime', 'Duolingo']);
    assert.equal(a.registradas.length, 3);
    const cob = C.coberturaBase(ix, addMonths(mes, -1), hoje);
    assert.equal(cob.ok, true, 'fixed bills fit in the salary');
    const prev = C.resumoDoMes(ix, addMonths(mes, -1), hoje);
    assert.ok(prev.fixo > 0 && prev.variavel > 0 && prev.parcelas > 0);
    assert.ok(prev.sobrou > 0, 'the sample still saves something');
    const s = C.sugerirOrcamento(ix, d.inicio, d.fim, mes);
    assert.ok(s.rows.length >= 6);
    assert.ok(s.economia > 0);
    assert.equal(C.pendentes(ix).length, 2);
    assert.equal(C.rendasDoMes(ix, mes).pendentes.length, 1, 'one freela waiting to be separated');
    if (hoje === '2026-09-28') console.log({ gotinhas: g.porMes, assinaturas: a.totalMensal, sobrou: prev.sobrou, porDia: prev.porDia, guardarSugerido: s.guardar, economia: s.economia, cobertura: cob.pct });
  });
}
