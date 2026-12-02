'use strict';
// Fim do banimento temporário: só sai da lista quando o desbanimento dá certo.
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');
const assert = require('node:assert');
process.env.VANTIS_BOT_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'vbot-tempban-')); delete process.env.DATABASE_URL;
const src = (m) => require(path.join(__dirname, '..', 'src', m));
const storage = src('storage'), C = src('mod/cases'), modConfig = src('mod/config');

let error = null;
let unbans = 0;
const ownerDms = [], posts = [];
const guild = { id: '200000000000000001', name: 'T', client: { user: { id: '3' } },
  members: { unban: async () => { unbans++; if (error) throw error; }, ban: async () => {} },
  channels: { cache: new Map(), fetch: async () => ({ isTextBased: () => true, send: async (m) => posts.push(m) }) },
  fetchOwner: async () => ({ send: async (m) => ownerDms.push(m) }) };
const err = (code, m = 'x') => Object.assign(new Error(m), { code });

const realNow = Date.now;
let shift = 0;
Date.now = () => realNow() + shift;
const MIN = 60_000;

(async () => {
  await storage.init();
  const st = storage.getGuildState(guild.id);
  const list = () => st.modTempBans;
  const unbanCases = () => C.cases(st).filter((c) => c.type === 'unban').length;
  const start = (userId = '9') => { st.modTempBans = [{ userId, until: Date.now() - 1, caseId: 1 }]; unbans = 0; };
  const tick = () => C.tickTempBans(guild);

  // deu certo
  start(); await tick(); assert.equal(list().length, 0); assert.equal(unbanCases(), 1);
  // ainda no prazo: nada
  st.modTempBans = [{ userId: '9', until: Date.now() + MIN, caseId: 1 }]; unbans = 0; await tick(); assert.equal(unbans, 0); assert.equal(list().length, 1);
  // já estava desbanido: encerra sem registrar
  start(); error = err(10026); await tick(); assert.equal(list().length, 0); assert.equal(unbanCases(), 1);

  // Discord falhou: continua na lista, espera cresce até 1 hora, depois dá certo
  start(); error = err(0, 'Service Unavailable'); await tick();
  assert.equal(list().length, 1); assert.equal(unbanCases(), 1); assert.equal(ownerDms.length, 0);
  await tick(); assert.equal(unbans, 1); // antes da hora não tenta
  for (const wait of [1, 2, 4, 8, 16, 32, 60, 60, 60]) {
    const before = unbans;
    shift += wait * MIN - 2000; await tick(); assert.equal(unbans, before, `cedo demais (${wait} min)`);
    shift += 2500; await tick(); assert.equal(unbans, before + 1, `espera de ${wait} min`);
  }
  // sobrevive a reinício
  await storage.flush();
  const saved = JSON.parse(fs.readFileSync(path.join(process.env.VANTIS_BOT_DATA_DIR, 'guilds', `${guild.id}.json`), 'utf8'));
  assert.equal(saved.modTempBans[0].userId, '9');
  error = null; shift += 61 * MIN; await tick(); assert.equal(list().length, 0); assert.equal(unbanCases(), 2);

  // sem permissão: avisa uma vez só (dono, sem canal de casos), tenta a cada hora
  start(); error = err(50013); await tick(); assert.equal(ownerDms.length, 1);
  shift += 61 * MIN; await tick(); assert.equal(unbans, 2); assert.equal(ownerDms.length, 1); assert.equal(list().length, 1);
  // com canal de casos, o aviso vai para lá
  modConfig.getMod(st); (st.mod = st.mod || {}).modLogChannelId = '5';
  start(); await tick();
  assert.equal(ownerDms.length, modConfig.getMod(st).modLogChannelId ? 1 : 2); assert.equal(posts.length, modConfig.getMod(st).modLogChannelId ? 1 : 0);
  assert.equal(modConfig.getMod(st).modLogChannelId, '5');

  // ban sem prazo pelo bot vale por cima do temporário; tempban novo troca o prazo
  error = null;
  const punish = (kind, durationMs) => C.punish(guild, { kind, user: { id: '9', username: 'u', send: async () => {} }, modId: '1', reason: 'r', durationMs });
  await punish('tempban', MIN); assert.equal(list().filter((b) => b.userId === '9').length, 1);
  await punish('tempban', 10 * MIN); assert.equal(list().filter((b) => b.userId === '9').length, 1); assert.ok(list()[0].until > Date.now() + 9 * MIN);
  await punish('ban'); assert.equal(list().length, 0);
  unbans = 0; shift += 20 * MIN; await tick(); assert.equal(unbans, 0);
  // se o ban novo falhar, o prazo antigo continua valendo
  await punish('tempban', MIN); guild.members.ban = async () => { throw err(0, 'falhou'); };
  await assert.rejects(punish('ban')); assert.equal(list().length, 1);

  // um erro não impede os outros, e duas chamadas juntas não desbanem em dobro
  st.modTempBans = ['7', '8'].map((userId) => ({ userId, until: Date.now() - 1, caseId: 1 })); unbans = 0;
  guild.members.unban = async (id) => { unbans++; await new Promise((r) => setTimeout(r, 10)); if (id === '7') throw err(0); };
  await Promise.all([tick(), tick()]);
  assert.equal(unbans, 2); assert.deepEqual(list().map((b) => b.userId), ['7']);
  await storage.flush();
  console.log('BANIMENTO TEMPORÁRIO OK: só encerra quando o desbanimento dá certo');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
