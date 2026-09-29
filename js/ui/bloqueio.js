// Lock screen and the "Bloqueio" settings (Face ID + backup PIN).

import * as D from '../data.js';
import * as L from '../lock.js';
import { icon } from './icons.js';
import { esc, $ } from './dom.js';
import { capaArte } from './views.js';
import { openSheet, closeSheet, toast } from './overlay.js';

const cfg = () => D.settings().bloqueio || null;

// ================================================================ lock screen

// After unlocking, always the Home page.
function abrirInicio(ctx) {
  if (location.hash && location.hash !== '#/inicio') ctx.go('#/inicio');
  else ctx.render();
}

export function lockScreen(ctx) {
  const c = cfg();
  return {
    nav: false,
    html: `<div class="welcome lockscreen">
      <h1>GF Finance<br>Tracker</h1>
      <div class="tagline">keeping up with my girls' math ${icon('heart')}</div>
      ${capaArte()}
      <div class="actions stack-sm">
        ${c.credId ? `<button class="btn" data-act="faceid" id="lk-face">${icon('lock')} Unlock with Face ID</button>` : ''}
        <form id="lk-pin" class="stack-sm" autocomplete="off" ${c.credId ? 'hidden' : ''}>
          <input class="input center num" id="lk-in" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="6" placeholder="PIN" aria-label="PIN" autocomplete="off">
          <div id="lk-err" class="small bad center" hidden></div>
          <button class="btn ${c.credId ? 'outline' : ''}" type="submit">Enter with PIN</button>
        </form>
        ${c.credId ? '<button class="btn ghost" id="lk-usepin">Use PIN</button>' : ''}
      </div>
    </div>`,
    mount(root) {
      const input = $('#lk-in', root);
      const err = $('#lk-err', root);
      $('#lk-pin', root).addEventListener('submit', async (e) => {
        e.preventDefault();
        const r = await L.conferirPin(cfg(), input.value.trim());
        if (r.ok) return abrirInicio(ctx);
        input.value = '';
        err.textContent = r.espera ? `Muitas tentativas. Espere ${r.espera} segundos.` : `PIN errado. ${r.restam} ${r.restam === 1 ? 'tentativa' : 'tentativas'} antes de uma pausa.`;
        err.hidden = false;
      });
      $('#lk-usepin', root)?.addEventListener('click', () => { $('#lk-pin', root).hidden = false; $('#lk-usepin', root).hidden = true; setTimeout(() => input.focus(), 50); });
      if (!c.credId) setTimeout(() => input.focus(), 200);
    },
  };
}

export async function tentarFaceId(ctx, { silencioso = false } = {}) {
  const c = cfg();
  if (!c?.credId) return;
  try {
    if (await L.verificarFaceId(c.credId)) { L.desbloquear(); abrirInicio(ctx); }
  } catch (e) {
    if (!silencioso) toast('Face ID não confirmou. Tente de novo ou use o PIN.');
  }
}

// ================================================================ settings card

export function bloqueioCard(temFace) {
  const c = cfg();
  const ativo = !!c?.ativo;
  return `<div class="card stack">
    <h3 class="h3">Bloqueio</h3>
    <p class="small ink2" style="margin:0">${ativo
      ? `Ativo${c.credId ? ' com Face ID' : ''} e PIN de reserva. Pede de novo quando você volta depois de 1 minuto fora do app.`
      : 'Pede Face ID (e um PIN de reserva) para abrir o app.'}</p>
    ${ativo
      ? `<div class="btns"><button class="btn outline small" data-act="trocarpin">Trocar PIN</button><button class="btn ghost small" data-act="desativarbloqueio">Desativar</button></div>`
      : `<button class="btn small" data-act="ativarbloqueio">${icon('lock')} ${temFace ? 'Ativar Face ID' : 'Ativar bloqueio com PIN'}</button>`}
    ${!temFace && !ativo ? '<span class="hint">Face ID não está disponível aqui (abra pelo ícone na tela inicial do iPhone). Dá para usar só o PIN.</span>' : ''}
  </div>`;
}

function pinFields(label = 'PIN de reserva (4 a 6 números)') {
  return `<div class="field"><label for="bq-p1">${label}</label><input class="input num" id="bq-p1" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="6" autocomplete="new-password"></div>
    <div class="field"><label for="bq-p2">Repita o PIN</label><input class="input num" id="bq-p2" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="6" autocomplete="new-password"></div>`;
}

function lerPin(sheet, err) {
  const p1 = $('#bq-p1', sheet).value.trim();
  const p2 = $('#bq-p2', sheet).value.trim();
  if (!L.pinValido(p1)) { err.textContent = 'O PIN precisa ter de 4 a 6 números.'; err.hidden = false; return null; }
  if (p1 !== p2) { err.textContent = 'Os dois PINs não são iguais.'; err.hidden = false; return null; }
  return p1;
}

export function ativarSheet(temFace) {
  const sheet = openSheet(`
    <div class="sheet-head"><h2 class="h3">Ativar bloqueio</h2><button class="icon-btn" data-x aria-label="Fechar">${icon('x')}</button></div>
    <form class="stack" id="bq">
      <p class="small ink2" style="margin:0">${temFace ? 'Primeiro um PIN de reserva, para quando o Face ID não funcionar. Depois o iPhone pede para salvar uma chave de acesso "GF Finance": é ela que usa o Face ID.' : 'Escolha um PIN para abrir o app.'}</p>
      ${pinFields()}
      <div id="bq-err" class="small bad" hidden></div>
      <button class="btn" type="submit">${temFace ? 'Continuar com Face ID' : 'Ativar'}</button>
    </form>`);
  sheet.querySelector('[data-x]').onclick = () => closeSheet();
  $('#bq', sheet).addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = $('#bq-err', sheet);
    const pin = lerPin(sheet, err);
    if (!pin) return;
    let credId = null;
    if (temFace) {
      // create the passkey right away: Safari only allows it straight from a tap
      try { credId = await L.registrarFaceId(D.nome()); } catch (ex) {
        err.textContent = 'O Face ID não foi configurado. Tente de novo, ou feche e ative só com PIN.';
        err.hidden = false;
        return;
      }
    }
    const p = await L.novoPin(pin);
    L.desbloquear();
    await D.saveSettings({ bloqueio: { ativo: true, credId, ...p } });
    closeSheet();
    toast(credId ? 'Face ID ativado' : 'Bloqueio ativado');
  });
}

// Changing or turning off asks for the current PIN (or Face ID) first.
export function confirmarSheet(titulo, onOk) {
  const c = cfg();
  const sheet = openSheet(`
    <div class="sheet-head"><h2 class="h3">${esc(titulo)}</h2><button class="icon-btn" data-x aria-label="Fechar">${icon('x')}</button></div>
    <form class="stack" id="bc">
      <div class="field"><label for="bc-p">PIN atual</label><input class="input num" id="bc-p" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="6" autocomplete="off"></div>
      <div id="bc-err" class="small bad" hidden></div>
      <button class="btn" type="submit">Confirmar</button>
      ${c.credId ? '<button class="btn outline" type="button" data-face>Confirmar com Face ID</button>' : ''}
    </form>`);
  sheet.querySelector('[data-x]').onclick = () => closeSheet();
  const ok = async () => { closeSheet(); await onOk(); };
  sheet.querySelector('[data-face]')?.addEventListener('click', async () => {
    try { if (await L.verificarFaceId(c.credId)) await ok(); } catch (e) { toast('Face ID não confirmou.'); }
  });
  $('#bc', sheet).addEventListener('submit', async (e) => {
    e.preventDefault();
    const r = await L.conferirPin(c, $('#bc-p', sheet).value.trim());
    if (r.ok) return ok();
    const err = $('#bc-err', sheet);
    err.textContent = r.espera ? `Muitas tentativas. Espere ${r.espera} segundos.` : 'PIN errado.';
    err.hidden = false;
  });
}

export function novoPinSheet() {
  const sheet = openSheet(`
    <div class="sheet-head"><h2 class="h3">Novo PIN</h2><button class="icon-btn" data-x aria-label="Fechar">${icon('x')}</button></div>
    <form class="stack" id="bq">${pinFields('Novo PIN (4 a 6 números)')}<div id="bq-err" class="small bad" hidden></div><button class="btn" type="submit">Salvar</button></form>`);
  sheet.querySelector('[data-x]').onclick = () => closeSheet();
  $('#bq', sheet).addEventListener('submit', async (e) => {
    e.preventDefault();
    const pin = lerPin(sheet, $('#bq-err', sheet));
    if (!pin) return;
    await D.saveSettings({ bloqueio: { ...cfg(), ...(await L.novoPin(pin)) } });
    closeSheet();
    toast('PIN trocado');
  });
}
