'use strict';
// Ficha e painel do membro, alertas por DM, cópia entre servidores, idiomas e ajuda.
const path = require('node:path'), os = require('node:os'), fs = require('node:fs'), assert = require('node:assert'), vm = require('node:vm');
process.env.VANTIS_BOT_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'vbot-member-')); delete process.env.DATABASE_URL;
const { Collection, PermissionsBitField, PermissionFlagsBits: P } = require('discord.js');
const src = (m) => require(path.join(__dirname, '..', 'src', m));
const storage = src('storage'), L = src('licensing'), prefs = src('alertprefs'), copy = src('copy'), M = src('mod/member'), C = src('mod/cases'), conf = src('mod/config'), messages = src('messages'), lang = src('lang'), incidents = src('incidents');
const OWNER = '100000000000000009', ANA = '100000000000000001', ADM = '100000000000000002';
const client = { user: { id: '300000000000000000' }, users: { cache: new Map(), fetch: async () => { throw new Error('x'); } }, guilds: { cache: new Map() } };
const mk = (id, name, ch, ro) => {
  const g = { id, name, ownerId: OWNER, client, memberCount: 10, features: [], iconURL: () => null, channels: { cache: new Collection() }, roles: { cache: new Collection() }, members: { cache: new Collection() }, fetchOwner: async () => null };
  g.channels.fetch = async (x) => (x ? g.channels.cache.get(x) : g.channels.cache);
  g.members.fetch = async (x) => { const m = g.members.cache.get(x); if (!m) throw Object.assign(new Error('x'), { code: 10007 }); return m; };
  for (const [i, n] of ch) g.channels.cache.set(i, { id: i, name: n, type: 0, isTextBased: () => true, send: async () => ({}), permissionsFor: () => new PermissionsBitField(P.Administrator) });
  for (const [i, n] of ro) g.roles.cache.set(i, { id: i, name: n, managed: false, position: 1, editable: true });
  g.members.me = { id: client.user.id, permissions: new PermissionsBitField(P.Administrator), roles: { highest: { position: 99 } } };
  client.guilds.cache.set(id, g); return g;
};
const A = mk('200000000000000001', 'Um', [['400000000000000001', 'logs'], ['400000000000000002', 'so-aqui']], [['600000000000000001', 'Staff']]);
const B = mk('200000000000000002', 'Dois', [['400000000000000011', 'logs']], [['600000000000000011', 'staff']]);
const dm = {};
const person = (g, id, perms = 0n) => g.members.cache.set(id, { id, guild: g, displayName: 'Ana', permissions: new PermissionsBitField(perms), user: { id, username: 'ana', createdTimestamp: 1, displayAvatarURL: () => null }, joinedTimestamp: 2, roles: { cache: new Collection() }, send: async (p) => { (dm[id] ??= []).push(p); return {}; } });
person(A, ANA); person(A, ADM, P.Administrator); person(A, OWNER, P.Administrator);

(async () => {
  await storage.init();
  L.grantUser(OWNER, 30, 'x', 'monthly');
  L.grantUser(OWNER, 30, 'x', 'monthly', 'mod');
  const act = L.isActive(A, 'mod');
  const sa = storage.getGuildState(A.id), sb = storage.getGuildState(B.id);
  sa.mod = { ...conf.getMod(sa), enabled: true, logChannelId: '400000000000000002', modLogChannelId: '400000000000000001' };

  // painel do membro: nunca mostra nota nem quem puniu
  C.addCase(A, { type: 'warn', userId: ANA, userTag: 'ana', modId: ADM, reason: 'spam' });
  M.note(A, ANA, { id: ADM }, 'nota secreta');
  if (act) {
    const me = M.self(A, A.members.cache.get(ANA), ANA);
    assert.ok(me.open); assert.equal(me.cases.length, 1); assert.equal(me.warns, 1);
    const json = JSON.stringify(me); assert.ok(!json.includes('secreta')); assert.ok(!json.includes(ADM));
    sa.mod.memberPanel = false; assert.equal(M.self(A, A.members.cache.get(ANA), ANA)?.open || false, false); sa.mod.memberPanel = true;
    assert.equal(M.self(A, null, '100000000000000077'), null);
  }
  // ficha da equipe
  sa.incidents.unshift({ id: 'x1', type: 'spam', severity: 'low', at: 1, executorId: ANA });
  let f = await M.file(A, ANA);
  assert.equal(f.cases.length, 2); assert.equal(f.alerts.length, 0); assert.equal((await M.file(A, ANA, { security: true })).alerts.length, 1);
  await assert.rejects(M.file(A, '100000000000000088'), /Não encontrei/);
  assert.throws(() => M.note(A, ANA, { id: ADM }, 'x'), /2 a 500/);

  // alertas
  assert.throws(() => prefs.set(A, ADM, { level: 'tudo' }));
  assert.throws(() => prefs.set(A, ADM, { level: 'low', quiet: { from: 3, to: 3 } }));
  prefs.set(A, ADM, { level: 'high', quiet: { from: 23, to: 8 }, tz: 'UTC' });
  const p = prefs.get(A, ADM); const at = (h) => Date.UTC(2026, 0, 1, h);
  assert.ok(prefs.wants(p, 'high', at(12))); assert.ok(!prefs.wants(p, 'high', at(2))); assert.ok(prefs.wants(p, 'critical', at(2))); assert.ok(!prefs.wants(p, 'medium', at(12)));
  assert.ok(prefs.quietNow(p, at(23))); assert.ok(!prefs.quietNow(p, at(8)));
  prefs.set(A, ANA, { level: 'low' }); prefs.set(A, ADM, { level: 'high' });
  await prefs.notify(A, 'high', { content: 'x' });
  assert.equal(dm[ADM].length, 1); assert.ok(!dm[ANA]); assert.equal(prefs.get(A, ANA), null); // não é administrador
  for (let i = 0; i < 20; i++) await prefs.notify(A, 'high', { content: 'x' });
  assert.equal(dm[ADM].length, 8); await prefs.notify(A, 'critical', { content: 'x' }); assert.equal(dm[ADM].length, 9);
  prefs.set(A, OWNER, { level: 'critical' }); assert.ok(!prefs.ownerWants(A, 'high', true, false)); assert.ok(prefs.ownerWants(A, 'critical', false, false));

  // cópia
  sa.config.spamMessages = 9; sa.config.logChannelId = '400000000000000001'; sa.whitelist = { users: [ANA] };
  const wasB = JSON.stringify({ c: sb.config, m: conf.getMod(sb) }); const enabledB = sb.config.enabled;
  sa.style = { color: '#112233' };
  const out = copy.run(A, B, { id: OWNER, username: 'dono' }, { security: true, mod: true });
  assert.equal(sb.config.spamMessages, 9); assert.equal(sb.config.logChannelId, '400000000000000011'); assert.equal(sb.config.enabled, enabledB);
  assert.ok(!JSON.stringify(sb.whitelist || {}).includes(ANA)); assert.equal(conf.getMod(sb).modLogChannelId, '400000000000000011'); assert.notEqual(conf.getMod(sb).logChannelId, '400000000000000002');
  assert.ok(out.lost >= 1); assert.equal(copy.last(B).from, 'Um');
  copy.undo(B, { id: OWNER, username: 'dono' });
  assert.equal(JSON.stringify({ c: sb.config, m: conf.getMod(sb) }), wasB); assert.equal(copy.last(B), null);
  assert.throws(() => copy.run(A, A, { id: OWNER }, { mod: true })); assert.throws(() => copy.undo(B, { id: OWNER }));

  // idioma das mensagens
  for (const l of ['en', 'es']) for (const [id, s] of Object.entries(messages.CATALOG)) if (!s.optIn) assert.ok(lang.get(l, id), `${l}/${id}`);
  // as variáveis {assim} são as mesmas do português
  const vars = (o) => [...new Set(JSON.stringify(o).match(/\{[a-z]+\}/g) || [])].sort().join();
  for (const l of ['en', 'es']) for (const [id, s] of Object.entries(messages.CATALOG)) if (!s.optIn) assert.equal(vars(lang.get(l, id)), vars(s.def), `${l}/${id}`);
  messages.setStyle(A, { lang: 'en' }); assert.equal(messages.langOf(A), 'en'); messages.setStyle(A, { lang: 'xx' }); assert.equal(messages.langOf(A), 'pt');

  // ajuda e dicionário do site
  const pub = path.join(__dirname, '..', 'src', 'dashboard', 'public');
  const site = (l) => { const w = { window: {}, document: { documentElement: {} }, localStorage: { getItem: () => l }, location: {} }; vm.runInNewContext(fs.readFileSync(path.join(pub, 'i18n.js'), 'utf8'), w); return w.window.VT_I18N; };
  assert.equal(site('pt').t('Salvar'), 'Salvar'); assert.equal(site('en').t('Salvar'), 'Save'); assert.equal(site('es').t('há 5 min'), 'hace 5 min'); assert.equal(site('en').t('texto do membro'), 'texto do membro');
  const w = { window: {} }; vm.runInNewContext(fs.readFileSync(path.join(pub, 'help.js'), 'utf8'), w);
  const K = src('mod/feat'); const ids = K.all().map((x) => x.id); assert.ok(ids.length >= 30);
  for (const id of ids) assert.ok(w.window.VT_HELP[id], `sem ajuda: ${id}`);
  const raw = fs.readFileSync(path.join(pub, 'i18n.js'), 'utf8').match(/RAW = `([\s\S]*?)`;/)[1].trim().split('\n');
  for (const l of raw) assert.equal(l.split('|').length, 3, l);
  console.log(`MEMBRO, ALERTAS, CÓPIA E IDIOMAS OK (mod ${act}, ajuda ${ids.length}, textos ${raw.length})`);
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
