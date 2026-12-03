'use strict';

/**
 * Chaves de torneio (regras puras). Times são números (0 = melhor colocado na semeadura); BYE = vaga vazia.
 * Cada jogo: { id, side, round, slots: [a, b], winTo, loseTo, winner, score, n }
 */
const BYE = -1;
const TBD = null;

const node = (id, side, round, extra = {}) => ({ id, side, round, slots: [TBD, TBD], winTo: null, loseTo: null, winner: null, score: null, n: null, ...extra });

/** Ordem de semeadura: 1 e 2 só se encontram na final. */
function seedOrder(size) {
  let o = [0];
  while (o.length < size) { const n = o.length * 2; o = o.flatMap((s) => [s, n - 1 - s]); }
  return o;
}

function winnersSide(teams) {
  let size = 2;
  while (size < teams) size *= 2;
  const order = seedOrder(size).map((s) => (s < teams ? s : BYE));
  const rounds = [];
  for (let r = 1, n = size / 2; n >= 1; r++, n /= 2) rounds.push(Array.from({ length: n }, (_, i) => node(`w${r}.${i}`, 'w', r)));
  rounds[0].forEach((m, i) => { m.slots = [order[i * 2], order[i * 2 + 1]]; });
  for (let r = 0; r + 1 < rounds.length; r++) rounds[r].forEach((m, i) => { m.winTo = [rounds[r + 1][i >> 1].id, i % 2]; });
  return { size, rounds };
}

function single(teams, { third = false } = {}) {
  const { rounds } = winnersSide(teams);
  const list = rounds.flat();
  if (third && rounds.length >= 2 && teams >= 4) {
    const t = node('3', '3', rounds.length);
    rounds.at(-2).forEach((m, i) => { m.loseTo = ['3', i]; });
    list.push(t);
  }
  return list;
}

function double(teams) {
  const { size, rounds } = winnersSide(teams);
  const k = rounds.length;
  const losers = [];
  for (let r = 1; r <= 2 * (k - 1); r++) losers.push(Array.from({ length: size / 2 ** (Math.ceil(r / 2) + 1) }, (_, i) => node(`l${r}.${i}`, 'l', r)));
  const final = node('gf', 'f', 1);
  rounds.at(-1)[0].winTo = ['gf', 0];
  if (k === 1) rounds[0][0].loseTo = ['gf', 1];
  else {
    rounds[0].forEach((m, i) => { m.loseTo = [losers[0][i >> 1].id, i % 2]; });
    for (let w = 1; w < k; w++) {
      const target = losers[2 * w - 1];
      // quem cai de rodadas alternadas entra pelo outro lado, para adiar revanches
      rounds[w].forEach((m, i) => { m.loseTo = [target[w % 2 ? target.length - 1 - i : i].id, 1]; });
    }
    losers.forEach((round, r) => round.forEach((m, i) => {
      if (r + 1 === losers.length) m.winTo = ['gf', 1];
      else m.winTo = r % 2 === 0 ? [losers[r + 1][i].id, 0] : [losers[r + 1][i >> 1].id, i % 2];
    }));
  }
  return [...rounds.flat(), ...losers.flat(), final];
}

/** Todos contra todos (método do círculo). */
function roundRobin(teams) {
  const ids = Array.from({ length: teams }, (_, i) => i);
  if (teams % 2) ids.push(BYE);
  const out = [];
  for (let r = 1; r < ids.length; r++) {
    for (let i = 0; i < ids.length / 2; i++) {
      const [a, b] = [ids[i], ids[ids.length - 1 - i]];
      if (a !== BYE && b !== BYE) out.push(node(`r${r}.${i}`, 'r', r, { slots: [a, b] }));
    }
    ids.splice(1, 0, ids.pop());
  }
  return out;
}

function standings(t) {
  const s = Array.from({ length: t.teams }, (_, i) => ({ team: i, wins: 0, losses: 0, diff: 0, byes: 0, played: [] }));
  for (const m of t.nodes) {
    if (m.winner === null) continue;
    const [a, b] = m.slots;
    if (b === BYE) { s[a].wins++; s[a].byes++; continue; }
    const loser = m.winner === a ? b : a;
    s[m.winner].wins++;
    s[loser].losses++;
    const d = m.score ? Math.abs(m.score[0] - m.score[1]) : 1;
    s[m.winner].diff += d;
    s[loser].diff -= d;
    s[a].played.push(b);
    s[b].played.push(a);
  }
  const beat = (x, y) => t.nodes.some((m) => m.winner === x && m.slots.includes(y));
  return s.sort((x, y) => y.wins - x.wins || y.diff - x.diff || (beat(x.team, y.team) ? -1 : beat(y.team, x.team) ? 1 : 0) || x.team - y.team);
}

/** Próxima rodada do suíço: parecidos se enfrentam, sem repetir adversário enquanto der. */
function swissRound(t, round) {
  let list = standings(t);
  const out = [];
  if (list.length % 2) {
    const bye = [...list].reverse().find((x) => !x.byes) || list.at(-1);
    list = list.filter((x) => x !== bye);
    out.push(node(`s${round}.b`, 's', round, { slots: [bye.team, BYE], winner: bye.team }));
  }
  let budget = 20_000;
  const pair = (rest, strict) => {
    if (!rest.length) return [];
    const [a, ...others] = rest;
    for (const b of others) {
      if (budget-- <= 0) return null;
      if (strict && a.played.includes(b.team)) continue;
      const tail = pair(others.filter((x) => x !== b), strict);
      if (tail) return [[a.team, b.team], ...tail];
    }
    return null;
  };
  const pairs = pair(list, true) || (budget = 20_000, pair(list, false));
  pairs.forEach((p, i) => out.push(node(`s${round}.${i}`, 's', round, { slots: p })));
  return out;
}
const swissRounds = (teams) => Math.max(1, Math.ceil(Math.log2(teams)));

/** Cria o torneio. */
function create(format, teams, { third = false } = {}) {
  if (teams < 2) throw new Error('São necessários pelo menos 2 times.');
  const t = { format, teams, third, nodes: [] };
  if (format === 'double') t.nodes = double(teams);
  else if (format === 'round') t.nodes = roundRobin(teams);
  else if (format === 'swiss') t.nodes = swissRound(t, 1);
  else t.nodes = single(teams, { third });
  settle(t);
  return t;
}

const get = (t, id) => t.nodes.find((m) => m.id === id);
function put(t, to, team) {
  if (!to) return;
  const m = get(t, to[0]);
  m.slots[to[1]] = team;
}

/** Resolve as vagas vazias e, no suíço, cria a próxima rodada. */
function settle(t) {
  for (let again = true; again;) {
    again = false;
    for (const m of t.nodes) {
      if (m.winner !== null || m.slots.includes(TBD) || !m.slots.includes(BYE)) continue;
      const w = m.slots[0] === BYE ? m.slots[1] : m.slots[0];
      m.winner = w;
      put(t, m.winTo, w);
      put(t, m.loseTo, BYE);
      again = true;
    }
  }
  if (t.format === 'swiss' && t.nodes.every((m) => m.winner !== null)) {
    const round = Math.max(...t.nodes.map((m) => m.round));
    if (round < swissRounds(t.teams)) t.nodes.push(...swissRound(t, round + 1));
  }
}

/** Registra o resultado de um jogo. */
function report(t, id, winner, score = null) {
  const m = get(t, id);
  if (!m) throw new Error('Jogo não encontrado.');
  if (m.winner !== null) throw new Error('Este jogo já tem resultado.');
  if (m.slots.includes(TBD) || !m.slots.includes(winner) || winner === BYE) throw new Error('Este time não está neste jogo.');
  m.winner = winner;
  m.score = score;
  const loser = m.slots.find((x) => x !== winner);
  put(t, m.winTo, winner);
  put(t, m.loseTo, loser);
  // final dupla: se quem veio da chave de baixo vencer, cada um tem uma derrota e joga-se mais uma
  if (m.id === 'gf' && m.slots[1] === winner && !get(t, 'gf2')) t.nodes.push(node('gf2', 'f', 2, { slots: [...m.slots] }));
  settle(t);
}

/** Jogos prontos para começar. Em pontos corridos e suíço, só a rodada atual. */
function ready(t) {
  const open = t.nodes.filter((m) => m.winner === null && !m.slots.includes(TBD) && !m.slots.includes(BYE));
  if (!open.length || !['round', 'swiss'].includes(t.format)) return open;
  const r = Math.min(...open.map((m) => m.round));
  return open.filter((m) => m.round === r);
}
const finished = (t) => t.nodes.every((m) => m.winner !== null);

/** Colocação final dos times, do campeão ao último conhecido. */
function placing(t) {
  if (t.format === 'round' || t.format === 'swiss') return standings(t).map((s) => s.team);
  const final = get(t, 'gf2') || get(t, 'gf') || t.nodes.filter((m) => m.side === 'w').at(-1);
  const out = [final.winner, final.slots.find((x) => x !== final.winner)];
  const third = get(t, '3');
  if (third?.winner >= 0 && third) out.push(third.winner, third.slots.find((x) => x !== third.winner));
  // os demais: quem foi eliminado mais tarde vem antes
  const lost = t.nodes.filter((m) => m.winner !== null && !m.loseTo && m !== final && m.side !== 'f' && m.side !== '3')
    .sort((a, b) => b.round - a.round).map((m) => m.slots.find((x) => x !== m.winner));
  for (const x of lost) if (x !== BYE && x !== undefined && !out.includes(x)) out.push(x);
  for (let i = 0; i < t.teams; i++) if (!out.includes(i)) out.push(i);
  return out.filter((x) => x !== BYE && x !== undefined);
}

function title(t, m) {
  if (m.side === '3') return 'Disputa de 3º lugar';
  if (m.side === 'f') return m.id === 'gf2' ? 'Grande final, jogo extra' : 'Grande final';
  if (m.side === 'l') return `Repescagem, rodada ${m.round}`;
  if (m.side === 'r' || m.side === 's') return `Rodada ${m.round}`;
  const last = Math.max(...t.nodes.filter((x) => x.side === 'w').map((x) => x.round));
  const left = last - m.round;
  const name = ['Final', 'Semifinal', 'Quartas de final', 'Oitavas de final'][left] || `Rodada ${m.round}`;
  return t.format === 'double' ? `${left === 0 ? 'Final da chave principal' : name}` : name;
}

module.exports = { BYE, TBD, create, report, ready, finished, placing, standings, title, get, settle };
