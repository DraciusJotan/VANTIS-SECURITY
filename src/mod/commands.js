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
const WL = require('../whitelist');
const M = require('../messages');
const { ts, truncate, errMsg, BOT_NAME } = require('../util');
const { getMod } = require('./config');
const C = require('./cases');
const invites = require('./invites');

const EPHEMERAL = { flags: MessageFlags.Ephemeral };
const NO_PINGS = { allowedMentions: { parse: [] } };
let hubUrl = null;
const setHubUrl = (u) => { hubUrl = u; };

const userOpt = (o, desc = 'Membro') => o.setName('membro').setDescription(desc).setRequired(true);
const reasonOpt = (o) => o.setName('motivo').setDescription('Motivo (aparece no caso e na DM)').setMaxLength(500);

const CLEAR_FILTERS = [
  { name: 'Todas', value: 'all' }, { name: 'Só de bots', value: 'bots' }, { name: 'Só de pessoas', value: 'humans' },
  { name: 'Com links', value: 'links' }, { name: 'Com anexos', value: 'files' }, { name: 'Com imagens', value: 'images' },
  { name: 'Com convites', value: 'invites' }, { name: 'Com embeds', value: 'embeds' },
];
function clearOptions(b) {
  return b.addIntegerOption((o) => o.setName('quantidade').setDescription('Quantas mensagens olhar (1 a 100)').setRequired(true).setMinValue(1).setMaxValue(100))
    .addUserOption((o) => o.setName('membro').setDescription('Só as mensagens deste membro'))
    .addStringOption((o) => o.setName('filtro').setDescription('Só um tipo de mensagem').addChoices(...CLEAR_FILTERS))
    .addStringOption((o) => o.setName('contem').setDescription('Só mensagens que contêm este texto').setMaxLength(100));
}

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
    ...['clear', 'purge'].map((n) => clearOptions(cmd(n, n === 'clear' ? 'Apagar mensagens do canal, com filtros' : 'Apagar mensagens do canal (igual ao /clear)', P.ManageMessages))),
    cmd('softban', 'Banir e desbanir na hora (expulsa e apaga as mensagens recentes)', P.BanMembers).addUserOption(userOpt).addStringOption(reasonOpt)
      .addIntegerOption((o) => o.setName('apagar_dias').setDescription('Apagar mensagens dos últimos N dias (1 a 7, padrão 1)').setMinValue(1).setMaxValue(7)),
    cmd('delwarn', 'Anular um warn pelo número do caso', P.ModerateMembers).addIntegerOption((o) => o.setName('caso').setDescription('Número do caso do warn').setRequired(true).setMinValue(1)),
    cmd('reason', 'Corrigir o motivo de um caso', P.ModerateMembers).addIntegerOption((o) => o.setName('caso').setDescription('Número do caso').setRequired(true).setMinValue(1))
      .addStringOption((o) => o.setName('motivo').setDescription('Novo motivo').setRequired(true).setMaxLength(500)),
    cmd('nick', 'Mudar ou tirar o apelido de um membro', P.ManageNicknames).addUserOption(userOpt)
      .addStringOption((o) => o.setName('apelido').setDescription('Novo apelido (vazio tira o apelido)').setMaxLength(32)),
    new SlashCommandBuilder().setName('role').setDescription('Dar ou tirar um cargo').setDefaultMemberPermissions(P.ManageRoles).setDMPermission(false)
      .addSubcommand((sc) => sc.setName('add').setDescription('Dar um cargo').addUserOption(userOpt).addRoleOption((o) => o.setName('cargo').setDescription('Cargo').setRequired(true)))
      .addSubcommand((sc) => sc.setName('remove').setDescription('Tirar um cargo').addUserOption(userOpt).addRoleOption((o) => o.setName('cargo').setDescription('Cargo').setRequired(true))),
    cmd('hide', 'Esconder este canal de quem não é da staff', P.ManageChannels),
    cmd('unhide', 'Mostrar este canal de novo', P.ManageChannels),
    cmd('voicekick', 'Desconectar um membro do canal de voz', P.MoveMembers).addUserOption(userOpt),
    cmd('move', 'Mover um membro para outro canal de voz', P.MoveMembers).addUserOption(userOpt)
      .addChannelOption((o) => o.setName('canal').setDescription('Canal de voz de destino').setRequired(true).addChannelTypes(ChannelType.GuildVoice, ChannelType.GuildStageVoice)),
    cmd('userinfo', 'Informações e histórico de um membro', P.ModerateMembers).addUserOption((o) => o.setName('membro').setDescription('Membro (vazio = você)')),
    cmd('serverinfo', 'Informações do servidor', P.ModerateMembers),
    cmd('avatar', 'Ver a foto de perfil de um membro', P.ModerateMembers).addUserOption((o) => o.setName('membro').setDescription('Membro (vazio = você)')),
    cmd('roleinfo', 'Informações de um cargo', P.ModerateMembers).addRoleOption((o) => o.setName('cargo').setDescription('Cargo').setRequired(true)),
    cmd('announce', 'Publicar um anúncio em embed', P.ManageMessages)
      .addChannelOption((o) => o.setName('canal').setDescription('Canal do anúncio').setRequired(true).addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement))
      .addStringOption((o) => o.setName('mensagem').setDescription('Texto do anúncio (use \\n para quebrar linha)').setRequired(true).setMaxLength(2000))
      .addStringOption((o) => o.setName('titulo').setDescription('Título (opcional)').setMaxLength(200))
      .addBooleanOption((o) => o.setName('marcar_everyone').setDescription('Marcar @everyone junto')),
    cmd('slowmode', 'Modo lento no canal', P.ManageChannels)
      .addStringOption((o) => o.setName('intervalo').setDescription('Ex.: 5s, 1m, 2h; 0 desliga').setRequired(true)),
    cmd('lock', 'Trancar este canal (só a staff fala)', P.ManageChannels).addStringOption(reasonOpt),
    cmd('unlock', 'Destrancar este canal', P.ManageChannels),
    new SlashCommandBuilder().setName('invites').setDescription('Convites do servidor').setDMPermission(false)
      .addSubcommand((sc) => sc.setName('ver').setDescription('Quantos convites alguém tem').addUserOption((o) => o.setName('membro').setDescription('Membro (vazio = você)')))
      .addSubcommand((sc) => sc.setName('ranking').setDescription('Quem mais convidou').addStringOption((o) => o.setName('periodo').setDescription('Período').addChoices({ name: 'Desde sempre', value: '0' }, { name: 'Últimos 7 dias', value: '7' }, { name: 'Últimos 30 dias', value: '30' })))
      .addSubcommand((sc) => sc.setName('quem').setDescription('Quem convidou este membro').addUserOption(userOpt))
      .addSubcommand((sc) => sc.setName('lista').setDescription('Pessoas que um membro convidou').addUserOption((o) => o.setName('membro').setDescription('Membro (vazio = você)')))
      .addSubcommand((sc) => sc.setName('bonus').setDescription('Equipe: dar ou tirar convites de um membro').addUserOption(userOpt).addIntegerOption((o) => o.setName('quantidade').setDescription('Quantos (negativo tira)').setRequired(true).setMinValue(-10000).setMaxValue(10000)))
      .addSubcommand((sc) => sc.setName('zerar').setDescription('Equipe: zerar os convites de um membro').addUserOption(userOpt)),
  ];
}
const feat = require('./feat');
const MOD_COMMANDS = new Set([...buildModCommands(), ...feat.allCommands()].map((c) => c.name));

/** Sugestões ao digitar. Devolve true se o comando é de uma função. */
async function autocomplete(interaction) {
  const def = feat.commandOwner(interaction.commandName);
  if (!def || !interaction.guild) return false;
  const list = feat.active(interaction.guild, def.id) && def.autocomplete ? def.autocomplete(feat.ctx(interaction.guild, def.id), interaction, interaction.options.getFocused().toLowerCase()) : [];
  await interaction.respond(list.slice(0, 25)).catch(() => {});
  return true;
}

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
  const blocked = feat.commandBlocked(guild, name, interaction.member, interaction.channel);
  if (blocked) return reply(interaction, ui.error('Comando indisponível', blocked));
  const own = feat.commandOwner(name);
  if (own) {
    if (!feat.active(guild, own.id)) return reply(interaction, ui.error('Função desligada', `Um administrador pode ligar no site: **Mod → Funções → ${own.name}**.`));
    feat.emit('command', guild, interaction).catch(() => {});
    try { return await own.command(feat.ctx(guild, own.id), interaction); } catch (e) { return reply(interaction, ui.error('Não deu certo', errMsg(e))); }
  }
  feat.emit('command', guild, interaction).catch(() => {});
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

    if (name === 'purge' || name === 'clear') {
      const n = o.getInteger('quantidade', true);
      const only = o.getUser('membro');
      const filter = o.getString('filtro') || 'all';
      const contains = (o.getString('contem') || '').toLowerCase();
      await interaction.deferReply(EPHEMERAL);
      const fetched = await interaction.channel.messages.fetch({ limit: 100 });
      const twoWeeks = Date.now() - 13.9 * 864e5;
      const test = {
        all: () => true, bots: (m) => m.author.bot, humans: (m) => !m.author.bot,
        links: (m) => /https?:\/\//i.test(m.content), files: (m) => m.attachments.size > 0,
        images: (m) => [...m.attachments.values()].some((a) => (a.contentType || '').startsWith('image/')) || m.embeds.some((e) => e.image || e.thumbnail),
        invites: (m) => /(discord\.gg|discord(app)?\.com\/invite)\//i.test(m.content), embeds: (m) => m.embeds.length > 0,
      }[filter] || (() => true);
      if (only && WL.has(guild, only.id)) return reply(interaction, ui.error('Não é possível', WL.DENIED));
      const pick = [...fetched.values()]
        .filter((m) => !WL.has(guild, m.author.id))
        .filter((m) => m.createdTimestamp > twoWeeks && !m.pinned)
        .filter((m) => (!only || m.author.id === only.id) && test(m) && (!contains || (m.content || '').toLowerCase().includes(contains)))
        .slice(0, n);
      const deleted = pick.length ? await interaction.channel.bulkDelete(pick, true) : new Map();
      const what = [only ? `de <@${only.id}>` : null, filter !== 'all' ? CLEAR_FILTERS.find((f) => f.value === filter).name.toLowerCase() : null, contains ? `com "${truncate(contains, 40)}"` : null].filter(Boolean).join(', ');
      return reply(interaction, ui.success('Mensagens apagadas', `**${deleted.size}** mensagem(ns) apagada(s)${what ? ` (${what})` : ''}.\n-# Mensagens fixadas e com mais de 14 dias ou de quem está na whitelist não são apagadas.`));
    }

    if (name === 'softban') {
      const user = o.getUser('membro', true);
      const member = await guild.members.fetch(user.id).catch(() => null);
      const why = WL.has(guild, user.id) ? WL.DENIED : C.hierarchyError(guild, actor, member);
      if (why) return reply(interaction, ui.error('Não é possível', why));
      await interaction.deferReply(EPHEMERAL);
      const c = C.addCase(guild, { type: 'kick', userId: user.id, userTag: user.username, modId: interaction.user.id, reason: `Softban: ${reason}` });
      const dm = await C.dmUser(user, guild, c);
      await guild.members.ban(user.id, { reason: `${BOT_NAME}: softban — ${reason}`, deleteMessageSeconds: (o.getInteger('apagar_dias') || 1) * 86400 });
      await guild.members.unban(user.id, `${BOT_NAME}: fim do softban`).catch(() => {});
      await C.postCase(guild, c);
      return reply(interaction, resultEmbed({ case: c, dm, extra: [] }, 'Mensagens recentes apagadas; a pessoa pode voltar com um convite.'));
    }

    if (name === 'delwarn' || name === 'reason') {
      const c = C.cases(state).find((x) => x.id === o.getInteger('caso', true));
      if (!c) return reply(interaction, ui.error('Caso não encontrado', 'Veja os números com `/history`.'));
      if (name === 'delwarn') {
        if (c.type !== 'warn') return reply(interaction, ui.error('Não é um warn', `O caso #${c.id} é ${C.TYPES[c.type]?.label || c.type}.`));
        c.active = false;
        storage.saveGuildState(guild.id);
        return reply(interaction, ui.success('Warn anulado', `O warn #${c.id} de <@${c.userId}> não conta mais. Agora são **${C.activeWarns(state, c.userId).length}** warn(s) ativo(s).`));
      }
      c.reason = truncate(o.getString('motivo', true), 500);
      storage.saveGuildState(guild.id);
      return reply(interaction, ui.success('Motivo corrigido', `Caso **#${c.id}** atualizado.`).addFields(ui.field('Novo motivo', c.reason)));
    }

    if (name === 'nick') {
      const user = o.getUser('membro', true);
      const member = await guild.members.fetch(user.id).catch(() => null);
      if (!member) return reply(interaction, ui.error('Membro não encontrado', 'Essa pessoa não está no servidor.'));
      const why = member.id === interaction.user.id ? null : C.hierarchyError(guild, actor, member);
      if (why) return reply(interaction, ui.error('Não é possível', why));
      const nick = o.getString('apelido') || null;
      await member.setNickname(nick, `${BOT_NAME}: /nick por ${interaction.user.username}`);
      return reply(interaction, ui.success(nick ? 'Apelido alterado' : 'Apelido removido', nick ? `<@${member.id}> agora é **${truncate(nick, 40)}**.` : `<@${member.id}> voltou ao nome original.`));
    }

    if (name === 'role') {
      const sub = o.getSubcommand();
      const user = o.getUser('membro', true);
      const role = o.getRole('cargo', true);
      const member = await guild.members.fetch(user.id).catch(() => null);
      if (!member) return reply(interaction, ui.error('Membro não encontrado', 'Essa pessoa não está no servidor.'));
      if (role.managed || role.id === guild.id) return reply(interaction, ui.error('Cargo inválido', 'Esse cargo é de uma integração ou é o @everyone.'));
      if (actor.id !== guild.ownerId && role.position >= actor.roles.highest.position) return reply(interaction, ui.error('Não é possível', 'Esse cargo é igual ou acima do seu.'));
      if (role.position >= guild.members.me.roles.highest.position) return reply(interaction, ui.error('Não é possível', 'Esse cargo está acima do meu. Arraste o cargo do VANTIS para cima.'));
      if (sub !== 'add' && member.id !== interaction.user.id && WL.has(guild, member.id)) return reply(interaction, ui.error('Não é possível', WL.DENIED));
      if (sub === 'add') await member.roles.add(role, `${BOT_NAME}: /role por ${interaction.user.username}`);
      else await member.roles.remove(role, `${BOT_NAME}: /role por ${interaction.user.username}`);
      return reply(interaction, ui.success(sub === 'add' ? 'Cargo dado' : 'Cargo removido', `<@&${role.id}> ${sub === 'add' ? 'dado a' : 'tirado de'} <@${member.id}>.`));
    }

    if (name === 'hide' || name === 'unhide') {
      const ch = interaction.channel;
      await ch.permissionOverwrites.edit(guild.roles.everyone, { ViewChannel: name === 'hide' ? false : null }, { reason: `${BOT_NAME}: /${name} por ${interaction.user.username}` });
      return reply(interaction, ui.success(name === 'hide' ? 'Canal escondido' : 'Canal visível', name === 'hide' ? `<#${ch.id}> só aparece para quem tem permissão própria (a staff).` : `<#${ch.id}> voltou a aparecer para todos.`));
    }

    if (name === 'voicekick' || name === 'move') {
      const user = o.getUser('membro', true);
      const member = await guild.members.fetch(user.id).catch(() => null);
      if (!member?.voice?.channelId) return reply(interaction, ui.error('Fora da voz', 'Essa pessoa não está em nenhum canal de voz.'));
      if (member.id !== interaction.user.id && WL.has(guild, member.id)) return reply(interaction, ui.error('Não é possível', WL.DENIED));
      const target = name === 'move' ? o.getChannel('canal', true) : null;
      await member.voice.setChannel(target, `${BOT_NAME}: /${name} por ${interaction.user.username}`);
      return reply(interaction, ui.success(name === 'move' ? 'Membro movido' : 'Membro desconectado', name === 'move' ? `<@${member.id}> foi para <#${target.id}>.` : `<@${member.id}> saiu do canal de voz.`));
    }

    if (name === 'userinfo' || name === 'avatar') {
      const user = o.getUser('membro') || interaction.user;
      const member = await guild.members.fetch(user.id).catch(() => null);
      if (name === 'avatar') {
        const url = (member || user).displayAvatarURL({ size: 1024 });
        return reply(interaction, ui.base('Avatar').setTitle(truncate(user.username, 100)).setImage(url).setURL(url));
      }
      const all = C.cases(state).filter((c) => c.userId === user.id);
      const e = ui.base('Membro').setTitle(truncate(member?.displayName || user.username, 100)).setThumbnail(user.displayAvatarURL({ size: 256 }))
        .addFields(
          ...ui.row(
            ui.field('Usuário', `<@${user.id}>\n-# \`${user.id}\``),
            ui.field('Conta criada', ts(user.createdTimestamp, 'R')),
            ui.field('Entrou no servidor', member?.joinedTimestamp ? ts(member.joinedTimestamp, 'R') : 'Não está no servidor'),
          ),
          ...ui.row(
            ui.field('Warns ativos', `**${C.activeWarns(state, user.id).length}**`),
            ui.field('Casos', `**${all.length}**`),
            ui.field('Castigo', member?.communicationDisabledUntilTimestamp > Date.now() ? `até ${ts(member.communicationDisabledUntilTimestamp, 't')}` : 'Nenhum'),
          ),
        );
      if (member) {
        const roles = member.roles.cache.filter((r) => r.id !== guild.id).sort((a, b) => b.position - a.position);
        e.addFields(ui.field(`Cargos (${roles.size})`, roles.size ? truncate(roles.first(15).map((r) => `<@&${r.id}>`).join(' '), 1000) : 'Nenhum'));
      }
      return reply(interaction, e);
    }

    if (name === 'serverinfo') {
      const e = ui.base('Servidor').setTitle(truncate(guild.name, 100)).setThumbnail(guild.iconURL({ size: 256 }))
        .addFields(
          ...ui.row(ui.field('Owner do Servidor', `<@${guild.ownerId}>`), ui.field('Criado', ts(guild.createdTimestamp, 'R')), ui.field('Membros', `**${guild.memberCount}**`)),
          ...ui.row(ui.field('Canais', `**${guild.channels.cache.size}**`), ui.field('Cargos', `**${guild.roles.cache.size}**`), ui.field('Boosts', `**${guild.premiumSubscriptionCount || 0}**`)),
          ...ui.row(ui.field('Casos de moderação', `**${C.cases(state).length}**`), ui.field('Banimentos temporários', `**${(state.modTempBans || []).length}**`), ui.field('ID', `\`${guild.id}\``)),
        );
      return reply(interaction, e);
    }

    if (name === 'roleinfo') {
      const role = o.getRole('cargo', true);
      const perms = role.permissions.has(P.Administrator) ? 'Administrador (todas)' : role.permissions.toArray().slice(0, 12).join(', ') || 'Nenhuma';
      const e = ui.base('Cargo').setTitle(truncate(role.name, 100))
        .addFields(
          ...ui.row(ui.field('Cargo', `<@&${role.id}>`), ui.field('Membros', `**${role.members.size}**`), ui.field('Posição', `**${role.position}**`)),
          ...ui.row(ui.field('Cor', role.hexColor), ui.field('Separado', role.hoist ? 'Sim' : 'Não'), ui.field('Mencionável', role.mentionable ? 'Sim' : 'Não')),
          ui.field('Permissões', truncate(perms, 1000)),
        );
      return reply(interaction, e);
    }

    if (name === 'announce') {
      const ch = o.getChannel('canal', true);
      const text = o.getString('mensagem', true).replace(/\\n/g, '\n');
      const title = o.getString('titulo');
      const everyone = o.getBoolean('marcar_everyone') === true;
      if (everyone && !actor.permissions.has(P.MentionEveryone)) return reply(interaction, ui.error('Sem permissão', 'Você não pode marcar @everyone.'));
      const e = ui.base('Anúncio').setDescription(text);
      if (title) e.setTitle(title);
      ui.footer(e, `Por ${interaction.user.username}`);
      M.restyle(guild, e);
      await ch.send({ content: everyone ? '@everyone' : undefined, embeds: [e], allowedMentions: { parse: everyone ? ['everyone'] : [] } });
      return reply(interaction, ui.success('Anúncio publicado', `Enviado em <#${ch.id}>.`));
    }

    if (name === 'slowmode') {
      const raw = o.getString('intervalo', true).trim();
      const ms = raw === '0' ? 0 : C.parseDuration(/^\d+$/.test(raw) ? `${raw}s` : raw);
      if (ms === null || ms > 6 * 36e5) return reply(interaction, ui.error('Intervalo inválido', 'Use de `1s` até `6h`, ou `0` para desligar.'));
      await interaction.channel.setRateLimitPerUser(Math.round(ms / 1000), `${BOT_NAME}: /slowmode por ${interaction.user.username}`);
      return reply(interaction, ui.success(ms ? 'Modo lento ligado' : 'Modo lento desligado', ms ? `Cada pessoa pode mandar uma mensagem a cada **${C.fmtDuration(ms)}** em <#${interaction.channelId}>.` : `<#${interaction.channelId}> voltou ao normal.`));
    }

    if (name === 'invites') {
      const sub = o.getSubcommand();
      const mod = getMod(state);
      if (!mod.enabled || !mod.invEnabled) return reply(interaction, ui.error('Convites desligados', 'Um administrador pode ligar no site: **Mod → Entrada e convites → Opções de convites**.'));
      const user = o.getUser('membro') || interaction.user;
      const line = (s) => `**${s.total}** convite(s)\n-# ${s.real} no servidor · ${s.left} saíram · ${s.fake} não contaram${s.bonus ? ` · ${s.bonus > 0 ? '+' : ''}${s.bonus} da equipe` : ''}${s.imported ? ` · ${s.imported} de antes do bot` : ''}`;
      const open = { embeds: [], allowedMentions: { parse: [] } };
      const show = (e) => interaction.reply({ ...open, embeds: [M.restyle(guild, e)] });
      if (['bonus', 'zerar'].includes(sub)) {
        if (!actor.permissions.has(P.ManageGuild)) return reply(interaction, ui.error('Sem permissão', 'Só quem tem Gerenciar servidor pode fazer isso.'));
        if (sub === 'zerar') invites.reset(guild, user.id);
        else await invites.addBonus(guild, user.id, o.getInteger('quantidade', true));
        if (sub === 'zerar') await invites.syncRewards(guild, user.id);
        return reply(interaction, ui.success('Convites atualizados', `<@${user.id}>: ${line(invites.stats(guild, user.id))}`));
      }
      if (sub === 'ver') {
        const s = invites.stats(guild, user.id);
        const next = invites.data(guild).rewards.find((r) => r.at > s.total);
        return show(ui.base('Convites').setTitle(`Convites de ${truncate(user.username, 80)}`).setThumbnail(user.displayAvatarURL({ size: 128 })).setDescription(`${line(s)}${next ? `\n\nFaltam **${next.at - s.total}** para ganhar <@&${next.roleId}>.` : ''}`));
      }
      if (sub === 'ranking') {
        const days = Number(o.getString('periodo') || 0);
        const list = invites.ranking(guild, { since: days ? Date.now() - days * 864e5 : 0 }).filter((r) => r.total > 0);
        const mine = list.findIndex((r) => r.id === interaction.user.id);
        return show(ui.base('Convites').setTitle(`Ranking de convites${days ? ` · ${days} dias` : ''}`)
          .setDescription(list.length ? `${list.slice(0, 10).map((r, n) => `**${n + 1}.** <@${r.id}>: **${r.total}**`).join('\n')}${mine >= 10 ? `\n\nVocê está em **${mine + 1}º**, com **${list[mine].total}**.` : ''}` : 'Ninguém convidou ainda.'));
      }
      const people = invites.data(guild).people;
      if (sub === 'quem') {
        const p = people[user.id];
        return show(ui.base('Convites').setTitle(`Quem convidou ${truncate(user.username, 80)}`).setDescription(p?.by ? `<@${p.by}>, com o convite \`${p.code}\`, ${ts(p.at, 'R')}.` : 'Não sei quem convidou. A pessoa pode ter entrado antes do rastreador ou pelo link do servidor.'));
      }
      const list = Object.entries(people).filter(([, p]) => p.by === user.id).sort((a, b) => b[1].at - a[1].at);
      return show(ui.base('Convites').setTitle(`Convidados de ${truncate(user.username, 80)}`).setDescription(list.length ? `${list.slice(0, 20).map(([id, p]) => `<@${id}> ${ts(p.at, 'R')}${p.fake ? ' · não contou' : p.left ? ' · saiu' : ''}`).join('\n')}${list.length > 20 ? `\n-# e mais ${list.length - 20}` : ''}` : 'Ninguém ainda.'));
    }

    if (name === 'lock' || name === 'unlock') {
      const ch = interaction.channel;
      if (!ch || ![ChannelType.GuildText, ChannelType.GuildAnnouncement, ChannelType.GuildForum].includes(ch.type)) return reply(interaction, ui.error('Canal inválido', 'Use num canal de texto.'));
      await ch.permissionOverwrites.edit(guild.roles.everyone, { SendMessages: name === 'lock' ? false : null }, { reason: `${BOT_NAME}: /${name} por ${interaction.user.username}` });
      const note = name === 'lock' && M.build(guild, 'channelLock', M.varsOf(guild, null, { reason: truncate(reason, 300) }), { embeds: [ui.base('Moderação').setTitle('Canal trancado').setDescription(`Só a staff pode falar aqui por enquanto.\n> ${truncate(reason, 300)}`)] });
      if (note) await ch.send(note).catch(() => {});
      return reply(interaction, ui.success(name === 'lock' ? 'Canal trancado' : 'Canal destrancado', `<#${ch.id}> ${name === 'lock' ? 'só aceita mensagens da staff' : 'voltou ao normal'}.`));
    }
  } catch (e) {
    return reply(interaction, ui.error('Não deu certo', errMsg(e), 'Confira se o cargo do VANTIS está acima do membro e se ele tem as permissões necessárias.'));
  }
  return reply(interaction, ui.error('Comando desconhecido', 'Esse comando não existe nesta versão.'));
}

module.exports = { autocomplete, buildModCommands, MOD_COMMANDS, handleModCommand, modLicenseEmbed, setHubUrl };
