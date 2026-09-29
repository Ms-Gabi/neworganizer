// App lock: Face ID (or Touch ID) through the phone's own passkey system
// (WebAuthn, platform authenticator), with a PIN as backup so I am never
// locked out. It guards the screens; the data itself stays protected by the
// phone's own lock, as always.
//
// Nothing here leaves the phone: the lock settings are never backed up nor
// copied to the sheet.

export const ESPERA_MS = 60 * 1000;   // locks again after 1 minute away
const MAX_TENTATIVAS = 5;
const PAUSA_MS = 30 * 1000;

let bloqueado = true;
let escondidoEm = null;
let erros = 0;
let pausaAte = 0;

const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64 = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const rand = (n) => crypto.getRandomValues(new Uint8Array(n));

export const estaBloqueado = (cfg) => !!(cfg?.ativo && bloqueado);
export const desbloquear = () => { bloqueado = false; erros = 0; };
export const bloquear = () => { bloqueado = true; };

// Called on visibilitychange: remember when I left, lock if I was away long enough.
export function aoSair() { escondidoEm = Date.now(); }
export function aoVoltar(cfg) {
  if (cfg?.ativo && escondidoEm && Date.now() - escondidoEm >= ESPERA_MS) bloqueado = true;
  escondidoEm = null;
  return estaBloqueado(cfg);
}

export async function temFaceId() {
  try {
    return !!(window.PublicKeyCredential && await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable());
  } catch (e) { return false; }
}

// Creates a passkey on this phone just for unlocking. Returns its id.
export async function registrarFaceId(nome) {
  const cred = await navigator.credentials.create({
    publicKey: {
      rp: { name: 'GF Finance' },
      user: { id: rand(16), name: 'gf-finance', displayName: `${nome} (GF Finance)` },
      challenge: rand(32),
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
      authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'preferred' },
      timeout: 60000,
      attestation: 'none',
    },
  });
  return b64(cred.rawId);
}

// Asks for Face ID. Resolves true when the phone confirmed it is me.
// A new request cancels one still waiting (the automatic one on opening).
let pedido = null;
export async function verificarFaceId(credId) {
  pedido?.abort();
  const ctrl = new AbortController();
  pedido = ctrl;
  const cred = await navigator.credentials.get({
    signal: ctrl.signal,
    publicKey: {
      challenge: rand(32),
      allowCredentials: [{ type: 'public-key', id: unb64(credId), transports: ['internal'] }],
      userVerification: 'required',
      timeout: 60000,
    },
  });
  const flags = new Uint8Array(cred.response.authenticatorData)[32];
  return (flags & 0x04) !== 0; // UV: the user was verified (Face ID / passcode), not just present
}

// ---------------------------------------------------------------- PIN

export async function hashPin(pin, salt) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: unb64(salt), iterations: 150000, hash: 'SHA-256' }, key, 256);
  return b64(bits);
}

export async function novoPin(pin) {
  const salt = b64(rand(16));
  return { pinSalt: salt, pinHash: await hashPin(pin, salt) };
}

export const pinValido = (pin) => /^\d{4,6}$/.test(pin);

// { ok } or { ok: false, espera: seconds } after too many wrong tries.
export async function conferirPin(cfg, pin) {
  const agora = Date.now();
  if (agora < pausaAte) return { ok: false, espera: Math.ceil((pausaAte - agora) / 1000) };
  const ok = !!cfg?.pinHash && await hashPin(pin, cfg.pinSalt) === cfg.pinHash;
  if (ok) { desbloquear(); return { ok: true }; }
  erros += 1;
  if (erros >= MAX_TENTATIVAS) { erros = 0; pausaAte = agora + PAUSA_MS; return { ok: false, espera: PAUSA_MS / 1000 }; }
  return { ok: false, restam: MAX_TENTATIVAS - erros };
}

export { b64, unb64 };
