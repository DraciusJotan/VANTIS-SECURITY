'use strict';
// Bots novos (quem convidou decide) e automod inteligente.
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');
const assert = require('node:assert');
process.env.VANTIS_BOT_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'vbot-smart-')); delete process.env.DATABASE_URL; delete process.env.OPENAI_API_KEY;
const { Collection, PermissionsBitField, PermissionFlagsBits: P, AuditLogEvent: A, UserFlags } = require('discord.js');
const src = (m) => require(path.join(__dirname, '..', 'src', m));
const storage = src('storage'), L = src('licensing'), antiraid = src('antiraid'), automod = src('mod/automod'), smart = src('mod/smart'), conf = src('mod/config'), { canEditPerms } = src('roleperms');

const OWNER = '100000000000000009', ADMIN = '100000000000000008', TRUSTED = '100000000000000007', ME = '300000000000000000';
let seq = 500000000000000000n; const nid = () => String(++seq);
const dms = [];
const guild = { id: '200000000000000001', name: 'T', ownerId: OWNER, vanityURLCode: null, client: { user: { id: ME } }, memberCount: 9, roles: { cache: new Collection(), fetch: async () => {} }, channels: { cache: new Collection(), fetch: async () => null }, members: { cache: new Collection() }, fetchOwner: async () => ({ send: async (p) => dms.push(p) }) };
const noLogs = async () => ({ entries: new Collection() }); guild.fetchAuditLogs = noLogs;
guild.members.fetch = async (id) => guild.members.cache.get(id) || Promise.reject(new Error('x'));
// como no discord.js de verdade: cargo de bot (managed) NUNCA é "editable"
const mkRole = (name, perms, position, managed) => { const r = { id: nid(), name, managed, position, permissions: new PermissionsBitField(perms), editable: !managed && position < 10, setPermissions: async (b) => { r.permissions = new PermissionsBitField(b); } }; guild.roles.cache.set(r.id, r); return r; };
const vrole = mkRole('VANTIS', P.Administrator, 10, true); vrole.comparePositionTo = (o) => vrole.position - o.position;
guild.members.me = { id: ME, permissions: new PermissionsBitField(P.Administrator), roles: { cache: new Collection([[vrole.id, vrole]]), highest: vrole } };
const bots = new Map(); guild.roles.botRoleFor = (u) => bots.get(u.id) || null;
const mkBot = (role, { verified = false, kickable = true, extra = [] } = {}) => {
  const id = nid(); const cache = new Collection([role, ...extra].map((r) => [r.id, r]));
  const m = { id, guild, kickable, kicked: false, joinedTimestamp: Date.now(), user: { id, bot: true, tag: `bot${id}`, username: 'b', createdTimestamp: 0, flags: { has: (f) => verified && f === UserFlags.VerifiedBot } }, permissions: new PermissionsBitField(0n), roles: { cache, botRole: role, remove: async (r) => cache.delete(r.id), add: async (r) => cache.set(r.id, r) }, kick: async () => { m.kicked = true; guild.members.cache.delete(id); } };
  bots.set(id, role); guild.members.cache.set(id, m); return m;
};
const enter = (m, by) => Promise.all([antiraid.onMemberAdd(m), by ? antiraid.onAuditLogEntry({ action: A.BotAdd, executorId: by, targetId: m.id, target: m.user, changes: [] }, guild) : null]);
const press = async (what, botId, user, dm = true) => { let out; const used = await antiraid.onButton({ customId: `vbot|${what}|${guild.id}|${botId}`, guildId: dm ? null : guild.id, user: { id: user }, deferReply: async () => {}, editReply: async (p) => { out = p.content; } }); assert.ok(used); return out; };
const admin = P.Administrator | P.SendMessages;
const isAdmin = (r) => r.permissions.has(P.Administrator, false);

(async () => {
  await storage.init();
  L.grantUser(OWNER, 30, 'x', 'monthly'); L.grantUser(OWNER, 30, 'x', 'monthly', 'mod');
  antiraid.init({ user: { id: ME }, guilds: { cache: new Map([[guild.id, guild]]) } });
  const st = storage.getGuildState(guild.id);

  // ===== bots
  const low = mkRole('Bot', admin, 5, true);
  assert.equal(low.editable, false); assert.ok(canEditPerms(guild, low)); assert.ok(!canEditPerms(guild, mkRole('Alto', admin, 20, true)));
  // 1. Owner convidou: nada é retirado e ninguém é incomodado
  let r = mkRole('Invite Tracker', admin, 5, true), b = mkBot(r);
  await enter(b, OWNER);
  assert.ok(isAdmin(r)); assert.ok(!b.kicked); assert.equal(dms.length, 0); assert.equal(st.incidents[0].type, 'bot_allowed');
  st.config.trustedUserIds.push(TRUSTED); r = mkRole('B', admin, 5, true); b = mkBot(r); await enter(b, TRUSTED); assert.ok(isAdmin(r)); // confiável também
  // 2. não dá para saber quem convidou: quarentena que funciona de verdade em cargo de bot
  r = mkRole('C', admin, 5, true); b = mkBot(r); await enter(b, null);
  assert.ok(!isAdmin(r) && r.permissions.has(P.SendMessages, false)); assert.equal(st.incidents[0].type, 'bot_quarantine'); assert.equal(dms.at(-1).components.length, 1);
  // só Owner ou confiável decide; liberar devolve tudo, sem virar "confiável"
  assert.match(await press('ok', b.id, ADMIN), /Só o Owner/); assert.ok(!isAdmin(r));
  assert.match(await press('ok', b.id, OWNER), /devolvidas/); assert.ok(isAdmin(r)); assert.ok(!st.botQuarantine[b.id]); assert.ok(!st.config.trustedUserIds.includes(b.id));
  await enter(b, ADMIN); assert.ok(!b.kicked); // aprovado entra de novo
  // 3. o aviso do Discord não chegou: consulta o registro de auditoria
  r = mkRole('D', admin, 5, true); b = mkBot(r); guild.fetchAuditLogs = async () => ({ entries: new Collection([['1', { targetId: b.id, executorId: OWNER, createdTimestamp: Date.now() }]]) });
  await enter(b, null); assert.ok(isAdmin(r)); guild.fetchAuditLogs = noLogs;
  // 4. convidado por quem não é de confiança: fica sem permissões até alguém decidir
  r = mkRole('E', admin, 5, true); b = mkBot(r); await enter(b, ADMIN); assert.ok(!b.kicked); assert.ok(!isAdmin(r)); assert.equal(st.incidents.filter((x) => x.type === 'bot_quarantine' && x.summary.includes(b.id)).length, 1); assert.match(await press('kick', b.id, OWNER, false), /expulso/); assert.ok(b.kicked);
  r = mkRole('F', admin, 5, true); b = mkBot(r, { verified: true }); await enter(b, ADMIN); assert.ok(!b.kicked); assert.ok(isAdmin(r)); assert.equal(st.incidents[0].type, 'bot_verified'); // verificado: whitelist na hora
  st.config.whitelistVerified = false; r = mkRole('F2', admin, 5, true); b = mkBot(r, { verified: true }); await enter(b, ADMIN); assert.ok(!b.kicked); assert.ok(!isAdmin(r)); // desligado: quarentena, como antes
  assert.match(await press('kick', b.id, OWNER, false), /expulso/); assert.ok(b.kicked);
  st.config.whitelistVerified = true;
  // 5. cargo comum perigoso também sai; não deu para desarmar, expulsa; nem isso, diz o motivo certo
  const staff = mkRole('Staff', P.BanMembers, 4, false); r = mkRole('G', P.SendMessages, 5, true); b = mkBot(r, { extra: [staff] }); await enter(b, null); assert.ok(!b.roles.cache.has(staff.id)); await press('ok', b.id, OWNER); assert.ok(b.roles.cache.has(staff.id));
  r = mkRole('H', admin, 5, true); r.setPermissions = async () => { throw new Error('x'); }; b = mkBot(r); await enter(b, null); assert.ok(b.kicked);
  r = mkRole('I', admin, 20, true); b = mkBot(r, { kickable: false }); await enter(b, null); assert.match(st.incidents[0].actions.join(), /acima do meu/); assert.equal(st.incidents[0].severity, 'high');

  // ===== automod inteligente
  const DAY = 864e5;
  const mkUser = (joinDays = 30, ageDays = 400) => { const id = nid(); const m = { id, timeouts: [], joinedTimestamp: Date.now() - joinDays * DAY, user: { id, username: 'u', bot: false, createdTimestamp: Date.now() - ageDays * DAY, send: async () => {} }, permissions: new PermissionsBitField(0n), roles: { cache: new Collection(), highest: { position: 0 } }, moderatable: true, timeout: async (ms) => m.timeouts.push(ms / 6e4) }; guild.members.cache.set(id, m); return m; };
  const wiped = [];
  const chan = (id) => { if (!guild.channels.cache.has(id)) guild.channels.cache.set(id, { id, send: async () => ({ delete: async () => {} }), bulkDelete: async (ids) => wiped.push(...ids) }); return guild.channels.cache.get(id); };
  const say = async (u, content, { ch = '1', files = [], mentions = 0, invites = {} } = {}) => {
    const m = { id: nid(), guild, content, author: u.user, member: u, channelId: ch, channel: chan(ch), deleted: 0, embeds: [], attachments: new Collection(files.map((n, i) => [String(i), { name: n, size: 10, url: '' }])), mentions: { users: new Collection(Array.from({ length: mentions }, (_, i) => [String(i), {}])), roles: new Collection(), everyone: false }, client: { fetchInvite: async (c) => (invites[c] ? { guild: { id: invites[c] } } : null) } };
    m.delete = async () => { m.deleted++; }; await automod.onMessage(m); return m.deleted;
  };
  assert.equal(await say(mkUser(), 'https://dlscord-nitro.gift/x'), 0); // desligado: nada age
  conf.applyPreset(st, 'inteligente');
  // conversa normal não é mexida
  let u;
  for (const t of ['oi gente', 'tudo bem?', 'kkkkkkkk', 'KKKKKKKK', 'porra que jogo difícil', 'caralho mano', 'olha https://youtube.com/watch?v=1', 'ISSO É MUITO LEGAL CARA DEMAIS MESMO', '😂😂😂😂😂', 'привет как дела']) assert.equal(await say(mkUser(1 / 24, 3), t), 0, t);
  u = mkUser(); for (let i = 0; i < 8; i++) assert.equal(await say(u, 'kkkkk'), 0); // rir não é flood
  u = mkUser(); for (const t of ['olá', 'cheguei agora', 'bora jogar', 'quem vem']) assert.equal(await say(u, t), 0);
  // flood: avisa, apaga a rajada e só depois castiga, subindo
  const words = ['casa', 'bola', 'rua', 'mesa', 'livro', 'gato', 'porta', 'vento', 'noite', 'pedra'];
  const floodOnce = async (who) => { let n = 0; for (const w of words) { n += await say(who, `${w} qualquer`); if (n) break; } return n; };
  u = mkUser(); assert.equal(await floodOnce(u), 1); assert.ok(wiped.length >= 4); assert.equal(u.timeouts.length, 0);
  for (let k = 0; k < 5; k++) { smart.people.clear(); assert.equal(await floodOnce(u), 1); }
  assert.deepEqual(u.timeouts, [5, 30, 360, 1440, 1440]);
  // ofensa de ódio: primeira vez é aviso; disfarçada com letras russas também é pega
  u = mkUser(); assert.equal(await say(u, 'seu nigger'), 1); assert.equal(u.timeouts.length, 0); assert.equal(await say(u, 'nіggеr'), 1); assert.deepEqual(u.timeouts, [5]);
  // conta invadida: mesma imagem em 3 canais, mesmo sendo membro antigo
  u = mkUser(900, 2000); await say(u, '', { ch: '1', files: ['a.png'] }); await say(u, '', { ch: '2', files: ['a.png'] }); assert.equal(await say(u, '', { ch: '3', files: ['a.png'] }), 1); assert.deepEqual(u.timeouts, [1440]);
  u = mkUser(); assert.equal(await say(u, 'pega https://dlscord-nitro.gift/x'), 1); assert.deepEqual(u.timeouts, [1440]);
  u = mkUser(); await say(u, 'venham jogar no meu mapa novo agora', { ch: '1' }); await say(u, 'venham jogar no meu mapa novo agora!!', { ch: '2' }); assert.equal(await say(u, 'venham jogar no meu mapa novo agora 123', { ch: '3' }), 1);
  // link disfarçado, isca, menções, @everyone com link
  assert.equal(await say(mkUser(), '[discord.com/nitro](https://site-ruim.example/a)'), 1); assert.equal(await say(mkUser(), '[meu site](https://meusite.example)'), 0); assert.equal(await say(mkUser(), '[youtube.com](https://www.youtube.com/a)'), 0);
  assert.equal(await say(mkUser(), 'FREE NITRO aqui https://abc.example'), 1); assert.equal(await say(mkUser(), 'alguém sabe se tem nitro free?'), 0);
  assert.equal(await say(mkUser(), 'oi', { mentions: 8 }), 1); assert.equal(await say(mkUser(), 'oi', { mentions: 4 }), 0);
  assert.equal(await say(mkUser(), '@everyone https://abc.example'), 1);
  // convite: de fora sai, do próprio servidor fica (também no filtro comum)
  assert.equal(await say(mkUser(), 'discord.gg/fora', { invites: { fora: '999' } }), 1); assert.equal(await say(mkUser(), 'discord.gg/casa', { invites: { casa: guild.id } }), 0);
  conf.updateMod(st, { smartEnabled: false, amInvites: true }); assert.equal(await say(mkUser(), 'discord.gg/fora'), 1); assert.equal(await say(mkUser(), 'discord.gg/casa'), 0);
  // membro antigo e limpo tem mais folga que conta nova
  const now = Date.now(); assert.ok(smart.trust(mkUser(0.1, 2), 0, now) > 1 && smart.trust(mkUser(300, 900), 0, now) < 1 && smart.trust(mkUser(300, 900), 2, now) === 1);
  // o filtro de flood comum agora apaga a rajada
  conf.updateMod(st, { amFlood: true, floodMessages: 5, floodWindowSec: 10 }); wiped.length = 0; u = mkUser(); for (let i = 0; i < 5; i++) await say(u, `a${i}`); assert.equal(wiped.length, 4);
  await storage.flush();
  console.log('INTELIGENTE OK: bots novos e automod');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
