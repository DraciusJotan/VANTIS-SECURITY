'use strict';

const { AuditLogEvent, PermissionFlagsBits: P, PermissionsBitField, MessageFlags, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const { getGuildState, saveGuildState } = require('./storage');
const { report, addIncident } = require('./incidents');
const lockdown = require('./lockdown');
const licensing = require('./licensing');
const autorestore = require('./autorestore');
const { BOT_NAME, COLORS, runPool, errMsg, truncate, isReactionMessage } = require('./util');
const ui = require('./ui');
const WL = require('./whitelist');
const M = require('./messages');
const { realEdit } = require('./edits');
const { canEditPerms } = require('./roleperms');
const { findScamHost } = require('./scamlinks');
const observe = require('./observe');
const undo = require('./undo');

/** Permissões que, concedidas de repente, indicam tomada de controle. */
const CRITICAL_BITS = P.Administrator | P.ManageGuild | P.ManageRoles | P.ManageWebhooks;
/** Permissões perigosas se dadas ao @everyone. */
const DANGEROUS_BITS = CRITICAL_BITS | P.ManageChannels | P.BanMembers | P.KickMembers | P.MentionEveryone | P.ModerateMembers;

let client = null;

// ---------------------------------------------------------------------------
// Janelas deslizantes em memória
// ---------------------------------------------------------------------------
const buckets = new Map();
const cooldowns = new Map();

function hit(key, windowMs, item = {}) {
  const now = Date.now();
  const arr = (buckets.get(key) || []).filter((e) => now - e.t <= windowMs);
  arr.push({ t: now, ...item });
  buckets.set(key, arr);
  return arr;
}

function clearBucket(key) {
  buckets.delete(key);
}

/** true se a chave disparou há menos de `ms`; caso contrário marca agora e devolve false. */
function onCooldown(key, ms) {
  const now = Date.now();
  const last = cooldowns.get(key);
  if (last && now - last < ms) return true;
  cooldowns.set(key, now);
  return false;
}

function sweep() {
  const cutoff = Date.now() - 60 * 60_000;
  for (const [k, arr] of buckets) if (!arr.length || arr[arr.length - 1].t < cutoff) buckets.delete(k);
  for (const [k, t] of cooldowns) if (t < cutoff) cooldowns.delete(k);
}

const lastHostile = new Map(); // guildId -> momento da última ação de um atacante

function init(c) {
  client = c;
  autorestore.init({
    botId: c.user.id,
    lastHostileAt: (guild) => lastHostile.get(guild.id) || 0,
    // Atacante "presente" = ainda está no servidor E ainda tem permissão para causar estrago.
    // Quem teve os cargos removidos continua no servidor, mas desarmado: não impede a restauração.
    hostilesPresent: (guild) =>
      activeHostileIds(guild).filter((id) => {
        const m = guild.members.cache.get(id);
        return Boolean(m && m.permissions?.any?.(P.Administrator | P.ManageChannels | P.ManageRoles | P.ManageGuild | P.ManageWebhooks | P.BanMembers | P.KickMembers));
      }),
  });
  setInterval(sweep, 5 * 60_000).unref();
}

function isExempt(guild, userId) {
  if (!userId) return true;
  if (userId === client?.user?.id || userId === guild.ownerId) return true;
  return WL.has(guild, userId);
}

// ---------------------------------------------------------------------------
// Atacantes identificados: por 30 min, toda ação deles é desfeita na hora.
//   'nuke'    → pego destruindo/criando em massa: também é punido de novo se continuar.
//   'suspect' → mexeu em algo protegido (ex.: nome do servidor): só tem as ações desfeitas.
// ---------------------------------------------------------------------------
const hostiles = new Map();
const HOSTILE_MS = 30 * 60_000;

function markHostile(guild, userId, level = 'nuke') {
  if (!userId || isExempt(guild, userId) || observe.active(guild)) return;
  lastHostile.set(guild.id, Date.now());
  const key = `${guild.id}:${userId}`;
  const cur = hostiles.get(key);
  hostiles.set(key, { until: Date.now() + HOSTILE_MS, level: cur?.level === 'nuke' ? 'nuke' : level });
}

/** Nível do atacante ('nuke' | 'suspect') ou false. */
function isHostile(guild, userId) {
  const key = `${guild.id}:${userId}`;
  const h = hostiles.get(key);
  if (!h || observe.active(guild)) return false;
  if (WL.has(guild, userId)) { hostiles.delete(key); return false; }
  if (h.until < Date.now()) {
    hostiles.delete(key);
    return false;
  }
  return h.level;
}

/** IDs dos atacantes ativos ('nuke') deste servidor. */
function activeHostileIds(guild) {
  const now = Date.now();
  const out = [];
  for (const [key, h] of hostiles) if (key.startsWith(`${guild.id}:`) && h.until > now && h.level === 'nuke') out.push(key.slice(guild.id.length + 1));
  return out;
}

/** Há algum atacante ativo (dentro dos 30 min) neste servidor? */
function hasActiveHostiles(guild) {
  const now = Date.now();
  for (const [key, h] of hostiles) if (key.startsWith(`${guild.id}:`) && h.until > now && h.level === 'nuke') return true;
  return false;
}

/** Staff de verdade: humano com permissão de moderação. Bot NUNCA conta como staff (bots de raid entram com Administrador). */
function isHumanStaff(member) {
  return Boolean(member && !member.user.bot && member.permissions.any(STAFF_BITS));
}

const permNames = (bits) => new PermissionsBitField(bits).toArray().join(', ');

// ---------------------------------------------------------------------------
// Modo de emergência
// ---------------------------------------------------------------------------

/**
 * Ataque confirmado: ativa o bloqueio (se configurado), roda a contenção específica
 * do ataque em paralelo, registra o incidente e alerta os administradores.
 */
async function triggerEmergency(guild, { type, summary, details = [], executorId = null, containment = null, why = null, would = [] }) {
  const { config } = getGuildState(guild.id);
  const actions = [];
  if (observe.active(guild)) {
    return onlyWatch(guild, { type, severity: 'critical', summary, details, executorId, why }, [
      ...(config.autoLockdown ? ['Ativaria o modo de emergência'] : []), ...would, ...(config.autoRestore ? ['Restauraria o último backup'] : [])]);
  }
  const back = []; // o que dá para devolver se foi engano

  const lockTask = (async () => {
    if (lockdown.isActive(guild.id)) return ['Modo de emergência já estava ativo'];
    if (!config.autoLockdown) return ['Emergência automática desligada — use /security lockdown se necessário'];
    const r = await lockdown.activate(guild, {
      reason: summary,
      byId: client.user.id,
      auto: true,
      durationMin: config.autoUnlockMin,
    });
    if (r.already || r.busy) return ['Modo de emergência já estava sendo ativado'];
    const since = getGuildState(guild.id).lockdown?.since;
    if (since) back.push({ k: 'lock', since });
    const out = [`Modo de emergência ativado: envio de mensagens bloqueado em ${r.locked}/${r.total} canais`, ...r.extras];
    if (config.autoUnlockMin > 0) out.push(`Desbloqueio automático em ${config.autoUnlockMin} min`);
    return out;
  })().catch((e) => [`Falha ao ativar o modo de emergência: ${errMsg(e)}`]);

  const containTask = containment ? containment(back).catch((e) => [`Falha na contenção: ${errMsg(e)}`]) : Promise.resolve([]);

  const [lockActions, containActions] = await Promise.all([lockTask, containTask]);
  actions.push(...lockActions, ...containActions);

  // Ataque neutralizado: agenda a restauração automática do backup de antes do ataque.
  if (getGuildState(guild.id).config.autoRestore) {
    autorestore.schedule(guild, type);
    back.push({ k: 'restore' });
    actions.push('Restauração automática agendada: assim que o ataque parar, o servidor volta ao último backup de antes dele');
  }

  // Evita uma enxurrada de alertas iguais durante o mesmo ataque.
  if (onCooldown(`emerg:${guild.id}:${type}`, 60_000)) {
    addIncident(guild, { type, severity: 'critical', summary, details, executorId, actions, why, undo: back });
    return;
  }
  await report(guild, { type, severity: 'critical', summary, details, executorId, actions, why, undo: back }, { ping: true });
}

/** Por que o VANTIS agiu: qual ajuste do Hub decidiu. */
const WHY = (section, key, text = null) => ({ section, key, text });

/** Modo de observação: só conta o que teria feito. */
async function onlyWatch(guild, data, would) {
  if (onCooldown(`obs:${guild.id}:${data.type}:${data.executorId || ''}`, 60_000)) return;
  await report(guild, { ...data, observed: true, actions: would.length ? would : ['Só avisaria'] });
}
const PUNISH = { none: 'Não puniria o responsável', strip: 'Tiraria os cargos do responsável', kick: 'Expulsaria o responsável', ban: 'Baniria o responsável' };

// ---------------------------------------------------------------------------
// Entradas
// ---------------------------------------------------------------------------

const nameShape = (n) => String(n).toLowerCase().replace(/[^\p{L}]/gu, '');
/** Grupo de contas novas parecidas com a última que entrou: 4 com o mesmo nome, ou 6 criadas em 48 horas. */
function cloneWave(joins, last, config) {
  const fresh = [...new Map(joins.filter((j) => j.ageDays < 30).map((j) => [j.id, j])).values()];
  if (!last || last.ageDays >= 30) return null;
  const shape = nameShape(last.name);
  const twins = shape.length >= 4 ? fresh.filter((j) => nameShape(j.name) === shape) : [];
  if (config.cloneNames && twins.length >= Math.max(3, config.cloneNames)) return { list: twins, why: 'com nomes quase iguais' };
  const batch = fresh.filter((j) => Math.abs(j.created - last.created) < 86_400_000);
  if (config.cloneBatch && batch.length >= Math.max(3, config.cloneBatch)) return { list: batch, why: 'criadas quase ao mesmo tempo' };
  return null;
}

async function onMemberAdd(member) {
  const guild = member.guild;
  const state = getGuildState(guild.id);
  const { config } = state;
  // antes de tudo: bot verificado entra na whitelist no mesmo instante
  if (WL.note(guild, member.user) && config.enabled && licensing.isActive(guild) && WL.has(guild, member.id)) {
    addIncident(guild, { type: 'bot_verified', severity: 'low', summary: `O bot verificado **${member.user.tag}** (\`${member.id}\`) entrou e foi para a whitelist.`, executorId: null, actions: ['Nada foi feito com ele'] });
  }
  if (!config.enabled || !licensing.isActive(guild) || isExempt(guild, member.id)) return;

  // Durante o bloqueio, ninguém novo entra.
  if (state.lockdown?.active && config.blockJoinsInLockdown) {
    const dm = ui
      .base('Aviso')
      .setTitle(`${guild.name} está temporariamente fechado`)
      .setDescription('O servidor está em modo de emergência e não aceita novos membros agora. Não é nada com você: tente entrar de novo mais tarde.')
      .setThumbnail(guild.iconURL({ size: 128 }));
    const out = M.build(guild, 'lockdownDm', M.varsOf(guild, member), { embeds: [dm] });
    if (out) await member.send(out).catch(() => {});
    await member.kick(`${BOT_NAME}: entrada bloqueada durante o modo de emergência`).catch(() => {});
    state.lockdown.blockedJoins = (state.lockdown.blockedJoins || 0) + 1;
    saveGuildState(guild.id);
    return;
  }

  // Bots não contam como "onda de entradas"; mas entram em quarentena se vierem com permissões perigosas.
  if (member.user.bot) return quarantineBot(member);

  const ageDays = (Date.now() - member.user.createdTimestamp) / 86_400_000;
  const joinKey = `join:${guild.id}`;
  const youngKey = `young:${guild.id}`;
  const joins = hit(joinKey, config.joinWindowSec * 1000, { id: member.id, ageDays });
  const young = ageDays < config.minAccountAgeDays ? hit(youngKey, config.newAccountWindowSec * 1000, { id: member.id, ageDays }) : [];

  let type = null;
  let wave = null;
  let why = null;
  let summary = '';
  if (joins.length >= config.joinLimit) {
    type = 'join_flood';
    why = WHY('entradas', 'joinLimit');
    wave = joins;
    summary = `${joins.length} membros entraram em ${config.joinWindowSec}s (limite: ${config.joinLimit}).`;
  } else if (young.length >= config.newAccountLimit) {
    type = 'suspicious_accounts';
    why = WHY('entradas', 'newAccountLimit');
    wave = young;
    summary = `${young.length} contas com menos de ${config.minAccountAgeDays} dias entraram em ${config.newAccountWindowSec}s (limite: ${config.newAccountLimit}).`;
  }
  // Contas em série: mesmo nome com números trocados, ou todas criadas quase juntas. Pega o raid lento, abaixo dos limites.
  const recent = hit(`clones:${guild.id}`, 5 * 60_000, { id: member.id, ageDays, name: member.user.username || '', created: member.user.createdTimestamp });
  if (!type) {
    const clones = cloneWave(recent, recent[recent.length - 1], config);
    if (clones) {
      type = 'suspicious_accounts';
      why = WHY('entradas', clones.why.startsWith('com nomes') ? 'cloneNames' : 'cloneBatch');
      wave = clones.list;
      summary = `${clones.list.length} contas ${clones.why} entraram em 5 minutos.`;
    }
  }
  if (!type) return;

  clearBucket(`clones:${guild.id}`);
  clearBucket(joinKey);
  clearBucket(youngKey);

  const details = wave.slice(0, 15).map((w) => `<@${w.id}> — conta com ${w.ageDays.toFixed(1)} dias`);
  const containment = async (back) => {
    if (config.raidJoinAction === 'none') return ['Membros da onda mantidos (ação configurada: nenhuma)'];
    const reason = `${BOT_NAME}: participou de uma onda de entradas (raid)`;
    const ids = [...new Set(wave.map((w) => w.id))].filter((id) => !isExempt(guild, id));
    const results = await runPool(ids, 5, async (id) => {
      if (config.raidJoinAction === 'ban') return guild.members.ban(id, { reason, deleteMessageSeconds: 3600 });
      const m = guild.members.cache.get(id) || (await guild.members.fetch(id).catch(() => null));
      if (m) await m.kick(reason);
    });
    const ok = results.filter((r) => r.ok).length;
    if (config.raidJoinAction === 'ban' && ok) back.push({ k: 'unban', userIds: ids });
    const verb = config.raidJoinAction === 'ban' ? 'banidos' : 'expulsos';
    return [`${ok}/${ids.length} membros da onda ${verb}`];
  };

  const would = config.raidJoinAction === 'none' ? [] : [`${config.raidJoinAction === 'ban' ? 'Baniria' : 'Expulsaria'} ${new Set(wave.map((w) => w.id)).size} membro(s) da onda`];
  await triggerEmergency(guild, { type, summary, details, containment, why, would });
}

// ---------------------------------------------------------------------------
// Registro de auditoria: canais, cargos, permissões, banimentos
// ---------------------------------------------------------------------------

const KIND_INFO = {
  channel_delete: { limitKey: 'channelDeleteLimit', noun: 'exclusões de canal/categoria' },
  channel_create: { limitKey: 'channelCreateLimit', noun: 'criações de canal' },
  role_create: { limitKey: 'roleCreateLimit', noun: 'criações de cargo' },
  role_delete: { limitKey: 'roleDeleteLimit', noun: 'exclusões de cargo' },
  perm_change: { limitKey: 'permChangeLimit', noun: 'alterações de permissão' },
  ban_kick: { limitKey: 'banKickLimit', noun: 'banimentos/expulsões' },
  webhook_create: { limitKey: 'webhookCreateLimit', noun: 'criações de webhook' },
  rename: { limitKey: 'renameLimit', noun: 'renomeações de canal/cargo' },
  emoji_delete: { limitKey: 'channelDeleteLimit', noun: 'exclusões de emoji/figurinha' },
};

function targetLabel(entry) {
  const nameChange = entry.changes?.find((c) => c.key === 'name');
  const name = nameChange?.new ?? nameChange?.old ?? entry.target?.name ?? entry.target?.username;
  return name ? `${name} (\`${entry.targetId}\`)` : `\`${entry.targetId}\``;
}

async function onAuditLogEntry(entry, guild) {
  const { config } = getGuildState(guild.id);
  if (!config.enabled || !licensing.isActive(guild)) return;
  const executorId = entry.executorId;
  if (entry.action === AuditLogEvent.BotAdd && executorId) rememberInviter(guild, entry.targetId, executorId);
  if (isExempt(guild, executorId)) return;

  const A = AuditLogEvent;

  // Atacante já identificado: tudo o que ele fizer é desfeito na hora.
  // Quem está só "em observação" continua sendo contado, para escalar para ataque se continuar.
  const hostileLevel = isHostile(guild, executorId);
  if (hostileLevel) {
    await counterHostile(guild, executorId, entry);
    if (hostileLevel === 'nuke' || entry.action === A.GuildUpdate) return;
  }

  // Durante o bloqueio, qualquer renomeação por não confiável é desfeita na hora.
  if (lockdown.isActive(guild.id) && (entry.action === A.ChannelUpdate || entry.action === A.RoleUpdate)) {
    const rv = renameRevert(entry);
    if (rv) await revertRename(guild, rv).catch(() => {});
  }

  switch (entry.action) {
    case A.ChannelDelete:
      return track(guild, executorId, 'channel_delete', entry);
    case A.ChannelCreate:
      return track(guild, executorId, 'channel_create', entry);
    case A.RoleCreate:
      return track(guild, executorId, 'role_create', entry);
    case A.RoleDelete:
      return track(guild, executorId, 'role_delete', entry);
    case A.MemberBanAdd:
    case A.MemberKick:
      return track(guild, executorId, 'ban_kick', entry);
    case A.WebhookCreate:
      return track(guild, executorId, 'webhook_create', entry);
    case A.EmojiDelete:
    case A.StickerDelete:
      return track(guild, executorId, 'emoji_delete', entry);
    case A.MemberPrune:
      return handlePrune(guild, executorId, entry);
    case A.GuildUpdate:
      return handleGuildUpdate(guild, executorId, entry);
    case A.ChannelUpdate: {
      const rv = renameRevert(entry);
      if (rv) return track(guild, executorId, 'rename', entry, { revert: rv });
      return;
    }
    case A.BotAdd:
      return handleBotAdd(guild, executorId, entry);
    case A.ChannelOverwriteCreate:
    case A.ChannelOverwriteUpdate:
    case A.ChannelOverwriteDelete:
      return track(guild, executorId, 'perm_change', entry);
    case A.RoleUpdate: {
      const rv = renameRevert(entry);
      if (rv) await track(guild, executorId, 'rename', entry, { revert: rv });
      const change = entry.changes?.find((c) => c.key === 'permissions');
      if (!change) return;
      await checkRolePermissions(guild, executorId, entry, change);
      return track(guild, executorId, 'perm_change', entry);
    }
    case A.MemberRoleUpdate: {
      const removed = entry.changes?.find((c) => c.key === '$remove')?.new || [];
      if (entry.targetId === client.user.id && removed.length) {
        return selfAttack(guild, executorId, {
          what: `removeu do VANTIS o(s) cargo(s) **${removed.map((r) => r.name).join(', ')}**`,
          fix: async () => {
            const me = guild.members.me;
            const back = removed.map((r) => guild.roles.cache.get(r.id)).filter((r) => r?.editable);
            if (!back.length) throw new Error('o cargo removido estava no mesmo nível ou acima do meu cargo mais alto restante');
            await me.roles.add(back, `${BOT_NAME}: cargo do bot de segurança devolvido`);
            return `Cargo(s) devolvido(s): ${back.map((r) => r.name).join(', ')}`;
          },
        });
      }
      const added = entry.changes?.find((c) => c.key === '$add')?.new || [];
      if (!added.length) return;
      await checkMemberRoleGrant(guild, executorId, entry, added);
      return track(guild, executorId, 'perm_change', entry);
    }
    default:
  }
}

async function track(guild, executorId, kind, entry, extra = {}) {
  const { config } = getGuildState(guild.id);
  const info = KIND_INFO[kind];
  const key = `act:${guild.id}:${executorId}:${kind}`;
  // Tudo o que a pessoa cria fica registrado por 10 min, para desfazer de uma vez se ela virar atacante.
  if (CREATION_KINDS.has(kind)) hit(`created:${guild.id}:${executorId}`, 10 * 60_000, { kind, targetId: entry.targetId });
  if (kind === 'rename' && extra.revert) hit(`renamed:${guild.id}:${executorId}`, 10 * 60_000, { revert: extra.revert });
  const events = hit(key, config.actionWindowSec * 1000, { targetId: entry.targetId, label: targetLabel(entry), ...extra });
  const limit = limitFor(guild, executorId, kind, config[info.limitKey]);
  if (events.length < limit) return;

  // Já contido há pouco: só desfaz a ação nova, sem novo alerta.
  if (!observe.active(guild) && onCooldown(`nuke:${guild.id}:${executorId}`, 30_000)) {
    await counterHostile(guild, executorId, entry);
    return;
  }
  clearBucket(key);
  markHostile(guild, executorId);

  const reason = `${BOT_NAME}: ${events.length} ${info.noun} em ${config.actionWindowSec}s`;
  const containment = async (back) => {
    const actions = [await punishExecutor(guild, executorId, config.executorAction, reason, back)];
    actions.push(...(await undoEverything(guild, executorId)));
    actions.push('Responsável marcado como atacante por 30 min: qualquer nova ação dele é desfeita na hora');
    if (kind === 'channel_delete' || kind === 'role_delete') {
      actions.push('Para recriar o que foi apagado use /backup restore');
    }
    return actions;
  };

  await triggerEmergency(guild, {
    type: kind,
    summary: `<@${executorId}> fez ${events.length} ${info.noun} em ${config.actionWindowSec}s (limite: ${limit}).`,
    details: events.slice(0, 15).map((e) => e.label),
    executorId,
    containment,
    why: WHY('protecao', info.limitKey, limit < config[info.limitKey] ? 'O limite é menor porque este bot chegou há menos de 24 horas.' : null),
    would: [PUNISH[config.executorAction], ...(CREATION_KINDS.has(kind) && config.undoCreations ? ['Apagaria o que a pessoa criou'] : []), ...(kind === 'rename' ? ['Voltaria os nomes antigos'] : [])],
  });
}


const CREATION_KINDS = new Set(['channel_create', 'role_create', 'webhook_create']);

async function undoCreation(guild, kind, targetId) {
  const reason = `${BOT_NAME}: desfazendo criação em massa`;
  if (kind === 'webhook_create') {
    const hooks = await guild.fetchWebhooks().catch(() => null);
    const hook = hooks?.get(targetId);
    if (hook) return Boolean(await hook.delete(reason));
    return false;
  }
  if (kind === 'channel_create') {
    const ch = guild.channels.cache.get(targetId);
    if (ch?.deletable) return Boolean(await ch.delete(reason));
  } else if (kind === 'role_create') {
    const role = guild.roles.cache.get(targetId);
    if (role?.editable && !role.managed) return Boolean(await role.delete(reason));
  }
  return false;
}

/** Aplica a medida configurada ao responsável. Devolve uma descrição do que foi feito. */
async function punishExecutor(guild, userId, action, reason, back = []) {
  if (WL.has(guild, userId)) return 'Nenhuma ação: a conta está na whitelist';
  if (action === 'none') return 'Nenhuma ação contra o responsável (configurado para só alertar)';
  if (action === 'ban') {
    return guild.members
      .ban(userId, { reason })
      .then(() => { back.push({ k: 'unban', userIds: [userId] }); return 'Responsável banido'; })
      .catch((e) => `Falha ao banir o responsável: ${errMsg(e)}`);
  }
  const member = await guild.members.fetch(userId).catch(() => null);
  if (!member) return 'Responsável não está mais no servidor';

  if (action === 'kick' || member.user.bot) {
    if (!member.kickable) return 'Falha: não consegui expulsar o responsável (o cargo dele está acima do meu). Arraste o cargo do VANTIS para o topo da lista de cargos!';
    return member
      .kick(reason)
      .then(() => (member.user.bot && action === 'strip' ? 'Responsável é um bot: expulso (cargos de bot não podem ser removidos)' : 'Responsável expulso'))
      .catch((e) => `Falha ao expulsar o responsável: ${errMsg(e)}`);
  }

  // strip: remove todos os cargos que o bot consegue gerenciar
  const keep = member.roles.cache.filter((r) => r.id !== guild.id && (r.managed || !r.editable));
  const removable = member.roles.cache.filter((r) => r.id !== guild.id && !r.managed && r.editable);
  if (!removable.size) {
    return keep.size
      ? 'Não consegui remover os cargos do responsável (estão acima do meu cargo)'
      : 'Responsável não tinha cargos para remover';
  }
  return member.roles
    .set([...keep.keys()], reason)
    .then(() => { back.push({ k: 'roles', userId, roleIds: [...removable.keys()] }); return `Removidos ${removable.size} cargos do responsável${keep.size ? ` (${keep.size} acima do meu cargo ficaram)` : ''}`; })
    .catch((e) => `Falha ao remover os cargos do responsável: ${errMsg(e)}`);
}

async function checkRolePermissions(guild, executorId, entry, change) {
  const { config } = getGuildState(guild.id);
  const oldBits = BigInt(change.old ?? 0);
  const newBits = BigInt(change.new ?? 0);
  const gained = newBits & ~oldBits;
  const isEveryone = entry.targetId === guild.id;
  const myRoleIds = new Set(guild.members.me?.roles.cache.keys() || []);
  if (myRoleIds.has(entry.targetId) && oldBits & ~newBits) {
    const role = guild.roles.cache.get(entry.targetId);
    return selfAttack(guild, executorId, {
      what: `tirou permissões do cargo **${role?.name || entry.targetId}** do VANTIS (**${permNames(oldBits & ~newBits)}**)`,
      fix: async () => {
        if (!role?.editable) throw new Error('o cargo está no mesmo nível ou acima do meu, então só quem está acima pode devolver');
        await role.setPermissions(oldBits, `${BOT_NAME}: permissões do bot de segurança restauradas`);
        return 'Permissões do meu cargo restauradas';
      },
    });
  }
  const suspicious = gained & (isEveryone ? DANGEROUS_BITS : CRITICAL_BITS);
  if (!suspicious) return;

  const role = guild.roles.cache.get(entry.targetId);
  const actions = [];
  const why = WHY('protecao', 'revertDangerousPerms');
  const summary = `<@${executorId}> concedeu **${permNames(suspicious)}** ao cargo ${isEveryone ? '@everyone' : `<@&${entry.targetId}>`}.`;
  const severity = suspicious & P.Administrator || isEveryone ? 'high' : 'medium';
  if (observe.active(guild)) return onlyWatch(guild, { type: 'dangerous_perm', severity, summary, executorId, why }, config.revertDangerousPerms ? ['Voltaria as permissões do cargo'] : []);
  const back = [];
  if (config.revertDangerousPerms) {
    if (canEditPerms(guild, role)) {
      await role
        .setPermissions(oldBits, `${BOT_NAME}: permissão perigosa revertida`)
        .then(() => { actions.push('Permissões do cargo revertidas'); if (!isEveryone) back.push({ k: 'perm', roleId: role.id, bits: String(gained) }); })
        .catch((e) => actions.push(`Falha ao reverter: ${errMsg(e)}`));
    } else {
      actions.push('Não consegui reverter (cargo acima do meu)');
    }
  }
  await report(
    guild,
    {
      type: 'dangerous_perm',
      severity,
      summary,
      executorId,
      actions,
      why,
      undo: back,
    },
    { ping: true },
  );
}

async function checkMemberRoleGrant(guild, executorId, entry, added) {
  const { config } = getGuildState(guild.id);
  const critical = added
    .map((r) => guild.roles.cache.get(r.id))
    .filter((r) => r && r.permissions.bitfield & CRITICAL_BITS);
  if (!critical.length) return;

  const actions = [];
  const back = [];
  const why = WHY('protecao', 'revertDangerousPerms');
  const summary = `<@${executorId}> deu a <@${entry.targetId}> cargo(s) com permissão crítica: ${critical.map((r) => `<@&${r.id}>`).join(', ')}.`;
  if (observe.active(guild)) return onlyWatch(guild, { type: 'dangerous_perm', severity: 'high', summary, executorId, why }, config.revertDangerousPerms && !WL.has(guild, entry.targetId) ? ['Tiraria o cargo de quem recebeu'] : []);
  if (WL.has(guild, entry.targetId)) actions.push('Cargo mantido: quem recebeu está na whitelist');
  else if (config.revertDangerousPerms) {
    const member = await guild.members.fetch(entry.targetId).catch(() => null);
    const removable = critical.filter((r) => r.editable);
    if (member && removable.length) {
      await member.roles
        .remove(removable, `${BOT_NAME}: cargo com permissão crítica concedido por alguém fora da whitelist`)
        .then(() => { actions.push(`Cargo(s) removido(s) de <@${entry.targetId}>: ${removable.map((r) => r.name).join(', ')}`); back.push({ k: 'roles', userId: entry.targetId, roleIds: removable.map((r) => r.id) }); })
        .catch((e) => actions.push(`Falha ao remover cargo: ${errMsg(e)}`));
    } else {
      actions.push('Não consegui remover o cargo (acima do meu ou membro saiu)');
    }
  }
  await report(
    guild,
    {
      type: 'dangerous_perm',
      severity: 'high',
      summary,
      executorId,
      actions,
      why,
      undo: back,
    },
    { ping: true },
  );
}

// ---- bots novos: quem convidou decide o tratamento
const inviters = new Map(); // guild:bot -> { by, at }
const judged = new Set(); // guild:bot já tratado por handleBotAdd

function rememberInviter(guild, botId, by) {
  const k = `${guild.id}:${botId}`;
  inviters.set(k, { by, at: Date.now() });
  judged.delete(k);
  if (inviters.size > 2000) inviters.delete(inviters.keys().next().value);
}

/** Quem convidou este bot? Espera o registro de auditoria e, se não chegar, consulta. null = não deu para saber. */
async function inviterOf(guild, botId) {
  const k = `${guild.id}:${botId}`;
  const known = () => { const r = inviters.get(k); return r && Date.now() - r.at < 10 * 60_000 ? r.by : null; };
  for (let i = 0; i < 4 && !known(); i++) await new Promise((r) => setTimeout(r, 500));
  if (known()) return known();
  const logs = await guild.fetchAuditLogs?.({ type: AuditLogEvent.BotAdd, limit: 5 }).catch(() => null);
  const e = logs?.entries?.find((x) => x.targetId === botId && Date.now() - (x.createdTimestamp || 0) < 10 * 60_000);
  return e?.executorId || null;
}

/** Bot adicionado por alguém fora da whitelist: fica sem permissões perigosas até alguém decidir no alerta. */
async function handleBotAdd(guild, executorId, entry) {
  const { config } = getGuildState(guild.id);
  if (!config.blockBotAdds) return;
  const botId = entry.targetId;
  if (botId === client.user.id || WL.has(guild, botId) || isApproved(guild, botId)) return;
  const k = `${guild.id}:${botId}`;
  if (judged.has(k)) return;
  judged.add(k);
  if (judged.size > 2000) judged.delete(judged.values().next().value);
  const member = await guild.members.fetch(botId).catch(() => null);
  if (!member || WL.has(guild, botId)) return; // já saiu, ou é verificado pelo Discord e está na whitelist
  await applyQuarantine(member, executorId, { always: true });
}

// ---------------------------------------------------------------------------
// Contra-ataque: desfazer ações de atacantes, renomeações e mudanças no servidor
// ---------------------------------------------------------------------------

/** Dados para desfazer uma renomeação de canal/cargo, ou null se o nome não mudou. */
function renameRevert(entry) {
  const c = entry.changes?.find((x) => x.key === 'name');
  if (!c || c.old === undefined || c.old === null || c.old === c.new) return null;
  const kind = entry.action === AuditLogEvent.RoleUpdate ? 'role' : 'channel';
  return { kind, id: entry.targetId, name: c.old };
}

async function revertRename(guild, rv) {
  const reason = `${BOT_NAME}: renomeação desfeita`;
  if (rv.kind === 'channel') {
    const ch = guild.channels.cache.get(rv.id);
    if (ch && ch.name !== rv.name && ch.manageable) {
      await ch.setName(rv.name, reason);
      return true;
    }
  } else {
    const role = guild.roles.cache.get(rv.id);
    if (role && role.name !== rv.name && role.editable) {
      await role.setName(rv.name, reason);
      return true;
    }
  }
  return false;
}

/** Desfaz tudo o que o atacante criou/renomeou nos últimos 10 minutos. */
async function undoEverything(guild, executorId) {
  const { config } = getGuildState(guild.id);
  const out = [];
  const createdKey = `created:${guild.id}:${executorId}`;
  if (config.undoCreations) {
    const created = [...new Map((buckets.get(createdKey) || []).map((c) => [c.targetId, c])).values()];
    if (created.length) {
      const res = await runPool(created, 4, (c) => undoCreation(guild, c.kind, c.targetId));
      out.push(`${res.filter((r) => r.ok && r.value).length}/${created.length} canais/cargos/webhooks criados pelo responsável foram apagados`);
    }
    clearBucket(createdKey);
  }
  const renamedKey = `renamed:${guild.id}:${executorId}`;
  const first = new Map();
  for (const r of buckets.get(renamedKey) || []) if (!first.has(r.revert.id)) first.set(r.revert.id, r.revert);
  if (first.size) {
    const res = await runPool([...first.values()], 3, (rv) => revertRename(guild, rv));
    out.push(`${res.filter((r) => r.ok && r.value).length} renomeação(ões) de canal/cargo desfeita(s)`);
  }
  clearBucket(renamedKey);
  return out;
}

// Configurações do servidor que voltam ao valor anterior se um não confiável mexer.
const GUILD_FIELDS = {
  name: ['name', 'nome'],
  description: ['description', 'descrição'],
  verification_level: ['verificationLevel', 'nível de verificação'],
  explicit_content_filter: ['explicitContentFilter', 'filtro de conteúdo'],
  default_message_notifications: ['defaultMessageNotifications', 'notificações padrão'],
  afk_timeout: ['afkTimeout', 'tempo de AFK'],
  afk_channel_id: ['afkChannel', 'canal AFK'],
  system_channel_id: ['systemChannel', 'canal do sistema'],
  rules_channel_id: ['rulesChannel', 'canal de regras'],
  public_updates_channel_id: ['publicUpdatesChannel', 'canal de atualizações'],
  preferred_locale: ['preferredLocale', 'idioma'],
};
const GUILD_IMAGES = {
  icon_hash: ['icon', 'icons', 'ícone'],
  banner_hash: ['banner', 'banners', 'banner'],
  splash_hash: ['splash', 'splashes', 'imagem de convite'],
  discovery_splash_hash: ['discoverySplash', 'discovery-splashes', 'imagem de descoberta'],
};

/** Volta as configurações alteradas na entrada de auditoria. Devolve os nomes do que foi desfeito. */
async function revertGuildSettings(guild, entry, actions) {
  const edits = [];
  for (const c of entry.changes || []) {
    if (GUILD_FIELDS[c.key]) {
      const [field, label] = GUILD_FIELDS[c.key];
      if (c.old === undefined) continue;
      edits.push({ data: { [field]: c.old }, label });
    } else if (GUILD_IMAGES[c.key]) {
      const [field, folder, label] = GUILD_IMAGES[c.key];
      const url = c.old ? `https://cdn.discordapp.com/${folder}/${guild.id}/${c.old}.${String(c.old).startsWith('a_') ? 'gif' : 'png'}?size=4096` : null;
      edits.push({ data: { [field]: url }, label });
    }
  }
  if (!edits.length) return [];
  const reason = `${BOT_NAME}: alteração do servidor desfeita`;
  try {
    await guild.edit({ ...Object.assign({}, ...edits.map((e) => e.data)), reason });
    actions.push(`Desfeito: ${edits.map((e) => e.label).join(', ')}`);
  } catch {
    // Alguma opção exige boost ou foi recusada: tenta uma por uma.
    for (const e of edits) {
      await guild
        .edit({ ...e.data, reason })
        .then(() => actions.push(`Desfeito: ${e.label}`))
        .catch((err) => actions.push(`Falha ao desfazer ${e.label}: ${errMsg(err)}`));
    }
  }
  return edits.map((e) => e.label);
}

async function handleGuildUpdate(guild, executorId, entry) {
  const { config } = getGuildState(guild.id);
  if (!config.protectServerSettings) return;
  const actions = [];
  const why = WHY('protecao', 'protectServerSettings');
  if (observe.active(guild)) {
    const names = (entry.changes || []).map((c) => GUILD_FIELDS[c.key]?.[1] || GUILD_IMAGES[c.key]?.[2]).filter(Boolean);
    if (names.length) await onlyWatch(guild, { type: 'guild_update', severity: 'high', summary: `<@${executorId}> alterou **${names.join(', ')}** do servidor sem estar na whitelist.`, executorId, why }, ['Voltaria como estava']);
    return;
  }
  const labels = await revertGuildSettings(guild, entry, actions);
  if (!labels.length) return;
  // imagens não dão para refazer: o Discord apaga a nova quando a antiga volta
  const data = Object.fromEntries((entry.changes || []).filter((c) => GUILD_FIELDS[c.key] && c.old !== undefined && c.new !== undefined).map((c) => [GUILD_FIELDS[c.key][0], c.new]));
  const redo = Object.keys(data).length ? [{ k: 'guild', data }] : [];
  markHostile(guild, executorId, 'suspect');
  actions.push('Responsável em observação por 30 min: outras mudanças dele serão desfeitas');
  const nameChange = entry.changes?.find((c) => c.key === 'name');
  await report(
    guild,
    {
      type: 'guild_update',
      severity: 'high',
      summary: `<@${executorId}> alterou **${labels.join(', ')}** do servidor sem estar na whitelist.`,
      details: nameChange ? [`Nome: "${nameChange.old}" → "${nameChange.new}"`] : [],
      executorId,
      actions,
      why,
      undo: redo,
    },
    { ping: true },
  );
}

/** Expulsão em massa por "limpeza" (prune): uma única ação que pode remover centenas de membros. */
async function handlePrune(guild, executorId, entry) {
  const removed = Number(entry.extra?.removed ?? entry.extra?.membersRemoved ?? 0);
  if (removed < 5) return;
  const { config } = getGuildState(guild.id);
  markHostile(guild, executorId, 'nuke');
  await triggerEmergency(guild, {
    type: 'prune',
    summary: `<@${executorId}> expulsou **${removed} membros** de uma vez usando a limpeza de membros.`,
    executorId,
    why: WHY('protecao', 'executorAction'),
    would: [PUNISH[config.executorAction]],
    containment: async (back) => [await punishExecutor(guild, executorId, config.executorAction, `${BOT_NAME}: limpeza de membros em massa`, back)],
  });
}

/** Ação de um atacante já identificado: desfaz na hora e tenta puni-lo de novo. */
async function counterHostile(guild, executorId, entry) {
  const A = AuditLogEvent;
  lastHostile.set(guild.id, Date.now());
  const level = isHostile(guild, executorId);
  const done = [];
  try {
    switch (entry.action) {
      case A.ChannelCreate:
        if (await undoCreation(guild, 'channel_create', entry.targetId)) done.push('Canal criado foi apagado');
        break;
      case A.RoleCreate:
        if (await undoCreation(guild, 'role_create', entry.targetId)) done.push('Cargo criado foi apagado');
        break;
      case A.WebhookCreate:
        if (await undoCreation(guild, 'webhook_create', entry.targetId)) done.push('Webhook criado foi apagado');
        break;
      case A.ChannelUpdate:
      case A.RoleUpdate: {
        const rv = renameRevert(entry);
        if (rv && (await revertRename(guild, rv))) done.push(`Renomeação desfeita ("${rv.name}")`);
        const perm = entry.action === A.RoleUpdate && entry.changes?.find((c) => c.key === 'permissions');
        const role = perm && guild.roles.cache.get(entry.targetId);
        if (canEditPerms(guild, role)) {
          await role.setPermissions(BigInt(perm.old ?? 0), `${BOT_NAME}: ação de atacante desfeita`);
          done.push(`Permissões do cargo ${role.name} revertidas`);
        }
        break;
      }
      case A.GuildUpdate:
        await revertGuildSettings(guild, entry, done);
        break;
      case A.MemberRoleUpdate: {
        const added = (entry.changes?.find((c) => c.key === '$add')?.new || []).map((r) => guild.roles.cache.get(r.id)).filter((r) => r?.editable);
        const member = added.length && !WL.has(guild, entry.targetId) && (await guild.members.fetch(entry.targetId).catch(() => null));
        if (member) {
          await member.roles.remove(added, `${BOT_NAME}: ação de atacante desfeita`);
          done.push(`Cargo(s) dado(s) por ele removido(s) de <@${entry.targetId}>`);
        }
        break;
      }
      case A.BotAdd: {
        const bot = await guild.members.fetch(entry.targetId).catch(() => null);
        if (bot?.kickable && !WL.has(guild, bot.id)) {
          await bot.kick(`${BOT_NAME}: bot adicionado por atacante`);
          done.push('Bot adicionado por ele foi expulso');
        }
        break;
      }
      default:
    }
  } catch (e) {
    done.push(`Falha ao desfazer: ${errMsg(e)}`);
  }

  // Se a primeira punição falhou (ex.: cargo acima do nosso), tenta de novo — no máx. a cada 30s.
  if (level === 'nuke' && !onCooldown(`repunish:${guild.id}:${executorId}`, 30_000)) {
    const { config } = getGuildState(guild.id);
    if (config.executorAction !== 'none') done.push(await punishExecutor(guild, executorId, config.executorAction, `${BOT_NAME}: atacante continuou agindo`));
  }
  if (done.length && !onCooldown(`hostilelog:${guild.id}:${executorId}`, 60_000)) {
    addIncident(guild, {
      type: 'hostile_action',
      severity: 'high',
      summary: `<@${executorId}> (já identificado como atacante) continuou agindo; o bot desfez as ações.`,
      executorId,
      actions: done,
    });
  }
}

/** Canal criado: se o servidor está em bloqueio, já nasce bloqueado. */
async function onChannelCreate(channel) {
  if (!channel.guild || !licensing.isActive(channel.guild)) return;
  await lockdown.lockNewChannel(channel);
}


// ---------------------------------------------------------------------------
// Proteção do próprio VANTIS e quarentena de bots novos
// ---------------------------------------------------------------------------

/**
 * Alguém tentou desarmar o VANTIS (tirou permissões ou cargos dele). Trata como ataque:
 * marca como atacante, pune, tenta desfazer, ativa a emergência e avisa o dono por DM.
 */
async function selfAttack(guild, executorId, { what, fix }) {
  const { config } = getGuildState(guild.id);
  markHostile(guild, executorId, 'nuke');
  await triggerEmergency(guild, {
    type: 'self_attack',
    summary: `<@${executorId}> ${what}. Isso costuma ser o primeiro passo de um ataque.`,
    executorId,
    why: WHY('protecao', 'executorAction'),
    would: [PUNISH[config.executorAction === 'none' ? 'strip' : config.executorAction], 'Pegaria as permissões de volta'],
    containment: async (back) => {
      const actions = [await punishExecutor(guild, executorId, config.executorAction === 'none' ? 'strip' : config.executorAction, `${BOT_NAME}: tentou desarmar o bot de segurança`, back)];
      try {
        actions.push(await fix());
      } catch (e) {
        actions.push(`Falha ao desfazer: ${errMsg(e)}`);
      }
      return actions;
    },
  });
}

/** Mudança nas permissões do próprio VANTIS (pega também o que não aparece no registro de auditoria). */
async function onSelfUpdate(oldMember, newMember) {
  if (!client || newMember.id !== client.user.id) return;
  const guild = newMember.guild;
  const lost = oldMember.permissions.has(P.Administrator) && !newMember.permissions.has(P.Administrator);
  if (!lost || onCooldown(`selfperm:${guild.id}`, 10 * 60_000)) return;
  const owner = await guild.fetchOwner().catch(() => null);
  const embed = ui
    .raid('Alerta de segurança')
    .setTitle('O VANTIS perdeu a permissão de Administrador')
    .setDescription(`Em **${guild.name}**, o VANTIS não consegue mais bloquear o servidor nem desfazer ataques.`)
    .addFields(ui.field('Se não foi você', ui.steps([
      'Devolva **Administrador** ao cargo do VANTIS',
      'Deixe o cargo dele no **topo** da lista (assim só o Owner do Servidor mexe nele)',
      'Revise quem tem Administrador',
    ])));
  await owner?.send({ embeds: [embed] }).catch(() => {});
}

/** Permissões que um bot recém-chegado não mantém sem estar na lista de confiáveis. */
const QUARANTINE_BITS =
  P.Administrator | P.ManageGuild | P.ManageRoles | P.ManageChannels | P.ManageWebhooks | P.BanMembers | P.KickMembers |
  P.MentionEveryone | P.ModerateMembers | P.ManageMessages | (P.ManageGuildExpressions ?? 0n);

/** Bot aprovado num alerta: mantém as permissões, mas continua vigiado (diferente de "confiável", que é ignorado). */
const isApproved = (guild, botId) => Boolean(getGuildState(guild.id).approvedBots?.includes(botId));

async function quarantineBot(member) {
  const guild = member.guild;
  const { config } = getGuildState(guild.id);
  if (member.id === client.user.id || WL.has(guild, member.id) || isApproved(guild, member.id)) return;
  if (!config.quarantineBots && !config.blockBotAdds) return;
  const by = await inviterOf(guild, member.id);
  // Convidado pelo Owner ou por alguém de confiança: foi de propósito. Só registra; o bot continua vigiado.
  if (by && isExempt(guild, by)) {
    const role = await botRoleOf(member);
    const bits = role ? role.permissions.bitfield & QUARANTINE_BITS : 0n;
    if (bits) addIncident(guild, { type: 'bot_allowed', severity: 'low', summary: `<@${by}> adicionou o bot **${member.user.tag}** (\`${member.id}\`).`, executorId: by, actions: [`Permissões mantidas: ${permNames(bits)}`, 'Vigiado com limites mais rígidos por 24 horas'] });
    return;
  }
  if (by && config.blockBotAdds) return handleBotAdd(guild, by, { targetId: member.id, target: member.user });
  if (config.quarantineBots) await applyQuarantine(member, by);
}

async function botRoleOf(member) {
  const { guild } = member;
  // O cargo gerenciado do bot pode chegar um instante depois do próprio bot.
  const get = () => guild.roles.botRoleFor?.(member.user) || member.roles.botRole;
  let role = get();
  for (let i = 0; !role && i < 5; i++) {
    await new Promise((r) => setTimeout(r, 800));
    await guild.roles.fetch().catch(() => {});
    role = get();
  }
  return role || null;
}

/** Cada cargo do bot com permissão perigosa: tira as permissões do cargo dele e retira os cargos comuns. */
async function applyQuarantine(member, by, { always = false } = {}) {
  const guild = member.guild;
  if (WL.has(guild, member.id)) return;
  await botRoleOf(member);
  const roles = new Map();
  const own = guild.roles.botRoleFor?.(member.user) || member.roles.botRole;
  if (own) roles.set(own.id, own);
  for (const r of member.roles.cache?.values?.() || []) if (r.id !== guild.id) roles.set(r.id, r);
  const bad = [...roles.values()].filter((r) => r.permissions.bitfield & QUARANTINE_BITS);
  if (!bad.length && !always) return;
  const why = WHY('protecao', always ? 'blockBotAdds' : 'quarantineBots');
  if (observe.active(guild)) {
    return onlyWatch(guild, { type: 'bot_quarantine', severity: 'medium', summary: `O bot **${member.user.tag}** (\`${member.id}\`) entrou${by ? `, convidado por <@${by}>, que não está na whitelist` : ''}.`, executorId: by || member.id, why }, bad.length ? ['Tiraria as permissões perigosas do bot até alguém decidir'] : []);
  }

  const actions = [];
  const saved = [];
  const stuck = [];
  for (const role of bad) {
    const bits = role.permissions.bitfield & QUARANTINE_BITS;
    try {
      if (role.managed || role.id === own?.id) {
        if (!canEditPerms(guild, role)) { stuck.push(role); continue; }
        await role.setPermissions(role.permissions.bitfield & ~QUARANTINE_BITS, `${BOT_NAME}: quarentena de bot novo`);
        saved.push({ roleId: role.id, bits: String(bits) });
        actions.push(`Removido do cargo **${role.name}**: ${permNames(bits)}`);
      } else {
        if (!role.editable) { stuck.push(role); continue; }
        await member.roles.remove(role, `${BOT_NAME}: quarentena de bot novo`);
        saved.push({ roleId: role.id, given: true });
        actions.push(`Cargo **${role.name}** retirado do bot`);
      }
    } catch (e) {
      stuck.push(role);
      actions.push(`Falha no cargo **${role.name}**: ${errMsg(e)}`);
    }
  }
  // Não deu para desarmar: um bot perigoso e desconhecido não fica solto.
  if (stuck.length) {
    if (member.kickable) {
      await member.kick(`${BOT_NAME}: bot perigoso que não deu para pôr em quarentena`)
        .then(() => actions.push('Bot expulso, porque não deu para tirar todas as permissões'))
        .catch((e) => actions.push(`Falha ao expulsar o bot: ${errMsg(e)}`));
    } else {
      const me = guild.members.me;
      const above = me?.roles?.highest?.comparePositionTo && stuck.some((r) => me.roles.highest.comparePositionTo(r) <= 0);
      actions.push(above ? 'Falha: o bot tem cargo acima do meu. Arraste o cargo do VANTIS para o topo ou expulse o bot' : 'Falha: faltou permissão para agir. Confira se o VANTIS tem Administrador');
    }
  }
  const state = getGuildState(guild.id);
  if (saved.length) {
    (state.botQuarantine ??= {})[member.id] = { at: Date.now(), name: member.user.tag, saved };
    saveGuildState(guild.id);
  }
  const severity = stuck.length ? 'high' : 'medium';
  const what = bad.length ? `entrou com permissões perigosas: **${permNames(bad.reduce((a, r) => a | (r.permissions.bitfield & QUARANTINE_BITS), 0n) || saved.reduce((a, x) => a | BigInt(x.bits || 0), 0n))}**` : 'entrou sem permissões perigosas';
  const id = `${guild.id}|${member.id}`;
  await report(
    guild,
    {
      type: 'bot_quarantine',
      severity,
      summary: `O bot **${member.user.tag}** (\`${member.id}\`) ${what}.${by ? ` Convidado por <@${by}>, que não está na whitelist.` : ' Não deu para saber quem convidou.'}`,
      executorId: by || member.id,
      actions,
      why,
    },
    {
      ping: true,
      components: [new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(`vbot|ok|${id}`).setLabel('Liberar o bot').setStyle(ButtonStyle.Success),
        new ButtonBuilder().setCustomId(`vbot|kick|${id}`).setLabel('Expulsar o bot').setStyle(ButtonStyle.Danger),
      )],
    },
  );
}

/** Botões do alerta (no canal de logs ou na DM do Owner). Devolve true se era daqui. */
const undoIncident = (guild, id, by) => undo.run(guild, id, by, (g, who) => hostiles.delete(`${g.id}:${who}`));

async function onUndo(interaction) {
  const [, guildId, incidentId] = interaction.customId.split('|');
  await interaction.deferReply(interaction.guildId ? { flags: MessageFlags.Ephemeral } : {});
  const say = (content) => interaction.editReply({ content: truncate(content, 1900), allowedMentions: { parse: [] } });
  const guild = client.guilds?.cache.get(guildId);
  if (!guild || (interaction.guildId && interaction.guildId !== guildId)) { await say('Não encontrei este servidor.'); return true; }
  if (!isExempt(guild, interaction.user.id)) { await say('Só o Owner do Servidor e quem está na whitelist podem desfazer.'); return true; }
  try {
    const { done, failed } = await undoIncident(guild, incidentId, interaction.user.id);
    await say(`${failed.length ? 'Desfeito em parte. Clique de novo para tentar o resto.' : 'Desfeito.'}\n${ui.bullets([...done, ...failed.map((f) => `Não deu: ${f}`)])}\n-# Para não acontecer de novo com essa conta, coloque-a em Hub → Acesso → Whitelist.`);
  } catch (e) { await say(errMsg(e)); }
  return true;
}

async function onButton(interaction) {
  if (interaction.customId?.startsWith('vundo|')) return onUndo(interaction);
  if (!interaction.customId?.startsWith('vbot|')) return false;
  const [, what, guildId, botId] = interaction.customId.split('|');
  await interaction.deferReply(interaction.guildId ? { flags: MessageFlags.Ephemeral } : {});
  const say = (content) => interaction.editReply({ content, allowedMentions: { parse: [] } });
  const guild = client.guilds?.cache.get(guildId);
  if (!guild || (interaction.guildId && interaction.guildId !== guildId)) { await say('Não encontrei este servidor.'); return true; }
  if (!isExempt(guild, interaction.user.id)) { await say('Só o Owner do Servidor e quem está na whitelist podem decidir.'); return true; }
  const state = getGuildState(guild.id);
  const member = await guild.members.fetch(botId).catch(() => null);
  if (what === 'kick' && WL.has(guild, botId)) { await say(WL.DENIED); return true; }
  if (what === 'kick') {
    if (!member) await say('O bot já saiu do servidor.');
    else {
      const done = await member.kick(`${BOT_NAME}: expulso por ${interaction.user.id}`).then(() => true, (e) => errMsg(e));
      await say(done === true ? 'Bot expulso.' : `Não consegui expulsar: ${done}`);
      if (done !== true) return true;
    }
    if (state.botQuarantine) delete state.botQuarantine[botId];
    saveGuildState(guild.id);
    return true;
  }
  state.approvedBots = [...new Set([...(state.approvedBots || []), botId])].slice(-200);
  hostiles.delete(`${guild.id}:${botId}`);
  if (!member) { saveGuildState(guild.id); await say('Bot liberado. Ele não está no servidor: convide de novo.'); return true; }
  const failed = [];
  const left = [];
  for (const x of state.botQuarantine?.[botId]?.saved || []) {
    const role = guild.roles.cache.get(x.roleId);
    if (!role) continue; // o cargo não existe mais
    const why = `${BOT_NAME}: bot liberado por ${interaction.user.id}`;
    try {
      if (x.given) await member.roles.add(role, why);
      else await role.setPermissions(role.permissions.bitfield | BigInt(x.bits), why);
    } catch (e) { left.push(x); failed.push(`${role.name}: ${errMsg(e)}`); }
  }
  if (state.botQuarantine?.[botId]) { if (left.length) state.botQuarantine[botId].saved = left; else delete state.botQuarantine[botId]; }
  saveGuildState(guild.id);
  addIncident(guild, { type: 'bot_allowed', severity: 'low', summary: `<@${interaction.user.id}> liberou o bot <@${botId}>.`, executorId: interaction.user.id });
  await say(failed.length ? `Bot liberado, mas não consegui devolver tudo:\n${failed.join('\n')}` : 'Bot liberado e permissões devolvidas. Ele continua vigiado contra ataques.');
  return true;
}

/** Bot que chegou há menos de 24h: limites mais baixos para o que destrói o servidor. */
const STRICT_KINDS = new Set(['channel_delete', 'role_delete', 'ban_kick', 'webhook_create']);
function limitFor(guild, executorId, kind, limit) {
  const m = guild.members.cache?.get?.(executorId);
  const fresh = m?.user?.bot && m.joinedTimestamp && Date.now() - m.joinedTimestamp < 24 * 3600_000;
  return fresh && STRICT_KINDS.has(kind) ? Math.min(limit, Math.max(2, Math.ceil(limit / 2))) : limit;
}

// ---------------------------------------------------------------------------
// Links de golpe e convites
// ---------------------------------------------------------------------------

const INVITE_RE = /(?:discord(?:app)?\.com\/invite|discord\.gg|dsc\.gg)\/([\w-]{2,32})/i;

/** Verifica links da mensagem. Devolve true se a mensagem foi apagada. */
async function checkLinks(message, member) {
  const guild = message.guild;
  const { config } = getGuildState(guild.id);
  const content = message.content || '';
  if (!/https?:\/\/|discord\.gg|dsc\.gg|discord(app)?\.com\/invite/i.test(content)) return false;

  let type = null;
  let found = null;
  if (config.blockScamLinks) {
    found = findScamHost(content);
    if (found) type = 'scam_link';
  }
  if (!type && config.blockInvites) {
    const inv = content.match(INVITE_RE);
    if (inv && inv[1].toLowerCase() !== (guild.vanityURLCode || '').toLowerCase()) {
      const invite = await message.client.fetchInvite(inv[1]).catch(() => null);
      if (!invite || invite.guild?.id !== guild.id) {
        type = 'invite_link';
        found = inv[0];
      }
    }
  }
  if (!type) return false;

  const scam = type === 'scam_link';
  const why = WHY('links', scam ? 'blockScamLinks' : 'blockInvites');
  const about = `<@${message.author.id}> enviou ${scam ? 'um link de golpe' : 'um convite de outro servidor'} em <#${message.channelId}>: \`${found}\``;
  if (observe.active(guild)) {
    await onlyWatch(guild, { type, severity: scam ? 'medium' : 'low', summary: about, executorId: message.author.id, why }, ['Apagaria a mensagem', ...(scam && config.linkTimeoutMin > 0 ? [`Daria um castigo de ${config.linkTimeoutMin} min`] : [])]);
    return false;
  }
  const actions = [];
  const back = [];
  await message
    .delete()
    .then(() => actions.push('Mensagem apagada'))
    .catch((e) => actions.push(`Falha ao apagar a mensagem: ${errMsg(e)}`));

  const isScam = type === 'scam_link';
  if (isScam && config.linkTimeoutMin > 0 && member?.moderatable) {
    await member
      .timeout(config.linkTimeoutMin * 60_000, `${BOT_NAME}: link de golpe`)
      .then(() => { actions.push(`Castigo de ${config.linkTimeoutMin} min aplicado`); back.push({ k: 'timeout', userId: message.author.id, until: Date.now() + config.linkTimeoutMin * 60_000 }); })
      .catch((e) => actions.push(`Falha ao aplicar castigo: ${errMsg(e)}`));
  }

  const dm = ui
    .base('Aviso')
    .setTitle(isScam ? 'Sua mensagem foi apagada: link de golpe' : 'Sua mensagem foi apagada: convite')
    .setDescription(isScam
      ? `O link que você enviou em **${guild.name}** imita Discord, Nitro ou Steam. Links assim roubam contas.`
      : `**${guild.name}** não permite convites para outros servidores. Você pode continuar conversando normalmente.`)
    .addFields(...ui.row(ui.field('Servidor', guild.name), ui.field('Link', `\`${truncate(found, 80)}\``)));
  if (isScam) {
    dm.addFields(ui.field('Não foi você?', 'Sua conta provavelmente foi invadida. Troque a senha agora e ative a autenticação em 2 fatores (Configurações → Minha conta).'));
  }
  Promise.resolve()
    .then(() => M.build(guild, isScam ? 'scamDm' : 'inviteDm', M.varsOf(guild, message.author, { link: truncate(found, 80) }), { embeds: [dm] }))
    .then((out) => out && message.author.send(out))
    .catch(() => {});

  const data = { type, severity: isScam ? 'medium' : 'low', summary: about, executorId: message.author.id, actions, why, undo: back };
  // Limita alertas para não inundar o canal de logs numa onda de golpes.
  if (hit(`linkalerts:${guild.id}`, 60_000).length > 5) addIncident(guild, data);
  else await report(guild, data);
  return true;
}

// ---------------------------------------------------------------------------
// Spam
// ---------------------------------------------------------------------------

const STAFF_BITS = P.Administrator | P.ManageGuild | P.ManageMessages;

/** Mensagem editada: confere só links de golpe e convites (edição não conta como spam). */
async function onMessageEdit(before, after) {
  const message = await realEdit(before, after);
  if (!message) return;
  const { guild } = message;
  if (!getGuildState(guild.id).config.enabled || !licensing.isActive(guild)) return;
  if (isExempt(guild, message.author.id) || isHumanStaff(message.member)) return;
  await checkLinks(message, message.member);
}

async function onMessage(message) {
  const guild = message.guild;
  if (!guild || message.author?.id === client.user.id || message.system) return;
  // Respostas de comandos de barra de outros bots chegam como webhook da aplicação.
  if (message.webhookId && message.applicationId) return;

  const { config } = getGuildState(guild.id);
  if (!config.enabled || !licensing.isActive(guild)) return;

  const isWebhook = Boolean(message.webhookId);
  const authorId = message.author.id;
  const exempt = !isWebhook && isExempt(guild, authorId);

  // Atacante identificado: mensagem apagada na hora.
  if (!exempt && !isWebhook && isHostile(guild, authorId)) {
    await message.delete().catch(() => {});
    return;
  }

  // Modo de emergência: só staff humana e confiáveis falam. O resto é apagado — inclusive em canal
  // que escapou do bloqueio, de bot com Administrador (que ignora permissões) e de webhook.
  if (lockdown.isActive(guild.id) && !exempt && !(!isWebhook && isHumanStaff(message.member))) {
    await message.delete().catch(() => {});
    lockdown.countBlockedMessage(guild.id);
    const who = isWebhook ? `wh:${message.webhookId}` : authorId;
    if (hit(`ldmsg:${guild.id}:${who}`, 30_000).length === 3) {
      const reason = `${BOT_NAME}: insistiu em mandar mensagens durante o bloqueio`;
      if (isWebhook) {
        const wh = await message.fetchWebhook().catch(() => null);
        await wh?.delete(reason).catch(() => {});
      } else if (message.author.bot) {
        markHostile(guild, authorId, 'nuke');
        await punishExecutor(guild, authorId, 'kick', reason);
      } else if (message.member?.moderatable) {
        await message.member.timeout(Math.max(config.spamTimeoutMin, 10) * 60_000, reason).catch(() => {});
      }
    }
    return;
  }

  if (exempt) return;
  // Staff humana é ignorada pelo filtro de spam. Bots NÃO: bot de raid costuma ter Administrador.
  if (!isWebhook && isHumanStaff(message.member)) return;

  // Muitas mensagens de contas novas no servidor todo = raid de spam espalhada entre canais.
  if (!isWebhook && message.member) {
    const joinedRecently = message.member.joinedTimestamp && Date.now() - message.member.joinedTimestamp < 86_400_000;
    const youngAccount = (Date.now() - message.author.createdTimestamp) / 86_400_000 < config.minAccountAgeDays;
    if (joinedRecently || youngAccount) {
      const wave = hit(`fresh:${guild.id}`, 10_000, { who: authorId });
      const users = new Set(wave.map((w) => w.who)).size;
      if (wave.length >= 20 && users >= 3 && !onCooldown(`freshraid:${guild.id}`, 60_000)) {
        triggerEmergency(guild, {
          type: 'spam_raid',
          summary: `${wave.length} mensagens de ${users} contas novas em 10 segundos.`,
          why: WHY('entradas', 'minAccountAgeDays'),
        }).catch((e) => console.error('[raid de spam]', e));
      }
    }
  }

  if (!isWebhook && (await checkLinks(message, message.member))) return;

  const who = isWebhook ? `wh:${message.webhookId}` : message.author.id;
  const now = Date.now();
  const floodWin = config.spamWindowSec * 1000;
  const dupWin = Math.max(floodWin * 6, 30_000);
  const content = message.content.trim().toLowerCase();
  // Risadas e reações curtas ("kkkkk", "hahaha", emojis) repetidas por uma ou várias pessoas são conversa,
  // não spam: não contam como "mensagem idêntica" nem como "mesma mensagem de várias contas".
  const hash = content && !isReactionMessage(content) ? content.slice(0, 400) : null;

  const msgKey = `msg:${guild.id}:${who}`;
  const msgs = hit(msgKey, dupWin, { id: message.id, channelId: message.channelId, hash });
  const recent = msgs.filter((m) => now - m.t <= floodWin).length;
  const dups = hash ? msgs.filter((m) => m.hash === hash).length : 0;
  const mentions = message.mentions.users.size + message.mentions.roles.size + (message.mentions.everyone ? 5 : 0);
  // @everyone/@here de verdade (quem tem permissão) repetido = spam, mesmo vindo de admin ou bot.
  const everyonePings = message.mentions.everyone ? hit(`everyone:${guild.id}:${who}`, 60_000).length : 0;

  let reason = null;
  let key = 'spamMessages';
  if (recent >= config.spamMessages) reason = `${recent} mensagens em ${config.spamWindowSec}s`;
  else if (dups >= config.spamDuplicates) { key = 'spamDuplicates'; reason = `${dups} mensagens idênticas`; }
  else if (mentions >= config.spamMentions) { key = 'spamMentions'; reason = `${mentions} menções numa única mensagem`; }
  else if (everyonePings >= 2) { key = 'spamMentions'; reason = `${everyonePings} menções a @everyone/@here em 1 minuto`; }
  else if (hash && hash.length >= 5) {
    // Várias contas mandando o mesmo texto: típico de raid com contas automatizadas.
    const same = hit(`same:${guild.id}:${hash}`, 15_000, { who });
    const users = new Set(same.map((s) => s.who)).size;
    if (users >= 4) key = 'spamDuplicates';
    if (users >= 4) reason = `mesma mensagem enviada por ${users} contas em 15s`;
  }
  if (!reason) return;
  // limites fixos (@everyone repetido, mesma mensagem de várias contas) não têm número no Hub
  const limited = ['spamMessages', 'spamDuplicates', 'spamMentions'].includes(key) && !/^mesma|@everyone/.test(reason);
  const why = WHY('spam', key, limited ? `Limite: ${config[key]}${key === 'spamMessages' ? ` em ${config.spamWindowSec}s` : ''}.` : null);
  if (observe.active(guild)) {
    clearBucket(msgKey);
    return onlyWatch(guild, { type: 'spam', severity: 'medium', summary: `${isWebhook ? `Webhook **${message.author.username}**` : `<@${authorId}>`} em <#${message.channelId}>: ${reason}.`, executorId: isWebhook ? null : authorId, why },
      [`Apagaria ${msgs.length} mensagem(ns)`, ...(isWebhook ? ['Excluiria o webhook'] : message.author.bot ? ['Expulsaria o bot'] : config.spamTimeoutMin > 0 ? [`Daria um castigo de ${config.spamTimeoutMin} min`] : [])]);
  }

  // Já tratado há pouco: só apaga.
  if (onCooldown(`spam:${guild.id}:${who}`, 10_000)) {
    await message.delete().catch(() => {});
    return;
  }
  clearBucket(msgKey);
  await handleSpammer(message, msgs, reason, isWebhook, why);
}

async function handleSpammer(message, msgs, reason, isWebhook, why) {
  const guild = message.guild;
  const { config } = getGuildState(guild.id);
  const actions = [];
  const back = [];

  // Apaga as mensagens recentes da pessoa, canal por canal.
  const byChannel = new Map();
  for (const m of msgs) byChannel.set(m.channelId, [...(byChannel.get(m.channelId) || []), m.id]);
  let deleted = 0;
  for (const [channelId, ids] of byChannel) {
    const channel = guild.channels.cache.get(channelId) || message.channel;
    if (!channel?.bulkDelete) continue;
    const res = await channel.bulkDelete(ids, true).catch(() => null);
    deleted += res?.size || 0;
  }
  actions.push(`${deleted} mensagens apagadas`);

  if (isWebhook) {
    const wh = await message.fetchWebhook().catch(() => null);
    if (wh) {
      await wh
        .delete(`${BOT_NAME}: webhook usado para spam`)
        .then(() => actions.push(`Webhook "${wh.name}" excluído`))
        .catch((e) => actions.push(`Falha ao excluir o webhook: ${errMsg(e)}`));
    }
  } else if (message.author.bot) {
    markHostile(guild, message.author.id);
    actions.push(await punishExecutor(guild, message.author.id, 'kick', `${BOT_NAME}: bot fazendo spam`));
  } else if (config.spamTimeoutMin > 0 && message.member) {
    if (message.member.moderatable) {
      await message.member
        .timeout(config.spamTimeoutMin * 60_000, `${BOT_NAME}: spam (${reason})`)
        .then(() => {
          actions.push(`Castigo de ${config.spamTimeoutMin} min aplicado`);
          back.push({ k: 'timeout', userId: message.author.id, until: Date.now() + config.spamTimeoutMin * 60_000 });
          const dm = ui
            .base('Aviso')
            .setTitle('Você recebeu um castigo temporário')
            .setDescription('Suas mensagens foram identificadas como spam e apagadas. Depois do castigo, você volta a conversar normalmente.')
            .addFields(
              ...ui.row(
                ui.field('Servidor', guild.name),
                ui.field('Motivo', reason),
                ui.field('Duração', `${config.spamTimeoutMin} min`),
              ),
              ui.field('Acha que foi engano?', 'Fale com a staff do servidor.'),
            );
          Promise.resolve()
            .then(() => M.build(guild, 'spamDm', M.varsOf(guild, message.author, { reason, duration: `${config.spamTimeoutMin} min` }), { embeds: [dm] }))
            .then((out) => out && message.author.send(out))
            .catch(() => {}); // DM fechada não é erro
        })
        .catch((e) => actions.push(`Falha ao aplicar castigo: ${errMsg(e)}`));
    } else {
      actions.push('Não consegui aplicar castigo (cargo acima do meu)');
    }
  }

  const executorId = isWebhook ? null : message.author.id;
  const summary = `${isWebhook ? `Webhook **${message.author.username}**` : `<@${message.author.id}>`} em <#${message.channelId}>: ${reason}.`;

  // Vários spammers ao mesmo tempo = raid de spam.
  const spammers = hit(`spammers:${guild.id}`, 30_000, { who: executorId || message.webhookId });
  const distinct = new Set(spammers.map((s) => s.who)).size;
  if (distinct >= config.raidSpamUsers) {
    addIncident(guild, { type: 'spam', severity: 'medium', summary, executorId, actions, why, undo: back });
    await triggerEmergency(guild, {
      type: 'spam_raid',
      summary: `${distinct} contas fazendo spam ao mesmo tempo (limite: ${config.raidSpamUsers}).`,
      details: [summary],
      why: WHY('spam', 'raidSpamUsers'),
    });
    return;
  }

  // Limita alertas individuais para não inundar o canal de logs.
  const recentAlerts = hit(`spamalerts:${guild.id}`, 60_000).length;
  const data = { type: 'spam', severity: 'medium', summary, executorId, actions, why, undo: back };
  if (recentAlerts > 5) addIncident(guild, data);
  else await report(guild, data);
}

module.exports = { init, onMemberAdd, onAuditLogEntry, onMessage, onMessageEdit, onChannelCreate, onSelfUpdate, onButton, undoIncident, isExempt, triggerEmergency, findScamHost, isHostile, hasActiveHostiles, activeHostileIds };
