'use strict';

/** Números dos jogadores: MMR, vitórias, histórico, correções, cargos por MMR e ranking. */
const { EmbedBuilder } = require('discord.js');
const { data, save, roleProblem } = require('./data');
const { mmrChanges, settleBet, settleEntry, fill } = require('./logic');
const { BOT_NAME, truncate } = require('../util');

const MAX_HISTORY = 1000;
const DAY = 86_400_000;

const bucketName = (q) => q.cfg.statsName.trim().toLowerCase() || q.id;
function bucket(guildId, q) {
  const s = data(guildId).stats;
  return (s[bucketName(q)] ??= {});
}
const fresh = (cfg) => ({ mmr: cfg.mmrStart, peak: cfg.mmrStart, wins: 0, losses: 0, ties: 0, streak: 0, best: 0, mvp: 0, pts: cfg.pointsStart, lastAt: 0 });
/** O que cada jogador pode apostar: pontos, ou o MMR acima do piso. */
const stakeOf = (q, s) => (q.cfg.betSource === 'mmr' ? Math.max(0, s.mmr - (q.cfg.mmrMinOn ? Math.max(0, q.cfg.mmrMin) : 0)) : Math.max(0, s.pts ?? q.cfg.pointsStart));
/** Números de um jogador (sem criar registro). */
const peek = (guildId, q, id) => bucket(guildId, q)[id] || fresh(q.cfg);
const games = (s) => s.wins + s.losses + s.ties;

/** Aplica o resultado e guarda como cada um estava antes (para poder desfazer). */
function applyResult(guildId, q, rec) {
  const b = bucket(guildId, q);
  const ids = rec.teams.flat();
  for (const id of ids) { b[id] ??= fresh(q.cfg); b[id].pts ??= q.cfg.pointsStart; }
  rec.before = Object.fromEntries(ids.map((id) => [id, { ...b[id] }]));
  rec.changes = q.cfg.mmrOn && rec.mmrOn !== false ? mmrChanges(rec.teams, rec.winner, b, q.cfg, { mvp: rec.mvp }) : Object.fromEntries(ids.map((id) => [id, 0]));
  // aposta: o valor combinado antes do jogo; quem perde nunca paga mais do que tem agora
  const have = Object.fromEntries(ids.map((id) => [id, stakeOf(q, b[id])]));
  rec.betChanges = rec.bets ? settleEntry(rec.teams, rec.winner, rec.bets, have, rec.betMatch) : rec.bet ? settleBet(rec.teams, rec.winner, rec.bet, have, q.cfg.betSplit) : {};
  rec.pts = Object.fromEntries(ids.map((id) => [id, 0]));
  const onMmr = (rec.bet || rec.bets) && q.cfg.betSource === 'mmr';
  rec.teams.forEach((team, i) => {
    for (const id of team) {
      if (rec.winner === i) rec.pts[id] += q.cfg.pointsWin;
      else if (rec.winner !== 'tie') rec.pts[id] += q.cfg.pointsLoss;
      const d = rec.betChanges[id] || 0;
      if (!onMmr) rec.pts[id] += d;
      else {
        if (q.cfg.betReplaceMmr) rec.changes[id] = 0;
        let next = b[id].mmr + rec.changes[id] + d;
        if (q.cfg.mmrMinOn) next = Math.max(q.cfg.mmrMin, next);
        if (q.cfg.mmrMaxOn) next = Math.min(q.cfg.mmrMax, next);
        rec.changes[id] = next - b[id].mmr;
      }
    }
  });
  rec.teams.forEach((team, i) => {
    for (const id of team) {
      const s = b[id];
      s.pts += rec.pts[id];
      s.mmr += rec.changes[id];
      s.peak = Math.max(s.peak, s.mmr);
      if (rec.winner === 'tie') { s.ties++; s.streak = 0; } else if (rec.winner === i) { s.wins++; s.streak = Math.max(0, s.streak) + 1; } else { s.losses++; s.streak = Math.min(0, s.streak) - 1; }
      s.best = Math.max(s.best, s.streak);
      if (rec.mvp === id) s.mvp++;
      s.lastAt = rec.endedAt;
    }
  });
}

/** Desfaz a partida mais recente de cada jogador exatamente como era. */
function restore(guildId, q, rec) {
  const b = bucket(guildId, q);
  for (const [id, s] of Object.entries(rec.before)) b[id] = { ...s };
}

/** Desfaz só o efeito desta partida, sem mexer nas seguintes. */
function subtract(guildId, q, rec) {
  const b = bucket(guildId, q);
  rec.teams.forEach((team, i) => {
    for (const id of team) {
      const s = b[id];
      if (!s) continue;
      s.mmr -= rec.changes[id] || 0;
      s.pts = Math.max(0, (s.pts ?? 0) - (rec.pts?.[id] || 0));
      if (rec.winner === 'tie') s.ties = Math.max(0, s.ties - 1);
      else if (rec.winner === i) s.wins = Math.max(0, s.wins - 1);
      else s.losses = Math.max(0, s.losses - 1);
      if (rec.mvp === id) s.mvp = Math.max(0, s.mvp - 1);
    }
  });
}

/** Partidas que dividem as mesmas estatísticas, da mais antiga para a mais nova. */
function chain(guildId, q) {
  const u = data(guildId);
  const name = bucketName(q);
  return u.history.filter((r) => r.bucket === name && r.winner !== 'cancel').sort((a, b) => a.endedAt - b.endedAt || a.n - b.n);
}

const queueOf = (guildId, id) => data(guildId).queues.find((x) => x.id === id);

/**
 * Corrige uma partida encerrada. `winner`: time, 'tie' ou 'cancel'.
 * recalc: refaz também todas as seguintes, como se sempre tivesse sido assim.
 */
function correct(guildId, n, { winner, replace = null, recalc = false }) {
  const u = data(guildId);
  const rec = u.history.find((r) => r.n === n);
  if (!rec) throw new Error('Partida não encontrada no histórico.');
  const q = queueOf(guildId, rec.queueId);
  if (!q) throw new Error('A fila desta partida foi apagada.');
  if (rec.bucket !== bucketName(q)) throw new Error('As estatísticas desta fila mudaram de nome depois da partida.');
  if (winner !== undefined && winner !== 'tie' && winner !== 'cancel' && !rec.teams[winner]) throw new Error('Time inválido.');
  if (replace) {
    if (!rec.teams.flat().includes(replace.out)) throw new Error('O jogador que sai não estava nesta partida.');
    if (rec.teams.flat().includes(replace.in)) throw new Error('O jogador que entra já estava nesta partida.');
  }
  const change = () => {
    if (replace) {
      rec.teams = rec.teams.map((t) => t.map((id) => (id === replace.out ? replace.in : id)));
      if (rec.mvp === replace.out) rec.mvp = null;
      if (rec.bets) { rec.bets[replace.in] = rec.bets[replace.out] || 0; delete rec.bets[replace.out]; }
    }
    if (winner !== undefined) rec.winner = winner;
    rec.corrected = true;
  };
  if (recalc) {
    const all = [...new Set([...chain(guildId, q), rec])].sort((a, b) => a.endedAt - b.endedAt || a.n - b.n);
    const from = all.slice(all.indexOf(rec));
    for (const r of [...from].reverse()) if (r.winner !== 'cancel') restore(guildId, q, r);
    change();
    for (const r of from) { const rq = queueOf(guildId, r.queueId); if (r.winner !== 'cancel' && rq) applyResult(guildId, rq, r); }
  } else {
    if (rec.winner !== 'cancel') subtract(guildId, q, rec);
    change();
    if (rec.winner !== 'cancel') {
      const keep = rec.before;
      applyResult(guildId, q, rec);
      if (keep) for (const id of Object.keys(rec.before)) if (keep[id]) rec.before[id] = keep[id];
    } else { rec.changes = {}; rec.pts = {}; rec.betChanges = {}; }
  }
  save(guildId);
  return rec;
}

/** Guarda a partida encerrada. */
function record(guildId, rec) {
  const u = data(guildId);
  u.history.unshift(rec);
  if (u.history.length > MAX_HISTORY) u.history.length = MAX_HISTORY;
}

/** Lista ordenada do ranking. */
function ranking(guildId, q) {
  return Object.entries(bucket(guildId, q))
    .map(([id, s]) => ({ id, ...s, games: games(s) }))
    .filter((s) => s.games >= q.cfg.leaderboardGames)
    .sort((a, b) => (q.cfg.leaderboardSort === 'pts' ? (b.pts ?? 0) - (a.pts ?? 0) : q.cfg.leaderboardSort === 'mmr' && q.cfg.mmrOn ? b.mmr - a.mmr : 0) || b.wins - a.wins || a.losses - b.losses || a.games - b.games);
}

function rankingEmbed(guildId, q, page = 0) {
  const all = ranking(guildId, q);
  const size = q.cfg.leaderboardSize;
  const pages = Math.max(1, Math.ceil(all.length / size));
  const p = Math.max(0, Math.min(page, pages - 1));
  const lines = all.slice(p * size, p * size + size).map((s, i) => fill(q.cfg.leaderboardLine, {
    pos: p * size + i + 1, jogador: `<@${s.id}>`, mmr: s.mmr, pontos: s.pts ?? q.cfg.pointsStart, v: s.wins, d: s.losses, e: s.ties, jogos: s.games,
    taxa: `${s.games ? Math.round((s.wins / s.games) * 100) : 0}%`, seq: s.streak, mvp: s.mvp,
  }));
  const e = new EmbedBuilder().setColor(q.cfg.color).setTitle(truncate(fill(q.cfg.leaderboardTitle, { fila: q.cfg.name }) || q.cfg.name, 256))
    .setDescription(truncate(lines.join('\n') || 'Ninguém no ranking ainda.', 4096)).setFooter({ text: `Página ${p + 1} de ${pages}` });
  return { embed: e, page: p, pages };
}

// ------------------------------------------------------------------ cargos e apelidos
/** Ajusta cargos por MMR e por posição, e o apelido, dos jogadores informados. */
async function syncPlayers(guild, q, ids) {
  const { cfg } = q;
  const b = bucket(guild.id, q);
  const order = cfg.topRoles.length ? ranking(guild.id, q).map((s) => s.id) : [];
  for (const id of new Set(ids)) {
    const m = await guild.members.fetch(id).catch(() => null);
    const s = b[id];
    if (!m || !s) continue;
    if (cfg.rankRoles.length) await setRankRole(guild, q, m, s);
    for (const t of cfg.topRoles) {
      if (roleProblem(guild, t.roleId)) continue;
      const pos = order.indexOf(id);
      const want = pos >= 0 && pos < t.top;
      if (want && !m.roles.cache.has(t.roleId)) await m.roles.add(t.roleId, `${BOT_NAME}: ranking`).catch(() => {});
      if (!want && m.roles.cache.has(t.roleId)) await m.roles.remove(t.roleId, `${BOT_NAME}: ranking`).catch(() => {});
    }
    if (cfg.mmrInName && cfg.mmrOn) await setName(guild, q, m, s);
  }
}

async function setRankRole(guild, q, m, s) {
  const { cfg } = q;
  const now = cfg.rankRoles.find((r) => s.mmr >= r.min && s.mmr < r.max) || null;
  const mine = cfg.rankRoles.map((r) => r.roleId).filter((id) => m.roles.cache.has(id));
  const drop = [...new Set(mine.filter((id) => id !== now?.roleId))];
  const reason = `${BOT_NAME}: cargo por MMR`;
  if (drop.length) await m.roles.remove(drop, reason).catch(() => {});
  if (now && !m.roles.cache.has(now.roleId) && !roleProblem(guild, now.roleId)) {
    const ok = await m.roles.add(now.roleId, reason).then(() => true, () => false);
    if (ok && cfg.rankDm && drop.length) await m.send(`Em **${guild.name}**, seu cargo em **${cfg.name}** agora é **${guild.roles.cache.get(now.roleId).name}**.`).catch(() => {});
  }
}

async function setName(guild, q, m, s) {
  const u = data(guild.id);
  u.names ??= {};
  const prev = u.names[m.id];
  // se o apelido é o que o bot colocou, o nome de verdade é o guardado; senão a pessoa trocou
  const base = prev && m.nickname === prev.shown ? prev.base : m.nickname || m.user.globalName || m.user.username;
  const shown = truncate(fill(q.cfg.nameFormat, { mmr: s.mmr, nome: base }), 32);
  if (m.nickname === shown) return;
  const ok = await m.setNickname(shown, `${BOT_NAME}: MMR no apelido`).then(() => true, () => false);
  if (ok) { u.names[m.id] = { base, shown }; save(guild.id); }
}

// ------------------------------------------------------------------ ranking que se atualiza sozinho
async function refreshLeaderboard(guild, q) {
  if (!q.cfg.leaderboardChannelId) return;
  const ch = await guild.channels.fetch(q.cfg.leaderboardChannelId).catch(() => null);
  if (!ch?.send) return;
  const payload = { embeds: [rankingEmbed(guild.id, q).embed], allowedMentions: { parse: [] } };
  const old = q.boardId && q.boardIn === ch.id ? await ch.messages.fetch(q.boardId).catch(() => null) : null;
  const msg = old ? await old.edit(payload).catch(() => null) : await ch.send(payload).catch(() => null);
  if (msg && msg.id !== q.boardId) { q.boardId = msg.id; q.boardIn = ch.id; save(guild.id); }
}

/** Tira MMR de quem está parado, uma vez por dia. */
function decay(guildId, now = Date.now()) {
  const u = data(guildId);
  if (now - (u.decayAt || 0) < DAY) return [];
  u.decayAt = now;
  const touched = [];
  const done = new Set();
  for (const q of u.queues) {
    const name = bucketName(q);
    if (!q.cfg.mmrOn || !q.cfg.decayDays || done.has(name)) continue;
    done.add(name);
    for (const [id, s] of Object.entries(bucket(guildId, q))) {
      if (!s.lastAt || now - s.lastAt < q.cfg.decayDays * DAY || s.mmr <= q.cfg.mmrStart) continue;
      s.mmr = Math.max(q.cfg.mmrStart, s.mmr - q.cfg.decayAmount);
      touched.push([q, id]);
    }
  }
  save(guildId);
  return touched;
}

const EDITABLE = ['pts', 'mmr', 'wins', 'losses', 'ties', 'streak', 'mvp', 'peak'];
/** Correção manual da equipe. */
function setPlayer(guildId, q, id, values) {
  const b = bucket(guildId, q);
  const s = { ...(b[id] || fresh(q.cfg)) };
  for (const [k, v] of Object.entries(values)) {
    if (!EDITABLE.includes(k)) continue;
    const n = Number(v);
    const signed = k === 'mmr' || k === 'streak' || k === 'peak';
    if (!Number.isInteger(n) || Math.abs(n) > 1_000_000 || (!signed && n < 0)) throw new Error('Use números inteiros válidos.');
    s[k] = n;
  }
  s.peak = Math.max(s.peak, s.mmr);
  b[id] = s;
  save(guildId);
  return s;
}

function reset(guildId, q, { userId = null, mmrOnly = false } = {}) {
  const b = bucket(guildId, q);
  for (const id of userId ? [userId] : Object.keys(b)) {
    if (!b[id]) continue;
    if (mmrOnly) Object.assign(b[id], { mmr: q.cfg.mmrStart, peak: q.cfg.mmrStart });
    else delete b[id];
  }
  save(guildId);
}

module.exports = { stakeOf, bucket, bucketName, peek, games, fresh, applyResult, correct, record, ranking, rankingEmbed, syncPlayers, refreshLeaderboard, decay, setPlayer, reset, EDITABLE };
