'use strict';

const { AuditLogEvent, PermissionFlagsBits: P, PermissionsBitField } = require('discord.js');
const { getGuildState, saveGuildState } = require('./storage');
const { report, addIncident } = require('./incidents');
const lockdown = require('./lockdown');
const { BOT_NAME, COLORS, runPool, errMsg } = require('./util');
const ui = require('./ui');

/** Permissões que, concedidas de repente, indicam tomada de controle. */
const CRITICAL_BITS = P.Administrator | P.ManageGuild | P.ManageRoles | P.ManageWebhooks;
/** Permissões perigosas se dadas ao @everyone. */
const DANGEROUS_BITS = CRITICAL_BITS | P.ManageChannels | P.BanMembers | P.KickMembers | P.MentionEveryone | P.ModerateMembers;

let client = null;

// ---------------------------------------------------------------------------
// Janelas deslizantes em memória
// ---------------------------------------------------------------------------
const buckets = new Map();
const cooldowns = new Map();

function hit(key, windowMs, item = {}) {
  const now = Date.now();
  const arr = (buckets.get(key) || []).filter((e) => now - e.t <= windowMs);
  arr.push({ t: now, ...item });
  buckets.set(key, arr);
  return arr;
}

function clearBucket(key) {
  buckets.delete(key);
}

/** true se a chave disparou há menos de `ms`; caso contrário marca agora e devolve false. */
function onCooldown(key, ms) {
  const now = Date.now();
  const last = cooldowns.get(key);
  if (last && now - last < ms) return true;
  cooldowns.set(key, now);
  return false;
}

function sweep() {
  const cutoff = Date.now() - 60 * 60_000;
  for (const [k, arr] of buckets) if (!arr.length || arr[arr.length - 1].t < cutoff) buckets.delete(k);
  for (const [k, t] of cooldowns) if (t < cutoff) cooldowns.delete(k);
}

function init(c) {
  client = c;
  setInterval(sweep, 5 * 60_000).unref();
}

function isExempt(guild, userId) {
  if (!userId) return true;
  if (userId === client.user.id || userId === guild.ownerId) return true;
  return getGuildState(guild.id).config.trustedUserIds.includes(userId);
}

const permNames = (bits) => new PermissionsBitField(bits).toArray().join(', ');

// ---------------------------------------------------------------------------
// Modo de emergência
// ---------------------------------------------------------------------------

/**
 * Ataque confirmado: ativa o bloqueio (se configurado), roda a contenção específica
 * do ataque em paralelo, registra o incidente e alerta os administradores.
 */
async function triggerEmergency(guild, { type, summary, details = [], executorId = null, containment = null }) {
  const { config } = getGuildState(guild.id);
  const actions = [];

  const lockTask = (async () => {
    if (lockdown.isActive(guild.id)) return ['Modo de emergência já estava ativo'];
    if (!config.autoLockdown) return ['Emergência automática desligada — use /security lockdown se necessário'];
    const r = await lockdown.activate(guild, {
      reason: summary,
      byId: client.user.id,
      auto: true,
      durationMin: config.autoUnlockMin,
    });
    if (r.already || r.busy) return ['Modo de emergência já estava sendo ativado'];
    const out = [`Modo de emergência ativado: envio de mensagens bloqueado em ${r.locked}/${r.total} canais`, ...r.extras];
    if (config.autoUnlockMin > 0) out.push(`Desbloqueio automático em ${config.autoUnlockMin} min`);
    return out;
  })().catch((e) => [`Falha ao ativar o modo de emergência: ${errMsg(e)}`]);

  const containTask = containment ? containment().catch((e) => [`Falha na contenção: ${errMsg(e)}`]) : Promise.resolve([]);

  const [lockActions, containActions] = await Promise.all([lockTask, containTask]);
  actions.push(...lockActions, ...containActions);

  // Evita uma enxurrada de alertas iguais durante o mesmo ataque.
  if (onCooldown(`emerg:${guild.id}:${type}`, 60_000)) {
    addIncident(guild, { type, severity: 'critical', summary, details, executorId, actions });
    return;
  }
  await report(guild, { type, severity: 'critical', summary, details, executorId, actions }, { ping: true });
}

// ---------------------------------------------------------------------------
// Entradas
// ---------------------------------------------------------------------------

async function onMemberAdd(member) {
  const guild = member.guild;
  const state = getGuildState(guild.id);
  const { config } = state;
  if (!config.enabled || isExempt(guild, member.id)) return;

  // Durante o bloqueio, ninguém novo entra.
  if (state.lockdown?.active && config.blockJoinsInLockdown) {
    const dm = ui
      .base(COLORS.warn)
      .setTitle(`🔒 ${guild.name} está temporariamente fechado`)
      .setDescription(
        'O servidor está em **modo de emergência** por segurança e não está aceitando novos membros neste momento.\n\nNão é nada com você: tente entrar de novo mais tarde, quando o servidor for reaberto.',
      )
      .setThumbnail(guild.iconURL({ size: 128 }));
    await member.send({ embeds: [dm] }).catch(() => {});
    await member.kick(`${BOT_NAME}: entrada bloqueada durante o modo de emergência`).catch(() => {});
    state.lockdown.blockedJoins = (state.lockdown.blockedJoins || 0) + 1;
    saveGuildState(guild.id);
    return;
  }

  const ageDays = (Date.now() - member.user.createdTimestamp) / 86_400_000;
  const joinKey = `join:${guild.id}`;
  const youngKey = `young:${guild.id}`;
  const joins = hit(joinKey, config.joinWindowSec * 1000, { id: member.id, ageDays });
  const young = ageDays < config.minAccountAgeDays ? hit(youngKey, config.newAccountWindowSec * 1000, { id: member.id, ageDays }) : [];

  let type = null;
  let wave = null;
  let summary = '';
  if (joins.length >= config.joinLimit) {
    type = 'join_flood';
    wave = joins;
    summary = `${joins.length} membros entraram em ${config.joinWindowSec}s (limite: ${config.joinLimit}).`;
  } else if (young.length >= config.newAccountLimit) {
    type = 'suspicious_accounts';
    wave = young;
    summary = `${young.length} contas com menos de ${config.minAccountAgeDays} dias entraram em ${config.newAccountWindowSec}s (limite: ${config.newAccountLimit}).`;
  }
  if (!type) return;

  clearBucket(joinKey);
  clearBucket(youngKey);

  const details = wave.slice(0, 15).map((w) => `<@${w.id}> — conta com ${w.ageDays.toFixed(1)} dias`);
  const containment = async () => {
    if (config.raidJoinAction === 'none') return ['Membros da onda mantidos (ação configurada: nenhuma)'];
    const reason = `${BOT_NAME}: participou de uma onda de entradas (raid)`;
    const ids = [...new Set(wave.map((w) => w.id))].filter((id) => !isExempt(guild, id));
    const results = await runPool(ids, 5, async (id) => {
      if (config.raidJoinAction === 'ban') return guild.members.ban(id, { reason, deleteMessageSeconds: 3600 });
      const m = guild.members.cache.get(id) || (await guild.members.fetch(id).catch(() => null));
      if (m) await m.kick(reason);
    });
    const ok = results.filter((r) => r.ok).length;
    const verb = config.raidJoinAction === 'ban' ? 'banidos' : 'expulsos';
    return [`${ok}/${ids.length} membros da onda ${verb}`];
  };

  await triggerEmergency(guild, { type, summary, details, containment });
}

// ---------------------------------------------------------------------------
// Registro de auditoria: canais, cargos, permissões, banimentos
// ---------------------------------------------------------------------------

const KIND_INFO = {
  channel_delete: { limitKey: 'channelDeleteLimit', noun: 'exclusões de canal/categoria' },
  channel_create: { limitKey: 'channelCreateLimit', noun: 'criações de canal' },
  role_create: { limitKey: 'roleCreateLimit', noun: 'criações de cargo' },
  role_delete: { limitKey: 'roleDeleteLimit', noun: 'exclusões de cargo' },
  perm_change: { limitKey: 'permChangeLimit', noun: 'alterações de permissão' },
  ban_kick: { limitKey: 'banKickLimit', noun: 'banimentos/expulsões' },
  webhook_create: { limitKey: 'webhookCreateLimit', noun: 'criações de webhook' },
};

function targetLabel(entry) {
  const nameChange = entry.changes?.find((c) => c.key === 'name');
  const name = nameChange?.new ?? nameChange?.old ?? entry.target?.name ?? entry.target?.username;
  return name ? `${name} (\`${entry.targetId}\`)` : `\`${entry.targetId}\``;
}

async function onAuditLogEntry(entry, guild) {
  const { config } = getGuildState(guild.id);
  if (!config.enabled) return;
  const executorId = entry.executorId;
  if (isExempt(guild, executorId)) return;

  const A = AuditLogEvent;
  switch (entry.action) {
    case A.ChannelDelete:
      return track(guild, executorId, 'channel_delete', entry);
    case A.ChannelCreate:
      return track(guild, executorId, 'channel_create', entry);
    case A.RoleCreate:
      return track(guild, executorId, 'role_create', entry);
    case A.RoleDelete:
      return track(guild, executorId, 'role_delete', entry);
    case A.MemberBanAdd:
    case A.MemberKick:
      return track(guild, executorId, 'ban_kick', entry);
    case A.WebhookCreate:
      return track(guild, executorId, 'webhook_create', entry);
    case A.BotAdd:
      return handleBotAdd(guild, executorId, entry);
    case A.ChannelOverwriteCreate:
    case A.ChannelOverwriteUpdate:
    case A.ChannelOverwriteDelete:
      return track(guild, executorId, 'perm_change', entry);
    case A.RoleUpdate: {
      const change = entry.changes?.find((c) => c.key === 'permissions');
      if (!change) return;
      await checkRolePermissions(guild, executorId, entry, change);
      return track(guild, executorId, 'perm_change', entry);
    }
    case A.MemberRoleUpdate: {
      const added = entry.changes?.find((c) => c.key === '$add')?.new || [];
      if (!added.length) return;
      await checkMemberRoleGrant(guild, executorId, entry, added);
      return track(guild, executorId, 'perm_change', entry);
    }
    default:
  }
}

async function track(guild, executorId, kind, entry) {
  const { config } = getGuildState(guild.id);
  const info = KIND_INFO[kind];
  const key = `act:${guild.id}:${executorId}:${kind}`;
  const events = hit(key, config.actionWindowSec * 1000, { targetId: entry.targetId, label: targetLabel(entry) });
  if (events.length < config[info.limitKey]) return;

  // Já contido há pouco: só desfaz a criação nova, sem novo alerta.
  if (onCooldown(`nuke:${guild.id}:${executorId}`, 30_000)) {
    if (config.undoCreations && CREATION_KINDS.has(kind)) await undoCreation(guild, kind, entry.targetId).catch(() => {});
    return;
  }
  clearBucket(key);

  const reason = `${BOT_NAME}: ${events.length} ${info.noun} em ${config.actionWindowSec}s`;
  const containment = async () => {
    const actions = [await punishExecutor(guild, executorId, config.executorAction, reason)];
    if (config.undoCreations && CREATION_KINDS.has(kind)) {
      const results = await runPool(events, 4, (e) => undoCreation(guild, kind, e.targetId));
      actions.push(`${results.filter((r) => r.ok && r.value).length}/${events.length} itens criados pelo responsável foram apagados`);
    }
    if (kind === 'channel_delete' || kind === 'role_delete') {
      actions.push('Para recriar o que foi apagado use /backup restore');
    }
    return actions;
  };

  await triggerEmergency(guild, {
    type: kind,
    summary: `<@${executorId}> fez ${events.length} ${info.noun} em ${config.actionWindowSec}s (limite: ${config[info.limitKey]}).`,
    details: events.slice(0, 15).map((e) => e.label),
    executorId,
    containment,
  });
}

const CREATION_KINDS = new Set(['channel_create', 'role_create', 'webhook_create']);

async function undoCreation(guild, kind, targetId) {
  const reason = `${BOT_NAME}: desfazendo criação em massa`;
  if (kind === 'webhook_create') {
    const hooks = await guild.fetchWebhooks().catch(() => null);
    const hook = hooks?.get(targetId);
    if (hook) return Boolean(await hook.delete(reason));
    return false;
  }
  if (kind === 'channel_create') {
    const ch = guild.channels.cache.get(targetId);
    if (ch?.deletable) return Boolean(await ch.delete(reason));
  } else if (kind === 'role_create') {
    const role = guild.roles.cache.get(targetId);
    if (role?.editable && !role.managed) return Boolean(await role.delete(reason));
  }
  return false;
}

/** Aplica a medida configurada ao responsável. Devolve uma descrição do que foi feito. */
async function punishExecutor(guild, userId, action, reason) {
  if (action === 'none') return 'Nenhuma ação contra o responsável (configurado para só alertar)';
  if (action === 'ban') {
    return guild.members
      .ban(userId, { reason })
      .then(() => 'Responsável banido')
      .catch((e) => `Falha ao banir o responsável: ${errMsg(e)}`);
  }
  const member = await guild.members.fetch(userId).catch(() => null);
  if (!member) return 'Responsável não está mais no servidor';

  if (action === 'kick' || member.user.bot) {
    if (!member.kickable) return 'Não consegui expulsar o responsável (o cargo dele está acima do meu)';
    return member
      .kick(reason)
      .then(() => (member.user.bot && action === 'strip' ? 'Responsável é um bot: expulso (cargos de bot não podem ser removidos)' : 'Responsável expulso'))
      .catch((e) => `Falha ao expulsar o responsável: ${errMsg(e)}`);
  }

  // strip: remove todos os cargos que o bot consegue gerenciar
  const keep = member.roles.cache.filter((r) => r.id !== guild.id && (r.managed || !r.editable));
  const removable = member.roles.cache.filter((r) => r.id !== guild.id && !r.managed && r.editable);
  if (!removable.size) {
    return keep.size
      ? 'Não consegui remover os cargos do responsável (estão acima do meu cargo)'
      : 'Responsável não tinha cargos para remover';
  }
  return member.roles
    .set([...keep.keys()], reason)
    .then(() => `Removidos ${removable.size} cargos do responsável${keep.size ? ` (${keep.size} acima do meu cargo ficaram)` : ''}`)
    .catch((e) => `Falha ao remover os cargos do responsável: ${errMsg(e)}`);
}

async function checkRolePermissions(guild, executorId, entry, change) {
  const { config } = getGuildState(guild.id);
  const oldBits = BigInt(change.old ?? 0);
  const newBits = BigInt(change.new ?? 0);
  const gained = newBits & ~oldBits;
  const isEveryone = entry.targetId === guild.id;
  const suspicious = gained & (isEveryone ? DANGEROUS_BITS : CRITICAL_BITS);
  if (!suspicious) return;

  const role = guild.roles.cache.get(entry.targetId);
  const actions = [];
  if (config.revertDangerousPerms) {
    if (role?.editable) {
      await role
        .setPermissions(oldBits, `${BOT_NAME}: permissão perigosa revertida`)
        .then(() => actions.push('Permissões do cargo revertidas'))
        .catch((e) => actions.push(`Falha ao reverter: ${errMsg(e)}`));
    } else {
      actions.push('Não consegui reverter (cargo acima do meu)');
    }
  }
  await report(
    guild,
    {
      type: 'dangerous_perm',
      severity: suspicious & P.Administrator || isEveryone ? 'high' : 'medium',
      summary: `<@${executorId}> concedeu **${permNames(suspicious)}** ao cargo ${isEveryone ? '@everyone' : `<@&${entry.targetId}>`}.`,
      executorId,
      actions,
    },
    { ping: true },
  );
}

async function checkMemberRoleGrant(guild, executorId, entry, added) {
  const { config } = getGuildState(guild.id);
  const critical = added
    .map((r) => guild.roles.cache.get(r.id))
    .filter((r) => r && r.permissions.bitfield & CRITICAL_BITS);
  if (!critical.length) return;

  const actions = [];
  if (config.revertDangerousPerms) {
    const member = await guild.members.fetch(entry.targetId).catch(() => null);
    const removable = critical.filter((r) => r.editable);
    if (member && removable.length) {
      await member.roles
        .remove(removable, `${BOT_NAME}: cargo com permissão crítica concedido por usuário não confiável`)
        .then(() => actions.push(`Cargo(s) removido(s) de <@${entry.targetId}>: ${removable.map((r) => r.name).join(', ')}`))
        .catch((e) => actions.push(`Falha ao remover cargo: ${errMsg(e)}`));
    } else {
      actions.push('Não consegui remover o cargo (acima do meu ou membro saiu)');
    }
  }
  await report(
    guild,
    {
      type: 'dangerous_perm',
      severity: 'high',
      summary: `<@${executorId}> deu a <@${entry.targetId}> cargo(s) com permissão crítica: ${critical.map((r) => `<@&${r.id}>`).join(', ')}.`,
      executorId,
      actions,
    },
    { ping: true },
  );
}

/** Bot adicionado por alguém fora da lista de confiáveis: expulsa na hora. */
async function handleBotAdd(guild, executorId, entry) {
  const { config } = getGuildState(guild.id);
  if (!config.blockBotAdds) return;
  const botId = entry.targetId;
  if (config.trustedUserIds.includes(botId)) return;
  const member = await guild.members.fetch(botId).catch(() => null);
  const name = member?.user.tag || entry.target?.tag || entry.target?.username || botId;
  const actions = [];
  if (!member) actions.push('O bot já tinha saído do servidor');
  else if (!member.kickable) actions.push('Não consegui expulsar o bot (o cargo dele está acima do meu)');
  else {
    await member
      .kick(`${BOT_NAME}: bot adicionado por usuário não confiável`)
      .then(() => actions.push('Bot expulso'))
      .catch((e) => actions.push(`Falha ao expulsar o bot: ${errMsg(e)}`));
  }
  await report(
    guild,
    {
      type: 'bot_add',
      severity: 'high',
      summary: `<@${executorId}> adicionou o bot **${name}** (\`${botId}\`) sem estar na lista de confiáveis.`,
      executorId,
      actions,
    },
    { ping: true },
  );
}

// ---------------------------------------------------------------------------
// Links de golpe e convites
// ---------------------------------------------------------------------------

/** Domínios oficiais que nunca são tratados como golpe. */
const OFFICIAL_DOMAINS = [
  'discord.com', 'discord.gg', 'discordapp.com', 'discordapp.net', 'discord.media', 'discord.new', 'discord.gift', 'discord.co',
  'discordstatus.com', 'dis.gd', 'steampowered.com', 'steamcommunity.com', 'steamstatic.com', 'steamdeck.com', 'steam.tv',
];
const URL_RE = /\bhttps?:\/\/([^\s/<>"'?#]+)/gi;
const INVITE_RE = /(?:discord(?:app)?\.com\/invite|discord\.gg|dsc\.gg)\/([\w-]{2,32})/i;

const isOfficial = (host) => OFFICIAL_DOMAINS.some((d) => host === d || host.endsWith(`.${d}`));

/** Troca letras/números parecidos (0→o, 1→l, rn→m…) para pegar imitações como "dlscord" ou "disc0rd". */
function deconfuse(host) {
  return host
    .toLowerCase()
    .replace(/rn/g, 'm')
    .replace(/0/g, 'o')
    .replace(/[1!|]/g, 'l')
    .replace(/3/g, 'e')
    .replace(/[4@]/g, 'a')
    .replace(/[5$]/g, 's')
    .replace(/7/g, 't')
    .replace(/[^a-z.-]/g, '');
}

/** Distância de edição até `max`, contando troca de letras vizinhas ("discrod", "dicsord"…). */
function closeTo(word, target, max) {
  if (word === target || Math.abs(word.length - target.length) > max) return false;
  const dp = Array.from({ length: word.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= target.length; j++) dp[0][j] = j;
  for (let i = 1; i <= word.length; i++) {
    for (let j = 1; j <= target.length; j++) {
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (word[i - 1] === target[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && word[i - 1] === target[j - 2] && word[i - 2] === target[j - 1]) {
        dp[i][j] = Math.min(dp[i][j], dp[i - 2][j - 2] + 1);
      }
    }
  }
  return dp[word.length][target.length] <= max;
}

/** Palavras que, junto com "discord" num domínio não oficial, indicam golpe. */
const BAIT = ['nitro', 'gift', 'free', 'promo', 'claim', 'login', 'verify', 'airdrop', 'giveaway', 'drop', 'app', 'auth', 'secur', 'support', 'boost'];
const TYPO_TARGETS = ['discord', 'discordapp', 'steamcommunity', 'steampowered'];

/** Devolve o domínio suspeito encontrado no texto, ou null. */
function findScamHost(content) {
  for (const m of String(content).matchAll(URL_RE)) {
    const host = m[1].toLowerCase().replace(/^www\./, '').replace(/:\d+$/, '');
    if (isOfficial(host)) continue;
    const plain = deconfuse(host);
    const flat = plain.replace(/[.-]/g, '');
    const disguised = plain !== host.replace(/[^a-z.-]/g, ''); // usou 0→o, 1→l etc.
    // Marcas que golpistas imitam e que não aparecem em sites legítimos de terceiros.
    if (['nitro', 'steamcommunity', 'steampowered', 'steamgift', 'steamtrade'].some((b) => flat.includes(b))) return host;
    // "discord" num domínio não oficial: golpe se estiver disfarçado ou vier com isca (gift, login, app…).
    if (flat.includes('discord') && (disguised || BAIT.some((w) => flat.replace('discord', '').includes(w)))) return host;
    // Erros de digitação de propósito: "dlscord", "discrod", "steamcommunlty".
    const labels = plain.split(/[.-]/).filter((l) => l.length >= 6);
    if (labels.some((l) => TYPO_TARGETS.some((t) => closeTo(l, t, t.length >= 10 ? 2 : 1)))) return host;
  }
  return null;
}

/** Verifica links da mensagem. Devolve true se a mensagem foi apagada. */
async function checkLinks(message, member) {
  const guild = message.guild;
  const { config } = getGuildState(guild.id);
  const content = message.content || '';
  if (!/https?:\/\/|discord\.gg|dsc\.gg|discord(app)?\.com\/invite/i.test(content)) return false;

  let type = null;
  let found = null;
  if (config.blockScamLinks) {
    found = findScamHost(content);
    if (found) type = 'scam_link';
  }
  if (!type && config.blockInvites) {
    const inv = content.match(INVITE_RE);
    if (inv && inv[1].toLowerCase() !== (guild.vanityURLCode || '').toLowerCase()) {
      const invite = await message.client.fetchInvite(inv[1]).catch(() => null);
      if (!invite || invite.guild?.id !== guild.id) {
        type = 'invite_link';
        found = inv[0];
      }
    }
  }
  if (!type) return false;

  const actions = [];
  await message
    .delete()
    .then(() => actions.push('Mensagem apagada'))
    .catch((e) => actions.push(`Falha ao apagar a mensagem: ${errMsg(e)}`));

  const isScam = type === 'scam_link';
  if (isScam && config.linkTimeoutMin > 0 && member?.moderatable) {
    await member
      .timeout(config.linkTimeoutMin * 60_000, `${BOT_NAME}: link de golpe`)
      .then(() => actions.push(`Castigo de ${config.linkTimeoutMin} min aplicado`))
      .catch((e) => actions.push(`Falha ao aplicar castigo: ${errMsg(e)}`));
  }

  const dm = ui
    .base(isScam ? COLORS.danger : COLORS.warn)
    .setTitle(isScam ? '🎣 Sua mensagem foi apagada: link de golpe' : '✉️ Sua mensagem foi apagada: convite')
    .setDescription(
      isScam
        ? `Você enviou em **${guild.name}** um link que imita Discord/Nitro/Steam (\`${found}\`). Links assim roubam contas.\n\n**Se não foi você quem mandou, sua conta provavelmente foi invadida:** troque a senha agora e ative a autenticação em 2 fatores (Configurações → Minha conta).`
        : `**${guild.name}** não permite convites para outros servidores. A mensagem foi apagada; você pode continuar conversando normalmente.`,
    );
  Promise.resolve()
    .then(() => message.author.send({ embeds: [dm] }))
    .catch(() => {});

  const summary = `<@${message.author.id}> enviou ${isScam ? 'um link de golpe' : 'um convite de outro servidor'} em <#${message.channelId}>: \`${found}\``;
  const data = { type, severity: isScam ? 'medium' : 'low', summary, executorId: message.author.id, actions };
  // Limita alertas para não inundar o canal de logs numa onda de golpes.
  if (hit(`linkalerts:${guild.id}`, 60_000).length > 5) addIncident(guild, data);
  else await report(guild, data);
  return true;
}

// ---------------------------------------------------------------------------
// Spam
// ---------------------------------------------------------------------------

const STAFF_BITS = P.Administrator | P.ManageGuild | P.ManageMessages;

async function onMessage(message) {
  const guild = message.guild;
  if (!guild || message.author?.id === client.user.id || message.system) return;
  // Respostas de comandos de barra de outros bots chegam como webhook da aplicação.
  if (message.webhookId && message.applicationId) return;

  const { config } = getGuildState(guild.id);
  if (!config.enabled) return;

  const isWebhook = Boolean(message.webhookId);
  if (!isWebhook) {
    if (isExempt(guild, message.author.id)) return;
    if (message.member?.permissions.any(STAFF_BITS)) return;
  }

  if (!isWebhook && (await checkLinks(message, message.member))) return;

  const who = isWebhook ? `wh:${message.webhookId}` : message.author.id;
  const now = Date.now();
  const floodWin = config.spamWindowSec * 1000;
  const dupWin = Math.max(floodWin * 6, 30_000);
  const content = message.content.trim().toLowerCase();
  const hash = content ? content.slice(0, 400) : null;

  const msgKey = `msg:${guild.id}:${who}`;
  const msgs = hit(msgKey, dupWin, { id: message.id, channelId: message.channelId, hash });
  const recent = msgs.filter((m) => now - m.t <= floodWin).length;
  const dups = hash ? msgs.filter((m) => m.hash === hash).length : 0;
  const mentions = message.mentions.users.size + message.mentions.roles.size + (message.mentions.everyone ? 5 : 0);

  let reason = null;
  if (recent >= config.spamMessages) reason = `${recent} mensagens em ${config.spamWindowSec}s`;
  else if (dups >= config.spamDuplicates) reason = `${dups} mensagens idênticas`;
  else if (mentions >= config.spamMentions) reason = `${mentions} menções numa única mensagem`;
  else if (hash && hash.length >= 5) {
    // Várias contas mandando o mesmo texto: típico de raid com contas automatizadas.
    const same = hit(`same:${guild.id}:${hash}`, 15_000, { who });
    const users = new Set(same.map((s) => s.who)).size;
    if (users >= 4) reason = `mesma mensagem enviada por ${users} contas em 15s`;
  }
  if (!reason) return;

  // Já tratado há pouco: só apaga.
  if (onCooldown(`spam:${guild.id}:${who}`, 10_000)) {
    await message.delete().catch(() => {});
    return;
  }
  clearBucket(msgKey);
  await handleSpammer(message, msgs, reason, isWebhook);
}

async function handleSpammer(message, msgs, reason, isWebhook) {
  const guild = message.guild;
  const { config } = getGuildState(guild.id);
  const actions = [];

  // Apaga as mensagens recentes da pessoa, canal por canal.
  const byChannel = new Map();
  for (const m of msgs) byChannel.set(m.channelId, [...(byChannel.get(m.channelId) || []), m.id]);
  let deleted = 0;
  for (const [channelId, ids] of byChannel) {
    const channel = guild.channels.cache.get(channelId) || message.channel;
    if (!channel?.bulkDelete) continue;
    const res = await channel.bulkDelete(ids, true).catch(() => null);
    deleted += res?.size || 0;
  }
  actions.push(`${deleted} mensagens apagadas`);

  if (isWebhook) {
    const wh = await message.fetchWebhook().catch(() => null);
    if (wh) {
      await wh
        .delete(`${BOT_NAME}: webhook usado para spam`)
        .then(() => actions.push(`Webhook "${wh.name}" excluído`))
        .catch((e) => actions.push(`Falha ao excluir o webhook: ${errMsg(e)}`));
    }
  } else if (config.spamTimeoutMin > 0 && message.member) {
    if (message.member.moderatable) {
      await message.member
        .timeout(config.spamTimeoutMin * 60_000, `${BOT_NAME}: spam (${reason})`)
        .then(() => {
          actions.push(`Castigo de ${config.spamTimeoutMin} min aplicado`);
          const dm = ui
            .base(COLORS.warn)
            .setTitle('⏳ Você recebeu um castigo temporário')
            .setDescription(
              `Suas mensagens em **${guild.name}** foram identificadas como spam (${reason}) e você ficou sem poder falar por **${config.spamTimeoutMin} minutos**.\n\nAs mensagens foram apagadas. Depois do castigo, você pode voltar a conversar normalmente. Se acha que foi engano, fale com a staff do servidor.`,
            );
          Promise.resolve()
            .then(() => message.author.send({ embeds: [dm] }))
            .catch(() => {}); // DM fechada não é erro
        })
        .catch((e) => actions.push(`Falha ao aplicar castigo: ${errMsg(e)}`));
    } else {
      actions.push('Não consegui aplicar castigo (cargo acima do meu)');
    }
  }

  const executorId = isWebhook ? null : message.author.id;
  const summary = `${isWebhook ? `Webhook **${message.author.username}**` : `<@${message.author.id}>`} em <#${message.channelId}>: ${reason}.`;

  // Vários spammers ao mesmo tempo = raid de spam.
  const spammers = hit(`spammers:${guild.id}`, 30_000, { who: executorId || message.webhookId });
  const distinct = new Set(spammers.map((s) => s.who)).size;
  if (distinct >= config.raidSpamUsers) {
    addIncident(guild, { type: 'spam', severity: 'medium', summary, executorId, actions });
    await triggerEmergency(guild, {
      type: 'spam_raid',
      summary: `${distinct} contas fazendo spam ao mesmo tempo (limite: ${config.raidSpamUsers}).`,
      details: [summary],
    });
    return;
  }

  // Limita alertas individuais para não inundar o canal de logs.
  const recentAlerts = hit(`spamalerts:${guild.id}`, 60_000).length;
  if (recentAlerts > 5) addIncident(guild, { type: 'spam', severity: 'medium', summary, executorId, actions });
  else await report(guild, { type: 'spam', severity: 'medium', summary, executorId, actions });
}

module.exports = { init, onMemberAdd, onAuditLogEntry, onMessage, triggerEmergency, findScamHost };
