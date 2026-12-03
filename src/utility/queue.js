'use strict';

/**
 * Filas e partidas no Discord.
 * Fases da partida: ready → teams → draft/choose → reshuffle → bans → map → bet → play → mvp → fim.
 * Tudo fica salvo: se o bot reiniciar, as partidas continuam de onde pararam.
 */
const { ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder, ModalBuilder, TextInputBuilder, TextInputStyle, EmbedBuilder, ChannelType, PermissionFlagsBits: P, MessageFlags } = require('discord.js');
const D = require('./data');
const Q = require('./qconfig');
const G = require('./logic');
const S = require('./stats');
const T = require('./tournament');
const lockdown = require('../lockdown');
const { truncate, errMsg, BOT_NAME } = require('../util');

const { data, save, active } = D;
const MAX_QUEUES = 25;
const REMATCH_MS = 2 * 60_000;
const ts = (ms) => `<t:${Math.floor(ms / 1000)}:R>`;
const mention = (id) => `<@${id}>`;
const eph = { flags: MessageFlags.Ephemeral };

// ------------------------------------------------------------------ básico
const queues = (guildId) => data(guildId).queues;
const getQueue = (guildId, id) => queues(guildId).find((q) => q.id === id);
const inChannel = (guildId, channelId) => queues(guildId).filter((q) => q.channelId === channelId);
const getMatch = (guildId, n) => data(guildId).matches.find((m) => m.n === Number(n));
const matchOf = (guildId, userId) => data(guildId).matches.find((m) => m.players.includes(userId));
const size = (q) => (q.cfg.tourOn && q.cfg.tourAuto ? q.cfg.tourMaxPlayers : q.cfg.teamSize * (q.cfg.tourOn ? q.cfg.tourTeams : q.cfg.numTeams));
const teamName = (q, i, m) => m?.tour?.names[i] || (q.cfg.captainNames && m?.captainName?.[i]) || q.cfg.teamNames[i] || `Time ${i + 1}`;

function isStaff(member, q) {
  return Boolean(member?.permissions?.has(P.ManageChannels) || member?.permissions?.has(P.Administrator) || q?.cfg.staffRoleIds.some((id) => member?.roles?.cache?.has(id)));
}

/** Nesta fila, cada jogador aposta ao entrar? (Não vale em torneio, que usa inscrição.) */
const entryBet = (q) => q.cfg.betOn && q.cfg.betMode === 'entry' && !q.cfg.tourOn && !(q.cfg.betSource === 'mmr' && !q.cfg.mmrOn);
const purse = (guildId, q, id) => S.stakeOf(q, S.peek(guildId, q, id));
/** Confere o valor digitado. Devolve o número ou lança o motivo. */
function checkBet(guildId, q, id, raw) {
  const { cfg } = q;
  const unitName = cfg.betSource === 'mmr' ? 'de MMR' : 'pontos';
  const have = purse(guildId, q, id);
  const text = String(raw ?? '').trim().replace(/\./g, '');
  const n = cfg.betEntryFixed || (/^\d{1,9}$/.test(text) ? Number(text) : NaN);
  if (have < cfg.betMin || have < cfg.betEntryFixed) throw new Error(`Você tem ${have} ${unitName}. A aposta é de pelo menos ${cfg.betEntryFixed || cfg.betMin}.`);
  if (!Number.isInteger(n)) throw new Error('Digite um número inteiro, como 100.');
  if (n < cfg.betMin) throw new Error(`A aposta mínima é ${cfg.betMin}.`);
  if (cfg.betMax && n > cfg.betMax) throw new Error(`A aposta máxima é ${cfg.betMax}.`);
  if (n > have) throw new Error(`Você tem ${have} ${unitName} e não pode apostar ${n}.`);
  return n;
}
/** Tira da fila quem não pode mais pagar (gastou os pontos, ou a regra mudou). */
function dropBroke(guild, q) {
  if (!entryBet(q)) return;
  for (const p of [...q.players]) {
    try { if (p.bet === undefined) throw new Error(); checkBet(guild.id, q, p.id, p.bet); if (q.cfg.betEntryFixed) p.bet = q.cfg.betEntryFixed; } catch { leave(guild, q, p.id); }
  }
}

// uma coisa por vez em cada partida (cliques ao mesmo tempo não se atropelam)
const chains = new Map();
function withLock(key, fn) {
  const prev = chains.get(key) || Promise.resolve();
  const next = prev.then(fn, fn);
  const tail = next.catch(() => {}).finally(() => { if (chains.get(key) === tail) chains.delete(key); });
  chains.set(key, tail);
  return next;
}
const lockMatch = (guild, n, fn) => withLock(`${guild.id}:${n}`, () => { const m = getMatch(guild.id, n); return m ? fn(m, getQueue(guild.id, m.queueId)) : null; });

async function channel(guild, id) {
  return id ? guild.channels.fetch(id).catch(() => null) : null;
}
async function giveRole(guild, userId, roleId, on) {
  if (!roleId || D.roleProblem(guild, roleId)) return;
  const m = await guild.members.fetch(userId).catch(() => null);
  if (!m || m.roles.cache.has(roleId) === on) return;
  await m.roles[on ? 'add' : 'remove'](roleId, `${BOT_NAME}: fila`).catch(() => {});
}

// ------------------------------------------------------------------ mensagem da fila
function queueMessage(guildId, q) {
  const { cfg } = q;
  const total = size(q);
  const vars = { fila: cfg.name, atual: q.players.length, total, faltam: Math.max(0, total - q.players.length), times: cfg.numTeams };
  const e = new EmbedBuilder().setColor(cfg.color).setTitle(truncate(G.fill(cfg.title, vars) || cfg.name, 256));
  const list = cfg.showPlayers ? q.players.map((p) => `${mention(p.id)}${cfg.showMmr && cfg.mmrOn ? ` (${S.peek(guildId, q, p.id).mmr})` : ''}${entryBet(q) && cfg.betShow ? ` · aposta **${p.bet || 0}**` : ''}`).join('\n') : '';
  let tour = '';
  if (cfg.tourOn && cfg.tourAuto) {
    const s = T.sizeNow(q);
    const need = T.minPlayers(cfg) - q.players.length;
    tour = need > 0 ? `Modalidades: ${cfg.tourSizes.map((x) => `${x}v${x}`).join(', ')}. Faltam **${need}** para abrir a contagem.` : `Modalidade agora: **${s}v${s}**${q.tourAt ? ` · começa ${ts(q.tourAt)}` : ''}`;
  }
  const desc = [cfg.locked ? '**Fila fechada.**' : '', G.fill(cfg.description, vars), tour, list].filter((x) => x.trim()).join('\n\n');
  if (desc) e.setDescription(truncate(desc, 4096));
  if (cfg.image) e.setImage(cfg.image);
  if (cfg.thumbnail) e.setThumbnail(cfg.thumbnail);
  if (cfg.footer.trim()) e.setFooter({ text: G.fill(cfg.footer, vars).slice(0, 2048) });
  const btn = (id, label, style, emoji) => {
    const b = new ButtonBuilder().setCustomId(id).setStyle(ButtonStyle[style]);
    if (label.trim()) b.setLabel(label.slice(0, 80));
    if (emoji) b.setEmoji(emoji);
    return b;
  };
  return {
    embeds: [e],
    components: [new ActionRowBuilder().addComponents(
      btn(`vq|j|${q.id}`, cfg.joinLabel, cfg.joinStyle, cfg.joinEmoji).setDisabled(cfg.locked),
      btn(`vq|l|${q.id}`, cfg.leaveLabel, cfg.leaveStyle, cfg.leaveEmoji))],
    allowedMentions: { parse: [] },
  };
}

// Muitas entradas seguidas viram uma edição só (o Discord limita edições).
const dirty = new Map();
function refresh(guild, q) {
  const k = `${guild.id}:${q.id}`;
  if (dirty.has(k)) return;
  dirty.set(k, setTimeout(() => { dirty.delete(k); postQueue(guild, q).catch((e) => console.error('[fila]', e.message)); }, 1200));
}
/** Cria ou atualiza a mensagem da fila. `fresh`: manda uma nova no fim do canal. */
async function postQueue(guild, q, { fresh = false } = {}) {
  if (!getQueue(guild.id, q.id)) return;
  const ch = await channel(guild, q.channelId);
  if (!ch?.send) return;
  const old = q.messageId ? await ch.messages.fetch(q.messageId).catch(() => null) : null;
  if (old && !fresh) { await old.edit(queueMessage(guild.id, q)); return; }
  const msg = await ch.send(queueMessage(guild.id, q));
  q.messageId = msg.id;
  save(guild.id);
  await old?.delete().catch(() => {});
}

// ------------------------------------------------------------------ criar e apagar filas
async function createQueue(guild, { channelId, name, teamSize, numTeams, copyFrom = null }) {
  const u = data(guild.id);
  if (u.queues.length >= MAX_QUEUES) throw new Error(`No máximo ${MAX_QUEUES} filas por servidor.`);
  const ch = guild.channels.cache.get(channelId);
  if (!ch || ![ChannelType.GuildText, ChannelType.GuildAnnouncement].includes(ch.type)) throw new Error('Escolha um canal de texto.');
  const src = copyFrom && getQueue(guild.id, copyFrom);
  const cfg = src ? structuredClone(src.cfg) : Q.defaults();
  const given = Object.fromEntries(Object.entries({ name, teamSize, numTeams }).filter(([, v]) => v !== undefined && v !== null && v !== ''));
  Q.update(cfg, given, guild, D.roleProblem);
  cfg.pingAt = src ? cfg.pingAt : Math.max(1, cfg.teamSize * cfg.numTeams - 2);
  const q = { id: `f${(u.queueSeq = (u.queueSeq || 0) + 1)}`, channelId, messageId: null, cfg, players: [], touchedAt: Date.now() };
  u.queues.push(q);
  save(guild.id);
  try {
    await postQueue(guild, q);
  } catch (e) {
    u.queues = u.queues.filter((x) => x !== q);
    save(guild.id);
    throw new Error(`Não consegui mandar a mensagem no canal: ${errMsg(e)}`);
  }
  return q;
}

async function deleteQueue(guild, id) {
  const u = data(guild.id);
  const q = getQueue(guild.id, id);
  if (!q) throw new Error('Fila não encontrada.');
  if (T.running(guild.id, id)) throw new Error('Há um torneio em andamento nesta fila. Cancele antes de apagar.');
  if (u.matches.some((m) => m.queueId === id)) throw new Error('Há partidas em andamento nesta fila. Encerre antes de apagar.');
  const ids = q.players.map((p) => p.id);
  u.queues = u.queues.filter((x) => x !== q);
  save(guild.id);
  const ch = await channel(guild, q.channelId);
  if (q.messageId) await ch?.messages?.fetch(q.messageId).then((m) => m.delete()).catch(() => {});
  for (const uid of ids) await giveRole(guild, uid, q.cfg.queueRoleId, false);
}

/** Mudou a configuração: atualiza a mensagem e começa a partida se já houver gente suficiente. */
async function configChanged(guild, q) {
  dropBroke(guild, q);
  q.tourAt = 0;
  T.schedule(q);
  save(guild.id);
  await postQueue(guild, q).catch((e) => console.error('[fila]', e.message));
  await S.refreshLeaderboard(guild, q).catch(() => {});
  await tryStart(guild, q);
}

// ------------------------------------------------------------------ entrar e sair
function banOf(guildId, userId) {
  const b = data(guildId).bans[userId];
  return b && (!b.until || b.until > Date.now()) ? b : null;
}

/** Motivo para não poder entrar, ou null. */
function whyNot(guild, q, member, { force = false } = {}) {
  const id = member.id;
  const { cfg } = q;
  if (!active(guild)) return 'As filas não estão ativas neste servidor.';
  if (member.user?.bot) return 'Bots não podem jogar.';
  if (q.players.some((p) => p.id === id)) return 'Você já está nesta fila.';
  if (matchOf(guild.id, id)) return 'Você está em uma partida. Termine antes de entrar.';
  if (cfg.tourOn && q.players.length >= size(q)) return 'O torneio já está cheio. Espere o próximo.';
  if (cfg.tourOn && T.running(guild.id, q.id)?.teams.some((t) => t.players.includes(id))) return 'Você está no torneio em andamento.';
  if (cfg.tourOn && cfg.tourEntry && (S.peek(guild.id, q, id).pts ?? cfg.pointsStart) < cfg.tourEntry) return `A inscrição custa ${cfg.tourEntry} pontos, e você não tem o suficiente.`;
  if (force) return null;
  if (lockdown.isActive(guild.id)) return 'O servidor está em modo de emergência.';
  if (cfg.locked) return 'A fila está fechada.';
  const ban = banOf(guild.id, id);
  if (ban) return `Você não pode entrar em filas${ban.until ? ` até <t:${Math.floor(ban.until / 1000)}:f>` : ''}. Motivo: ${ban.reason}`;
  const has = (r) => member.roles.cache.has(r);
  if (cfg.requiredRoleIds.length && !cfg.requiredRoleIds.some(has)) return `Você precisa de um destes cargos: ${cfg.requiredRoleIds.map((r) => `<@&${r}>`).join(', ')}`;
  if (cfg.bannedRoleIds.some(has)) return 'Um dos seus cargos não pode entrar nesta fila.';
  if (cfg.mmrGate) {
    const { mmr } = S.peek(guild.id, q, id);
    if (mmr < cfg.gateMin || mmr > cfg.gateMax) return `Esta fila é para MMR de ${cfg.gateMin} a ${cfg.gateMax}. O seu é ${mmr}.`;
  }
  if (!cfg.multiQueue && queues(guild.id).some((x) => x !== q && x.players.some((p) => p.id === id))) return 'Saia da outra fila primeiro.';
  return null;
}

async function join(guild, q, member, opts = {}) {
  const why = whyNot(guild, q, member, opts);
  if (why) throw new Error(why);
  const bet = entryBet(q) ? checkBet(guild.id, q, member.id, opts.bet ?? (opts.force ? q.cfg.betMin : undefined)) : undefined;
  q.players.push({ id: member.id, at: Date.now(), ...(bet !== undefined ? { bet } : {}) });
  q.touchedAt = Date.now();
  T.schedule(q);
  save(guild.id);
  refresh(guild, q);
  giveRole(guild, member.id, q.cfg.queueRoleId, true).catch(() => {});
  if (!(await tryStart(guild, q))) autoPing(guild, q).catch(() => {});
}

function leave(guild, q, userId) {
  if (!q.players.some((p) => p.id === userId)) return false;
  q.players = q.players.filter((p) => p.id !== userId);
  q.touchedAt = Date.now();
  T.schedule(q);
  save(guild.id);
  refresh(guild, q);
  giveRole(guild, userId, q.cfg.queueRoleId, false).catch(() => {});
  return true;
}
function clearQueue(guild, q) {
  for (const p of [...q.players]) leave(guild, q, p.id);
}

async function autoPing(guild, q) {
  const { cfg } = q;
  if (!cfg.pingRoleId || q.players.length !== cfg.pingAt || q.players.length >= size(q)) return;
  if (Date.now() - (q.pingedAt || 0) < cfg.pingCooldown * 1000) return;
  q.pingedAt = Date.now();
  save(guild.id);
  const ch = await channel(guild, q.channelId);
  const text = G.fill(cfg.pingText, { cargo: `<@&${cfg.pingRoleId}>`, fila: cfg.name, atual: q.players.length, total: size(q), faltam: size(q) - q.players.length });
  const msg = await ch?.send({ content: text.slice(0, 2000), allowedMentions: { roles: [cfg.pingRoleId] } }).catch(() => null);
  if (msg && cfg.pingDelete) setTimeout(() => msg.delete().catch(() => {}), cfg.pingDelete * 1000).unref?.();
}

/** Fila cheia: começa uma partida (ou mais, se sobrar gente). */
async function tryStart(guild, q) {
  let started = 0;
  if (q.cfg.tourOn) return active(guild) && !lockdown.isActive(guild.id) ? withLock(`${guild.id}:tour:${q.id}`, () => T.tryCreate(guild, q)) : 0;
  dropBroke(guild, q);
  while (active(guild) && !lockdown.isActive(guild.id) && q.players.length >= size(q)) {
    const ids = q.players.slice(0, size(q)).map((p) => p.id);
    await startMatch(guild, q, ids); // tira os jogadores da fila antes de qualquer espera
    started++;
  }
  return started;
}

async function forceStart(guild, q) {
  if (q.cfg.tourOn) {
    if (T.running(guild.id, q.id)) throw new Error('Já há um torneio em andamento nesta fila.');
    return withLock(`${guild.id}:tour:${q.id}`, () => T.create(guild, q, q.players.slice(0, size(q)).map((p) => p.id)));
  }
  dropBroke(guild, q);
  if (q.players.length < q.cfg.numTeams) throw new Error(`É preciso pelo menos ${q.cfg.numTeams} jogadores na fila.`);
  const ids = q.players.slice(0, size(q)).map((p) => p.id);
  return startMatch(guild, q, ids);
}

// ------------------------------------------------------------------ partida: começo
/** Cria a partida e tira os jogadores das filas, sem nenhuma espera no meio. */
function reserve(guild, q, ids, { fixedTeams = null, tour = null, bets = null } = {}) {
  const u = data(guild.id);
  const m = { n: ++u.seq, queueId: q.id, phase: 'setup', players: [...ids], teams: fixedTeams, captains: null, map: null, votes: {}, ready: [], channels: [], voice: [], textId: null, lobbyId: null, ctrlId: null, prevVoice: {}, deadline: 0, createdAt: Date.now(), busyUntil: 0, rounds: 0, mmrOn: true, fixed: Boolean(fixedTeams), tour, score: null, bets: tour || !entryBet(q) ? null : bets || Object.fromEntries(ids.map((id) => [id, q.players.find((p) => p.id === id)?.bet || 0])) };
  u.matches.push(m);
  const gone = [q];
  q.players = q.players.filter((p) => !ids.includes(p.id));
  if (q.cfg.leaveOthers || !q.cfg.multiQueue) for (const other of u.queues) if (other !== q && other.players.some((p) => ids.includes(p.id))) { other.players = other.players.filter((p) => !ids.includes(p.id)); gone.push(other); }
  q.touchedAt = Date.now();
  save(guild.id);
  for (const x of gone) refresh(guild, x);
  return m;
}
async function begin(guild, q, m) {
  await lockMatch(guild, m.n, () => setup(guild, q, m)).catch((e) => console.error(`[fila] partida ${m.n}:`, e.message));
  return m;
}
const startMatch = (guild, q, ids, opts) => begin(guild, q, reserve(guild, q, ids, opts));

const overwrites = (guild, q, ids, voice) => {
  if (!q.cfg.privateChannels) return undefined;
  const see = voice ? P.Connect | P.Speak | P.ViewChannel : P.ViewChannel | P.SendMessages | P.ReadMessageHistory;
  const hide = voice ? P.Connect : P.ViewChannel;
  return [
    { id: guild.id, type: 0, deny: hide, allow: 0n },
    { id: guild.client.user.id, type: 1, allow: see | P.ManageChannels | (voice ? P.MoveMembers : 0n), deny: 0n },
    ...q.cfg.staffRoleIds.filter((r) => guild.roles.cache.has(r)).map((r) => ({ id: r, type: 0, allow: see, deny: 0n })),
    ...ids.map((id) => ({ id, type: 1, allow: see, deny: 0n })),
  ];
};

async function makeChannel(guild, q, m, { name, voice, ids }) {
  const parent = q.cfg.categoryId && guild.channels.cache.get(q.cfg.categoryId) ? q.cfg.categoryId : null;
  const ch = await guild.channels.create({ name: truncate(name.trim() || 'partida', 100), type: voice ? ChannelType.GuildVoice : ChannelType.GuildText, parent, permissionOverwrites: overwrites(guild, q, ids, voice), reason: `${BOT_NAME}: partida ${m.n}` });
  m.channels.push(ch.id);
  D.rememberTemp(ch.id);
  save(guild.id);
  return ch;
}

async function setup(guild, q, m) {
  const { cfg } = q;
  const vars = { numero: m.n, fila: cfg.name };
  for (const id of m.players) { await giveRole(guild, id, cfg.queueRoleId, false); await giveRole(guild, id, cfg.gameRoleId, true); }
  try {
    if (cfg.createText) m.textId = (await makeChannel(guild, q, m, { name: G.fill(cfg.textName, vars), voice: false, ids: m.players })).id;
  } catch (e) {
    console.error(`[fila] ${guild.name}: não criei o canal da partida ${m.n}: ${errMsg(e)}`);
  }
  if (!m.textId) m.textId = q.channelId; // sem canal próprio, a partida acontece no canal da fila
  save(guild.id);
  await send(guild, m, { content: truncate(`${m.players.map(mention).join(' ')}\n${m.tour ? `**${m.tour.title}**: ${m.tour.names.join(' x ')}` : G.fill(cfg.txtStart, vars)}`, 2000), allowedMentions: { users: m.players.slice(0, 100) } });
  if (cfg.dmOnStart) for (const id of m.players) guild.client.users.fetch(id).then((x) => x.send(`${G.fill(cfg.txtStart, vars)} **${guild.name}** <#${m.textId}>`)).catch(() => {});
  if (cfg.readyMode === 'off' || (m.fixed && !m.tour)) return goTeams(guild, q, m);
  return goReady(guild, q, m);
}

async function send(guild, m, payload) {
  const ch = await channel(guild, m.textId);
  return ch?.send({ allowedMentions: { parse: [] }, ...payload }).catch((e) => { console.error(`[fila] partida ${m.n}: ${errMsg(e)}`); return null; });
}
/** Mensagem de controle da fase: a anterior perde os botões. */
async function control(guild, m, payload, { edit = false } = {}) {
  const ch = await channel(guild, m.textId);
  const old = m.ctrlId ? await ch?.messages?.fetch(m.ctrlId).catch(() => null) : null;
  if (edit && old) { await old.edit({ allowedMentions: { parse: [] }, ...payload }).catch(() => {}); return; }
  await old?.edit({ components: [] }).catch(() => {});
  const msg = await send(guild, m, payload);
  m.ctrlId = msg?.id || null;
  save(guild.id);
}
const embed = (q, title, desc) => { const e = new EmbedBuilder().setColor(q.cfg.color).setTitle(truncate(title, 256)); if (desc) e.setDescription(truncate(desc, 4096)); return e; };
const rows = (buttons) => { const out = []; for (let i = 0; i < buttons.length && out.length < 5; i += 5) out.push(new ActionRowBuilder().addComponents(buttons.slice(i, i + 5))); return out; };
const button = (m, act, arg, label, style = 'Secondary') => new ButtonBuilder().setCustomId(`vq|m|${m.n}|${act}|${arg}`).setLabel(truncate(String(label), 80)).setStyle(ButtonStyle[style]);

function phase(guild, m, name, seconds) {
  m.phase = name;
  m.votes = {};
  m.deadline = seconds ? Date.now() + seconds * 1000 : 0;
  save(guild.id);
}

// ------------------------------------------------------------------ confirmação
async function goReady(guild, q, m) {
  const { cfg } = q;
  phase(guild, m, 'ready', cfg.readySeconds);
  if (cfg.readyMode === 'voice') {
    const fixed = cfg.lobbyVoiceId && guild.channels.cache.get(cfg.lobbyVoiceId);
    if (fixed) m.lobbyId = fixed.id;
    else m.lobbyId ??= await makeChannel(guild, q, m, { name: `${cfg.name} #${m.n}`, voice: true, ids: m.players }).then((c) => c.id, () => null);
    if (!m.lobbyId) m.readyByButton = true; // sem permissão para criar o canal: confirma por botão
    else for (const id of m.players) if (guild.voiceStates?.cache?.get(id)?.channelId === m.lobbyId && !m.ready.includes(id)) m.ready.push(id);
  }
  save(guild.id);
  await control(guild, m, readyView(q, m));
  return checkReady(guild, q, m);
}
const byButton = (q, m) => q.cfg.readyMode === 'button' || m.readyByButton;
function readyView(q, m) {
  const vars = { canal: m.lobbyId ? `<#${m.lobbyId}>` : '', prazo: ts(m.deadline) };
  const text = G.fill(byButton(q, m) ? q.cfg.txtReadyButton : q.cfg.txtReadyVoice, vars);
  const lines = m.players.map((id) => `${m.ready.includes(id) ? '✅' : '⬜'} ${mention(id)}`).join('\n');
  return { embeds: [embed(q, `Confirmação (${m.ready.length}/${m.players.length})`, `${text}\n\n${lines}`)], components: byButton(q, m) ? rows([button(m, 'ready', '', 'Estou pronto', 'Success')]) : [] };
}
async function markReady(guild, q, m, userId) {
  if (m.phase !== 'ready' || !m.players.includes(userId) || m.ready.includes(userId)) return;
  m.ready.push(userId);
  save(guild.id);
  await control(guild, m, readyView(q, m), { edit: true });
  await checkReady(guild, q, m);
}
async function checkReady(guild, q, m) {
  if (m.phase === 'ready' && m.players.every((id) => m.ready.includes(id))) await goTeams(guild, q, m);
}

/** Acabou o tempo: substitui quem faltou ou cancela e devolve quem confirmou para a frente da fila. */
async function readyTimeout(guild, q, m) {
  const { cfg } = q;
  const missing = m.players.filter((id) => !m.ready.includes(id));
  if (!missing.length) return goTeams(guild, q, m);
  if (m.tour) {
    // torneio: o time em que ninguém apareceu perde; se faltou só parte, joga com quem está
    const empty = m.teams.map((t) => t.every((id) => missing.includes(id)));
    if (!empty.includes(true)) return goTeams(guild, q, m);
    const winner = empty.every(Boolean) ? 0 : empty.indexOf(false); // ninguém veio: passa o melhor colocado
    return finish(guild, q, m, { winner, note: 'Vitória por ausência do adversário.', walkover: true });
  }
  for (const id of missing) {
    await giveRole(guild, id, cfg.gameRoleId, false);
    if (cfg.dodgeSeconds) {
      data(guild.id).bans[id] = { until: Date.now() + cfg.dodgeSeconds * 1000, reason: 'não confirmou a partida', auto: true };
      if (cfg.dodgeMmr && cfg.mmrOn) { const s = S.peek(guild.id, q, id); S.setPlayer(guild.id, q, id, { mmr: s.mmr - cfg.dodgeMmr }); }
    }
  }
  const target = G.avg(missing.map((id) => S.peek(guild.id, q, id).mmr));
  const pool = [...q.players].sort((a, b) => Math.abs(S.peek(guild.id, q, a.id).mmr - target) - Math.abs(S.peek(guild.id, q, b.id).mmr - target));
  if (cfg.replaceMissing && pool.length >= missing.length && m.rounds < 5) {
    const subs = pool.slice(0, missing.length).map((p) => p.id);
    if (m.bets) { for (const id of missing) delete m.bets[id]; for (const id of subs) m.bets[id] = q.players.find((p) => p.id === id)?.bet || 0; }
    q.players = q.players.filter((p) => !subs.includes(p.id));
    m.players = [...m.players.filter((id) => !missing.includes(id)), ...subs];
    m.rounds++;
    save(guild.id);
    refresh(guild, q);
    await swapAccess(guild, q, m, missing, subs);
    for (const id of subs) { await giveRole(guild, id, cfg.queueRoleId, false); await giveRole(guild, id, cfg.gameRoleId, true); }
    await send(guild, m, { content: truncate(`${missing.map(mention).join(', ')} não confirmou. Entra: ${subs.map(mention).join(', ')}`, 2000), allowedMentions: { users: subs } });
    return goReady(guild, q, m);
  }
  const back = m.players.filter((id) => m.ready.includes(id));
  q.players = [...back.map((id) => ({ id, at: Date.now(), ...(m.bets ? { bet: m.bets[id] } : {}) })), ...q.players.filter((p) => !back.includes(p.id))];
  q.touchedAt = Date.now();
  save(guild.id);
  for (const id of back) giveRole(guild, id, cfg.queueRoleId, true).catch(() => {});
  await close(guild, q, m, 'cancel', { note: 'Faltou gente para confirmar. Quem confirmou voltou para a frente da fila.', silent: true });
  refresh(guild, q);
  return tryStart(guild, q);
}

async function swapAccess(guild, q, m, out, inn) {
  if (!q.cfg.privateChannels) return;
  for (const id of m.channels) {
    const ch = guild.channels.cache.get(id);
    if (!ch) continue;
    const team = m.voice.indexOf(id);
    const allowed = team < 0 ? inn : inn.filter((x) => m.teams?.[team]?.includes(x));
    for (const x of out) await ch.permissionOverwrites?.delete(x).catch(() => {});
    for (const x of allowed) await ch.permissionOverwrites?.edit(x, ch.type === ChannelType.GuildVoice ? { Connect: true, Speak: true, ViewChannel: true } : { ViewChannel: true, SendMessages: true, ReadMessageHistory: true }).catch(() => {});
  }
}

// ------------------------------------------------------------------ times
const rated = (guild, q, m) => m.players.map((id) => ({ id, mmr: S.peek(guild.id, q, id).mmr }));
const MODE_NAMES = Object.fromEntries(Q.BY_KEY.get('teamModes').choices.map((c) => [c.value, c.name]));

async function goTeams(guild, q, m) {
  if (m.teams) return goMap(guild, q, m);
  const perTeam = G.capacities(m.players.length, q.cfg.numTeams);
  if (Math.max(...perTeam) === 1) { m.teams = G.randomTeams(rated(guild, q, m), q.cfg.numTeams); return goMap(guild, q, m); }
  m.modes = q.cfg.teamModes;
  if (m.modes.length === 1) return runMode(guild, q, m, m.modes[0]);
  phase(guild, m, 'teams', q.cfg.voteSeconds);
  return control(guild, m, voteView(q, m));
}
function voteView(q, m) {
  const count = (o) => Object.values(m.votes).filter((v) => v === o).length;
  return { embeds: [embed(q, q.cfg.txtTeams || 'Times', `Votação termina ${ts(m.deadline)}`)], components: rows(m.modes.map((o) => button(m, 'mode', o, `${MODE_NAMES[o]} (${count(o)})`, 'Primary'))) };
}

async function runMode(guild, q, m, mode) {
  m.mode = mode;
  const list = rated(guild, q, m);
  if (mode === 'captains') return goDraft(guild, q, m);
  if (mode === 'choose') return goChoose(guild, q, m);
  m.teams = mode === 'balanced' ? G.balancedTeams(list, q.cfg.numTeams) : mode === 'unfair' ? G.unfairTeams(list, q.cfg.numTeams) : G.randomTeams(list, q.cfg.numTeams);
  if (mode === 'random' && q.cfg.reshuffle && !m.reshuffled) return goReshuffle(guild, q, m);
  return goMap(guild, q, m);
}

const teamsText = (guild, q, m) => m.teams.map((t, i) => `**${teamName(q, i, m)}**${q.cfg.mmrOn && t.length ? ` · média ${Math.round(G.avg(t.map((id) => S.peek(guild.id, q, id).mmr)))}` : ''}\n${t.map(mention).join('\n') || '—'}`).join('\n\n');

async function goReshuffle(guild, q, m) {
  phase(guild, m, 'reshuffle', q.cfg.voteSeconds);
  return control(guild, m, reshuffleView(guild, q, m));
}
function reshuffleView(guild, q, m) {
  const c = (v) => Object.values(m.votes).filter((x) => x === v).length;
  return { embeds: [embed(q, 'Sortear os times de novo?', `${teamsText(guild, q, m)}\n\nVotação termina ${ts(m.deadline)}`)], components: rows([button(m, 'again', 'y', `Sim (${c('y')})`, 'Success'), button(m, 'again', 'n', `Não (${c('n')})`, 'Danger')]) };
}

// capitães
function pickCaptains(guild, q, m) {
  const { cfg } = q;
  const has = (id, r) => r && guild.members.cache.get(id)?.roles?.cache?.has(r);
  let pool = m.players.filter((id) => !has(id, cfg.noCaptainRoleId));
  if (pool.length < cfg.numTeams) pool = [...m.players];
  const mmr = (id) => S.peek(guild.id, q, id).mmr;
  if (cfg.captainMode === 'mmr') pool.sort((a, b) => mmr(b) - mmr(a));
  else if (cfg.captainMode === 'games') pool.sort((a, b) => S.games(S.peek(guild.id, q, b)) - S.games(S.peek(guild.id, q, a)));
  else if (cfg.captainMode === 'random') pool = G.shuffle(pool);
  pool = [...pool.filter((id) => has(id, cfg.captainRoleId)), ...pool.filter((id) => !has(id, cfg.captainRoleId))];
  return pool.slice(0, cfg.numTeams);
}
async function goDraft(guild, q, m) {
  const caps = pickCaptains(guild, q, m);
  m.captains = caps;
  m.teams = caps.map((id) => [id]);
  m.captainName = caps.map((id) => { const x = guild.members.cache.get(id); return `Time ${truncate(x?.displayName || x?.user?.username || '', 20)}`; });
  const mmr = caps.map((id) => S.peek(guild.id, q, id).mmr);
  const first = q.cfg.firstPick === 'random' ? Math.floor(Math.random() * caps.length) : mmr.indexOf(q.cfg.firstPick === 'low' ? Math.min(...mmr) : Math.max(...mmr));
  m.order = G.draftOrder(q.cfg.draftType, q.cfg.numTeams, G.capacities(m.players.length, q.cfg.numTeams), { custom: q.cfg.draftCustom, first });
  m.turn = 0;
  return nextPick(guild, q, m);
}
const unpicked = (m) => m.players.filter((id) => !m.teams.flat().includes(id));
async function nextPick(guild, q, m) {
  const left = unpicked(m);
  if (left.length === 1 && m.turn < m.order.length) { m.teams[m.order[m.turn++]].push(left[0]); }
  if (!unpicked(m).length || m.turn >= m.order.length) return goMap(guild, q, m);
  phase(guild, m, 'draft', q.cfg.pickSeconds);
  const cap = m.captains[m.order[m.turn]];
  const opts = unpicked(m).slice(0, 25).map((id) => { const x = guild.members.cache.get(id); return { label: truncate(x?.displayName || id, 80), value: id, ...(q.cfg.mmrOn ? { description: `MMR ${S.peek(guild.id, q, id).mmr}` } : {}) }; });
  return control(guild, m, {
    content: G.fill(q.cfg.txtPick, { capitao: mention(cap) }).slice(0, 2000) || null,
    embeds: [embed(q, 'Escolha dos times', `${teamsText(guild, q, m)}\n\nEscolha até ${ts(m.deadline)}`)],
    components: [new ActionRowBuilder().addComponents(new StringSelectMenuBuilder().setCustomId(`vq|m|${m.n}|pick|`).setPlaceholder('Escolha um jogador').addOptions(opts))],
    allowedMentions: { users: [cap] },
  });
}
async function doPick(guild, q, m, id) {
  if (!unpicked(m).includes(id)) return;
  m.teams[m.order[m.turn++]].push(id);
  save(guild.id);
  return nextPick(guild, q, m);
}

// cada um escolhe
async function goChoose(guild, q, m) {
  m.teams = Array.from({ length: q.cfg.numTeams }, () => []);
  phase(guild, m, 'choose', q.cfg.voteSeconds);
  return control(guild, m, chooseView(guild, q, m));
}
function chooseView(guild, q, m) {
  const caps = G.capacities(m.players.length, q.cfg.numTeams);
  return { embeds: [embed(q, 'Escolha o seu time', `${teamsText(guild, q, m)}\n\nTermina ${ts(m.deadline)}. Quem não escolher é sorteado.`)], components: rows(m.teams.map((t, i) => button(m, 'team', i, `${teamName(q, i, m)} (${t.length}/${caps[i]})`, 'Primary').setDisabled(t.length >= caps[i]))) };
}
async function endChoose(guild, q, m) {
  const caps = G.capacities(m.players.length, q.cfg.numTeams);
  for (const id of G.shuffle(unpicked(m))) m.teams[m.teams.findIndex((t, i) => t.length < caps[i])].push(id);
  return goMap(guild, q, m);
}

// ------------------------------------------------------------------ mapas
async function goMap(guild, q, m) {
  if (m.map || !q.cfg.maps.length) return goPlay(guild, q, m);
  m.mapPool ??= Q.mapsOf(q.cfg).map((x) => x.name);
  if (q.cfg.mapBans && !m.bansDone && m.mapPool.length > m.teams.length) {
    m.banTurn ??= 0;
    if (m.banTurn < m.teams.length) {
      phase(guild, m, 'bans', q.cfg.pickSeconds);
      const who = m.captains?.[m.banTurn] || m.teams[m.banTurn][0];
      return control(guild, m, {
        content: `${mention(who)}, escolha um mapa para banir.`,
        embeds: [embed(q, `Banimento · ${teamName(q, m.banTurn, m)}`, `${m.mapPool.join('\n')}\n\nAté ${ts(m.deadline)}`)],
        components: [new ActionRowBuilder().addComponents(new StringSelectMenuBuilder().setCustomId(`vq|m|${m.n}|ban|`).setPlaceholder('Banir mapa').addOptions(m.mapPool.slice(0, 25).map((x) => ({ label: truncate(x, 80), value: x }))))],
        allowedMentions: { users: [who] },
      });
    }
    m.bansDone = true;
  }
  if (q.cfg.mapMode === 'random') m.map = G.shuffle(m.mapPool)[0];
  else if (q.cfg.mapMode === 'least') m.map = G.leastPlayed(m.mapPool, data(guild.id).history.filter((h) => h.queueId === q.id));
  else if (m.mapPool.length === 1) [m.map] = m.mapPool;
  if (m.map) return goPlay(guild, q, m);
  m.mapVote = G.shuffle(m.mapPool).slice(0, q.cfg.mapOptions);
  phase(guild, m, 'map', q.cfg.voteSeconds);
  return control(guild, m, mapView(q, m));
}
function mapView(q, m) {
  const c = (o) => Object.values(m.votes).filter((v) => v === o).length;
  return { embeds: [embed(q, q.cfg.txtMap || 'Mapa', `Votação termina ${ts(m.deadline)}`)], components: rows(m.mapVote.map((name, i) => button(m, 'map', i, `${name} (${c(name)})`, 'Primary'))) };
}

// ------------------------------------------------------------------ aposta de pontos
const stakes = (guild, q, m) => Object.fromEntries(m.players.map((id) => [id, S.stakeOf(q, S.peek(guild.id, q, id))]));
const unit = (q) => (q.cfg.betSource === 'mmr' ? 'MMR' : 'pontos');
/** Valores possíveis para esta partida, do menor para o maior. */
function betChoices(guild, q, m) {
  const have = stakes(guild, q, m);
  const poorest = Math.min(...m.teams.map((t) => G.teamPoints(t, have)));
  const list = q.cfg.betMode === 'vote'
    ? q.cfg.betOptions.map((x) => G.betAmount(m.teams, have, q.cfg, x.endsWith('%') ? Math.floor((poorest * parseInt(x, 10)) / 100) : parseInt(x, 10)))
    : [G.betAmount(m.teams, have, q.cfg)];
  return [...new Set(list.filter((n) => n > 0))].sort((a, b) => a - b);
}
async function goBet(guild, q, m) {
  m.betDone = true;
  if (q.cfg.betSource === 'mmr' && !q.cfg.mmrOn) return goPlay(guild, q, m);
  if (q.cfg.betMode === 'entry') return goPlay(guild, q, m); // já apostaram na entrada
  m.betOptions = betChoices(guild, q, m);
  if (!m.betOptions.length) {
    await send(guild, m, { content: 'Um dos times não tem pontos suficientes. A partida não vale aposta.' });
    return goPlay(guild, q, m);
  }
  if (q.cfg.betMode !== 'vote' && !q.cfg.betAccept) { [m.bet] = m.betOptions; return goPlay(guild, q, m); }
  phase(guild, m, 'bet', q.cfg.betSeconds);
  return control(guild, m, betView(guild, q, m));
}
const teamVotes = (m, v) => m.teams.map((t) => t.filter((id) => m.votes[id] === v).length);
/** Todos os times, por maioria, escolheram o mesmo valor? */
const betAgreed = (m, v) => teamVotes(m, v).every((n, i) => n > m.teams[i].length / 2);
function betView(guild, q, m) {
  const have = stakes(guild, q, m);
  const lines = m.teams.map((t, i) => `**${teamName(q, i, m)}**: ${G.teamPoints(t, have)} ${unit(q)}`).join('\n');
  const label = (v) => (q.cfg.betMode === 'vote' ? `${v} ${unit(q)}` : `Aceitar: ${v} ${unit(q)}`);
  return {
    embeds: [embed(q, q.cfg.txtBet || 'Aposta', `${lines}\n\nCada time coloca o valor escolhido. Quem vence fica com tudo. Os dois times precisam concordar, pela maioria de cada um.\nTermina ${ts(m.deadline)}. Sem acordo, joga sem aposta.`)],
    components: rows([...m.betOptions.map((v) => button(m, 'bet', v, `${label(v)} (${teamVotes(m, v).join(' x ')})`, 'Primary')), button(m, 'bet', 0, `Sem aposta (${teamVotes(m, 0).join(' x ')})`, 'Danger')]),
  };
}
/** Fim da escolha: o maior valor aceito por todos os times, ou nada. */
function endBet(guild, q, m) {
  m.bet = [...m.betOptions].reverse().find((v) => betAgreed(m, v)) || 0;
  return goPlay(guild, q, m);
}

// ------------------------------------------------------------------ jogo
async function goPlay(guild, q, m) {
  const { cfg } = q;
  if (cfg.betOn && !m.betDone && !m.tour) return goBet(guild, q, m);
  phase(guild, m, 'play', cfg.maxMinutes * 60);
  m.host ??= m.captains?.[0] || m.players[Math.floor(Math.random() * m.players.length)];
  m.password ??= String(Math.floor(1000 + Math.random() * 9000));
  if (cfg.createVoice) {
    for (let i = 0; i < m.teams.length; i++) {
      if (m.voice[i]) continue;
      const name = G.fill(cfg.voiceName, { time: teamName(q, i, m), numero: m.n, fila: cfg.name });
      m.voice[i] = await makeChannel(guild, q, m, { name, voice: true, ids: m.teams[i] }).then((c) => c.id, (e) => { console.error(`[fila] ${guild.name}: ${errMsg(e)}`); return null; });
    }
    save(guild.id);
    if (cfg.movePlayers) {
      for (let i = 0; i < m.teams.length; i++) for (const id of m.voice[i] ? m.teams[i] : []) {
        const vs = guild.voiceStates?.cache?.get(id);
        if (!vs?.channelId) continue;
        if (vs.channelId !== m.lobbyId || cfg.lobbyVoiceId) m.prevVoice[id] ??= vs.channelId;
        await vs.setChannel(m.voice[i], `${BOT_NAME}: partida ${m.n}`).catch(() => {});
      }
      save(guild.id);
    }
  }
  const map = m.map && Q.mapsOf(cfg).find((x) => x.name === m.map);
  const games = seriesOf(q, m);
  const e = embed(q, `${m.tour ? `${m.tour.title} · ` : ''}Partida ${m.n}${games > 1 ? ` · jogo ${(m.score ? G.sum(m.score) : 0) + 1} (${(m.score || m.teams.map(() => 0)).join(' - ')})` : ''}${m.map ? ` · ${m.map}` : ''}`, `${G.fill(cfg.txtPlay, { mapa: m.map || '' })}\n\n${teamsText(guild, q, m)}`);
  if (m.bets) {
    const totals = G.entryTotals(m.teams, m.bets, stakes(guild, q, m));
    const low = Math.min(...totals);
    e.addFields({ name: 'Apostas', value: truncate(`${m.teams.map((t, i) => `**${teamName(q, i, m)}** (${totals[i]}): ${t.map((id) => `${mention(id)} ${m.bets[id] || 0}`).join(', ')}`).join('\n')}${cfg.betMatch ? `\nValendo **${low}** ${unit(q)} por time.` : ''}`, 1024) });
  }
  if (m.bet) e.addFields({ name: 'Valendo', value: `${m.bet} ${unit(q)} por time` });
  if (map?.image) e.setThumbnail(map.image);
  if (cfg.details.trim()) e.addFields({ name: 'Detalhes', value: truncate(G.fill(cfg.details, { numero: m.n, mapa: m.map || '—', host: mention(m.host), senha: m.password, time_aleatorio: teamName(q, Math.floor(Math.random() * m.teams.length), m), times: m.teams.map((t, i) => teamName(q, i, m)).join(' x ') }), 1024) });
  const buttons = cfg.reportMode === 'staff' ? [] : [
    ...m.teams.map((t, i) => button(m, 'win', i, `Vitória: ${teamName(q, i, m)}`, 'Primary')),
    ...(cfg.allowTie && !m.tour && games === 1 ? [button(m, 'win', 'tie', 'Empate')] : []),
    ...(cfg.allowCancel && !m.tour ? [button(m, 'win', 'cancel', 'Cancelar partida', 'Danger')] : []),
  ];
  const staff = cfg.reportMode === 'staff' ? [...m.teams.map((t, i) => button(m, 'win', i, `Vitória: ${teamName(q, i, m)} (equipe)`)), ...(m.tour || games > 1 ? [] : [button(m, 'win', 'tie', 'Empate (equipe)')]), button(m, 'win', 'cancel', 'Cancelar (equipe)', 'Danger')] : [];
  await control(guild, m, { embeds: [e], components: rows([...buttons, ...staff]) });
}

/** Quantos jogos tem a série desta partida (o torneio manda, se for mais de um). */
const seriesOf = (q, m) => (m.tour?.bestOf > 1 ? m.tour.bestOf : q.cfg.bestOf);

const voters = (q, m) => (q.cfg.reportMode === 'captains' ? m.captains || m.teams.map((t) => t[0]) : m.players);
async function voteWin(guild, q, m, member, value) {
  const staff = isStaff(member, q);
  const mine = voters(q, m).includes(member.id) && q.cfg.reportMode !== 'staff';
  if (!staff && !mine) throw new Error(q.cfg.reportMode === 'staff' ? 'Só a equipe pode decidir.' : q.cfg.reportMode === 'captains' ? 'Só os capitães votam.' : 'Só quem está na partida vota.');
  // a equipe que também joga vota como jogador; para decidir sozinha, usa /match
  if (staff && !mine) { await close(guild, q, m, value, { by: member.id }); return `Resultado decidido.`; }
  m.votes[member.id] = value;
  save(guild.id);
  const need = G.votesNeeded(voters(q, m).length, q.cfg.winPercent);
  const got = Object.values(m.votes).filter((v) => v === value).length;
  if (got >= need) { await close(guild, q, m, value); return 'Resultado registrado.'; }
  return `Voto registrado: ${got} de ${need}.`;
}
function playTimeout(guild, q, m) {
  if (m.tour && !Object.values(m.votes).some((v) => typeof v === 'number')) {
    // torneio não empata: espera a equipe
    m.deadline = Date.now() + 30 * 60_000;
    save(guild.id);
    return send(guild, m, { content: 'O tempo acabou sem votos. A equipe precisa decidir o vencedor.' });
  }
  const vals = Object.values(m.votes).filter((v) => v !== 'cancel');
  if (!vals.length) return close(guild, q, m, 'tie', { note: 'O tempo acabou sem votos.' });
  const count = new Map();
  for (const v of vals) count.set(v, (count.get(v) || 0) + 1);
  const best = Math.max(...count.values());
  const lead = [...m.teams.keys(), ...(m.tour ? [] : ['tie'])].find((v) => count.get(v) === best); // empate nos votos: o primeiro time da lista
  return close(guild, q, m, lead, { note: 'O tempo acabou. Valeu o mais votado.' });
}

// ------------------------------------------------------------------ fim
async function close(guild, q, m, winner, { by = null, note = '', silent = false } = {}) {
  if (['mvp', 'done'].includes(m.phase)) return;
  const games = seriesOf(q, m);
  if (typeof winner === 'number' && games > 1 && m.phase === 'play' && !by) {
    m.score ??= m.teams.map(() => 0);
    m.score[winner]++;
    save(guild.id);
    if (m.score[winner] <= Math.floor(games / 2)) {
      // a série continua: novo mapa e novo voto
      await send(guild, m, { content: `${teamName(q, winner, m)} venceu o jogo ${G.sum(m.score)}. Placar: **${m.score.join(' - ')}**` });
      Object.assign(m, { map: null, mapPool: null, bansDone: false, banTurn: 0, votes: {}, phase: 'next' });
      return goMap(guild, q, m);
    }
  }
  if (q.cfg.mvp && winner !== 'cancel' && m.teams && m.phase === 'play') {
    m.result = { winner, by, note };
    phase(guild, m, 'mvp', q.cfg.mvpSeconds);
    return control(guild, m, {
      embeds: [embed(q, 'Quem foi o melhor da partida?', `Votação termina ${ts(m.deadline)}`)],
      components: [new ActionRowBuilder().addComponents(new StringSelectMenuBuilder().setCustomId(`vq|m|${m.n}|mvp|`).setPlaceholder('Vote no MVP')
        .addOptions(m.players.slice(0, 25).map((id) => ({ label: truncate(guild.members.cache.get(id)?.displayName || id, 80), value: id }))))],
    });
  }
  return finish(guild, q, m, { winner, by, note, silent });
}
function endMvp(guild, q, m) {
  const any = Object.keys(m.votes).length > 0;
  return finish(guild, q, m, { ...m.result, mvp: any ? G.topVote(m.votes, m.players) : null });
}

async function finish(guild, q, m, { winner, by = null, note = '', mvp = null, silent = false, walkover = false }) {
  if (m.phase === 'done') return;
  m.phase = 'done';
  const u = data(guild.id);
  u.matches = u.matches.filter((x) => x !== m);
  const rec = { n: m.n, queueId: q.id, queueName: q.cfg.name, bucket: S.bucketName(q), teams: m.teams || [m.players], teamNames: (m.teams || []).map((t, i) => teamName(q, i, m)), captains: m.captains, map: m.map, winner, mvp, by, startedAt: m.createdAt, endedAt: Date.now(), changes: {}, mmrOn: m.mmrOn, bet: m.bets && m.teams ? Math.min(...G.entryTotals(m.teams, m.bets, stakes(guild, q, m))) : m.bet || 0, bets: m.bets || null, betMatch: q.cfg.betMatch, score: m.score, tour: m.tour?.id || null };
  const counts = winner !== 'cancel' && m.teams;
  if (walkover) rec.mmrOn = false; // ausência não mexe no MMR
  if (counts) S.applyResult(guild.id, q, rec);
  const tour = m.tour ? T.applyResult(guild.id, m.tour, winner, m.score) : null;
  if (counts || m.teams) S.record(guild.id, rec);
  for (const id of m.channels) { D.rememberTemp(id); u.cleanup.push({ id, at: Date.now() + q.cfg.deleteSeconds * 1000, back: q.cfg.returnPlayers ? m.prevVoice : {} }); }
  save(guild.id);

  const title = winner === 'cancel' ? G.fill(q.cfg.txtCancel, { numero: m.n }) : winner === 'tie' ? G.fill(q.cfg.txtTie, { numero: m.n }) : G.fill(q.cfg.txtWin, { time: teamName(q, winner, m), numero: m.n });
  const e = resultEmbed(guild, q, rec, title, note);
  const own = m.textId !== q.channelId;
  await control(guild, m, { embeds: [e], components: [] });
  if (own && q.cfg.deleteSeconds) await send(guild, m, { content: `Este canal será apagado ${ts(Date.now() + q.cfg.deleteSeconds * 1000)}.` });
  if (counts && q.cfg.resultsChannelId) {
    const ch = await channel(guild, q.cfg.resultsChannelId);
    const again = q.cfg.rematch && !m.tour ? rows([new ButtonBuilder().setCustomId(`vq|again|${m.n}`).setLabel('Revanche').setStyle(ButtonStyle.Secondary)]) : [];
    const msg = await ch?.send({ embeds: [e], components: again, allowedMentions: { parse: [] } }).catch(() => null);
    if (msg) { rec.resultMsg = msg.id; rec.resultIn = ch.id; save(guild.id); }
  }
  for (const id of m.players) await giveRole(guild, id, q.cfg.gameRoleId, false);
  if (counts) {
    await S.syncPlayers(guild, q, rec.teams.flat()).catch((x) => console.error('[fila] cargos:', x.message));
    await S.refreshLeaderboard(guild, q).catch(() => {});
  }
  if (!silent) refresh(guild, q);
  if (tour) await T.afterResult(guild, q, tour);
}

function resultEmbed(guild, q, rec, title, note = '') {
  const e = embed(q, title, [note, rec.score ? `Placar: **${rec.score.join(' - ')}**` : '', rec.map ? `Mapa: **${rec.map}**` : '', rec.mvp ? `MVP: ${mention(rec.mvp)}` : '', rec.bet ? `Aposta: **${rec.bet}** ${unit(q)} por time` : '', rec.by ? `Decidido por ${mention(rec.by)}` : ''].filter(Boolean).join('\n') || null);
  rec.teams.slice(0, 8).forEach((t, i) => e.addFields({
    name: truncate(`${rec.winner === i ? '🏆 ' : ''}${rec.teamNames[i] || `Time ${i + 1}`}`, 256), inline: true,
    value: truncate(t.map((id) => { const d = rec.changes[id]; return `${mention(id)}${q.cfg.mmrOn && d !== undefined ? ` ${d >= 0 ? '+' : ''}${d}` : ''}${rec.pts?.[id] ? ` (${rec.pts[id] > 0 ? '+' : ''}${rec.pts[id]} pts)` : ''}`; }).join('\n') || '—', 1024),
  }));
  return e.setFooter({ text: `${q.cfg.name} · partida ${rec.n}` });
}

/** Corrige um resultado e atualiza cargos, ranking e a mensagem publicada. */
async function correctResult(guild, n, change) {
  const rec = S.correct(guild.id, n, change);
  const q = getQueue(guild.id, rec.queueId);
  const title = rec.winner === 'cancel' ? G.fill(q.cfg.txtCancel, { numero: n }) : rec.winner === 'tie' ? G.fill(q.cfg.txtTie, { numero: n }) : G.fill(q.cfg.txtWin, { time: rec.teamNames[rec.winner] || `Time ${rec.winner + 1}`, numero: n });
  const ch = await channel(guild, rec.resultIn);
  const msg = rec.resultMsg ? await ch?.messages?.fetch(rec.resultMsg).catch(() => null) : null;
  await msg?.edit({ embeds: [resultEmbed(guild, q, rec, title, 'Resultado corrigido pela equipe.')] }).catch(() => {});
  const ids = change.recalc ? Object.keys(S.bucket(guild.id, q)) : [...rec.teams.flat(), ...(change.replace ? [change.replace.out] : [])];
  await S.syncPlayers(guild, q, ids).catch(() => {});
  await S.refreshLeaderboard(guild, q).catch(() => {});
  return rec;
}

// ------------------------------------------------------------------ ações da equipe
async function setWinner(guild, n, winner, byId) {
  const m = getMatch(guild.id, n);
  if (!m) return correctResult(guild, n, { winner });
  if (winner !== 'cancel' && !m.teams) throw new Error('Os times ainda não foram montados. Só dá para cancelar.');
  if (winner !== 'cancel' && winner !== 'tie' && !m.teams[winner]) throw new Error('Time inválido.');
  return lockMatch(guild, n, (x, q) => finish(guild, q, x, { winner, by: byId, mvp: null }));
}

async function substitute(guild, n, out, inn) {
  const m = getMatch(guild.id, n);
  if (!m) throw new Error('Partida não encontrada ou já encerrada.');
  return lockMatch(guild, n, async (x, q) => {
    if (!x.players.includes(out)) throw new Error('Quem sai não está na partida.');
    if (matchOf(guild.id, inn)) throw new Error('Quem entra já está em uma partida.');
    const member = await guild.members.fetch(inn).catch(() => null);
    if (!member || member.user.bot) throw new Error('Quem entra precisa ser um membro do servidor.');
    for (const other of queues(guild.id)) leave(guild, other, inn);
    const swap = (list) => list?.map((id) => (id === out ? inn : id));
    x.players = swap(x.players);
    if (x.teams) x.teams = x.teams.map(swap);
    x.captains = swap(x.captains);
    x.ready = x.ready.filter((id) => id !== out);
    if (x.phase !== 'ready') x.ready.push(inn);
    delete x.votes[out];
    if (x.host === out) x.host = inn;
    if (x.bets) { x.bets[inn] = Math.min(x.bets[out] || 0, purse(guild.id, q, inn)); delete x.bets[out]; }
    if (x.tour) { const t = T.byId(guild.id, x.tour.id); for (const team of t?.teams || []) team.players = swap(team.players); }
    save(guild.id);
    await swapAccess(guild, q, x, [out], [inn]);
    await giveRole(guild, out, q.cfg.gameRoleId, false);
    await giveRole(guild, inn, q.cfg.gameRoleId, true);
    await send(guild, x, { content: `${mention(inn)} entrou no lugar de ${mention(out)}.`, allowedMentions: { users: [inn] } });
    if (x.phase === 'draft') await nextPick(guild, q, x);
    if (x.phase === 'ready') await control(guild, x, readyView(q, x), { edit: true });
  });
}

function ban(guild, userId, { until, reason }) {
  data(guild.id).bans[userId] = { until: until || 0, reason: truncate(reason || 'decisão da equipe', 200) };
  save(guild.id);
  for (const q of queues(guild.id)) leave(guild, q, userId);
}
function unban(guild, userId) {
  const had = Boolean(data(guild.id).bans[userId]);
  delete data(guild.id).bans[userId];
  save(guild.id);
  return had;
}

// ------------------------------------------------------------------ botões e menus
/** Devolve true se era de uma fila. */
async function onComponent(interaction) {
  if (!interaction.customId?.startsWith('vq|')) return false;
  const { guild } = interaction;
  const [, kind, a, act, arg] = interaction.customId.split('|');
  const fail = (text) => interaction.followUp({ content: truncate(text, 1900), allowedMentions: { parse: [] }, ...eph }).catch(() => {});
  if (!guild || !active(guild)) { await interaction.reply({ content: 'As filas não estão ativas neste servidor.', ...eph }).catch(() => {}); return true; }
  // aposta na entrada: a janela precisa ser a primeira resposta ao clique
  if (kind === 'j') {
    const q = getQueue(guild.id, a);
    if (q && entryBet(q) && !q.cfg.betEntryFixed) {
      const member = interaction.member?.roles?.cache ? interaction.member : await guild.members.fetch(interaction.user.id);
      const why = whyNot(guild, q, member);
      const have = purse(guild.id, q, member.id);
      if (why || have < q.cfg.betMin) { await interaction.reply({ content: truncate(why || `Você tem ${have} pontos. A aposta mínima é ${q.cfg.betMin}.`, 1900), allowedMentions: { parse: [] }, ...eph }).catch(() => {}); return true; }
      const max = q.cfg.betMax ? Math.min(q.cfg.betMax, have) : have;
      await interaction.showModal(new ModalBuilder().setCustomId(`vq|bet|${q.id}`).setTitle(truncate(q.cfg.name, 45)).addComponents(new ActionRowBuilder().addComponents(
        new TextInputBuilder().setCustomId('valor').setLabel(truncate(q.cfg.txtBetAsk.trim() || 'Aposta', 45)).setPlaceholder(`De ${q.cfg.betMin} a ${max}. Você tem ${have}.`).setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(12))));
      return true;
    }
  }
  await interaction.deferUpdate().catch(() => {});
  try {
    if (kind === 'j' || kind === 'l') {
      const q = getQueue(guild.id, a);
      if (!q) throw new Error('Esta fila não existe mais.');
      const member = await guild.members.fetch(interaction.user.id);
      if (kind === 'j') await join(guild, q, member);
      else if (!leave(guild, q, member.id)) throw new Error('Você não está nesta fila.');
    } else if (kind === 'bet') {
      const q = getQueue(guild.id, a);
      if (!q) throw new Error('Esta fila não existe mais.');
      await join(guild, q, await guild.members.fetch(interaction.user.id), { bet: interaction.fields.getTextInputValue('valor') });
    } else if (kind === 'again') await rematch(guild, Number(a), interaction, fail);
    else if (kind === 'm') {
      const m = getMatch(guild.id, a);
      if (!m) throw new Error('Esta partida já terminou.');
      const text = await lockMatch(guild, m.n, (x, q) => matchAction(guild, q, x, interaction, act, arg));
      if (text) await fail(text);
    }
  } catch (e) {
    await fail(e.message);
  }
  return true;
}

async function matchAction(guild, q, m, interaction, act, arg) {
  const id = interaction.user.id;
  const member = guild.members.cache.get(id) || (await guild.members.fetch(id).catch(() => null));
  const need = (p) => { if (m.phase !== p) throw new Error('Esta etapa já passou.'); };
  const playing = () => { if (!m.players.includes(id)) throw new Error('Só quem está na partida pode usar isto.'); };
  const enough = (v) => Object.values(m.votes).filter((x) => x === v).length >= G.votesNeeded(m.players.length, q.cfg.votePercent);
  if (act === 'ready') { need('ready'); playing(); if (!byButton(q, m)) throw new Error('Entre no canal de voz para confirmar.'); return markReady(guild, q, m, id).then(() => null); }
  if (act === 'mode') {
    need('teams'); playing();
    if (!m.modes.includes(arg)) throw new Error('Opção inválida.');
    m.votes[id] = arg; save(guild.id);
    if (enough(arg)) await runMode(guild, q, m, arg); else await control(guild, m, voteView(q, m), { edit: true });
    return null;
  }
  if (act === 'again') {
    need('reshuffle'); playing();
    m.votes[id] = arg === 'y' ? 'y' : 'n'; save(guild.id);
    if (enough(m.votes[id])) await endReshuffle(guild, q, m, m.votes[id] === 'y'); else await control(guild, m, reshuffleView(guild, q, m), { edit: true });
    return null;
  }
  if (act === 'pick') {
    need('draft');
    if (m.captains[m.order[m.turn]] !== id) throw new Error('Não é a sua vez de escolher.');
    await doPick(guild, q, m, interaction.values[0]);
    return null;
  }
  if (act === 'team') {
    need('choose'); playing();
    const i = Number(arg);
    const caps = G.capacities(m.players.length, q.cfg.numTeams);
    if (!m.teams[i]) throw new Error('Time inválido.');
    if (m.teams[i].includes(id)) return null;
    if (m.teams[i].length >= caps[i]) throw new Error('Esse time está cheio.');
    m.teams = m.teams.map((t) => t.filter((x) => x !== id));
    m.teams[i].push(id); save(guild.id);
    if (!unpicked(m).length) await goMap(guild, q, m); else await control(guild, m, chooseView(guild, q, m), { edit: true });
    return null;
  }
  if (act === 'ban') {
    need('bans');
    if ((m.captains?.[m.banTurn] || m.teams[m.banTurn][0]) !== id) throw new Error('Não é a sua vez de banir.');
    await doBan(guild, q, m, interaction.values[0]);
    return null;
  }
  if (act === 'map') {
    need('map'); playing();
    const name = m.mapVote[Number(arg)];
    if (!name) throw new Error('Mapa inválido.');
    m.votes[id] = name; save(guild.id);
    if (enough(name)) { m.map = name; await goPlay(guild, q, m); } else await control(guild, m, mapView(q, m), { edit: true });
    return null;
  }
  if (act === 'bet') {
    need('bet'); playing();
    const v = Number(arg);
    if (v !== 0 && !m.betOptions.includes(v)) throw new Error('Valor inválido.');
    m.votes[id] = v; save(guild.id);
    // um time inteiro contra já decide; todos a favor do mesmo valor também
    const no = teamVotes(m, 0).some((n, i) => n > m.teams[i].length / 2);
    if (no || (v && betAgreed(m, v))) { m.bet = no ? 0 : v; await goPlay(guild, q, m); } else await control(guild, m, betView(guild, q, m), { edit: true });
    return null;
  }
  if (act === 'win') {
    need('play');
    if (m.tour && (arg === 'tie' || (arg === 'cancel' && !isStaff(member, q)))) throw new Error('Em torneio, um dos times precisa vencer.');
    const value = arg === 'tie' || arg === 'cancel' ? arg : Number(arg);
    if (typeof value === 'number' && !m.teams[value]) throw new Error('Time inválido.');
    if ((value === 'tie' && !q.cfg.allowTie && !isStaff(member, q)) || (value === 'cancel' && !q.cfg.allowCancel && !isStaff(member, q))) throw new Error('Esta opção está desligada.');
    return voteWin(guild, q, m, member, value);
  }
  if (act === 'mvp') {
    need('mvp'); playing();
    const v = interaction.values[0];
    if (v === id) throw new Error('Não dá para votar em você.');
    if (!m.players.includes(v)) throw new Error('Jogador inválido.');
    m.votes[id] = v; save(guild.id);
    if (Object.keys(m.votes).length >= m.players.length) await endMvp(guild, q, m);
    return 'Voto registrado.';
  }
  return null;
}

async function endReshuffle(guild, q, m, again) {
  m.reshuffled = true;
  if (again) m.teams = G.randomTeams(rated(guild, q, m), q.cfg.numTeams);
  return goMap(guild, q, m);
}
async function doBan(guild, q, m, name) {
  if (!m.mapPool.includes(name)) return;
  m.mapPool = m.mapPool.filter((x) => x !== name);
  m.banTurn++;
  save(guild.id);
  return goMap(guild, q, m);
}

// revanche: todos precisam aceitar
const offers = new Map();
async function rematch(guild, n, interaction, say) {
  const rec = data(guild.id).history.find((r) => r.n === n);
  const q = rec && getQueue(guild.id, rec.queueId);
  if (!q || !q.cfg.rematch) throw new Error('Esta revanche não está mais disponível.');
  const ids = rec.teams.flat();
  if (!ids.includes(interaction.user.id)) throw new Error('Só quem jogou pode pedir revanche.');
  const k = `${guild.id}:${n}`;
  let o = offers.get(k);
  if (o === 'used' || rec.rematched) throw new Error('A revanche desta partida já começou.');
  if (!o || o.until < Date.now()) { o = { until: Date.now() + REMATCH_MS, yes: new Set() }; offers.set(k, o); }
  o.yes.add(interaction.user.id);
  if (o.yes.size < ids.length) return say(`Você aceitou a revanche: ${o.yes.size} de ${ids.length}. Vale até ${ts(o.until)}.`);
  const busyPlayer = ids.find((id) => matchOf(guild.id, id) || banOf(guild.id, id));
  if (busyPlayer) throw new Error(`${mention(busyPlayer)} não pode jogar agora.`);
  let bets = null;
  if (entryBet(q)) {
    bets = {};
    for (const id of ids) { try { bets[id] = checkBet(guild.id, q, id, rec.bets?.[id] || q.cfg.betMin); } catch (e) { throw new Error(`${mention(id)}: ${e.message}`); } }
  }
  rec.rematched = true;
  offers.delete(k);
  save(guild.id);
  for (const id of ids) for (const other of queues(guild.id)) leave(guild, other, id);
  await startMatch(guild, q, ids, { fixedTeams: rec.teams.map((t) => [...t]), bets });
}

async function onVoice(before, after) {
  if (!after.channelId || before?.channelId === after.channelId) return;
  const { guild } = after;
  const m = data(guild.id).matches.find((x) => x.phase === 'ready' && x.lobbyId === after.channelId && x.players.includes(after.id));
  if (!m || !active(guild)) return;
  if (before?.channelId && !m.prevVoice[after.id]) m.prevVoice[after.id] = before.channelId;
  await lockMatch(guild, m.n, (x, q) => markReady(guild, q, x, after.id));
}

function onMemberRemove(member) {
  for (const q of queues(member.guild.id)) leave(member.guild, q, member.id);
}

// ------------------------------------------------------------------ relógio
async function timeout(guild, q, m) {
  if (m.phase === 'ready') return readyTimeout(guild, q, m);
  if (m.phase === 'teams') return runMode(guild, q, m, G.topVote(m.votes, m.modes));
  if (m.phase === 'reshuffle') { const v = Object.values(m.votes); return endReshuffle(guild, q, m, v.filter((x) => x === 'y').length > v.length / 2); }
  if (m.phase === 'draft') { const left = unpicked(m).sort((a, b) => S.peek(guild.id, q, b).mmr - S.peek(guild.id, q, a).mmr); return doPick(guild, q, m, left[0]); }
  if (m.phase === 'choose') return endChoose(guild, q, m);
  if (m.phase === 'bans') return doBan(guild, q, m, G.shuffle(m.mapPool)[0]);
  if (m.phase === 'map') { m.map = G.topVote(m.votes, m.mapVote); return goPlay(guild, q, m); }
  if (m.phase === 'bet') return endBet(guild, q, m);
  if (m.phase === 'play') return playTimeout(guild, q, m);
  if (m.phase === 'mvp') return endMvp(guild, q, m);
  return null;
}

async function tick(guild, now = Date.now()) {
  const u = data(guild.id);
  for (const m of [...u.matches]) {
    const q = getQueue(guild.id, m.queueId);
    if (!q) { u.matches = u.matches.filter((x) => x !== m); save(guild.id); continue; }
    // o bot caiu no meio da criação: recomeça a preparação
    if (m.phase === 'setup' && now - m.createdAt > 60_000 && !chains.has(`${guild.id}:${m.n}`)) { m.createdAt = now; await lockMatch(guild, m.n, (x) => setup(guild, q, x)).catch(() => {}); continue; }
    if (m.deadline && m.deadline <= now) {
      await lockMatch(guild, m.n, (x) => (x.deadline && x.deadline <= now ? timeout(guild, q, x) : null)).catch((e) => console.error(`[fila] partida ${m.n}:`, e.message));
    }
  }
  for (const c of u.cleanup.filter((x) => x.at <= now)) {
    u.cleanup = u.cleanup.filter((x) => x !== c);
    save(guild.id);
    const ch = guild.channels.cache.get(c.id);
    if (!ch) continue;
    D.rememberTemp(c.id);
    if (ch.type === ChannelType.GuildVoice) for (const mem of ch.members?.values?.() || []) if (c.back?.[mem.id] && guild.channels.cache.has(c.back[mem.id])) await mem.voice?.setChannel(c.back[mem.id]).catch(() => {});
    await ch.delete(`${BOT_NAME}: partida encerrada`).catch((e) => {
      if (e.code === 10003) return;
      if ((c.tries || 0) < 10) { u.cleanup.push({ ...c, at: now + 60_000, tries: (c.tries || 0) + 1 }); save(guild.id); }
    });
  }
  for (const q of u.queues) {
    const { cfg } = q;
    if (cfg.afkMinutes) {
      const limit = cfg.afkMinutes * 60_000;
      for (const p of [...q.players]) {
        if (now - p.at >= limit) leave(guild, q, p.id);
        else if (limit > 5 * 60_000 && now - p.at >= limit - 5 * 60_000 && !p.warned) {
          p.warned = true; save(guild.id);
          guild.client.users.fetch(p.id).then((x) => x.send(`Você sairá da fila **${cfg.name}** em **${guild.name}** em 5 minutos. Para continuar, saia e entre de novo.`)).catch(() => {});
        }
      }
    }
    if (cfg.resetMinutes && q.players.length && now - (q.touchedAt || now) >= cfg.resetMinutes * 60_000) clearQueue(guild, q);
  }
  await T.tick(guild).catch((e) => console.error('[torneio]', e.message));
  for (const [id, b] of Object.entries(u.bans)) if (b.until && b.until <= now) { delete u.bans[id]; save(guild.id); }
  const faded = S.decay(guild.id, now);
  for (const q of new Set(faded.map(([x]) => x))) { await S.syncPlayers(guild, q, faded.filter(([x]) => x === q).map(([, id]) => id)).catch(() => {}); await S.refreshLeaderboard(guild, q).catch(() => {}); }
  // partidas que não começaram por causa do modo de emergência
  for (const q of u.queues) if (q.players.length >= size(q) || (q.tourAt && q.tourAt <= now)) await tryStart(guild, q).catch(() => {});
}

module.exports = {
  entryBet, reserve, begin, giveRole, queues, getQueue, inChannel, getMatch, matchOf, size, teamName, isStaff, queueMessage, postQueue, createQueue, deleteQueue, configChanged, join, leave, clearQueue,
  tryStart, forceStart, setWinner, correctResult, substitute, ban, unban, banOf, onComponent, onVoice, onMemberRemove, tick, whyNot, resultEmbed,
};
