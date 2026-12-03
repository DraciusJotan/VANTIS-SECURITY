'use strict';
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');
const assert = require('node:assert');
const BOT = require('node:path').resolve(__dirname, '..');
process.env.VANTIS_BOT_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'vbot-smoke-'));
const { Collection, PermissionsBitField, PermissionFlagsBits: P, ChannelType, AuditLogEvent, OverwriteType } = require(BOT + '/node_modules/discord.js');
const req = (m) => require(path.join(BOT, 'src', m));
const storage = req('storage'), antiraid = req('antiraid'), lockdown = req('lockdown'), backup = req('backup');

let seq = 100;
const log = [];
const GID = 'g1';

function makeOverwrites(channel) {
  const cache = new Collection();
  const mk = (id, type = OverwriteType.Role) => {
    const ow = { id, type, allow: new PermissionsBitField(), deny: new PermissionsBitField(), delete: async () => cache.delete(id) };
    cache.set(id, ow);
    return ow;
  };
  return {
    cache,
    mk,
    async edit(id, opts) {
      const ow = cache.get(id) || mk(id);
      for (const [perm, v] of Object.entries(opts)) {
        const bit = P[perm];
        ow.allow.remove(bit); ow.deny.remove(bit);
        if (v === true) ow.allow.add(bit);
        if (v === false) ow.deny.add(bit);
      }
      return channel;
    },
    async set(list) {
      cache.clear();
      for (const o of list) { const ow = mk(o.id, o.type); ow.allow = new PermissionsBitField(BigInt(o.allow)); ow.deny = new PermissionsBitField(BigInt(o.deny)); }
    },
  };
}

function makeChannel(guild, { id, name, type = ChannelType.GuildText, parentId = null, pos = 0 }) {
  const c = {
    id: id || String(seq++), name, type, guild, parentId, rawPosition: pos, topic: null, nsfw: false, rateLimitPerUser: 0,
    isThread: () => false, isTextBased: () => true, deletable: true,
    async delete() { guild.channels.cache.delete(c.id); },
    async edit(o) { if (o.name) c.name = o.name; if ('parent' in o) c.parentId = o.parent; return c; },
    async send(m) { log.push(['send', c.name, m]); },
    async bulkDelete(ids) { log.push(['bulkDelete', ids.length]); return new Collection(ids.map((i) => [i, {}])); },
  };
  c.permissionOverwrites = makeOverwrites(c);
  guild.channels.cache.set(c.id, c);
  return c;
}

function makeRole(guild, { id, name, perms = 0n, pos = 1, managed = false }) {
  const r = {
    id: id || String(seq++), name, managed, rawPosition: pos, position: pos, hoist: false, mentionable: false,
    colors: { primaryColor: 0, secondaryColor: null, tertiaryColor: null }, unicodeEmoji: null,
    permissions: new PermissionsBitField(perms), editable: !managed,
    async delete() { guild.roles.cache.delete(r.id); },
    async edit(d) { r.name = d.name; r.permissions = new PermissionsBitField(d.permissions); log.push(['roleEdit', r.name]); return r; },
    async setPermissions(b) { r.permissions = new PermissionsBitField(b); log.push(['setPerms', r.name, String(b)]); },
  };
  guild.roles.cache.set(r.id, r);
  return r;
}

const guild = {
  id: GID, name: 'Teste', ownerId: 'owner', verificationLevel: 1, features: [],
  channels: { cache: new Collection() },
  roles: { cache: new Collection() },
  members: { cache: new Collection() },
  async setVerificationLevel(l) { guild.verificationLevel = l; },
  async disableInvites(d) { guild.features = d ? ['INVITES_DISABLED'] : []; },
  iconURL() { return null; },
  memberCount: 42,
  async fetchOwner() { return { send: async (m) => log.push(['ownerDM', m.content]) }; },
};
guild.channels.fetch = async () => guild.channels.cache;
guild.channels.create = async (o) => { log.push(['createChannel', o.name]); const c = makeChannel(guild, { name: o.name, type: o.type, parentId: o.parent }); await c.permissionOverwrites.set(o.permissionOverwrites || []); return c; };
guild.channels.setPositions = async (u) => log.push(['chanPositions', u.length]);
guild.roles.fetch = async () => guild.roles.cache;
guild.roles.create = async (o) => { log.push(['createRole', o.name]); return makeRole(guild, { name: o.name, perms: o.permissions }); };
guild.roles.setPositions = async (u) => log.push(['rolePositions', u.length]);
guild.members.fetch = async (id) => guild.members.cache.get(id) || Promise.reject(new Error('unknown'));
guild.members.ban = async (id) => log.push(['ban', id]);

const everyone = makeRole(guild, { id: GID, name: '@everyone', perms: P.SendMessages | P.ViewChannel, pos: 0 });
guild.roles.everyone = everyone;
const modRole = makeRole(guild, { name: 'Mod', perms: P.KickMembers, pos: 2 });
const adminRole = makeRole(guild, { name: 'Admin', perms: P.Administrator, pos: 3 });
const cat = makeChannel(guild, { name: 'Geral', type: ChannelType.GuildCategory, pos: 0 });
const chat = makeChannel(guild, { name: 'chat', parentId: cat.id, pos: 1 });
const rules = makeChannel(guild, { name: 'regras', parentId: cat.id, pos: 2 });
rules.permissionOverwrites.mk(GID).allow.add(P.AddReactions);
rules.permissionOverwrites.cache.get(GID).deny.add(P.SendMessages);
makeChannel(guild, { name: 'voz', type: ChannelType.GuildVoice, parentId: cat.id, pos: 3 });

function makeMember(id, { ageDays = 1, roles = [] } = {}) {
  const m = {
    id, guild, user: { id, bot: false, createdTimestamp: Date.now() - ageDays * 86400000 },
    kickable: true, moderatable: true, permissions: new PermissionsBitField(0n),
    async send() {}, async kick() { log.push(['kick', id]); guild.members.cache.delete(id); },
    async timeout(ms) { log.push(['timeout', id, ms]); },
  };
  const rc = new Collection(roles.map((r) => [r.id, r]));
  m.roles = { cache: rc, highest: rc.first(), async set(ids) { log.push(['rolesSet', id, ids.length]); rc.clear(); }, async remove() {} };
  guild.members.cache.set(id, m);
  return m;
}
const client = { user: { id: 'bot' } };
guild.members.me = makeMember('bot');

(async () => {
  await storage.init();
  req('licensing').grant(GID, 30, 'teste'); // servidor de teste com assinatura ativa
  antiraid.init(client);
  const state = storage.getGuildState(GID);

  // 1. backup inicial
  const b = await backup.createBackup(guild, { name: 'inicial' });
  assert.equal(b.counts.categories, 1); assert.equal(b.counts.text, 2); assert.equal(b.counts.voice, 1); assert.equal(b.counts.roles, 2);

  // 2. onda de entradas → emergência
  for (let i = 0; i < 10; i++) await antiraid.onMemberAdd(makeMember('raider' + i, { ageDays: 30 }));
  assert.ok(state.lockdown?.active, 'lockdown deveria estar ativo');
  assert.equal(chat.permissionOverwrites.cache.get(GID).deny.has(P.SendMessages), true);
  assert.equal(guild.verificationLevel, 4);
  assert.equal(log.filter((l) => l[0] === 'kick').length, 10, 'onda deveria ser expulsa');
  assert.equal(state.incidents[0].type, 'join_flood');
  console.log('join flood OK —', state.incidents[0].actions.join(' | '));

  // 3. entrada durante bloqueio
  await antiraid.onMemberAdd(makeMember('late', { ageDays: 100 }));
  assert.equal(state.lockdown.blockedJoins, 1);

  // backup durante o bloqueio salva o estado anterior
  const b2 = await backup.createBackup(guild, { name: 'durante' });
  assert.equal(b2.channels.find((c) => c.name === 'chat').overwrites.length, 0, 'backup não deve salvar o bloqueio');

  // 4. desbloqueio restaura exatamente
  const r = await lockdown.deactivate(guild, { byId: 'owner' });
  assert.equal(r.failed, 0);
  assert.equal(chat.permissionOverwrites.cache.has(GID), false, 'overwrite criado pelo bloqueio deveria sumir');
  const ow = rules.permissionOverwrites.cache.get(GID);
  assert.ok(ow.allow.has(P.AddReactions) && ow.deny.has(P.SendMessages) && !ow.deny.has(P.AddReactions));
  assert.equal(guild.verificationLevel, 1); assert.deepEqual(guild.features, []);
  console.log('unlock OK');

  // 5. nuke: executor apaga 3 canais
  const evil = makeMember('evil', { ageDays: 500, roles: [modRole] });
  const voz = guild.channels.cache.find((c) => c.name === 'voz');
  for (const c of [voz, rules, chat]) {
    guild.channels.cache.delete(c.id);
    await antiraid.onAuditLogEntry({ action: AuditLogEvent.ChannelDelete, executorId: 'evil', targetId: c.id, changes: [{ key: 'name', old: c.name }] }, guild);
  }
  assert.ok(log.some((l) => l[0] === 'rolesSet' && l[1] === 'evil'), 'cargos do executor deveriam ser removidos');
  assert.equal(state.incidents[0].type, 'channel_delete');
  console.log('nuke OK —', state.incidents[0].actions.join(' | '));
  await lockdown.deactivate(guild, {});

  // 6. permissão perigosa no @everyone é revertida
  await antiraid.onAuditLogEntry({ action: AuditLogEvent.RoleUpdate, executorId: 'evil2', targetId: GID, changes: [{ key: 'permissions', old: String(everyone.permissions.bitfield), new: String(everyone.permissions.bitfield | P.Administrator) }] }, guild);
  assert.ok(log.some((l) => l[0] === 'setPerms' && l[1] === '@everyone'));
  console.log('perm revert OK');

  // 7. restauração do backup inicial (+ remove canal criado pela raid)
  guild.roles.cache.delete(modRole.id);
  makeChannel(guild, { name: 'raid-lol' });
  const plan = await backup.planRestore(guild, b, { removeExtras: true });
  assert.equal(plan.missingChannels.length, 3); assert.equal(plan.missingRoles.length, 1); assert.equal(plan.extraChannels.length, 1);
  const res = await backup.executeRestore(guild, b, { removeExtras: true });
  assert.deepEqual(res.errors, []);
  assert.equal(res.channelsCreated, 3); assert.equal(res.rolesCreated, 1); assert.equal(res.deleted, 1);
  const newRules = guild.channels.cache.find((c) => c.name === 'regras');
  assert.equal(newRules.parentId, cat.id);
  assert.ok(newRules.permissionOverwrites.cache.get(GID).deny.has(P.SendMessages));
  console.log('restore OK —', JSON.stringify(res));

  // 8a. risada coletiva NÃO é spam: 5 pessoas mandando "KKKKKKK" várias vezes
  const chan = guild.channels.cache.find((c) => c.name === 'chat');
  const incBefore = state.incidents.length;
  const laughers = ['ri1', 'ri2', 'ri3', 'ri4', 'ri5'].map((id) => makeMember(id, { ageDays: 300 }));
  let laughDeleted = 0;
  for (let round = 0; round < 4; round++) {
    for (const m of laughers) {
      await antiraid.onMessage({ id: `r${round}${m.id}`, guild, channelId: chan.id, channel: chan, author: m.user, member: m, content: round % 2 ? 'KKKKKKKKKKKK' : 'kkkkkkk 😂', system: false, webhookId: null,
        mentions: { users: new Collection(), roles: new Collection(), everyone: false }, attachments: new Collection(), delete: async () => { laughDeleted++; } });
    }
  }
  assert.equal(laughDeleted, 0, 'risada coletiva foi apagada');
  assert.equal(state.incidents.length, incBefore, 'risada coletiva virou incidente');
  assert.ok(!log.some((l) => l[0] === 'timeout' && String(l[1]).startsWith('ri')), 'alguém foi castigado por rir');
  console.log('risada coletiva OK — 20 mensagens "KKKK" de 5 pessoas: nada apagado, ninguém castigado');

  // 8b. spam
  const spammer = makeMember('spam1', { ageDays: 100 });
  for (let i = 0; i < 7; i++) {
    await antiraid.onMessage({ id: 'm' + i, guild, channelId: chan.id, channel: chan, author: spammer.user, member: spammer, content: 'oi ' + i, system: false, webhookId: null,
      mentions: { users: new Collection(), roles: new Collection(), everyone: false }, attachments: new Collection(), delete: async () => {} });
  }
  assert.ok(log.some((l) => l[0] === 'timeout' && l[1] === 'spam1'));
  assert.equal(state.incidents[0].type, 'spam');
  console.log('spam OK —', state.incidents[0].actions.join(' | '));


  // 9. bot adicionado por não confiável fica em quarentena, com a pergunta no alerta
  const intruder = makeMember('nukebot', { ageDays: 1 }); intruder.user.bot = true; intruder.user.tag = 'NukeBot#0001';
  await antiraid.onAuditLogEntry({ action: AuditLogEvent.BotAdd, executorId: 'evil3', targetId: 'nukebot', changes: [] }, guild);
  assert.ok(!log.some((l) => l[0] === 'kick' && l[1] === 'nukebot'), 'bot sem permissão perigosa não é expulso sem perguntar');
  assert.equal(state.incidents[0].type, 'bot_quarantine');
  console.log('bot add OK —', state.incidents[0].actions.join(' | '));
  await lockdown.deactivate(guild, {}).catch(() => {});

  // 10. webhooks em massa são apagados
  const hooks = new Collection();
  guild.fetchWebhooks = async () => hooks;
  for (let i = 0; i < 3; i++) {
    const id = 'wh' + i;
    hooks.set(id, { id, delete: async () => { hooks.delete(id); log.push(['whDelete', id]); return true; } });
    await antiraid.onAuditLogEntry({ action: AuditLogEvent.WebhookCreate, executorId: 'evil4', targetId: id, changes: [{ key: 'name', new: 'spam' + i }] }, guild);
  }
  assert.equal(hooks.size, 0, 'webhooks criados deveriam ser apagados');
  assert.equal(state.incidents[0].type, 'webhook_create');
  console.log('webhooks OK —', state.incidents[0].actions.join(' | '));
  await lockdown.deactivate(guild, {}).catch(() => {});

  // 11. link de golpe apagado + castigo; link normal passa; convite só com a opção ligada
  const victim = makeMember('victim', { ageDays: 300 });
  const chan2 = guild.channels.cache.find((c) => c.name === 'chat');
  const mkMsg = (id, content) => ({ id, guild, channelId: chan2.id, channel: chan2, author: { ...victim.user, send: async () => {} }, member: victim, content, system: false, webhookId: null,
    client: { fetchInvite: async () => null }, mentions: { users: new Collection(), roles: new Collection(), everyone: false }, attachments: new Collection(),
    delete: async () => log.push(['msgDelete', id]) });
  await antiraid.onMessage(mkMsg('ok1', 'olha esse video https://youtube.com/watch?v=1'));
  assert.ok(!log.some((l) => l[1] === 'ok1'), 'link normal não deve ser apagado');
  await antiraid.onMessage(mkMsg('scam1', 'nitro gratis aqui https://dlscord-nitro.gift/claim'));
  assert.ok(log.some((l) => l[0] === 'msgDelete' && l[1] === 'scam1'));
  assert.ok(log.some((l) => l[0] === 'timeout' && l[1] === 'victim'));
  assert.equal(state.incidents[0].type, 'scam_link');
  await antiraid.onMessage(mkMsg('inv1', 'entra ai discord.gg/outroserver'));
  assert.ok(!log.some((l) => l[1] === 'inv1'), 'convite não deve ser apagado com a opção desligada');
  state.config.blockInvites = true;
  await antiraid.onMessage(mkMsg('inv2', 'entra ai discord.gg/outroserver'));
  assert.ok(log.some((l) => l[0] === 'msgDelete' && l[1] === 'inv2'));
  console.log('links OK');

  // 12. restauração cria backup de segurança antes
  const actionsMod = req('actions');
  const nBefore = storage.listBackups(GID).length;
  const out = await actionsMod.runRestore(guild, b, { byId: 'owner' });
  assert.equal(storage.listBackups(GID).length, nBefore + 1, 'deveria salvar backup de segurança');
  assert.ok(out.actions[0].includes('Backup do estado anterior'));
  console.log('restore safety OK —', out.actions[0]);


  // 13. restauração automática depois de neutralizar um nuke
  await lockdown.deactivate(guild, {}).catch(() => {});
  state.config.autoRestoreDelaySec = 0;
  state.incidents = []; // começa sem ataques anteriores
  const keep = ['alfa', 'beta', 'gama'].map((n) => makeChannel(guild, { name: n }));
  await new Promise((r) => setTimeout(r, 5));
  const pre = await backup.createBackup(guild, { name: 'antes-do-ataque' });
  await new Promise((r) => setTimeout(r, 5));
  const nuker = makeMember('nuker', { ageDays: 500, roles: [makeRole(guild, { name: 'Bagunça', perms: P.ManageChannels, pos: 2 })] });
  for (const c of keep) {
    guild.channels.cache.delete(c.id);
    await antiraid.onAuditLogEntry({ action: AuditLogEvent.ChannelDelete, executorId: 'nuker', targetId: c.id, changes: [{ key: 'name', old: c.name }] }, guild);
  }
  assert.ok(state.incidents.some((i) => i.type === 'channel_delete'), 'nuke detectado');
  assert.ok(state.incidents.find((i) => i.type === 'channel_delete').actions.some((a) => a.includes('Restauração automática agendada')));
  // espera a restauração automática rodar
  for (let i = 0; i < 40 && !state.incidents.some((x) => x.type === 'backup_restore'); i++) await new Promise((r) => setTimeout(r, 100));
  const restored = state.incidents.find((x) => x.type === 'backup_restore');
  assert.ok(restored, 'deveria ter restaurado sozinho');
  assert.ok(restored.summary.includes('automática') && restored.summary.includes(pre.id), 'restaurou o backup de antes do ataque');
  for (const n of ['alfa', 'beta', 'gama']) assert.ok(guild.channels.cache.find((c) => c.name === n), `canal ${n} recriado`);
  console.log('auto-restore OK —', restored.actions.slice(0, 3).join(' | '));

  // 14. atacante ainda armado no servidor → espera e avisa, não restaura
  state.incidents = [];
  const armed = makeMember('armado', { ageDays: 500 });
  armed.permissions = new PermissionsBitField(P.Administrator);
  armed.kickable = false; armed.roles.set = async () => {}; // cargo acima do bot: não dá para punir
  const keep2 = ['delta', 'eps', 'zeta'].map((n) => makeChannel(guild, { name: n }));
  await new Promise((r) => setTimeout(r, 5));
  await backup.createBackup(guild, { name: 'antes-2' });
  await new Promise((r) => setTimeout(r, 5));
  for (const c of keep2) {
    guild.channels.cache.delete(c.id);
    await antiraid.onAuditLogEntry({ action: AuditLogEvent.ChannelDelete, executorId: 'armado', targetId: c.id, changes: [{ key: 'name', old: c.name }] }, guild);
  }
  for (let i = 0; i < 20 && !state.incidents.some((x) => x.type === 'auto_restore'); i++) await new Promise((r) => setTimeout(r, 100));
  assert.ok(state.incidents.some((x) => x.type === 'auto_restore' && x.summary.includes('esperando')), 'deveria avisar que está esperando');
  assert.ok(!state.incidents.some((x) => x.type === 'backup_restore'), 'não restaura com o atacante armado presente');
  console.log('auto-restore espera o atacante sair OK');
  console.log('\nTODOS OS TESTES PASSARAM');
  fs.rmSync(process.env.VANTIS_BOT_DATA_DIR, { recursive: true, force: true });
})().catch((e) => { console.error('FALHOU:', e); process.exitCode = 1; });
