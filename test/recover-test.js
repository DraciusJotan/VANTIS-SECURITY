'use strict';
const path = require('node:path'); const os = require('node:os'); const fs = require('node:fs'); const assert = require('node:assert');
process.env.VANTIS_BOT_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'vbot-recover-')); delete process.env.DATABASE_URL;
const BOT = require('node:path').resolve(__dirname, '..');
(async () => {
  const storage = require(BOT + '/src/storage'); const L = require(BOT + '/src/licensing');
  await storage.init();
  const U = '123456789012345678', V = '223456789012345678';
  const [a, b] = L.createKeys({ plan: 'monthly', quantity: 2, createdBy: 'x' });
  const [x] = L.createKeys({ plan: 'extra', days: 30, createdBy: 'x' });
  const [c] = L.createKeys({ plan: 'annual', product: 'combo', createdBy: 'x' });
  L.redeem(null, a.code, U); L.redeem(null, b.code, U); L.redeem(null, x.code, U); L.redeem(null, c.code, V);
  const before = { u: L.userStatus(U).expiresAt, slots: L.userStatus(U).slots, v: L.userStatus(V, 'mod').expiresAt, key: L.userStatus(U).keyCode };
  // simula o bug: assinaturas somem, keys ficam
  const g = storage.getGuildState('__global__'); g.userLicenses = {}; g.modLicenses = {}; delete g.settings.licRecovered;
  const n = L.recoverLicensesFromKeys();
  assert.equal(n, 4);
  assert.ok(Math.abs(L.userStatus(U).expiresAt - before.u) < 5000, 'validade do Security');
  assert.equal(L.userStatus(U).slots, before.slots, 'vaga extra');
  assert.equal(L.userStatus(U).keyCode, before.key, 'mesma key');
  assert.ok(Math.abs(L.userStatus(V, 'mod').expiresAt - before.v) < 5000, 'combo refeito no Mod');
  assert.equal(L.recoverLicensesFromKeys(), 0, 'roda só uma vez');
  console.log('RECUPERAÇÃO OK');
})().catch((e) => { console.error('FALHOU', e.message); process.exit(1); });
