'use strict';

/**
 * Dados do módulo Utilitário (cargos e filas), num registro próprio por servidor ("util-<id>"):
 * gravar uma entrada na fila não reescreve o histórico de moderação inteiro.
 */
const storage = require('../storage');
const licensing = require('../licensing');
const { PermissionFlagsBits: P } = require('discord.js');

const key = (guildId) => `util-${guildId}`;

function data(guildId) {
  const s = storage.getGuildState(key(guildId));
  s.util ??= {};
  const u = s.util;
  u.panels ??= []; // painéis de cargos
  u.tempRoles ??= []; // cargos com prazo
  u.queues ??= []; // filas
  u.matches ??= []; // partidas em andamento
  u.history ??= []; // partidas encerradas (mais novas primeiro)
  u.stats ??= {}; // nome das estatísticas -> jogador -> números
  u.bans ??= {}; // jogador -> { until, reason }
  u.cleanup ??= []; // canais temporários para apagar
  u.tournaments ??= [];
  u.seq ??= 0;
  return u;
}
const save = (guildId) => storage.saveGuildState(key(guildId));
const active = (guild) => licensing.isActive(guild, 'mod');

// Cargos com estas permissões nunca são dados por painel, fila ou ranking: qualquer membro viraria staff.
const DANGEROUS = P.Administrator | P.ManageGuild | P.ManageRoles | P.ManageChannels | P.ManageWebhooks | P.BanMembers | P.KickMembers
  | P.ModerateMembers | P.ManageMessages | P.MentionEveryone | P.ManageNicknames | P.MoveMembers | P.MuteMembers | P.DeafenMembers | P.ViewAuditLog;

/** Por que este cargo não pode ser dado automaticamente, ou null. */
function roleProblem(guild, roleId) {
  const role = guild.roles.cache.get(roleId);
  if (!role || role.id === guild.id) return 'O cargo não existe mais.';
  if (role.managed) return `O cargo ${role.name} é de um bot ou integração.`;
  if (role.permissions.bitfield & DANGEROUS) return `O cargo ${role.name} tem permissões de equipe e não pode ser dado automaticamente.`;
  const me = guild.members.me;
  if (me && role.position >= me.roles.highest.position) return `O cargo ${role.name} está acima do cargo do VANTIS.`;
  return null;
}

/** Canais temporários de partidas: não entram nos backups nem contam como mudança na estrutura. */
const recentTemp = new Map(); // canal -> até quando lembrar depois de apagado
function isTempChannel(guildId, channelId) {
  if ((recentTemp.get(channelId) || 0) > Date.now()) return true;
  const u = storage.getGuildState(key(guildId)).util;
  if (!u) return false;
  return (u.matches || []).some((m) => m.channels?.includes(channelId)) || (u.cleanup || []).some((c) => c.id === channelId);
}
function rememberTemp(channelId) {
  if (recentTemp.size > 5000) for (const [id, t] of recentTemp) if (t < Date.now()) recentTemp.delete(id);
  recentTemp.set(channelId, Date.now() + 10 * 60_000);
}

module.exports = { key, data, save, active, DANGEROUS, roleProblem, isTempChannel, rememberTemp };
