'use strict';

/**
 * Eventos do VANTIS Mod: logs do servidor, verificação por botão, anti-alt,
 * cargos automáticos e mensagens de boas-vindas/saída.
 */
const { ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags } = require('discord.js');
const storage = require('../storage');
const licensing = require('../licensing');
const ui = require('../ui');
const WL = require('../whitelist');
const M = require('../messages');
const { ts, truncate, BOT_NAME } = require('../util');
const { getMod } = require('./config');

const invites = require('./invites');
/** O registro detalhado já cuida deste acontecimento? */
const taken = (guild, ev) => Boolean(guild) && require('./feat/logs').handles(guild, ev);

const VERIFY_ID = 'vantis_verify';

function modOf(guild) {
  if (!guild || !licensing.isActive(guild, 'mod')) return null;
  const mod = getMod(storage.getGuildState(guild.id));
  return mod.enabled ? mod : null;
}

async function sendLog(guild, mod, embed, kind) {
  const id = (kind && mod[`${kind}ChannelId`]) || mod.logChannelId;
  if (!id) return;
  const ch = await guild.channels.fetch(id).catch(() => null);
  if (ch?.isTextBased()) await ch.send({ embeds: [embed], allowedMentions: { parse: [] } }).catch(() => {});
}

const log = (context, title) => ui.mod(`Logs  ·  ${context}`).setTitle(title);
const fill = (tpl, member, guild) => String(tpl || '')
  .replace(/\{user\}/g, `<@${member.id}>`).replace(/\{username\}/g, member.user?.username || member.displayName || 'alguém')
  .replace(/\{server\}/g, guild.name).replace(/\{count\}/g, String(guild.memberCount));

// ------------------------------------------------------------------ mensagens
async function onMessageDelete(message) {
  const mod = modOf(message.guild);
  if (!mod?.logMessages || taken(message.guild, 'msgDelete') || message.author?.bot || [mod.logChannelId, mod.logMessagesChannelId].includes(message.channelId)) return;
  const e = log('Mensagens', 'Mensagem apagada')
    .addFields(
      ...ui.row(
        ui.field('Autor', message.author ? `<@${message.author.id}>` : 'Desconhecido'),
        ui.field('Canal', `<#${message.channelId}>`),
        ui.field('Enviada', message.createdTimestamp ? ts(message.createdTimestamp, 'R') : '—'),
      ),
      ui.field('Conteúdo', message.partial ? '*Mensagem antiga: o conteúdo não estava guardado.*' : truncate(message.content || '*(sem texto)*', 1000)),
    );
  if (message.attachments?.size) e.addFields(ui.field('Anexos', [...message.attachments.values()].map((a) => a.name).join('\n')));
  await sendLog(message.guild, mod, e, 'logMessages');
}

async function onMessageUpdate(before, after) {
  const mod = modOf(after.guild);
  if (!mod?.logMessages || taken(after.guild, 'msgEdit') || after.author?.bot || before.partial || before.content === after.content) return;
  const e = log('Mensagens', 'Mensagem editada')
    .setURL(after.url)
    .addFields(
      ...ui.row(ui.field('Autor', `<@${after.author.id}>`), ui.field('Canal', `<#${after.channelId}>`), ui.field('Mensagem', `[Abrir](${after.url})`)),
      ui.field('Antes', truncate(before.content || '*(vazio)*', 1000)),
      ui.field('Depois', truncate(after.content || '*(vazio)*', 1000)),
    );
  await sendLog(after.guild, mod, e, 'logMessages');
}

async function onMessageBulkDelete(messages, channel) {
  const mod = modOf(channel.guild);
  if (!mod?.logMessages || taken(channel.guild, 'msgBulk')) return;
  await sendLog(channel.guild, mod, log('Mensagens', 'Mensagens apagadas em massa').addFields(...ui.row(ui.field('Canal', `<#${channel.id}>`), ui.field('Quantidade', `**${messages.size}**`))), 'logMessages');
}

// ------------------------------------------------------------------ membros
/** `info`: promessa com quem convidou (só se espera por ela na hora das boas-vindas). */
async function onMemberAdd(member, info = null) {
  const guild = member.guild;
  const mod = modOf(guild);
  if (!mod || member.user.bot) return;
  const ageDays = (Date.now() - member.user.createdTimestamp) / 864e5;

  // anti-alt: conta nova demais é expulsa
  if (mod.minAccountAgeDays && !WL.has(guild, member.id) && ageDays < mod.minAccountAgeDays) {
    const dm = ui.base('Entrada recusada').setTitle(`Sua conta é nova demais para ${truncate(guild.name, 150)}`)
      .setDescription(`Este servidor só aceita contas com pelo menos **${mod.minAccountAgeDays} dia(s)**. Tente de novo mais tarde.`);
    const out = M.build(guild, 'tooNew', M.varsOf(guild, member, { days: mod.minAccountAgeDays }), { embeds: [dm] });
    if (out) await member.send(out).catch(() => {});
    await member.kick(`${BOT_NAME}: conta com menos de ${mod.minAccountAgeDays} dia(s) (anti-alt)`).catch(() => {});
    if (mod.logMembers) await sendLog(guild, mod, log('Membros', 'Conta nova expulsa (anti-alt)').addFields(...ui.row(ui.field('Membro', `<@${member.id}>`), ui.field('Conta criada', ts(member.user.createdTimestamp, 'R')), ui.field('Mínimo', `${mod.minAccountAgeDays} dia(s)`))), 'logMembers');
    return;
  }

  if (mod.autoRoleIds?.length) await member.roles.add(mod.autoRoleIds.filter((id) => guild.roles.cache.has(id)), `${BOT_NAME}: cargos automáticos`).catch(() => {});

  if (mod.logMembers && !taken(guild, 'join')) {
    await sendLog(guild, mod, log('Membros', 'Membro entrou').setThumbnail(member.user.displayAvatarURL({ size: 128 }))
      .addFields(...ui.row(ui.field('Membro', `<@${member.id}>\n-# \`${member.id}\``), ui.field('Conta criada', `${ts(member.user.createdTimestamp, 'R')}${ageDays < 7 ? '\n-# conta nova' : ''}`), ui.field('Membros', `**${guild.memberCount}**`))), 'logMembers');
  }
  if (mod.welcomeEnabled && mod.welcomeChannelId) {
    const ch = await guild.channels.fetch(mod.welcomeChannelId).catch(() => null);
    const out = M.build(guild, 'welcome', M.varsOf(guild, member, invites.vars(guild, await info)), { content: fill(mod.welcomeMessage, member, guild) });
    if (out && ch?.isTextBased()) await ch.send({ ...out, allowedMentions: { users: [member.id] } }).catch(() => {});
  }
  const dm = M.build(guild, 'welcomeDm', M.varsOf(guild, member));
  if (dm) await member.send(dm).catch(() => {});
}

async function onMemberRemove(member) {
  const guild = member.guild;
  const mod = modOf(guild);
  if (!mod || member.user?.bot) return;
  if (mod.logMembers && !taken(guild, 'leave')) {
    await sendLog(guild, mod, log('Membros', 'Membro saiu').addFields(...ui.row(
      ui.field('Membro', `<@${member.id}>\n-# ${truncate(member.user?.username || '', 60)}`),
      ui.field('Entrou', member.joinedTimestamp ? ts(member.joinedTimestamp, 'R') : '—'),
      ui.field('Membros', `**${guild.memberCount}**`),
    )), 'logMembers');
  }
  if (mod.leaveEnabled && (mod.leaveChannelId || mod.welcomeChannelId)) {
    const ch = await guild.channels.fetch(mod.leaveChannelId || mod.welcomeChannelId).catch(() => null);
    const out = M.build(guild, 'leave', M.varsOf(guild, member), { content: fill(mod.leaveMessage, member, guild) });
    if (out && ch?.isTextBased()) await ch.send({ ...out, allowedMentions: { parse: [] } }).catch(() => {});
  }
}

async function onBan(ban, banned) {
  const mod = modOf(ban.guild);
  if (!mod?.logMembers || taken(ban.guild, banned ? 'ban' : 'unban')) return;
  await sendLog(ban.guild, mod, log('Membros', banned ? 'Membro banido' : 'Banimento removido').addFields(...ui.row(
    ui.field('Usuário', `<@${ban.user.id}>\n-# \`${ban.user.id}\``),
    ui.field('Nome', truncate(ban.user.username, 60)),
    ui.field('Motivo', truncate(ban.reason || '—', 200)),
  )), 'logMembers');
}

async function onMemberUpdate(before, after) {
  const mod = modOf(after.guild);
  if (!mod?.logRoles || before.partial) return;
  const added = after.roles.cache.filter((r) => !before.roles.cache.has(r.id));
  const removed = before.roles.cache.filter((r) => !after.roles.cache.has(r.id));
  if ((added.size && !taken(after.guild, 'roleAdd')) || (removed.size && !taken(after.guild, 'roleRemove'))) {
    const e = log('Cargos', 'Cargos alterados').addFields(...ui.row(
      ui.field('Membro', `<@${after.id}>`),
      ui.field('Adicionados', added.size ? added.map((r) => `<@&${r.id}>`).join(' ') : '—'),
      ui.field('Removidos', removed.size ? removed.map((r) => `<@&${r.id}>`).join(' ') : '—'),
    ));
    await sendLog(after.guild, mod, e, 'logRoles');
  }
  if (before.nickname !== after.nickname && !taken(after.guild, 'nick')) {
    await sendLog(after.guild, mod, log('Membros', 'Apelido alterado').addFields(...ui.row(
      ui.field('Membro', `<@${after.id}>`), ui.field('Antes', truncate(before.nickname || '*(nenhum)*', 100)), ui.field('Depois', truncate(after.nickname || '*(nenhum)*', 100)),
    )), 'logRoles');
  }
}

async function onVoiceUpdate(before, after) {
  const guild = after.guild;
  const mod = modOf(guild);
  if (!mod?.logVoice || after.member?.user?.bot || before.channelId === after.channelId) return;
  if (taken(guild, !before.channelId ? 'vJoin' : !after.channelId ? 'vLeave' : 'vMove')) return;
  const title = !before.channelId ? 'Entrou em um canal de voz' : !after.channelId ? 'Saiu do canal de voz' : 'Trocou de canal de voz';
  await sendLog(guild, mod, log('Voz', title).addFields(...ui.row(
    ui.field('Membro', `<@${after.id}>`),
    ui.field('De', before.channelId ? `<#${before.channelId}>` : '—'),
    ui.field('Para', after.channelId ? `<#${after.channelId}>` : '—'),
  )), 'logVoice');
}

// ------------------------------------------------------------------ verificação
/** Publica (ou republica) a mensagem com o botão "Verificar" no canal configurado. */
async function postVerifyPanel(guild) {
  const mod = getMod(storage.getGuildState(guild.id));
  if (!mod.verifyChannelId || !mod.verifyRoleId) throw new Error('Escolha o canal e o cargo de verificado antes.');
  const ch = await guild.channels.fetch(mod.verifyChannelId).catch(() => null);
  if (!ch?.isTextBased()) throw new Error('Não encontrei o canal da verificação.');
  const e = ui.base('Verificação').setTitle(`Bem-vindo(a) a ${truncate(guild.name, 150)}`)
    .setDescription('Clique em **Verificar** para liberar o acesso ao servidor.')
    .setThumbnail(guild.iconURL({ size: 128 }));
  const row = new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId(VERIFY_ID).setLabel(M.buttonOf(guild, 'verifyPanel')).setStyle(ButtonStyle.Success));
  await ch.send({ ...M.build(guild, 'verifyPanel', M.varsOf(guild, null), { embeds: [e] }), components: [row] });
}

async function onButton(interaction) {
  if (interaction.customId !== VERIFY_ID) return false;
  const guild = interaction.guild;
  const mod = modOf(guild);
  const reply = (text) => interaction.reply({ content: text, flags: MessageFlags.Ephemeral }).catch(() => {});
  if (!mod?.verifyEnabled || !mod.verifyRoleId) { await reply('A verificação está desligada neste servidor.'); return true; }
  const member = interaction.member;
  if (member.roles.cache.has(mod.verifyRoleId)) { await reply(require('../lang').bit(M.langOf(guild), 'verified')); return true; }
  if (mod.minAccountAgeDays && (Date.now() - member.user.createdTimestamp) / 864e5 < mod.minAccountAgeDays) {
    await reply(`Sua conta precisa ter pelo menos ${mod.minAccountAgeDays} dia(s) para se verificar.`);
    return true;
  }
  try {
    await member.roles.add(mod.verifyRoleId, `${BOT_NAME}: verificação por botão`);
    await interaction.reply({ ...M.build(guild, 'verifyDone', M.varsOf(guild, member), { content: M.CATALOG.verifyDone.def.content }), flags: MessageFlags.Ephemeral }).catch(() => {});
  } catch {
    await reply('Não consegui dar o cargo. Avise a staff: o cargo do VANTIS precisa estar acima do cargo de verificado.');
  }
  return true;
}

module.exports = { onMessageDelete, onMessageUpdate, onMessageBulkDelete, onMemberAdd, onMemberRemove, onBan, onMemberUpdate, onVoiceUpdate, postVerifyPanel, onButton, VERIFY_ID };
