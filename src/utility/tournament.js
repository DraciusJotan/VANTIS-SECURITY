'use strict';

/**
 * Torneio automático: a fila enche, os times são montados, a chave nasce e cada jogo vira uma partida normal.
 * O campeão recebe o prêmio em pontos (virtuais) e, se configurado, um cargo.
 */
const { EmbedBuilder } = require('discord.js');
const D = require('./data');
const G = require('./logic');
const S = require('./stats');
const B = require('./bracket');
const { truncate, errMsg, BOT_NAME } = require('../util');

const { data, save } = D;
const KEEP = 30;
const Qz = () => require('./queue'); // as filas também usam este arquivo

const all = (guildId) => (data(guildId).tournaments ??= []);
const running = (guildId, queueId) => all(guildId).find((t) => t.queueId === queueId && t.status === 'running');
const byId = (guildId, id) => all(guildId).find((t) => t.id === id);
const FORMATS = { single: 'Eliminação simples', double: 'Eliminação dupla', round: 'Todos contra todos', swiss: 'Suíço' };

// ------------------------------------------------------------------ modalidade automática
const sizesOf = (cfg) => cfg.tourSizes.map(Number);
/** Inscritos necessários para a contagem começar. */
const minPlayers = (cfg) => cfg.tourMinTeams * Math.min(...sizesOf(cfg));
/** Modalidade que sairia agora. */
const sizeNow = (q) => (q.cfg.tourAuto ? G.pickSize(q.players.length, sizesOf(q.cfg), q.cfg.tourMinTeams) : q.cfg.teamSize);
/** Liga a contagem quando há gente suficiente e desliga se alguém sair. */
function schedule(q, now = Date.now()) {
  if (!q.cfg.tourOn || !q.cfg.tourAuto || !q.cfg.tourAutoStart || q.players.length < minPlayers(q.cfg)) { q.tourAt = 0; return; }
  q.tourAt ||= now + q.cfg.tourWaitMinutes * 60_000;
}

/** Monta os times e começa. `ids`: jogadores, na ordem em que entraram. */
async function create(guild, q, ids) {
  const u = data(guild.id);
  const { cfg } = q;
  // começo forçado pela equipe aceita menos times que o mínimo
  const teamSize = cfg.tourAuto ? G.pickSize(ids.length, sizesOf(cfg), cfg.tourMinTeams) ?? G.pickSize(ids.length, sizesOf(cfg), 2) : cfg.teamSize;
  const teamCount = teamSize ? Math.floor(ids.length / teamSize) : 0;
  if (teamCount < 2) throw new Error(`São necessários pelo menos ${(cfg.tourAuto ? Math.min(...sizesOf(cfg)) : cfg.teamSize) * 2} jogadores.`);
  const use = ids.slice(0, teamCount * teamSize); // quem sobra é quem entrou por último, e fica para o próximo
  const rated = use.map((id) => ({ id, mmr: S.peek(guild.id, q, id).mmr }));
  let teams;
  if (cfg.tourTeamMode === 'random') teams = G.randomTeams(rated, teamCount);
  else if (cfg.tourTeamMode === 'order') teams = Array.from({ length: teamCount }, (_, i) => use.slice(i * teamSize, (i + 1) * teamSize));
  else teams = G.balancedTeams(rated, teamCount);
  // semeadura: os times de maior MMR ficam longe um do outro
  const mmr = (t) => G.avg(t.map((id) => S.peek(guild.id, q, id).mmr));
  if (cfg.tourSeed === 'mmr') teams.sort((a, b) => mmr(b) - mmr(a)); else if (cfg.tourSeed === 'random') teams = G.shuffle(teams);

  const t = {
    teamSize, id: `t${(u.tourSeq = (u.tourSeq || 0) + 1)}`, queueId: q.id, status: 'running', createdAt: Date.now(),
    name: G.fill(cfg.tourName, { fila: cfg.name, numero: u.tourSeq, modalidade: `${teamSize}v${teamSize}` }).slice(0, 100) || `Torneio ${u.tourSeq}`,
    teams: teams.map((players, i) => ({ players, name: cfg.teamNames[i] || (teamSize === 1 ? null : `Time ${i + 1}`) })),
    bracket: B.create(cfg.tourFormat, teamCount, { third: cfg.tourThird }),
    bestOf: cfg.tourBestOf, pot: 0, entry: cfg.tourEntry, messageId: null, channelId: null, manual: !cfg.tourAutoMatches,
  };
  // inscrição paga em pontos: sai de todos na hora e vai para o prêmio
  if (t.entry) {
    const b = S.bucket(guild.id, q);
    for (const id of use) {
      b[id] ??= S.fresh(cfg);
      const paid = Math.min(t.entry, Math.max(0, b[id].pts ?? cfg.pointsStart));
      b[id].pts = (b[id].pts ?? cfg.pointsStart) - paid;
      (t.paid ??= {})[id] = paid;
      t.pot += paid;
    }
  }
  q.players = q.players.filter((p) => !use.includes(p.id));
  q.touchedAt = Date.now();
  q.tourAt = 0;
  schedule(q);
  all(guild.id).unshift(t);
  trim(guild.id);
  save(guild.id);
  for (const id of use) await Qz().giveRole(guild, id, cfg.queueRoleId, false);
  await names(guild, t);
  await show(guild, q, t, { announce: true });
  await advance(guild, q, t);
  return t;
}

function trim(guildId) {
  const list = all(guildId);
  const done = list.filter((t) => t.status !== 'running');
  for (const t of done.slice(KEEP)) list.splice(list.indexOf(t), 1);
}

/** Torneios individuais usam o nome do jogador. */
async function names(guild, t) {
  for (const team of t.teams) {
    if (team.name) continue;
    const m = await guild.members.fetch(team.players[0]).catch(() => null);
    team.name = truncate(m?.displayName || m?.user?.username || 'Jogador', 30);
  }
  save(guild.id);
}

/** Fila cheia em modo torneio. */
async function tryCreate(guild, q) {
  const { cfg } = q;
  if (!cfg.tourAutoStart || running(guild.id, q.id)) return 0;
  if (cfg.tourAuto) schedule(q);
  const due = cfg.tourAuto && q.tourAt && q.tourAt <= Date.now() && sizeNow(q);
  if (q.players.length < Qz().size(q) && !due) return 0;
  if (!cfg.tourAutoNew && all(guild.id).some((t) => t.queueId === q.id && t.status === 'done')) return 0;
  await create(guild, q, q.players.slice(0, Qz().size(q)).map((p) => p.id));
  return 1;
}

/** Começa os jogos que estão prontos. */
async function advance(guild, q, t) {
  if (t.status !== 'running') return;
  if (B.finished(t.bracket)) { await finish(guild, q, t); return; }
  if (!t.manual) await startReady(guild, q, t);
  await show(guild, q, t);
}

async function startReady(guild, q, t) {
  let started = 0;
  for (const node of B.ready(t.bracket)) {
    if (node.n && Qz().getMatch(guild.id, node.n)) continue;
    const pair = node.slots.map((i) => t.teams[i]);
    const ids = pair.flatMap((x) => x.players);
    if (ids.some((id) => Qz().matchOf(guild.id, id))) continue; // alguém ainda está jogando
    const m = Qz().reserve(guild, q, ids, { fixedTeams: pair.map((x) => [...x.players]), tour: { id: t.id, node: node.id, bestOf: t.bestOf, names: pair.map((x) => x.name), title: B.title(t.bracket, node) } });
    node.n = m.n;
    save(guild.id);
    await Qz().begin(guild, q, m);
    started++;
  }
  return started;
}

/** Parte imediata do resultado (chamada junto com o fim da partida, para nada se perder se o bot cair). */
function applyResult(guildId, tour, winner, score) {
  const t = byId(guildId, tour.id);
  const node = t && B.get(t.bracket, tour.node);
  if (!node || t.status !== 'running' || node.winner !== null) return null;
  if (winner === 'cancel' || winner === 'tie') { node.n = null; t.manual = true; return t; } // a equipe decide quando recomeçar
  B.report(t.bracket, node.id, node.slots[winner], score);
  return t;
}
async function afterResult(guild, q, t) {
  await advance(guild, q, t).catch((e) => console.error(`[torneio] ${t.name}:`, e.message));
}

/** A equipe informa um resultado à mão. */
async function report(guild, q, t, nodeId, teamIdx, byIdUser) {
  const node = B.get(t.bracket, nodeId);
  if (!node || node.winner !== null || node.slots.some((x) => x === null || x < 0)) throw new Error('Este jogo não está esperando resultado.');
  if (node.n && Qz().getMatch(guild.id, node.n)) {
    await Qz().setWinner(guild, node.n, teamIdx, byIdUser);
    return;
  }
  B.report(t.bracket, nodeId, node.slots[teamIdx]);
  save(guild.id);
  await advance(guild, q, t);
}

async function cancel(guild, q, t) {
  if (t.status !== 'running') throw new Error('Este torneio já terminou.');
  t.status = 'canceled';
  t.endedAt = Date.now();
  if (t.paid && q) {
    const b = S.bucket(guild.id, q);
    for (const [id, n] of Object.entries(t.paid)) { b[id] ??= S.fresh(q.cfg); b[id].pts = (b[id].pts ?? 0) + n; }
    t.paid = null;
  }
  save(guild.id);
  for (const node of t.bracket.nodes) if (node.n && Qz().getMatch(guild.id, node.n)) await Qz().setWinner(guild, node.n, 'cancel', null).catch(() => {});
  if (q) { await show(guild, q, t); await Qz().tryStart(guild, q); }
}

/** Prêmios: a inscrição arrecadada (menos a taxa) e o bônus, repartidos pela colocação. */
function prizes(t, cfg) {
  const total = Math.floor((t.pot * (100 - cfg.tourFee)) / 100) + cfg.tourBonus;
  const order = B.placing(t.bracket);
  const out = {};
  cfg.tourPrizes.map((x) => parseInt(x, 10)).slice(0, order.length).forEach((pct, i) => {
    const team = t.teams[order[i]].players;
    const part = G.share(Math.floor((total * pct) / 100), team.map((id) => ({ id, cap: Infinity, weight: 1 })));
    for (const [id, n] of Object.entries(part)) out[id] = (out[id] || 0) + n;
  });
  return out;
}

async function finish(guild, q, t) {
  if (t.status !== 'running') return;
  t.status = 'done';
  t.endedAt = Date.now();
  t.placing = B.placing(t.bracket);
  t.prizes = prizes(t, q.cfg);
  const b = S.bucket(guild.id, q);
  for (const [id, n] of Object.entries(t.prizes)) { b[id] ??= S.fresh(q.cfg); b[id].pts = (b[id].pts ?? q.cfg.pointsStart) + n; }
  t.paid = null;
  save(guild.id);
  const champs = t.teams[t.placing[0]].players;
  if (q.cfg.tourRoleId) {
    for (const id of q.champions || []) if (!champs.includes(id)) await Qz().giveRole(guild, id, q.cfg.tourRoleId, false);
    for (const id of champs) await Qz().giveRole(guild, id, q.cfg.tourRoleId, true);
  }
  q.champions = champs;
  save(guild.id);
  await show(guild, q, t, { announce: true });
  await S.refreshLeaderboard(guild, q).catch(() => {});
  await Qz().tryStart(guild, q); // já há gente para o próximo?
}

// ------------------------------------------------------------------ chave em texto
const label = (t, i) => (i === null || i === undefined ? '?' : i < 0 ? 'folga' : t.teams[i].name);
function text(t) {
  const groups = new Map();
  for (const m of t.bracket.nodes) {
    if (m.slots.every((x) => x === B.BYE)) continue;
    const k = B.title(t.bracket, m);
    if (!groups.has(k)) groups.set(k, []);
    const won = (i) => (m.winner !== null && m.slots[i] === m.winner ? `**${label(t, m.slots[i])}**` : label(t, m.slots[i]));
    const mid = m.winner !== null && m.score ? `${m.score[0]} - ${m.score[1]}` : 'x';
    groups.get(k).push(`\`${m.id}\` ${won(0)} ${mid} ${won(1)}${m.winner === null && m.n ? ` · partida ${m.n}` : ''}`);
  }
  return [...groups.entries()];
}

function view(t, q) {
  const e = new EmbedBuilder().setColor(q.cfg.color).setTitle(truncate(t.name, 256));
  const head = [`${t.teamSize ? `${t.teamSize}v${t.teamSize} · ` : ''}${FORMATS[t.bracket.format]} · ${t.teams.length} times${t.bestOf > 1 ? ` · melhor de ${t.bestOf}` : ''}`];
  if (t.pot || q.cfg.tourBonus) head.push(`Prêmio: **${Math.floor((t.pot * (100 - q.cfg.tourFee)) / 100) + q.cfg.tourBonus}** pontos`);
  if (t.status === 'done') {
    ['🥇', '🥈', '🥉'].forEach((m, i) => { const x = t.placing[i]; if (x !== undefined) head.push(`${m} **${t.teams[x].name}** · ${t.teams[x].players.map((id) => `<@${id}>`).join(' ')}`); });
  } else if (t.status === 'canceled') head.push('**Torneio cancelado.** As inscrições foram devolvidas.');
  else if (t.manual) head.push('Os próximos jogos começam quando a equipe mandar.');
  e.setDescription(truncate(head.join('\n'), 4096));
  // o Discord aceita 25 campos e 6000 letras: as rodadas mais novas têm prioridade
  let room = 4500 - head.join('\n').length;
  const fields = [];
  for (const [name, lines] of text(t).reverse()) {
    const value = truncate(lines.join('\n'), 1024);
    if (fields.length >= 20 || room < value.length + name.length) break;
    room -= value.length + name.length;
    fields.unshift({ name, value });
  }
  if (['round', 'swiss'].includes(t.bracket.format)) {
    const st = B.standings(t.bracket).slice(0, 10).map((s, i) => `${i + 1}. ${t.teams[s.team].name}: ${s.wins}V ${s.losses}D`).join('\n');
    fields.push({ name: 'Classificação', value: truncate(st, 1024) });
  }
  return e.addFields(fields);
}

async function show(guild, q, t, { announce = false } = {}) {
  const chId = q.cfg.tourChannelId || q.channelId;
  const ch = await guild.channels.fetch(chId).catch(() => null);
  if (!ch?.send) return;
  const payload = { embeds: [view(t, q)], allowedMentions: { parse: [] } };
  const old = t.messageId && t.channelId === chId ? await ch.messages.fetch(t.messageId).catch(() => null) : null;
  if (old && !(announce && t.status === 'done')) { await old.edit(payload).catch(() => {}); return; }
  const champs = t.status === 'done' ? t.teams[t.placing[0]].players : [];
  const content = t.status === 'done' ? G.fill(q.cfg.tourTxtEnd, { campeao: champs.map((id) => `<@${id}>`).join(' '), torneio: t.name }) : announce ? G.fill(q.cfg.tourTxtStart, { torneio: t.name }) : null;
  const msg = await ch.send({ ...payload, content: truncate(content || '', 2000) || undefined, allowedMentions: { users: champs.slice(0, 50) } }).catch((e) => { console.error(`[torneio] ${errMsg(e)}`); return null; });
  if (msg) { t.messageId = msg.id; t.channelId = chId; save(guild.id); }
  if (old) await old.edit(payload).catch(() => {});
}

/** Depois de um reinício ou de um jogo que sumiu: recomeça o que estiver parado. */
async function tick(guild) {
  for (const t of all(guild.id)) {
    if (t.status !== 'running') continue;
    const q = Qz().getQueue(guild.id, t.queueId);
    if (!q) { t.status = 'canceled'; save(guild.id); continue; }
    if (B.finished(t.bracket)) { await finish(guild, q, t); continue; }
    if (t.manual) continue;
    for (const node of t.bracket.nodes) if (node.winner === null && node.n && !Qz().getMatch(guild.id, node.n)) { node.n = null; save(guild.id); }
    if (B.ready(t.bracket).some((n) => !n.n)) await startReady(guild, q, t).catch((e) => console.error('[torneio]', e.message));
  }
}

/** Para o Hub. */
const forHub = (guildId) => all(guildId).slice(0, 10).map((t) => ({
  id: t.id, queueId: t.queueId, name: t.name, status: t.status, format: FORMATS[t.bracket.format], bestOf: t.bestOf, pot: t.pot, manual: t.manual, createdAt: t.createdAt,
  teams: t.teams.map((x) => x.name), champion: t.status === 'done' ? t.teams[t.placing[0]].name : null,
  rounds: [...t.bracket.nodes.filter((m) => !m.slots.every((x) => x === B.BYE)).reduce((map, m) => {
    const k = B.title(t.bracket, m);
    if (!map.has(k)) map.set(k, []);
    map.get(k).push({ id: m.id, a: label(t, m.slots[0]), b: label(t, m.slots[1]), winner: m.winner === null ? null : m.slots.indexOf(m.winner), score: m.score, n: m.n, open: m.winner === null && !m.slots.some((x) => x === null || x < 0) });
    return map;
  }, new Map())].map(([name, games]) => ({ name, games })),
}));

module.exports = { schedule, sizeNow, minPlayers, create, tryCreate, advance, startReady, applyResult, afterResult, report, cancel, view, show, tick, all, running, byId, forHub, prizes, FORMATS, BOT_NAME };
