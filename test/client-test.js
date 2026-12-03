'use strict';
// Modo de observação, desfazer, por que agiu, limites por tamanho, conflitos e resumo semanal.
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');
const assert = require('node:assert');
process.env.VANTIS_BOT_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'vbot-client-')); delete process.env.DATABASE_URL;
const { Collection, PermissionsBitField, PermissionFlagsBits: P, AuditLogEvent: A } = require('discord.js');
const src = (m) => require(path.join(__dirname, '..', 'src', m));
const storage = src('storage'), L = src('licensing'), antiraid = src('antiraid'), observe = src('observe'), sizes = src('sizes'), conflicts = src('conflicts'), weekly = src('weekly'), autosetup = src('autosetup');
const OWNER = '100000000000000009', ME = '300000000000000000', LOG = '400000000000000001';
let seq = 500000000000000000n; const nid = () => String(++seq);
const sent = [];
const log = { id: LOG, name: 'logs', type: 0, isTextBased: () => true, send: async (p) => { sent.push(p); return {}; } };
const guild = { id: '200000000000000001', name: 'T', ownerId: OWNER, client: { user: { id: ME } }, memberCount: 30000, verificationLevel: 1, features: [], iconURL: () => null,
  channels: { cache: new Collection([[LOG, log]]), fetch: async (id) => (id ? guild.channels.cache.get(id) : guild.channels.cache) }, roles: { cache: new Collection(), fetch: async () => {}, botRoleFor: () => null },
  members: { cache: new Collection() }, bans: { list: new Map(), fetch: async (id) => guild.bans.list.get(id), remove: async (id) => guild.bans.list.delete(id) }, fetchOwner: async () => null, fetchAuditLogs: async () => null };
guild.members.ban = async (id, o) => { guild.bans.list.set(id, { reason: o.reason }); guild.members.cache.delete(id); };
guild.members.fetch = async (id) => guild.members.cache.get(id) || Promise.reject(new Error('x'));
const mkRole = (name, perms) => { const r = { id: nid(), name, editable: true, managed: false, position: 2, permissions: new PermissionsBitField(perms), setPermissions: async (b) => { r.permissions = new PermissionsBitField(b); } }; guild.roles.cache.set(r.id, r); return r; };
guild.members.me = { id: ME, permissions: new PermissionsBitField(P.Administrator), roles: { cache: new Collection(), highest: { position: 99, comparePositionTo: () => 1 } } };
const mkUser = (roles = [], o = {}) => {
  const m = { id: nid(), guild, kickable: true, moderatable: true, user: { username: 'u', tag: 'u#1', bot: false, createdTimestamp: 0, flags: { has: () => false } }, permissions: new PermissionsBitField(0n), communicationDisabledUntilTimestamp: null, joinedTimestamp: 1, send: async () => {}, ...o };
  m.user.id = m.id;
  m.roles = { highest: { position: 1 }, cache: new Collection(roles.map((r) => [r.id, r])), set: async (ids) => { m.roles.cache = new Collection(ids.map((id) => [id, guild.roles.cache.get(id)])); }, add: async (l) => { for (const r of [].concat(l)) m.roles.cache.set(r.id, r); }, remove: async (l) => { for (const r of [].concat(l)) m.roles.cache.delete(r.id); } };
  m.timeout = async (ms) => { m.communicationDisabledUntilTimestamp = ms ? Date.now() + ms : null; };
  m.kick = async () => { m.kicked = true; guild.members.cache.delete(m.id); };
  guild.members.cache.set(m.id, m); return m;
};
const ev = (m, action, extra = {}) => antiraid.onAuditLogEntry({ action, executorId: m.id, targetId: nid(), changes: [], ...extra }, guild);
const press = async (id, user) => { let out; await antiraid.onButton({ customId: id, guildId: guild.id, user: { id: user }, deferReply: async () => {}, editReply: async (p) => { out = p.content; } }); return out; };

(async () => {
  await storage.init();
  L.grantUser(OWNER, 30, 'x', 'monthly');
  const client = { user: { id: ME }, guilds: { cache: new Map([[guild.id, guild]]) } };
  antiraid.init(client);
  src('commands').setDashboardUrl('https://hub.teste');
  const st = storage.getGuildState(guild.id); st.config.logChannelId = LOG; st.config.autoLockdown = false; st.config.autoRestore = true;
  const staff = mkRole('Staff', P.ManageChannels);

  // ===== desfazer + por que agiu
  let m = mkUser([staff]);
  for (let i = 0; i < 3; i++) await ev(m, A.ChannelDelete);
  let inc = st.incidents[0];
  assert.equal(inc.type, 'channel_delete'); assert.ok(!m.roles.cache.has(staff.id)); assert.ok(antiraid.isHostile(guild, m.id));
  assert.deepEqual(inc.undo.map((x) => x.k).sort(), ['restore', 'roles']); assert.ok(src('autorestore').pending(guild.id));
  const row = sent.at(-1).components[0].toJSON().components;
  assert.match(row[0].custom_id, /^vundo\|/); assert.equal(row[1].url, `https://hub.teste/#/g/${guild.id}/protecao/channelDeleteLimit`);
  assert.match(JSON.stringify(sent.at(-1).embeds[0].toJSON()), /Por que agiu.*Exclusões de canal\/categoria: agora em 3/);
  assert.match(await press(row[0].custom_id, m.id), /Só o Owner/); assert.ok(!m.roles.cache.has(staff.id)); // o próprio punido não desfaz
  assert.match(await press(row[0].custom_id, OWNER), /^Desfeito\./);
  assert.ok(m.roles.cache.has(staff.id)); assert.ok(!antiraid.isHostile(guild, m.id)); assert.ok(!src('autorestore').pending(guild.id)); assert.equal(st.incidents[0].type, 'undone');
  assert.match(await press(row[0].custom_id, OWNER), /já foi desfeito/);
  // castigo: só tira o dele; um mais novo e mais longo fica
  m = mkUser(); const say = (u, content) => antiraid.onMessage({ id: nid(), guild, channelId: LOG, channel: { bulkDelete: async () => ({ size: 1 }) }, author: u.user, member: u, content, webhookId: null, mentions: { users: new Collection(), roles: new Collection(), everyone: false }, delete: async () => {}, client });
  for (let i = 0; i < 7; i++) await say(m, `oi ${i}`);
  assert.ok(m.communicationDisabledUntilTimestamp); inc = st.incidents.find((x) => x.type === 'spam'); assert.equal(inc.why.key, 'spamMessages'); assert.match(inc.why.text, /Limite: 7 em 5s/);
  await antiraid.undoIncident(guild, inc.id, OWNER); assert.equal(m.communicationDisabledUntilTimestamp, null);
  m = mkUser(); for (let i = 0; i < 7; i++) await say(m, `oie ${i}`);
  inc = st.incidents.find((x) => x.type === 'spam'); m.communicationDisabledUntilTimestamp = Date.now() + 9e8; await antiraid.undoIncident(guild, inc.id, OWNER); assert.ok(m.communicationDisabledUntilTimestamp);
  // banimento: só o que o VANTIS deu
  st.config.executorAction = 'ban'; m = mkUser(); for (let i = 0; i < 3; i++) await ev(m, A.ChannelDelete);
  assert.ok(guild.bans.list.has(m.id)); await antiraid.undoIncident(guild, st.incidents[0].id, OWNER); assert.ok(!guild.bans.list.has(m.id));
  m = mkUser(); for (let i = 0; i < 3; i++) await ev(m, A.ChannelDelete);
  inc = st.incidents[0]; guild.bans.list.set(m.id, { reason: 'banido por outra pessoa' }); await antiraid.undoIncident(guild, inc.id, OWNER); assert.ok(guild.bans.list.has(m.id));
  st.config.executorAction = 'strip';
  // permissão do cargo: volta; o que falha continua disponível
  const r = mkRole('R', P.Administrator | P.SendMessages); const change = [{ key: 'permissions', old: String(P.SendMessages), new: String(P.Administrator | P.SendMessages) }];
  m = mkUser(); await ev(m, A.RoleUpdate, { targetId: r.id, changes: change }); assert.ok(!r.permissions.has(P.Administrator, false));
  inc = st.incidents.find((x) => x.type === 'dangerous_perm'); guild.roles.cache.delete(r.id);
  let out = await antiraid.undoIncident(guild, inc.id, OWNER); assert.equal(out.failed.length, 1); assert.ok(!inc.undoneAt);
  guild.roles.cache.set(r.id, r); out = await antiraid.undoIncident(guild, inc.id, OWNER); assert.equal(out.failed.length, 0); assert.ok(r.permissions.has(P.Administrator, false)); assert.ok(inc.undoneAt);

  // ===== modo de observação
  assert.throws(() => observe.start(guild, 30)); observe.start(guild, 3);
  m = mkUser([staff]); for (let i = 0; i < 6; i++) await ev(m, A.ChannelDelete);
  assert.ok(m.roles.cache.has(staff.id)); assert.ok(!antiraid.isHostile(guild, m.id)); inc = st.incidents[0];
  assert.ok(inc.observed); assert.equal(inc.undo, undefined); assert.match(inc.actions.join(), /Tiraria os cargos/); assert.equal(st.incidents.filter((x) => x.executorId === m.id).length, 1);
  assert.match(JSON.stringify(sent.at(-1).embeds[0].toJSON()), /O que o bot faria/); assert.ok(!src('autorestore').pending(guild.id));
  m = mkUser(); for (let i = 0; i < 7; i++) await say(m, `x ${i}`); assert.equal(m.communicationDisabledUntilTimestamp, null); assert.ok(st.incidents[0].observed && st.incidents[0].type === 'spam');
  let gone = 0; await antiraid.onMessage({ id: nid(), guild, channelId: LOG, author: m.user, member: m, content: 'https://dlscord-nitro.gift/x', webhookId: null, mentions: { users: new Collection(), roles: new Collection(), everyone: false }, delete: async () => { gone++; }, client }); assert.equal(gone, 0); assert.equal(st.incidents[0].type, 'scam_link');
  r.permissions = new PermissionsBitField(P.Administrator); m = mkUser(); await ev(m, A.RoleUpdate, { targetId: r.id, changes: change }); assert.ok(r.permissions.has(P.Administrator, false));
  const bot = mkUser([r], { user: { username: 'b', tag: 'b#1', bot: true, createdTimestamp: 0, flags: { has: () => false } } }); await ev(m, A.BotAdd, { targetId: bot.id }); assert.ok(!bot.kicked && bot.roles.cache.has(r.id)); assert.ok(st.incidents[0].observed);
  for (let i = 0; i < 12; i++) await antiraid.onMemberAdd(mkUser()); assert.ok(st.incidents.some((x) => x.observed && x.type === 'join_flood')); assert.ok([...guild.members.cache.values()].every((x) => !x.kicked));
  let edited = 0; guild.edit = async () => { edited++; }; await ev(m, A.GuildUpdate, { changes: [{ key: 'name', old: 'a', new: 'b' }] }); assert.equal(edited, 0); assert.equal(st.incidents[0].type, 'guild_update');
  // acaba sozinho e volta a agir
  st.observeUntil = Date.now() - 1; assert.ok(!observe.active(guild)); assert.ok(observe.ended(guild)); assert.ok(!observe.ended(guild));
  m = mkUser([staff]); for (let i = 0; i < 3; i++) await ev(m, A.ChannelDelete); assert.ok(!m.roles.cache.has(staff.id));

  // ===== limites por tamanho
  assert.deepEqual(sizes.suggest({ memberCount: 200 }, st.config), {});
  st.config.banKickLimit = 4; const fit = sizes.suggest(guild, st.config); assert.equal(fit.joinLimit, 60); assert.ok(!('banKickLimit' in fit)); // escolha do dono não muda
  assert.ok(autosetup.plan(guild).some((s) => s.id === 'size')); await autosetup.run(guild, OWNER); assert.equal(st.config.joinLimit, 60); assert.equal(st.config.banKickLimit, 4); assert.ok(!autosetup.plan(guild).some((s) => s.id === 'size'));

  // ===== outros bots
  mkUser([], { user: { username: 'Ticket Tool', bot: true } }); mkUser([], { user: { username: 'MEE6', bot: true } }); mkUser([], { user: { username: 'Dynomite', bot: false } });
  const c = conflicts.list(guild); assert.deepEqual(c.tickets, ['Ticket Tool']); assert.deepEqual(c.niveis, ['MEE6']); assert.ok(c.welcomeEnabled);

  // ===== resumo semanal
  const now = Date.now(); await new Promise((r) => setTimeout(r, 50)); sent.length = 0; st.weeklyAt = null;
  assert.ok(!(await weekly.tick(guild, now))); assert.ok(!(await weekly.tick(guild, now + 6 * 864e5))); assert.equal(sent.length, 0);
  st.weeklyAt = now - 7 * 864e5; assert.ok(await weekly.tick(guild, now)); assert.ok(!(await weekly.tick(guild, now + 1000))); assert.equal(sent.length, 1); assert.match(JSON.stringify(sent[0].embeds[0].toJSON()), /ocorrência.*Só observado/);
  st.config.weeklySummary = false; st.weeklyAt = now - 8 * 864e5; assert.ok(!(await weekly.tick(guild, now)));
  console.log('CLIENTE OK: observação, desfazer, por que agiu, tamanho, conflitos e resumo');
  await storage.flush(); process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
