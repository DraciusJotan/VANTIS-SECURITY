'use strict';

/** Rotas do Hub para o Utilitário: /api/guilds/:id/util/... (quem chama já é administrador e o Mod está ativo). */
const { ChannelType } = require('discord.js');
const D = require('./data');
const R = require('./roles');
const Q = require('./qconfig');
const Qz = require('./queue');
const S = require('./stats');
const T = require('./tournament');

// A aposta é exclusiva de um servidor e não faz parte do painel: nem os ajustes, nem as filas que usam.
const isBetKey = (k) => /^(bet|txtBet)/.test(k);
const SPEC = Object.fromEntries(Object.entries(Q.QUEUE_SPEC).map(([id, g]) => [id, {
  ...g, options: g.options.filter((o) => !isBetKey(o.key)), ...(id === 'pontos' ? { title: 'Pontos', description: 'Pontos virtuais, sem valor em dinheiro. Usados na inscrição e no prêmio dos torneios.' } : {}),
}]));
const noBet = (cfg) => Object.fromEntries(Object.entries(cfg).filter(([k]) => !isBetKey(k)));
const visible = (q) => Boolean(q) && !q.cfg.betOn;

const SNOW = /^\d{17,20}$/;

function view(guild) {
  const u = D.data(guild.id);
  const name = (id) => guild.members.cache.get(id)?.displayName || guild.client.users.cache?.get?.(id)?.username || id;
  const chans = (types) => [...guild.channels.cache.values()].filter((c) => types.includes(c.type) && !D.isTempChannel(guild.id, c.id)).sort((a, b) => a.rawPosition - b.rawPosition).map((c) => ({ id: c.id, name: c.name }));
  return {
    panels: u.panels,
    panelDefault: R.DEFAULT,
    spec: SPEC,
    defaults: noBet(Q.defaults()),
    queues: u.queues.filter(visible).map((q) => ({ id: q.id, channelId: q.channelId, cfg: noBet(q.cfg), size: Qz.size(q), players: q.players.map((p) => ({ id: p.id, name: name(p.id), at: p.at })) })),
    matches: u.matches.filter((m) => visible(Qz.getQueue(guild.id, m.queueId))).map((m) => ({ n: m.n, queueId: m.queueId, phase: m.phase, createdAt: m.createdAt, tour: m.tour?.title || null, score: m.score, players: m.players.map(name), teams: m.teams && m.teams.map((t, i) => ({ name: Qz.teamName(Qz.getQueue(guild.id, m.queueId), i, m), players: t.map(name) })) })),
    history: u.history.filter((r) => visible(Qz.getQueue(guild.id, r.queueId))).slice(0, 50).map((r) => ({ n: r.n, queueId: r.queueId, queueName: r.queueName, winner: r.winner, map: r.map, score: r.score, endedAt: r.endedAt, corrected: Boolean(r.corrected), teams: r.teams.map((t, i) => ({ name: r.teamNames[i] || `Time ${i + 1}`, players: t.map((id) => ({ id, name: name(id), mmr: r.changes?.[id] ?? 0, pts: r.pts?.[id] || 0 })) })) })),
    tournaments: T.forHub(guild.id),
    bans: Object.entries(u.bans).map(([id, b]) => ({ id, name: name(id), until: b.until, reason: b.reason })),
    channels: chans([ChannelType.GuildText, ChannelType.GuildAnnouncement]),
    voices: chans([ChannelType.GuildVoice]),
    categories: chans([ChannelType.GuildCategory]),
    roles: [...guild.roles.cache.values()].filter((r) => r.id !== guild.id && !r.managed).sort((a, b) => b.position - a.position).map((r) => ({ id: r.id, name: r.name, color: r.hexColor, problem: D.roleProblem(guild, r.id) })),
  };
}

/** Devolve { status, data }. */
async function handle(guild, rest, method, body, byId) {
  const ok = (data = null) => ({ status: 200, data: data || view(guild) });
  const bad = (status, error) => ({ status, data: { error } });
  const [area, id, act] = rest;
  try {
    if (!area && method === 'GET') return ok();

    if (area === 'panels') {
      if (!id && method === 'POST') { const p = R.saveNew(guild, body); return ok({ ...view(guild), saved: p.id }); }
      if (id && !act && method === 'PATCH') { R.update(guild, id, body); return ok(); }
      if (id && act === 'publish' && method === 'POST') { await R.publish(guild, id); return ok(); }
      if (id && !act && method === 'DELETE') { await R.remove(guild, id); return ok(); }
    }

    if (area === 'queues') {
      if (!id && method === 'POST') {
        if (body.copyFrom && !visible(Qz.getQueue(guild.id, String(body.copyFrom)))) return bad(404, 'Fila não encontrada.');
        const q = await Qz.createQueue(guild, { channelId: body.channelId, name: body.name, teamSize: body.teamSize, numTeams: body.numTeams, copyFrom: body.copyFrom }); return ok({ ...view(guild), saved: q.id });
      }
      const q = Qz.getQueue(guild.id, id);
      if (!visible(q)) return bad(404, 'Fila não encontrada.');
      if (!act && method === 'PATCH') {
        if (Object.keys(body).some(isBetKey)) return bad(400, 'Opção desconhecida.');
        // mudar o total de jogadores no meio de um torneio deixaria a fila incoerente
        if (T.running(guild.id, q.id) && 'tourOn' in body && body.tourOn !== q.cfg.tourOn) return bad(400, 'Espere o torneio em andamento terminar, ou cancele.');
        const changed = Q.update(q.cfg, body, guild, D.roleProblem);
        if (changed.length) await Qz.configChanged(guild, q);
        return ok();
      }
      if (!act && method === 'DELETE') { await Qz.deleteQueue(guild, id); return ok(); }
      if (act === 'action' && method === 'POST') {
        if (body.action === 'show') await Qz.postQueue(guild, q, { fresh: true });
        else if (body.action === 'clear') Qz.clearQueue(guild, q);
        else if (body.action === 'start') await Qz.forceStart(guild, q);
        else if (body.action === 'kick') Qz.leave(guild, q, String(body.userId));
        else return bad(400, 'Ação inválida.');
        return ok();
      }
      if (act === 'players' && method === 'GET') {
        const list = S.ranking(guild.id, { ...q, cfg: { ...q.cfg, leaderboardGames: 0 } }).slice(0, 200);
        return ok({ players: list.map((s) => ({ ...s, pts: s.pts ?? q.cfg.pointsStart, name: guild.members.cache.get(s.id)?.displayName || s.id })) });
      }
      if (act === 'players' && method === 'POST') {
        const uid = String(body.userId || '').trim();
        if (!SNOW.test(uid)) return bad(400, 'ID de jogador inválido.');
        if (body.reset) S.reset(guild.id, q, { userId: uid });
        else S.setPlayer(guild.id, q, uid, body.values || {});
        await S.syncPlayers(guild, q, [uid]).catch(() => {});
        await S.refreshLeaderboard(guild, q).catch(() => {});
        return ok();
      }
      if (act === 'reset' && method === 'POST') {
        if (body.confirm !== q.cfg.name) return bad(400, 'Digite o nome da fila para confirmar.');
        S.reset(guild.id, q, { mmrOnly: Boolean(body.mmrOnly) });
        await S.refreshLeaderboard(guild, q).catch(() => {});
        return ok();
      }
    }

    if (area === 'matches' && /^\d+$/.test(id || '') && method === 'POST') {
      const w = body.winner === 'tie' || body.winner === 'cancel' ? body.winner : Number(body.winner);
      if (typeof w === 'number' && !Number.isInteger(w)) return bad(400, 'Resultado inválido.');
      const m = Qz.getMatch(guild.id, Number(id));
      const rec = m || D.data(guild.id).history.find((r) => r.n === Number(id));
      if (!rec || !visible(Qz.getQueue(guild.id, rec.queueId))) return bad(404, 'Partida não encontrada.');
      if (m?.tour && w === 'tie') return bad(400, 'Em torneio, um dos times precisa vencer.');
      if (m) await Qz.setWinner(guild, Number(id), w, byId);
      else await Qz.correctResult(guild, Number(id), { winner: w, recalc: Boolean(body.recalc) });
      return ok();
    }

    if (area === 'tournaments' && id && method === 'POST') {
      const t = T.byId(guild.id, id);
      const q = t && Qz.getQueue(guild.id, t.queueId);
      if (!t || !q) return bad(404, 'Torneio não encontrado.');
      if (body.action === 'cancel') await T.cancel(guild, q, t);
      else if (body.action === 'next') { await T.startReady(guild, q, t); await T.show(guild, q, t); } else if (body.action === 'report') await T.report(guild, q, t, String(body.node), body.team === 1 ? 1 : 0, byId);
      else return bad(400, 'Ação inválida.');
      return ok();
    }

    if (area === 'bans') {
      if (!id && method === 'POST') {
        const uid = String(body.userId || '').trim();
        if (!SNOW.test(uid)) return bad(400, 'ID de jogador inválido.');
        const min = Math.max(0, Math.min(525_600, Math.floor(Number(body.minutes)) || 0));
        Qz.ban(guild, uid, { until: min ? Date.now() + min * 60_000 : 0, reason: body.reason });
        return ok();
      }
      if (id && method === 'DELETE') { Qz.unban(guild, id); return ok(); }
    }
    return bad(404, 'Rota não encontrada');
  } catch (e) {
    return bad(400, e.message);
  }
}

module.exports = { handle, view };
