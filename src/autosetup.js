'use strict';

/** Configuração com um clique: preenche só o que falta e nunca troca uma escolha já feita. */
const { ChannelType, PermissionFlagsBits: P } = require('discord.js');
const storage = require('./storage');
const licensing = require('./licensing');
const modConfig = require('./mod/config');
const sizes = require('./sizes');
const { ALL_SPECS } = require('./actions');
const { errMsg, BOT_NAME } = require('./util');

const alive = (guild, id) => Boolean(id && guild.channels.cache.has(id));

/** Um canal de logs que já exista e que o @everyone não veja. */
function existingLog(guild) {
  return guild.channels.cache.find((c) => c.type === ChannelType.GuildText && /logs?/i.test(c.name) && /vantis|mod|staff|seguran/i.test(c.name)
    && c.permissionOverwrites?.cache?.get(guild.id)?.deny?.has?.(P.ViewChannel)) || null;
}

function plan(guild) {
  const state = storage.getGuildState(guild.id);
  const { config } = state;
  const sec = licensing.isActive(guild);
  const modOn = licensing.isActive(guild, 'mod');
  const mod = modOn ? modConfig.getMod(state) : null;
  const steps = [];
  const needSec = sec && !alive(guild, config.logChannelId);
  const needCases = modOn && !alive(guild, mod.modLogChannelId);
  const needLog = modOn && !alive(guild, mod.logChannelId);
  if (needSec || needCases || needLog) {
    const old = existingLog(guild);
    steps.push({ id: 'log', text: old ? `Usar #${old.name} para os alertas e registros` : 'Criar o canal privado #vantis-logs (só quem tem Administrador vê)' });
  }
  const fit = sec ? sizes.suggest(guild, config) : {};
  if (Object.keys(fit).length) steps.push({ id: 'size', text: `Ajustar os limites a ${guild.memberCount.toLocaleString('pt-BR')} membros (${Object.entries(fit).map(([k, v]) => `${ALL_SPECS.find((s) => s.key === k).label}: ${config[k]} → ${v}`).join('; ')})` });
  if (modOn && (needLog || alive(guild, mod.logChannelId)) && !mod.logMessages && !mod.logMembers) steps.push({ id: 'logs', text: 'Registrar mensagens apagadas, entradas e saídas' });
  if (modOn && (!mod.automodEnabled || !mod.smartEnabled)) steps.push({ id: 'smart', text: 'Ligar o automod inteligente' });
  if (modOn && !mod.dmOnAction) steps.push({ id: 'dm', text: 'Avisar por DM quem for punido' });
  if (modOn && !mod.appealsEnabled) steps.push({ id: 'appeals', text: 'Aceitar pedidos de revisão pelo site' });
  return steps;
}

async function run(guild, byId = null) {
  const steps = new Set(plan(guild).map((s) => s.id));
  const state = storage.getGuildState(guild.id);
  const done = [];
  const failed = [];
  const modOn = licensing.isActive(guild, 'mod');
  let channel = null;
  if (steps.has('log')) {
    try {
      channel = existingLog(guild) || await guild.channels.create({
        name: 'vantis-logs', type: ChannelType.GuildText, reason: `${BOT_NAME}: configuração automática`,
        permissionOverwrites: [{ id: guild.id, type: 0, deny: P.ViewChannel, allow: 0n }, { id: guild.client.user.id, type: 1, allow: P.ViewChannel | P.SendMessages | P.EmbedLinks, deny: 0n }],
      });
      if (licensing.isActive(guild) && !alive(guild, state.config.logChannelId)) state.config.logChannelId = channel.id;
      done.push(`Alertas e registros em #${channel.name}`);
    } catch (e) { failed.push(`Canal de logs: ${errMsg(e)}`); }
  }
  if (steps.has('size')) {
    const { errors } = require('./actions').applyConfig(guild, sizes.suggest(guild, state.config), byId);
    if (errors.length) failed.push(...errors); else done.push('Limites ajustados ao tamanho do servidor');
  }
  if (modOn) {
    const mod = modConfig.getMod(state);
    const values = {};
    if (channel && !alive(guild, mod.modLogChannelId)) values.modLogChannelId = channel.id;
    if (channel && !alive(guild, mod.logChannelId)) values.logChannelId = channel.id;
    if (steps.has('logs') && (values.logChannelId || alive(guild, mod.logChannelId))) { Object.assign(values, { logMessages: true, logMembers: true }); done.push('Registros de mensagens e membros'); }
    if (steps.has('smart')) { Object.assign(values, { automodEnabled: true, smartEnabled: true }); done.push('Automod inteligente ligado'); }
    if (steps.has('dm')) { values.dmOnAction = true; done.push('DM para quem for punido'); }
    if (steps.has('appeals')) { values.appealsEnabled = true; done.push('Pedidos de revisão ligados'); }
    modConfig.updateMod(state, values);
  }
  storage.saveGuildState(guild.id);
  return { done, failed };
}

module.exports = { plan, run };
