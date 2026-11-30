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
const licensing = require('./licensing');
const antiraid = require('./antiraid');
const lockdown = require('./lockdown');
const backup = require('./backup');
const actions = require('./actions');
const { incidentEmbed, INCIDENT_INFO, SEVERITY, SEVERITY_BAR } = require('./incidents');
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
const getDashboardUrl = () => dashboardUrl;

/** Mensagem padrão quando o servidor não tem assinatura ativa. */
function licenseRequiredEmbed(guild) {
  const st = licensing.status(guild);
  const s = licensing.settings();
  const e = ui
    .base()
    .setTitle(st.expiresAt ? 'Assinatura expirada' : 'Assinatura necessária')
    .setDescription(
      `O **VANTIS SECURITY** só funciona em servidores com assinatura ativa.\n\n> Enquanto isso, **${guild.name}** está **sem proteção**: anti-raid, bloqueio automático e backups estão parados.`,
    )
    .addFields(
      ui.field('Planos', `\`Mensal\` ${s.prices.monthly}\n\`Semestral\` ${s.prices.semiannual}\n\`Anual\` ${s.prices.annual}`, true),
      ui.field('Como ativar', `${dashboardUrl ? `Abra o [painel](${dashboardUrl}), escolha o servidor e ative sua key.` : 'Ative sua key no painel.'}${s.freeKeyEnabled ? '\nQuer testar? Pegue uma **key grátis de 24h** no painel.' : ''}`, true),
    );
  if (s.buyInfo) e.addFields(ui.field('Como comprar', s.buyInfo));
  e.addFields(ui.field('Termos', `${dashboardUrl ? `Ao comprar ou ativar uma key, você concorda com os [Termos de uso](${dashboardUrl}/termos).` : 'Ao comprar ou ativar uma key, você concorda com os Termos de uso.'}\n-# Vendas definitivas: não há reembolso.`));
  return e;
}

/** Botões da mensagem de assinatura: comprar no Discord de vendas e abrir o painel. */
function licenseButtons() {
  const s = licensing.settings();
  const buttons = [];
  // Loja com Mercado Pago ligada: compra pelo site. Senão, pelo Discord de vendas.
  if (require('./store').enabled() && dashboardUrl) buttons.push(new ButtonBuilder().setLabel('Comprar plano').setStyle(ButtonStyle.Link).setURL(`${dashboardUrl}/loja`));
  else if (s.buyDiscordUrl) buttons.push(new ButtonBuilder().setLabel('Comprar pelo Discord').setStyle(ButtonStyle.Link).setURL(s.buyDiscordUrl));
  if (dashboardUrl) buttons.push(new ButtonBuilder().setLabel('Abrir painel').setStyle(ButtonStyle.Link).setURL(dashboardUrl));
  return buttons.length ? [new ActionRowBuilder().addComponents(...buttons)] : [];
}

// ---------------------------------------------------------------------------
// Definições
// ---------------------------------------------------------------------------

function buildCommands() {
  const security = new SlashCommandBuilder()
    .setName('security')
    .setDescription('Proteção do servidor (anti-raid)')
    .setDefaultMemberPermissions(P.Administrator)
    .setDMPermission(false)
    .addSubcommand((s) => s.setName('status').setDescription('Status da proteção'))
    .addSubcommand((s) => s.setName('painel').setDescription('Link do painel: configuração, assinatura, backups e incidentes'))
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
    );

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
  if (spec.type === 'bool') return value ? 'Sim' : 'Não';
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
      '## Modo de emergência ATIVO',
      `Desde ${ts(ld.since, 'R')}${ld.auto ? ' — ativado **automaticamente** pelo bot' : ld.byId ? ` — ativado por <@${ld.byId}>` : ''}.`,
      `**Motivo:** ${truncate(ld.reason, 300)}`,
      ld.unlockAt ? `**Desbloqueio automático:** ${ts(ld.unlockAt, 'R')}` : '**Desbloqueio:** manual, com `/security unlock`',
      `**Entradas barradas até agora:** ${ld.blockedJoins || 0}`,
    ].join('\n');
  } else if (!config.enabled) {
    color = COLORS.warn;
    headline = '## Proteção desativada\nO anti-raid não está monitorando nada. Para ligar, use o **Painel → Configuração → Geral**.';
  } else {
    headline = '## Servidor protegido\nO anti-raid está monitorando entradas, canais, cargos, permissões e spam.';
  }
  if (health.length && !ld?.active) color = COLORS.warn;

  const embed = ui
    .base(color)
    .setTitle(`Status da proteção — ${guild.name}`)
    .setThumbnail(guild.iconURL({ size: 128 }))
    .setDescription(headline)
    .addFields(
      ui.field(
        'Entradas',
        `Raid se **${config.joinLimit}** entrarem em **${config.joinWindowSec}s**\nou **${config.newAccountLimit}** contas com menos de **${config.minAccountAgeDays} dias** em **${config.newAccountWindowSec}s**`,
        true,
      ),
      ui.field(
        'Estrutura (por pessoa, em ' + config.actionWindowSec + 's)',
        `Apagar canais: **${config.channelDeleteLimit}** • criar: **${config.channelCreateLimit}**\nCriar cargos: **${config.roleCreateLimit}** • apagar: **${config.roleDeleteLimit}**\nPermissões: **${config.permChangeLimit}** • banir/expulsar: **${config.banKickLimit}**`,
        true,
      ),
      ui.field(
        'Spam',
        `**${config.spamMessages}** msgs em **${config.spamWindowSec}s** ou **${config.spamDuplicates}** iguais\n**${config.spamMentions}** menções numa mensagem\nCastigo: **${config.spamTimeoutMin ? `${config.spamTimeoutMin} min` : 'nenhum'}**`,
        true,
      ),
      ui.field(
        'Resposta a ataques',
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
        'Backups',
        backups.length
          ? `**${backups.length}** salvos • último ${ts(backups[0].createdAt, 'R')} (\`${backups[0].id}\`)\nAutomático: **${config.backupIntervalHours ? `a cada ${config.backupIntervalHours}h` : 'desligado'}**`
          : 'Nenhum backup ainda! Crie um agora com `/backup create` — sem backup não é possível restaurar o servidor depois de um ataque.',
        true,
      ),
      ui.field(
        'Últimas 24h',
        recent.length ? `**${recent.length}** incidente(s)${critical ? `, **${critical}** crítico(s)` : ''}\nVeja com \`/security logs\`` : 'Nenhum incidente ',
        true,
      ),
    );

  const lic = licensing.status(guild);
  embed.addFields(
    ui.field(
      'Assinatura',
      lic.owner ? '`ATIVA`  servidor do dono do bot' : lic.active ? `\`ATIVA\`  ${lic.label} até ${ts(lic.expiresAt, 'f')} (${ts(lic.expiresAt, 'R')})${lic.via === 'account' ? `
-# Coberto pela assinatura da conta de <@${lic.subscriberId}>` : ''}` : '`INATIVA`  ative uma key no painel',
    ),
  );
  if (health.length) embed.addFields(ui.field('Precisa de atenção', ui.bullets(health)));
  if (dashboardUrl) embed.addFields(ui.field('Painel web', `[Abrir dashboard](${dashboardUrl})`));
  await reply(interaction, embed);
}

async function securityDashboard(interaction) {
  if (!dashboardUrl) {
    return reply(
      interaction,
      ui.warn(
        'Dashboard desligado',
        'O painel web ainda não foi configurado neste bot.',
      ).addFields(ui.field('Como ligar', 'Quem hospeda o bot precisa colocar `DISCORD_CLIENT_SECRET` no arquivo `.env` (veja o README, seção **Dashboard**) e reiniciar o bot.')),
    );
  }
  const row = new ActionRowBuilder().addComponents(new ButtonBuilder().setLabel('Abrir dashboard').setStyle(ButtonStyle.Link).setURL(dashboardUrl));
  await reply(
    interaction,
    ui.info('Painel de configuração', `Configure a proteção pelo navegador: limites, canal de logs, confiáveis, bloqueio, backups e incidentes.\n\nEntre com a sua conta do Discord — você só verá os servidores em que é **administrador**.\n\n${dashboardUrl}`),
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
    .setTitle('Modo de emergência ativado')
    .setDescription(
      `O servidor está **trancado**. Membros comuns não podem enviar mensagens e novas entradas estão suspensas.\nAdministradores e cargos com permissão própria continuam falando normalmente.\n\n**Motivo:** ${reason}`,
    )
    .addFields(
      ui.field('O que o bot fez', ui.actionLines(r.actions)),
      ui.field('Para desfazer', 'Use `/security unlock` quando o perigo passar. Cada canal, o nível de verificação e os convites voltam **exatamente** como estavam antes.'),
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
    .addFields(ui.field('O que o bot fez', ui.actionLines(r.actions)));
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
    const meta = INCIDENT_INFO[i.type] || { emoji: '', label: i.type };
    const sev = SEVERITY[i.severity] || SEVERITY.medium;
    return `\`${SEVERITY_BAR[i.severity] || '■■□□'}\` **${meta.label}**  ·  ${ts(i.at, 'R')}  ·  \`${i.id}\`\n-# ${truncate(i.summary.replace(/\n/g, ' '), 140)}`;
  });
  const embed = ui
    .base(COLORS.info)
    .setTitle(`Incidentes — ${list.length} mais recentes`)
    .setDescription(truncate(lines.join('\n\n'), 4096))
    .addFields(ui.field('Legenda', '`■□□□` baixa  ·  `■■□□` média  ·  `■■■□` alta  ·  `■■■■` crítica\n-# Detalhes de um incidente: `/security logs incidente:<ID>`'));
  if (state.incidents.length > list.length) embed.setFooter({ text: `Mostrando ${list.length} de ${state.incidents.length} • use quantidade: para ver mais` });
  await reply(interaction, embed);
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
      ui.field('Categorias', `**${b.counts.categories}**`, true),
      ui.field('Canais de texto', `**${b.counts.text}**`, true),
      ui.field('Canais de voz', `**${b.counts.voice}**`, true),
      ui.field('Cargos', `**${b.counts.roles}**`, true),
      ui.field('Permissões', 'Salvas', true),
      ui.field('Mensagens', 'Não incluídas', true),
      ui.field('Para restaurar', `\`/backup restore id:${b.id}\`\nAntes de mudar qualquer coisa o bot mostra uma prévia e pede confirmação.`),
    );
  if (lockdown.isActive(interaction.guild.id)) {
    embed.addFields(ui.field('Observação', 'O bloqueio está ativo, mas as permissões foram salvas como eram **antes** dele — restaurar este backup não deixa o servidor trancado.'));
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
    const tag = backupTag(b, best, attack);
    return `${tag} **${truncate(b.name, 40)}** • ${ts(b.createdAt, 'R')}\n\`${b.id}\` — ${c.categories ?? '?'} categorias, ${c.text ?? '?'} texto, ${c.voice ?? '?'} voz, ${c.roles ?? '?'} cargos`;
  });
  const embed = ui
    .base(COLORS.info)
    .setTitle(`Backups do servidor (${list.length})`)
    .setDescription(truncate(lines.join('\n\n'), 4096))
    .addFields(
      ui.field('Legenda', `\`RECOMENDADO\` último backup antes do último ataque\n\`AUTO\` automático: a cada ${config.backupIntervalHours || '—'}h e 3 min após mudanças (guarda os ${config.maxBackups} últimos)\n\`MANUAL\` criado por alguém da staff\n\`ANTES DE RESTAURAR\` foto tirada antes de uma restauração\n\`PÓS-ATAQUE\` feito depois de um ataque`),
      ui.field('Para restaurar', '`/backup restore` sem ID usa o recomendado. Ou escolha outro no autocompletar do campo `id`.'),
    );
  if (list.length > 15) embed.setFooter({ text: `Mostrando 15 de ${list.length}` });
  await reply(interaction, embed);
}

/** Etiqueta de texto de um backup: recomendado, pós-ataque, foto antes de restaurar, automático ou manual. */
function backupTag(b, best, attack, plain = false) {
  const t = b.id === best?.id ? 'RECOMENDADO' : b.safety ? 'ANTES DE RESTAURAR' : attack && b.createdAt > attack ? 'PÓS-ATAQUE' : b.auto ? 'AUTO' : 'MANUAL';
  return plain ? `[${t}]` : `\`${t}\``;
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
    .setTitle('Confirmar restauração')
    .setDescription(
      `Você vai restaurar o backup **${data.name}** (\`${data.id}\`), criado ${ts(data.createdAt, 'R')}.${best ? '\nEscolhido automaticamente: o último backup bom, feito antes do último ataque.' : ''}\n\n` +
        (nothingMissing
          ? 'Nada foi apagado desde esse backup — o bot só vai **corrigir** permissões, nomes, categorias e ordem do que estiver diferente.'
          : 'Confira abaixo o que será recriado. Nada é feito até você clicar em **Confirmar**.'),
    )
    .addFields(
      ui.field(`Cargos a recriar (${plan.missingRoles.length})`, namesPreview(plan.missingRoles, (r) => r.name)),
      ui.field(`Categorias a recriar (${plan.missingCategories.length})`, namesPreview(plan.missingCategories, (c) => c.name)),
      ui.field(`Canais a recriar (${plan.missingChannels.length})`, namesPreview(plan.missingChannels, (c) => `#${c.name}`)),
      ui.field('Também será ajustado', 'Permissões dos cargos e do @everyone • overwrites de cada canal • canais dentro das categorias certas • ordem dos canais • hierarquia dos cargos (quando possível)'),
      ui.field('Dá para desfazer', 'Antes de começar, o bot salva automaticamente um backup do estado atual. Se o resultado não ficar bom, é só restaurar esse backup.'),
    );
  if (removeExtras) {
    embed.addFields(
      ui.field(
        `Será APAGADO (${plan.extraChannels.length + plan.extraRoles.length})`,
        `Canais e cargos que **não existem no backup**, como os criados por uma raid:\n${namesPreview([...plan.extraChannels.map((c) => `#${c.name}`), ...plan.extraRoles.map((r) => `@${r.name}`)], (x) => x, 15)}\n**Isso não pode ser desfeito.**`,
      ),
    );
  }
  if (lockdown.isActive(guild.id)) embed.addFields(ui.field('Bloqueio ativo', 'O modo de emergência será reaplicado por cima da estrutura restaurada.'));
  const warns = restoreWarnings(guild, meta);
  if (warns.length) embed.addFields(ui.field('Atenção antes de confirmar', ui.bullets(warns)));
  embed.setFooter({ text: 'Você tem 60 segundos para confirmar' });

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('restore_confirm').setLabel('Confirmar restauração').setStyle(ButtonStyle.Danger),
    new ButtonBuilder().setCustomId('restore_cancel').setLabel('Cancelar').setStyle(ButtonStyle.Secondary),
  );
  const msg = await interaction.editReply({ embeds: [embed], components: [row] });

  let click;
  try {
    click = await msg.awaitMessageComponent({ componentType: ComponentType.Button, filter: (i) => i.user.id === interaction.user.id, time: 60_000 });
  } catch {
    return interaction.editReply({ embeds: [ui.info('Tempo esgotado', 'Ninguém confirmou em 60 segundos, então **nada foi alterado**. Rode o comando de novo se quiser restaurar.')], components: [] });
  }
  if (click.customId === 'restore_cancel') {
    return click.update({ embeds: [ui.info('Restauração cancelada', 'Nada foi alterado no servidor.')], components: [] });
  }

  const progressEmbed = (text) =>
    ui.base(COLORS.info).setTitle('Restaurando…').setDescription(`${text}\n\n-# Isso pode levar alguns minutos em servidores grandes. Não precisa ficar nesta tela: o resumo também vai para o canal de logs.`);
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
  final.addFields(ui.field('O que o bot fez', ui.actionLines(out.actions)));
  if (out.details.length) final.addFields(ui.field('Avisos', ui.bullets(out.details)), ui.field('Dica', 'Avisos costumam acontecer quando um cargo está acima do meu ou o servidor perdeu boosts (bitrate, banners). Ajuste manualmente o que faltou.'));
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
      const tag = backupTag(b, best, attack, true);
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

  const sub = interaction.options.getSubcommand();

  // Sem assinatura o bot fica parado. Só continuam: ver o status, abrir o painel e destrancar o servidor.
  const always = interaction.commandName === 'security' && ['status', 'painel', 'unlock'].includes(sub);
  if (!always && !licensing.isActive(interaction.guild)) return reply(interaction, licenseRequiredEmbed(interaction.guild), { components: licenseButtons() });

  if (interaction.commandName === 'security') {
    if (sub === 'status') return securityStatus(interaction);
    if (sub === 'painel') return securityDashboard(interaction);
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
  const active = licensing.isActive(guild);
  return ui
    .base()
    .setTitle('VANTIS SECURITY CHEGOU')
    .setThumbnail(guild.iconURL({ size: 128 }))
    .setDescription(
      `-# BEM-VINDO\n### Proteção completa para **${guild.name}**\nAnti-raid, bloqueio de emergência, proteção contra destruição de canais e cargos, filtro de golpes, backups e restauração.\n\n> ${
        active ? 'A assinatura deste servidor está **ativa**: a proteção já está ligada.' : '**Falta ativar a assinatura.** Até lá, o bot fica parado neste servidor.'
      }`,
    )
    .addFields(
      ui.field(
        'Primeiros passos',
        ui.steps([
          ...(active ? [] : ['Ative sua key no Hub, em **seu perfil → Assinatura** (ou pegue uma key grátis de 24h)']),
          'Arraste o cargo do VANTIS para o **topo** em Configurações do servidor → Cargos',
          'No painel, escolha o canal e o cargo de alerta em **Configuração → Geral**',
          'Adicione seus admins e bots de confiança em **Configuração → Confiáveis**',
        ]),
      ),
      ui.field('Painel', dashboardUrl ? `[Abrir o painel](${dashboardUrl})\n-# Toda a configuração é feita por lá.` : 'Use `/security painel` para abrir.', true),
      ui.field('Comandos', '`/security status`\n`/security lockdown`  ·  `/security unlock`\n`/security logs`  ·  `/backup ...`', true),
    );
}

/**
 * Alguém marcou o bot (@VANTIS) numa mensagem: responde com um embed que leva ao painel.
 * Só responde quando a menção é direta (não conta @everyone, cargo ou resposta),
 * e no máximo uma vez a cada 15s por pessoa, para não virar spam.
 */
const mentionCooldown = new Map(); // userId -> último aviso
async function handleMention(message) {
  const me = message.client.user;
  if (!message.guild || message.author.bot || message.webhookId || !me) return;
  if (!new RegExp(`<@!?${me.id}>`).test(message.content || '')) return;
  const now = Date.now();
  if (now - (mentionCooldown.get(message.author.id) || 0) < 15_000) return;
  mentionCooldown.set(message.author.id, now);
  if (mentionCooldown.size > 5000) for (const [id, t] of mentionCooldown) if (now - t > 15_000) mentionCooldown.delete(id);

  const perms = message.channel?.permissionsFor?.(me);
  if (perms && !perms.has([P.ViewChannel, P.SendMessages, P.EmbedLinks])) return;

  const lic = licensing.status(message.guild);
  const embed = ui.info(
    'Painel do VANTIS SECURITY',
    dashboardUrl
      ? `Toda a configuração do VANTIS é feita pelo **painel web**: proteção anti-raid e anti-nuke, limites, canal de logs, confiáveis, bloqueio, backups e assinatura.\n\nEntre com a sua conta do Discord. Você só verá os servidores em que é **dono ou administrador**.`
      : 'O painel web ainda não foi configurado neste bot. Quem hospeda o bot precisa ligar o dashboard.',
  ).addFields(
    ui.field('Neste servidor', lic.active ? '`ATIVO`  a proteção está ligada' : '`INATIVO`  ative uma assinatura no painel', true),
    ui.field('Comandos', '`/security painel`  ·  `/security status`', true),
  );
  const buttons = [];
  if (dashboardUrl) buttons.push(new ButtonBuilder().setLabel('Abrir painel').setStyle(ButtonStyle.Link).setURL(dashboardUrl));
  if (dashboardUrl && require('./store').enabled()) buttons.push(new ButtonBuilder().setLabel('Planos').setStyle(ButtonStyle.Link).setURL(`${dashboardUrl}/loja`));
  await message.reply({
    embeds: [embed],
    components: buttons.length ? [new ActionRowBuilder().addComponents(...buttons)] : [],
    allowedMentions: { parse: [], repliedUser: false },
  });
}

module.exports = { handleMention, buildCommands, handleCommand, handleAutocomplete, botHealth, welcomeEmbed, setDashboardUrl, dashboardUrl: getDashboardUrl, fmtValue, licenseRequiredEmbed, licenseButtons };
