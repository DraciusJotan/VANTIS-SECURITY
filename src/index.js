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
  ],
  partials: [Partials.GuildMember],
});

const commandData = buildCommands().map((c) => c.toJSON());

/** Registra os comandos por servidor: aparecem na hora (os globais podem levar até 1h). */
async function registerCommands(guild) {
  try {
    await guild.commands.set(commandData);
  } catch (e) {
    console.error(`[comandos] Falha ao registrar em ${guild.name}: ${e.message}`);
  }
}

// ---------------------------------------------------------------------------
// Tarefas periódicas: desbloqueio automático e backup automático
// ---------------------------------------------------------------------------
const runningBackups = new Set();

async function tick() {
  for (const guild of client.guilds.cache.values()) {
    const state = storage.getGuildState(guild.id);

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

    const { config } = state;
    if (!config.backupIntervalHours || runningBackups.has(guild.id)) continue;
    const due = !state.lastBackupAt || Date.now() - state.lastBackupAt >= config.backupIntervalHours * 3_600_000;
    // Não faz backup automático durante/logo após um ataque, para não salvar a estrutura destruída.
    const recentAttack = state.incidents.some((i) => i.severity === 'critical' && Date.now() - i.at < 2 * 3_600_000);
    if (!due || state.lockdown?.active || recentAttack) continue;

    runningBackups.add(guild.id);
    backup
      .createBackup(guild, { auto: true })
      .then((b) => console.log(`[backup] ${guild.name}: backup automático ${b.id}`))
      .catch((e) => console.error(`[backup] ${guild.name}: ${e.message}`))
      .finally(() => runningBackups.delete(guild.id));
  }
}

// ---------------------------------------------------------------------------
// Eventos
// ---------------------------------------------------------------------------

client.once(Events.ClientReady, async (c) => {
  console.log(`\n[${BOT_NAME}] Conectado como ${c.user.tag} em ${c.guilds.cache.size} servidor(es).`);
  console.log(`Convite: https://discord.com/oauth2/authorize?client_id=${c.user.id}&scope=bot%20applications.commands&permissions=8\n`);

  if (c.user.username !== BOT_NAME) {
    await c.user
      .setUsername(BOT_NAME)
      .then(() => console.log(`Nome do bot alterado para "${BOT_NAME}".`))
      .catch((e) => console.warn(`Não consegui renomear o bot (${e.message}). Renomeie no Developer Portal.`));
  }
  c.user.setPresence({ activities: [{ name: 'o servidor • /security', type: ActivityType.Watching }], status: 'online' });

  antiraid.init(c);
  ui.setBotUser(c.user);
  for (const guild of c.guilds.cache.values()) {
    await registerCommands(guild);
    storage.getGuildState(guild.id);
    for (const issue of botHealth(guild)) console.warn(`[${guild.name}] ${issue}`);
  }
  setInterval(() => tick().catch((e) => console.error('[tick]', e)), 60_000);
  tick().catch((e) => console.error('[tick]', e));
});

client.on(Events.GuildCreate, async (guild) => {
  console.log(`[+] Entrei em ${guild.name} (${guild.id})`);
  await registerCommands(guild);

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

  // Primeiro backup imediatamente.
  backup
    .createBackup(guild, { auto: true })
    .then((b) => console.log(`[backup] ${guild.name}: backup inicial ${b.id}`))
    .catch((e) => console.error(`[backup] ${guild.name}: ${e.message}`));
});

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
          res.writeHead(req.url === '/health' ? 200 : 404, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: req.url === '/health', ready: client.isReady() }));
        })
        .listen(port, host, () => console.log(`[health] Respondendo em ${baseUrl}/health`));
    }
    return;
  }
  startDashboard(client, { port, host, baseUrl, clientSecret: secret });
  setDashboardUrl(baseUrl);
}

client.on(Events.InteractionCreate, async (interaction) => {
  try {
    if (interaction.isAutocomplete()) return await handleAutocomplete(interaction);
    if (interaction.isChatInputCommand()) return await handleCommand(interaction);
  } catch (e) {
    console.error('[interação]', e);
    const msg = { content: `❌ Erro: ${e.message}`.slice(0, 1900), flags: MessageFlags.Ephemeral };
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
client.on(Events.GuildAuditLogEntryCreate, safe('auditoria', antiraid.onAuditLogEntry));
client.on(Events.MessageCreate, safe('mensagem', antiraid.onMessage));
client.on(Events.ChannelCreate, safe('canal criado', antiraid.onChannelCreate));
client.on(Events.Error, (e) => console.error('[cliente]', e));
process.on('unhandledRejection', (e) => console.error('[promessa não tratada]', e));

// Desligamento limpo (o Render manda SIGTERM a cada deploy/reinício): grava o que estiver pendente.
let shuttingDown = false;
async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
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
  } catch (e) {
    console.error(`[storage] Não consegui abrir o armazenamento: ${e.message}`);
    if (process.env.DATABASE_URL) console.error('  Confira a DATABASE_URL (copie de novo a "connection string" do Neon).');
    process.exitCode = 1;
    return;
  }
  startDashboardIfConfigured();
  await login();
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
