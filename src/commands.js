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
const access = require('./access');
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
    .base('Assinatura')
    .setTitle(st.expiresAt ? 'A assinatura deste servidor expirou' : 'Este servidor ainda não tem assinatura')
    .setDescription(`Enquanto isso, **${guild.name}** fica sem proteção: anti-raid, bloqueio automático e backups estão parados.`)
    .addFields(
      ...ui.row(
        ui.field('Mensal', s.prices.monthly),
        ui.field('Semestral', s.prices.semiannual),
        ui.field('Anual', s.prices.annual),
      ),
      ui.field('Como ativar', ui.steps([
        'Compre um plano na loja (Pix, cartão ou boleto)',
        'O plano ativa na sua conta e protege até 3 servidores sozinho',
        ...(s.freeKeyEnabled ? ['Quer testar antes? Pegue uma key grátis de 24h no Hub'] : []),
      ])),
    );
  return ui.footer(e, 'Desistência em até 7 dias da compra. Veja os Termos de uso na loja.');
}

/** Botões da mensagem de assinatura: comprar na loja e abrir o Hub. */
function licenseButtons() {
  const buttons = [];
  if (dashboardUrl) buttons.push(new ButtonBuilder().setLabel('Comprar plano').setStyle(ButtonStyle.Link).setURL(`${dashboardUrl}/loja`));
  if (dashboardUrl) buttons.push(new ButtonBuilder().setLabel('Abrir Hub').setStyle(ButtonStyle.Link).setURL(dashboardUrl));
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
    .addSubcommand((s) => s.setName('painel').setDescription('Abrir o Hub: módulos, configuração, assinatura, backups e incidentes'))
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
  const lic = licensing.status(guild);

  let title; let description;
  if (ld?.active) {
    title = 'Modo de emergência ativo';
    description = `Trancado ${ts(ld.since, 'R')}${ld.auto ? ', automaticamente pelo bot' : ld.byId ? ` por <@${ld.byId}>` : ''}.\n> ${truncate(ld.reason, 300)}`;
  } else if (!config.enabled) {
    title = 'Proteção desligada';
    description = 'O anti-raid não está monitorando nada. Ligue em **Hub → Proteção**.';
  } else {
    title = 'Servidor protegido';
    description = 'Entradas, canais, cargos, permissões e mensagens estão sendo monitorados agora.';
  }

  const embed = ui.base(guild.name).setTitle(title).setDescription(description).setThumbnail(guild.iconURL({ size: 128 }));
  if (ld?.active) {
    embed.addFields(...ui.row(
      ui.field('Desbloqueio', ld.unlockAt ? ts(ld.unlockAt, 'R') : 'Manual: `/security unlock`'),
      ui.field('Entradas barradas', `**${ld.blockedJoins || 0}**`),
    ));
  }
  embed.addFields(
    ...ui.row(
      ui.field('Assinatura', lic.owner ? 'Servidor do dono' : lic.active ? `${lic.label}\n-# até ${ts(lic.expiresAt, 'd')}` : '`INATIVA`'),
      ui.field('Backups', backups.length ? `**${backups.length}** salvos\n-# último ${ts(backups[0].createdAt, 'R')}` : '`NENHUM`\n-# crie com `/backup create`'),
      ui.field('Últimas 24h', recent.length ? `**${recent.length}** incidente(s)\n-# ${critical ? `${critical} crítico(s)` : 'nenhum crítico'}` : 'Nenhum incidente'),
    ),
    ...ui.row(
      // São LIMITES de detecção (configuração), não histórico: o histórico é "Últimas 24h".
      ui.field('Limite de raid', `${config.joinLimit} entradas em ${config.joinWindowSec}s\n-# acima disso, tranca o servidor`),
      ui.field('Limite de nuke', `${config.channelDeleteLimit} canais apagados em ${config.actionWindowSec}s\n-# por pessoa`),
      ui.field('Limite de spam', `${config.spamMessages} mensagens em ${config.spamWindowSec}s\n-# por pessoa`),
    ),
    ui.field('Respostas automáticas', [
      `${ui.onOff(config.autoLockdown, 'Emergência automática')}    ${ui.onOff(config.autoRestore, 'Restauração automática')}`,
      `${ui.onOff(config.undoCreations, 'Limpeza do ataque')}    ${ui.onOff(config.revertDangerousPerms, 'Permissões perigosas')}`,
      `${ui.onOff(config.blockBotAdds, 'Bots não autorizados')}    ${ui.onOff(config.blockScamLinks, 'Links de golpe')}`,
    ].join('\n')),
    ...ui.row(
      ui.field('Contra o responsável', `${ACTION_CHOICES.executor.find((c) => c.value === config.executorAction)?.name}`),
      ui.field('Alertas', alertTarget(guild, config)),
      ui.field('Whitelist', `**${require('./whitelist').ids(guild).length}**\n-# o VANTIS não faz nada com eles`),
    ),
  );
  if (health.length) embed.addFields(ui.field('Precisa de atenção', ui.bullets(health)));
  if (lic.via === 'account') ui.footer(embed, 'Coberto pela assinatura da conta de um administrador');
  await reply(interaction, embed, { components: hubButtons(`/#/g/${guild.id}/overview`) });
}

/** Onde chegam os alertas. Canal apagado ou invisível para o bot vira um aviso em vez de "# unknown". */
function alertTarget(guild, config) {
  let where;
  if (!config.logChannelId) where = 'DM do Owner do Servidor\n-# escolha um canal no Hub';
  else if (guild.channels.cache.has(config.logChannelId)) where = `<#${config.logChannelId}>`;
  else where = '`CANAL NÃO ENCONTRADO`\n-# foi apagado ou o bot não vê; escolha outro no Hub';
  const role = config.alertRoleId && guild.roles.cache.has(config.alertRoleId) ? `\n-# marca <@&${config.alertRoleId}>` : '';
  return where + role;
}

/** Botão para abrir o Hub (opcionalmente numa página dele). */
function hubButtons(path = '/', label = 'Abrir Hub') {
  if (!dashboardUrl) return [];
  return [new ActionRowBuilder().addComponents(new ButtonBuilder().setLabel(label).setStyle(ButtonStyle.Link).setURL(`${dashboardUrl}${path}`))];
}

async function securityDashboard(interaction) {
  if (!dashboardUrl) {
    return reply(interaction, ui.warn('O Hub não está ligado', 'O painel web ainda não foi configurado neste bot.')
      .addFields(ui.field('Como ligar', 'Quem hospeda o bot precisa definir `DISCORD_CLIENT_SECRET` e reiniciar o bot.')));
  }
  const embed = ui.info('VANTIS Hub', 'Toda a configuração do VANTIS fica no Hub. Entre com a sua conta do Discord: você vê os servidores em que é Owner do Servidor ou administrador.')
    .addFields(...ui.row(
      ui.field('Módulos', 'Ligue e desligue cada proteção'),
      ui.field('Configuração', 'Limites, alertas e whitelist'),
      ui.field('Backups', 'Crie e restaure a estrutura'),
    ));
  await reply(interaction, embed, { components: hubButtons(`/#/g/${interaction.guild.id}/overview`) });
}

async function securityLockdown(interaction) {
  const guild = interaction.guild;
  if (lockdown.isActive(guild.id)) {
    return reply(interaction, ui.warn('O bloqueio já está ativo', 'O servidor já está em modo de emergência. Para reabrir, use `/security unlock`.'));
  }
  const reason = interaction.options.getString('motivo') || 'Bloqueio manual (sem motivo informado)';
  const duration = interaction.options.getInteger('duracao_min') || 0;
  await interaction.deferReply(EPHEMERAL);
  const r = await actions.startLockdown(guild, { reason, durationMin: duration, byId: interaction.user.id });
  if (r.already) return interaction.editReply({ embeds: [ui.warn('O bloqueio já está ativo', 'Outro administrador acabou de ativá-lo.')] });

  const embed = ui
    .base('Emergência')
    .setTitle('Modo de emergência ativado')
    .setDescription('O servidor está trancado. Membros comuns não falam e novas entradas estão suspensas; a staff continua normal.')
    .addFields(
      ...ui.row(
        ui.field('Motivo', truncate(reason, 200)),
        ui.field('Desbloqueio', duration ? `Em ${duration} min` : 'Manual'),
        ui.field('Ativado por', `<@${interaction.user.id}>`),
      ),
      ui.field('O que o bot fez', ui.actionLines(r.actions)),
      ui.field('Para reabrir', '`/security unlock`. Canais, verificação e convites voltam exatamente como estavam.'),
    );
  await interaction.editReply({ embeds: [embed] });
}

async function securityUnlock(interaction) {
  const guild = interaction.guild;
  if (!lockdown.isActive(guild.id)) {
    return reply(interaction, ui.info('Nada para desbloquear', 'O servidor não está em modo de emergência.'));
  }
  await interaction.deferReply(EPHEMERAL);
  const r = await actions.endLockdown(guild, { byId: interaction.user.id });
  if (r.busy) return interaction.editReply({ embeds: [ui.warn('Aguarde um instante', 'Ainda estou aplicando o bloqueio. Tente de novo em alguns segundos.')] });
  if (r.notActive) return interaction.editReply({ embeds: [ui.info('Nada para desbloquear', 'O servidor não está em modo de emergência.')] });
  const embed = ui
    .success('Servidor desbloqueado', 'Os membros podem falar de novo e o servidor voltou a aceitar entradas.')
    .addFields(
      ...ui.row(ui.field('Desbloqueado por', `<@${interaction.user.id}>`), ui.field('Quando', ts(Date.now(), 'R'))),
      ui.field('O que o bot fez', ui.actionLines(r.actions)),
    );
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
    return reply(interaction, ui.success('Nenhum incidente', 'Nada foi detectado neste servidor até agora.'));
  }
  const embed = ui
    .base('Incidentes')
    .setTitle(`${list.length} incidente(s) mais recente(s)`)
    .setDescription('Para ver um incidente completo: `/security logs incidente:<ID>`')
    .addFields(list.map((i) => {
      const meta = INCIDENT_INFO[i.type] || { label: i.type };
      const sev = SEVERITY[i.severity] || SEVERITY.medium;
      return ui.field(
        `${meta.label}  ·  ${sev.label}`,
        `${truncate(i.summary.replace(/\n/g, ' '), 160)}\n-# ${ts(i.at, 'R')}  ·  \`${i.id}\``,
      );
    }));
  ui.footer(embed, state.incidents.length > list.length ? `Mostrando ${list.length} de ${state.incidents.length}. Use quantidade: para ver mais` : 'Gravidade: baixa, média, alta, crítica');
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
    .success('Backup criado', `A estrutura do servidor foi salva como **${b.name}**.`)
    .addFields(
      ...ui.row(
        ui.field('Categorias', `**${b.counts.categories}**`),
        ui.field('Canais', `**${b.counts.text}** texto  ·  **${b.counts.voice}** voz`),
        ui.field('Cargos', `**${b.counts.roles}**`),
      ),
      ui.field('Para restaurar', `\`/backup restore id:${b.id}\`\n-# O bot mostra uma prévia e pede confirmação antes de mudar qualquer coisa.`),
    );
  ui.footer(embed, `Backup ${b.id}  ·  permissões incluídas, mensagens não`);
  if (lockdown.isActive(interaction.guild.id)) {
    embed.addFields(ui.field('Observação', 'O bloqueio está ativo, mas as permissões foram salvas como eram **antes** dele. Restaurar este backup não deixa o servidor trancado.'));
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
  const shown = list.slice(0, 12);
  const embed = ui
    .base('Backups')
    .setTitle(`Backups do servidor (${list.length})`)
    .setDescription('`/backup restore` sem ID usa o **recomendado**: o último backup feito antes do último ataque.')
    .addFields(shown.map((b) => {
      const c = b.counts || {};
      return ui.field(
        `${truncate(b.name, 60)}  ·  ${backupTag(b, best, attack, true).slice(1, -1).toLowerCase()}`,
        `${c.categories ?? '?'} categorias  ·  ${c.text ?? '?'} texto  ·  ${c.voice ?? '?'} voz  ·  ${c.roles ?? '?'} cargos\n-# ${ts(b.createdAt, 'R')}  ·  \`${b.id}\``,
      );
    }));
  ui.footer(embed, `${list.length > shown.length ? `Mostrando ${shown.length} de ${list.length}  ·  ` : ''}Automático a cada ${config.backupIntervalHours || '—'}h, guarda os ${config.maxBackups} últimos`);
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
    .base('Restauração')
    .setTitle('Confirmar restauração')
    .setDescription(
      `Backup **${data.name}**, criado ${ts(data.createdAt, 'R')}.${best ? ' Escolhido sozinho: o último backup bom, de antes do último ataque.' : ''}\n` +
        (nothingMissing
          ? 'Nada foi apagado desde esse backup: o bot só vai **corrigir** permissões, nomes, categorias e ordem.'
          : 'Confira o que será recriado. Nada muda até você clicar em **Confirmar restauração**.'),
    )
    .addFields(
      ...ui.row(
        ui.field(`Cargos (${plan.missingRoles.length})`, namesPreview(plan.missingRoles, (r) => r.name, 5)),
        ui.field(`Categorias (${plan.missingCategories.length})`, namesPreview(plan.missingCategories, (c) => c.name, 5)),
        ui.field(`Canais (${plan.missingChannels.length})`, namesPreview(plan.missingChannels, (c) => `#${c.name}`, 5)),
      ),
      ui.field('Também será ajustado', 'Permissões dos cargos e do @everyone, permissões de cada canal, categorias, ordem dos canais e hierarquia dos cargos (quando possível).'),
      ui.field('Dá para desfazer', 'Antes de começar, o bot salva um backup do estado atual.'),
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
  ui.footer(embed, `Backup ${data.id}  ·  você tem 60 segundos para confirmar`);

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
    ui.base('Restauração').setTitle('Restaurando…').setDescription(`${text}\n-# Pode levar alguns minutos em servidores grandes. O resumo também vai para o canal de logs.`);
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
  if (out.details.length) final.addFields(ui.field('Avisos', ui.bullets(out.details)), ui.field('Por que acontece', 'Um cargo acima do meu, ou o servidor perdeu boosts (bitrate, banners). Ajuste à mão o que faltou.'));
  await interaction.editReply({ embeds: [final] }).catch(() => {});
}

async function backupDelete(interaction) {
  if (!access.isOwner(interaction.guild, interaction.user.id)) {
    return reply(interaction, ui.error('Só o Owner do Servidor pode apagar backups', 'Sem backup não dá para recuperar o servidor depois de um ataque, por isso só o Owner do Servidor pode apagá-los.', 'Peça ao Owner do Servidor.'));
  }
  const id = interaction.options.getString('id', true).trim();
  const ok = await storage.deleteBackup(interaction.guild.id, id);
  if (ok) access.recordOwnerAction(interaction.guild, interaction.user.id, `<@${interaction.user.id}> apagou o backup \`${id}\`.`).catch(() => {});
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
  const e = ui
    .base('Boas-vindas')
    .setTitle(`O VANTIS chegou em ${truncate(guild.name, 200)}`)
    .setThumbnail(guild.iconURL({ size: 128 }))
    .setDescription(active
      ? 'A assinatura está **ativa**: a proteção já está ligada. Faltam só alguns ajustes.'
      : 'Falta ativar a assinatura. Até lá o bot fica parado neste servidor.')
    .addFields(
      ui.field('Primeiros passos', ui.steps([
        ...(active ? [] : ['Compre um plano na loja ou ative sua key no Hub (seu perfil → Assinatura)']),
        'Arraste o cargo do VANTIS para o **topo** em Configurações do servidor → Cargos',
        'No Hub, escolha o canal e o cargo de alerta em **Proteção → Geral e emergência**',
        'Adicione admins e bots de confiança em **Acesso → Whitelist**',
      ])),
      ...ui.row(
        ui.field('Status', '`/security status`'),
        ui.field('Emergência', '`/security lockdown`\n`/security unlock`'),
        ui.field('Backups', '`/backup create`\n`/backup restore`'),
      ),
    );
  return e;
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
    'VANTIS Hub',
    dashboardUrl
      ? 'Toda a configuração do VANTIS fica no **Hub**: módulos, limites, alertas, whitelist, backups e assinatura. Entre com a sua conta do Discord.'
      : 'O Hub ainda não foi configurado neste bot.',
  ).addFields(...ui.row(
    ui.field('Neste servidor', lic.active ? '`PROTEGIDO`' : '`SEM ASSINATURA`'),
    ui.field('Comandos', '`/security status`\n`/security painel`'),
  ));
  const buttons = [];
  if (dashboardUrl) buttons.push(new ButtonBuilder().setLabel('Abrir Hub').setStyle(ButtonStyle.Link).setURL(dashboardUrl));
  if (dashboardUrl && require('./store').enabled()) buttons.push(new ButtonBuilder().setLabel('Planos').setStyle(ButtonStyle.Link).setURL(`${dashboardUrl}/loja`));
  await message.reply({
    embeds: [embed],
    components: buttons.length ? [new ActionRowBuilder().addComponents(...buttons)] : [],
    allowedMentions: { parse: [], repliedUser: false },
  });
}

module.exports = { handleMention, buildCommands, handleCommand, handleAutocomplete, botHealth, welcomeEmbed, setDashboardUrl, dashboardUrl: getDashboardUrl, fmtValue, licenseRequiredEmbed, licenseButtons };
