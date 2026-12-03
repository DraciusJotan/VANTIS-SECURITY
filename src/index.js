'use strict';

const http = require('node:http');
const { Client, GatewayIntentBits, Partials, Events, ActivityType, MessageFlags } = require('discord.js');
const storage = require('./storage');
const antiraid = require('./antiraid');
const lockdown = require('./lockdown');
const backup = require('./backup');
const { report } = require('./incidents');
const { buildCommands, handleCommand, handleAutocomplete, botHealth, welcomeEmbed, setDashboardUrl } = require('./commands');
const { startDashboard } = require('./dashboard/server');
const ui = require('./ui');
const access = require('./access');
const status = require('./status');
const snapshots = require('./snapshots');
const modAppeals = require('./mod/appeals');
const licensing = require('./licensing');
const pings = require('./pings');
const { BOT_NAME } = require('./util');

const TOKEN = process.env.DISCORD_TOKEN?.trim();
if (!TOKEN || TOKEN === 'cole_o_token_aqui') {
  console.error(
    `\n[${BOT_NAME}] Falta o token do bot.\n` +
      '  1. Copie o arquivo .env.example para .env\n' +
      '  2. Cole o token em DISCORD_TOKEN=...\n' +
      '  Passo a passo para pegar o token no README.md.\n',
  );
  process.exit(1);
}

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMembers, // privilegiado: entradas de membros
    GatewayIntentBits.GuildModeration, // registro de auditoria em tempo real
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent, // privilegiado: detectar mensagens repetidas
    GatewayIntentBits.GuildInvites, // VANTIS Mod: rastreador de convites
    GatewayIntentBits.GuildVoiceStates, // VANTIS Mod: logs de canais de voz
    GatewayIntentBits.GuildMessageReactions, // VANTIS Mod: cargos por reação e mural
  ],
  partials: [Partials.GuildMember, Partials.Message, Partials.Channel, Partials.Reaction, Partials.User],
});

// VANTIS Mod (moderação: assinatura separada do Security)
const modCommands = require('./mod/commands');
const automod = require('./mod/automod');
const replies = require('./mod/replies');
const invites = require('./mod/invites');
const modEvents = require('./mod/events');
const modCases = require('./mod/cases');
const feat = require('./mod/feat');

const securityCommandData = buildCommands().map((c) => c.toJSON());
const modCommandData = modCommands.buildModCommands().map((c) => c.toJSON());
const registeredWithMod = new Map(); // guildId -> se os comandos do Mod estão registrados

/** Os comandos do Mod aparecem depois do lançamento, ou antes disso só onde o Mod já está ativo (ex.: dono). */
/** Várias mudanças seguidas no site viram um registro só. */
const commandTimers = new Map();
feat.setOnCommands((guild) => {
  clearTimeout(commandTimers.get(guild.id));
  commandTimers.set(guild.id, setTimeout(() => { commandTimers.delete(guild.id); if (client.isReady() && wantsModCommands(guild)) registerCommands(guild); }, 4000));
});

const wantsModCommands = (guild) => Boolean(licensing.settings().modLaunched || licensing.isActive(guild, 'mod'));

/** Registra os comandos por servidor: aparecem na hora (os globais podem levar até 1h). */
async function registerCommands(guild) {
  const withMod = wantsModCommands(guild);
  try {
    const extra = withMod && pings.allowed(guild) ? pings.buildCommands() : []; // só no servidor Normalize
    // comandos das funções ligadas, menos os que a equipe desligou (o Discord aceita até 100)
    const own = withMod ? [...modCommandData, ...feat.commandsFor(guild).map((c) => c.toJSON())].filter((c) => !feat.commandOff(guild, c.name)) : [];
    await guild.commands.set([...securityCommandData, ...own, ...extra].slice(0, 100));
    registeredWithMod.set(guild.id, withMod);
  } catch (e) {
    console.error(`[comandos] Falha ao registrar em ${guild.name}: ${e.message}`);
  }
}

// ---------------------------------------------------------------------------
// Tarefas periódicas: desbloqueio automático e backup automático
// ---------------------------------------------------------------------------
const runningBackups = new Set();

async function tick() {
  await snapshots.daily().then((s) => s && console.log(`[cópia] dados do bot salvos (${s.id})`)).catch((e) => console.error('[cópia]', e.message));
  await sendAccountNotices().catch((e) => console.error('[assinatura]', e.message));
  for (const guild of client.guilds.cache.values()) {
    const state = storage.getGuildState(guild.id);
    if (state.modTempBans?.length) await modCases.tickTempBans(guild).catch((e) => console.error('[mod] tempban:', e.message));
    // Mod lançado ou ativado neste servidor: os comandos dele passam a aparecer (e somem se deixar de valer)
    if (registeredWithMod.has(guild.id) && registeredWithMod.get(guild.id) !== wantsModCommands(guild)) await registerCommands(guild);

    if (state.lockdown?.active && state.lockdown.unlockAt && Date.now() >= state.lockdown.unlockAt) {
      const r = await lockdown.deactivate(guild, { byId: client.user.id, auto: true }).catch((e) => {
        console.error('[desbloqueio automático]', e);
        return null;
      });
      if (r && !r.busy && !r.notActive) {
        await report(guild, {
          type: 'unlock',
          severity: 'low',
          summary: 'Bloqueio encerrado automaticamente (tempo configurado esgotado).',
          actions: [`Mensagens liberadas em ${r.unlocked}/${r.total} canais`, ...r.extras],
        });
      }
    }

    await sendLicenseNotices(guild).catch((e) => console.error('[assinatura]', e.message));
    if (require('./observe').ended(guild) && licensing.isActive(guild)) await report(guild, { type: 'observe_end', severity: 'low', summary: 'O modo de observação terminou.', actions: ['Proteção completa ligada'] }).catch(() => {});
    await require('./weekly').tick(guild).catch((e) => console.error('[resumo]', e.message));

    const { config } = state;
    if (!licensing.isActive(guild) || !config.backupIntervalHours || runningBackups.has(guild.id)) continue;
    const due = !state.lastBackupAt || Date.now() - state.lastBackupAt >= config.backupIntervalHours * 3_600_000;
    if (!due) continue;

    // autoBackupIfSafe não salva durante/depois de ataques nem se a estrutura encolheu muito.
    runningBackups.add(guild.id);
    backup
      .autoBackupIfSafe(guild, BACKUP_GUARDS)
      .then((b) => b && console.log(`[backup] ${guild.name}: backup automático ${b.id}`))
      .catch((e) => console.error(`[backup] ${guild.name}: ${e.message}`))
      .finally(() => runningBackups.delete(guild.id));
  }
}

// Proteções do backup automático (usadas pelo backup periódico e pelo backup após mudanças).
const lastShrinkAlert = new Map();
const BACKUP_GUARDS = {
  isUnderAttack: (guild) => antiraid.hasActiveHostiles(guild),
  onSkip: (guild, { lostChannels, lostRoles, prev }) => {
    if (Date.now() - (lastShrinkAlert.get(guild.id) || 0) < 6 * 3_600_000) return;
    lastShrinkAlert.set(guild.id, Date.now());
    report(
      guild,
      {
        type: 'backup_paused',
        severity: 'medium',
        summary: `Desde o último backup (\`${prev.id}\`) sumiram **${Math.max(lostChannels, 0)} canal(is)** e **${Math.max(lostRoles, 0)} cargo(s)**, sem nenhum ataque detectado.`,
        actions: ['Backup automático pausado para não substituir o último backup bom'],
      },
      { ping: true },
    ).catch(() => {});
  },
};
/** Avisa por DM quem assina quando o plano da CONTA vai vencer ou venceu. */
async function sendAccountNotices() {
  const due = [...licensing.userDueNotices('security'), ...licensing.userDueNotices('mod')];
  for (const { userId, kind, product } of due) {
    const user = await client.users.fetch(userId).catch(() => null);
    if (!user) continue;
    const st = licensing.userStatus(userId, product);
    const { title, body } = licensing.noticeText(kind, product);
    const { licenseButtons } = require('./commands');
    const embed = ui.base('Assinatura').setTitle(title).setDescription(body).addFields(
      ...ui.row(
        ui.field('Plano', st.label || '—'),
        ui.field(kind === 'expired' ? 'Venceu' : 'Vence', st.expiresAt ? `<t:${Math.floor(st.expiresAt / 1000)}:f>` : '—'),
        ui.field('Servidores', `${(st.servers || []).length} protegido(s)`),
      ),
      ui.field('Como renovar', 'Compre um plano na loja. O tempo novo soma ao que ainda resta, na mesma key.'),
    );
    await user.send({ embeds: [embed], components: licenseButtons() }).catch(() => {});
  }
}

const touchStructure = (guild) => guild && licensing.isActive(guild) && backup.scheduleChangeBackup(guild, BACKUP_GUARDS);

/** Avisa o dono do servidor (e o canal de logs) quando a assinatura está para vencer ou venceu. */
async function sendLicenseNotices(guild) {
  const notices = licensing.dueNotices(guild);
  if (!notices.length) return;
  const st = licensing.status(guild);
  const kind = notices[notices.length - 1];
  const title = kind === 'expired' ? 'Assinatura expirada' : kind === 'd1' ? 'A assinatura vence amanhã' : 'A assinatura vence em 3 dias';
  const body = kind === 'expired'
    ? `A proteção de **${guild.name}** está desligada: anti-raid, bloqueio automático e backups pararam até a renovação.`
    : `Renove antes para **${guild.name}** não ficar sem proteção.`;
  const embed = ui
    .base('Assinatura')
    .setTitle(title)
    .setDescription(body)
    .addFields(
      ...ui.row(
        ui.field('Servidor', guild.name),
        ui.field('Plano', st.label || '—'),
        ui.field(kind === 'expired' ? 'Venceu' : 'Vence', st.expiresAt ? `<t:${Math.floor(st.expiresAt / 1000)}:f>` : '—'),
      ),
      ui.field('Como renovar', 'Compre um plano na loja ou ative uma key no Hub (seu perfil → Assinatura). O tempo soma ao que ainda resta.'),
    );
  const { licenseButtons } = require('./commands');
  const msg = { embeds: [embed], components: licenseButtons() };
  const owner = await guild.fetchOwner().catch(() => null);
  await owner?.send(msg).catch(() => {});
  const logId = storage.getGuildState(guild.id).config.logChannelId;
  const ch = logId && (await guild.channels.fetch(logId).catch(() => null));
  if (ch?.isTextBased()) await ch.send(msg).catch(() => {});
}

// ---------------------------------------------------------------------------
// Eventos
// ---------------------------------------------------------------------------

client.once(Events.ClientReady, async (c) => {
  console.log(`\n[${BOT_NAME}] Conectado como ${c.user.tag} em ${c.guilds.cache.size} servidor(es).`);
  console.log(`Convite: https://discord.com/oauth2/authorize?client_id=${c.user.id}&scope=bot%20applications.commands&permissions=8\n`);
  console.log(`[ia] Análise por IA (anti-NSFW/gore/texto): ${automod.aiReady() ? 'LIGADA' : 'DESLIGADA — falta OPENAI_API_KEY'}`);

  if (c.user.username !== BOT_NAME) {
    await c.user
      .setUsername(BOT_NAME)
      .then(() => console.log(`Nome do bot alterado para "${BOT_NAME}".`))
      .catch((e) => console.warn(`Não consegui renomear o bot (${e.message}). Renomeie no Developer Portal.`));
  }
  applyPresence();
  setInterval(applyPresence, 30 * 60_000).unref(); // a presença some em algumas reconexões; reaplica de tempos em tempos

  antiraid.init(c);
  ui.setBotUser(c.user);
  // Donos do bot: SÓ os IDs fixos no código (e BOT_OWNER_IDS, se existir). A conta dona do app
  // no Developer Portal (ou o Team dele) NÃO vira dona automaticamente.
  try {
    for (const guild of c.guilds.cache.values()) {
      for (const name of licensing.ownerNames()) {
        const found = await guild.members.fetch({ query: name, limit: 5 }).catch(() => null);
        found?.forEach((m) => licensing.isBotOwner(m.id, m.user.username));
      }
      for (const id of licensing.owners()) await guild.members.fetch(id).catch(() => null);
    }
    console.log(`[assinatura] Dono(s) do bot: ${licensing.owners().join(', ') || '(nenhum encontrado)'} · por usuário: ${licensing.ownerNames().join(', ')}`);
  } catch (e) {
    console.warn('[assinatura] Não consegui procurar o dono nos servidores:', e.message);
  }
  invites.loadAll(c).catch((e) => console.error('[convites]', e));
  for (const guild of c.guilds.cache.values()) {
    await registerCommands(guild);
    storage.getGuildState(guild.id);
    await require('./whitelist').scan(guild).catch(() => {});
    for (const issue of botHealth(guild)) console.warn(`[${guild.name}] ${issue}`);
  }
  require('./store').recoverPending()
    .then((n) => n && console.log(`[loja] ${n} pedido(s) pago(s) que estavam parados foram entregues`))
    .catch((e) => console.error('[loja] pedidos parados:', e.message));
  // Estornos: a conferência é diária; a chamada de hora em hora só repete se a do dia ainda não deu certo.
  const refundCheck = () => require('./store').dailyRefundCheck()
    .then((r) => r && console.log(`[loja] Conferência de estornos: ${r.checked} venda(s), ${r.refunded} estornada(s), ${r.failed} falha(s)`))
    .catch((e) => console.error('[loja] conferência de estornos:', e.message));
  setTimeout(refundCheck, 2 * 60_000).unref();
  setInterval(refundCheck, 60 * 60_000).unref();
  setInterval(() => tick().catch((e) => console.error('[tick]', e)), 60_000);
  setInterval(() => { for (const guild of client.guilds.cache.values()) feat.tick(guild).catch((e) => console.error('[funções]', e)); }, 20_000);
  tick().catch((e) => console.error('[tick]', e));
});

client.on(Events.GuildCreate, async (guild) => {
  console.log(`[+] Entrei em ${guild.name} (${guild.id})`);
  await registerCommands(guild);
  await require('./whitelist').scan(guild).catch(() => {});

  // Boas-vindas com o passo a passo: no canal de sistema, ou por DM ao dono.
  const embed = welcomeEmbed(guild);
  const channel = guild.systemChannel;
  const sent = channel?.permissionsFor(guild.members.me)?.has(['SendMessages', 'EmbedLinks'])
    ? await channel.send({ embeds: [embed] }).then(() => true, () => false)
    : false;
  if (!sent) {
    const owner = await guild.fetchOwner().catch(() => null);
    await owner?.send({ embeds: [embed] }).catch(() => {});
  }

  // Apresentação + guia do Mod por DM aos administradores (o Mod chega desligado).
  const { dashboardUrl } = require('./commands');
  require('./mod/intro').sendIntro(guild, dashboardUrl())
    .then((n) => n && console.log(`[+] ${guild.name}: apresentação enviada a ${n} administrador(es)`))
    .catch((e) => console.error(`[apresentação] ${guild.name}: ${e.message}`));

  // Primeiro backup imediatamente.
  backup
    .createBackup(guild, { auto: true })
    .then((b) => console.log(`[backup] ${guild.name}: backup inicial ${b.id}`))
    .catch((e) => console.error(`[backup] ${guild.name}: ${e.message}`));
});

/** Status do bot: "/security • <endereço do Hub>" (status personalizado, sem o "Assistindo"). */
function applyPresence() {
  if (!client.user) return;
  const { dashboardUrl } = require('./commands');
  const hub = dashboardUrl() ? dashboardUrl().replace(/^https?:\/\//, '') : null;
  const text = hub ? `/security • ${hub}` : '/security';
  client.user.setPresence({ activities: [{ name: text, state: text, type: ActivityType.Custom }], status: 'online' });
}
client.on(Events.ShardResume, () => applyPresence());

// ---------------------------------------------------------------------------
// Dashboard web
// ---------------------------------------------------------------------------
function startDashboardIfConfigured() {
  const secret = process.env.DISCORD_CLIENT_SECRET?.trim();
  const port = Number(process.env.DASHBOARD_PORT || process.env.PORT || 3000);
  const host = process.env.DASHBOARD_HOST || (process.env.PORT ? '0.0.0.0' : '127.0.0.1');
  // No Render o endereço público vem pronto em RENDER_EXTERNAL_URL.
  const baseUrl = (process.env.DASHBOARD_URL || process.env.RENDER_EXTERNAL_URL || `http://localhost:${port}`).replace(/\/+$/, '');

  if (!secret || secret === 'cole_o_client_secret_aqui') {
    console.log('[dashboard] Desligado: defina DISCORD_CLIENT_SECRET no .env para ligar o painel web (veja o README).');
    // Hospedado (PORT definida): mantém ao menos /health respondendo, para o serviço de ping.
    if (process.env.PORT) {
      http
        .createServer((req, res) => {
          const isHealth = req.url === '/health';
          const ok = client.isReady() || process.uptime() < 180;
          res.writeHead(isHealth ? (ok ? 200 : 503) : 404, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: isHealth && ok, ready: client.isReady() }));
        })
        .listen(port, host, () => console.log(`[health] Respondendo em ${baseUrl}/health`));
    }
    return;
  }
  startDashboard(client, { port, host, baseUrl, clientSecret: secret });
  setDashboardUrl(baseUrl);
  modCommands.setHubUrl(baseUrl);
  modAppeals.setHubUrl(baseUrl);
}

client.on(Events.InteractionCreate, async (interaction) => {
  try {
    if (interaction.isAutocomplete()) return (await modCommands.autocomplete(interaction)) || (await handleAutocomplete(interaction));
    if ((interaction.isMessageComponent() || interaction.isModalSubmit()) && (await feat.component(interaction))) return;
    if (interaction.isButton() && ((await antiraid.onButton(interaction)) || (await modEvents.onButton(interaction)) || (await automod.onButton(interaction)) || (await pings.onButton(interaction)))) return;
    if (interaction.isChatInputCommand() && interaction.inGuild() && pings.COMMANDS.has(interaction.commandName)) return await pings.handle(interaction);
    if (interaction.isChatInputCommand() && interaction.inGuild() && modCommands.MOD_COMMANDS.has(interaction.commandName)) {
      return await modCommands.handleModCommand(interaction);
    }
    if (interaction.isChatInputCommand()) return await handleCommand(interaction);
  } catch (e) {
    console.error('[interação]', e);
    const msg = { content: `Erro: ${e.message}`.slice(0, 1900), flags: MessageFlags.Ephemeral };
    if (interaction.isRepliable()) {
      if (interaction.deferred || interaction.replied) await interaction.editReply(msg).catch(() => {});
      else await interaction.reply(msg).catch(() => {});
    }
  }
});

const safe = (name, fn) => async (...args) => {
  try {
    await fn(...args);
  } catch (e) {
    console.error(`[${name}]`, e);
  }
};

client.on(Events.GuildMemberAdd, safe('entrada', antiraid.onMemberAdd));
// VANTIS Mod
// a resposta automática só vem se o automod não tiver apagado a mensagem
client.on(Events.MessageCreate, safe('automod', async (message) => { const { guild } = message;
  if (await automod.onMessage(message)) return;
  if (!guild || message.system) return;
  await feat.emit('anyMessage', guild, message);
  if (message.author?.bot || message.webhookId || !message.member) return;
  if (await feat.emit('message', guild, message)) return;
  await replies.onMessage(message);
}));
client.on(Events.MessageDelete, safe('log: mensagem apagada', modEvents.onMessageDelete));
client.on(Events.MessageUpdate, safe('log: mensagem editada', modEvents.onMessageUpdate));
client.on(Events.MessageUpdate, safe('automod: edição', automod.onEdit));
client.on(Events.MessageUpdate, safe('links: edição', antiraid.onMessageEdit));
client.on(Events.MessageBulkDelete, safe('log: apagadas em massa', modEvents.onMessageBulkDelete));
client.on(Events.GuildMemberAdd, safe('mod: entrada', async (member) => {
  const info = invites.onJoin(member).catch((e) => { console.error('[convites]', e); return null; });
  if (await feat.emit('memberAdd', member.guild, member)) return; // barrado na entrada: sem boas-vindas
  await modEvents.onMemberAdd(member, info);
}));
for (const [event, name, guildOf] of [
  [Events.MessageDelete, 'messageDelete', (m) => m.guild], [Events.MessageUpdate, 'messageUpdate', (_o, m) => m.guild], [Events.MessageBulkDelete, 'messageBulk', (_m, c) => c.guild],
  [Events.GuildMemberRemove, 'memberRemove', (m) => m.guild], [Events.GuildMemberUpdate, 'memberUpdate', (_o, m) => m.guild], [Events.VoiceStateUpdate, 'voice', (_o, v) => v.guild],
  [Events.MessageReactionAdd, 'reactionAdd', (r) => r.message.guild], [Events.MessageReactionRemove, 'reactionRemove', (r) => r.message.guild], [Events.ChannelDelete, 'channelDelete', (c) => c.guild],
]) client.on(event, safe(`funções: ${name}`, (...args) => feat.emit(name, guildOf(...args), ...args)));
client.on(Events.GuildAuditLogEntryCreate, safe('funções: auditoria', (entry, guild) => feat.emit('audit', guild, entry)));
client.on(Events.GuildMemberRemove, safe('mod: saída', modEvents.onMemberRemove));
client.on(Events.GuildMemberRemove, safe('convites: saída', invites.onLeave));
client.on(Events.InviteCreate, safe('convite criado', invites.onInviteCreate));
client.on(Events.InviteDelete, safe('convite apagado', invites.onInviteDelete));
client.on(Events.GuildBanAdd, safe('log: ban', (ban) => modEvents.onBan(ban, true)));
client.on(Events.GuildBanRemove, safe('log: unban', (ban) => modEvents.onBan(ban, false)));
client.on(Events.GuildMemberUpdate, safe('log: membro', modEvents.onMemberUpdate));
client.on(Events.VoiceStateUpdate, safe('log: voz', modEvents.onVoiceUpdate));
client.on(Events.GuildAuditLogEntryCreate, safe('auditoria', antiraid.onAuditLogEntry));
client.on(Events.MessageCreate, safe('mensagem', antiraid.onMessage));
client.on(Events.MessageCreate, safe('menção ao bot', require('./commands').handleMention));
client.on(Events.ChannelCreate, safe('canal criado', antiraid.onChannelCreate));
client.on(Events.GuildMemberUpdate, safe('cargos autorizados', access.onMemberUpdate));
client.on(Events.GuildMemberRemove, safe('cargos autorizados', access.onMemberRemove));
client.on(Events.GuildMemberUpdate, safe('permissões do VANTIS', antiraid.onSelfUpdate));

// Mudou canal ou cargo: agenda um backup automático (3 min depois da última mudança).
client.on(Events.ChannelCreate, (c) => touchStructure(c.guild));
client.on(Events.ChannelDelete, (c) => touchStructure(c.guild));
client.on(Events.ChannelUpdate, (_o, c) => touchStructure(c.guild));
client.on(Events.GuildRoleCreate, (r) => touchStructure(r.guild));
client.on(Events.GuildRoleDelete, (r) => touchStructure(r.guild));
client.on(Events.GuildRoleUpdate, (_o, r) => touchStructure(r.guild));

// Bot removido do servidor: avisa o dono, porque a proteção parou.
client.on(Events.GuildDelete, async (guild) => {
  if (!guild.available) return; // instabilidade do Discord, não remoção
  console.warn(`[-] Fui removido de ${guild.name} (${guild.id})`);
  const owner = await client.users.fetch(guild.ownerId).catch(() => null);
  const embed = ui
    .base('Aviso')
    .setTitle('O VANTIS foi removido do seu servidor')
    .setDescription(`Fui expulso ou banido de **${guild.name}**. A proteção contra raids parou.`)
    .addFields(
      ui.field('Se não foi você', 'Pode ser uma conta de staff comprometida ou um bot de raid acima do meu cargo.'),
      ui.field('O que fazer', ui.steps([
        'Adicione o VANTIS de novo e coloque o cargo dele no topo',
        'Revise quem tem Administrador',
        'Use `/backup restore`: os backups continuam guardados',
      ])),
    );
  await owner?.send({ embeds: [embed] }).catch(() => {});
});
client.on(Events.Error, (e) => console.error('[cliente]', e));
process.on('unhandledRejection', (e) => console.error('[promessa não tratada]', e));
// Erro síncrono não capturado: registra a causa (senão o Node morre "sozinho", sem log) e reinicia limpo.
process.on('uncaughtException', (e) => {
  console.error('[erro não capturado] o processo vai reiniciar:', e);
  if (shuttingDown) return;
  shuttingDown = true;
  Promise.resolve(typeof storage.flush === 'function' ? storage.flush() : null).finally(() => process.exit(1));
});
// A cada 5 min, deixa no log quanto de memória está em uso (o plano free do Render mata o processo perto de 512 MB).
setInterval(() => {
  const mb = Math.round(process.memoryUsage().rss / 1048576);
  if (mb >= 380) console.warn(`[memória] uso em ${mb} MB — perto do limite de 512 MB do plano free`);
}, 5 * 60_000).unref();

// Desligamento limpo (o Render manda SIGTERM a cada deploy/reinício): grava o que estiver pendente.
let shuttingDown = false;
async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  status.shutdown();
  console.log(`[${BOT_NAME}] ${signal} recebido — salvando dados e desligando…`);
  await storage.close().catch((e) => console.error('[storage]', e.message));
  await client.destroy().catch(() => {});
  process.exit(0);
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

async function main() {
  try {
    console.log(`[storage] Usando ${await storage.init()}`);
    const rebuilt = licensing.recoverLicensesFromKeys();
    if (rebuilt) console.log(`[assinatura] Recuperei ${rebuilt} assinatura(s) de conta a partir das keys ativadas`);
  } catch (e) {
    console.error(`[storage] Não consegui abrir o armazenamento: ${e.message}`);
    if (process.env.DATABASE_URL) console.error('  Confira a DATABASE_URL (copie de novo a "connection string" do Neon).');
    process.exitCode = 1;
    return;
  }
  for (const [, state] of storage.allStates()) modAppeals.recover(state);
  status.boot();
  setInterval(() => { status.beat(); if (process.uptime() > 180) status.discord(client.isReady()); }, 30_000).unref();
  startDashboardIfConfigured();
  startKeepAlive();
  startWatchdog();
  await login();
}

/**
 * Vigia da conexão com o Discord: se o bot ficar desconectado por 5 min seguidos (conexão travada),
 * o processo encerra e o Render sobe outro do zero, que conecta de novo.
 */
function startWatchdog() {
  let downSince = null;
  setInterval(() => {
    if (client.isReady()) { downSince = null; return; }
    if (process.uptime() < 180) return; // ainda iniciando
    downSince ??= Date.now();
    const min = (Date.now() - downSince) / 60_000;
    if (min >= 5) {
      console.error(`[vigia] Desconectado do Discord há ${Math.round(min)} min. Reiniciando o processo.`);
      Promise.resolve(typeof storage.flush === 'function' ? storage.flush() : null).finally(() => process.exit(1));
    }
  }, 30_000).unref();
}

/**
 * Hospedagem gratuita (Render) "dorme" o serviço depois de 15 min sem acesso pela internet, e o bot
 * cai junto. O bot visita o próprio endereço público a cada 10 min para nunca chegar nesse limite.
 * Desligue com KEEPALIVE=off (ex.: num plano pago, onde não precisa).
 */
function startKeepAlive() {
  const base = (process.env.RENDER_EXTERNAL_URL || process.env.KEEPALIVE_URL || '').replace(/\/+$/, '');
  if (!base || process.env.KEEPALIVE === 'off') return;
  const ping = () =>
    fetch(`${base}/health`, { headers: { 'User-Agent': 'vantis-keepalive' } })
      .then((r) => { if (!r.ok) console.warn(`[keepalive] /health respondeu ${r.status}`); })
      .catch((e) => console.warn(`[keepalive] falhou: ${e.message}`));
  setInterval(ping, 10 * 60_000).unref();
  setTimeout(ping, 60_000).unref();
  console.log(`[keepalive] Pingando ${base}/health a cada 10 min para o serviço não dormir`);
}

function login() {
  return client.login(TOKEN).catch((e) => {
  if (/disallowed intents/i.test(e.message)) {
    console.error(
      `\n[${BOT_NAME}] O Discord recusou as intents privilegiadas.\n` +
        '  No Developer Portal → seu app → Bot → "Privileged Gateway Intents", ative:\n' +
        '  • SERVER MEMBERS INTENT\n  • MESSAGE CONTENT INTENT\n  e salve. Depois rode de novo.\n',
    );
  } else if (/token/i.test(e.message) || e.code === 'TokenInvalid') {
    console.error(`\n[${BOT_NAME}] Token inválido. Gere um novo em Developer Portal → Bot → Reset Token e cole no .env.\n`);
  } else {
    console.error(`[${BOT_NAME}] Falha ao conectar:`, e);
  }
  // destroy() em vez de process.exit(): no Windows sair com conexões abertas derruba o Node com um assert.
  process.exitCode = 1;
  client.destroy().catch(() => {});
  storage.close().catch(() => {});
  });
}

main();
