'use strict';

/** Regras puras das filas: times, ordem de escolha, MMR e textos. Nada aqui fala com o Discord. */

const sum = (list) => list.reduce((t, x) => t + x, 0);
const avg = (list) => (list.length ? sum(list) / list.length : 0);

function shuffle(list, rnd = Math.random) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Tamanho de cada time (o início forçado pode deixar times desiguais). */
function capacities(total, teams) {
  return Array.from({ length: teams }, (_, i) => Math.floor(total / teams) + (i < total % teams ? 1 : 0));
}

function randomTeams(players, teams, rnd) {
  const caps = capacities(players.length, teams);
  const s = shuffle(players.map((p) => p.id), rnd);
  return caps.map((n) => s.splice(0, n));
}

/** Melhores no primeiro time, piores no último. */
function unfairTeams(players, teams) {
  const s = [...players].sort((a, b) => b.mmr - a.mmr).map((p) => p.id);
  return capacities(players.length, teams).map((n) => s.splice(0, n));
}

/** Times com médias de MMR o mais próximas possível. */
function balancedTeams(players, teams) {
  const caps = capacities(players.length, teams);
  const sorted = [...players].sort((a, b) => b.mmr - a.mmr);
  const out = caps.map(() => []);
  for (const p of sorted) {
    const open = out.map((t, i) => i).filter((i) => out[i].length < caps[i]);
    // o time com menor soma (proporcional às vagas) recebe o próximo melhor
    open.sort((a, b) => sum(out[a].map((x) => x.mmr)) / caps[a] - sum(out[b].map((x) => x.mmr)) / caps[b] || out[a].length - out[b].length);
    out[open[0]].push(p);
  }
  const spread = () => { const m = out.map((t) => avg(t.map((x) => x.mmr))); return Math.max(...m) - Math.min(...m); };
  // trocas entre times enquanto melhorar
  for (let round = 0, better = true; better && round < 50; round++) {
    better = false;
    for (let a = 0; a < teams; a++) for (let b = a + 1; b < teams; b++) for (let i = 0; i < out[a].length; i++) for (let j = 0; j < out[b].length; j++) {
      const before = spread();
      [out[a][i], out[b][j]] = [out[b][j], out[a][i]];
      if (spread() < before - 1e-9) better = true;
      else [out[a][i], out[b][j]] = [out[b][j], out[a][i]];
    }
  }
  return out.map((t) => t.map((p) => p.id));
}

/**
 * De quem é cada escolha dos capitães (índice do time).
 * straight: 1-2-1-2 · snake: 1-2-2-1 · custom "1-2-2-1": quantas escolhas em cada vez, alternando os times.
 */
function draftOrder(type, teams, caps, { custom = '', first = 0 } = {}) {
  const left = caps.map((c) => c - 1); // o capitão já ocupa uma vaga
  const total = sum(left);
  const seq = [];
  const turn = (n) => (n + first) % teams;
  const give = (t) => { if (left[t] > 0) { left[t]--; seq.push(t); } };
  if (type === 'custom') {
    const counts = String(custom).split(/[^\d]+/).map(Number).filter((n) => n > 0 && n < 20);
    for (let i = 0; counts.length && i < counts.length && seq.length < total; i++) for (let k = 0; k < counts[i] && seq.length < total; k++) give(turn(i));
  }
  for (let r = 0; seq.length < total; r++) {
    const order = Array.from({ length: teams }, (_, i) => turn(i));
    if (type === 'snake' && r % 2) order.reverse();
    for (const t of order) if (seq.length < total) give(t);
  }
  return seq;
}

/** Chance de vitória contra a média dos adversários. */
const expected = (mine, theirs, variance) => 1 / (1 + 10 ** ((theirs - mine) / variance));

/**
 * Mudança de MMR de cada jogador. `winner` = índice do time, ou 'tie'.
 * Com times iguais, quem ganha recebe exatamente `change` e quem perde perde o mesmo.
 */
function mmrChanges(teams, winner, stats, cfg, { mvp = null } = {}) {
  const mean = teams.map((t) => avg(t.map((id) => stats[id].mmr)));
  const out = {};
  teams.forEach((team, i) => {
    const rivals = avg(mean.filter((_, j) => j !== i));
    const s = winner === 'tie' ? 0.5 : winner === i ? 1 : 0;
    const e = cfg.mmrStatic ? 0.5 : expected(mean[i], rivals, cfg.mmrVariance);
    for (const id of team) {
      let d = 2 * cfg.mmrChange * (s - e);
      const streak = stats[id].streak || 0;
      if (s === 1 && cfg.mmrStreakBonus && streak >= 2) d += cfg.mmrStreakBonus; // a partir da 3ª vitória seguida
      if (mvp === id && cfg.mmrMvpBonus) d += cfg.mmrMvpBonus;
      let next = Math.round(stats[id].mmr + d);
      if (cfg.mmrMinOn) next = Math.max(cfg.mmrMin, next);
      if (cfg.mmrMaxOn) next = Math.min(cfg.mmrMax, next);
      out[id] = next - stats[id].mmr;
    }
  });
  return out;
}

/**
 * Modalidade do torneio para `n` inscritos: a que deixa menos gente de fora; no empate, a de times maiores.
 * Devolve jogadores por time, ou null se nenhuma formar o mínimo de times.
 */
function pickSize(n, sizes, minTeams) {
  const ok = sizes.filter((s) => Math.floor(n / s) >= minTeams);
  return ok.sort((a, b) => (n % a) - (n % b) || b - a)[0] ?? null;
}

// ------------------------------------------------------------------ aposta de pontos
/** Reparte `amount` inteiro entre as pessoas, conforme o peso, sem passar do que cada uma tem. */
function share(amount, people) {
  const out = Object.fromEntries(people.map((p) => [p.id, 0]));
  let left = Math.max(0, Math.floor(amount));
  let open = people.filter((p) => p.cap > 0);
  while (left > 0 && open.length) {
    const weight = sum(open.map((p) => p.weight)) || open.length;
    const before = left;
    for (const p of open) {
      const want = Math.floor((before * (sum(open.map((x) => x.weight)) ? p.weight : 1)) / weight);
      const give = Math.min(want, p.cap - out[p.id], left);
      out[p.id] += give;
      left -= give;
    }
    open = open.filter((p) => out[p.id] < p.cap);
    if (left === before) for (const p of open) { if (!left) break; out[p.id]++; left--; } // sobras: um ponto por pessoa
  }
  return out;
}

/** Quanto cada time pode apostar: a soma dos pontos dos seus jogadores. */
const teamPoints = (team, have) => sum(team.map((id) => Math.max(0, have[id] || 0)));

/**
 * Valor da aposta por time. fixed: valor fixo. percent: % dos pontos do time com menos pontos.
 * Nunca passa do que o time mais pobre consegue pagar. Devolve 0 se não der para apostar.
 */
function betAmount(teams, have, cfg, wanted = null) {
  const poorest = Math.min(...teams.map((t) => teamPoints(t, have)));
  let n = wanted ?? (cfg.betMode === 'percent' ? Math.floor((poorest * cfg.betPercent) / 100) : cfg.betFixed);
  if (cfg.betMax) n = Math.min(n, cfg.betMax);
  n = Math.max(n, cfg.betMin);
  if (n > poorest) n = cfg.betPoor === 'limit' ? poorest : 0;
  return n >= cfg.betMin ? Math.max(0, n) : 0;
}

/** Quem perde paga, quem ganha divide. Empate não muda nada. A soma é sempre zero. */
function settleBet(teams, winner, amount, have, split) {
  const out = Object.fromEntries(teams.flat().map((id) => [id, 0]));
  if (!amount || winner === 'tie' || winner === 'cancel') return out;
  let pot = 0;
  teams.forEach((team, i) => {
    if (i === winner) return;
    const paid = share(amount, team.map((id) => ({ id, cap: Math.max(0, have[id] || 0), weight: split === 'proportional' ? Math.max(0, have[id] || 0) : 1 })));
    for (const id of team) { out[id] -= paid[id]; pot += paid[id]; }
  });
  const won = share(pot, teams[winner].map((id) => ({ id, cap: Infinity, weight: split === 'proportional' ? Math.max(1, have[id] || 0) : 1 })));
  for (const id of teams[winner]) out[id] += won[id];
  return out;
}

/** Total apostado por cada time quando cada jogador apostou o seu (nunca mais do que tem agora). */
const entryTotals = (teams, bets, have) => teams.map((t) => sum(t.map((id) => Math.min(bets[id] || 0, Math.max(0, have[id] || 0)))));

/**
 * Aposta feita na entrada: quem perde paga, quem ganha divide conforme o que apostou.
 * match: cada time arrisca o mesmo valor (o total do time que apostou menos); o resto não sai de ninguém.
 */
function settleEntry(teams, winner, bets, have, match) {
  const out = Object.fromEntries(teams.flat().map((id) => [id, 0]));
  if (typeof winner !== 'number') return out;
  const real = Object.fromEntries(teams.flat().map((id) => [id, Math.min(bets[id] || 0, Math.max(0, have[id] || 0))]));
  const totals = entryTotals(teams, bets, have);
  const cap = match ? Math.min(...totals) : Infinity;
  let pot = 0;
  teams.forEach((team, i) => {
    if (i === winner) return;
    const paid = share(Math.min(totals[i], cap), team.map((id) => ({ id, cap: real[id], weight: real[id] })));
    for (const id of team) { out[id] -= paid[id]; pot += paid[id]; }
  });
  const won = share(pot, teams[winner].map((id) => ({ id, cap: Infinity, weight: totals[winner] ? real[id] : 1 })));
  for (const id of teams[winner]) out[id] += won[id];
  return out;
}

/** Quantos votos bastam: porcentagem dos jogadores (mínimo 1). "Maioria" = 51%. */
const votesNeeded = (players, percent) => Math.max(1, Math.min(players, Math.ceil((players * percent) / 100)));

/** Opção mais votada; empate é decidido por sorteio entre as líderes. Sem votos, sorteia entre todas. */
function topVote(votes, options, rnd = Math.random) {
  const count = new Map(options.map((o) => [o, 0]));
  for (const v of Object.values(votes)) if (count.has(v)) count.set(v, count.get(v) + 1);
  const best = Math.max(...count.values());
  const lead = options.filter((o) => count.get(o) === best);
  return lead[Math.floor(rnd() * lead.length)];
}

/** Mapa menos jogado no histórico; empate sorteado. */
function leastPlayed(maps, history, rnd = Math.random) {
  const n = Object.fromEntries(maps.map((m) => [m, 0]));
  for (const h of history) if (h.map in n) n[h.map]++;
  const min = Math.min(...maps.map((m) => n[m]));
  const lead = maps.filter((m) => n[m] === min);
  return lead[Math.floor(rnd() * lead.length)];
}

/** Troca {chaves} pelos valores; chave desconhecida fica como está. */
const fill = (tpl, vars) => String(tpl ?? '').replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));

module.exports = { sum, avg, shuffle, capacities, randomTeams, unfairTeams, balancedTeams, draftOrder, expected, mmrChanges, votesNeeded, topVote, leastPlayed, fill, share, teamPoints, betAmount, settleBet, entryTotals, settleEntry, pickSize };
