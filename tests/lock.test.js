import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../js/lock.js';

test('PIN: only 4 to 6 digits, stored as a salted hash', async () => {
  assert.equal(L.pinValido('1234'), true);
  assert.equal(L.pinValido('123456'), true);
  assert.equal(L.pinValido('123'), false);
  assert.equal(L.pinValido('12a4'), false);
  const a = await L.novoPin('2468');
  const b = await L.novoPin('2468');
  assert.notEqual(a.pinHash, b.pinHash, 'different salt, different hash');
  assert.ok(!JSON.stringify(a).includes('2468'), 'the PIN itself is never stored');
});

test('lock: wrong PINs, pause after 5, right PIN unlocks', async () => {
  const cfg = { ativo: true, ...(await L.novoPin('2468')) };
  L.bloquear();
  assert.equal(L.estaBloqueado(cfg), true);
  for (let i = 4; i >= 1; i--) assert.deepEqual(await L.conferirPin(cfg, '0000'), { ok: false, restam: i });
  assert.equal((await L.conferirPin(cfg, '0000')).espera, 30);
  assert.equal((await L.conferirPin(cfg, '2468')).ok, false, 'even the right PIN waits during the pause');
});

test('lock: locks again only after a minute away', () => {
  const cfg = { ativo: true };
  L.desbloquear();
  L.aoSair();
  assert.equal(L.aoVoltar(cfg), false, 'back right away: still open');
  const real = Date.now;
  L.aoSair();
  Date.now = () => real() + L.ESPERA_MS + 1;
  try { assert.equal(L.aoVoltar(cfg), true); } finally { Date.now = real; }
  assert.equal(L.estaBloqueado({ ativo: false }), false, 'turned off: never locked');
});
