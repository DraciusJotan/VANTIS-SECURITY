'use strict';

const {
  SlashCommandBuilder,
  PermissionFlagsBits: P,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  MessageFlags,
  ChannelType,
  ComponentType,
} = require('discord.js');
const storage = require('./storage');
const antiraid = require('./antiraid');
const lockdown = require('./lockdown');
const backup = require('./backup');
const actions = require('./actions');
const { incidentEmbed, INCIDENT_INFO, SEVERITY } = require('./incidents');
const { CONFIG_SPEC, ACTION_CHOICES } = require('./config');
const { COLORS, ts, truncate, errMsg } = require('./util');
const ui = require('./ui');

const EPHEMERAL = { flags: MessageFlags.Ephemeral };
const NO_PINGS = { allowedMentions: { parse: [] } };
const reply = (interaction, embed, extra = {}) => interaction.reply({ embeds: [embed], ...EPHEMERAL, ...NO_PINGS, ...extra });

/** Link do dashboard web (definido pelo index.js quando o dashboard está ligado). */
let dashboardUrl = null;
function setDashboardUrl(url) {
  dashboardUrl = url;
}

// ---------------------------------------------------------------------------
// Definições
// ---------------------------------------------------------------------------

function addConfigOption(sub, spec) {
  const desc = truncate(spec.label, 100);
  switch (spec.type) {
    case 'bool':
      return sub.addBooleanOption((o) => o.setName(spec.opt).setDescription(desc));
    case 'channel':
      return sub.addChannelOption((o) =>
        o.setName(spec.opt).setDescription(desc).addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement),
      );
    case 'role':
      return sub.addRoleOption((o) => o.setName(spec.opt).setDescription(desc));
    case 'int':
      return sub.addIntegerOption((o) => o.setName(spec.opt).setDescription(desc).setMinValue(spec.min).setMaxValue(spec.max));
    case 'choice':
      return sub.addStringOption((o) => o.setName(spec.opt).setDescription(desc).addChoices(...spec.choices));
    default:
      throw new Error(`Tipo de opção desconhecido: ${spec.type}`);
  }
}

function buildCommands() {
  const security = new SlashCommandBuilder()
    .setName('security')
    .setDescription('Proteção do servidor (anti-raid)')
    .setDefaultMemberPermissions(P.Administrator)
    .setDMPermission(false)
    .addSubcommand((s) => s.setName('status').setDescription('Status da proteção'))
    .addSubcommand((s) => s.setName('dashboard').setDescription('Link do painel web de configuração'))
    .addSubcommand((s) =>
      s
        .setName('lockdown')
        .setDescription('Ativar o bloqueio (modo de emergência)')
        .addStringOption((o) => o.setName('motivo').setDescription('Motivo do bloqueio').setMaxLength(300))
        .addIntegerOption((o) =>
          o.setName('duracao_min').setDescription('Desbloquear sozinho após N minutos (vazio = manual)').setMinValue(1).setMaxValue(10080),
        ),
    )
    .addSubcommand((s) => s.setName('unlock').setDescription('Desativar o bloqueio'))
    .addSubcommand((s) =>
      s
        .setName('logs')
        .setDescription('Consultar incidentes')
        .addIntegerOption((o) => o.setName('quantidade').setDescription('Quantos incidentes mostrar (padrão 10)').setMinValue(1).setMaxValue(25))
        .addStringOption((o) => o.setName('incidente').setDescription('ID de um incidente para ver os detalhes')),
    )
    .addSubcommandGroup((g) => {
      g.setName('config').setDescription('Configurar a proteção');
      g.addSubcommand((s) => s.setName('ver').setDescription('Mostrar a configuração atual'));
      g.addSubcommand((s) =>
        s
          .setName('confiaveis')
          .setDescription('Usuários/bots que o anti-raid ignora')
          .addStringOption((o) =>
            o
              .setName('acao')
              .setDescription('O que fazer')
              .setRequired(true)
              .addChoices({ name: 'Adicionar', value: 'add' }, { name: 'Remover', value: 'remove' }, { name: 'Listar', value: 'list' }),
          )
          .addUserOption((o) => o.setName('usuario').setDescription('Usuário ou bot')),
      );
      for (const [name, group] of Object.entries(CONFIG_SPEC)) {
        g.addSubcommand((s) => {
          s.setName(name).setDescription(truncate(group.description, 100));
          for (const spec of group.options) addConfigOption(s, spec);
          return s;
        });
      }
      return g;
    });

  const backupCmd = new SlashCommandBuilder()
    .setName('backup')
    .setDescription('Backup e restauração da estrutura do servidor')
    .setDefaultMemberPermissions(P.Administrator)
    .setDMPermission(false)
    .addSubcommand((s) =>
      s
        .setName('create')
        .setDescription('Criar backup')
        .addStringOption((o) => o.setName('nome').setDescription('Nome para identificar o backup').setMaxLength(60)),
    )
    .addSubcommand((s) => s.setName('list').setDescription('Consultar backups'))
    .addSubcommand((s) =>
      s
        .setName('restore')
        .setDescription('Restaurar estrutura')
        .addStringOption((o) => o.setName('id').setDescription('ID do backup (vazio = último backup bom, de antes do ataque)').setAutocomplete(true))
        .addBooleanOption((o) =>
          o.setName('remover_extras').setDescription('Apagar canais e cargos que não existem no backup (ex.: criados pela raid)'),
        ),
    )
    .addSubcommand((s) =>
      s
        .setName('delete')
        .setDescription('Apagar um backup')
        .addStringOption((o) => o.setName('id').setDescription('ID do backup').setRequired(true).setAutocomplete(true)),
    );

  return [security, backupCmd];
}

// ---------------------------------------------------------------------------
// Utilidades
// ---------------------------------------------------------------------------

const REQUIRED_PERMS = [
  ['ViewAuditLog', 'Ver registro de auditoria'],
  ['ManageChannels', 'Gerenciar canais'],
  ['ManageRoles', 'Gerenciar cargos'],
  ['ManageGuild', 'Gerenciar servidor'],
  ['KickMembers', 'Expulsar membros'],
  ['BanMembers', 'Banir membros'],
  ['ModerateMembers', 'Castigar membros'],
  ['ManageMessages', 'Gerenciar mensagens'],
  ['ManageWebhooks', 'Gerenciar webhooks'],
];

function botHealth(guild) {
  const me = guild.members.me;
  const issues = [];
  if (!me) return ['Não consegui verificar minhas permissões'];
  if (!me.permissions.has(P.Administrator)) {
    const missing = REQUIRED_PERMS.filter(([p]) => !me.permissions.has(P[p])).map(([, label]) => label);
    if (missing.length) issues.push(`Permissões faltando: ${missing.join(', ')}. Sem elas parte da proteção não funciona.`);
  }
  const above = guild.roles.cache.filter((r) => !r.managed && r.position > me.roles.highest.position).size;
  if (above) issues.push(`${above} cargo(s) estão acima do meu, e não consigo agir sobre quem os tem. Arraste meu cargo para o topo em Configurações → Cargos.`);
  const botsAbove = guild.members.cache.filter((m) => m.user.bot && m.id !== me.id && m.roles.highest.position >= me.roles.highest.position);
  if (botsAbove.size) {
    const names = botsAbove.map((m) => m.user.username).slice(0, 5).join(', ');
    issues.push(`Bot(s) com cargo acima ou no mesmo nível do meu: ${names}. Se um deles for usado num ataque, não consigo expulsá-lo. Arraste meu cargo para cima deles.`);
  }
  return issues;
}

function isAuthorized(interaction) {
  return interaction.guild.ownerId === interaction.user.id || interaction.memberPermissions?.has(P.Administrator);
}

function fmtValue(spec, value) {
  if (spec.type === 'bool') return value ? '✅ Sim' : '❌ Não';
  if (spec.type === 'channel') return value ? `<#${value}>` : '*não definido*';
  if (spec.type === 'role') return value ? `<@&${value}>` : '*não definido*';
  if (spec.type === 'choice') return spec.choices.find((c) => c.value === value)?.name || String(value);
  return `\`${value}\``;
}

// ---------------------------------------------------------------------------
// /security
// ---------------------------------------------------------------------------

async function securityStatus(interaction) {
  const guild = interaction.guild;
  const state = storage.getGuildState(guild.id);
  const { config } = state;
  const backups = storage.listBackups(guild.id);
  const recent = state.incidents.filter((i) => i.at >= Date.now() - 86_400_000);
  const critical = recent.filter((i) => i.severity === 'critical').length;
  const health = botHealth(guild);
  const ld = state.lockdown;

  let color = COLORS.ok;
  let headline;
  if (ld?.active) {
    color = COLORS.danger;
    headline = [
      '## 🔒 Modo de emergência ATIVO',
      `Desde ${ts(ld.since, 'R')}${ld.auto ? ' — ativado **automaticamente** pelo bot' : ld.byId ? ` — ativado por <@${ld.byId}>` : ''}.`,
      `**Motivo:** ${truncate(ld.reason, 300)}`,
      ld.unlockAt ? `**Desbloqueio automático:** ${ts(ld.unlockAt, 'R')}` : '**Desbloqueio:** manual, com `/security unlock`',
      `**Entradas barradas até agora:** ${ld.blockedJoins || 0}`,
    ].join('\n');
  } else if (!config.enabled) {
    color = COLORS.warn;
    headline = '## ⏸️ Proteção desativada\nO anti-raid não está monitorando nada. Para ligar: `/security config geral ativo:True`.';
  } else {
    headline = '## 🛡️ Servidor protegido\nO anti-raid está monitorando entradas, canais, cargos, permissões e spam.';
  }
  if (health.length && !ld?.active) color = COLORS.warn;

  const embed = ui
    .base(color)
    .setTitle(`Status da proteção — ${guild.name}`)
    .setThumbnail(guild.iconURL({ size: 128 }))
    .setDescription(headline)
    .addFields(
      ui.field(
        '🚪 Entradas',
        `Raid se **${config.joinLimit}** entrarem em **${config.joinWindowSec}s**\nou **${config.newAccountLimit}** contas com menos de **${config.minAccountAgeDays} dias** em **${config.newAccountWindowSec}s**`,
        true,
      ),
      ui.field(
        '🏗️ Estrutura (por pessoa, em ' + config.actionWindowSec + 's)',
        `Apagar canais: **${config.channelDeleteLimit}** • criar: **${config.channelCreateLimit}**\nCriar cargos: **${config.roleCreateLimit}** • apagar: **${config.roleDeleteLimit}**\nPermissões: **${config.permChangeLimit}** • banir/expulsar: **${config.banKickLimit}**`,
        true,
      ),
      ui.field(
        '💬 Spam',
        `**${config.spamMessages}** msgs em **${config.spamWindowSec}s** ou **${config.spamDuplicates}** iguais\n**${config.spamMentions}** menções numa mensagem\nCastigo: **${config.spamTimeoutMin ? `${config.spamTimeoutMin} min` : 'nenhum'}**`,
        true,
      ),
      ui.field(
        '⚡ Resposta a ataques',
        [
          `Emergência automática: **${config.autoLockdown ? 'sim' : 'não'}**`,
          `Contra o responsável: **${ACTION_CHOICES.executor.find((c) => c.value === config.executorAction)?.name}**`,
          `Desfazer criações: **${config.undoCreations ? 'sim' : 'não'}** • reverter permissões: **${config.revertDangerousPerms ? 'sim' : 'não'}**`,
          `Nome/ícone do servidor: **${config.protectServerSettings ? 'protegidos' : 'livres'}** • renomeações: **${config.renameLimit}** por pessoa`,
          `Bots de não confiáveis: **${config.blockBotAdds ? 'expulsos' : 'permitidos'}** • links de golpe: **${config.blockScamLinks ? 'bloqueados' : 'permitidos'}** • convites: **${config.blockInvites ? 'bloqueados' : 'permitidos'}**`,
          `Alertas em: ${config.logChannelId ? `<#${config.logChannelId}>` : '*DM do dono (configure um canal de logs)*'}${config.alertRoleId ? ` marcando <@&${config.alertRoleId}>` : ''}`,
          `Usuários confiáveis: **${config.trustedUserIds.length}**`,
        ].join('\n'),
      ),
      ui.field(
        '💾 Backups',
        backups.length
          ? `**${backups.length}** salvos • último ${ts(backups[0].createdAt, 'R')} (\`${backups[0].id}\`)\nAutomático: **${config.backupIntervalHours ? `a cada ${config.backupIntervalHours}h` : 'desligado'}**`
          : '⚠️ Nenhum backup ainda! Crie um agora com `/backup create` — sem backup não é possível restaurar o servidor depois de um ataque.',
        true,
      ),
      ui.field(
        '📜 Últimas 24h',
        recent.length ? `**${recent.length}** incidente(s)${critical ? `, **${critical}** crítico(s)` : ''}\nVeja com \`/security logs\`` : 'Nenhum incidente 🎉',
        true,
      ),
    );

  if (health.length) embed.addFields(ui.field('⚠️ Precisa de atenção', ui.bullets(health)));
  if (dashboardUrl) embed.addFields(ui.field('🖥️ Painel web', `[Abrir dashboard](${dashboardUrl})`));
  await reply(interaction, embed);
}

async function securityDashboard(interaction) {
  if (!dashboardUrl) {
    return reply(
      interaction,
      ui.warn(
        'Dashboard desligado',
        'O painel web ainda não foi configurado neste bot.',
      ).addFields(ui.field('💡 Como ligar', 'Quem hospeda o bot precisa colocar `DISCORD_CLIENT_SECRET` no arquivo `.env` (veja o README, seção **Dashboard**) e reiniciar o bot.')),
    );
  }
  const row = new ActionRowBuilder().addComponents(new ButtonBuilder().setLabel('Abrir dashboard').setStyle(ButtonStyle.Link).setURL(dashboardUrl).setEmoji('🖥️'));
  await reply(
    interaction,
    ui.info('🖥️ Painel de configuração', `Configure a proteção pelo navegador: limites, canal de logs, confiáveis, bloqueio, backups e incidentes.\n\nEntre com a sua conta do Discord — você só verá os servidores em que é **administrador**.\n\n${dashboardUrl}`),
    { components: [row] },
  );
}

async function securityLockdown(interaction) {
  const guild = interaction.guild;
  if (lockdown.isActive(guild.id)) {
    return reply(interaction, ui.warn('O bloqueio já está ativo', 'O servidor já está em modo de emergência.\nPara reabrir, use `/security unlock`.'));
  }
  const reason = interaction.options.getString('motivo') || 'Bloqueio manual (sem motivo informado)';
  const duration = interaction.options.getInteger('duracao_min') || 0;
  await interaction.deferReply(EPHEMERAL);
  const r = await actions.startLockdown(guild, { reason, durationMin: duration, byId: interaction.user.id });
  if (r.already) return interaction.editReply({ embeds: [ui.warn('O bloqueio já está ativo', 'Outro administrador acabou de ativá-lo.')] });

  const embed = ui
    .base(COLORS.danger)
    .setTitle('🔒 Modo de emergência ativado')
    .setDescription(
      `O servidor está **trancado**. Membros comuns não podem enviar mensagens e novas entradas estão suspensas.\nAdministradores e cargos com permissão própria continuam falando normalmente.\n\n**Motivo:** ${reason}`,
    )
    .addFields(
      ui.field('🛡️ O que o bot fez', ui.actionLines(r.actions)),
      ui.field('📋 Para desfazer', 'Use `/security unlock` quando o perigo passar. Cada canal, o nível de verificação e os convites voltam **exatamente** como estavam antes.'),
    );
  await interaction.editReply({ embeds: [embed] });
}

async function securityUnlock(interaction) {
  const guild = interaction.guild;
  if (!lockdown.isActive(guild.id)) {
    return reply(interaction, ui.info('ℹ️ Nada para desbloquear', 'O servidor não está em modo de emergência.'));
  }
  await interaction.deferReply(EPHEMERAL);
  const r = await actions.endLockdown(guild, { byId: interaction.user.id });
  if (r.busy) return interaction.editReply({ embeds: [ui.warn('Aguarde um instante', 'Ainda estou aplicando o bloqueio. Tente de novo em alguns segundos.')] });
  if (r.notActive) return interaction.editReply({ embeds: [ui.info('ℹ️ Nada para desbloquear', 'O servidor não está em modo de emergência.')] });
  const embed = ui
    .success('Servidor desbloqueado', 'Tudo voltou ao normal: os membros podem falar de novo e o servidor voltou a aceitar entradas.')
    .addFields(ui.field('🛡️ O que o bot fez', ui.actionLines(r.actions)));
  await interaction.editReply({ embeds: [embed] });
}

async function securityLogs(interaction) {
  const guild = interaction.guild;
  const state = storage.getGuildState(guild.id);
  const id = interaction.options.getString('incidente');
  if (id) {
    const incident = state.incidents.find((i) => i.id === id.trim());
    if (!incident) {
      return reply(interaction, ui.error('Incidente não encontrado', `Não existe incidente com o ID \`${truncate(id, 40)}\`.`, 'Copie o ID da lista em `/security logs` ou do rodapé de um alerta.'));
    }
    return reply(interaction, incidentEmbed(incident, guild.id));
  }
  const n = interaction.options.getInteger('quantidade') || 10;
  const list = state.incidents.slice(0, n);
  if (!list.length) {
    return reply(interaction, ui.success('Nenhum incidente', 'Nenhum incidente foi registrado neste servidor até agora.'));
  }
  const lines = list.map((i) => {
    const meta = INCIDENT_INFO[i.type] || { emoji: '🛡️', label: i.type };
    const sev = SEVERITY[i.severity] || SEVERITY.medium;
    return `${sev.icon} **${meta.emoji} ${meta.label}** • ${ts(i.at, 'R')} • \`${i.id}\`\n${truncate(i.summary.replace(/\n/g, ' '), 130)}`;
  });
  const embed = ui
    .base(COLORS.info)
    .setTitle(`📜 Incidentes — ${list.length} mais recentes`)
    .setDescription(truncate(lines.join('\n\n'), 4096))
    .addFields(ui.field('Legenda', '🟢 baixa • 🟡 média • 🟠 alta • 🔴 crítica\nDetalhes de um incidente: `/security logs incidente:<ID>`'));
  if (state.incidents.length > list.length) embed.setFooter({ text: `Mostrando ${list.length} de ${state.incidents.length} • use quantidade: para ver mais` });
  await reply(interaction, embed);
}

async function securityConfig(interaction, sub) {
  const guild = interaction.guild;
  const state = storage.getGuildState(guild.id);
  const { config } = state;

  if (sub === 'ver') {
    const embed = ui
      .base(COLORS.brand)
      .setTitle('⚙️ Configuração da proteção')
      .setDescription(`Para alterar: \`/security config <grupo>\` com as opções que quiser mudar.${dashboardUrl ? `\nOu pelo [dashboard web](${dashboardUrl}).` : ''}`);
    for (const [name, group] of Object.entries(CONFIG_SPEC)) {
      embed.addFields(ui.field(`${group.title} — \`/security config ${name}\``, group.options.map((s) => `${s.label}: ${fmtValue(s, config[s.key])}`).join('\n')));
    }
    embed.addFields(
      ui.field(
        'Confiáveis — `/security config confiaveis`',
        config.trustedUserIds.length ? config.trustedUserIds.map((id) => `<@${id}>`).join(', ') : '*Ninguém além do dono do servidor.*',
      ),
    );
    return reply(interaction, embed);
  }

  if (sub === 'confiaveis') {
    const action = interaction.options.getString('acao', true);
    const user = interaction.options.getUser('usuario');
    const explain = 'Usuários e bots confiáveis são **ignorados pelo anti-raid**: podem criar/apagar canais, mexer em cargos e permissões sem disparar alarmes. Use só para administradores e bots em quem você confia.';
    if (action === 'list') {
      return reply(
        interaction,
        ui.info(
          '🤝 Usuários confiáveis',
          `${config.trustedUserIds.length ? config.trustedUserIds.map((id) => `› <@${id}> \`${id}\``).join('\n') : '*Nenhum.* O dono do servidor é sempre confiável.'}\n\n-# ${explain}`,
        ),
      );
    }
    if (!user) return reply(interaction, ui.error('Faltou o usuário', 'Para adicionar ou remover, informe quem.', 'Use `/security config confiaveis acao:Adicionar usuario:@pessoa`.'));
    const changed = actions.setTrusted(guild, user.id, action === 'add');
    if (action === 'add') {
      return reply(
        interaction,
        changed
          ? ui.success('Usuário confiável adicionado', `${user} agora é confiável.\n\n-# ${explain}`)
          : ui.info('ℹ️ Já era confiável', `${user} já estava na lista.`),
      );
    }
    return reply(
      interaction,
      changed
        ? ui.success('Usuário removido dos confiáveis', `${user} voltou a ser monitorado pelo anti-raid normalmente.`)
        : ui.info('ℹ️ Não estava na lista', `${user} não era confiável.`),
    );
  }

  const group = CONFIG_SPEC[sub];
  if (!group) return reply(interaction, ui.error('Grupo desconhecido', 'Esse grupo de configuração não existe.'));

  const partial = {};
  for (const spec of group.options) {
    let value = null;
    if (spec.type === 'bool') value = interaction.options.getBoolean(spec.opt);
    else if (spec.type === 'channel') value = interaction.options.getChannel(spec.opt)?.id ?? null;
    else if (spec.type === 'role') value = interaction.options.getRole(spec.opt)?.id ?? null;
    else if (spec.type === 'int') value = interaction.options.getInteger(spec.opt);
    else if (spec.type === 'choice') value = interaction.options.getString(spec.opt);
    if (value !== null && value !== undefined) partial[spec.key] = value;
  }

  // Sem opções: mostra o grupo com explicação de cada item.
  if (!Object.keys(partial).length) {
    const embed = ui
      .base(COLORS.brand)
      .setTitle(`⚙️ ${group.title}`)
      .setDescription(`${group.description}.\nPara alterar, rode \`/security config ${sub}\` escolhendo as opções que quiser mudar.`);
    for (const s of group.options) embed.addFields(ui.field(`${s.label} — \`${s.opt}\``, `Atual: ${fmtValue(s, config[s.key])}\n-# ${s.help}`));
    return reply(interaction, embed);
  }

  const { changes, errors } = actions.applyConfig(guild, partial);
  if (errors.length) return reply(interaction, ui.error('Configuração inválida', ui.bullets(errors)));
  if (!changes.length) return reply(interaction, ui.info('ℹ️ Nada mudou', 'Os valores escolhidos já eram os atuais.'));

  const embed = ui.success(`${group.title} atualizado`, `${changes.length} configuração(ões) alterada(s). Já está valendo.`);
  for (const c of changes) {
    embed.addFields(ui.field(c.spec.label, `${fmtValue(c.spec, c.before)} → **${fmtValue(c.spec, c.after)}**\n-# ${c.spec.help}`));
  }
  return reply(interaction, embed);
}

// ---------------------------------------------------------------------------
// /backup
// ---------------------------------------------------------------------------

async function backupCreate(interaction) {
  await interaction.deferReply(EPHEMERAL);
  const name = interaction.options.getString('nome') || undefined;
  const b = await backup.createBackup(interaction.guild, { name, auto: false, byId: interaction.user.id });
  const embed = ui
    .success('Backup criado', `A estrutura do servidor foi salva.\n\n**ID:** \`${b.id}\`\n**Nome:** ${b.name}`)
    .addFields(
      ui.field('📁 Categorias', `**${b.counts.categories}**`, true),
      ui.field('💬 Canais de texto', `**${b.counts.text}**`, true),
      ui.field('🔊 Canais de voz', `**${b.counts.voice}**`, true),
      ui.field('🎭 Cargos', `**${b.counts.roles}**`, true),
      ui.field('🔐 Permissões', 'Salvas', true),
      ui.field('🗨️ Mensagens', 'Não incluídas', true),
      ui.field('📋 Para restaurar', `\`/backup restore id:${b.id}\`\nAntes de mudar qualquer coisa o bot mostra uma prévia e pede confirmação.`),
    );
  if (lockdown.isActive(interaction.guild.id)) {
    embed.addFields(ui.field('🔒 Observação', 'O bloqueio está ativo, mas as permissões foram salvas como eram **antes** dele — restaurar este backup não deixa o servidor trancado.'));
  }
  await interaction.editReply({ embeds: [embed] });
}

async function backupList(interaction) {
  const list = storage.listBackups(interaction.guild.id);
  const { config } = storage.getGuildState(interaction.guild.id);
  if (!list.length) {
    return reply(interaction, ui.warn('Nenhum backup ainda', 'Este servidor ainda não tem nenhum backup. Sem backup não dá para recriar canais e cargos depois de um ataque.\n\nCrie o primeiro agora: `/backup create nome:inicial`'));
  }
  const best = backup.bestBackup(interaction.guild.id);
  const attack = backup.lastAttackAt(interaction.guild.id);
  const lines = list.slice(0, 15).map((b) => {
    const c = b.counts || {};
    const tag = b.id === best?.id ? '⭐' : b.safety ? '🛟' : attack && b.createdAt > attack ? '⚠️' : b.auto ? '🔁' : '👤';
    return `${tag} **${truncate(b.name, 40)}** • ${ts(b.createdAt, 'R')}\n\`${b.id}\` — ${c.categories ?? '?'} categorias, ${c.text ?? '?'} texto, ${c.voice ?? '?'} voz, ${c.roles ?? '?'} cargos`;
  });
  const embed = ui
    .base(COLORS.info)
    .setTitle(`💾 Backups do servidor (${list.length})`)
    .setDescription(truncate(lines.join('\n\n'), 4096))
    .addFields(
      ui.field('Legenda', `⭐ recomendado (último antes do ataque) • 🔁 automático (a cada ${config.backupIntervalHours || '—'}h e 3 min após mudanças; guarda os ${config.maxBackups} últimos) • 👤 manual • 🛟 foto antes de uma restauração • ⚠️ feito depois de um ataque`),
      ui.field('📋 Para restaurar', '`/backup restore` sem ID usa o ⭐ recomendado. Ou escolha outro no autocompletar do campo `id`.'),
    );
  if (list.length > 15) embed.setFooter({ text: `Mostrando 15 de ${list.length}` });
  await reply(interaction, embed);
}

function namesPreview(items, getName, max = 8) {
  if (!items.length) return '*nenhum*';
  const names = items.slice(0, max).map(getName).join(', ');
  return items.length > max ? `${names} e mais ${items.length - max}` : names;
}

/** Avisos antes de restaurar: backup feito durante/depois do ataque, atacante ainda no servidor. */
function restoreWarnings(guild, meta) {
  const out = [];
  const attack = backup.lastAttackAt(guild.id);
  if (meta.safety) out.push('Este backup é a foto tirada **logo antes de uma restauração**: ele pode ser o servidor já destruído.');
  else if (attack && meta.createdAt > attack) out.push(`Este backup foi feito **depois** do último ataque (${ts(attack, 'R')}) e pode não ter os canais que foram apagados.`);
  const present = antiraid.activeHostileIds(guild).filter((id) => guild.members.cache.has(id));
  if (present.length) {
    out.push(`O atacante ${present.map((id) => `<@${id}>`).join(', ')} **ainda está no servidor** (provavelmente com cargo acima do meu). Ele pode apagar de novo o que for restaurado: expulse-o antes, ou arraste o cargo do VANTIS para o topo.`);
  }
  return out;
}

async function backupRestore(interaction) {
  const guild = interaction.guild;
  const typed = interaction.options.getString('id')?.trim();
  const removeExtras = interaction.options.getBoolean('remover_extras') ?? false;
  const best = typed ? null : backup.bestBackup(guild.id);
  const id = typed || best?.id;
  if (!id) return reply(interaction, ui.warn('Nenhum backup', 'Este servidor ainda não tem backups para restaurar.'));
  const data = await storage.loadBackup(guild.id, id);
  if (!data) {
    return reply(interaction, ui.error('Backup não encontrado', `Não existe backup com o ID \`${truncate(id, 40)}\` neste servidor.`, 'Veja os IDs com `/backup list` ou deixe o campo `id` vazio para usar o último backup bom.'));
  }
  const meta = storage.listBackups(guild.id).find((b) => b.id === id) || data;
  if (actions.isRestoring(guild.id)) {
    return reply(interaction, ui.warn('Restauração em andamento', 'Já existe uma restauração rodando neste servidor. Aguarde ela terminar.'));
  }

  await interaction.deferReply(EPHEMERAL);
  const plan = await backup.planRestore(guild, data, { removeExtras });
  const nothingMissing = !plan.missingRoles.length && !plan.missingCategories.length && !plan.missingChannels.length;

  const embed = ui
    .base(removeExtras ? COLORS.danger : COLORS.warn)
    .setTitle('♻️ Confirmar restauração')
    .setDescription(
      `Você vai restaurar o backup **${data.name}** (\`${data.id}\`), criado ${ts(data.createdAt, 'R')}.${best ? '\n⭐ Escolhido automaticamente: o último backup bom, feito antes do último ataque.' : ''}\n\n` +
        (nothingMissing
          ? 'Nada foi apagado desde esse backup — o bot só vai **corrigir** permissões, nomes, categorias e ordem do que estiver diferente.'
          : 'Confira abaixo o que será recriado. Nada é feito até você clicar em **Confirmar**.'),
    )
    .addFields(
      ui.field(`🎭 Cargos a recriar (${plan.missingRoles.length})`, namesPreview(plan.missingRoles, (r) => r.name)),
      ui.field(`📁 Categorias a recriar (${plan.missingCategories.length})`, namesPreview(plan.missingCategories, (c) => c.name)),
      ui.field(`💬 Canais a recriar (${plan.missingChannels.length})`, namesPreview(plan.missingChannels, (c) => `#${c.name}`)),
      ui.field('🔧 Também será ajustado', 'Permissões dos cargos e do @everyone • overwrites de cada canal • canais dentro das categorias certas • ordem dos canais • hierarquia dos cargos (quando possível)'),
      ui.field('🛟 Dá para desfazer', 'Antes de começar, o bot salva automaticamente um backup do estado atual. Se o resultado não ficar bom, é só restaurar esse backup.'),
    );
  if (removeExtras) {
    embed.addFields(
      ui.field(
        `🗑️ Será APAGADO (${plan.extraChannels.length + plan.extraRoles.length})`,
        `Canais e cargos que **não existem no backup**, como os criados por uma raid:\n${namesPreview([...plan.extraChannels.map((c) => `#${c.name}`), ...plan.extraRoles.map((r) => `@${r.name}`)], (x) => x, 15)}\n**Isso não pode ser desfeito.**`,
      ),
    );
  }
  if (lockdown.isActive(guild.id)) embed.addFields(ui.field('🔒 Bloqueio ativo', 'O modo de emergência será reaplicado por cima da estrutura restaurada.'));
  const warns = restoreWarnings(guild, meta);
  if (warns.length) embed.addFields(ui.field('⚠️ Atenção antes de confirmar', ui.bullets(warns)));
  embed.setFooter({ text: 'Você tem 60 segundos para confirmar' });

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('restore_confirm').setLabel('Confirmar restauração').setStyle(ButtonStyle.Danger).setEmoji('♻️'),
    new ButtonBuilder().setCustomId('restore_cancel').setLabel('Cancelar').setStyle(ButtonStyle.Secondary),
  );
  const msg = await interaction.editReply({ embeds: [embed], components: [row] });

  let click;
  try {
    click = await msg.awaitMessageComponent({ componentType: ComponentType.Button, filter: (i) => i.user.id === interaction.user.id, time: 60_000 });
  } catch {
    return interaction.editReply({ embeds: [ui.info('⌛ Tempo esgotado', 'Ninguém confirmou em 60 segundos, então **nada foi alterado**. Rode o comando de novo se quiser restaurar.')], components: [] });
  }
  if (click.customId === 'restore_cancel') {
    return click.update({ embeds: [ui.info('Restauração cancelada', 'Nada foi alterado no servidor.')], components: [] });
  }

  const progressEmbed = (text) =>
    ui.base(COLORS.info).setTitle('♻️ Restaurando…').setDescription(`${text}\n\n-# Isso pode levar alguns minutos em servidores grandes. Não precisa ficar nesta tela: o resumo também vai para o canal de logs.`);
  await click.update({ embeds: [progressEmbed('Preparando…')], components: [] });
  let lastProgress = 0;
  const onProgress = async (text) => {
    if (Date.now() - lastProgress < 1500) return;
    lastProgress = Date.now();
    await interaction.editReply({ embeds: [progressEmbed(text)] }).catch(() => {});
  };

  let out;
  try {
    out = await actions.runRestore(guild, data, { removeExtras, byId: interaction.user.id, onProgress });
  } catch (e) {
    await interaction.editReply({ embeds: [ui.error('A restauração falhou', errMsg(e), 'Confira se meu cargo está no topo e se tenho permissão de Administrador, e tente de novo.')] }).catch(() => {});
    return;
  }
  if (out.busy) return interaction.editReply({ embeds: [ui.warn('Restauração em andamento', 'Outra restauração começou antes. Aguarde ela terminar.')] });

  const final = out.details.length
    ? ui.warn('Restauração concluída com avisos', 'A maior parte foi restaurada, mas alguns itens não puderam ser recriados ou ajustados.')
    : ui.success('Restauração concluída', `O servidor foi restaurado a partir do backup **${data.name}**.`);
  final.addFields(ui.field('🛡️ O que o bot fez', ui.actionLines(out.actions)));
  if (out.details.length) final.addFields(ui.field('⚠️ Avisos', ui.bullets(out.details)), ui.field('💡 Dica', 'Avisos costumam acontecer quando um cargo está acima do meu ou o servidor perdeu boosts (bitrate, banners). Ajuste manualmente o que faltou.'));
  await interaction.editReply({ embeds: [final] }).catch(() => {});
}

async function backupDelete(interaction) {
  const id = interaction.options.getString('id', true).trim();
  const ok = await storage.deleteBackup(interaction.guild.id, id);
  await reply(
    interaction,
    ok
      ? ui.success('Backup apagado', `O backup \`${id}\` foi removido. Os outros backups continuam disponíveis em \`/backup list\`.`)
      : ui.error('Backup não encontrado', `Não existe backup com o ID \`${truncate(id, 40)}\`.`, 'Veja os IDs com `/backup list`.'),
  );
}

// ---------------------------------------------------------------------------
// Roteamento
// ---------------------------------------------------------------------------

async function handleAutocomplete(interaction) {
  if (interaction.commandName !== 'backup' || !interaction.guild) return interaction.respond([]);
  const typed = interaction.options.getFocused().toLowerCase();
  const gid = interaction.guild.id;
  const best = backup.bestBackup(gid);
  const attack = backup.lastAttackAt(gid);
  const list = storage.listBackups(gid);
  // O recomendado vem primeiro.
  if (best) list.sort((a, b) => (b.id === best.id) - (a.id === best.id));
  const choices = list
    .filter((b) => b.id.includes(typed) || (b.name || '').toLowerCase().includes(typed))
    .slice(0, 25)
    .map((b) => {
      const tag = b.id === best?.id ? '⭐ RECOMENDADO' : b.safety ? '🛟 antes de restaurar' : attack && b.createdAt > attack ? '⚠️ pós-ataque' : b.auto ? '🔁' : '👤';
      return { name: truncate(`${tag} ${b.name} — ${new Date(b.createdAt).toLocaleString('pt-BR')} — ${b.id}`, 100), value: b.id };
    });
  await interaction.respond(choices);
}

async function handleCommand(interaction) {
  if (!interaction.inGuild() || !interaction.guild) {
    return reply(interaction, ui.error('Use dentro de um servidor', 'Os comandos de segurança só funcionam dentro de um servidor.'));
  }
  if (!isAuthorized(interaction)) {
    return reply(interaction, ui.error('Sem permissão', 'Só **administradores** do servidor podem usar os comandos de segurança.'));
  }

  const group = interaction.options.getSubcommandGroup(false);
  const sub = interaction.options.getSubcommand();

  if (interaction.commandName === 'security') {
    if (group === 'config') return securityConfig(interaction, sub);
    if (sub === 'status') return securityStatus(interaction);
    if (sub === 'dashboard') return securityDashboard(interaction);
    if (sub === 'lockdown') return securityLockdown(interaction);
    if (sub === 'unlock') return securityUnlock(interaction);
    if (sub === 'logs') return securityLogs(interaction);
  }
  if (interaction.commandName === 'backup') {
    if (sub === 'create') return backupCreate(interaction);
    if (sub === 'list') return backupList(interaction);
    if (sub === 'restore') return backupRestore(interaction);
    if (sub === 'delete') return backupDelete(interaction);
  }
  return reply(interaction, ui.error('Comando desconhecido', 'Esse comando não existe nesta versão do bot.'));
}

/** Mensagem de boas-vindas quando o bot entra num servidor. */
function welcomeEmbed(guild) {
  return ui
    .base(COLORS.brand)
    .setTitle('🛡️ Obrigado por adicionar o V A N T I S - SECURITY!')
    .setThumbnail(guild.iconURL({ size: 128 }))
    .setDescription(
      `A partir de agora **${guild.name}** está protegido contra raids, destruição de canais e cargos, abuso de permissões e spam. Um primeiro backup da estrutura já está sendo feito.`,
    )
    .addFields(
      ui.field(
        '🚀 Configuração em 4 passos',
        ui.steps([
          'Arraste meu cargo para o **topo** em Configurações do servidor → Cargos',
          'Escolha onde receber alertas: `/security config geral canal_logs:#canal cargo_alerta:@Staff`',
          'Marque seus admins e bots de confiança: `/security config confiaveis acao:Adicionar usuario:@pessoa`',
          'Confira se está tudo certo com `/security status`',
        ]),
      ),
      ui.field('📚 Comandos', '`/security status` • `/security lockdown` • `/security unlock` • `/security logs` • `/security config`\n`/backup create` • `/backup list` • `/backup restore`'),
      ...(dashboardUrl ? [ui.field('🖥️ Prefere o navegador?', `[Abra o dashboard](${dashboardUrl}) e configure tudo por lá.`)] : []),
    );
}

module.exports = { buildCommands, handleCommand, handleAutocomplete, botHealth, welcomeEmbed, setDashboardUrl, fmtValue };
