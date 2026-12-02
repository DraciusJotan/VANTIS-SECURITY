'use strict';
// Nota de segurança, cópia de backup entre servidores, recursos, estatísticas, cópias de segurança e status.
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');
const zlib = require('node:zlib');
const assert = require('node:assert');
const { spawnSync } = require('node:child_process');
const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'vbot-feat-'));
process.env.VANTIS_BOT_DATA_DIR = DIR; delete process.env.DATABASE_URL; delete process.env.OPENAI_API_KEY;
const { Collection, PermissionsBitField, PermissionFlagsBits: P, ChannelType } = require('discord.js');
const src = (m) => require(path.join(__dirname, '..', 'src', m));
const storage = src('storage'), L = src('licensing'), backup = src('backup'), C = src('mod/cases'), A = src('mod/appeals'), modConfig = src('mod/config'), snapshots = src('snapshots'), status = src('status');
const { score } = src('score'), { staffStats } = src('mod/stats');
const { startDashboard } = src('dashboard/server');
const DAY = 86_400_000;

const U = { bot: { id: '681164190756503582', username: 'donobot' } };
['dono', 'admin', 'membro', 'outro'].forEach((n, i) => { U[n] = { id: `10000000000000000${i}`, username: n }; });
const dms = [];
const users = new Collection(Object.values(U).map((u) => [u.id, { ...u, globalName: u.username, bot: false, displayAvatarURL: () => '', send: async (m) => dms.push([u.username, m.embeds[0].data.title]) }]));
let unbanError = null, unbans = 0;
function mk(id, name) {
  const g = { id, name, ownerId: U.dono.id, memberCount: 3, iconURL: () => null, features: [], verificationLevel: 1, channels: { cache: new Collection() }, roles: { cache: new Collection() }, members: { cache: new Collection() }, fetchOwner: async () => null };
  g.channels.fetch = async (cid) => (cid ? g.channels.cache.get(cid) || null : g.channels.cache);
  g.roles.fetch = async () => g.roles.cache;
  g.roles.everyone = { id, name: '@everyone', managed: false, position: 0, rawPosition: 0, hoist: false, mentionable: false, color: 0, permissions: new PermissionsBitField(0n) };
  g.roles.cache.set(id, g.roles.everyone);
  const add = (u, p) => g.members.cache.set(u.id, { id: u.id, guild: g, user: users.get(u.id), permissions: new PermissionsBitField(p), roles: { cache: new Collection(), highest: { position: 0 } }, timeout: async () => {} });
  add(U.dono, P.Administrator); add(U.admin, P.Administrator); add(U.membro, 0n);
  g.members.me = { id: '3', permissions: new PermissionsBitField(P.Administrator), roles: { highest: { position: 99 }, cache: new Collection() } };
  g.members.fetch = async (x) => (typeof x === 'string' ? g.members.cache.get(x) || Promise.reject(new Error('x')) : g.members.cache);
  g.members.unban = async () => { unbans++; if (unbanError) throw unbanError; };
  return g;
}
const G = mk('200000000000000001', 'Um'), H = mk('200000000000000002', 'Dois');
const client = { user: { id: '300000000000000000', displayAvatarURL: () => '' }, isReady: () => true, guilds: { cache: new Collection([[G.id, G], [H.id, H]]) }, users: { cache: users, fetch: async (id) => users.get(id) || Promise.reject(new Error('x')) } };
G.client = client; H.client = client;

const realFetch = globalThis.fetch;
globalThis.fetch = async (url, o) => {
  if (String(url).includes('/oauth2/token')) return new Response(JSON.stringify({ access_token: new URLSearchParams(o.body).get('code') }));
  const u = U[o.headers.Authorization.split(' ')[1]];
  return new Response(JSON.stringify({ id: u.id, username: u.username, global_name: u.username, avatar: null }));
};
const BASE = 'http://localhost:3996';
async function login(who) {
  const l = await realFetch(`${BASE}/login`, { redirect: 'manual' });
  const state = new URL(l.headers.get('location')).searchParams.get('state');
  const cb = await realFetch(`${BASE}/callback?code=${who}&state=${state}`, { redirect: 'manual', headers: { cookie: `vs_state=${state}` } });
  const sid = cb.headers.getSetCookie().find((c) => c.startsWith('vs_session=')).split(';')[0];
  return async (method, p, body) => {
    const r = await realFetch(`${BASE}/api${p}`, { method, headers: { cookie: sid, 'x-requested-with': 'vantis-dashboard' }, body: body ? JSON.stringify(body) : undefined });
    const buf = Buffer.from(await r.arrayBuffer());
    let data = null; try { data = JSON.parse(buf.toString()); } catch { /* arquivo */ }
    return { status: r.status, data, buf, headers: r.headers };
  };
}

(async () => {
  await storage.init();
  L.grantUser(U.dono.id, 30, 'x', 'monthly'); L.grantUser(U.dono.id, 30, 'x', 'monthly', 'mod');
  const server = startDashboard(client, { port: 3996, host: '127.0.0.1', baseUrl: BASE, clientSecret: 'x' });
  A.setHubUrl(BASE);
  await new Promise((r) => setTimeout(r, 200));
  const [dono, admin, membro, outro, bot] = await Promise.all(['dono', 'admin', 'membro', 'outro', 'bot'].map(login));
  const st = storage.getGuildState(G.id);

  // ---- nota
  let s = score(G);
  assert.equal(s.items.reduce((t, i) => t + i.points, 0), 100);
  assert.equal(s.value, 100 - 15 - 10 - 5); // falta backup, canal e cargo
  const { SPEC_BY_KEY } = src('actions');
  for (const i of s.items) for (const k of Object.keys(i.set || {})) assert.ok(SPEC_BY_KEY.has(k), k); // todo "Corrigir" usa um ajuste que existe
  Object.keys(src('config').DEFAULT_CONFIG).forEach((k) => { if (typeof st.config[k] === 'boolean') st.config[k] = false; });
  Object.assign(st.config, { executorAction: 'none', backupIntervalHours: 0 });
  assert.ok(score(G).value < 50); assert.equal(score(G).grade, 'Fraca');
  let r = await admin('PATCH', `/guilds/${G.id}/config`, { autoLockdown: true });
  assert.equal(r.status, 200); assert.equal(r.data.score.items.find((i) => i.id === 'lockdown').ok, true);
  st.config.enabled = true;
  G.roles.everyone.permissions = new PermissionsBitField(P.BanMembers); assert.equal(score(G).items.find((i) => i.id === 'everyone').ok, false);
  G.roles.everyone.permissions = new PermissionsBitField(0n);
  assert.equal((await admin('GET', `/guilds/${G.id}`)).data.score.items.length, s.items.length);

  // ---- baixar e copiar backup
  const role = { id: '400000000000000001', name: 'Equipe', managed: false, position: 1, rawPosition: 1, hexColor: '#0', hoist: false, mentionable: false, color: 0, permissions: new PermissionsBitField(P.Administrator) };
  G.roles.cache.set(role.id, role);
  const ow = (id, type) => ({ id, type, allow: new PermissionsBitField(P.ViewChannel), deny: new PermissionsBitField(0n) });
  G.channels.cache.set('5', { id: '5', name: 'geral', type: ChannelType.GuildText, rawPosition: 0, parentId: null, isThread: () => false, permissionOverwrites: { cache: new Collection([[role.id, ow(role.id, 0)], [U.membro.id, ow(U.membro.id, 1)]]) } });
  const own = await backup.createBackup(H, {});
  const b = await backup.createBackup(G, { name: 'Bom' });
  assert.equal(score(G).items.find((i) => i.id === 'backup').ok, true);
  r = await admin('GET', `/guilds/${G.id}/backups/${b.id}/download`);
  assert.match(r.headers.get('content-disposition'), /attachment/); assert.equal(r.data.channels[0].name, 'geral');
  assert.equal((await membro('GET', `/guilds/${G.id}/backups/${b.id}/download`)).status, 403);
  const imp = (call, from = G.id, id = b.id) => call('POST', `/guilds/${H.id}/backups/import`, { fromGuildId: from, backupId: id });
  assert.equal((await imp(admin)).status, 403); // só o Owner do Servidor de destino
  assert.equal((await imp(dono, H.id)).status, 400);
  assert.equal((await imp(dono, G.id, 'nada')).status, 404);
  G.members.cache.get(U.dono.id).permissions = new PermissionsBitField(0n); G.ownerId = U.outro.id;
  assert.equal((await imp(dono)).status, 403); // não administra a origem
  G.members.cache.get(U.dono.id).permissions = new PermissionsBitField(P.Administrator); G.ownerId = U.dono.id;
  r = await imp(dono); assert.equal(r.status, 200);
  const copy = await storage.loadBackup(H.id, r.data.id);
  assert.equal(copy.guildId, H.id); assert.equal(copy.channels[0].overwrites.length, 1); // permissões de pessoas não vão
  assert.equal(backup.bestBackup(H.id).id, own.id); // a cópia nunca é usada sozinha
  storage.getGuildState(H.id).incidents.unshift({ id: 'x', at: Date.now() + 1000, severity: 'critical', type: 'prune', summary: '', details: [], actions: [] });
  assert.equal(backup.bestBackup(H.id).id, own.id);
  const plan = await backup.planRestore(H, copy); // e a prévia funciona no outro servidor
  assert.deepEqual([plan.missingRoles.map((x) => x.name), plan.missingChannels.map((x) => x.name)], [['Equipe'], ['geral']]);
  assert.equal(plan.roleMap.get(G.id).id, H.id); // @everyone de um vira o @everyone do outro

  // ---- recursos
  const mod = modConfig.getMod(st);
  Object.assign(mod, { enabled: true, modLogChannelId: '9' });
  const posts = []; G.channels.cache.set('9', { id: '9', isTextBased: () => true, send: async (m) => posts.push(m.embeds[0].data.title) });
  const add = (type, userId = U.membro.id, extra = {}) => C.addCase(G, { type, userId, modId: U.admin.id, reason: 'motivo', ...extra });
  const ban = add('ban'), warn = add('warn'), kick = add('kick'), old = add('timeout', U.membro.id, { durationMs: 1 });
  old.at -= 10_000;
  const text = 'Foi um engano, eu não fiz isso de propósito.';
  const send = (call, caseId, t = text) => call('POST', '/appeals', { guildId: G.id, caseId, text: t });
  assert.equal((await membro('GET', '/appeals')).data.cases.length, 0); // desligado
  assert.equal((await send(membro, ban.id)).status, 400); assert.equal(A.linkFor(G, 'ban'), null);
  modConfig.updateMod(st, { appealsEnabled: true });
  assert.equal(A.linkFor(G, 'ban'), `${BASE}/#/recursos`); assert.equal(A.linkFor(G, 'kick'), null);
  r = await membro('GET', '/appeals');
  assert.deepEqual(r.data.cases.map((c) => c.caseId).sort(), [ban.id, warn.id].sort()); // expulsão e castigo vencido não entram
  assert.ok(!JSON.stringify(r.data).includes(U.admin.id)); // quem puniu não é revelado
  assert.equal((await outro('GET', '/appeals')).data.cases.length, 0);
  assert.equal((await send(outro, ban.id)).status, 400); // punição de outra pessoa
  for (const t of ['curto', 'x'.repeat(1001), '']) assert.equal((await send(membro, ban.id, t)).status, 400);
  assert.equal((await send(membro, kick.id)).status, 400); assert.equal((await send(membro, old.id)).status, 400);
  assert.equal((await send(membro, ban.id)).status, 200); assert.equal(posts.length, 1);
  assert.equal((await send(membro, ban.id)).status, 400); // um por punição
  const url = (id, k) => `/guilds/${G.id}/mod/appeals/${id}/${k}`;
  assert.equal((await membro('POST', url(1, 'accept'), {})).status, 403);
  // falhou no Discord: continua esperando; depois dá certo, uma vez só
  unbanError = Object.assign(new Error('500'), { code: 0 });
  assert.equal((await admin('POST', url(1, 'accept'), {})).status, 400); assert.equal(st.modAppeals[0].status, 'pending');
  unbanError = null; unbans = 0; st.modTempBans = [{ userId: U.membro.id, until: Date.now() + DAY, caseId: ban.id }];
  const two = await Promise.all([admin('POST', url(1, 'accept'), { answer: 'ok' }), dono('POST', url(1, 'accept'), {})]);
  assert.deepEqual(two.map((x) => x.status).sort(), [200, 400]); assert.equal(unbans, 1);
  assert.equal(st.modAppeals[0].status, 'accepted'); assert.equal(st.modTempBans.length, 0); assert.equal(st.modCases[0].type, 'unban');
  assert.deepEqual(dms.at(-1), ['membro', 'Seu recurso foi aceito']);
  await send(membro, warn.id);
  assert.equal((await admin('POST', url(2, 'deny'), { answer: 'não' })).status, 200); assert.equal(warn.active, true);
  r = await membro('GET', '/appeals'); assert.equal(r.data.cases.find((c) => c.caseId === warn.id).appeal.status, 'denied');
  // já desbanido à mão: aceitar não dá erro | o próprio punido não decide | aceitar warn anula | castigo
  const ban2 = add('ban', U.outro.id); await send(outro, ban2.id); unbanError = Object.assign(new Error('x'), { code: 10026 });
  assert.equal((await admin('POST', url(3, 'accept'), {})).status, 200); unbanError = null;
  const w2 = add('warn', U.admin.id); await send(admin, w2.id);
  assert.equal((await admin('POST', url(4, 'accept'), {})).status, 400);
  assert.equal((await dono('POST', url(4, 'accept'), {})).status, 200); assert.equal(w2.active, false);
  const t2 = add('timeout', U.membro.id, { durationMs: DAY }); await send(membro, t2.id);
  assert.equal((await dono('POST', url(5, 'accept'), {})).status, 200); assert.equal(st.modCases[0].type, 'untimeout');
  // limite de 3 esperando, e recurso interrompido volta a esperar
  for (let i = 0; i < 3; i++) assert.equal((await send(membro, add('warn').id)).status, 200);
  assert.equal((await send(membro, add('warn').id)).status, 400);
  st.modAppeals[0].status = 'working'; A.recover(st); assert.equal(st.modAppeals[0].status, 'pending');
  assert.equal((await admin('GET', `/guilds/${G.id}/mod`)).data.appeals[0].status, 'pending');

  // ---- estatísticas
  add('kick', U.membro.id, { auto: true }); const far = add('ban'); far.at -= 20 * DAY;
  r = await admin('GET', `/guilds/${G.id}/mod/stats?days=7`);
  const me = r.data.staff.find((m) => m.id === U.admin.id);
  assert.equal(me.username, 'admin'); assert.ok(me.overturned >= 2); assert.equal(r.data.auto, 1);
  const s30 = staffStats(st, 30).staff.find((m) => m.id === U.admin.id).total;
  assert.equal(s30, me.total + 1); assert.equal(staffStats(st, 999).days, 30);
  assert.equal(staffStats(st, 7).perDay.reduce((t, d) => t + d.manual + d.auto, 0), r.data.manual + r.data.auto);
  assert.equal((await membro('GET', `/guilds/${G.id}/mod/stats`)).status, 403);

  // ---- cópias de segurança
  for (const c of [admin, dono]) assert.equal((await c('GET', '/owner/snapshots')).status, 403);
  r = await bot('POST', '/owner/snapshots'); assert.equal(r.status, 200); assert.equal(r.data.snapshots.length, 1);
  const sid = r.data.snapshots[0].id;
  r = await bot('GET', `/owner/snapshots/${sid}`); assert.ok(JSON.parse(zlib.gunzipSync(r.buf)).states.__global__.userLicenses[U.dono.id]);
  assert.equal((await bot('GET', '/owner/snapshots/..%2f..%2fx')).status, 404);
  for (let i = 1; i <= 16; i++) await snapshots.create(Date.now() + i * 1000);
  assert.equal((await snapshots.list()).length, 14);
  assert.equal(await snapshots.daily(Date.now() + 20_000), null); // já tem a do dia
  assert.ok(await snapshots.daily(Date.now() + 2 * DAY));
  // danificada não abre
  const last = (await snapshots.list())[0];
  const f = path.join(DIR, 'snapshots', `${last.id}.json.gz`); const good = fs.readFileSync(f);
  fs.writeFileSync(f, Buffer.concat([good, Buffer.from('x')])); await assert.rejects(snapshots.open(last.id), /danificada/); fs.writeFileSync(f, good);
  // voltar uma cópia pelo comando, com o bot desligado
  for (const x of await snapshots.list()) await storage.snapshots().remove(x.id); // tira as de data futura
  await snapshots.create(); await storage.flush();
  const keep = (await snapshots.list()).find((x) => x.createdAt <= Date.now()).id;
  fs.writeFileSync(path.join(DIR, 'guilds', '__global__.json'), '{}'); // perdeu tudo
  const run = (...a) => spawnSync(process.execPath, [path.join(__dirname, '..', 'scripts', 'restore-snapshot.js'), ...a], { encoding: 'utf8', env: { ...process.env, DATABASE_URL: '' } });
  assert.match(run().stdout, new RegExp(keep));
  assert.match(run(keep).stdout, /Nada foi mudado/); assert.equal(fs.readFileSync(path.join(DIR, 'guilds', '__global__.json'), 'utf8'), '{}');
  assert.match(run(keep, '--restaurar').stdout, /Restaurado/);
  assert.ok(JSON.parse(fs.readFileSync(path.join(DIR, 'guilds', '__global__.json'), 'utf8')).userLicenses[U.dono.id]);
  assert.equal(run('snap-0000000000000').status, 1);

  // ---- status
  const z = storage.getGuildState('__status__'); const t0 = Date.now() - 10 * DAY; const MIN = 60_000;
  z.status = { since: t0, lastBeat: 0, clean: false, outages: [] };
  const n = () => z.status.outages.length;
  status.boot(t0); assert.equal(n(), 0);
  status.shutdown(t0 + MIN); status.boot(t0 + 2 * MIN); assert.equal(n(), 0); // atualização rápida
  status.shutdown(t0 + 3 * MIN); status.boot(t0 + 63 * MIN); assert.equal(n(), 1); assert.equal(z.status.outages[0].approx, false);
  status.boot(t0 + 90 * MIN); assert.equal(n(), 1); // caiu sem avisar, mas pode ter voltado logo
  status.boot(t0 + 90 * MIN + 2 * 60 * MIN); assert.equal(n(), 2); assert.equal(z.status.outages[1].approx, true);
  status.discord(false, t0 + DAY); status.discord(true, t0 + DAY + MIN); assert.equal(n(), 2); // oscilação curta
  status.discord(false, t0 + DAY); status.discord(true, t0 + DAY + 10 * MIN); assert.equal(n(), 3);
  // queda que passa da meia-noite é repartida entre os dias
  const mid = Math.floor((Date.now() - 5 * DAY) / DAY) * DAY + 3 * 3_600_000;
  z.status.outages.push({ from: mid - 30 * MIN, to: mid + 20 * MIN, kind: 'offline', approx: false });
  const rep = status.report(client);
  assert.equal(rep.days.length, 90); assert.ok(rep.days.some((d) => d.downMin === 30)); assert.ok(rep.days.some((d) => d.downMin === 20));
  assert.ok(rep.uptime > 97 && rep.uptime < 100); assert.equal(rep.days[0].known, false);
  const page = await (await realFetch(`${BASE}/status`)).text(); assert.match(page, /Bot no Discord/); assert.ok(!page.includes('undefined'));
  assert.equal((await realFetch(`${BASE}/api/status`)).status, 200);

  server.close();
  await storage.flush();
  console.log('RECURSOS NOVOS OK: nota, cópia de backup, recursos, equipe, cópias de segurança e status');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
