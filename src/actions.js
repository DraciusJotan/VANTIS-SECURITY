'use strict';

/**
 * Ações administrativas compartilhadas entre os comandos de barra e o dashboard web,
 * para que os dois façam exatamente a mesma coisa (e registrem os mesmos incidentes).
 */
const { ChannelType } = require('discord.js');
const storage = require('./storage');
const whitelist = require('./whitelist');
const lockdown = require('./lockdown');
const backup = require('./backup');
const { report } = require('./incidents');
const { CONFIG_SPEC } = require('./config');
const access = require('./access');

const ALL_SPECS = Object.values(CONFIG_SPEC).flatMap((g) => g.options);
const SPEC_BY_KEY = new Map(ALL_SPECS.map((s) => [s.key, s]));

async function startLockdown(guild, { reason, durationMin = 0, byId }) {
  if (lockdown.isActive(guild.id)) return { already: true };
  const r = await lockdown.activate(guild, { reason, byId, auto: false, durationMin });
  if (r.already || r.busy) return { already: true };
  const actions = [`Envio de mensagens bloqueado em ${r.locked} de ${r.total} canais`, ...r.extras];
  if (durationMin) actions.push(`Desbloqueio automático programado para daqui a ${durationMin} min`);
  if (r.failed) actions.push(`Falha ao bloquear ${r.failed} canal(is) — verifique minhas permissões neles`);
  await report(guild, { type: 'lockdown', severity: 'high', summary: `Bloqueio ativado manualmente por <@${byId}>.\n**Motivo:** ${reason}`, executorId: byId, actions }, { ping: true });
  return { ok: true, actions, result: r };
}

async function endLockdown(guild, { byId }) {
  if (!lockdown.isActive(guild.id)) return { notActive: true };
  const r = await lockdown.deactivate(guild, { byId });
  if (r.busy) return { busy: true };
  if (r.notActive) return { notActive: true };
  const actions = [`Mensagens liberadas em ${r.unlocked} de ${r.total} canais`, ...r.extras];
  if (r.failed) actions.push(`Falha ao liberar ${r.failed} canal(is) — confira as permissões deles manualmente`);
  if (r.blockedJoins) actions.push(`${r.blockedJoins} entrada(s) foram barradas enquanto o servidor estava bloqueado`);
  await report(guild, { type: 'unlock', severity: 'low', summary: `Bloqueio desativado por <@${byId}>.`, executorId: byId, actions });
  return { ok: true, actions, result: r };
}

/**
 * Valida e aplica uma configuração parcial ({ chave: valor }).
 * Devolve as mudanças feitas e os erros de validação (nada é salvo se houver erro).
 */
function applyConfig(guild, partial, byId = null) {
  const state = storage.getGuildState(guild.id);
  const changes = [];
  const errors = [];
  const next = {};

  for (const [key, raw] of Object.entries(partial || {})) {
    const spec = SPEC_BY_KEY.get(key);
    if (!spec) {
      errors.push(`Opção desconhecida: ${key}`);
      continue;
    }
    let value = raw;
    if (spec.type === 'bool') {
      if (typeof value !== 'boolean') errors.push(`${spec.label}: precisa ser sim/não`);
    } else if (spec.type === 'int') {
      value = Number(value);
      if (!Number.isInteger(value) || value < spec.min || value > spec.max) errors.push(`${spec.label}: precisa ser um número inteiro entre ${spec.min} e ${spec.max}`);
    } else if (spec.type === 'choice') {
      if (!spec.choices.some((c) => c.value === value)) errors.push(`${spec.label}: opção inválida`);
    } else if (spec.type === 'channel') {
      value = value || null;
      const ch = value && guild.channels.cache.get(value);
      if (value && (!ch || ![ChannelType.GuildText, ChannelType.GuildAnnouncement].includes(ch.type))) errors.push(`${spec.label}: canal de texto inválido`);
    } else if (spec.type === 'role') {
      value = value || null;
      if (value && !guild.roles.cache.has(value)) errors.push(`${spec.label}: cargo inválido`);
    }
    if (state.config[key] !== value) next[key] = value;
  }

  if (errors.length) return { changes: [], errors };
  for (const [key, value] of Object.entries(next)) {
    changes.push({ spec: SPEC_BY_KEY.get(key), before: state.config[key], after: value });
    state.config[key] = value;
  }
  if (changes.length) {
    storage.saveGuildState(guild.id);
    if (byId) access.recordConfig(guild, changes, byId).catch((e) => console.error('[registro]', e.message));
    if ('maxBackups' in next) backup.pruneAutoBackups(guild.id, state.config.maxBackups).catch((e) => console.error('[backup] limpeza:', e.message));
  }
  return { changes, errors };
}

function setTrusted(guild, userId, trusted) {
  const state = storage.getGuildState(guild.id);
  const list = state.config.trustedUserIds;
  const has = list.includes(userId);
  // bot verificado: quem entrou sozinho sai de verdade, e só volta se o Owner ligar de novo
  const removed = (state.config.whitelistRemoved ??= []);
  const before = whitelist.has(guild, userId);
  if (trusted) state.config.whitelistRemoved = removed.filter((id) => id !== userId);
  else if (whitelist.verified(guild, userId) && !removed.includes(userId)) removed.push(userId);
  if (trusted && whitelist.has(guild, userId)) { storage.saveGuildState(guild.id); return !before; }
  if (trusted && !has) list.push(userId);
  if (!trusted && has) state.config.trustedUserIds = list.filter((id) => id !== userId);
  storage.saveGuildState(guild.id);
  return before !== trusted;
}

const restoring = new Set();

/** Executa a restauração e registra o incidente. Uma por servidor por vez. */
async function runRestore(guild, data, { removeExtras = false, byId, onProgress, auto = false } = {}) {
  if (restoring.has(guild.id)) return { busy: true };
  restoring.add(guild.id);
  try {
    // Foto do estado atual antes de mexer: se a restauração não ficar boa, dá para voltar.
    let safety = null;
    try {
      await onProgress?.('Salvando um backup do estado atual antes de restaurar…');
      safety = await backup.createBackup(guild, { name: `Antes de restaurar ${data.id}`.slice(0, 60), auto: false, byId, safety: true });
    } catch (e) {
      console.error('[restauração] Backup de segurança falhou:', e.message);
    }
    const result = await backup.executeRestore(guild, data, { removeExtras }, onProgress);
    const actions = [
      safety
        ? `Backup do estado anterior salvo como \`${safety.id}\` — restaure-o para desfazer`
        : 'Falha ao salvar o backup de segurança antes de restaurar',
      `Cargos: ${result.rolesCreated} recriado(s), ${result.rolesUpdated} corrigido(s)${result.rolesReordered ? ', hierarquia reorganizada' : ''}`,
      `Canais e categorias: ${result.channelsCreated} recriado(s), ${result.channelsUpdated} corrigido(s)`,
    ];
    if (removeExtras) actions.push(`${result.deleted} canal(is)/cargo(s) que não estavam no backup foram apagados`);
    if (result.relocked !== undefined) actions.push(`Bloqueio reaplicado em ${result.relocked} canais (o servidor continua em emergência)`);
    const details = result.errors.slice(0, 10).map((e) => `Falha — ${e}`);
    if (result.errors.length > 10) details.push(`… e mais ${result.errors.length - 10} avisos`);
    await report(guild, {
      type: 'backup_restore',
      severity: result.errors.length ? 'medium' : 'low',
      summary: auto
        ? `Restauração **automática** depois do ataque: o servidor voltou ao backup \`${data.id}\` (**${data.name}**), o último feito antes do ataque.`
        : `<@${byId}> restaurou o backup \`${data.id}\` (**${data.name}**).`,
      executorId: byId,
      actions,
      details,
    });
    return { ok: true, result, actions, details };
  } finally {
    restoring.delete(guild.id);
  }
}

const isRestoring = (guildId) => restoring.has(guildId);

module.exports = { startLockdown, endLockdown, applyConfig, setTrusted, runRestore, isRestoring, SPEC_BY_KEY, ALL_SPECS };
