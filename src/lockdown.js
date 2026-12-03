'use strict';

const { ChannelType, GuildVerificationLevel, PermissionFlagsBits: P, OverwriteType } = require('discord.js');
const { getGuildState, saveGuildState } = require('./storage');
const { BOT_NAME, runPool } = require('./util');

/** Permissões cortadas durante o bloqueio (só as que existem nesta versão do Discord). */
const LOCK_NAMES = [
  'SendMessages',
  'SendMessagesInThreads',
  'CreatePublicThreads',
  'CreatePrivateThreads',
  'AddReactions',
  'SendPolls',
  'SendVoiceMessages',
  'SendTTSMessages',
  'UseApplicationCommands',
  'UseExternalApps',
  'CreateInstantInvite',
  'MentionEveryone',
].filter((n) => n in P);
const LOCK_BITS = LOCK_NAMES.reduce((acc, n) => acc | P[n], 0n);

/** Cargos com estas permissões são da staff: os overwrites deles continuam valendo no bloqueio. */
const STAFF_BITS = P.Administrator | P.ManageGuild | P.ManageMessages | P.ModerateMembers | P.ManageChannels;

const busy = new Set();

function lockableChannels(guild) {
  return [...guild.channels.cache.values()].filter(
    (c) => !c.isThread() && c.type !== ChannelType.GuildCategory && c.permissionOverwrites,
  );
}

const serialize = (ow) => ({ id: ow.id, type: ow.type, allow: ow.allow.bitfield.toString(), deny: ow.deny.bitfield.toString() });

/** Todos os overwrites atuais do canal (para restaurar exatamente depois). */
function capture(channel) {
  return { overwrites: [...channel.permissionOverwrites.cache.values()].map(serialize) };
}

/** Estado salvo por versões antigas guardava só o @everyone: converte para o formato novo. */
function normalizePrev(prev, guildId) {
  if (!prev) return null;
  if (Array.isArray(prev.overwrites)) return prev;
  return { overwrites: prev.had ? [{ id: guildId, type: OverwriteType.Role, allow: prev.allow, deny: prev.deny }] : [] };
}

function isStaffOverwrite(guild, ow, trusted) {
  if (ow.type === OverwriteType.Role) {
    const role = guild.roles.cache.get(ow.id);
    return Boolean(role && role.id !== guild.id && role.permissions.any(STAFF_BITS));
  }
  if (ow.id === guild.client.user.id || ow.id === guild.ownerId || trusted.includes(ow.id)) return true;
  const member = guild.members.cache.get(ow.id);
  return Boolean(member && !member.user.bot && member.permissions.any(STAFF_BITS));
}

/**
 * Overwrites do canal com o bloqueio aplicado:
 *  - @everyone: nega as permissões de bloqueio;
 *  - cargos/membros comuns que tinham essas permissões LIBERADAS no canal: a liberação é retirada
 *    (sem isso, quem tem o cargo continuaria falando apesar do bloqueio);
 *  - staff e confiáveis: intocados.
 */
function lockedOverwrites(channel, trusted) {
  const guild = channel.guild;
  const list = [...channel.permissionOverwrites.cache.values()].map((ow) => ({
    id: ow.id,
    type: ow.type,
    allow: ow.allow.bitfield,
    deny: ow.deny.bitfield,
  }));
  let everyone = list.find((o) => o.id === guild.id);
  if (!everyone) {
    everyone = { id: guild.id, type: OverwriteType.Role, allow: 0n, deny: 0n };
    list.push(everyone);
  }
  for (const o of list) {
    if (o === everyone) {
      o.allow &= ~LOCK_BITS;
      o.deny |= LOCK_BITS;
    } else if (o.allow & LOCK_BITS && !isStaffOverwrite(guild, o, trusted)) {
      o.allow &= ~LOCK_BITS;
    }
  }
  return list;
}

/**
 * Overwrites "como eram antes do bloqueio": volta os bits de bloqueio ao valor salvo e mantém
 * qualquer outra mudança que a staff tenha feito durante o bloqueio.
 */
function unlockedOverwrites(channel, prev) {
  const prevMap = new Map(prev.overwrites.map((o) => [o.id, o]));
  const out = [];
  const seen = new Set();
  for (const ow of channel.permissionOverwrites.cache.values()) {
    seen.add(ow.id);
    const p = prevMap.get(ow.id);
    const pAllow = p ? BigInt(p.allow) & LOCK_BITS : 0n;
    const pDeny = p ? BigInt(p.deny) & LOCK_BITS : 0n;
    const allow = (ow.allow.bitfield & ~LOCK_BITS) | pAllow;
    const deny = (ow.deny.bitfield & ~LOCK_BITS) | pDeny;
    if (!p && allow === 0n && deny === 0n) continue; // overwrite criado só pelo bloqueio
    out.push({ id: ow.id, type: ow.type, allow, deny });
  }
  for (const p of prev.overwrites) {
    if (!seen.has(p.id)) out.push({ id: p.id, type: p.type, allow: BigInt(p.allow), deny: BigInt(p.deny) });
  }
  return out;
}

const keyOf = (list) =>
  list
    .map((o) => `${o.id}:${o.type}:${BigInt(o.allow)}:${BigInt(o.deny)}`)
    .sort()
    .join('|');

async function applyOverwrites(channel, list, reason) {
  const current = [...channel.permissionOverwrites.cache.values()].map((o) => ({ id: o.id, type: o.type, allow: o.allow.bitfield, deny: o.deny.bitfield }));
  if (keyOf(current) === keyOf(list)) return;
  await channel.permissionOverwrites.set(list, reason);
}

async function lockChannel(channel, reason) {
  const { config } = getGuildState(channel.guild.id);
  await applyOverwrites(channel, lockedOverwrites(channel, require('./whitelist').ids(channel.guild)), reason);
}

async function setInvitesDisabled(guild, disabled, reason) {
  if (typeof guild.disableInvites !== 'function') return false;
  await guild.disableInvites(disabled, reason);
  return true;
}

function isActive(guildId) {
  return Boolean(getGuildState(guildId).lockdown?.active);
}

/** Tenta de novo, uma vez, os canais que falharam (limite de requisições, canal recém-criado…). */
async function lockAll(channels, reason) {
  let results = await runPool(channels, 4, (c) => lockChannel(c, reason));
  const failed = results.map((r, i) => (!r.ok ? channels[i] : null)).filter(Boolean);
  if (failed.length) {
    await new Promise((r) => setTimeout(r, 2500));
    const retry = await runPool(failed, 2, (c) => lockChannel(c, reason));
    results = retry;
    return { failed: retry.filter((r) => !r.ok).length };
  }
  return { failed: 0 };
}

/**
 * Ativa o modo de emergência: bloqueia mensagens em TODOS os canais (inclusive cargos com
 * permissão liberada no canal), eleva a verificação e pausa convites.
 * Guarda o estado anterior de tudo para o /security unlock desfazer exatamente.
 */
async function activate(guild, { reason, byId, auto = false, durationMin = 0 }) {
  const state = getGuildState(guild.id);
  if (state.lockdown?.active) return { already: true };
  if (busy.has(guild.id)) return { busy: true };
  busy.add(guild.id);
  try {
    const { config } = state;
    const auditReason = `${BOT_NAME}: bloqueio — ${reason}`.slice(0, 500);
    await guild.channels.fetch().catch(() => {});
    await guild.roles.fetch().catch(() => {});
    const channels = lockableChannels(guild);

    const previous = {
      verificationLevel: guild.verificationLevel,
      invitesDisabled: guild.features.includes('INVITES_DISABLED'),
      channels: {},
    };
    for (const c of channels) previous.channels[c.id] = capture(c);

    state.lockdown = {
      active: true,
      since: Date.now(),
      reason,
      byId: byId || null,
      auto,
      unlockAt: durationMin > 0 ? Date.now() + durationMin * 60_000 : null,
      blockedJoins: 0,
      blockedMessages: 0,
      previous,
    };
    saveGuildState(guild.id); // salva ANTES de mexer, para não perder o estado anterior se cair no meio

    const { failed } = await lockAll(channels, auditReason);
    const extras = [];

    if (config.raiseVerification && guild.verificationLevel !== GuildVerificationLevel.VeryHigh) {
      await guild
        .setVerificationLevel(GuildVerificationLevel.VeryHigh, auditReason)
        .then(() => extras.push('Verificação elevada ao nível máximo'))
        .catch((e) => extras.push(`Não consegui elevar a verificação: ${e.message}`));
    }
    if (config.blockJoinsInLockdown && !previous.invitesDisabled) {
      await setInvitesDisabled(guild, true, auditReason)
        .then((ok) => ok && extras.push('Convites pausados'))
        .catch((e) => extras.push(`Não consegui pausar convites: ${e.message}`));
    }
    if (config.blockJoinsInLockdown) extras.push('Novas entradas serão expulsas automaticamente');
    extras.push('Mensagens de quem não é staff serão apagadas enquanto durar o bloqueio');

    return { total: channels.length, locked: channels.length - failed, failed, extras };
  } finally {
    busy.delete(guild.id);
  }
}

/** Canal criado durante o bloqueio também nasce bloqueado. */
async function lockNewChannel(channel) {
  const state = getGuildState(channel.guild.id);
  if (!state.lockdown?.active || channel.isThread() || channel.type === ChannelType.GuildCategory || !channel.permissionOverwrites) return;
  if (!state.lockdown.previous.channels[channel.id]) {
    state.lockdown.previous.channels[channel.id] = capture(channel);
    saveGuildState(channel.guild.id);
  }
  await lockChannel(channel, `${BOT_NAME}: canal criado durante o bloqueio`).catch(() => {});
}

/** Desativa o bloqueio, devolvendo cada canal e configuração ao estado de antes. */
async function deactivate(guild, { byId, auto = false } = {}) {
  const state = getGuildState(guild.id);
  const ld = state.lockdown;
  if (!ld?.active) return { notActive: true };
  if (busy.has(guild.id)) return { busy: true };
  busy.add(guild.id);
  try {
    const auditReason = `${BOT_NAME}: fim do bloqueio${auto ? ' (automático)' : ''}`;
    await guild.channels.fetch().catch(() => {});
    const entries = Object.entries(ld.previous.channels)
      .map(([id, prev]) => [guild.channels.cache.get(id), normalizePrev(prev, guild.id)])
      .filter(([c, prev]) => c && prev);
    const results = await runPool(entries, 4, ([c, prev]) => applyOverwrites(c, unlockedOverwrites(c, prev), auditReason));
    const failed = results.filter((r) => !r.ok).length;
    const extras = [];

    if (guild.verificationLevel !== ld.previous.verificationLevel) {
      await guild
        .setVerificationLevel(ld.previous.verificationLevel, auditReason)
        .then(() => extras.push('Nível de verificação restaurado'))
        .catch((e) => extras.push(`Não consegui restaurar a verificação: ${e.message}`));
    }
    if (!ld.previous.invitesDisabled && guild.features.includes('INVITES_DISABLED')) {
      await setInvitesDisabled(guild, false, auditReason)
        .then((ok) => ok && extras.push('Convites reativados'))
        .catch((e) => extras.push(`Não consegui reativar convites: ${e.message}`));
    }

    const summary = {
      total: entries.length,
      unlocked: entries.length - failed,
      failed,
      extras,
      blockedJoins: ld.blockedJoins,
      blockedMessages: ld.blockedMessages || 0,
      since: ld.since,
      byId,
      auto,
    };
    state.lockdown = null;
    saveGuildState(guild.id);
    return summary;
  } finally {
    busy.delete(guild.id);
  }
}

/**
 * Depois de uma restauração de backup os overwrites voltam ao estado salvo (sem o bloqueio).
 * Se o bloqueio estiver ativo, captura o novo estado como "anterior" e bloqueia de novo.
 */
async function reapply(guild) {
  const state = getGuildState(guild.id);
  if (!state.lockdown?.active) return null;
  await guild.channels.fetch().catch(() => {});
  const channels = lockableChannels(guild);
  for (const c of channels) state.lockdown.previous.channels[c.id] = capture(c);
  saveGuildState(guild.id);
  const { failed } = await lockAll(channels, `${BOT_NAME}: bloqueio reaplicado após restauração`);
  return { total: channels.length, failed };
}

/**
 * Overwrites do canal como eram ANTES do bloqueio (usado pelo backup para não salvar o bloqueio).
 * Devolve undefined se não há bloqueio ativo para esse canal.
 */
function preLockdownOverwrites(channel, guild = channel.guild) {
  const ld = getGuildState(guild.id).lockdown;
  const prev = ld?.active ? normalizePrev(ld.previous.channels[channel.id], guild.id) : null;
  if (!prev) return undefined;
  return unlockedOverwrites(channel, prev).map((o) => ({ id: o.id, type: o.type, allow: o.allow.toString(), deny: o.deny.toString() }));
}

function countBlockedMessage(guildId) {
  const ld = getGuildState(guildId).lockdown;
  if (!ld?.active) return;
  ld.blockedMessages = (ld.blockedMessages || 0) + 1;
  if (ld.blockedMessages % 25 === 1) saveGuildState(guildId);
}

module.exports = {
  activate,
  deactivate,
  reapply,
  isActive,
  lockNewChannel,
  preLockdownOverwrites,
  countBlockedMessage,
  STAFF_BITS,
  LOCK_BITS,
};
