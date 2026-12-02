'use strict';
// Avisos de vencimento das contas, no Security e no Mod.
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');
const assert = require('node:assert');
process.env.VANTIS_BOT_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'vbot-notice-')); delete process.env.DATABASE_URL;
const src = (m) => require(path.join(__dirname, '..', 'src', m));
const storage = src('storage'), L = src('licensing');
const DAY = 86_400_000;

(async () => {
  await storage.init();
  const g = storage.getGuildState('__global__');
  const lics = { security: () => g.userLicenses, mod: () => g.modLicenses };
  for (const p of ['security', 'mod']) {
    const u = p === 'mod' ? '100000000000000001' : '100000000000000002';
    L.grantUser(u, 30, 'x', 'monthly', p);
    const lic = lics[p]()[u];
    const due = () => L.userDueNotices(p).map((n) => `${n.kind}:${n.product}`);
    assert.deepEqual(due(), []);
    lic.expiresAt = Date.now() + 2.5 * DAY; assert.deepEqual(due(), [`d3:${p}`]); assert.deepEqual(due(), []); // uma vez só
    lic.expiresAt = Date.now() + 0.5 * DAY; assert.deepEqual(due(), [`d1:${p}`]);
    lic.expiresAt = Date.now() - 1000; assert.deepEqual(due(), [`expired:${p}`]); assert.deepEqual(due(), []);
    L.grantUser(u, 2, 'x', 'monthly', p); assert.deepEqual(due(), [`d3:${p}`]); // renovou: avisa de novo
    L.cancelUser(u, u, p); assert.deepEqual(due(), []); // cancelou: sem aviso
  }
  // plano antigo do Mod: marcado, sem aviso atrasado; vencido ontem ainda é avisado
  L.grantUser('100000000000000003', 30, 'x', 'monthly', 'mod'); g.modLicenses['100000000000000003'].expiresAt = Date.now() - 60 * DAY;
  L.grantUser('100000000000000004', 30, 'x', 'monthly', 'mod'); g.modLicenses['100000000000000004'].expiresAt = Date.now() - DAY;
  assert.deepEqual(L.userDueNotices('mod').map((n) => n.userId), ['100000000000000004']);
  assert.equal(g.modLicenses['100000000000000003'].notified.expired, true);
  // quem tem os dois recebe um de cada
  for (const p of ['security', 'mod']) { L.grantUser('100000000000000005', 2, 'x', 'monthly', p); assert.equal(L.userDueNotices(p).length, 1); }
  assert.match(L.noticeText('d3', 'mod').title, /VANTIS Mod vence em 3 dias/); assert.match(L.noticeText('expired', 'mod').body, /moderação parou/);
  assert.match(L.noticeText('d1', 'security').title, /VANTIS Security vence amanhã/);
  await storage.flush();
  console.log('AVISOS OK: Security e Mod');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
