'use strict';
// Reproduz a raid do teste do usuário contra um servidor simulado.
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');
const assert = require('node:assert');
const BOT = require('node:path').resolve(__dirname, '..');
process.env.VANTIS_BOT_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'vbot-raid-'));
delete process.env.DATABASE_URL;
const { Collection, PermissionsBitField, PermissionFlagsBits: P, ChannelType, AuditLogEvent: A, OverwriteType } = require(BOT + '/node_modules/discord.js');
const req = (m) => require(path.join(BOT, 'src', m));
const storage = req('storage'), antiraid = req('antiraid'), lockdown = req('lockdown');

const log = [];
let seq = 1000;
const GID = 'g1';
const client = { user: { id: 'vantis' } };

const guild = {
  id: GID, name: 'Meu Servidor', ownerId: 'owner', verificationLevel: 1, features: [], client, vanityURLCode: null,
  channels: { cache: new Collection() }, roles: { cache: new Collection() }, members: { cache: new Collection() },
  iconURL: () => null,
  async setVerificationLevel(l) { guild.verificationLevel = l; },
  async disableInvites(d) { guild.features = d ? ['INVITES_DISABLED'] : []; },
  async fetchOwner() { return { send: async () => {} }; },
  async edit(data) { log.push(['guildEdit', data]); if (data.name) guild.name = data.name; },
  async fetchWebhooks() { return new Collection(); },
};
guild.channels.fetch = async () => guild.channels.cache;
guild.roles.fetch = async () => guild.roles.cache;
guild.members.fetch = async (id) => guild.members.cache.get(id) || Promise.reject(new Error('unknown'));
guild.members.ban = async (id) => log.push(['ban', id]);

function makeRole({ id, name, perms = 0n, pos = 1, managed = false }) {
  const r = { id: id || String(seq++), name, managed, position: pos, rawPosition: pos, permissions: new PermissionsBitField(perms), editable: !managed,
    async setName(n) { r.name = n; log.push(['roleRename', r.id, n]); }, async setPermissions(b) { r.permissions = new PermissionsBitField(b); },
    async delete() { guild.roles.cache.delete(r.id); log.push(['roleDelete', r.id]); } };
  guild.roles.cache.set(r.id, r);
  return r;
}
function makeChannel({ id, name, type = ChannelType.GuildText }) {
  const cache = new Collection();
  const c = { id: id || String(seq++), name, type, guild, isThread: () => false, isTextBased: () => true, send: async () => {}, deletable: true, manageable: true,
    async setName(n) { c.name = n; log.push(['chanRename', c.id, n]); },
    async delete() { guild.channels.cache.delete(c.id); log.push(['chanDelete', c.id]); } };
  const mk = (oid, otype, allow = 0n, deny = 0n) => ({ id: oid, type: otype, allow: new PermissionsBitField(allow), deny: new PermissionsBitField(deny) });
  c.permissionOverwrites = {
    cache,
    async set(list) { cache.clear(); for (const o of list) cache.set(o.id, mk(o.id, o.type, BigInt(o.allow), BigInt(o.deny))); log.push(['setOw', c.id]); },
    add(oid, otype, allow, deny) { cache.set(oid, mk(oid, otype, allow, deny)); },
  };
  guild.channels.cache.set(c.id, c);
  return c;
}
function makeMember(id, { bot = false, roles = [], perms = 0n, kickable = true } = {}) {
  const rc = new Collection(roles.map((r) => [r.id, r]));
  const m = { id, guild, joinedTimestamp: Date.now() - 30 * 86400000, kickable, moderatable: kickable,
    user: { id, bot, username: id, tag: id, createdTimestamp: Date.now() - 400 * 86400000 },
    permissions: new PermissionsBitField(perms | roles.reduce((a, r) => a | r.permissions.bitfield, 0n)),
    roles: { cache: rc, highest: rc.first() || { position: 0 }, botRole: null, async set() { log.push(['rolesSet', id]); rc.clear(); }, async remove() {} },
    async kick() { log.push(['kick', id]); guild.members.cache.delete(id); }, async timeout(ms) { log.push(['timeout', id]); }, async send() {} };
  guild.members.cache.set(id, m);
  return m;
}

const everyone = makeRole({ id: GID, name: '@everyone', perms: P.SendMessages | P.ViewChannel, pos: 0 });
guild.roles.everyone = everyone;
const membro = makeRole({ name: 'Membro', pos: 1 });
const mod = makeRole({ name: 'Moderador', perms: P.ManageMessages, pos: 2 });
const vantisRole = makeRole({ name: 'VANTIS', perms: P.Administrator, pos: 10, managed: true });
const me = makeMember('vantis', { bot: true, roles: [vantisRole] });
me.roles.botRole = vantisRole;
guild.members.me = me;

// Canais: um deles libera "Enviar mensagens" para o cargo Membro (a brecha do teste).
const geral = makeChannel({ name: 'geral' });
const avisos = makeChannel({ name: 'avisos' });
avisos.permissionOverwrites.add(GID, OverwriteType.Role, 0n, P.SendMessages);
const memes = makeChannel({ name: 'memes' });
memes.permissionOverwrites.add(membro.id, OverwriteType.Role, P.SendMessages | P.AttachFiles, 0n);
memes.permissionOverwrites.add(mod.id, OverwriteType.Role, P.SendMessages, 0n);
const logs = makeChannel({ name: 'logs' });

const msg = (author, member, channel, content, extra = {}) => ({
  id: String(seq++), guild, channelId: channel.id, channel, author: { ...author, send: async () => {} }, member, content, system: false,
  webhookId: null, applicationId: null, client: { fetchInvite: async () => null },
  mentions: { users: new Collection(), roles: new Collection(), everyone: Boolean(extra.everyone) }, attachments: new Collection(),
  delete: async function () { log.push(['msgDelete', this.id, author.id]); }, ...extra,
});
const audit = (action, executorId, targetId, changes = [], extra) => antiraid.onAuditLogEntry({ action, executorId, targetId, changes, extra, target: null }, guild);
const count = (kind, id) => log.filter((l) => l[0] === kind && (id === undefined || l[1] === id || l[2] === id)).length;

(async () => {
  await storage.init();
  req('licensing').grant(GID, 30, 'teste'); // servidor de teste com assinatura ativa
  antiraid.init(client);
  const state = storage.getGuildState(GID);
  state.config.logChannelId = logs.id;

  // ---------- Cenário 1: bot de raid com Administrador ----------
  const raider = makeMember('raidbot', { bot: true, perms: P.Administrator });

  // a) Spam com @everyone ANTES de qualquer outra ação: admin/bot não é mais isento.
  for (let i = 0; i < 2; i++) await antiraid.onMessage(msg(raider.user, raider, geral, 'VANTIS CLANDESTINE INTELLIGENCE RAID @everyone', { everyone: true }));
  assert.ok(count('kick', 'raidbot') === 1, 'bot de raid fazendo spam deveria ser expulso');
  console.log('1a) spam de bot com Administrador → detectado e expulso');

  // b) mesmo se não der para expulsar (cargo acima): vira atacante e tudo é desfeito
  const raider2 = makeMember('raidbot2', { bot: true, perms: P.Administrator, kickable: false });
  await audit(A.GuildUpdate, 'raidbot2', GID, [{ key: 'name', old: 'Meu Servidor', new: 'V.C.I RAID' }]);
  assert.ok(log.some((l) => l[0] === 'guildEdit' && l[1].name === 'Meu Servidor'), 'nome do servidor deveria ser restaurado');
  assert.equal(state.incidents[0].type, 'guild_update');
  console.log('1b) servidor renomeado → nome restaurado:', state.incidents[0].actions[0]);

  for (const c of [geral, avisos, memes]) {
    // (canal "apagado")
    await audit(A.ChannelDelete, 'raidbot2', c.id, [{ key: 'name', old: c.name }]);
  }
  assert.ok(antiraid.isHostile(guild, 'raidbot2'), 'deveria estar marcado como atacante');
  assert.ok(state.lockdown?.active, 'emergência deveria estar ativa');
  console.log('1c) 3 exclusões → emergência + atacante marcado:', state.incidents[0].actions.filter((a) => /expuls|Falha/.test(a)).join(' | '));

  // d) cria 4 canais depois: cada um é apagado na hora
  const created = [];
  for (let i = 0; i < 4; i++) {
    const c = makeChannel({ name: 'vantis-clandestine-intelligence-raid' });
    created.push(c);
    await antiraid.onChannelCreate(c);
    await audit(A.ChannelCreate, 'raidbot2', c.id, [{ key: 'name', new: c.name }]);
  }
  assert.equal(created.filter((c) => guild.channels.cache.has(c.id)).length, 0, 'canais criados pelo atacante deveriam ser apagados');
  console.log('1d) 4 canais criados pelo atacante → 4 apagados na hora');

  // e) mensagens do atacante (que ignora permissões por ser Administrador) são apagadas
  const before = count('msgDelete');
  for (let i = 0; i < 5; i++) await antiraid.onMessage(msg(raider2.user, raider2, logs, 'FILHOS DA ... @everyone', { everyone: true }));
  assert.equal(count('msgDelete') - before, 5, 'todas as mensagens do atacante deveriam ser apagadas');
  console.log('1e) mensagens do atacante (Administrador) → todas apagadas');

  // f) renomear canal / servidor de novo → desfeito
  logs.name = 'raid-logs';
  await audit(A.ChannelUpdate, 'raidbot2', logs.id, [{ key: 'name', old: 'logs', new: 'raid-logs' }]);
  assert.equal(logs.name, 'logs');
  console.log('1f) renomeação de canal pelo atacante → desfeita');

  // ---------- Cenário 2: bloqueio fecha canais com cargo liberado ----------
  await lockdown.deactivate(guild, {});
  await lockdown.activate(guild, { reason: 'teste', byId: 'owner' });
  const owMembro = memes.permissionOverwrites.cache.get(membro.id);
  assert.ok(!owMembro.allow.has(P.SendMessages), 'cargo Membro não pode continuar liberado no bloqueio');
  assert.ok(owMembro.allow.has(P.AttachFiles), 'outras permissões do cargo ficam intactas');
  assert.ok(memes.permissionOverwrites.cache.get(mod.id).allow.has(P.SendMessages), 'cargo da staff continua podendo falar');
  assert.ok(logs.permissionOverwrites.cache.get(GID).deny.has(P.SendMessages), 'canal de logs também é bloqueado');
  console.log('2a) bloqueio: cargo comum com envio liberado no canal foi fechado; staff mantida; canal de logs bloqueado');

  // canal novo durante o bloqueio nasce bloqueado
  const novo = makeChannel({ name: 'novo' });
  await antiraid.onChannelCreate(novo);
  assert.ok(novo.permissionOverwrites.cache.get(GID)?.deny.has(P.SendMessages), 'canal criado no bloqueio deveria nascer bloqueado');
  console.log('2b) canal criado durante o bloqueio → já nasce bloqueado');

  // membro comum que ainda conseguir mandar (ex.: permissão de membro) → apagado
  const joao = makeMember('joao', { roles: [membro] });
  const d0 = count('msgDelete');
  await antiraid.onMessage(msg(joao.user, joao, geral, 'oi'));
  assert.equal(count('msgDelete') - d0, 1);
  const moderador = makeMember('moderador', { roles: [mod] });
  await antiraid.onMessage(msg(moderador.user, moderador, geral, 'calma pessoal'));
  assert.equal(count('msgDelete') - d0, 1, 'staff humana pode falar no bloqueio');
  console.log('2c) no bloqueio: mensagem de membro comum apagada, staff humana pode falar');

  // desbloqueio volta exatamente
  await lockdown.deactivate(guild, {});
  assert.ok(memes.permissionOverwrites.cache.get(membro.id).allow.has(P.SendMessages), 'liberação do cargo volta após desbloquear');
  assert.ok(!geral.permissionOverwrites.cache.has(GID), 'overwrite criado pelo bloqueio some');
  assert.ok(avisos.permissionOverwrites.cache.get(GID).deny.has(P.SendMessages), 'negação original continua');
  console.log('2d) desbloqueio → tudo volta exatamente como antes');

  // ---------- Cenário 3: admin humano não confiável renomeando vários canais ----------
  const admin = makeMember('adminx', { perms: P.Administrator });
  for (const c of [geral, avisos, memes]) {
    const old = c.name; c.name = 'raid';
    await audit(A.ChannelUpdate, 'adminx', c.id, [{ key: 'name', old, new: 'raid' }]);
  }
  assert.deepEqual([geral.name, avisos.name, memes.name], ['geral', 'avisos', 'memes']);
  console.log('3)  3 renomeações em sequência → nuke detectado, nomes restaurados');


  // ---------- Cenário 4: quarentena de bot que já chega com Administrador ----------
  const backupMod = req('backup');
  await lockdown.deactivate(guild, {}).catch(() => {});
  const newBotRole = makeRole({ name: 'RaidBot', perms: P.Administrator | P.SendMessages, pos: 5, managed: true });
  newBotRole.editable = true; // abaixo do VANTIS
  const newBot = makeMember('newbot', { bot: true, roles: [newBotRole] });
  newBot.roles.botRole = newBotRole;
  guild.roles.botRoleFor = (u) => (u.id === 'newbot' ? newBotRole : u.id === 'topbot' ? topBotRole : null);
  await antiraid.onMemberAdd(newBot);
  assert.ok(!newBotRole.permissions.has(P.Administrator, false), 'Administrador deveria ser retirado do bot novo');
  assert.ok(newBotRole.permissions.has(P.SendMessages, false), 'permissões comuns ficam');
  assert.equal(state.incidents[0].type, 'bot_quarantine');
  console.log('4a) bot novo com Administrador → quarentena:', state.incidents[0].actions[0]);

  const topBotRole = makeRole({ name: 'TopBot', perms: P.Administrator, pos: 20, managed: true });
  topBotRole.editable = false; // acima do VANTIS
  const topBot = makeMember('topbot', { bot: true, roles: [topBotRole] });
  topBot.roles.botRole = topBotRole;
  await antiraid.onMemberAdd(topBot);
  assert.equal(state.incidents[0].severity, 'high');
  console.log('4b) bot novo ACIMA do VANTIS → alerta alto:', state.incidents[0].actions[0].slice(0, 90) + '…');

  // ---------- Cenário 5: tentam desarmar o VANTIS ----------
  const traitor = makeMember('traidor', { perms: P.Administrator, roles: [makeRole({ name: 'AdminFake', perms: P.Administrator, pos: 3 })] });
  me.roles.cache = new Collection([[vantisRole.id, vantisRole]]);
  await audit(A.RoleUpdate, 'traidor', vantisRole.id, [{ key: 'permissions', old: String(P.Administrator), new: '0' }]);
  assert.equal(state.incidents[0].type, 'self_attack');
  assert.ok(state.lockdown?.active, 'emergência deveria ser ativada');
  assert.ok(antiraid.isHostile(guild, 'traidor'));
  assert.ok(log.some((l) => l[0] === 'rolesSet' && l[1] === 'traidor'), 'quem desarmou o VANTIS perde os cargos');
  console.log('5a) tiraram permissões do VANTIS → emergência + punição:', state.incidents[0].actions.slice(-2).join(' | '));
  await lockdown.deactivate(guild, {});

  const extra = makeRole({ name: 'Segurança', perms: P.Administrator, pos: 9 });
  const traitor2 = makeMember('traidor2', { perms: P.Administrator });
  let readded = null;
  me.roles.add = async (roles) => { readded = roles.map((r) => r.name); };
  await audit(A.MemberRoleUpdate, 'traidor2', 'vantis', [{ key: '$remove', new: [{ id: extra.id, name: 'Segurança' }] }]);
  assert.equal(state.incidents[0].type, 'self_attack');
  assert.deepEqual(readded, ['Segurança'], 'cargo deveria ser devolvido ao VANTIS');
  console.log('5b) tiraram um cargo do VANTIS → cargo devolvido + atacante punido');
  await lockdown.deactivate(guild, {});

  // ---------- Cenário 6: escolha do backup certo ----------
  const G2 = 'g-backup';
  const st2 = storage.getGuildState(G2);
  const mkB = async (id, createdAt, extra2 = {}) => storage.saveBackup(G2, { id, name: id, auto: true, createdAt, counts: {}, roles: [], channels: [], ...extra2 });
  await mkB('bom-antigo', 1000);
  await mkB('bom', 2000);
  st2.incidents.unshift({ id: 'x', at: 3000, type: 'channel_delete', severity: 'critical', summary: '', details: [], actions: [] });
  await mkB('pos-ataque', 4000);
  await mkB('antes-de-restaurar', 5000, { safety: true });
  assert.equal(backupMod.bestBackup(G2).id, 'bom', 'deveria escolher o último backup ANTES do ataque');
  console.log('6a) backups: escolhe', backupMod.bestBackup(G2).id, '(ignora "pos-ataque" e "antes-de-restaurar")');

  // ---------- Cenário 7: estrutura encolheu sem ataque detectado → não sobrescreve o backup bom ----------
  const G3 = guild.id;
  storage.getGuildState(G3).incidents = []; // sem ataques recentes
  antiraid.__clearHostilesForTest?.();
  await storage.saveBackup(G3, { id: 'cheio', name: 'cheio', auto: true, createdAt: Date.now(), counts: { categories: 0, text: 30, voice: 0, roles: 5 }, roles: [], channels: [] });
  let skipped = null;
  const r7 = await backupMod.autoBackupIfSafe(guild, { onSkip: (_g, info) => (skipped = info) });
  assert.equal(r7, null);
  assert.ok(skipped && skipped.lostChannels > 20, 'deveria pausar o backup automático');
  console.log('7)  sumiram', skipped.lostChannels, 'canais sem ataque detectado → backup automático pausado');
  console.log('\nRAID REPRODUZIDA: TODAS AS PROTEÇÕES FUNCIONARAM');
  fs.rmSync(process.env.VANTIS_BOT_DATA_DIR, { recursive: true, force: true });
})().catch((e) => { console.error('FALHOU:', e); process.exitCode = 1; });
