'use strict';
// Mensagens editadas passam pelos filtros do Mod e pelos links do Security.
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');
const assert = require('node:assert');
process.env.VANTIS_BOT_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'vbot-edit-')); delete process.env.DATABASE_URL; delete process.env.OPENAI_API_KEY;
const { Collection, PermissionsBitField, PermissionFlagsBits: P } = require('discord.js');
const src = (m) => require(path.join(__dirname, '..', 'src', m));
const storage = src('storage'), L = src('licensing'), automod = src('mod/automod'), antiraid = src('antiraid'), { realEdit } = src('edits'), modConfig = src('mod/config');

const OWNER = '100000000000000009';
const guild = { id: '200000000000000001', name: 'T', ownerId: OWNER, vanityURLCode: null, client: { user: { id: '300000000000000000' } },
  roles: { cache: new Collection() }, channels: { cache: new Collection(), fetch: async () => null }, members: { cache: new Collection() }, fetchOwner: async () => null };
const addMember = (id, perms = 0n, bot = false) => {
  const m = { id, user: { id, username: `u${id.slice(-1)}`, bot, createdTimestamp: 0, send: async () => {} }, permissions: new PermissionsBitField(perms), roles: { cache: new Collection(), highest: { position: 0 } }, moderatable: false, joinedTimestamp: 1 };
  guild.members.cache.set(id, m); return m;
};
guild.members.fetch = async (id) => guild.members.cache.get(id) || Promise.reject(new Error('x'));
const [USER, STAFF, BOT] = ['100000000000000001', '100000000000000002', '100000000000000003'];
addMember(USER); addMember(STAFF, P.ManageMessages); addMember(BOT, 0n, true); addMember(OWNER, P.Administrator);

const msg = (content, author = USER, extra = {}) => {
  const m = { guild, content, author: guild.members.cache.get(author).user, member: guild.members.cache.get(author), channelId: '5', channel: { send: async () => ({ delete: async () => {} }) },
    attachments: new Collection(), embeds: [], mentions: { users: new Collection(), roles: new Collection(), everyone: false }, client: { fetchInvite: async () => null }, editedTimestamp: Date.now(), deleted: 0, ...extra };
  m.delete = async () => { m.deleted++; };
  return m;
};

(async () => {
  await storage.init();
  L.grantUser(OWNER, 30, 'x', 'monthly'); L.grantUser(OWNER, 30, 'x', 'monthly', 'mod');
  antiraid.init({ user: { id: '300000000000000000' } });
  const st = storage.getGuildState(guild.id);
  const mod = modConfig.getMod(st);
  const set = (o) => modConfig.updateMod(st, o);
  set({ enabled: true, automodEnabled: true, amBadWords: true, amBadWordsPreset: true, amLinks: true, amFlood: true, floodMessages: 3, floodWindowSec: 30, floodAction: 'delete', badWordsAction: 'delete', linksAction: 'delete' });
  const edit = async (after, before = { partial: false, content: 'oi' }) => { await automod.onEdit(before, after); await antiraid.onMessageEdit(before, after); return after.deleted; };
  const modOnly = async (after, before = { partial: false, content: 'oi' }) => { await automod.onEdit(before, after); return after.deleted; };

  assert.equal(await modOnly(msg('seu babaca')), 1); // "oi" virou palavrão
  assert.equal(await modOnly(msg('veja https://site.example/x')), 1);
  assert.equal(await modOnly(msg('bom dia')), 0);
  assert.equal(await edit(msg('seu babaca'), { partial: false, content: 'seu babaca' }), 0); // texto igual (prévia de link)
  assert.equal(await edit(msg('seu babaca', STAFF)), 0);
  assert.equal(await edit(msg('seu babaca', BOT)), 0);
  assert.equal(await edit(msg('seu babaca', USER, { webhookId: '1' })), 0);

  // mensagem antiga, fora da memória
  assert.equal(await modOnly(msg('seu babaca'), { partial: true }), 1);
  assert.equal(await edit(msg('seu babaca', USER, { editedTimestamp: Date.now() - 600_000 }), { partial: true }), 0);
  assert.equal(await edit(msg('seu babaca', USER, { editedTimestamp: null }), { partial: true }), 0);
  const full = msg('seu babaca');
  await automod.onEdit({ partial: true }, { guild, partial: true, editedTimestamp: Date.now(), fetch: async () => full });
  assert.equal(full.deleted, 1);
  // membro fora da memória é buscado antes
  const lazy = msg('seu babaca'); let got = null;
  Object.defineProperty(lazy, 'member', { get: () => got });
  const origFetch = guild.members.fetch;
  guild.members.fetch = async (id) => { got = guild.members.cache.get(id); return got; };
  assert.equal(await modOnly(lazy), 1); guild.members.fetch = origFetch;

  // corrigir várias vezes não é flood (nem soma no flood das novas)
  for (let i = 0; i < 8; i++) assert.equal(await modOnly(msg(`texto ${i}`)), 0);
  const a = msg('um'), b = msg('dois'); await automod.onMessage(a); await automod.onMessage(b); assert.equal(a.deleted + b.deleted, 0);
  const c = msg('tres'); await automod.onMessage(c); assert.equal(c.deleted, 1); // flood de mensagens novas continua

  // Mod desligado: só o Security age, nos links de golpe
  set({ enabled: false });
  assert.equal(await edit(msg('seu babaca')), 0);
  const scam = () => msg('nitro gratis https://dlscord-nitro.gift/a');
  assert.equal(await edit(scam()), 1); assert.equal(st.incidents[0].type, 'scam_link');
  assert.equal(await edit(msg('https://dlscord-nitro.gift/a', STAFF)), 0);
  assert.equal(await edit(msg('https://discord.gg/outro')), 0); // convites desligados
  st.config.blockInvites = true; assert.equal(await edit(msg('https://discord.gg/outro')), 1);
  st.config.trustedUserIds.push(USER); assert.equal(await edit(scam()), 0); st.config.trustedUserIds.length = 0;
  for (let i = 0; i < 12; i++) assert.equal(await edit(msg('mesmo texto')), 0); // edição não conta como spam
  st.config.enabled = false; assert.equal(await edit(scam()), 0); st.config.enabled = true;
  // sem assinatura: nada
  for (const p of ['security', 'mod']) L.cancelUser(OWNER, OWNER, p);
  assert.equal(await realEdit({ partial: false, content: 'oi' }, scam()), null);
  await storage.flush();
  console.log('EDIÇÕES OK: filtros valem para mensagens editadas');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
