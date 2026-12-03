'use strict';
// Rastreador de convites, com um servidor simulado.
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');
const assert = require('node:assert');
process.env.VANTIS_BOT_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'vbot-inv-')); delete process.env.DATABASE_URL; delete process.env.OPENAI_API_KEY;
const { Collection, PermissionsBitField, PermissionFlagsBits: P, ChannelType } = require('discord.js');
const src = (m) => require(path.join(__dirname, '..', 'src', m));
const storage = src('storage'), L = src('licensing'), I = src('mod/invites'), conf = src('mod/config'), events = src('mod/events'), cmds = src('mod/commands');
const { startDashboard } = src('dashboard/server');
const PORT = 3993, BASE = `http://localhost:${PORT}`, ME = '300000000000000000', DAY = 864e5;

const U = {}; ['dono', 'membro'].forEach((n, i) => { U[n] = { id: `10000000000000000${i}`, username: n }; });
if (process.env.DEMO) U.dono.id = '681164190756503582';
let seq = 500000000000000000n; const nid = () => String(++seq);
const users = new Collection();
const mkUser = (username, ageDays = 400, id = nid()) => { const u = { id, username, globalName: username, bot: false, createdTimestamp: Date.now() - ageDays * DAY, displayAvatarURL: () => 'https://cdn.discordapp.com/embed/avatars/0.png', send: async () => {} }; users.set(id, u); return u; };
for (const u of Object.values(U)) mkUser(u.username, 400, u.id);
const invs = new Collection(); let vanity = null, denied = false, fetches = 0;
const g = { id: '200000000000000001', name: 'Guilda', ownerId: U.dono.id, memberCount: 9, vanityURLCode: null, iconURL: () => null, features: [], verificationLevel: 1, channels: { cache: new Collection() }, roles: { cache: new Collection() }, members: { cache: new Collection() }, fetchOwner: async () => null,
  invites: { fetch: async () => { fetches++; if (denied) throw new Error('Missing Permissions'); return new Collection([...invs].map(([k, v]) => [k, { ...v }])); } }, fetchVanityData: async () => ({ uses: vanity }) };
const sent = [];
const ch = { id: nid(), name: 'convites', type: ChannelType.GuildText, rawPosition: 0, isTextBased: () => true, send: async (m) => sent.push(m), permissionOverwrites: { cache: new Collection() } };
g.channels.cache.set(ch.id, ch);
g.channels.fetch = async (id) => (id ? g.channels.cache.get(id) || null : g.channels.cache);
g.roles.fetch = async () => g.roles.cache;
g.roles.everyone = { id: g.id, name: '@everyone', managed: false, position: 0, rawPosition: 0, permissions: new PermissionsBitField(0n) };
g.roles.cache.set(g.id, g.roles.everyone);
const role = (name, perms = 0n, position = 2, managed = false) => { const r = { id: nid(), name, position, rawPosition: position, managed, hexColor: '#fff', permissions: new PermissionsBitField(perms) }; g.roles.cache.set(r.id, r); return r; };
const mk = (user, perms = 0n) => { const cache = new Collection(); const m = { id: user.id, guild: g, user, joinedTimestamp: Date.now(), permissions: new PermissionsBitField(perms), roles: { cache, highest: { position: 0 }, add: async (id) => { cache.set(id, {}); }, remove: async (id) => { cache.delete(id); } }, kick: async () => {}, send: async () => {} }; g.members.cache.set(user.id, m); return m; };
mk(users.get(U.dono.id), P.Administrator); mk(users.get(U.membro.id));
g.members.me = { id: ME, permissions: new PermissionsBitField(P.Administrator), roles: { highest: { position: 50 }, cache: new Collection() } };
g.members.fetch = async (x) => (typeof x === 'string' ? g.members.cache.get(x) || Promise.reject(new Error('x')) : g.members.cache);
const client = { user: { id: ME, displayAvatarURL: () => '' }, isReady: () => true, guilds: { cache: new Collection([[g.id, g]]) }, users: { cache: users, fetch: async (id) => users.get(id) || Promise.reject(new Error('x')) } };
g.client = client;
const invite = (code, by, o = {}) => { const i = { code, guild: g, inviterId: by.id, uses: 0, maxUses: 0, expiresTimestamp: null, ...o }; invs.set(code, i); I.onInviteCreate(i); return i; };
const use = (code) => { const i = invs.get(code); i.uses++; if (i.maxUses && i.uses >= i.maxUses) { invs.delete(code); return i; } return null; };
const join = (code, name = 'novo', age = 400) => { if (code) use(code); return I.onJoin(mk(mkUser(name, age))); };
const leave = (id) => { const m = g.members.cache.get(id); g.members.cache.delete(id); return I.onLeave(m); };
const total = (u) => I.stats(g, u.id).total;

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
  return async (method, p, body) => { const r = await realFetch(`${BASE}/api/guilds/${g.id}/mod${p}`, { method, headers: { cookie: sid, 'x-requested-with': 'vantis-dashboard' }, body: body ? JSON.stringify(body) : undefined }); return { status: r.status, data: await r.json() }; };
}

(async () => {
  await storage.init();
  const server = startDashboard(client, { port: PORT, host: '127.0.0.1', baseUrl: BASE, clientSecret: 'x' });
  await new Promise((r) => setTimeout(r, 200));
  L.grantUser(U.dono.id, 30, 'x', 'monthly'); L.grantUser(U.dono.id, 30, 'x', 'monthly', 'mod');
  const st = storage.getGuildState(g.id);
  const ana = mkUser('ana'), bia = mkUser('bia'); mk(ana); mk(bia);
  invite('aaa', ana); invite('bbb', bia, { uses: 4 });
  assert.equal(await join('aaa'), null); assert.equal(fetches, 0); // desligado: nada é lido nem guardado
  const dono = await login('dono'), membro = await login('membro');
  assert.equal((await dono('PATCH', '', { invEnabled: true, invChannelId: ch.id, invJoinMsg: true, invLeaveMsg: true })).status, 200);
  await new Promise((r) => setTimeout(r, 50));

  if (process.env.DEMO) {
    for (let i = 0; i < 6; i++) await join('aaa', `pessoa${i}`); for (let i = 0; i < 3; i++) await join('bbb', `amigo${i}`, i ? 400 : 1);
    role('Divulgador'); I.setLabel(g, 'aaa', 'YouTube');
    const l = await realFetch(`${BASE}/login`, { redirect: 'manual' });
    console.log('STATE', new URL(l.headers.get('location')).searchParams.get('state'));
    return;
  }

  // entrada comum
  let r = await join('aaa'); assert.equal(r.by, ana.id); assert.equal(total(ana), 1); assert.equal(total(bia), 0);
  assert.match(sent.at(-1).content, /Convite de \*\*ana\*\*, que agora tem \*\*1\*\*/); assert.deepEqual(sent.at(-1).allowedMentions, { parse: [] });
  // duas pessoas ao mesmo tempo, convites diferentes: cada um ganha o seu
  use('aaa'); use('bbb'); let rs = await Promise.all([I.onJoin(mk(mkUser('x1'))), I.onJoin(mk(mkUser('x2')))]); assert.deepEqual(rs.map((x) => x.by).sort(), [ana.id, bia.id].sort());
  use('bbb'); use('bbb'); rs = await Promise.all([I.onJoin(mk(mkUser('x3'))), I.onJoin(mk(mkUser('x4')))]); assert.deepEqual(rs.map((x) => x.by), [bia.id, bia.id]); assert.equal(total(bia), 3);
  // convite de um uso só: o Discord apaga; com e sem o aviso de exclusão
  invite('um', ana, { maxUses: 1 }); let dead = use('um'); I.onInviteDelete(dead); r = await I.onJoin(mk(mkUser('x5'))); assert.equal(r.by, ana.id);
  invite('um2', bia, { maxUses: 1 }); use('um2'); r = await I.onJoin(mk(mkUser('x6'))); assert.equal(r.by, bia.id);
  // convite apagado por alguém, sem uso, não dá crédito
  const del = invite('zzz', ana); invs.delete('zzz'); I.onInviteDelete(del); r = await I.onJoin(mk(mkUser('x7'))); assert.equal(r.by, null);
  // dúvida: dois convites subiram e só uma pessoa entrou
  let a0 = total(ana), b0 = total(bia); use('aaa'); use('bbb'); r = await I.onJoin(mk(mkUser('x8'))); assert.equal(r.by, null); assert.equal(total(ana) + total(bia), a0 + b0);
  I.caches.get(g.id).at -= 60_000; r = await I.onJoin(mk(mkUser('x9'))); assert.equal(r.by, null); // a sobra antiga não vai para quem entra depois
  r = await join('aaa'); assert.equal(r.by, ana.id);
  // link personalizado do servidor
  g.features.push('VANITY_URL'); g.vanityURLCode = 'guilda'; vanity = 10; await I.load(g); vanity = 11; r = await I.onJoin(mk(mkUser('x10'))); assert.ok(r.vanity && !r.by); r = await join('aaa'); assert.equal(r.by, ana.id);
  // conta nova e o próprio convite não contam
  a0 = total(ana); r = await join('aaa', 'alt', 1); assert.equal(r.fake, 'new'); assert.equal(total(ana), a0); use('aaa'); r = await I.onJoin(g.members.cache.get(ana.id)); assert.equal(r.fake, 'self'); assert.equal(total(ana), a0);
  // sair tira; voltar devolve só uma vez, mesmo por outro convite
  use('aaa'); const v = mkUser('vai'); await I.onJoin(mk(v)); assert.equal(total(ana), a0 + 1); await leave(v.id); assert.equal(total(ana), a0); assert.match(sent.at(-1).content, /vai\*\* saiu.*ana/);
  b0 = total(bia); use('bbb'); r = await I.onJoin(mk(v)); assert.ok(r.rejoin); assert.equal(total(bia), b0); assert.equal(total(ana), a0 + 1);
  // membro de antes do rastreador sai e volta: não vira convite
  const velho = mkUser('velho'); mk(velho); await leave(velho.id); use('bbb'); await I.onJoin(mk(velho)); assert.equal(total(bia), b0);
  // entrou e saiu na mesma hora
  use('bbb'); const rap = mkUser('rapido'); const p1 = I.onJoin(mk(rap)); await leave(rap.id); await p1; assert.equal(total(bia), b0); assert.equal(I.stats(g, bia.id).left, 1);
  // bots ficam fora; sem permissão não quebra
  const bot = mkUser('bot'); bot.bot = true; assert.equal(await I.onJoin(mk(bot)), null);
  denied = true; r = await join('aaa'); assert.equal(r.by, null); denied = false; await I.load(g);
  // raid: não faz uma consulta por pessoa nem dá crédito errado
  fetches = 0; a0 = total(ana); for (let i = 0; i < 60; i++) use('aaa'); await Promise.all(Array.from({ length: 60 }, (_, i) => I.onJoin(mk(mkUser(`raid${i}`))))); assert.ok(fetches <= 17, fetches); assert.ok(total(ana) <= a0 + 1); r = await join('aaa'); assert.equal(r.by, ana.id);
  // boas-vindas com quem convidou
  conf.updateMod(st, { welcomeEnabled: true, welcomeChannelId: ch.id }); src('messages').set(g, 'welcome', { content: '{username} veio por {invitername} ({source})' }); I.setLabel(g, 'aaa', 'YouTube');
  use('aaa'); let m = mk(mkUser('novata')); await events.onMemberAdd(m, I.onJoin(m)); assert.equal(sent.at(-1).content, 'novata veio por ana (YouTube)');

  // prêmios
  const prize = role('Divulgador'), staff = role('Staff', P.BanMembers), high = role('Alto', 0n, 90), managed = role('Bot', 0n, 2, true);
  for (const bad of [staff, high, managed]) assert.equal((await dono('PUT', '/invites/rewards', { rewards: [{ at: 1, roleId: bad.id }] })).status, 400);
  assert.equal((await membro('PUT', '/invites/rewards', { rewards: [] })).status, 403);
  let x = await dono('PUT', '/invites/rewards', { rewards: [{ at: total(ana) + 1, roleId: prize.id }] }); assert.equal(x.status, 200); assert.equal(x.data.given, 0);
  await join('aaa', 'mais1'); assert.ok(g.members.cache.get(ana.id).roles.cache.has(prize.id)); assert.ok(sent.some((s) => /ganhou \*\*Divulgador/.test(s.content)));
  const last = [...g.members.cache.values()].at(-1).id; await leave(last); assert.ok(g.members.cache.get(ana.id).roles.cache.has(prize.id)); // não tira sem a equipe pedir
  conf.updateMod(st, { invRemoveRoles: true }); await I.syncRewards(g, ana.id); assert.ok(!g.members.cache.get(ana.id).roles.cache.has(prize.id));
  prize.permissions = new PermissionsBitField(P.Administrator); await I.addBonus(g, ana.id, 50); assert.ok(!g.members.cache.get(ana.id).roles.cache.has(prize.id)); prize.permissions = new PermissionsBitField(0n); // cargo ganhou poder depois: não é entregue
  x = await dono('POST', '/invites/bonus', { userId: ana.id, amount: -50 }); assert.equal(x.status, 200); assert.equal((await dono('POST', '/invites/bonus', { userId: 'x', amount: 1 })).status, 400); assert.equal((await dono('POST', '/invites/bonus', { userId: ana.id, amount: 1.5 })).status, 400);

  // trazer usos antigos: repetir não soma duas vezes
  x = await dono('POST', '/invites/import', {}); const imp = I.stats(g, bia.id).imported; assert.ok(imp >= 4); await dono('POST', '/invites/import', {}); assert.equal(I.stats(g, bia.id).imported, imp);
  // nomes dos convites
  assert.equal((await dono('PUT', '/invites/label', { code: 'a/b', label: 'x' })).status, 400); x = await dono('PUT', '/invites/label', { code: 'bbb', label: 'TikTok' }); assert.equal(x.data.codes.find((c) => c.code === 'bbb').label, 'TikTok');
  x = await dono('GET', '/invites'); assert.equal(x.data.days.length, 14); assert.ok(x.data.ranking[0].total >= x.data.ranking[1].total); assert.equal(x.data.names[ana.id], 'ana'); assert.equal((await membro('GET', '/invites')).status, 403);

  // comandos
  let out; const run = (sub, o = {}, who = U.membro) => cmds.handleModCommand({ guild: g, commandName: 'invites', user: users.get(who.id), member: g.members.cache.get(who.id), channelId: ch.id, options: { getSubcommand: () => sub, getUser: (k) => o[k] || null, getString: (k) => o[k] ?? null, getInteger: (k) => o[k] ?? null }, reply: async (p) => { out = p.embeds[0].data; } });
  await run('ver', { membro: ana }); assert.match(out.title, /ana/); await run('ranking'); assert.match(out.description, /\*\*1\.\*\*/); await run('ranking', { periodo: '7' }); await run('quem', { membro: v }); assert.match(out.description, new RegExp(ana.id)); await run('lista', { membro: ana }); assert.match(out.description, /saiu/);
  const t0 = total(ana); await run('bonus', { membro: ana, quantidade: 9 }); assert.match(out.title, /Sem permissão/); assert.equal(total(ana), t0); await run('bonus', { membro: ana, quantidade: 9 }, U.dono); assert.equal(total(ana), t0 + 9);
  await run('zerar', { membro: ana }, U.dono); assert.equal(total(ana), 0);
  // depois de zerar, quem sai e volta não conta de novo
  await leave(v.id); use('aaa'); await I.onJoin(mk(v)); assert.equal(total(ana), 0);
  // registro grande vira números sem perder a conta
  const d = I.data(g); b0 = total(bia); for (let i = 0; i < I.MAX_PEOPLE; i++) d.people[`9${String(i).padStart(17, '0')}`] = { by: bia.id, code: 'bbb', at: i, ...(i % 2 ? { left: 1 } : {}) };
  const before = I.stats(g, bia.id); I.prune(d); assert.ok(Object.keys(d.people).length <= I.MAX_PEOPLE); assert.deepEqual(I.stats(g, bia.id), before);
  assert.equal((await dono('POST', '/invites/reset', {})).status, 200); assert.equal(I.ranking(g).filter((z) => z.total).length, 0);

  await storage.flush();
  server?.close?.();
  console.log('CONVITES OK: rastreio, prêmios, raid, comandos e tela');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
