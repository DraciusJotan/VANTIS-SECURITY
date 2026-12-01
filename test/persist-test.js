'use strict';
// Reinício do bot não pode apagar assinaturas: grava, recarrega do disco e confere.
const path = require('node:path'); const os = require('node:os'); const fs = require('node:fs'); const assert = require('node:assert');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vbot-persist-'));
process.env.VANTIS_BOT_DATA_DIR = dir; delete process.env.DATABASE_URL;
const BOT = require('node:path').resolve(__dirname, '..');
(async () => {
  let storage = require(BOT + '/src/storage'); let L = require(BOT + '/src/licensing');
  await storage.init();
  const [k] = L.createKeys({ plan: 'monthly', createdBy: 'x' });
  L.redeem(null, k.code, '123456789012345678');
  const [km] = L.createKeys({ plan: 'monthly', product: 'mod', createdBy: 'x' });
  L.redeem(null, km.code, '123456789012345678');
  await storage.flush();
  for (const m of Object.keys(require.cache)) if (m.includes('discord-bot' + path.sep + 'src') || m.includes('discord-bot/src')) delete require.cache[m];
  storage = require(BOT + '/src/storage'); L = require(BOT + '/src/licensing');
  await storage.init();
  assert.equal(L.userStatus('123456789012345678').active, true, 'Security perdido no reinício');
  assert.equal(L.userStatus('123456789012345678', 'mod').active, true, 'Mod perdido no reinício');
  console.log('PERSISTÊNCIA OK: assinaturas sobrevivem ao reinício');
})().catch((e) => { console.error('FALHOU', e.message); process.exit(1); });
