'use strict';
// Mensagens personalizadas, respostas automáticas, "Foi engano", contas em série e configuração com um clique.
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');
const assert = require('node:assert');
process.env.VANTIS_BOT_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'vbot-custom-')); delete process.env.DATABASE_URL; delete process.env.OPENAI_API_KEY;
const { Collection, PermissionsBitField, PermissionFlagsBits: P, ChannelType } = require('discord.js');
const src = (m) => require(path.join(__dirname, '..', 'src', m));
const storage = src('storage'), L = src('licensing'), M = src('messages'), R = src('mod/replies'), auto = src('autosetup'), conf = src('mod/config'), automod = src('mod/automod'), events = src('mod/events'), C = src('mod/cases'), antiraid = src('antiraid'), smart = src('mod/smart');
const { startDashboard } = src('dashboard/server');
const PORT = 3994, BASE = `http://localhost:${PORT}`, ME = '300000000000000000', DAY = 864e5;

const U = {}; ['dono', 'admin', 'membro'].forEach((n, i) => { U[n] = { id: `10000000000000000${i}`, username: n }; });
const dms = [];
const users = new Collection(Object.values(U).map((u) => [u.id, { ...u, globalName: u.username, bot: false, displayAvatarURL: () => 'https://cdn.discordapp.com/embed/avatars/0.png', send: async (m) => dms.push(m) }]));
let seq = 500000000000000000n; const nid = () => String(++seq);
const g = { id: '200000000000000001', name: 'Minha Guilda', ownerId: U.dono.id, memberCount: 42, vanityURLCode: null, iconURL: () => null, features: [], verificationLevel: 1, channels: { cache: new Collection() }, roles: { cache: new Collection() }, members: { cache: new Collection() }, fetchOwner: async () => null, fetchAuditLogs: async () => ({ entries: new Collection() }) };
const sent = {};
const addChan = (name, extra = {}) => { const c = { id: nid(), name, type: ChannelType.GuildText, rawPosition: 0, isTextBased: () => true, send: async (m) => { (sent[c.id] ??= []).push(m); return { delete: async () => {} }; }, bulkDelete: async () => {}, permissionOverwrites: { cache: new Collection() }, ...extra }; g.channels.cache.set(c.id, c); return c; };
g.channels.fetch = async (id) => (id ? g.channels.cache.get(id) || null : g.channels.cache);
g.channels.create = async (o) => { const c = addChan(o.name); c.created = o; return c; };
g.roles.fetch = async () => g.roles.cache;
g.roles.everyone = { id: g.id, name: '@everyone', managed: false, position: 0, rawPosition: 0, permissions: new PermissionsBitField(0n) };
g.roles.cache.set(g.id, g.roles.everyone);
const addMember = (user, perms = 0n) => { const m = { id: user.id, guild: g, user, timeouts: [], joinedTimestamp: Date.now() - 30 * DAY, permissions: new PermissionsBitField(perms), roles: { cache: new Collection(), highest: { position: 0 }, add: async () => {} }, moderatable: true, kickable: true, timeout: async (ms) => m.timeouts.push(ms), kick: async () => { m.kicked = true; }, send: (x) => user.send(x) }; g.members.cache.set(user.id, m); return m; };
addMember(users.get(U.dono.id), P.Administrator); addMember(users.get(U.admin.id), P.Administrator); addMember(users.get(U.membro.id));
g.members.me = { id: ME, permissions: new PermissionsBitField(P.Administrator), roles: { highest: { position: 99 }, cache: new Collection() } };
g.members.fetch = async (x) => (typeof x === 'string' ? g.members.cache.get(x) || Promise.reject(new Error('x')) : g.members.cache);
const client = { user: { id: ME, displayAvatarURL: () => '' }, isReady: () => true, guilds: { cache: new Collection([[g.id, g]]) }, users: { cache: users, fetch: async (id) => users.get(id) || Promise.reject(new Error('x')) } };
g.client = client;
const person = (name = 'novo', ageDays = 400) => ({ id: nid(), username: name, bot: false, createdTimestamp: Date.now() - ageDays * DAY, displayAvatarURL: () => '', dms: [], async send(m) { this.dms.push(m); } });

const realFetch = globalThis.fetch;
globalThis.fetch = async (url, o) => {
  if (String(url).includes('/oauth2/token')) return new Response(JSON.stringify({ access_token: new URLSearchParams(o.body).get('code') }));
  const u = U[o.headers.Authorization.split(' ')[1]];
  return new Response(JSON.stringify({ id: u.id, username: u.username, global_name: u.username, avatar: null }));
};
async function login(who) {
  const l = await realFetch(`${BASE}/login`, { redirect: 'manual' });
  const state = new URL(l.headers.get('location')).searchParams.get('state');
  const cb = await realFetch(`${BASE}/callback?code=${who}&state=${state}`, { redirect: 'manual', headers: { cookie: `vs_state=${state}` } });
  const sid = cb.headers.getSetCookie().find((c) => c.startsWith('vs_session=')).split(';')[0];
  return async (method, p, body) => { const r = await realFetch(`${BASE}/api/guilds/${g.id}/custom${p}`, { method, headers: { cookie: sid, 'x-requested-with': 'vantis-dashboard' }, body: body ? JSON.stringify(body) : undefined }); return { status: r.status, data: await r.json() }; };
}

(async () => {
  await storage.init();
  const server = startDashboard(client, { port: PORT, host: '127.0.0.1', baseUrl: BASE, clientSecret: 'x' });
  await new Promise((r) => setTimeout(r, 200));
  const [dono, membro] = await Promise.all(['dono', 'membro'].map(login));
  assert.equal((await dono('GET', '')).status, 402); // sem assinatura
  L.grantUser(U.dono.id, 30, 'x', 'monthly'); L.grantUser(U.dono.id, 30, 'x', 'monthly', 'mod');
  antiraid.init({ user: { id: ME }, guilds: client.guilds });
  const st = storage.getGuildState(g.id);

  if (process.env.DEMO) { // só para olhar a tela: node test/custom-test.js com DEMO=1
    addChan('geral'); addChan('avisos');
    const l = await realFetch(`${BASE}/login`, { redirect: 'manual' });
    console.log('STATE', new URL(l.headers.get('location')).searchParams.get('state'));
    return;
  }

  // ===== mensagens
  assert.equal((await membro('GET', '')).status, 403);
  let r = await dono('GET', ''); assert.equal(r.data.items.length, Object.keys(M.CATALOG).length); assert.ok(r.data.setup.length >= 3);
  for (const [id, s] of Object.entries(M.CATALOG)) assert.ok(M.payload(g, s.def, M.varsOf(g, users.get(U.membro.id))), id);
  assert.equal((await membro('PUT', '/messages/welcome', { content: 'x' })).status, 403);
  assert.equal((await dono('PUT', '/messages/welcome', {})).status, 400); // vazia
  assert.equal((await dono('PUT', '/messages/nada', { content: 'x' })).status, 404);
  assert.equal((await dono('PUT', '/messages/__proto__', { content: 'x' })).status, 404);
  assert.equal((await dono('PUT', '/messages/welcome', { content: 'x', image: 'javascript:alert(1)' })).status, 400);
  assert.equal((await dono('PUT', '/messages/welcome', { content: 'x', color: 'red' })).status, 400);
  const general = addChan('geral');
  conf.updateMod(st, { welcomeEnabled: true, welcomeChannelId: general.id, leaveEnabled: true });
  let u = person('ana'); let m = addMember(u);
  await events.onMemberAdd(m); assert.match(sent[general.id].at(-1).content, /Bem-vindo/); // padrão
  assert.equal(u.dms.length, 0); // DM de boas-vindas só se a equipe ligar
  r = await dono('PUT', '/messages/welcome', { content: 'Oi {user}, {random:um|um}!', title: 'Em {server}', color: '#00ff00', image: '{avatar}' }); assert.equal(r.status, 200);
  await dono('PUT', '/messages/welcomeDm', { description: 'Olá {username} {desconhecida}' });
  u = person('{server}'); m = addMember(u); await events.onMemberAdd(m);
  let out = sent[general.id].at(-1);
  assert.equal(out.content, `Oi <@${u.id}>, um!`); assert.equal(out.embeds[0].data.title, 'Em Minha Guilda'); assert.equal(out.embeds[0].data.color, 0x00ff00);
  assert.deepEqual(out.allowedMentions, { users: [u.id] }); // @everyone num texto nunca marca
  assert.equal(u.dms[0].embeds[0].data.description, 'Olá {server} {desconhecida}'); // o nome da pessoa não vira variável
  await dono('PUT', '/messages/leave', { content: 'x', on: false }); const n = sent[general.id].length; await events.onMemberRemove(m); assert.equal(sent[general.id].length, n);
  await dono('DELETE', '/messages/leave'); await events.onMemberRemove(m); assert.equal(sent[general.id].length, n + 1);
  assert.equal((await dono('POST', '/messages/dmBan/test', { description: 'teste {reason}' })).status, 200); assert.equal(dms.at(-1).embeds[0].data.description, 'teste Exemplo de motivo');
  // aparência vale nas mensagens padrão; punição personalizada
  assert.equal((await dono('PUT', '/style', { color: 'x' })).status, 400);
  await dono('PUT', '/style', { color: '#123456', name: 'GUILDA' });
  conf.updateMod(st, { dmOnAction: true });
  u = person(); m = addMember(u); await C.punish(g, { kind: 'warn', member: m, user: u, modId: U.dono.id, reason: 'a {server} b' });
  assert.equal(u.dms[0].embeds[0].data.color, 0x123456); assert.equal(u.dms[0].embeds[0].data.author.name, 'GUILDA');
  await dono('PUT', '/messages/dmWarn', { content: 'Warn: {reason} ({case})' }); await C.punish(g, { kind: 'warn', member: m, user: u, modId: U.dono.id, reason: 'a {server} b' });
  assert.match(u.dms[1].content, /^Warn: a \{server\} b \(\d+\)$/);
  await dono('PUT', '/messages/dmWarn', { content: 'x', on: false }); await C.punish(g, { kind: 'warn', member: m, user: u, modId: U.dono.id, reason: 'x' }); assert.equal(u.dms.length, 2);

  // ===== respostas automáticas
  assert.equal((await dono('POST', '/replies', { triggers: [], body: { content: 'x' } })).status, 400);
  r = await dono('POST', '/replies', { triggers: ['!regras'], match: 'exact', cooldown: 0, body: { content: '@everyone leia, {user}' } }); const rid = r.data.reply.id;
  assert.equal((await membro('DELETE', `/replies/${rid}`)).status, 403);
  const say = async (user, content) => { const got = []; const msg = { id: nid(), guild: g, content, author: user, member: g.members.cache.get(user.id) || addMember(user), channelId: general.id, channel: general, embeds: [], attachments: new Collection(), mentions: { users: new Collection(), roles: new Collection(), everyone: false }, client: {}, reply: async (x) => got.push(x) }; msg.delete = async () => { msg.deleted = true; }; const gone = await automod.onMessage(msg); if (!gone) await R.onMessage(msg); return { got, gone: Boolean(gone) }; };
  u = person();
  let x = await say(u, ' !REGRAS'); assert.equal(x.got[0].content, `@everyone leia, <@${u.id}>`); assert.deepEqual(x.got[0].allowedMentions, { users: [u.id], repliedUser: false });
  assert.equal((await say(u, 'qual é !regras mesmo')).got.length, 0);
  await dono('PUT', `/replies/${rid}`, { triggers: ['preço'], match: 'word', cooldown: 60, channelIds: [], body: { title: 'Tabela' } });
  assert.equal((await say(u, 'qual o PRECO?')).got.length, 1); assert.equal((await say(u, 'preço')).got.length, 0); // espera
  assert.ok(R.matches('que precoce', 'preco', 'contains') && !R.matches('que precoce', 'preco', 'word') && R.matches('!oi gente', '!oi', 'starts') && !R.matches('!oii', '!oi', 'starts'));
  assert.equal((await dono('DELETE', `/replies/${rid}`)).status, 200); assert.equal((await dono('DELETE', `/replies/${rid}`)).status, 400);

  // ===== configuração com um clique: só preenche o que falta
  conf.updateMod(st, { dmOnAction: false, modLogChannelId: general.id });
  r = await dono('POST', '/setup', {}); assert.deepEqual(r.data.failed, []);
  const log = g.channels.cache.find((c) => c.name === 'vantis-logs');
  assert.ok(log.created.permissionOverwrites[0].deny === P.ViewChannel); assert.equal(st.config.logChannelId, log.id); assert.equal(st.mod.modLogChannelId, general.id); assert.equal(st.mod.logChannelId, log.id);
  assert.ok(st.mod.smartEnabled && st.mod.logMessages && st.mod.appealsEnabled); assert.equal((await dono('GET', '')).data.setup.length, 0);
  await dono('POST', '/setup', {}); assert.equal(g.channels.cache.filter((c) => c.name === 'vantis-logs').size, 1);

  // ===== "Foi engano": desfaz e aprende
  const press = async (id, user, perms) => { let t; assert.ok(await automod.onButton({ customId: `vmis|${id}`, guild: g, user, memberPermissions: new PermissionsBitField(perms), deferReply: async () => {}, editReply: async (p) => { t = p.content; } })); return t; };
  const masked = 'olha [discord.com/nitro](https://site-ruim.example/a)';
  u = person(); assert.ok((await say(u, masked)).gone); const btn = sent[log.id].at(-1); assert.match(btn.components[0].components[0].data.custom_id, /^vmis\|/);
  smart.people.clear(); assert.ok((await say(u, masked)).gone); assert.deepEqual(g.members.cache.get(u.id).timeouts, [5 * 6e4]);
  const hit = st.modHits[0].id; assert.ok(st.modCases[0].hitId === hit);
  assert.match(await press(hit, U.membro, 0n), /Só quem modera/); assert.equal(st.modLearn, undefined);
  assert.match(await press(hit, U.admin, P.Administrator), /castigo retirado.*menos sensível/); assert.equal(g.members.cache.get(u.id).timeouts.at(-1), null); assert.equal(st.modStrikes[u.id].length, 1);
  assert.match(await press(hit, U.admin, P.Administrator), /já foi marcada/); assert.equal(st.modLearn['Link disfarçado'], 1);
  await press(st.modHits[1].id, U.admin, P.Administrator); smart.people.clear(); assert.ok(!(await say(person(), masked)).gone); // aprendeu
  // golpe de verdade nunca é "desaprendido"
  for (let i = 0; i < 3; i++) { smart.people.clear(); assert.ok((await say(person(), 'https://dlscord-nitro.gift/x')).gone); await press(st.modHits[0].id, U.admin, P.Administrator); }
  assert.equal(st.modLearn['Link de golpe'], undefined);
  // um castigo mais novo dado pela equipe continua valendo
  u = person(); await say(u, 'https://dlscord-nitro.gift/x'); const h2 = st.modHits[0].id; m = g.members.cache.get(u.id); await C.punish(g, { kind: 'timeout', member: m, user: u, modId: U.dono.id, reason: 'x', durationMs: 36e5 });
  assert.match(await press(h2, U.admin, P.Administrator), /mais nova/); assert.ok(!m.timeouts.includes(null));
  assert.equal((await dono('DELETE', '/learned')).status, 200); assert.ok((await say(person(), masked)).gone);
  // grupos e degraus escolhidos pela equipe
  conf.updateMod(st, { smartScam: false }); assert.ok(!(await say(person(), masked)).gone);
  conf.updateMod(st, { smartScam: true, smartStep1: 7 }); u = person(); await say(u, masked); assert.deepEqual(g.members.cache.get(u.id).timeouts, [7 * 6e4]);

  // ===== contas em série, abaixo dos limites comuns
  st.config.joinLimit = 50; st.config.newAccountLimit = 50; st.config.raidJoinAction = 'none'; st.config.autoLockdown = false;
  const raids = () => st.incidents.filter((i) => i.type === 'suspicious_accounts').length;
  const enter = (name, age) => antiraid.onMemberAdd(addMember(person(name, age)));
  for (const [nm, age] of [['carlos', 900], ['carlos2', 500], ['joao', 10], ['bia', 20], ['lu', 3], ['rafa', 25]]) await enter(nm, age);
  assert.equal(raids(), 0);
  for (let i = 0; i < 4; i++) await enter(`spammer_${i}${i}`, 5 + i * 4);
  assert.equal(raids(), 1);

  await storage.flush();
  server?.close?.();
  console.log('PERSONALIZAR OK: mensagens, respostas, aprendizado, um clique e contas em série');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
