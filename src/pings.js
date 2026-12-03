'use strict';

/**
 * Sistema de ping, só no servidor Normalize: cada um pega os cargos que quer por botão e o /chamar marca quem pegou.
 * Usa o registro "util-<servidor>" criado pela versão anterior, para o painel já publicado continuar valendo.
 */
const { SlashCommandBuilder, PermissionFlagsBits: P, ChannelType, MessageFlags } = require('discord.js');
const storage = require('./storage');
const licensing = require('./licensing');
const { truncate, errMsg, BOT_NAME } = require('./util');

const GUILD_ID = '1575328405828796558';
const allowed = (guild) => guild?.id === GUILD_ID;
const COOLDOWN = 10 * 60_000;

// `staff`: só a equipe chama.
const CALLS = {
  spar: { role: 'Spar', text: 'chamou para um spar' },
  queue: { role: 'Queue', text: 'está chamando para a queue' },
  aposta: { role: 'Apostas', text: 'está chamando para uma aposta' },
  torneio: { role: 'Torneio', text: 'avisou sobre o torneio', staff: true },
  evento: { role: 'Eventos', text: 'avisou sobre um evento', staff: true },
  aviso: { role: 'Avisos', text: 'publicou um aviso', staff: true },
};

// Cargos com estas permissões nunca são dados por botão: qualquer membro viraria staff.
const DANGEROUS = P.Administrator | P.ManageGuild | P.ManageRoles | P.ManageChannels | P.ManageWebhooks | P.BanMembers | P.KickMembers
  | P.ModerateMembers | P.ManageMessages | P.MentionEveryone | P.ManageNicknames | P.MoveMembers | P.MuteMembers | P.DeafenMembers | P.ViewAuditLog;

const key = (guild) => `util-${guild.id}`;
function state(guild) {
  const s = storage.getGuildState(key(guild));
  s.util ??= {};
  const n = (s.util.normalize ??= {});
  n.roles ??= {}; n.channels ??= {}; n.calls ??= {};
  return n;
}
const save = (guild) => storage.saveGuildState(key(guild));

function buildCommands() {
  const types = Object.entries(CALLS).map(([value, c]) => ({ name: `${c.role}${c.staff ? ' (equipe)' : ''}`, value }));
  const cmd = (n, d) => new SlashCommandBuilder().setName(n).setDescription(d).setDMPermission(false);
  return [
    cmd('chamar', 'Marcar quem quer jogar')
      .addStringOption((o) => o.setName('tipo').setDescription('Quem chamar').setRequired(true).addChoices(...types))
      .addStringOption((o) => o.setName('mensagem').setDescription('Opcional').setMaxLength(300)).toJSON(),
    cmd('canal-ping', 'Escolher em que canal cada chamada aparece').setDefaultMemberPermissions(P.Administrator)
      .addStringOption((o) => o.setName('tipo').setDescription('Tipo de chamada').setRequired(true).addChoices(...types))
      .addChannelOption((o) => o.setName('canal').setDescription('Canal').setRequired(true).addChannelTypes(ChannelType.GuildText)).toJSON(),
  ];
}
const COMMANDS = new Set(['chamar', 'canal-ping']);

function roleProblem(guild, role) {
  if (!role || role.id === guild.id) return 'o cargo não existe mais';
  if (role.managed || role.permissions.bitfield & DANGEROUS) return 'o cargo tem permissões de equipe';
  const me = guild.members.me;
  if (me && role.position >= me.roles.highest.position) return 'o cargo está acima do cargo do VANTIS';
  return null;
}

/** Botões do painel de cargos. Devolve true se era do painel. */
async function onButton(interaction) {
  if (!interaction.customId?.startsWith('vr|')) return false;
  const { guild } = interaction;
  const roleId = interaction.customId.split('|')[2];
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const say = (content) => interaction.editReply({ content, allowedMentions: { parse: [] } });
  if (!allowed(guild) || !licensing.isActive(guild, 'mod') || !Object.values(state(guild).roles).includes(roleId)) { await say('Este painel não está mais ativo.'); return true; }
  try {
    const member = await guild.members.fetch(interaction.user.id);
    if (member.roles.cache.has(roleId)) {
      await member.roles.remove(roleId, `${BOT_NAME}: painel de cargos`);
      await say(`Você perdeu <@&${roleId}>.`);
      return true;
    }
    const problem = roleProblem(guild, guild.roles.cache.get(roleId));
    if (problem) throw new Error(problem);
    await member.roles.add(roleId, `${BOT_NAME}: painel de cargos`);
    await say(`Você recebeu <@&${roleId}>.`);
  } catch (e) {
    console.warn(`[pings] ${guild.name}: ${errMsg(e)}`);
    await say('Não consegui mudar seu cargo. Avise a equipe.');
  }
  return true;
}

const staffCan = (m) => [P.Administrator, P.ManageChannels, P.ManageMessages].some((x) => m.permissions?.has(x));
async function call(guild, member, type, message, now = Date.now()) {
  const c = CALLS[type];
  const s = state(guild);
  if (!c) throw new Error('Tipo inválido.');
  if (c.staff && !staffCan(member)) throw new Error('Só a equipe pode chamar este cargo.');
  const role = guild.roles.cache.get(s.roles[type]);
  const ch = guild.channels.cache.get(s.channels[type]);
  if (!role) throw new Error('O cargo não existe mais.');
  if (!ch) throw new Error('Falta escolher o canal desta chamada. Um administrador pode usar /canal-ping.');
  const left = COOLDOWN - (now - (s.calls[type] || 0));
  if (left > 0 && !member.permissions?.has(P.Administrator)) throw new Error(`Este cargo foi chamado há pouco. Tente de novo em ${Math.ceil(left / 60_000)} min.`);
  const before = s.calls[type];
  s.calls[type] = now; // marca antes de enviar: dois comandos juntos não chamam duas vezes
  save(guild);
  try {
    await ch.send({ content: truncate(`<@&${role.id}> <@${member.id}> ${c.text}.${message ? `\n> ${message.replace(/\s+/g, ' ')}` : ''}`, 1900), allowedMentions: { roles: [role.id], users: [] } });
  } catch (e) {
    s.calls[type] = before; save(guild);
    throw new Error(`Não consegui enviar: ${errMsg(e)}`);
  }
  return ch.id;
}

async function handle(interaction) {
  const { guild, member, options: o, commandName } = interaction;
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const say = (content) => interaction.editReply({ content: truncate(content, 1900), allowedMentions: { parse: [] } });
  if (!allowed(guild)) return say('Este comando não existe neste servidor.');
  if (!licensing.isActive(guild, 'mod')) return say('O VANTIS Mod não está ativo neste servidor.');
  try {
    if (commandName === 'chamar') return say(`Chamada enviada em <#${await call(guild, member, o.getString('tipo', true), o.getString('mensagem'))}>.`);
    if (!member.permissions?.has(P.Administrator) && guild.ownerId !== member.id) return say('Só administradores podem usar este comando.');
    const type = o.getString('tipo', true);
    const ch = o.getChannel('canal', true);
    state(guild).channels[type] = ch.id;
    save(guild);
    return say(`Pronto: as chamadas de ${CALLS[type].role} vão para <#${ch.id}>.`);
  } catch (e) {
    return say(e.message);
  }
}

module.exports = { GUILD_ID, allowed, buildCommands, COMMANDS, onButton, call, handle, state, CALLS };
