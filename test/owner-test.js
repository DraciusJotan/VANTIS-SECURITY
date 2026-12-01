const path = require('node:path'), os = require('node:os'), fs = require('node:fs'), assert = require('node:assert');
process.env.VANTIS_BOT_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'vbot-own-'));
delete process.env.DATABASE_URL; delete process.env.BOT_OWNER_IDS; delete process.env.BOT_OWNER_USERNAMES;
const B = require('node:path').resolve(__dirname, '..', 'src') + '/';
const storage = require(B + 'storage'), L = require(B + 'licensing');
const { Collection, PermissionsBitField, PermissionFlagsBits: P } = require(require('node:path').resolve(__dirname, '..', 'node_modules', 'discord.js'));
(async () => {
  await storage.init();
  // servidor de outra pessoa onde você é administrador
  const me = { id: '681164190756503582', permissions: new PermissionsBitField(P.Administrator) };
  const guild = { id: 'gA', ownerId: 'outra-pessoa', members: { cache: new Collection([['681164190756503582', me]]) } };

  assert.equal(L.isBotOwner('681164190756503582'), true, 'reconhece pelo ID');
  assert.equal(L.isActive(guild), true, 'servidor em que o dono é administrador fica liberado');
  assert.equal(L.status(guild).owner, true);
  me.permissions = new PermissionsBitField(0n);
  L.clearActiveCache(); // no Discord real, uma mudança de cargo vale em até 15s (cache curto)
  assert.equal(L.isActive(guild), false, 'só membro comum: não libera');
  assert.equal(L.isBotOwner('999', 'outro'), false);
  const st = L.settings();
  assert.equal(st.freeKeyEnabled, true); assert.equal(L.freeKeyUrl(), 'https://work.ink/3cAn/vantis-key');
  console.log('dono por usuário OK · servidor com você admin liberado · key grátis ligada com', L.freeKeyUrl());
  await storage.close();
})().catch((e) => { console.error('FALHOU', e); process.exitCode = 1; });
