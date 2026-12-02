'use strict';
// Quem pode ligar/desligar a proteção, mudar confiáveis e apagar backups (pelo site e pelo Discord).
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');
const assert = require('node:assert');
process.env.VANTIS_BOT_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'vbot-access-')); delete process.env.DATABASE_URL;
const { Collection, PermissionsBitField, PermissionFlagsBits: P } = require('discord.js');
const src = (m) => require(path.join(__dirname, '..', 'src', m));
const storage = src('storage'), L = src('licensing'), access = src('access');
const { startDashboard } = src('dashboard/server');

const U = Object.fromEntries(['dono', 'admin', 'mod', 'membro', 'novo'].map((n, i) => [n, { id: `10000000000000000${i}`, username: n }]));
const ROLE = '400000000000000001', OTHER = '400000000000000002', GID = '200000000000000001';
const dms = [];
const users = new Collection(Object.values(U).map((u) => [u.id, { ...u, globalName: u.username, bot: false, displayAvatarURL: () => '', send: async () => {} }]));
const guild = { id: GID, name: 'Teste', ownerId: U.dono.id, memberCount: 5, iconURL: () => null, features: [], verificationLevel: 1,
  channels: { cache: new Collection(), fetch: async () => null }, roles: { cache: new Collection() }, members: { cache: new Collection() },
  fetchOwner: async () => ({ send: async (m) => dms.push(m) }) };
for (const [id, name] of [[GID, '@everyone'], [ROLE, 'Seguranca'], [OTHER, 'Outro']]) guild.roles.cache.set(id, { id, name, managed: false, position: 1, rawPosition: 1, hexColor: '#000000', permissions: new PermissionsBitField(0n) });
guild.roles.everyone = guild.roles.cache.get(GID);
const add = (u, perms) => guild.members.cache.set(u.id, { id: u.id, guild, user: users.get(u.id), permissions: new PermissionsBitField(perms), roles: { cache: new Collection(), highest: { position: 0 } } });
add(U.dono, P.Administrator); add(U.admin, P.Administrator); add(U.mod, 0n); add(U.membro, 0n); add(U.novo, 0n);
guild.members.me = { id: 'bot', permissions: new PermissionsBitField(P.Administrator), roles: { highest: { position: 99 }, cache: new Collection() } };
guild.members.fetch = async (id) => (typeof id === 'string' ? guild.members.cache.get(id) || Promise.reject(new Error('x')) : guild.members.cache);
const client = { user: { id: '300000000000000000', displayAvatarURL: () => '' }, isReady: () => true, guilds: { cache: new Collection([[GID, guild]]) },
  users: { cache: users, fetch: async (id) => users.get(id) || Promise.reject(new Error('x')) } };

const realFetch = globalThis.fetch;
globalThis.fetch = async (url, o) => {
  if (String(url).includes('/oauth2/token')) return new Response(JSON.stringify({ access_token: new URLSearchParams(o.body).get('code') }));
  const u = U[o.headers.Authorization.split(' ')[1]];
  return new Response(JSON.stringify({ id: u.id, username: u.username, global_name: u.username, avatar: null }));
};
const BASE = 'http://localhost:3997';
async function login(who) {
  const l = await realFetch(`${BASE}/login`, { redirect: 'manual' });
  const state = new URL(l.headers.get('location')).searchParams.get('state');
  const cb = await realFetch(`${BASE}/callback?code=${who}&state=${state}`, { redirect: 'manual', headers: { cookie: `vs_state=${state}` } });
  const sid = cb.headers.getSetCookie().find((c) => c.startsWith('vs_session=')).split(';')[0];
  return async (method, p, body) => {
    const r = await realFetch(`${BASE}/api/guilds/${GID}${p}`, { method, headers: { cookie: sid, 'x-requested-with': 'vantis-dashboard' }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, data: await r.json() };
  };
}

(async () => {
  await storage.init();
  L.grant(GID, 30, 'teste');
  const server = startDashboard(client, { port: 3997, host: '127.0.0.1', baseUrl: BASE, clientSecret: 'x' });
  await new Promise((r) => setTimeout(r, 200));
  const [dono, admin, mod, membro] = await Promise.all(['dono', 'admin', 'mod', 'membro'].map(login));
  const st = storage.getGuildState(GID);
  const status = async (call, ...a) => (await call(...a)).status;
  const top = () => st.incidents[0];

  // admin comum: não liga/desliga, não mexe em confiáveis nem backups
  assert.equal(await status(admin, 'PATCH', '/config', { enabled: false }), 403);
  assert.equal(await status(admin, 'PATCH', '/config', { joinLimit: 12, enabled: false }), 403);
  assert.equal(st.config.enabled, true); assert.equal(st.config.joinLimit, 10); // recusa inteira
  assert.equal(await status(admin, 'POST', '/trusted', { userId: U.admin.id }), 403);
  assert.equal(await status(admin, 'DELETE', `/trusted/${U.dono.id}`), 403);
  assert.equal(await status(admin, 'PATCH', '/config', { maxBackups: 1 }), 403);
  assert.equal(await status(admin, 'PATCH', '/access', { roleIds: [ROLE] }), 403);
  assert.equal(await status(admin, 'GET', '/access'), 403);
  await storage.saveBackup(GID, { id: 'bk1', name: 'B', createdAt: Date.now(), roles: [], channels: [] });
  assert.equal(await status(admin, 'DELETE', '/backups/bk1'), 403);
  assert.equal(storage.listBackups(GID).length, 1); assert.equal(dms.length, 0);

  // ajustes comuns: admin pode, fica registrado (sem DM); enfraquecer avisa o dono
  st.config.logChannelId = null;
  assert.equal(await status(admin, 'PATCH', '/config', { joinLimit: 8 }), 200);
  assert.equal(top().type, 'config_change'); assert.match(top().details[0], /10 → 8/); assert.equal(dms.length, 0);
  await admin('PATCH', '/config', { blockInvites: true });
  assert.equal(st.incidents.filter((i) => i.type === 'config_change').length, 1); // juntou no mesmo registro
  await admin('PATCH', '/config', { autoLockdown: false });
  assert.equal(top().severity, 'high'); assert.equal(dms.length, 1);
  await admin('PATCH', '/config', { channelDeleteLimit: 100 }); assert.equal(dms.length, 2);
  for (const [k, b, a, w] of [['joinLimit', 10, 11, true], ['joinLimit', 5, 8, false], ['spamTimeoutMin', 10, 0, true], ['executorAction', 'ban', 'none', true], ['executorAction', 'none', 'ban', false],
    ['autoUnlockMin', 0, 5, true], ['autoUnlockMin', 5, 0, false], ['backupIntervalHours', 24, 0, true], ['logChannelId', '1', null, true], ['logChannelId', null, '1', false], ['joinWindowSec', 15, 3, true]]) {
    assert.equal(access.weakens(k, b, a), w, `${k} ${b}→${a}`);
  }

  // dono: pode tudo
  assert.equal(await status(dono, 'PATCH', '/config', { enabled: false }), 200); assert.equal(dms.length, 3);
  assert.equal(await status(dono, 'PATCH', '/config', { enabled: true }), 200); assert.equal(dms.length, 4);
  assert.equal(await status(dono, 'POST', '/trusted', { userId: U.admin.id }), 200);
  assert.equal(await status(dono, 'DELETE', `/trusted/${U.admin.id}`), 200);
  assert.equal(await status(dono, 'PATCH', '/access', { roleIds: [GID] }), 400); // @everyone não
  assert.equal(await status(dono, 'PATCH', '/access', { roleIds: ['1'] }), 400);
  assert.equal(await status(dono, 'PATCH', '/access', { roleIds: [ROLE] }), 200);

  // só o cargo não basta; o dono é avisado e precisa confirmar
  const m = guild.members.cache.get(U.mod.id);
  const before = { partial: false, roles: { cache: new Collection() } };
  m.roles.cache.set(ROLE, {});
  const n = dms.length;
  await access.onMemberUpdate(before, m);
  assert.equal(top().type, 'access_role'); assert.equal(dms.length, n + 1);
  assert.equal(await status(mod, 'GET', ''), 403);
  assert.equal(await status(dono, 'POST', `/access/${U.membro.id}`), 400); // sem o cargo
  const r = await dono('POST', `/access/${U.mod.id}`);
  assert.equal(r.data.members[0].confirmed, true);

  // confirmado sem ser admin: só o liga/desliga
  let g = await mod('GET', '');
  assert.equal(g.data.limited, true); assert.equal(g.data.config, undefined); assert.equal(g.data.incidents, undefined);
  assert.equal(await status(mod, 'PATCH', '/config', { joinLimit: 500 }), 403);
  assert.equal(await status(mod, 'PATCH', '/config', { enabled: false, joinLimit: 500 }), 403);
  assert.equal(await status(mod, 'POST', '/lockdown', {}), 403);
  assert.equal(await status(mod, 'GET', '/mod'), 403);
  assert.equal(await status(mod, 'DELETE', '/backups/bk1'), 403);
  assert.equal(await status(mod, 'PATCH', '/config', { enabled: false }), 200);
  assert.equal(st.config.enabled, false); assert.equal(top().severity, 'high');
  await mod('PATCH', '/config', { enabled: true });
  assert.equal(await status(membro, 'PATCH', '/config', { enabled: false }), 403);

  // perdeu o cargo: perde na hora, e pegar o cargo de volta não devolve a confirmação
  m.roles.cache.delete(ROLE); await access.onMemberUpdate(before, m);
  assert.equal(await status(mod, 'GET', ''), 403);
  m.roles.cache.set(ROLE, {});
  assert.equal(await status(mod, 'GET', ''), 403);
  // admin que dá o cargo a si mesmo continua sem poder
  guild.members.cache.get(U.admin.id).roles.cache.set(ROLE, {});
  assert.equal(await status(admin, 'PATCH', '/config', { enabled: false }), 403);
  // admin confirmado pelo dono pode
  await dono('POST', `/access/${U.admin.id}`);
  assert.equal(await status(admin, 'PATCH', '/config', { enabled: false }), 200);
  await dono('DELETE', `/access/${U.admin.id}`);
  assert.equal(await status(admin, 'PATCH', '/config', { enabled: true }), 403);
  // sair do servidor tira a confirmação
  await dono('POST', `/access/${U.mod.id}`);
  access.onMemberRemove(m); assert.equal(await access.canToggle(guild, U.mod.id), false);
  // trocar de dono zera as autorizações
  await dono('POST', `/access/${U.mod.id}`); assert.equal(await access.canToggle(guild, U.mod.id), true);
  guild.ownerId = U.novo.id; assert.equal(await access.canToggle(guild, U.mod.id), false); assert.equal(await access.canToggle(guild, U.dono.id), false);
  guild.ownerId = U.dono.id;

  // /backup delete no Discord
  const { handleCommand } = src('commands');
  const run = async (userId) => { let out; await handleCommand({ commandName: 'backup', guild, user: { id: userId }, member: guild.members.cache.get(userId), memberPermissions: new PermissionsBitField(P.Administrator), inGuild: () => true,
    isRepliable: () => true, options: { getSubcommand: () => 'delete', getSubcommandGroup: () => null, getString: () => 'bk1' }, reply: async (x) => { out = x; }, deferReply: async () => {}, editReply: async (x) => { out = x; } }); return out; };
  await run(U.admin.id); assert.equal(storage.listBackups(GID).length, 1);
  await run(U.dono.id); assert.equal(storage.listBackups(GID).length, 0);

  server.close();
  await storage.flush();
  console.log('ACESSO OK: dono, cargos autorizados e registro');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
