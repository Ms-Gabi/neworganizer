import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lerNfce, tipoDoItem, urlDeNota, porTipo } from '../js/core/nfce.js';

const item = (n, desc, qtd, valor) => `<tr id="Item + ${n}"><td valign="top"><span class="txtTit">${desc}</span><span class="RCod">(Código: 78912345 )</span><br><span class="Rqtd"><strong>Qtde.:</strong>${qtd}</span><span class="RUN"><strong>UN: </strong>UN</span><span class="RvlUnit"><strong>Vl. Unit.:</strong>&nbsp;1,00</span></td><td align="right" valign="top" class="txtTit noWrap">Vl. Total<br><span class="valor">${valor}</span></td></tr>`;
const PAGINA = `<html><body><div id="u20" class="txtTopo">SUPERMERCADOS ZONA SUL S/A</div><div class="text">CNPJ: 12.345.678/0001-90</div>
<table id="tabResult">${item(1, 'PEITO FGO SADIA 1KG', '1', '24,90')}${item(2, 'BANANA PRATA KG', '0,85', '5,94')}${item(3, 'DETERG YPE 500ML', '2', '5,98')}${item(4, 'CHOC LACTA 90G', '1', '6,49')}${item(5, 'RACAO GOLDEN 1KG', '1', '32,90')}${item(6, 'ARROZ TIO JOAO 5KG', '1', '27,90')}${item(7, 'LEITE ITALAC 1L', '6', '35,94')}${item(8, 'SHAMPOO SEDA 325ML', '1', '14,90')}${item(9, 'P&Atilde;O FRANCES KG', '0,4', '7,60')}</table>
<div id="linhaTotal"><label>Qtd. total de itens:</label><span class="totalNumb">9</span></div>
<div id="linhaTotal"><label>Valor total R$:</label><span class="totalNumb">162,55</span></div>
<div id="linhaTotal"><label>Descontos R$:</label><span class="totalNumb">2,55</span></div>
<div id="linhaTotal" class="linhaShade"><label>Valor a pagar R$:</label><span class="totalNumb txtMax">160,00</span></div>
<li><strong>Emissão: </strong>28/09/2026 18:32:10 - Via Consumidor</li></body></html>`;

test('reads the receipt page: store, date, items and what was paid', () => {
  const r = lerNfce(PAGINA);
  assert.equal(r.emitente, 'SUPERMERCADOS ZONA SUL S/A');
  assert.equal(r.data, '2026-09-28');
  assert.equal(r.total, 16000);
  assert.equal(r.desconto, 255);
  assert.equal(r.itens.length, 9);
  assert.deepEqual(r.itens[0], { desc: 'PEITO FGO SADIA 1KG', valor: 2490, qtd: '1' });
  assert.equal(r.itens[8].desc, 'PÃO FRANCES KG');
  assert.equal(r.soma, 16255);
});

test('each item gets a type', () => {
  const tipos = lerNfce(PAGINA).itens.map(i => tipoDoItem(i.desc));
  assert.deepEqual(tipos, ['Carnes e peixes', 'Hortifruti', 'Limpeza', 'Lanches e doces', 'Pet', 'Mercearia', 'Laticínios e frios', 'Higiene e beleza', 'Padaria']);
  assert.equal(tipoDoItem('ARROZ TIO JOAO', new Map([['ARROZ TIO', 'Hortifruti']])), 'Hortifruti', 'my own correction wins');
});

test('only government receipt addresses are accepted', () => {
  assert.equal(urlDeNota('http://www4.fazenda.rj.gov.br/consultaNFCe/QRCode?p=3326|2|1|1|ABC'), true);
  assert.equal(urlDeNota('https://www.nfce.fazenda.sp.gov.br/qrcode?p=123'), true);
  assert.equal(urlDeNota('https://evil.com/gov.br/'), false);
  assert.equal(urlDeNota('https://gov.br.evil.com/x'), false);
});

test('spending by type adds up to what was paid (discount spread)', () => {
  const m = porTipo([{ valor: 16000, itens: [{ v: 12000, t: 'Mercearia' }, { v: 4255, t: 'Lanches e doces' }] }, { valor: 500 }]);
  assert.ok(Math.abs(m.get('Mercearia') + m.get('Lanches e doces') - 16000) <= 1, 'adds up to what was paid (1 centavo of rounding)');
  assert.equal(m.get('Lanches e doces'), 4188);
});
