'use strict';

const { ChannelType, OverwriteType } = require('discord.js');
const storage = require('./storage');
const lockdown = require('./lockdown');
const { BOT_NAME, backupId, runPool, errMsg } = require('./util');

const SUPPORTED_TYPES = new Set([
  ChannelType.GuildCategory,
  ChannelType.GuildText,
  ChannelType.GuildVoice,
  ChannelType.GuildAnnouncement,
  ChannelType.GuildStageVoice,
  ChannelType.GuildForum,
  ChannelType.GuildMedia,
]);

const TEXT_LIKE = new Set([ChannelType.GuildText, ChannelType.GuildAnnouncement, ChannelType.GuildForum, ChannelType.GuildMedia]);
const VOICE_LIKE = new Set([ChannelType.GuildVoice, ChannelType.GuildStageVoice]);

/** Tipos "equivalentes" para casar canais: um anúncio recriado como texto ainda é o mesmo canal. */
function typeGroup(type) {
  if (type === ChannelType.GuildCategory) return 'category';
  if (TEXT_LIKE.has(type)) return 'text';
  if (VOICE_LIKE.has(type)) return 'voice';
  return String(type);
}

// ---------------------------------------------------------------------------
// Criação
// ---------------------------------------------------------------------------

function serializeRole(role, guild) {
  return {
    id: role.id,
    name: role.name,
    everyone: role.id === guild.id,
    colors: role.colors
      ? { primaryColor: role.colors.primaryColor, secondaryColor: role.colors.secondaryColor, tertiaryColor: role.colors.tertiaryColor }
      : { primaryColor: role.color },
    hoist: role.hoist,
    mentionable: role.mentionable,
    permissions: role.permissions.bitfield.toString(),
    rawPosition: role.rawPosition,
    unicodeEmoji: role.unicodeEmoji || null,
  };
}

function serializeOverwrites(channel, guild) {
  const out = [];
  for (const ow of channel.permissionOverwrites.cache.values()) {
    out.push({ id: ow.id, type: ow.type, allow: ow.allow.bitfield.toString(), deny: ow.deny.bitfield.toString() });
  }
  // Com o bloqueio ativo, salva o @everyone como era ANTES do bloqueio.
  const pre = lockdown.preLockdownEveryone(guild.id, channel.id);
  if (pre) {
    const i = out.findIndex((o) => o.id === guild.id);
    if (i !== -1) out.splice(i, 1);
    if (pre.had) out.push({ id: guild.id, type: OverwriteType.Role, allow: pre.allow, deny: pre.deny });
  }
  return out;
}

function serializeChannel(c, guild) {
  return {
    id: c.id,
    name: c.name,
    type: c.type,
    parentId: c.parentId || null,
    rawPosition: c.rawPosition,
    topic: c.topic ?? null,
    nsfw: Boolean(c.nsfw),
    rateLimitPerUser: c.rateLimitPerUser ?? 0,
    bitrate: c.bitrate ?? null,
    userLimit: c.userLimit ?? null,
    rtcRegion: c.rtcRegion ?? null,
    overwrites: serializeOverwrites(c, guild),
  };
}

async function createBackup(guild, { name, auto = false, byId = null } = {}) {
  await guild.roles.fetch();
  await guild.channels.fetch();

  const roles = [...guild.roles.cache.values()]
    .filter((r) => !r.managed)
    .sort((a, b) => a.rawPosition - b.rawPosition)
    .map((r) => serializeRole(r, guild));

  const channels = [...guild.channels.cache.values()]
    .filter((c) => SUPPORTED_TYPES.has(c.type))
    .sort((a, b) => a.rawPosition - b.rawPosition)
    .map((c) => serializeChannel(c, guild));

  const backup = {
    version: 1,
    id: backupId(),
    name: name || (auto ? 'Automático' : 'Manual'),
    auto,
    createdAt: Date.now(),
    createdById: byId,
    guildId: guild.id,
    guildName: guild.name,
    counts: {
      roles: roles.filter((r) => !r.everyone).length,
      categories: channels.filter((c) => c.type === ChannelType.GuildCategory).length,
      text: channels.filter((c) => TEXT_LIKE.has(c.type)).length,
      voice: channels.filter((c) => VOICE_LIKE.has(c.type)).length,
    },
    roles,
    channels,
  };

  await storage.saveBackup(guild.id, backup);
  const state = storage.getGuildState(guild.id);
  state.lastBackupAt = backup.createdAt;
  storage.saveGuildState(guild.id);
  if (auto) await pruneAutoBackups(guild.id, state.config.maxBackups);
  return backup;
}

/** Mantém só os N backups automáticos mais recentes. Backups manuais não são apagados. */
async function pruneAutoBackups(guildId, max) {
  const autos = storage.listBackups(guildId).filter((b) => b.auto);
  for (const b of autos.slice(max)) await storage.deleteBackup(guildId, b.id);
}

// ---------------------------------------------------------------------------
// Restauração
// ---------------------------------------------------------------------------

/** Casa cada cargo/canal do backup com o que existe hoje: primeiro por ID, depois por nome. */
function resolve(guild, backup) {
  const roleMap = new Map();
  const usedRoles = new Set();
  const backupRoles = backup.roles.filter((r) => !r.everyone);
  const everyone = backup.roles.find((r) => r.everyone);
  if (everyone) roleMap.set(everyone.id, guild.roles.everyone);
  usedRoles.add(guild.id);

  for (const r of backupRoles) {
    const role = guild.roles.cache.get(r.id);
    if (role && !role.managed) {
      roleMap.set(r.id, role);
      usedRoles.add(role.id);
    }
  }
  for (const r of backupRoles) {
    if (roleMap.has(r.id)) continue;
    const role = guild.roles.cache.find((x) => !x.managed && !usedRoles.has(x.id) && x.name === r.name);
    if (role) {
      roleMap.set(r.id, role);
      usedRoles.add(role.id);
    }
  }

  const chanMap = new Map();
  const usedChans = new Set();
  for (const c of backup.channels) {
    const ch = guild.channels.cache.get(c.id);
    if (ch && typeGroup(ch.type) === typeGroup(c.type)) {
      chanMap.set(c.id, ch);
      usedChans.add(ch.id);
    }
  }
  for (const c of backup.channels) {
    if (chanMap.has(c.id)) continue;
    const ch = guild.channels.cache.find(
      (x) => !usedChans.has(x.id) && SUPPORTED_TYPES.has(x.type) && typeGroup(x.type) === typeGroup(c.type) && x.name === c.name,
    );
    if (ch) {
      chanMap.set(c.id, ch);
      usedChans.add(ch.id);
    }
  }

  return { roleMap, chanMap, usedRoles, usedChans };
}

/** Prévia do que a restauração vai fazer (mostrada antes da confirmação). */
async function planRestore(guild, backup, { removeExtras = false } = {}) {
  await guild.roles.fetch();
  await guild.channels.fetch();
  const { roleMap, chanMap, usedRoles, usedChans } = resolve(guild, backup);
  const { config } = storage.getGuildState(guild.id);

  const missingRoles = backup.roles.filter((r) => !r.everyone && !roleMap.has(r.id));
  const missingCategories = backup.channels.filter((c) => c.type === ChannelType.GuildCategory && !chanMap.has(c.id));
  const missingChannels = backup.channels.filter((c) => c.type !== ChannelType.GuildCategory && !chanMap.has(c.id));

  const extraChannels = removeExtras
    ? [...guild.channels.cache.values()].filter(
        (c) => SUPPORTED_TYPES.has(c.type) && !usedChans.has(c.id) && c.id !== config.logChannelId && c.deletable,
      )
    : [];
  const extraRoles = removeExtras
    ? [...guild.roles.cache.values()].filter((r) => !usedRoles.has(r.id) && !r.managed && r.editable)
    : [];

  return { roleMap, chanMap, missingRoles, missingCategories, missingChannels, extraChannels, extraRoles };
}

function mapOverwrites(overwrites, roleMap, { includeMembers = true } = {}) {
  const out = [];
  for (const o of overwrites) {
    if (o.type === OverwriteType.Role) {
      const role = roleMap.get(o.id);
      if (role) out.push({ id: role.id, type: OverwriteType.Role, allow: BigInt(o.allow), deny: BigInt(o.deny) });
    } else if (includeMembers) {
      out.push({ id: o.id, type: OverwriteType.Member, allow: BigInt(o.allow), deny: BigInt(o.deny) });
    }
  }
  return out;
}

const overwriteKey = (list) =>
  list
    .map((o) => `${o.id}:${o.type}:${BigInt(o.allow)}:${BigInt(o.deny)}`)
    .sort()
    .join('|');

function currentOverwrites(channel) {
  return [...channel.permissionOverwrites.cache.values()].map((o) => ({
    id: o.id,
    type: o.type,
    allow: o.allow.bitfield,
    deny: o.deny.bitfield,
  }));
}

/** Overwrites de membros que saíram do servidor fazem a API recusar; nesse caso tenta sem eles. */
async function setOverwrites(channel, overwrites, reason, mapped) {
  try {
    await channel.permissionOverwrites.set(mapped, reason);
  } catch {
    await channel.permissionOverwrites.set(mapped.filter((o) => o.type === OverwriteType.Role), reason);
  }
}

function roleColorsArg(r) {
  const colors = r.colors || {};
  const out = { primaryColor: colors.primaryColor ?? 0 };
  if (colors.secondaryColor) out.secondaryColor = colors.secondaryColor;
  if (colors.tertiaryColor) out.tertiaryColor = colors.tertiaryColor;
  return out;
}

function roleDiffers(role, r) {
  const primary = role.colors ? role.colors.primaryColor : role.color;
  return (
    role.name !== r.name ||
    role.permissions.bitfield !== BigInt(r.permissions) ||
    role.hoist !== r.hoist ||
    role.mentionable !== r.mentionable ||
    primary !== (r.colors?.primaryColor ?? 0)
  );
}

/**
 * Executa a restauração. `onProgress(texto)` recebe atualizações para mostrar ao admin.
 * Nada é apagado, exceto os "extras" quando removeExtras = true.
 */
async function executeRestore(guild, backup, { removeExtras = false } = {}, onProgress = async () => {}) {
  const reason = `${BOT_NAME}: restauração do backup ${backup.id}`;
  const plan = await planRestore(guild, backup, { removeExtras });
  const { roleMap, chanMap } = plan;
  const r = { rolesCreated: 0, rolesUpdated: 0, rolesReordered: false, channelsCreated: 0, channelsUpdated: 0, deleted: 0, errors: [] };
  const fail = (what, e) => r.errors.push(`${what}: ${errMsg(e)}`);

  // 1) Remove extras primeiro (canais/cargos criados pelo ataque), para liberar nomes e limites.
  if (removeExtras && (plan.extraChannels.length || plan.extraRoles.length)) {
    await onProgress(`🧹 Removendo ${plan.extraChannels.length} canais e ${plan.extraRoles.length} cargos que não estão no backup…`);
    for (const res of await runPool(plan.extraChannels, 4, (c) => c.delete(reason))) {
      if (res.ok) r.deleted++;
      else fail(`Apagar canal ${res.item.name}`, res.error);
    }
    for (const res of await runPool(plan.extraRoles, 4, (x) => x.delete(reason))) {
      if (res.ok) r.deleted++;
      else fail(`Apagar cargo ${res.item.name}`, res.error);
    }
  }

  // 2) Cargos: recria os que faltam e corrige permissões/cores dos que existem.
  await onProgress('🎭 Restaurando cargos e permissões…');
  const backupRoles = backup.roles.filter((x) => !x.everyone).sort((a, b) => a.rawPosition - b.rawPosition);
  for (const br of backupRoles) {
    const role = roleMap.get(br.id);
    const data = {
      name: br.name,
      colors: roleColorsArg(br),
      hoist: br.hoist,
      mentionable: br.mentionable,
      permissions: BigInt(br.permissions),
      reason,
    };
    if (br.unicodeEmoji) data.unicodeEmoji = br.unicodeEmoji;
    try {
      if (!role) {
        let created;
        try {
          created = await guild.roles.create(data);
        } catch {
          // Emoji/gradiente exigem boost: tenta o básico.
          delete data.unicodeEmoji;
          data.colors = { primaryColor: data.colors.primaryColor };
          created = await guild.roles.create(data);
        }
        roleMap.set(br.id, created);
        r.rolesCreated++;
      } else if (role.editable && roleDiffers(role, br)) {
        delete data.unicodeEmoji;
        await role.edit(data);
        r.rolesUpdated++;
      }
    } catch (e) {
      fail(`Cargo ${br.name}`, e);
    }
  }

  const everyoneBackup = backup.roles.find((x) => x.everyone);
  if (everyoneBackup && guild.roles.everyone.permissions.bitfield !== BigInt(everyoneBackup.permissions)) {
    await guild.roles.everyone
      .setPermissions(BigInt(everyoneBackup.permissions), reason)
      .then(() => r.rolesUpdated++)
      .catch((e) => fail('Permissões do @everyone', e));
  }

  // 3) Hierarquia: reordena os cargos que o bot controla, ocupando as mesmas "vagas" atuais.
  try {
    await guild.roles.fetch();
    const managed = backupRoles.map((br) => roleMap.get(br.id)).filter((role) => role && role.editable);
    const slots = managed.map((role) => role.rawPosition).sort((a, b) => a - b);
    const updates = managed
      .map((role, i) => ({ role: role.id, position: slots[i], current: role.rawPosition }))
      .filter((u) => u.position !== u.current)
      .map(({ role, position }) => ({ role, position }));
    if (updates.length) {
      await guild.roles.setPositions(updates);
      r.rolesReordered = true;
    }
  } catch (e) {
    fail('Hierarquia de cargos', e);
  }

  // 4) Categorias, depois canais.
  const categories = backup.channels.filter((c) => c.type === ChannelType.GuildCategory);
  const others = backup.channels.filter((c) => c.type !== ChannelType.GuildCategory);
  await onProgress(`📁 Restaurando ${categories.length} categorias e ${others.length} canais…`);

  for (const bc of [...categories, ...others]) {
    const parent = bc.parentId ? chanMap.get(bc.parentId) || null : null;
    const mapped = mapOverwrites(bc.overwrites, roleMap);
    const existing = chanMap.get(bc.id);
    try {
      if (!existing) {
        chanMap.set(bc.id, await createChannel(guild, bc, parent, mapped, reason));
        r.channelsCreated++;
      } else if (await updateChannel(existing, bc, parent, mapped, reason)) {
        r.channelsUpdated++;
      }
    } catch (e) {
      fail(`Canal ${bc.name}`, e);
    }
  }

  // 5) Ordem dos canais dentro das categorias.
  try {
    await guild.channels.fetch();
    const updates = backup.channels
      .map((bc) => ({ ch: chanMap.get(bc.id), bc }))
      .filter(({ ch, bc }) => ch && ch.rawPosition !== bc.rawPosition)
      .map(({ ch, bc }) => ({ channel: ch.id, position: bc.rawPosition }));
    if (updates.length) await guild.channels.setPositions(updates);
  } catch (e) {
    fail('Ordem dos canais', e);
  }

  // 6) Se o servidor está em bloqueio, reaplica-o por cima da estrutura restaurada.
  const relock = await lockdown.reapply(guild).catch((e) => {
    fail('Reaplicar bloqueio', e);
    return null;
  });
  if (relock) r.relocked = relock.total - relock.failed;

  return r;
}

async function createChannel(guild, bc, parent, overwrites, reason) {
  const base = {
    name: bc.name,
    type: bc.type,
    parent: parent?.id ?? null,
    permissionOverwrites: overwrites,
    reason,
  };
  if (TEXT_LIKE.has(bc.type)) {
    if (bc.topic) base.topic = bc.topic;
    base.nsfw = bc.nsfw;
    base.rateLimitPerUser = bc.rateLimitPerUser || 0;
  }
  if (VOICE_LIKE.has(bc.type)) {
    if (bc.bitrate) base.bitrate = bc.bitrate;
    if (bc.userLimit) base.userLimit = bc.userLimit;
    if (bc.rtcRegion) base.rtcRegion = bc.rtcRegion;
  }

  const attempts = [
    base,
    // Bitrate acima do limite do boost ou membros que saíram: simplifica.
    { ...base, bitrate: undefined, permissionOverwrites: overwrites.filter((o) => o.type === OverwriteType.Role) },
  ];
  // Anúncio/fórum/palco exigem servidor Comunidade: cai para texto/voz comum.
  if (bc.type !== ChannelType.GuildCategory && TEXT_LIKE.has(bc.type) && bc.type !== ChannelType.GuildText) {
    attempts.push({ ...attempts[1], type: ChannelType.GuildText });
  }
  if (bc.type === ChannelType.GuildStageVoice) attempts.push({ ...attempts[1], type: ChannelType.GuildVoice });

  let lastError;
  for (const opts of attempts) {
    try {
      return await guild.channels.create(opts);
    } catch (e) {
      lastError = e;
    }
  }
  throw lastError;
}

/** Corrige nome, categoria, tópico e permissões de um canal existente. Devolve true se mudou algo. */
async function updateChannel(channel, bc, parent, mapped, reason) {
  let changed = false;
  const edit = {};
  if (channel.name !== bc.name) edit.name = bc.name;
  if (bc.type !== ChannelType.GuildCategory && (channel.parentId || null) !== (parent?.id ?? null)) edit.parent = parent?.id ?? null;
  if (TEXT_LIKE.has(channel.type) && 'topic' in channel && (channel.topic ?? null) !== (bc.topic ?? null)) edit.topic = bc.topic;
  if (Object.keys(edit).length) {
    await channel.edit({ ...edit, lockPermissions: false, reason });
    changed = true;
  }
  if (overwriteKey(currentOverwrites(channel)) !== overwriteKey(mapped)) {
    await setOverwrites(channel, bc.overwrites, reason, mapped);
    changed = true;
  }
  return changed;
}

module.exports = { createBackup, planRestore, executeRestore, pruneAutoBackups };
