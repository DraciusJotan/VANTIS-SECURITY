'use strict';

/** Resumo semanal no canal de alertas: o que o VANTIS viu e fez nos últimos 7 dias. */
const storage = require('./storage');
const licensing = require('./licensing');
const ui = require('./ui');
const { INCIDENT_LABELS } = require('./incidents');
const { score } = require('./score');

const WEEK = 7 * 86_400_000;
const RETRY = 6 * 3_600_000;
// registros da equipe e do próprio bot não são ataques
const OWN = new Set(['lockdown', 'unlock', 'backup_restore', 'backup_paused', 'config_change', 'access_role', 'bot_allowed', 'bot_verified', 'auto_restore', 'undone', 'observe_end']);

function build(guild, now = Date.now()) {
  const state = storage.getGuildState(guild.id);
  const all = state.incidents.filter((i) => i.at > now - WEEK && !OWN.has(i.type));
  const real = all.filter((i) => !i.observed);
  const by = new Map();
  for (const i of real) by.set(i.type, (by.get(i.type) || 0) + 1);
  const top = [...by].sort((a, b) => b[1] - a[1]).slice(0, 8);
  const s = score(guild);
  const todo = s.items.find((i) => !i.ok);
  const e = ui.raid('Resumo da semana')
    .setTitle(real.length ? `${real.length} ocorrência(s) nesta semana` : 'Semana tranquila')
    .setDescription(real.length ? `${real.filter((i) => i.severity === 'critical').length} crítica(s). Tudo está em **Hub → Incidentes**.` : 'Nenhum ataque ou spam detectado nos últimos 7 dias.');
  if (top.length) e.addFields(ui.field('O que apareceu', ui.bullets(top.map(([t, n]) => `${INCIDENT_LABELS[t] || t}: **${n}**`))));
  const seen = all.length - real.length;
  const undone = real.filter((i) => i.undoneAt).length;
  e.addFields(...ui.row(
    ui.field('Nota de segurança', `${s.value}/100`),
    ui.field('Enganos desfeitos', String(undone)),
    seen ? ui.field('Só observado', String(seen)) : null,
  ));
  if (todo) e.addFields(ui.field('Próxima melhoria', todo.label));
  return e;
}

/** Chamado a cada minuto. O primeiro resumo sai uma semana depois de o servidor aparecer aqui. */
async function tick(guild, now = Date.now()) {
  const state = storage.getGuildState(guild.id);
  const { config } = state;
  if (!config.weeklySummary || !config.enabled || !config.logChannelId || !licensing.isActive(guild)) return false;
  if (!state.weeklyAt) { state.weeklyAt = now; storage.saveGuildState(guild.id); return false; }
  if (now - state.weeklyAt < WEEK) return false;
  // ficou desligado por muito tempo: recomeça a contar em vez de mandar atrasado
  if (now - state.weeklyAt > 2 * WEEK) { state.weeklyAt = now; storage.saveGuildState(guild.id); return false; }
  const channel = await guild.channels.fetch(config.logChannelId).catch(() => null);
  const ok = channel?.isTextBased?.() && await channel.send({ embeds: [build(guild, now)], allowedMentions: { parse: [] } }).then(() => true, () => false);
  state.weeklyAt = ok ? now : now - WEEK + RETRY; // falhou: tenta de novo em 6 horas
  storage.saveGuildState(guild.id);
  return ok;
}

module.exports = { tick, build };
