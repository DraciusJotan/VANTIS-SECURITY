'use strict';

/**
 * Quem pode mexer no que é sensível em cada servidor.
 *
 *  - Só o dono do servidor: lista de confiáveis, apagar backups e escolher os cargos autorizados.
 *  - Ligar/desligar a proteção: o dono, ou quem tem um cargo autorizado E foi confirmado pelo dono.
 *    (Um administrador consegue dar o cargo a si mesmo no Discord; sem a confirmação ele não vale.)
 *  - Demais ajustes: qualquer administrador, com registro em Incidentes e aviso ao dono se enfraquecer.
 *
 * As autorizações valem só para o dono que as deu: se o servidor mudar de dono, começam do zero.
 */
const storage = require('./storage');
const { report, addIncident } = require('./incidents');
const { DEFAULT_CONFIG } = require('./config');
const { truncate } = require('./util');

const MAX_ROLES = 10;
const isOwner = (guild, userId) => Boolean(userId) && guild.ownerId === userId;

function accessOf(guild) {
  const state = storage.getGuildState(guild.id);
  if (!state.access || state.access.ownerId !== guild.ownerId) state.access = { ownerId: guild.ownerId, roleIds: [], confirmedIds: [] };
  return state.access;
}

const hasRole = (acc, member) => Boolean(member) && acc.roleIds.some((id) => member.roles.cache.has(id));

function unconfirm(guild, userId) {
  const acc = accessOf(guild);
  if (!acc.confirmedIds.includes(userId)) return false;
  acc.confirmedIds = acc.confirmedIds.filter((id) => id !== userId);
  storage.saveGuildState(guild.id);
  return true;
}

/** Pode ligar/desligar a proteção geral deste servidor? */
async function canToggle(guild, userId) {
  if (isOwner(guild, userId)) return true;
  const acc = accessOf(guild);
  if (!acc.roleIds.length || !acc.confirmedIds.includes(userId)) return false;
  const member = await guild.members.fetch(userId).catch(() => null);
  if (hasRole(acc, member)) return true;
  if (member) unconfirm(guild, userId); // perdeu o cargo: se voltar a ter, precisa de nova confirmação
  return false;
}

/** Motivo para recusar esta mudança de configuração, ou null. */
async function denyConfig(guild, partial, userId) {
  const { config } = storage.getGuildState(guild.id);
  const p = partial || {};
  if ('enabled' in p && p.enabled !== config.enabled && !(await canToggle(guild, userId))) {
    return 'Só o Owner do Servidor, ou quem ele autorizou, pode ligar ou desligar a proteção.';
  }
  // Guardar menos backups apaga os mais antigos.
  if ('maxBackups' in p && Number(p.maxBackups) < config.maxBackups && !isOwner(guild, userId)) {
    return 'Só o Owner do Servidor pode diminuir a quantidade de backups guardados, porque isso apaga os mais antigos.';
  }
  return null;
}

// ------------------------------------------------------------------ registro das mudanças
// Quanto MENOR, mais fraco (nos demais números, quanto maior, mais fraco).
const LOWER_IS_WEAKER = new Set(['joinWindowSec', 'newAccountWindowSec', 'actionWindowSec', 'spamWindowSec', 'minAccountAgeDays', 'linkTimeoutMin', 'spamTimeoutMin', 'maxBackups']);
const STRENGTH = ['none', 'strip', 'kick', 'ban'];

/** Esta mudança enfraquece a proteção? Números só contam se ficarem piores que o padrão do bot. */
function weakens(key, before, after) {
  if (typeof after === 'boolean') return before === true && after === false;
  if (key === 'logChannelId' || key === 'alertRoleId') return Boolean(before); // some ou muda o lugar dos alertas
  if (key === 'executorAction' || key === 'raidJoinAction') return STRENGTH.indexOf(after) < STRENGTH.indexOf(before);
  if (key === 'autoUnlockMin') return after > 0 && (before === 0 || after < before); // destranca sozinho (antes)
  if (key === 'backupIntervalHours') return after === 0 || (before > 0 && after > before && after > DEFAULT_CONFIG[key]);
  if (typeof after !== 'number') return false;
  const def = DEFAULT_CONFIG[key];
  return LOWER_IS_WEAKER.has(key) ? after < before && after < def : after > before && after > def;
}

function show(spec, v) {
  if (spec.type === 'bool') return v ? 'ligado' : 'desligado';
  if (v == null) return 'nenhum';
  if (spec.type === 'channel') return `<#${v}>`;
  if (spec.type === 'role') return `<@&${v}>`;
  if (spec.type === 'choice') return spec.choices.find((c) => c.value === v)?.name || v;
  return String(v);
}

const MERGE_MS = 10 * 60_000;

/** Registra as mudanças em Incidentes e avisa o dono quando a proteção fica mais fraca ou é ligada/desligada. */
async function recordConfig(guild, changes, byId) {
  if (!changes.length) return;
  const master = changes.find((c) => c.spec.key === 'enabled');
  const weak = changes.filter((c) => weakens(c.spec.key, c.before, c.after));
  const details = changes.map((c) => `${c.spec.label}: ${show(c.spec, c.before)} → ${show(c.spec, c.after)}${weak.includes(c) ? ' (enfraquece a proteção)' : ''}`);

  if (master || weak.length) {
    const summary = master
      ? `<@${byId}> ${master.after ? 'ligou' : '**desligou**'} a proteção do servidor.`
      : `<@${byId}> mudou ajustes que enfraquecem a proteção.`;
    const severity = weak.length ? 'high' : 'low';
    await report(guild, { type: 'config_change', severity, summary, details, executorId: byId }, { dmOwner: true });
    return;
  }
  // Mudanças comuns seguidas da mesma pessoa viram um registro só, para não esconder o resto do histórico.
  const last = storage.getGuildState(guild.id).incidents[0];
  if (last?.type === 'config_change' && last.severity === 'low' && !last.master && last.executorId === byId
      && Date.now() - last.at < MERGE_MS && last.details.length + details.length <= 20) {
    last.details.push(...details.map((d) => truncate(d, 300)));
    storage.saveGuildState(guild.id);
    return;
  }
  addIncident(guild, { type: 'config_change', severity: 'low', summary: `<@${byId}> mudou a configuração do VANTIS.`, details, executorId: byId });
}

/** Ação sensível do dono (confiáveis, backups, cargos autorizados): registra e avisa por DM. */
function recordOwnerAction(guild, byId, summary, details = []) {
  return report(guild, { type: 'config_change', severity: 'medium', summary, details, executorId: byId }, { dmOwner: true });
}

// ------------------------------------------------------------------ cargos autorizados (só o dono)
function setRoles(guild, roleIds, byId) {
  const ids = [...new Set(Array.isArray(roleIds) ? roleIds.map(String) : [])];
  if (ids.length > MAX_ROLES) throw new Error(`Escolha no máximo ${MAX_ROLES} cargos.`);
  for (const id of ids) {
    const role = guild.roles.cache.get(id);
    if (!role || id === guild.id || role.managed) throw new Error('Um dos cargos escolhidos não pode ser usado.');
  }
  const acc = accessOf(guild);
  acc.roleIds = ids;
  acc.confirmedIds = acc.confirmedIds.filter((uid) => hasRole(acc, guild.members.cache.get(uid)));
  storage.saveGuildState(guild.id);
  return recordOwnerAction(guild, byId, `<@${byId}> mudou os cargos que podem ligar e desligar a proteção.`,
    [ids.length ? ids.map((id) => `<@&${id}>`).join(', ') : 'Nenhum: só o Owner do Servidor pode']);
}

async function confirm(guild, userId, byId) {
  const acc = accessOf(guild);
  const member = await guild.members.fetch(userId).catch(() => null);
  if (!member) throw new Error('Essa pessoa não está no servidor.');
  if (member.user.bot) throw new Error('Bots não podem ser autorizados.');
  if (!hasRole(acc, member)) throw new Error('Essa pessoa não tem um cargo autorizado.');
  if (acc.confirmedIds.includes(userId)) return;
  acc.confirmedIds.push(userId);
  storage.saveGuildState(guild.id);
  await recordOwnerAction(guild, byId, `<@${byId}> autorizou <@${userId}> a ligar e desligar a proteção.`);
}

async function revoke(guild, userId, byId) {
  if (unconfirm(guild, userId)) await recordOwnerAction(guild, byId, `<@${byId}> tirou a autorização de <@${userId}>.`);
}

const lastFetch = new Map(); // guildId -> momento (buscar todos os membros é pesado)

/** Tela do dono: cargos escolhidos e quem tem esses cargos. */
async function view(guild) {
  const acc = accessOf(guild);
  if (acc.roleIds.length && guild.memberCount <= 5000 && Date.now() - (lastFetch.get(guild.id) || 0) > 5 * 60_000) {
    lastFetch.set(guild.id, Date.now());
    await guild.members.fetch().catch(() => {});
  }
  const members = [...guild.members.cache.values()]
    .filter((m) => !m.user.bot && m.id !== guild.ownerId && hasRole(acc, m))
    .slice(0, 200)
    .map((m) => ({ id: m.id, username: m.user.username, name: m.user.globalName || m.user.username, avatarUrl: m.user.displayAvatarURL?.({ size: 64 }) || null, confirmed: acc.confirmedIds.includes(m.id) }))
    .sort((a, b) => Number(b.confirmed) - Number(a.confirmed) || a.name.localeCompare(b.name));
  return { roleIds: acc.roleIds, members };
}

// ------------------------------------------------------------------ eventos do Discord
async function onMemberUpdate(before, after) {
  const { guild } = after;
  const acc = accessOf(guild);
  if (!acc.roleIds.length || after.user.bot || after.id === guild.ownerId) return;
  if (!hasRole(acc, after)) { unconfirm(guild, after.id); return; }
  if (before.partial || acc.confirmedIds.includes(after.id)) return;
  const gained = acc.roleIds.filter((id) => after.roles.cache.has(id) && !before.roles.cache.has(id));
  if (!gained.length) return;
  await report(guild, {
    type: 'access_role',
    severity: 'medium',
    summary: `<@${after.id}> recebeu um cargo autorizado: ${gained.map((id) => `<@&${id}>`).join(', ')}.`,
    executorId: after.id,
    actions: ['A pessoa ainda não pode ligar nem desligar a proteção: falta o Owner do Servidor confirmar'],
  }, { dmOwner: true });
}

function onMemberRemove(member) {
  if (storage.getGuildState(member.guild.id).access) unconfirm(member.guild, member.id);
}

module.exports = { isOwner, canToggle, denyConfig, weakens, recordConfig, recordOwnerAction, accessOf, setRoles, confirm, revoke, view, onMemberUpdate, onMemberRemove };
