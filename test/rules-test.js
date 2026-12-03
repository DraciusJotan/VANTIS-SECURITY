'use strict';
// Regras montadas pela equipe, etapas de warns, histórico, cópia da configuração e sessões.
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');
const http = require('node:http');
const assert = require('node:assert');
process.env.VANTIS_BOT_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'vbot-rules-')); process.env.VANTIS_DATA_DIR = process.env.VANTIS_BOT_DATA_DIR; delete process.env.DATABASE_URL; delete process.env.OPENAI_API_KEY;
const { Collection, PermissionsBitField, PermissionFlagsBits: P, ChannelType } = require('discord.js');
const src = (m) => require(path.join(__dirname, '..', 'src', m));
const storage = src('storage'), L = src('licensing'), conf = src('mod/config'), R = src('mod/rules'), H = src('mod/history'), automod = src('mod/automod');
const { startDashboard } = src('dashboard/server');
const PORT = 3992, BASE = `http://localhost:${PORT}`, ME = '300000000000000000', DAY = 864e5;

let seq = 500000000000000000n; const nid = () => String(++seq);
const owner = { id: process.env.DEMO ? '681164190756503582' : '100000000000000000', username: 'dono', globalName: 'dono', bot: false, createdTimestamp: 1, displayAvatarURL: () => 'https://cdn.discordapp.com/embed/avatars/0.png', send: async () => {} };
const users = new Collection([[owner.id, owner]]);
const g = { id: '200000000000000001', name: 'Guilda', ownerId: owner.id, memberCount: 9, iconURL: () => null, features: [], verificationLevel: 1, channels: { cache: new Collection() }, roles: { cache: new Collection() }, members: { cache: new Collection() }, fetchOwner: async () => null, invites: { fetch: async () => new Collection() } };
const sent = [], kicked = [];
const mkCh = (name) => { const c = { id: nid(), name, type: ChannelType.GuildText, rawPosition: 0, isTextBased: () => true, permissionOverwrites: { cache: new Collection() }, send: async (m) => { sent.push({ in: c.id, m }); return { delete: async () => {} }; }, messages: { fetch: async () => new Collection(), delete: async () => {} }, bulkDelete: async () => new Collection() }; g.channels.cache.set(c.id, c); return c; };
const geral = mkCh('geral'), fotos = mkCh('fotos'), logs = mkCh('logs');
g.channels.fetch = async (id) => (id ? g.channels.cache.get(id) || null : g.channels.cache);
g.roles.fetch = async () => g.roles.cache;
g.roles.everyone = { id: g.id, name: '@everyone', managed: false, position: 0, rawPosition: 0, permissions: new PermissionsBitField(0n) };
g.roles.cache.set(g.id, g.roles.everyone);
const role = (name, perms = 0n) => { const r = { id: nid(), name, position: 2, rawPosition: 2, managed: false, hexColor: '#fff', permissions: new PermissionsBitField(perms) }; g.roles.cache.set(r.id, r); return r; };
const vip = role('Vip'), adm = role('Adm', P.Administrator);
const mkMember = (user, perms = 0n) => { const cache = new Collection(); const m = { id: user.id, guild: g, user, moderatable: true, kickable: true, bannable: true, joinedTimestamp: Date.now() - 400 * DAY, permissions: new PermissionsBitField(perms), roles: { cache, highest: { position: 0, comparePositionTo: () => -1 }, add: async (id) => cache.set(id, {}), remove: async (id) => cache.delete(id) }, timeout: async (ms) => { m.timedOut = ms; }, kick: async () => kicked.push(user.id), send: async () => {} }; g.members.cache.set(user.id, m); return m; };
mkMember(owner, P.Administrator);
g.members.me = { id: ME, permissions: new PermissionsBitField(P.Administrator), roles: { highest: { position: 50, comparePositionTo: () => 1 }, cache: new Collection() } };
g.members.fetch = async (x) => (typeof x === 'string' ? g.members.cache.get(x) || Promise.reject(new Error('x')) : g.members.cache);
const client = { user: { id: ME, displayAvatarURL: () => '' }, isReady: () => true, guilds: { cache: new Collection([[g.id, g]]) }, users: { cache: users, fetch: async (id) => users.get(id) || Promise.reject(new Error('x')) }, fetchInvite: async () => null };
g.client = client;
const person = (age = 400) => { const u = { id: nid(), username: 'membro', globalName: 'membro', bot: false, createdTimestamp: Date.now() - age * DAY, displayAvatarURL: () => 'https://cdn.discordapp.com/embed/avatars/0.png', send: async () => {} }; users.set(u.id, u); return mkMember(u); };
const msg = (m, content, o = {}) => ({ id: nid(), guild: g, client, member: m, author: m.user, channel: o.ch || geral, channelId: (o.ch || geral).id, content, createdTimestamp: Date.now(), attachments: new Collection((o.files || []).map((name, i) => [String(i), { name }])), embeds: [], stickers: new Collection(), mentions: { users: new Collection(), roles: new Collection(), everyone: false }, deleted: false, async delete() { this.deleted = true; }, ...o.extra });
const base = { name: 'R', conds: [{ type: 'words', list: ['banana'], mode: 'word' }], steps: [{ at: 1, actions: [{ type: 'delete' }] }] };
const ok = (t) => console.log(`ok ${t}`);
const bad = (raw, re) => assert.throws(() => R.create(g, { ...base, ...raw }), re);

(async () => {
  const st = storage.getGuildState(g.id);
  L.grantUser(owner.id, 30, 'x', 'monthly'); L.grantUser(owner.id, 30, 'x', 'monthly', 'mod');
  conf.updateMod(st, { enabled: true, logChannelId: logs.id, dmOnAction: false });
  const run = async (m, text, o) => { const x = msg(m, text, o); await automod.onMessage(x); return x; };

  // sem regra, nada
  assert.equal((await run(person(), 'banana')).deleted, false); ok('sem regra nada age');

  // validação
  bad({ name: '' }, /nome/); bad({ conds: [] }, /condição/); bad({ steps: [] }, /etapas/); bad({ conds: [{ type: '__proto__' }] }, /desconhecida/);
  bad({ conds: [{ type: 'words', list: [] }] }, /palavra/); bad({ conds: [{ type: 'words', list: ['*a*'], mode: 'wild' }] }, /curto/);
  bad({ steps: [{ at: 1, actions: [{ type: 'kick' }, { type: 'ban' }] }] }, /só uma/); bad({ steps: [{ at: 1, actions: [{ type: 'timeout', min: 99999 }] }] }, /40320/);
  bad({ steps: [{ at: 1, actions: [{ type: 'addRole', roleId: adm.id }] }] }, /./); bad({ channels: { mode: 'only', ids: [] } }, /pelo menos um/);
  bad({ conds: [{ type: 'links', mode: 'only', domains: ['nada disso'] }] }, /site/); assert.equal(R.list(g).length, 0); ok('regras inválidas são recusadas');

  // palavra + etapas + cargo + esquecimento
  let r = R.create(g, { ...base, steps: [{ at: 1, actions: [{ type: 'delete' }, { type: 'reply', text: 'ei {user} {times}', sec: 5 }] }, { at: 3, actions: [{ type: 'delete' }, { type: 'timeout', min: 30 }, { type: 'addRole', roleId: vip.id }] }] });
  const a = person();
  const first = await run(a, 'quero b4n4na agora');
  assert(first.deleted); assert(sent.some((s) => s.m.content === `ei <@${a.id}> 1`)); assert(!a.timedOut);
  assert.equal((await run(a, 'bananada')).deleted, false);
  await run(a, 'banana'); await run(a, 'banana'); assert.equal(a.timedOut, 30 * 6e4); assert(a.roles.cache.has(vip.id)); ok('etapas sobem com a repetição');
  const hits = st.modHits.filter((h) => h.userId === a.id); assert.equal(hits[0].ruleId, r.id);
  await automod.undoMistake(g, hits[0].id, owner); assert.equal(st.modRuleHits[r.id][a.id].length, 2); ok('"foi engano" desconta a repetição');
  st.modRuleHits[r.id][a.id] = st.modRuleHits[r.id][a.id].map((t) => t - 3 * DAY); a.timedOut = 0; await run(a, 'banana'); assert(!a.timedOut); ok('repetição antiga é esquecida');
  assert.equal((await run(g.members.cache.get(owner.id), 'banana')).deleted, false); ok('equipe não é punida');
  R.update(g, r.id, { ...base, dry: true }); const n = sent.length; const d = await run(person(), 'banana'); await new Promise((f) => setTimeout(f, 20));
  assert.equal(d.deleted, false); assert(sent.length > n); ok('modo teste só avisa');
  R.update(g, r.id, { ...base, on: false }); assert.equal((await run(person(), 'banana')).deleted, false);
  R.remove(g, r.id);

  // canal só de imagens, escopo e "não"
  r = R.create(g, { ...base, conds: [{ type: 'files', not: true, exts: ['.png'] }], channels: { mode: 'only', ids: [fotos.id] } });
  assert((await run(person(), 'oi', { ch: fotos })).deleted); assert.equal((await run(person(), '', { ch: fotos, files: ['a.PNG'] })).deleted, false); assert.equal((await run(person(), 'oi')).deleted, false);
  R.remove(g, r.id); ok('canal só de imagens');
  r = R.create(g, { ...base, roles: { mode: 'except', ids: [vip.id] } }); const v = person(); v.roles.cache.set(vip.id, {});
  assert.equal((await run(v, 'banana')).deleted, false); R.remove(g, r.id); ok('cargos de fora');

  // condições uma a uma, pelo teste do editor
  const p = (conds, text, extra) => R.preview(g, { ...base, conds: [].concat(conds) }, text, automod.tools, extra).match;
  assert(p({ type: 'words', list: ['compr* seguidores'], mode: 'wild' }, 'COMPRE já seguidores')); assert(!p({ type: 'words', list: ['a*bcd'], mode: 'wild' }, 'bcd a'));
  assert(p({ type: 'links', mode: 'except', domains: ['https://www.youtube.com/x'] }, 'https://evil.com')); assert(!p({ type: 'links', mode: 'except', domains: ['youtube.com'] }, 'https://m.youtube.com/a')); assert(p({ type: 'links', mode: 'except', domains: ['youtube.com'] }, 'https://youtube.com.evil.com'));
  assert(p({ type: 'caps', percent: 80, min: 10 }, 'GRITANDO MUITO ALTO')); assert(p({ type: 'lines', min: 3 }, 'a\nb\nc')); assert(p({ type: 'length', mode: 'max', n: 3 }, 'oi')); assert(p({ type: 'everyone' }, 'oi @everyone')); assert(p({ type: 'emoji', min: 2 }, '😀😀'));
  assert(p({ type: 'accountAge', days: 7 }, 'x', { created: Date.now() - DAY })); assert(p({ type: 'hours', from: 22, to: 6, tz: 'UTC' }, 'x', { now: Date.UTC(2026, 0, 1, 23) })); assert(!p({ type: 'hours', from: 22, to: 6, tz: 'UTC' }, 'x', { now: Date.UTC(2026, 0, 1, 12) }));
  const t0 = Date.now(); p({ type: 'words', list: ['a*a*a*a*a*a*a*b'], mode: 'wild' }, 'a'.repeat(4000)); assert(Date.now() - t0 < 200); ok('condições');
  r = R.create(g, { ...base, conds: [{ type: 'flood', count: 3, sec: 10 }] }); const f = person(); await run(f, '1'); await run(f, '2'); assert((await run(f, '3')).deleted); R.remove(g, r.id); ok('flood');

  // etapas de warns
  assert.throws(() => conf.updateMod(st, { warnSteps: [{ at: 1, kind: 'x' }] })); assert.throws(() => conf.updateMod(st, { warnSteps: [{ at: 2, kind: 'ban' }, { at: 2, kind: 'kick' }] }));
  conf.updateMod(st, { warnTimeoutAt: 3, warnBanAt: 3 }); assert.deepEqual(conf.stepsOf(conf.getMod(st)).map((s) => s.kind), ['ban']);
  conf.updateMod(st, { warnSteps: [{ at: 5, kind: 'tempban', min: 1440 }, { at: 2, kind: 'timeout', min: 15 }] }); assert.deepEqual(conf.stepsOf(conf.getMod(st)).map((s) => s.at), [2, 5]);
  const Cs = src('mod/cases'); const w = person();
  for (let i = 0; i < 2; i++) await Cs.punish(g, { kind: 'warn', member: w, user: w.user, modId: ME, reason: 'x', auto: true });
  assert.equal(w.timedOut, 15 * 6e4); ok('punição por warns em etapas livres');
  conf.updateMod(st, { warnBanAt: 9 }); assert.equal(conf.getMod(st).warnSteps, null);

  // erro no meio não deixa pela metade
  assert.throws(() => conf.updateMod(st, { smartDays: 30, smartLimit: 9999 })); assert.equal(conf.getMod(st).smartDays, 7); ok('erro não grava pela metade');

  // histórico
  const me = { id: owner.id, username: 'dono' };
  H.change(g, me, () => conf.updateMod(st, { smartDays: 30 })); let h = H.view(g)[0]; assert(h.can); H.undo(g, me, h.id); assert.equal(conf.getMod(st).smartDays, 7); assert.throws(() => H.undo(g, me, h.id)); ok('desfazer');

  // site
  const realFetch = global_fetch();
  startDashboard(client, { port: PORT, host: 'localhost', baseUrl: BASE, clientSecret: 'x' });
  await new Promise((f2) => setTimeout(f2, 300));
  global_mock(realFetch);
  if (process.env.DEMO) {
    R.create(g, { ...base, name: 'Palavras proibidas', steps: [{ at: 1, actions: [{ type: 'delete' }, { type: 'reply', text: '{user}, não pode.', sec: 8 }] }, { at: 3, actions: [{ type: 'delete' }, { type: 'timeout', min: 120 }] }] });
    R.create(g, { ...base, name: 'Canal só de imagens', dry: true, conds: [{ type: 'files', not: true, exts: ['png'] }], channels: { mode: 'only', ids: [fotos.id] } });
    H.record(g, me, 'Criou a regra Palavras proibidas', { rule: { id: 'g99', before: null } });
    const l = await realFetch(`${BASE}/login`, { redirect: 'manual' }); console.log('STATE', new URL(l.headers.get('location')).searchParams.get('state')); return;
  }
  const l = await realFetch(`${BASE}/login`, { redirect: 'manual' });
  const state = new URL(l.headers.get('location')).searchParams.get('state');
  const cb = await realFetch(`${BASE}/callback?code=dono&state=${state}`, { redirect: 'manual', headers: { cookie: `vs_state=${state}` } });
  const sid = /vs_session=([0-9a-f]+)/.exec(cb.headers.getSetCookie().join(';'))[1];
  const call = async (method, u, body) => { const x = await realFetch(`${BASE}/api/guilds/${g.id}/mod${u}`, { method, headers: { cookie: `vs_session=${sid}`, 'x-requested-with': 'vantis-dashboard', 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }); return { status: x.status, body: await x.json() }; };
  const stored = JSON.stringify(storage.getGuildState('__sessions__')); assert(!stored.includes(sid)); assert.equal(Object.keys(storage.getGuildState('__sessions__').list).length, 1);
  let x = await call('GET', '/rules'); assert.equal(x.status, 200); assert(x.body.catalog.templates.length); assert(!JSON.stringify(storage.getGuildState('__sessions__')).includes(sid)); ok('sessão guardada só como resumo');
  x = await call('POST', '/rules', base); assert.equal(x.status, 200); const id = x.body.rules[0].id;
  x = await call('POST', '/rules/test', { rule: base, text: 'banana' }); assert.equal(x.body.match, true);
  x = await call('DELETE', `/rules/${id}`); assert.equal(x.body.rules.length, 0);
  x = await call('GET', '/history'); x = await call('POST', `/history/${x.body.history[0].id}/undo`, {}); assert.equal(x.status, 200); assert.equal(R.list(g).length, 1); ok('regra apagada volta pelo histórico');
  x = await call('POST', '/rules', { ...base, name: '' }); assert.equal(x.status, 400);
  x = await call('PATCH', '', { badWords: Array.from({ length: 500 }, (_, i) => `palavra-bem-comprida-numero-${i}-para-encher`) }); assert.equal(x.status, 200); ok('lista de 500 palavras salva');
  const anon = await realFetch(`${BASE}/api/guilds/${g.id}/mod/rules`); assert.equal(anon.status, 401);
  const exp = await call('GET', '/history/export'); assert.equal(exp.status, 200); assert.equal(exp.body.rules.length, 1);
  exp.body.rules = [{ ...base, name: 'De fora', channels: { mode: 'only', ids: ['999999999999999999'] } }, { name: 'ruim' }]; exp.body.mod.logChannelId = '999999999999999999'; exp.body.mod.smartDays = 20; exp.body.mod.hackeado = 1;
  x = await call('POST', '/history/import', exp.body); assert.equal(x.status, 200, JSON.stringify(x.body)); assert.equal(x.body.off, 1); assert.equal(x.body.skipped, 1);
  const outra = R.list(g).find((q) => q.name === 'De fora'); assert.equal(outra.on, false); assert.equal(conf.getMod(st).logChannelId, logs.id); assert.equal(conf.getMod(st).smartDays, 20); assert.equal(conf.getMod(st).hackeado, undefined);
  x = await call('POST', '/history/import', { nada: 1 }); assert.equal(x.status, 400); ok('importar não amplia o alcance de nada');

  // arquivos do site
  const raw = (u, headers) => new Promise((res) => http.get(`${BASE}${u}`, { headers }, (q) => { let len = 0; let text = ''; q.on('data', (c) => { len += c.length; text += c; }); q.on('end', () => res({ status: q.statusCode, headers: q.headers, len, text })); }));
  const page = await raw('/', {}); const js = /src="(\/app\.js\?v=[0-9a-f]+)"/.exec(page.text)[1]; assert.equal(page.headers['cache-control'], 'no-cache');
  const big = await raw(js, { 'accept-encoding': 'br' }); assert.equal(big.headers['content-encoding'], 'br'); assert(/immutable/.test(big.headers['cache-control'])); assert(big.len < 80_000);
  const again = await raw('/app.js', { 'if-none-match': big.headers.etag }); assert.equal(again.status, 304); assert.equal(again.len, 0);
  const stale = await raw('/app.js?v=000000000000', {}); assert.equal(stale.headers['cache-control'], 'no-cache'); ok('arquivos com cache e compressão');
  console.log('ok tudo'); process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });

function global_fetch() { return globalThis.fetch; }
function global_mock(realFetch) {
  globalThis.fetch = async (u, o) => {
    if (String(u).includes('/oauth2/token')) return { ok: true, json: async () => ({ access_token: 't' }) };
    if (String(u).includes('/users/@me')) return { ok: true, json: async () => ({ id: owner.id, username: 'dono', global_name: 'dono', avatar: null }) };
    return realFetch(u, o);
  };
}
