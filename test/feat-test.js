'use strict';
// Funções do Mod, uma por uma, num Discord falso: entrada, limpeza, tickets, cargos, mensagens, formulários, comunidade, redes e site.
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');
const assert = require('node:assert');
process.env.VANTIS_BOT_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'vbot-feat-')); process.env.VANTIS_DATA_DIR = process.env.VANTIS_BOT_DATA_DIR; delete process.env.DATABASE_URL; delete process.env.OPENAI_API_KEY;
const { Collection, PermissionsBitField, PermissionFlagsBits: P, ChannelType, AuditLogEvent } = require('discord.js');
const src = (m) => require(path.join(__dirname, '..', 'src', m));
const storage = src('storage'), L = src('licensing'), conf = src('mod/config'), K = src('mod/feat'), H = src('mod/history'), cmds = src('mod/commands'), R = src('mod/rules'), automod = src('mod/automod'), events = src('mod/events');
const { startDashboard } = src('dashboard/server');
const PORT = 3993, BASE = `http://localhost:${PORT}`, ME = '300000000000000000', DAY = 864e5;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const ok = (t) => console.log(`ok ${t}`);

let seq = 500000000000000000n; const nid = () => String(++seq);
const users = new Collection(); const dms = [];
const mkUser = (o = {}) => { const u = { id: nid(), username: 'membro', globalName: 'membro', avatar: 'x', bot: false, createdTimestamp: Date.now() - 400 * DAY, displayAvatarURL: () => 'https://cdn.discordapp.com/embed/avatars/0.png', send: async (m) => dms.push({ to: u.id, m }), ...o }; users.set(u.id, u); return u; };
const owner = mkUser({ id: process.env.DEMO ? '681164190756503582' : '100000000000000000', username: 'dono' });
const g = { id: '200000000000000001', name: 'Guilda', ownerId: owner.id, memberCount: 9, iconURL: () => null, features: [], verificationLevel: 1, channels: { cache: new Collection() }, roles: { cache: new Collection() }, members: { cache: new Collection() }, emojis: { cache: new Collection() }, fetchOwner: async () => null, invites: { fetch: async () => new Collection() }, bans: { fetch: async () => ({}) } };
const sent = [];
function mkMsg(c, m, author) {
  const x = { id: nid(), guild: g, client, channel: c, channelId: c.id, author: author || { id: ME, bot: true, username: 'VANTIS' }, content: m.content || '', payload: m, embeds: m.embeds || [], components: m.components || [], attachments: new Collection(), stickers: new Collection(), mentions: { users: new Collection(), roles: new Collection(), members: new Collection() }, createdTimestamp: Date.now(), reacted: [], url: 'https://discord.com/x', pinned: false };
  x.edit = async (p) => { Object.assign(x.payload, p); if (p.components) x.components = p.components; x.edits = (x.edits || 0) + 1; return x; }; x.delete = async () => { c.store.delete(x.id); x.deleted = true; }; x.react = async (e) => x.reacted.push(e); x.reply = async (p) => c.send(p); x.startThread = async () => {};
  c.store.set(x.id, x); return x;
}
const mkCh = (name, type = ChannelType.GuildText) => {
  const c = { id: nid(), name, type, rawPosition: 0, guild: g, store: new Collection(), isTextBased: () => type === ChannelType.GuildText, permissionsFor: () => new PermissionsBitField(P.Administrator), permissionsIn: () => new PermissionsBitField(P.Administrator),
    permissionOverwrites: { cache: new Collection(), edits: [], edit: async (id, o) => c.permissionOverwrites.edits.push([id, o]), delete: async (id) => c.permissionOverwrites.edits.push([id, null]) },
    send: async (m) => { const x = mkMsg(c, m); sent.push({ in: c.id, m, x }); c.lastMessageId = x.id; return x; },
    messages: { fetch: async (q) => (typeof q === 'string' ? c.store.get(q) || Promise.reject(new Error('x')) : new Collection([...c.store].reverse())), delete: async (id) => c.store.delete(id.id || id) },
    bulkDelete: async (l) => { const ids = [...(l.values ? l.values() : l)].map((x) => x.id || x); ids.forEach((i) => c.store.delete(i)); return { size: ids.length }; },
    setParent: async (p) => { c.parentId = p; }, setName: async (n) => { c.name = n; }, delete: async () => { c.gone = true; g.channels.cache.delete(c.id); }, threads: { create: async (o) => { const t = mkCh(o.name); t.members = { add: async () => {}, remove: async () => {} }; return t; } } };
  g.channels.cache.set(c.id, c); return c;
};
g.channels.fetch = async (id) => (id ? g.channels.cache.get(id) || null : g.channels.cache);
g.channels.create = async (o) => { const c = mkCh(o.name, o.type); c.opts = o; c.parentId = o.parent; return c; };
g.roles.fetch = async () => g.roles.cache;
g.roles.everyone = { id: g.id, name: '@everyone', managed: false, position: 0, rawPosition: 0, permissions: new PermissionsBitField(0n) }; g.roles.cache.set(g.id, g.roles.everyone);
const role = (name, perms = 0n) => { const r = { id: nid(), name, position: 2, rawPosition: 2, managed: false, hexColor: '#fff', permissions: new PermissionsBitField(perms), members: new Collection() }; g.roles.cache.set(r.id, r); return r; };
const vip = role('Vip'), azul = role('Azul'), staff = role('Equipe'), adm = role('Adm', P.Administrator);
const kicked = [], banned = [];
const mkMember = (user, perms = 0n, ...roles) => { const cache = new Collection(roles.map((r) => [r.id, r])); const m = { id: user.id, guild: g, user, displayName: user.username, nickname: null, manageable: true, moderatable: true, kickable: true, bannable: true, joinedTimestamp: Date.now() - 400 * DAY, permissions: new PermissionsBitField(perms), roles: { cache, highest: { position: 1, comparePositionTo: () => -1 }, add: async (x) => [].concat(x).forEach((i) => cache.set(i, g.roles.cache.get(i))), remove: async (x) => cache.delete(x) }, timeout: async (ms) => { m.timedOut = ms; }, kick: async () => kicked.push(user.id), send: async (x) => dms.push({ to: user.id, m: x }), setNickname: async (n) => { m.nickname = n; } }; g.members.cache.set(user.id, m); return m; };
g.members.me = { id: ME, permissions: new PermissionsBitField(P.Administrator), permissionsIn: () => new PermissionsBitField(P.Administrator), roles: { highest: { position: 50, comparePositionTo: () => 1 }, cache: new Collection() } };
g.members.fetch = async (x) => (typeof x === 'string' ? g.members.cache.get(x) || Promise.reject(new Error('x')) : g.members.cache);
g.members.ban = async (id) => banned.push(id); g.members.unban = async () => {};
const client = { user: { id: ME, displayAvatarURL: () => '' }, isReady: () => true, guilds: { cache: new Collection([[g.id, g]]) }, users: { cache: users, fetch: async (id) => users.get(id) || Promise.reject(new Error('x')) }, fetchInvite: async () => null };
g.client = client;
const geral = mkCh('geral'), outro = mkCh('outro'), logs = mkCh('logs'), mural = mkCh('mural'), voz = mkCh('voz', ChannelType.GuildVoice), cat = mkCh('cat', ChannelType.GuildCategory);
const person = (o, ...roles) => mkMember(mkUser(o), 0n, ...roles);
mkMember(owner, P.Administrator);
const say = async (m, content, ch = geral, extra = {}) => { const x = Object.assign(mkMsg(ch, { content }, m.user), { member: m }, extra); await K.emit('anyMessage', g, x); await K.emit('message', g, x); return x; };
const inter = (m, o = {}) => { const i = { guild: g, user: m.user, member: m, channel: o.channel || geral, channelId: (o.channel || geral).id, client, replied: false, deferred: false, out: [], memberPermissions: m.permissions, ...o }; const put = (k) => async (p) => { i.replied = true; i.out.push({ k, p }); return mkMsg(i.channel, typeof p === 'string' ? { content: p } : p || {}); }; i.reply = put('reply'); i.editReply = put('edit'); i.update = put('update'); i.showModal = put('modal'); i.deferReply = async () => { i.deferred = true; }; i.deferUpdate = async () => { i.deferred = true; }; i.text = () => JSON.stringify(i.out.map((x) => x.p)); return i; };
const opts = (o, sub) => ({ getSubcommand: () => sub, getString: (k) => o[k] ?? null, getInteger: (k) => o[k] ?? null, getBoolean: (k) => o[k] ?? null, getUser: (k) => o[k]?.user || null, getMember: (k) => o[k] || null, getRole: (k) => o[k] || null, getChannel: (k) => o[k] || null, getFocused: () => o.q || '' });
const cmd = async (m, name, o = {}, sub = null, channel) => { const i = inter(m, { commandName: name, options: opts(o, sub), ...(channel ? { channel } : {}) }); await cmds.handleModCommand(i); return i; };
const press = async (m, customId, o = {}) => { const i = inter(m, { customId, ...o }); await K.component(i); return i; };
const me = { id: owner.id, username: 'dono' };
const on = async (id, cfg = {}) => { await K.setCfg(g, id, cfg, me); await K.setOn(g, id, true, me); };

(async () => {
  const st = storage.getGuildState(g.id);
  L.grantUser(owner.id, 30, 'x', 'monthly'); L.grantUser(owner.id, 30, 'x', 'monthly', 'mod');
  conf.updateMod(st, { enabled: true, logChannelId: logs.id, logMessages: true });
  const ana = person({ username: 'ana' }), bia = person({ username: 'bia' });

  // nada liga sozinho
  assert(K.all().every((d) => !K.active(g, d.id))); assert.equal(K.commandsFor(g).length, 0);
  await assert.rejects(K.setOn(g, 'registros', true, me), /Canal principal/); ok('tudo nasce desligado e pede o que falta');
  await assert.rejects(K.saveItem(g, 'cargos', null, { name: 'x', channel: geral.id, options: [{ role: adm.id }] }, me), /permissões/); ok('cargo de staff não entra em painel');

  // registros
  await on('registros', { channel: logs.id, events: ['msgDelete', 'ban', 'roleAdd', 'vJoin'], others: [{ event: 'ban', channel: outro.id }], ignoredChannels: [mural.id] });
  const del = mkMsg(geral, { content: 'segredo' }, ana.user); del.member = ana;
  await K.emit('messageDelete', g, del); await events.onMessageDelete(del); await K.emit('messageDelete', g, Object.assign(mkMsg(mural, { content: 'x' }, ana.user), { member: ana }));
  await K.emit('audit', g, { action: AuditLogEvent.MemberBanAdd, targetId: bia.id, target: bia.user, executorId: owner.id, reason: 'teste', changes: [] });
  await K.emit('audit', g, { action: AuditLogEvent.MemberRoleUpdate, targetId: bia.id, target: bia.user, executorId: owner.id, changes: [{ key: '$add', new: [{ id: vip.id }] }] });
  await wait(1400);
  const inLogs = sent.filter((s) => s.in === logs.id); assert.equal(inLogs.length, 1); assert.equal(inLogs[0].m.embeds.length, 2); assert(sent.some((s) => s.in === outro.id && JSON.stringify(s.m.embeds).includes('teste'))); ok('registros: canal próprio, ignorados, sem repetir e agrupados');

  // bloqueio de entrada
  await on('bloqueio', { log: logs.id });
  await K.saveItem(g, 'bloqueio', null, { name: 'Nova', kind: 'age', hours: 24, action: 'kick' }, me);
  await K.saveItem(g, 'bloqueio', null, { name: 'Nome', kind: 'name', words: ['vend* nitro'], action: 'ban' }, me);
  await assert.rejects(K.saveItem(g, 'bloqueio', null, { name: 'x', kind: 'name', words: ['*a*'], action: 'ban' }, me), /curto/);
  const nova = person({ createdTimestamp: Date.now() - 36e5 }), golpe = person({ username: 'vendo nitro' });
  assert.equal(await K.emit('memberAdd', g, nova), true); assert(kicked.includes(nova.id)); await K.emit('memberAdd', g, golpe); assert(banned.includes(golpe.id)); assert.equal(await K.emit('memberAdd', g, person()), false); ok('bloqueio de entrada');

  // cargos automáticos, com prazo e que voltam
  await on('autocargos', { waitScreen: false }); await K.saveItem(g, 'autocargos', null, { name: 'Já', role: vip.id }, me); await K.saveItem(g, 'autocargos', null, { name: 'Depois', role: azul.id, min: 10 }, me);
  const c1 = person(); await K.emit('memberAdd', g, c1); assert(c1.roles.cache.has(vip.id) && !c1.roles.cache.has(azul.id)); await K.tick(g, Date.now() + 11 * 6e4); assert(c1.roles.cache.has(azul.id)); ok('cargo na entrada e com atraso');
  await on('cargostemp', { persist: [vip.id] });
  let i = await cmd(g.members.cache.get(owner.id), 'temprole', { membro: ana, cargo: azul, tempo: '1h' }); assert(ana.roles.cache.has(azul.id), i.text()); await K.tick(g, Date.now() + 2 * 36e5); assert(!ana.roles.cache.has(azul.id));
  i = await cmd(g.members.cache.get(owner.id), 'temprole', { membro: ana, cargo: adm, tempo: '1h' }); assert(!ana.roles.cache.has(adm.id));
  bia.roles.cache.set(vip.id, vip); await K.emit('memberRemove', g, bia); bia.roles.cache.clear(); await K.emit('memberAdd', g, bia); assert(bia.roles.cache.has(vip.id)); ok('cargo com prazo e cargo que volta');

  // limpeza
  await on('autodelete'); await K.saveItem(g, 'autodelete', null, { name: 'Só link', channel: outro.id, filters: [{ type: 'nolinks' }] }, me);
  const a1 = await say(ana, 'oi', outro), a2 = await say(ana, 'https://x.com', outro); await wait(1000); assert(!outro.store.has(a1.id) && outro.store.has(a2.id)); ok('apagar sozinho');
  await on('limpeza'); const lim = await K.saveItem(g, 'limpeza', null, { name: 'L', channel: outro.id, hours: 1, filters: [{ type: 'links' }] }, me); await K.tick(g, Date.now() + 2 * 36e5); assert(!outro.store.has(a2.id)); await K.removeItem(g, 'limpeza', lim.id, me); ok('limpeza agendada');
  await on('lento'); await K.saveItem(g, 'lento', null, { name: 'x', channel: outro.id, sec: 60 }, me); await say(bia, 'https://a.com', outro); const s2 = await say(bia, 'https://b.com', outro); assert(s2.deleted); ok('modo lento');
  geral.permissionOverwrites.cache.set(g.id, { deny: new PermissionsBitField(P.SendMessages), allow: new PermissionsBitField(0n) });
  await on('fechar', { channels: [geral.id, outro.id] }); await K.featAction(g, 'fechar', 'close', me); await K.featAction(g, 'fechar', 'open', me);
  assert.equal(geral.permissionOverwrites.edits.at(-1)[1].SendMessages, false); assert.equal(outro.permissionOverwrites.edits.at(-1)[1].SendMessages, null); ok('fechar e abrir devolve cada canal como era');

  // atendimento
  await on('tickets', { log: logs.id });
  const tk = await K.saveItem(g, 'tickets', null, { name: 'Suporte', channel: geral.id, staff: [staff.id], catOpen: cat.id, askSubject: true, nameTpl: 'sup-{ticketnumber}-{username}' }, me);
  await K.itemAction(g, 'tickets', tk.id, 'publish', me); assert(K.ctx(g, 'tickets').items[0].msgId);
  i = await press(ana, `vm|tickets|open|${tk.id}`); assert.equal(i.out[0].k, 'modal');
  i = await press(ana, `vm|tickets|form|${tk.id}|`, { fields: { getTextInputValue: () => 'Ajuda' } });
  let tch = g.channels.cache.find((c) => c.name === 'sup-0001-ana'); assert(tch, i.text()); assert.equal(tch.parentId, cat.id); assert(tch.opts.permissionOverwrites.some((x) => x.id === g.id && x.deny.includes(P.ViewChannel)) && tch.opts.permissionOverwrites.some((x) => x.id === staff.id));
  i = await press(ana, `vm|tickets|open|${tk.id}`); assert(i.text().includes('já tem'));
  i = await press(bia, 'vm|tickets|close', { channel: tch }); assert(i.text().includes('Só a equipe'));
  const ze = person({}, staff); await press(ze, 'vm|tickets|claim', { channel: tch });
  await press(ze, 'vm|tickets|end|close', { channel: tch, fields: { getTextInputValue: () => 'ok' } });
  assert(sent.some((s) => s.in === logs.id && s.m.files?.length)); assert.equal((await K.panel(g, 'tickets')).open.length, 0); ok('atendimento: abrir, limite, só a equipe, transcrição');

  // painéis de cargos
  const p1 = await (async () => { await on('cargos'); return K.saveItem(g, 'cargos', null, { name: 'Cores', channel: geral.id, kind: 'buttons', single: true, options: [{ role: vip.id }, { role: azul.id }] }, me); })();
  await K.itemAction(g, 'cargos', p1.id, 'publish', me);
  const d1 = person(); await press(d1, `vm|cargos|b|${p1.id}|${vip.id}`); await press(d1, `vm|cargos|b|${p1.id}|${azul.id}`); assert(!d1.roles.cache.has(vip.id) && d1.roles.cache.has(azul.id));
  await press(d1, `vm|cargos|b|${p1.id}|${staff.id}`); assert(!d1.roles.cache.has(staff.id));
  const p2 = await K.saveItem(g, 'cargos', null, { name: 'Menu', channel: geral.id, kind: 'menu', options: [{ role: vip.id }, { role: azul.id }] }, me); await press(d1, `vm|cargos|m|${p2.id}`, { values: ['0'] }); assert(d1.roles.cache.has(vip.id) && !d1.roles.cache.has(azul.id));
  const p3 = await K.saveItem(g, 'cargos', null, { name: 'Reação', channel: geral.id, kind: 'reactions', options: [{ role: azul.id, emoji: '⭐' }] }, me); await K.itemAction(g, 'cargos', p3.id, 'publish', me);
  const rm = geral.store.get(K.ctx(g, 'cargos').items.find((x) => x.id === p3.id).msgId); const react = { message: rm, emoji: { name: '⭐' }, users: { remove: async () => {} } };
  await K.emit('reactionAdd', g, react, d1.user); assert(d1.roles.cache.has(azul.id)); await K.emit('reactionRemove', g, react, d1.user); assert(!d1.roles.cache.has(azul.id)); ok('cargos por botão, menu e reação');
  await on('ranks', { one: true }); await K.saveItem(g, 'ranks', null, { name: 'Vip', role: vip.id }, me); const d2 = person(); await cmd(d2, 'rank', { cargo: 'vip' }); assert(d2.roles.cache.has(vip.id)); ok('/rank');

  // mensagens, programadas
  await on('mensagens'); const mm = await K.saveItem(g, 'mensagens', null, { name: 'Regras', channel: geral.id, body: { title: 'Regras', fields: [{ name: 'A', value: 'B' }] }, links: [{ label: 'Site', url: 'https://x.com' }] }, me);
  await K.itemAction(g, 'mensagens', mm.id, 'publish', me); const before = sent.length; await K.itemAction(g, 'mensagens', mm.id, 'publish', me); assert.equal(sent.length, before); assert.equal(sent.at(-1).m.embeds[0].data.fields[0].name, 'A'); ok('criador de mensagens publica e atualiza');
  await on('programadas'); const pg = await K.saveItem(g, 'programadas', null, { name: 'P', channel: outro.id, mode: 'repeat', min: 10, body: { content: 'bom dia' } }, me);
  const cnt = () => sent.filter((s) => s.m.content === 'bom dia').length; await K.tick(g, Date.now() + 11 * 6e4); assert.equal(cnt(), 1); await K.tick(g, Date.now() + 12 * 6e4); assert.equal(cnt(), 1); await K.tick(g, Date.now() + 21 * 6e4); assert.equal(cnt(), 2); await K.removeItem(g, 'programadas', pg.id, me); ok('mensagens programadas');

  // formulários
  await on('forms'); const fm = await K.saveItem(g, 'forms', null, { name: 'Equipe', channel: geral.id, to: logs.id, once: true, managers: [staff.id], okGive: [vip.id], questions: [{ label: 'Turno', kind: 'one', options: ['Manhã', 'Noite'] }, { label: 'Por quê', kind: 'long' }] }, me);
  const e1 = person(); i = await press(e1, `vm|forms|start|${fm.id}`); assert(i.text().includes('Turno')); i = await press(e1, `vm|forms|opt|${fm.id}|0`, { values: ['1'] }); assert.equal(i.out[0].k, 'modal'); i = await press(e1, `vm|forms|text|${fm.id}`, { fields: { getTextInputValue: () => 'quero' } }); assert(i.text().includes('enviada'));
  const sub = (await K.panel(g, 'forms')).subs[0]; assert.deepEqual(sub.answers, [['Turno', 'Noite'], ['Por quê', 'quero']]);
  i = await press(e1, `vm|forms|start|${fm.id}`); assert(i.text().includes('já respondeu'));
  i = await press(bia, `vm|forms|ok|${sub.id}`); assert(!e1.roles.cache.has(vip.id)); await press(ze, `vm|forms|ok|${sub.id}`); assert(e1.roles.cache.has(vip.id)); i = await press(ze, `vm|forms|no|${sub.id}`); assert(i.text().includes('Já foi')); ok('formulários');

  // enquete
  await on('enquetes'); i = await cmd(owner && g.members.cache.get(owner.id), 'poll', { pergunta: 'Qual?', opcoes: 'A|B' }, 'criar'); assert(i.text().includes('Qual?'), i.text()); await press(ana, 'vm|enquetes|v|p1|1'); i = await press(bia, 'vm|enquetes|v|p1|1'); assert(i.text().includes('100% (2)')); i = await cmd(bia, 'poll', { pergunta: 'x', opcoes: 'A|B' }, 'criar'); assert(i.text().includes('Sem permissão')); ok('enquetes');

  // comandos próprios e textos
  await on('proprios'); await K.saveItem(g, 'proprios', null, { name: 'oi', body: { content: 'Olá {1}, {user} @everyone' }, cooldown: 0, args: 1 }, me);
  await say(ana, '!oi mundo'); let last = sent.at(-1).m; assert(last.content.includes('Olá mundo')); assert(!last.allowedMentions.parse); await say(ana, '!oi'); assert(sent.at(-1).m.content.includes('Faltou')); ok('comandos próprios sem marcar todo mundo');
  await on('tags'); await K.saveItem(g, 'tags', null, { name: 'ajuda', body: { content: 'Veja o canal' } }, me); i = await cmd(ana, 'tag', { nome: 'ajuda' }); assert(i.text().includes('Veja o canal')); ok('textos prontos');
  await on('reacoes'); await K.saveItem(g, 'reacoes', null, { name: 'r', emojis: ['⭐'], words: ['legal'] }, me); const r1 = await say(ana, 'que legal'); assert.equal(r1.reacted.length, 1); ok('reações automáticas');
  await on('voztexto'); await K.saveItem(g, 'voztexto', null, { name: 'v', voice: voz.id, text: mural.id }, me); await K.emit('voice', g, { channelId: null }, { channelId: voz.id, id: ana.id, member: ana, guild: g }); assert.equal(mural.permissionOverwrites.edits.at(-1)[0], ana.id); ok('texto ligado à voz');

  // níveis e pontos
  await on('niveis', { min: 100, maxXp: 100, cooldown: 0 }); await K.saveItem(g, 'niveis', null, { level: 1, role: azul.id }, me);
  const f1 = person({ username: 'falador' }); await say(f1, 'oi'); assert(f1.roles.cache.has(azul.id)); assert(sent.some((s) => /nível \*\*1\*\*/.test(s.m.content || ''))); i = await cmd(f1, 'level'); assert(i.text().includes('Nível')); i = await cmd(g.members.cache.get(owner.id), 'xp', { acao: 'reset', membro: f1 }); assert(!f1.roles.cache.has(azul.id)); ok('níveis');
  await on('pontos', { rewards: [{ at: 5, role: azul.id }] }); await K.saveItem(g, 'pontos', null, { name: 'obg', words: ['obrigado'], points: 5, cooldown: 0 }, me); await say(f1, 'muito obrigado'); assert(f1.roles.cache.has(azul.id)); i = await cmd(f1, 'points', { membro: f1, quanto: 5 }, 'dar'); assert(i.text().includes('Sem permissão')); ok('pontos');

  // sorteio
  await on('sorteios'); const sg = await K.saveItem(g, 'sorteios', null, { name: 'S', prize: 'Nitro', channel: geral.id, winners: 1, min: 60, need: [vip.id] }, me); await K.itemAction(g, 'sorteios', sg.id, 'start', me);
  i = await press(f1, `vm|sorteios|join|${sg.id}`); assert(i.text().includes('cargo')); const w1 = person({}, vip), w2 = person({}, vip); await press(w1, `vm|sorteios|join|${sg.id}`); await press(w2, `vm|sorteios|join|${sg.id}`); await K.tick(g, Date.now() + 2 * 36e5);
  let run = (await K.panel(g, 'sorteios')).run[sg.id]; assert(run.ended); assert.equal(run.winners.length, 1); await K.itemAction(g, 'sorteios', sg.id, 'reroll', me); run = (await K.panel(g, 'sorteios')).run[sg.id]; assert.equal(new Set(run.winners).size, 2); await assert.rejects(K.itemAction(g, 'sorteios', sg.id, 'reroll', me), /ninguém/i); ok('sorteios');

  // mural
  await on('mural', { channel: mural.id, count: 2 }); const st1 = mkMsg(geral, { content: 'top' }, ana.user); const star = (n) => ({ message: st1, emoji: { name: '⭐' }, count: n, users: { fetch: async () => new Collection([[ana.id, ana.user], [bia.id, bia.user], [f1.id, f1.user]].slice(0, n)) } });
  const nm = () => sent.filter((s) => s.in === mural.id && s.m.embeds).length; await K.emit('reactionAdd', g, star(2), bia.user); assert.equal(nm(), 0); await K.emit('reactionAdd', g, star(3), f1.user); await K.emit('reactionAdd', g, star(3), f1.user); assert.equal(nm(), 1); ok('mural não conta o próprio autor nem repete');

  // avisos, lembretes, ausência
  await on('avisos'); await cmd(bia, 'highlight', { palavra: 'Futebol' }, 'adicionar'); const n0 = dms.length; await say(ana, 'alguém joga futebol?'); await say(ana, 'futebol de novo'); assert.equal(dms.length, n0 + 1); ok('avisos de palavras');
  await on('lembretes'); await cmd(bia, 'remind', { tempo: '1h', texto: 'água' }, 'criar'); await K.tick(g, Date.now() + 2 * 36e5); assert(JSON.stringify(dms.at(-1)).includes('água')); ok('lembretes');
  await on('ausente'); await cmd(bia, 'afk', { motivo: 'almoço' }); await say(ana, 'oi', geral, { mentions: { users: new Collection([[bia.id, bia.user]]), roles: new Collection(), members: new Collection() } }); assert(sent.at(-1).m.content.includes('almoço')); ok('ausência');

  // estatísticas
  await on('estatisticas'); await say(ana, 'um'); await say(bia, 'dois'); await say(ana, 'três'); const rep = await K.panel(g, 'estatisticas', { days: '7' }); assert.equal(rep.totals.msgs, 3); assert.equal(rep.rows.at(-1).chat, 2); assert.equal(rep.rows.length, 7); assert(!JSON.stringify(storage.getGuildState(`fdat-${g.id}`).data.estatisticas).includes('três')); ok('estatísticas sem texto das mensagens');

  // redes
  const realFetch = globalThis.fetch; let feed = ['a']; const yt = () => `<feed>${feed.map((x) => `<entry><yt:videoId>${x}</yt:videoId><title>Vídeo ${x} &amp; cia</title><link rel="alternate" href="https://youtu.be/${x}"/><author><name>Canal</name></author></entry>`).join('')}</feed>`;
  const urls = []; globalThis.fetch = async (u) => { urls.push(String(u)); return { ok: true, text: async () => yt(), json: async () => ({}) }; };
  await on('youtube'); await assert.rejects(K.saveItem(g, 'youtube', null, { name: 'http://127.0.0.1/', channel: geral.id }, me), /YouTube/);
  await K.saveItem(g, 'youtube', null, { name: 'UCaaaaaaaaaaaaaaaaaaaaaa', channel: geral.id }, me); const ytN = () => sent.filter((s) => /Vídeo/.test(s.m.content || '')).length;
  await K.tick(g); assert.equal(ytN(), 0); feed = ['b', 'a']; await K.tick(g, Date.now() + 11 * 6e4); assert.equal(ytN(), 1); assert(sent.at(-1).m.content.includes('Vídeo b & cia')); await K.tick(g, Date.now() + 22 * 6e4); assert.equal(ytN(), 1);
  assert(urls.every((u) => u.startsWith('https://www.youtube.com/'))); const S = src('mod/feat/social'); assert.equal(S.refOf('reddit', 'https://www.reddit.com/r/brasil/').ref, 'brasil'); assert.throws(() => S.refOf('reddit', '../../x?y')); globalThis.fetch = realFetch; ok('redes: só novidades e só endereços fixos');

  // mais comandos e controle de comandos
  await on('modextra'); i = await cmd(ana, 'membercount'); assert(i.text().includes('9 membros')); await K.saveItem(g, 'comandos', null, { command: '/membercount', roles: [staff.id] }, me); i = await cmd(ana, 'membercount'); assert(i.text().includes('não pode')); i = await cmd(ze, 'membercount'); assert(i.text().includes('9 membros'));
  const it = K.ctx(g, 'comandos').items[0]; await K.toggleItem(g, 'comandos', it.id, false, me); assert(K.commandOff(g, 'membercount')); i = await cmd(ze, 'membercount'); assert(i.text().includes('desligado')); await K.setOn(g, 'modextra', false, me); i = await cmd(ana, 'modstats'); assert(i.text().includes('Função desligada')); ok('controle de comandos');

  // condições novas das regras
  const p = (c, text, extra) => R.preview(g, { name: 'R', conds: [c], steps: [{ at: 1, actions: [{ type: 'delete' }] }] }, text, automod.tools, extra).match;
  assert(p({ type: 'masked' }, 'veja [discord](https://evil.com)')); assert(!p({ type: 'masked' }, 'https://a.com')); assert(p({ type: 'spoiler', min: 2 }, '||a|| ||b||')); assert(p({ type: 'duplicate', count: 5 }, 'spam spam spam spam spam')); assert(!p({ type: 'duplicate', count: 5 }, 'uma frase bem normal de alguém')); const t0 = Date.now(); p({ type: 'duplicate', count: 100 }, 'ab'.repeat(2000)); assert(Date.now() - t0 < 300); ok('condições novas');

  // histórico, cópia e pausa
  const h = H.view(g).find((x) => x.can && /modextra|Mais comandos/.test(x.what)); H.undo(g, me, h.id); assert(K.active(g, 'modextra')); ok('histórico desfaz função');
  const exp = H.exportAll(g); exp.features.tickets.items[0].channel = '999999999999999999'; const n1 = K.ctx(g, 'tickets').items.length, nb = K.ctx(g, 'bloqueio').items.length; H.importAll(g, me, exp); H.importAll(g, me, exp); assert.equal(K.ctx(g, 'bloqueio').items.length, nb); assert(!K.active(g, 'tickets')); assert.equal(K.ctx(g, 'tickets').items.length, n1); ok('cópia entra desligada');
  await K.setOn(g, 'niveis', true, me); conf.updateMod(st, { enabled: false }); assert(!K.active(g, 'niveis')); conf.updateMod(st, { enabled: true }); ok('pausa para tudo');

  // whitelist: nada acontece com quem está nela
  const A = src('actions'), WL = src('whitelist'), C = src('mod/cases');
  const livre = person({ username: 'livre' }), robo = person({ username: 'robo', bot: true });
  A.setTrusted(g, livre.id, true); A.setTrusted(g, robo.id, true);
  for (const kind of ['ban', 'tempban', 'kick', 'timeout', 'warn']) await assert.rejects(C.punish(g, { kind, member: livre, user: livre.user, modId: owner.id, reason: 'x', durationMs: 6e4 }), /whitelist/);
  assert(!banned.includes(livre.id) && !kicked.includes(livre.id) && !livre.timedOut && !C.cases(st).some((c) => c.userId === livre.id));
  for (const id of ['lento', 'autodelete', 'bloqueio']) await K.setOn(g, id, true, me).catch(() => {});
  for (const id of ['lento', 'autodelete', 'bloqueio']) for (const x of K.ctx(g, id).items) await K.toggleItem(g, id, x.id, true, me);
  const l1 = await say(livre, 'oi', outro), l2 = await say(livre, 'oi', outro), l3 = await say(robo, 'oi', outro); await wait(1200); assert([l1, l2, l3].every((x) => outro.store.has(x.id)));
  const novo = person({ username: 'vendo nitro' }); A.setTrusted(g, novo.id, true); const nb2 = banned.length; assert.equal(await K.emit('memberAdd', g, novo), false); assert.equal(banned.length, nb2);
  conf.updateMod(st, { automodEnabled: true, amInvites: true, minAccountAgeDays: 30 }); const jovem = person({ createdTimestamp: Date.now() }); A.setTrusted(g, jovem.id, true); await events.onMemberAdd(jovem); assert(!kicked.includes(jovem.id));
  const am = mkMsg(geral, { content: 'https://discord.gg/abcdefg' }, livre.user); am.member = livre; await automod.onMessage(am); assert(!am.deleted);
  conf.updateMod(st, { automodEnabled: false, minAccountAgeDays: 0 });
  i = await cmd(g.members.cache.get(owner.id), 'ban', { membro: livre }); assert(!banned.includes(livre.id));
  assert.equal((await WL.list(g, client, { type: 'bots' })).rows[0].id, robo.id); const pp = await WL.list(g, client, { type: 'people' }); assert(pp.rows.every((x) => !x.bot) && pp.rows[0].listed); assert.equal((await WL.list(g, client, { q: 'LIVRE' })).total, 1);
  const fora = mkUser({ username: 'forabot', bot: true }); assert.equal((await WL.list(g, client, { type: 'bots', q: fora.id })).rows[0].inServer, false); assert(!(await WL.list(g, client, { type: 'bots' })).rows.some((x) => x.id === fora.id));
  A.setTrusted(g, livre.id, false); await C.punish(g, { kind: 'timeout', member: livre, user: livre.user, modId: owner.id, reason: 'x', durationMs: 6e4 }); assert(livre.timedOut);
  ok('whitelist: ninguém e nada mexe, pessoas separadas de bots');
  // bot verificado entra sozinho; o Owner pode tirar; desligar vale na hora
  const selo = person({ username: 'selo', bot: true, flags: { has: (x) => x === 65536 } });
  assert(WL.has(g, selo.id)); assert((await WL.list(g, client, { type: 'bots' })).rows.find((y) => y.id === selo.id).auto);
  await assert.rejects(C.punish(g, { kind: 'kick', member: selo, user: selo.user, modId: owner.id, reason: 'x' }), /whitelist/);
  assert.equal(A.setTrusted(g, selo.id, false), true); assert(!WL.has(g, selo.id)); await WL.scan(g); assert(!WL.has(g, selo.id)); assert.equal(A.setTrusted(g, selo.id, true), true); assert(WL.has(g, selo.id));
  st.config.whitelistVerified = false; assert(!WL.has(g, selo.id)); st.config.whitelistVerified = true;
  g.members.cache.delete(selo.id); users.delete(selo.id); assert(WL.has(g, selo.id)); st.verifiedBots = []; assert(!WL.has(g, selo.id)); // fora da memória vale o que já foi visto
  const falso = person({ username: 'falso', flags: { has: () => true } }); assert(!WL.has(g, falso.id)); const semselo = person({ bot: true, flags: { has: () => false } }); assert(!WL.has(g, semselo.id)); ok('bot verificado entra sozinho na whitelist');
  // de onde veio o registro
  const bra = (e) => e.data.author.name + '|' + e.data.footer.text;
  assert.match(bra(C.caseEmbed(C.cases(st)[0])), /^VANTIS MOD .*|VANTIS MOD/); assert.match(bra(src('incidents').incidentEmbed({ id: 'x', at: Date.now(), type: 'spam', severity: 'low', summary: 'x', details: [], actions: [] }, g.id)), /^VANTIS ANTI-RAID .*|VANTIS ANTI-RAID/);
  assert.match(bra(sent.find((y) => y.in === logs.id && y.m.embeds?.[0]?.data?.author?.name.includes('Registros')).m.embeds[0]), /^VANTIS MOD/); ok('registros dizem se são do Mod ou do Anti-raid');

  // site
  if (!process.env.DEMO) await K.setCfg(g, 'acesso', { roles: [staff.id] }, me);
  startDashboard(client, { port: PORT, host: 'localhost', baseUrl: BASE, clientSecret: 'x' }); await wait(300);
  let who = owner;
  globalThis.fetch = async (u, o) => { if (String(u).includes('/oauth2/token')) return { ok: true, json: async () => ({ access_token: 't' }) }; if (String(u).includes('/users/@me')) return { ok: true, json: async () => ({ id: who.id, username: who.username, global_name: who.username, avatar: null }) }; return realFetch(u, o); };
  const login = async (u) => { who = u; const l = await realFetch(`${BASE}/login`, { redirect: 'manual' }); const state = new URL(l.headers.get('location')).searchParams.get('state'); const cb = await realFetch(`${BASE}/callback?code=x&state=${state}`, { redirect: 'manual', headers: { cookie: `vs_state=${state}` } }); return /vs_session=([0-9a-f]+)/.exec(cb.headers.getSetCookie().join(';'))[1]; };
  if (process.env.DEMO) {
    const d = K.data(g, 'estatisticas'); for (let n = 1; n < 40; n++) d.days[new Date(Date.now() - n * DAY).toISOString().slice(0, 10)] = { msgs: 50 + ((n * 37) % 90), joins: n % 7, leaves: n % 4, members: 300 - n, chat: 10 + (n % 9), cmds: { ban: n % 3 }, ch: { [geral.id]: 40 }, voice: n % 5 };
    for (const id of ['tickets', 'forms', 'cargos']) await K.setOn(g, id, true, me).catch(() => {});
    g.memberCount = 6000; mkMember(mkUser({ username: 'Ticket Tool', bot: true })); mkMember(mkUser({ username: 'MEE6', bot: true }));
    const I = src('incidents'); const vil = mkMember(mkUser({ username: 'moderador' }), 0n);
    I.addIncident(g, { type: 'spam', severity: 'medium', observed: true, summary: `<@${vil.id}>: 7 mensagens em 5s.`, executorId: vil.id, actions: ['Apagaria 7 mensagem(ns)'], why: { section: 'spam', key: 'spamMessages', text: 'Limite: 7 em 5s.' } });
    I.addIncident(g, { type: 'channel_delete', severity: 'critical', summary: `<@${vil.id}> fez 4 exclusões de canal/categoria em 30s (limite: 3).`, executorId: vil.id, actions: ['Removidos 1 cargos do responsável'], why: { section: 'protecao', key: 'channelDeleteLimit' }, undo: [{ k: 'roles', userId: vil.id, roleIds: [vip.id] }] });
    const l = await realFetch(`${BASE}/login`, { redirect: 'manual' }); console.log('STATE', new URL(l.headers.get('location')).searchParams.get('state')); return;
  }
  const api = async (sid, method, u, body) => { const x = await realFetch(`${BASE}/api/guilds/${g.id}/${u}`, { method, headers: { cookie: `vs_session=${sid}`, 'x-requested-with': 'vantis-dashboard', 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }); return { status: x.status, body: await x.json() }; };
  const so = await login(owner); let x = await api(so, 'GET', 'mod/features'); assert.equal(x.status, 200); assert(x.body.features.length > 30); assert(!JSON.stringify(x.body).includes('"run"'));
  x = await api(so, 'POST', 'mod/features/tags/items', { name: 'site', body: { content: 'x' } }); assert.equal(x.status, 200); x = await api(so, 'POST', 'mod/features/tags/items', { name: 'site', body: { content: 'x' } }); assert.equal(x.status, 400); x = await api(so, 'GET', 'mod/features/nada'); assert.equal(x.status, 404); x = await api(so, 'GET', 'mod/features/estatisticas/panel?days=30'); assert.equal(x.body.rows.length, 30);
  const sa = await login(ana.user); x = await api(sa, 'GET', 'mod/features'); assert.equal(x.status, 403);
  const sz = await login(ze.user); x = await api(sz, 'GET', 'mod/features'); assert.equal(x.status, 403); x = await api(so, 'PUT', 'mod/features/acesso/on', { on: true }); assert.equal(x.status, 200);
  x = await api(sz, 'GET', 'mod/features'); assert.equal(x.status, 200); x = await api(sz, 'PUT', 'mod/features/acesso/cfg', { roles: [vip.id] }); assert.equal(x.status, 403); x = await api(sz, 'POST', 'mod/history/import', exp); assert.equal(x.status, 403); x = await api(sz, 'GET', 'config'); assert.equal(x.status, 403); x = await api(sz, 'GET', 'whitelist'); assert.equal(x.status, 403); x = await api(sz, 'PUT', 'whitelist/auto', { on: false }); assert.equal(x.status, 403); x = await api(so, 'PUT', 'whitelist/auto', { on: false }); assert.equal(x.status, 200); assert(!st.config.whitelistVerified); x = await api(so, 'PUT', 'whitelist/auto', { on: true }); x = await api(so, 'GET', 'whitelist?type=bots'); assert.equal(x.status, 200); assert(x.body.canEdit && x.body.rows.length); x = await api(so, 'POST', 'trusted', { userId: ana.id }); assert.equal(x.status, 200); assert(WL.has(g, ana.id)); x = await api(so, 'DELETE', `trusted/${ana.id}`); assert(!WL.has(g, ana.id)); x = await api(sz, 'PUT', 'mod/features/tags/on', { on: false }); assert.equal(x.status, 200); ok('site: só admin e cargo com acesso, com limites');
  const meApi = await (await realFetch(`${BASE}/api/me`, { headers: { cookie: `vs_session=${sz}` } })).json(); assert(meApi.guilds[0].modOnly); ok('servidor aparece para o cargo com acesso');
  console.log('FUNÇÕES OK: todas as funções do Mod'); process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
