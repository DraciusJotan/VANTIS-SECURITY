'use strict';

/**
 * Comandos do VANTIS Mod: /ban, /tempban, /unban, /kick, /timeout, /untimeout, /warn, /warnings,
 * /clearwarns, /note, /case, /history, /purge, /slowmode, /lock, /unlock.
 * Só funcionam em servidores com a assinatura do Mod ativa.
 */
const { SlashCommandBuilder, PermissionFlagsBits: P, MessageFlags, ChannelType, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const storage = require('../storage');
const licensing = require('../licensing');
const ui = require('../ui');
const { ts, truncate, errMsg, BOT_NAME } = require('../util');
const { getMod } = require('./config');
const C = require('./cases');

const EPHEMERAL = { flags: MessageFlags.Ephemeral };
const NO_PINGS = { allowedMentions: { parse: [] } };
let hubUrl = null;
const setHubUrl = (u) => { hubUrl = u; };

const userOpt = (o, desc = 'Membro') => o.setName('membro').setDescription(desc).setRequired(true);
const reasonOpt = (o) => o.setName('motivo').setDescription('Motivo (aparece no caso e na DM)').setMaxLength(500);

function buildModCommands() {
  const cmd = (name, desc, perm) => new SlashCommandBuilder().setName(name).setDescription(desc).setDefaultMemberPermissions(perm).setDMPermission(false);
  return [
    cmd('ban', 'Banir um membro', P.BanMembers).addUserOption(userOpt).addStringOption(reasonOpt)
      .addIntegerOption((o) => o.setName('apagar_dias').setDescription('Apagar mensagens dos últimos N dias (0 a 7)').setMinValue(0).setMaxValue(7)),
    cmd('tempban', 'Banir por um tempo', P.BanMembers).addUserOption(userOpt)
      .addStringOption((o) => o.setName('duracao').setDescription('Ex.: 30m, 12h, 7d, 2w').setRequired(true)).addStringOption(reasonOpt),
    cmd('unban', 'Desbanir pelo ID', P.BanMembers).addStringOption((o) => o.setName('id').setDescription('ID do usuário').setRequired(true)).addStringOption(reasonOpt),
    cmd('kick', 'Expulsar um membro', P.KickMembers).addUserOption(userOpt).addStringOption(reasonOpt),
    cmd('timeout', 'Castigar (silenciar) um membro', P.ModerateMembers).addUserOption(userOpt)
      .addStringOption((o) => o.setName('duracao').setDescription('Ex.: 10m, 1h, 1d (máximo 28d)').setRequired(true)).addStringOption(reasonOpt),
    cmd('untimeout', 'Tirar o castigo de um membro', P.ModerateMembers).addUserOption(userOpt).addStringOption(reasonOpt),
    cmd('warn', 'Dar um warn (advertência)', P.ModerateMembers).addUserOption(userOpt).addStringOption((o) => reasonOpt(o).setRequired(true)),
    cmd('warnings', 'Ver os warns de um membro', P.ModerateMembers).addUserOption(userOpt),
    cmd('clearwarns', 'Apagar os warns de um membro', P.ModerateMembers).addUserOption(userOpt).addStringOption(reasonOpt),
    cmd('note', 'Anotar algo sobre um membro (só a staff vê)', P.ModerateMembers).addUserOption(userOpt)
      .addStringOption((o) => o.setName('texto').setDescription('A anotação').setRequired(true).setMaxLength(500)),
    cmd('case', 'Ver um caso de moderação', P.ModerateMembers).addIntegerOption((o) => o.setName('numero').setDescription('Número do caso').setRequired(true).setMinValue(1)),
    cmd('history', 'Histórico de moderação de um membro', P.ModerateMembers).addUserOption(userOpt),
    cmd('purge', 'Apagar mensagens do canal', P.ManageMessages)
      .addIntegerOption((o) => o.setName('quantidade').setDescription('1 a 100').setRequired(true).setMinValue(1).setMaxValue(100))
      .addUserOption((o) => o.setName('membro').setDescription('Só as mensagens deste membro')),
    cmd('slowmode', 'Modo lento no canal', P.ManageChannels)
      .addStringOption((o) => o.setName('intervalo').setDescription('Ex.: 5s, 1m, 2h; 0 desliga').setRequired(true)),
    cmd('lock', 'Trancar este canal (só a staff fala)', P.ManageChannels).addStringOption(reasonOpt),
    cmd('unlock', 'Destrancar este canal', P.ManageChannels),
  ];
}
const MOD_COMMANDS = new Set(buildModCommands().map((c) => c.name));

function modLicenseEmbed(guild) {
  const s = licensing.settings();
  const e = ui.base('VANTIS Mod')
    .setTitle('Este servidor não tem o VANTIS Mod')
    .setDescription(`A moderação (comandos, automod, anti-NSFW e logs) é uma assinatura separada do Security. Ative em **${truncate(guild.name, 80)}** para usar este comando.`)
    .addFields(...ui.row(
      ui.field('Mensal', s.modPrices.monthly),
      ui.field('Semestral', s.modPrices.semiannual),
      ui.field('Anual', s.modPrices.annual),
    ));
  return ui.footer(e, 'O combo Security + Mod sai mais barato');
}

const reply = (i, embed, extra = {}) => (i.deferred || i.replied ? i.editReply({ embeds: [embed], ...extra }) : i.reply({ embeds: [embed], ...EPHEMERAL, ...NO_PINGS, ...extra }));

function resultEmbed(r, extraText) {
  const c = r.case;
  const t = C.TYPES[c.type];
  const e = ui.success(`${t.label} aplicado`, `Caso **#${c.id}** registrado.${extraText ? ` ${extraText}` : ''}`)
    .addFields(...ui.row(
      ui.field('Membro', `<@${c.userId}>`),
      ui.field('DM', r.dm ? 'Avisado' : 'Sem DM'),
      ui.field(c.durationMs ? 'Duração' : 'Motivo', c.durationMs ? C.fmtDuration(c.durationMs) : truncate(c.reason, 200)),
    ));
  if (c.durationMs) e.addFields(ui.field('Motivo', c.reason));
  for (const x of r.extra || []) e.addFields(ui.field('Punição automática', `Caso **#${x.id}**: ${C.TYPES[x.type].label} (${x.reason})`));
  return e;
}

async function handleModCommand(interaction) {
  const guild = interaction.guild;
  if (!licensing.isActive(guild, 'mod')) {
    const row = hubUrl ? [new ActionRowBuilder().addComponents(new ButtonBuilder().setLabel('Ver planos').setStyle(ButtonStyle.Link).setURL(`${hubUrl}/loja`))] : [];
    return interaction.reply({ embeds: [modLicenseEmbed(guild)], components: row, ...EPHEMERAL });
  }
  const state = storage.getGuildState(guild.id);
  getMod(state);
  const name = interaction.commandName;
  const o = interaction.options;
  const actor = interaction.member;
  const reason = o.getString('motivo') || o.getString('texto') || 'Sem motivo informado';

  try {
    if (['ban', 'tempban', 'kick', 'timeout', 'untimeout', 'warn'].includes(name)) {
      const user = o.getUser('membro', true);
      const member = await guild.members.fetch(user.id).catch(() => null);
      if (name !== 'ban' && name !== 'tempban' && !member) return reply(interaction, ui.error('Membro não encontrado', 'Essa pessoa não está no servidor.'));
      if (user.id === interaction.user.id) return reply(interaction, ui.error('Ação inválida', 'Você não pode punir a si mesmo.'));
      const why = C.hierarchyError(guild, actor, member);
      if (why && name !== 'untimeout') return reply(interaction, ui.error('Não é possível', why));
      let durationMs = null;
      if (name === 'tempban' || name === 'timeout') {
        durationMs = C.parseDuration(o.getString('duracao'));
        if (!durationMs) return reply(interaction, ui.error('Duração inválida', 'Use, por exemplo: `10m`, `2h`, `3d` ou `1w`.'));
        if (name === 'timeout' && durationMs > 28 * 864e5) return reply(interaction, ui.error('Duração longa demais', 'O castigo do Discord vai até 28 dias.'));
      }
      await interaction.deferReply(EPHEMERAL);
      const r = await C.punish(guild, { kind: name, user, member, modId: interaction.user.id, reason, durationMs, deleteDays: o.getInteger('apagar_dias') || 0 });
      const warns = name === 'warn' ? C.activeWarns(state, user.id).length : null;
      return reply(interaction, resultEmbed(r, warns ? `Agora são **${warns}** warn(s) ativo(s).` : ''));
    }

    if (name === 'unban') {
      const id = o.getString('id', true).trim();
      if (!/^\d{17,20}$/.test(id)) return reply(interaction, ui.error('ID inválido', 'Cole o ID numérico do usuário.'));
      await interaction.deferReply(EPHEMERAL);
      const r = await C.punish(guild, { kind: 'unban', user: { id, username: null }, modId: interaction.user.id, reason });
      return reply(interaction, resultEmbed(r));
    }

    if (name === 'warnings' || name === 'history') {
      const user = o.getUser('membro', true);
      const list = name === 'warnings'
        ? C.activeWarns(state, user.id)
        : C.cases(state).filter((c) => c.userId === user.id);
      const e = ui.base('Moderação').setTitle(`${name === 'warnings' ? 'Warns' : 'Histórico'} de ${truncate(user.username, 80)}`)
        .setThumbnail(user.displayAvatarURL({ size: 128 }))
        .setDescription(list.length ? `**${list.length}** ${name === 'warnings' ? 'warn(s) ativo(s)' : 'caso(s)'}.` : 'Nada registrado.');
      e.addFields(list.slice(0, 15).map((c) => ui.field(`#${c.id}  ·  ${C.TYPES[c.type]?.label || c.type}`, `${truncate(c.reason, 200)}\n-# ${ts(c.at, 'R')}${c.auto ? '  ·  automático' : `  ·  por <@${c.modId}>`}`)));
      return reply(interaction, e);
    }

    if (name === 'clearwarns') {
      const user = o.getUser('membro', true);
      const list = C.activeWarns(state, user.id);
      for (const c of C.cases(state).filter((x) => x.type === 'warn' && x.userId === user.id)) c.active = false;
      const c = C.addCase(guild, { type: 'clearwarns', userId: user.id, modId: interaction.user.id, reason: `${list.length} warn(s) apagado(s). ${reason}` });
      await C.postCase(guild, c);
      return reply(interaction, ui.success('Warns apagados', `**${list.length}** warn(s) de <@${user.id}> não contam mais. Caso **#${c.id}**.`));
    }

    if (name === 'note') {
      const user = o.getUser('membro', true);
      const c = C.addCase(guild, { type: 'note', userId: user.id, modId: interaction.user.id, reason });
      return reply(interaction, ui.success('Nota registrada', `Caso **#${c.id}** no histórico de <@${user.id}>. Só a staff vê.`));
    }

    if (name === 'case') {
      const c = C.cases(state).find((x) => x.id === o.getInteger('numero', true));
      if (!c) return reply(interaction, ui.error('Caso não encontrado', 'Veja os números com `/history`.'));
      return reply(interaction, C.caseEmbed(c));
    }

    if (name === 'purge') {
      const n = o.getInteger('quantidade', true);
      const only = o.getUser('membro');
      await interaction.deferReply(EPHEMERAL);
      const fetched = await interaction.channel.messages.fetch({ limit: 100 });
      const twoWeeks = Date.now() - 13.9 * 864e5;
      const pick = [...fetched.values()].filter((m) => (!only || m.author.id === only.id) && m.createdTimestamp > twoWeeks).slice(0, n);
      const deleted = pick.length ? await interaction.channel.bulkDelete(pick, true) : new Map();
      return reply(interaction, ui.success('Mensagens apagadas', `**${deleted.size}** mensagem(ns) apagada(s)${only ? ` de <@${only.id}>` : ''}.${pick.length < n ? '\n-# O Discord não deixa apagar em massa mensagens com mais de 14 dias.' : ''}`));
    }

    if (name === 'slowmode') {
      const raw = o.getString('intervalo', true).trim();
      const ms = raw === '0' ? 0 : C.parseDuration(/^\d+$/.test(raw) ? `${raw}s` : raw);
      if (ms === null || ms > 6 * 36e5) return reply(interaction, ui.error('Intervalo inválido', 'Use de `1s` até `6h`, ou `0` para desligar.'));
      await interaction.channel.setRateLimitPerUser(Math.round(ms / 1000), `${BOT_NAME}: /slowmode por ${interaction.user.username}`);
      return reply(interaction, ui.success(ms ? 'Modo lento ligado' : 'Modo lento desligado', ms ? `Cada pessoa pode mandar uma mensagem a cada **${C.fmtDuration(ms)}** em <#${interaction.channelId}>.` : `<#${interaction.channelId}> voltou ao normal.`));
    }

    if (name === 'lock' || name === 'unlock') {
      const ch = interaction.channel;
      if (!ch || ![ChannelType.GuildText, ChannelType.GuildAnnouncement, ChannelType.GuildForum].includes(ch.type)) return reply(interaction, ui.error('Canal inválido', 'Use num canal de texto.'));
      await ch.permissionOverwrites.edit(guild.roles.everyone, { SendMessages: name === 'lock' ? false : null }, { reason: `${BOT_NAME}: /${name} por ${interaction.user.username}` });
      if (name === 'lock') await ch.send({ embeds: [ui.base('Moderação').setTitle('Canal trancado').setDescription(`Só a staff pode falar aqui por enquanto.\n> ${truncate(reason, 300)}`)] }).catch(() => {});
      return reply(interaction, ui.success(name === 'lock' ? 'Canal trancado' : 'Canal destrancado', `<#${ch.id}> ${name === 'lock' ? 'só aceita mensagens da staff' : 'voltou ao normal'}.`));
    }
  } catch (e) {
    return reply(interaction, ui.error('Não deu certo', errMsg(e), 'Confira se o cargo do VANTIS está acima do membro e se ele tem as permissões necessárias.'));
  }
  return reply(interaction, ui.error('Comando desconhecido', 'Esse comando não existe nesta versão.'));
}

module.exports = { buildModCommands, MOD_COMMANDS, handleModCommand, modLicenseEmbed, setHubUrl };
