'use strict';

const { ChannelType, GuildVerificationLevel, PermissionFlagsBits } = require('discord.js');
const { getGuildState, saveGuildState } = require('./storage');
const { BOT_NAME, runPool } = require('./util');

/** Permissões negadas ao @everyone em todos os canais durante o bloqueio. */
const LOCK_PERMS = [
  'SendMessages',
  'SendMessagesInThreads',
  'CreatePublicThreads',
  'CreatePrivateThreads',
  'AddReactions',
  ...('SendPolls' in PermissionFlagsBits ? ['SendPolls'] : []),
];

const busy = new Set();

function lockableChannels(guild) {
  return [...guild.channels.cache.values()].filter(
    (c) => !c.isThread() && c.type !== ChannelType.GuildCategory && c.permissionOverwrites,
  );
}

/** Estado atual do overwrite do @everyone num canal, para restaurar depois. */
function captureEveryone(channel) {
  const ow = channel.permissionOverwrites.cache.get(channel.guild.id);
  if (!ow) return { had: false };
  return { had: true, allow: ow.allow.bitfield.toString(), deny: ow.deny.bitfield.toString() };
}

async function lockChannel(channel, reason) {
  const opts = Object.fromEntries(LOCK_PERMS.map((p) => [p, false]));
  await channel.permissionOverwrites.edit(channel.guild.id, opts, { reason });
}

async function unlockChannel(channel, prev, reason) {
  if (!prev) return;
  const everyoneId = channel.guild.id;
  const allow = prev.had ? BigInt(prev.allow) : 0n;
  const deny = prev.had ? BigInt(prev.deny) : 0n;
  const opts = {};
  for (const p of LOCK_PERMS) {
    const bit = PermissionFlagsBits[p];
    opts[p] = (allow & bit) === bit ? true : (deny & bit) === bit ? false : null;
  }
  await channel.permissionOverwrites.edit(everyoneId, opts, { reason });
  if (!prev.had) {
    const ow = channel.permissionOverwrites.cache.get(everyoneId);
    if (ow && ow.allow.bitfield === 0n && ow.deny.bitfield === 0n) await ow.delete(reason);
  }
}

async function setInvitesDisabled(guild, disabled, reason) {
  if (typeof guild.disableInvites !== 'function') return false;
  await guild.disableInvites(disabled, reason);
  return true;
}

function isActive(guildId) {
  return Boolean(getGuildState(guildId).lockdown?.active);
}

/**
 * Ativa o modo de emergência: bloqueia mensagens, eleva a verificação e pausa convites.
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
    const channels = lockableChannels(guild).filter((c) => c.id !== config.logChannelId);

    const previous = {
      verificationLevel: guild.verificationLevel,
      invitesDisabled: guild.features.includes('INVITES_DISABLED'),
      channels: {},
    };
    for (const c of channels) previous.channels[c.id] = captureEveryone(c);

    state.lockdown = {
      active: true,
      since: Date.now(),
      reason,
      byId: byId || null,
      auto,
      unlockAt: durationMin > 0 ? Date.now() + durationMin * 60_000 : null,
      blockedJoins: 0,
      previous,
    };
    saveGuildState(guild.id); // salva ANTES de mexer, para não perder o estado anterior se cair no meio

    const results = await runPool(channels, 4, (c) => lockChannel(c, auditReason));
    const failed = results.filter((r) => !r.ok).length;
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

    return { total: channels.length, locked: channels.length - failed, failed, extras };
  } finally {
    busy.delete(guild.id);
  }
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
      .map(([id, prev]) => [guild.channels.cache.get(id), prev])
      .filter(([c]) => c);
    const results = await runPool(entries, 4, ([c, prev]) => unlockChannel(c, prev, auditReason));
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

    const summary = { total: entries.length, unlocked: entries.length - failed, failed, extras, blockedJoins: ld.blockedJoins, since: ld.since, byId, auto };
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
  const channels = lockableChannels(guild).filter((c) => c.id !== state.config.logChannelId);
  for (const c of channels) state.lockdown.previous.channels[c.id] = captureEveryone(c);
  saveGuildState(guild.id);
  const results = await runPool(channels, 4, (c) => lockChannel(c, `${BOT_NAME}: bloqueio reaplicado após restauração`));
  return { total: channels.length, failed: results.filter((r) => !r.ok).length };
}

/** Overwrite do @everyone de antes do bloqueio (usado pelo backup para não salvar o bloqueio). */
function preLockdownEveryone(guildId, channelId) {
  const ld = getGuildState(guildId).lockdown;
  if (!ld?.active) return undefined;
  return ld.previous.channels[channelId];
}

module.exports = { activate, deactivate, reapply, isActive, preLockdownEveryone };
