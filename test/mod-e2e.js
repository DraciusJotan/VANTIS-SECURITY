'use strict';
// Testes do VANTIS Mod com um servidor simulado (sem Discord de verdade).
const path = require('node:path'); const os = require('node:os'); const fs = require('node:fs'); const assert = require('node:assert');
process.env.VANTIS_BOT_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'vbot-mod-')); delete process.env.DATABASE_URL; delete process.env.OPENAI_API_KEY;
const BOT = require('node:path').resolve(__dirname, '..');
const { Collection, PermissionsBitField, PermissionFlagsBits: P } = require(BOT + '/node_modules/discord.js');
const req = (m) => require(path.join(BOT, 'src', m));
let n = 0; const ok = (m) => console.log(`  ok ${String(++n).padStart(2, '0')}  ${m}`);

(async () => {
  const storage = req('storage'); await storage.init();
  const L = req('licensing'); const C = req('mod/cases'); const automod = req('mod/automod'); const modCmd = req('mod/commands'); const { getMod, updateMod } = req('mod/config');
  const sent = []; const actions = [];
  const logCh = { id: '700000000000000001', isTextBased: () => true, send: async (m) => { sent.push(m); return { delete: async () => {} }; } };
  const mkUser = (id, username) => ({ id, username, bot: false, createdTimestamp: Date.now() - 400 * 864e5, displayAvatarURL: () => '', send: async () => { actions.push(`dm:${id}`); } });
  const roles = new Collection();
  const mkRole = (id, position) => { const r = { id, position, name: id }; roles.set(id, r); return r; };
  const top = mkRole('900000000000000001', 50); const modRole = mkRole('900000000000000002', 20); const low = mkRole('900000000000000003', 1);
  const members = new Collection();
  const guild = {
    id: '600000000000000001', name: 'Servidor Teste', ownerId: '100000000000000099', memberCount: 10, vanityURLCode: null,
    client: { user: { id: '555555555555555555' } },
    roles: { cache: roles, everyone: low },
    channels: { fetch: async (id) => (id === logCh.id ? logCh : null), cache: new Collection() },
    members: {
      cache: members,
      me: { id: '555555555555555555', roles: { highest: top } },
      fetch: async (id) => members.get(id) || Promise.reject(new Error('x')),
      ban: async (id) => { actions.push(`ban:${id}`); },
      unban: async (id) => { actions.push(`unban:${id}`); },
    },
    iconURL: () => null,
  };
  const mkMember = (user, role, perms = 0n) => {
    const m = { id: user.id, user, guild, roles: { highest: role, cache: new Collection([[role.id, role]]), add: async () => {} }, permissions: new PermissionsBitField(perms),
      moderatable: true, kick: async () => { actions.push(`kick:${user.id}`); }, timeout: async (ms) => { actions.push(`timeout:${user.id}:${ms}`); } };
    members.set(user.id, m); return m;
  };
  const owner = mkUser('100000000000000099', 'dono'); const mod = mkUser('100000000000000010', 'moderador'); const bad = mkUser('100000000000000020', 'bagunceiro');
  mkMember(owner, top, P.Administrator); const modM = mkMember(mod, modRole, P.BanMembers | P.ModerateMembers); const badM = mkMember(bad, low);

  console.log('Assinatura');
  assert.equal(L.isActive(guild, 'mod'), false); ok('sem assinatura do Mod, o Mod fica desligado');
  let replied = null;
  const fakeI = (commandName, opts = {}) => ({ guild, commandName, member: modM, user: mod, channelId: '1', deferred: false, replied: false,
    options: { getUser: (k) => opts[k], getString: (k) => opts[k] ?? null, getInteger: (k) => opts[k] ?? null },
    reply: async (m) => { replied = m; }, deferReply: async function () { this.deferred = true; }, editReply: async (m) => { replied = m; } });
  await modCmd.handleModCommand(fakeI('warn', { membro: bad, motivo: 'teste' }));
  assert.match(replied.embeds[0].data.title, /não tem o VANTIS Mod/); ok('comando de moderação sem assinatura mostra os planos do Mod');
  const [k] = L.createKeys({ plan: 'monthly', product: 'mod', createdBy: 'x' });
  L.redeem(null, k.code, owner.id); L.assignServer(owner.id, guild, 'mod');
  assert.equal(L.isActive(guild, 'mod'), true); ok('com a key do Mod, o servidor ganha o Mod');
  assert.equal(L.isActive(guild, 'security'), false); ok('a key do Mod não liga o Security');

  console.log('Casos e warns');
  const state = storage.getGuildState(guild.id);
  updateMod(state, { modLogChannelId: logCh.id, warnTimeoutAt: 2, warnTimeoutMin: 15, warnKickAt: 3, warnBanAt: 0 });
  await modCmd.handleModCommand(fakeI('warn', { membro: bad, motivo: 'spam no chat' }));
  assert.match(replied.embeds[0].data.title, /Warn aplicado/); assert.equal(C.activeWarns(state, bad.id).length, 1); ok('/warn registra o caso #1');
  assert.ok(sent.some((m) => m.embeds?.[0]?.data?.title?.startsWith('Caso #1'))); ok('caso publicado no canal de casos');
  await modCmd.handleModCommand(fakeI('warn', { membro: bad, motivo: 'de novo' }));
  assert.ok(actions.some((a) => a === `timeout:${bad.id}:${15 * 6e4}`)); ok('no 2º warn: castigo automático de 15 min');
  await modCmd.handleModCommand(fakeI('warn', { membro: bad, motivo: 'terceira' }));
  assert.ok(actions.includes(`kick:${bad.id}`)); ok('no 3º warn: expulsão automática');
  await modCmd.handleModCommand(fakeI('clearwarns', { membro: bad }));
  assert.equal(C.activeWarns(state, bad.id).length, 0); ok('/clearwarns zera os warns que contam');

  console.log('Hierarquia');
  await modCmd.handleModCommand({ ...fakeI('ban', { membro: owner, motivo: 'x' }) });
  assert.match(replied.embeds[0].data.title, /Não é possível/); ok('não deixa punir o dono do servidor');
  const peer = mkUser('100000000000000011', 'outro_mod'); mkMember(peer, modRole);
  await modCmd.handleModCommand(fakeI('kick', { membro: peer }));
  assert.match(replied.embeds[0].data.description || '', /igual ou acima/); ok('não deixa punir quem tem cargo igual ou acima');

  console.log('Banimento temporário');
  await modCmd.handleModCommand(fakeI('tempban', { membro: bad, duracao: '2h', motivo: 'tempo' }));
  assert.ok(actions.includes(`ban:${bad.id}`)); assert.equal(state.modTempBans.length, 1); ok('/tempban bane e agenda o desbanimento');
  await modCmd.handleModCommand(fakeI('timeout', { membro: bad, duracao: 'abc' }));
  assert.match(replied.embeds[0].data.title, /Duração inválida/); ok('duração inválida é recusada com exemplo');
  state.modTempBans[0].until = Date.now() - 1;
  await C.tickTempBans(guild);
  assert.ok(actions.includes(`unban:${bad.id}`)); assert.equal(state.modTempBans.length, 0); ok('ao vencer, o bot desbane sozinho e registra o caso');

  console.log('Automod');
  let deleted = 0;
  const msg = (content, member = badM) => ({ content, guild, member, author: member.user, channelId: '800', channel: { send: async () => ({ delete: async () => {} }), nsfw: false }, webhookId: null,
    mentions: { users: { size: 0 }, roles: { size: 0 }, everyone: false }, attachments: new Collection(), embeds: [], delete: async () => { deleted++; } });
  // o Mod chega desligado: nada é apagado até alguém ligar
  for (const t of ['porra', 'discord.gg/abc', 'ISSO É UM ABSURDO TOTAL GENTE', 'KKKKKKKKKKKKKKKK']) await automod.onMessage(msg(t));
  assert.equal(deleted, 0); ok('servidor novo: o Mod chega desligado e não apaga nada');
  const fresh = { mod: undefined };
  const def = getMod(fresh);
  assert.ok(!def.automodEnabled && !def.amCaps && !def.amFlood && !def.aiNsfw && !def.logMessages && def.warnKickAt === 0 && def.warnBanAt === 0 && def.warnTimeoutAt === 0);
  ok('padrão: filtros, IA, logs e punição automática por warns desligados');
  const old = { mod: { automodEnabled: true, amCaps: true, warnBanAt: 7 } }; // config da versão antiga
  assert.equal(getMod(old).automodEnabled, false); assert.equal(old.mod.warnBanAt, 0); ok('config antiga (que vinha ligada) volta para o padrão desligado');
  updateMod(state, { automodEnabled: true, amBadWords: true, badWordsAction: 'delete_warn', badWords: ['palavrafeia'], amCaps: true, capsAction: 'delete' });
  await automod.onMessage(msg('que PALAVRAFEIA isso'));
  assert.equal(deleted, 1); assert.equal(C.activeWarns(state, bad.id).length, 1); ok('palavra proibida: mensagem apagada e warn dado');
  await automod.onMessage(msg('oi, tudo bem com vocês?'));
  assert.equal(deleted, 1); ok('mensagem normal passa');
  await automod.onMessage(msg('p.u.t.a', modM));
  assert.equal(deleted, 1); ok('a staff (Gerenciar mensagens) é ignorada');
  updateMod(state, { amExemptChannelIds: ['800000000000000800'] });
  await automod.onMessage({ ...msg('palavrafeia'), channelId: '800000000000000800' });
  assert.equal(deleted, 1); ok('canal ignorado não passa pelo automod');
  assert.throws(() => updateMod(state, { linkWhitelist: ['não é domínio'] }), /domínios/); ok('Hub recusa domínio inválido');
  assert.throws(() => updateMod(state, { capsPercent: 10 }), /entre 50 e 100/); ok('Hub recusa limite fora da faixa');
  const before = deleted;
  for (const t of ['KKKKKKKKKKKKKKKKKKKK', 'HAHAHAHAHAHAHAHAHA', 'KKKKKKK 😂😂😂', 'RSRSRSRSRSRSRS']) await automod.onMessage(msg(t));
  assert.equal(deleted, before); ok('risadas em CAPS (KKKKK, HAHAHA) nunca contam como CAPS');
  await automod.onMessage(msg('ISSO AQUI É UM ABSURDO COMPLETO, NINGUÉM AGUENTA MAIS'));
  assert.equal(deleted, before + 1); ok('texto de verdade em CAPS é apagado');
  assert.equal(C.activeWarns(state, bad.id).length, 1); ok('cada filtro usa a sua punição (CAPS só apagou, sem warn)');
  const { applyPreset } = req('mod/config');
  const ps = { mod: undefined }; applyPreset(ps, 'leve');
  assert.ok(ps.mod.automodEnabled && ps.mod.amInvites && !ps.mod.amCaps && ps.mod.invitesAction === 'delete'); ok('pacote Leve liga só convites, palavrões e menções, sem punir');
  assert.throws(() => applyPreset(ps, 'xpto'), /desconhecido/); ok('pacote inexistente é recusado');

  console.log(`\nMOD: ${n} VERIFICAÇÕES OK`);
  process.exit(0);
})().catch((e) => { console.error('\nFALHOU:', e); process.exit(1); });
