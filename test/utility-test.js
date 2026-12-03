'use strict';
// Utilitário: cargos, filas, partidas, MMR, aposta e torneio, num Discord falso.
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');
const assert = require('node:assert');
process.env.VANTIS_BOT_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'vbot-util-')); delete process.env.DATABASE_URL;
const { Collection, PermissionsBitField, PermissionFlagsBits: P, ChannelType } = require('discord.js');
const src = (m) => require(path.join(__dirname, '..', 'src', m));
const storage = src('storage'), L = src('licensing'), D = src('utility/data'), R = src('utility/roles'), Qc = src('utility/qconfig'), Qz = src('utility/queue'), S = src('utility/stats'), T = src('utility/tournament'), G = src('utility/logic'), backup = src('backup');

let seq = 500000000000000000n;
const nid = () => String(++seq);
const OWNER = '100000000000000000';
function mkGuild() {
  const g = { id: nid(), name: 'Teste', ownerId: OWNER, memberCount: 300, channels: { cache: new Collection() }, roles: { cache: new Collection() }, members: { cache: new Collection() }, voiceStates: { cache: new Collection() } };
  g.client = { user: { id: '300000000000000000' }, users: { fetch: async (id) => g.members.cache.get(id)?.user || Promise.reject(new Error('x')) } };
  g.roles.cache.set(g.id, { id: g.id, name: '@everyone', managed: false, position: 0, rawPosition: 0, permissions: new PermissionsBitField(0n), colors: { primaryColor: 0 } });
  g.roles.everyone = g.roles.cache.get(g.id); g.roles.fetch = async () => g.roles.cache;
  g.members.me = { id: g.client.user.id, permissions: new PermissionsBitField(P.Administrator), roles: { cache: new Collection(), highest: { position: 50 } } };
  g.members.fetch = async (x) => { const id = typeof x === 'object' ? x.user : x; const m = g.members.cache.get(id); if (!m) throw Object.assign(new Error('x'), { code: 10007 }); return m; };
  g.channels.fetch = async (id) => (id ? g.channels.cache.get(id) || null : g.channels.cache);
  g.role = (name, perms = 0n, position = 5) => { const r = { id: nid(), name, managed: false, position, rawPosition: position, permissions: new PermissionsBitField(perms), colors: { primaryColor: 0 } }; g.roles.cache.set(r.id, r); return r.id; };
  g.chan = (name, type = ChannelType.GuildText) => {
    const c = { id: nid(), name, type, guild: g, rawPosition: 0, parentId: null, isThread: () => false, members: new Collection(), permissionOverwrites: { cache: new Collection(), edit: async () => {}, delete: async () => {} }, sent: [] };
    c.messages = { cache: new Collection(), fetch: async (id) => c.messages.cache.get(id) || Promise.reject(new Error('x')) };
    c.send = async (p) => { const m = { id: nid(), channel: c, guild: g, payload: p, reactions: { cache: new Collection() }, reacted: [], edit: async (x) => { m.payload = x; return m; }, delete: async () => c.messages.cache.delete(m.id), react: async (e) => m.reacted.push(e) }; c.messages.cache.set(m.id, m); c.sent.push(m); return m; };
    c.delete = async () => { g.channels.cache.delete(c.id); };
    g.channels.cache.set(c.id, c); return c;
  };
  g.channels.create = async (o) => { const c = g.chan(o.name, o.type); c.opts = o; return c; };
  g.member = (perms = 0n, id = nid()) => {
    const roles = new Collection();
    const m = { id, guild: g, nickname: null, displayName: `j${id.slice(-4)}`, user: { id, username: `j${id.slice(-4)}`, bot: false, send: async () => {} }, permissions: new PermissionsBitField(perms), send: async () => {},
      roles: { cache: roles, highest: { position: 1 }, add: async (x) => [x].flat().forEach((r) => roles.set(r, {})), remove: async (x) => [x].flat().forEach((r) => roles.delete(r)) }, setNickname: async (n) => { m.nickname = n; } };
    g.members.cache.set(id, m); return m;
  };
  g.member(P.Administrator, OWNER);
  return g;
}
const click = async (g, userId, customId, values) => {
  const out = [];
  const i = { customId, values, guild: g, user: { id: userId }, deferUpdate: async () => {}, deferReply: async () => {}, editReply: async (p) => out.push(p.content), followUp: async (p) => out.push(p.content), reply: async (p) => out.push(p.content) };
  const used = (await R.onComponent(i)) || (await Qz.onComponent(i));
  assert.ok(used, customId);
  return out.join('\n');
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  await storage.init();
  L.grantUser(OWNER, 300, 'x', 'annual', 'mod');
  L.addExtraSlot(OWNER, 300, 'x', null, 'mod');
  const g = mkGuild();
  L.clearActiveCache();
  const u = D.data(g.id);

  // ================================================================ cargos
  const [azul, verde, roxo, vip] = ['Azul', 'Verde', 'Roxo', 'VIP'].map((n) => g.role(n));
  const staff = g.role('Staff', P.KickMembers), high = g.role('Alto', 0n, 60);
  const ch = g.chan('cargos');
  const panel = (extra = {}) => ({ name: 'Cores', channelId: ch.id, options: [{ roleId: azul, emoji: '🔵', label: 'Azul' }, { roleId: verde, emoji: '🟢' }, { roleId: roxo, emoji: '🟣' }], ...extra });
  for (const bad of [{ options: [] }, { options: [{ roleId: staff }] }, { options: [{ roleId: high }] }, { options: [{ roleId: g.id }] }, { options: [{ roleId: azul }, { roleId: azul }] }, { options: [{ roleId: azul, emoji: 'xx' }] }, { image: 'http://x' }, { name: ' ' }, { mode: 'reactions', options: [{ roleId: azul }] }, { mode: 'reactions', options: [{ roleId: azul, emoji: '🔵' }, { roleId: verde, emoji: '🔵' }] }, { channelId: '1' }, { requiredRoleIds: ['123456789012345678'] }]) assert.throws(() => R.saveNew(g, panel(bad)), Error, JSON.stringify(bad));
  const p = R.saveNew(g, panel());
  await R.publish(g, p.id); assert.equal(ch.sent.length, 1); assert.equal(ch.sent[0].payload.components[0].components.length, 3);
  await R.publish(g, p.id); assert.equal(ch.sent.length, 1); // atualiza a mesma mensagem
  const a = g.member();
  const has = (m, r) => m.roles.cache.has(r);
  assert.match(await click(g, a.id, `vr|${p.id}|${azul}`), /recebeu/); assert.ok(has(a, azul));
  assert.match(await click(g, a.id, `vr|${p.id}|${azul}`), /perdeu/); assert.ok(!has(a, azul));
  assert.match(await click(g, a.id, `vr|${p.id}|${staff}`), /Nada mudou/); assert.ok(!has(a, staff)); // cargo fora do painel
  // comportamentos
  R.update(g, p.id, panel({ behavior: 'unique' }));
  await click(g, a.id, `vr|${p.id}|${azul}`); await click(g, a.id, `vr|${p.id}|${verde}`); assert.ok(has(a, verde) && !has(a, azul));
  R.update(g, p.id, panel({ behavior: 'add' })); await click(g, a.id, `vr|${p.id}|${verde}`); assert.ok(has(a, verde));
  R.update(g, p.id, panel({ behavior: 'remove' })); await click(g, a.id, `vr|${p.id}|${verde}`); assert.ok(!has(a, verde));
  // limite, exigido, bloqueado
  R.update(g, p.id, panel({ max: 1 })); await click(g, a.id, `vr|${p.id}|${azul}`); assert.match(await click(g, a.id, `vr|${p.id}|${verde}`), /máximo de 1/); assert.ok(!has(a, verde));
  R.update(g, p.id, panel({ requiredRoleIds: [vip] })); assert.match(await click(g, a.id, `vr|${p.id}|${verde}`), /não pode/);
  a.roles.cache.set(vip, {}); R.update(g, p.id, panel({ blockedRoleIds: [vip] })); assert.match(await click(g, a.id, `vr|${p.id}|${verde}`), /não pode/); a.roles.cache.delete(vip);
  // o cargo ganhou permissão de equipe depois de publicado: não é mais dado
  g.roles.cache.get(verde).permissions = new PermissionsBitField(P.Administrator); R.list(g.id)[0].blockedRoleIds = [];
  assert.match(await click(g, a.id, `vr|${p.id}|${verde}`), /não pode ser dado/); assert.ok(!has(a, verde)); g.roles.cache.get(verde).permissions = new PermissionsBitField(0n);
  // menu: alterna só o que foi escolhido
  R.update(g, p.id, panel({ mode: 'select' })); await R.publish(g, p.id);
  await click(g, a.id, `vr|${p.id}|menu`, [verde, roxo]); assert.ok(has(a, verde) && has(a, roxo) && has(a, azul));
  await click(g, a.id, `vr|${p.id}|menu`, [roxo]); assert.ok(has(a, verde) && !has(a, roxo));
  // reações
  R.update(g, p.id, panel({ mode: 'reactions', behavior: 'unique' })); await R.publish(g, p.id); const rm = ch.sent.at(-1); assert.equal(rm.reacted.length, 3);
  a.roles.cache.clear(); const gone = [];
  const react = (e, add, who = a) => R.onReaction({ emoji: { id: null, name: e }, message: { id: rm.id, guild: g, reactions: { cache: new Collection([['🔵', { emoji: { name: '🔵' }, users: { remove: async () => gone.push('🔵') } }]]) } }, users: { remove: async () => gone.push(e) } }, { id: who.id, bot: false, send: async () => {} }, add);
  await react('🔵', true); assert.ok(has(a, azul)); await react('🟢', true); assert.ok(has(a, verde) && !has(a, azul)); assert.deepEqual(gone, ['🔵']);
  await react('🟢', false); assert.ok(!has(a, verde)); await react('😀', true); assert.deepEqual(gone, ['🔵', '😀']);
  // prazo
  R.update(g, p.id, panel({ tempMinutes: 10 })); await click(g, a.id, `vr|${p.id}|${azul}`); assert.equal(u.tempRoles.length, 1);
  await R.tick(g, Date.now() + 5 * 60_000); assert.ok(has(a, azul));
  a.roles.remove = async () => { throw Object.assign(new Error('500'), { code: 0 }); }; await R.tick(g, Date.now() + 11 * 60_000); assert.equal(u.tempRoles.length, 1); // falhou: tenta depois
  a.roles.remove = async (x) => [x].flat().forEach((r) => a.roles.cache.delete(r)); await R.tick(g, Date.now() + 30 * 60_000); assert.ok(!has(a, azul)); assert.equal(u.tempRoles.length, 0);
  await R.remove(g, p.id); assert.equal(R.list(g.id).length, 0);

  // ================================================================ filas
  const qch = g.chan('fila'), res = g.chan('resultados'), rank = g.chan('ranking');
  await assert.rejects(Qz.createQueue(g, { channelId: '1', name: 'x', teamSize: 1 }));
  await assert.rejects(Qz.createQueue(g, { channelId: qch.id, name: 'x', teamSize: 0 }));
  const q = await Qz.createQueue(g, { channelId: qch.id, name: '2x2', teamSize: 2, numTeams: 2 });
  const set = async (o) => { Qc.update(q.cfg, o, g, D.roleProblem); await Qz.configChanged(g, q); };
  for (const bad of [{ teamSize: 99 }, { name: '' }, { color: 'red' }, { image: 'http://a' }, { teamModes: [] }, { rankRoles: [{ roleId: staff, min: 0, max: 10 }] }, { rankRoles: [{ roleId: azul, min: 10, max: 5 }] }, { gameRoleId: staff }, { mmrMinOn: true, mmrMin: 10, mmrMaxOn: true, mmrMax: 5 }, { betOptions: ['101%'] }, { betOptions: [] }, { bestOf: 2 }, { tourPrizes: ['80', '30'] }, { nada: 1 }, { maps: ['x | http://y'] }, { joinLabel: '' }, { betMin: 10, betMax: 5 }, { requiredRoleIds: ['123456789012345678'] }]) {
    const before = JSON.stringify(q.cfg); assert.throws(() => Qc.update(q.cfg, bad, g, D.roleProblem), Error, JSON.stringify(bad)); assert.equal(JSON.stringify(q.cfg), before);
  }
  const players = Array.from({ length: 8 }, () => g.member());
  const joinAll = async (n = 4, list = players) => { for (const x of list.slice(0, n)) await click(g, x.id, `vq|j|${q.id}`); };
  const live = () => u.matches[0];
  const act = (m, who, a1, arg = '', values) => click(g, who, `vq|m|${m.n}|${a1}|${arg}`, values);
  const expire = async (m) => { m.deadline = 1; await Qz.tick(g); };
  const base = { readyMode: 'off', teamModes: ['random'], reshuffle: false, createVoice: false, resultsChannelId: res.id, leaderboardChannelId: rank.id, deleteSeconds: 0, rematch: true };

  // entrar, sair, requisitos
  await set({ ...base });
  await click(g, players[0].id, `vq|j|${q.id}`); assert.match(await click(g, players[0].id, `vq|j|${q.id}`), /já está/);
  await click(g, players[0].id, `vq|l|${q.id}`); assert.equal(q.players.length, 0); assert.match(await click(g, players[0].id, `vq|l|${q.id}`), /não está/);
  await set({ locked: true }); assert.match(await click(g, players[0].id, `vq|j|${q.id}`), /fechada/); await set({ locked: false });
  await set({ requiredRoleIds: [vip] }); assert.match(await click(g, players[0].id, `vq|j|${q.id}`), /precisa/); await set({ requiredRoleIds: [], mmrGate: true, gateMin: 2000 }); assert.match(await click(g, players[0].id, `vq|j|${q.id}`), /MMR/); await set({ mmrGate: false });
  Qz.ban(g, players[0].id, { until: Date.now() + 1e6, reason: 'r' }); assert.match(await click(g, players[0].id, `vq|j|${q.id}`), /não pode/); Qz.unban(g, players[0].id);
  // cheia ao mesmo tempo: uma partida só, ninguém duplicado
  await Promise.all(players.slice(0, 5).map((x) => click(g, x.id, `vq|j|${q.id}`)));
  assert.equal(u.matches.length, 1); assert.equal(live().players.length, 4); assert.equal(q.players.length, 1); assert.equal(new Set([...live().players, ...q.players.map((x) => x.id)]).size, 5);
  let m = live(); assert.equal(m.phase, 'play');
  assert.match(await click(g, m.players[0], `vq|j|${q.id}`), /em uma partida/);
  // canal temporário não entra no backup
  assert.ok(D.isTempChannel(g.id, m.textId)); const bk = await backup.createBackup(g, {}); assert.ok(!bk.channels.some((c) => c.id === m.textId));
  // votação: maioria de 4 = 3
  const [p0, p1, p2] = m.players;
  assert.match(await act(m, players[7].id, 'win', 0), /Só quem está/);
  await act(m, p0, 'win', 0); await act(m, p0, 'win', 0); await act(m, p1, 'win', 0); assert.equal(u.matches.length, 1);
  await act(m, p2, 'win', 0); assert.equal(u.matches.length, 0);
  let rec = u.history[0]; assert.equal(rec.winner, 0); assert.equal(rec.changes[rec.teams[0][0]], 25); assert.equal(rec.changes[rec.teams[1][0]], -25);
  assert.equal(S.peek(g.id, q, rec.teams[0][0]).mmr, 1025); assert.equal(rank.sent.length, 1); assert.equal(res.sent.length, 1);
  await Qz.tick(g); assert.ok(!g.channels.cache.has(m.textId)); // canal apagado
  assert.ok(D.isTempChannel(g.id, m.textId)); // e o evento de apagar não vira backup
  // corrigir o resultado
  await Qz.correctResult(g, rec.n, { winner: 1 }); assert.equal(S.peek(g.id, q, rec.teams[0][0]).mmr, 975); assert.equal(S.peek(g.id, q, rec.teams[1][0]).wins, 1); assert.equal(S.peek(g.id, q, rec.teams[0][0]).wins, 0);
  await Qz.correctResult(g, rec.n, { winner: 'cancel' }); assert.equal(S.peek(g.id, q, rec.teams[0][0]).mmr, 1000); await Qz.correctResult(g, rec.n, { winner: 0 }); assert.equal(S.peek(g.id, q, rec.teams[0][0]).mmr, 1025);
  // revanche: todos aceitam
  for (const id of rec.teams.flat()) await click(g, id, `vq|again|${rec.n}`);
  assert.equal(u.matches.length, 1); assert.deepEqual(live().teams, rec.teams); await Qz.setWinner(g, live().n, 1, OWNER); assert.equal(S.peek(g.id, q, rec.teams[1][0]).wins, 1);
  assert.match(await click(g, rec.teams[0][0], `vq|again|${rec.n}`), /já começou/);
  // recalcular: trocar o vencedor da primeira refaz a segunda, como se sempre tivesse sido assim
  const second = u.history[0];
  await Qz.correctResult(g, rec.n, { winner: 1, recalc: true });
  const fresh = { a: { mmr: 1000 }, b: { mmr: 1000 }, c: { mmr: 1000 }, d: { mmr: 1000 } };
  const ids = rec.teams; const st = Object.fromEntries(ids.flat().map((id) => [id, { mmr: 1000, streak: 0 }]));
  for (const w of [1, 1]) { const ch2 = G.mmrChanges(ids, w, st, q.cfg); for (const id of ids.flat()) st[id].mmr += ch2[id]; }
  for (const id of ids.flat()) assert.equal(S.peek(g.id, q, id).mmr, st[id].mmr);
  assert.equal(second.winner, 1); assert.ok(fresh);
  await Qz.correctResult(g, rec.n, { replace: { out: ids[0][0], in: players[7].id }, recalc: true }); assert.equal(S.peek(g.id, q, players[7].id).losses, 1); assert.equal(S.games(S.peek(g.id, q, ids[0][0])), 1);
  S.reset(g.id, q, {}); u.history.length = 0; Qz.clearQueue(g, q);

  // confirmação por botão: quem falta é trocado, bloqueado; sem reserva, cancela e devolve
  await set({ readyMode: 'button', dodgeMmr: 5 });
  await joinAll(5); m = live(); assert.equal(m.phase, 'ready');
  for (const id of m.players.slice(0, 3)) await act(m, id, 'ready');
  const absent = m.players[3];
  await expire(m); assert.equal(m.phase, 'ready'); assert.ok(!m.players.includes(absent)); assert.ok(m.players.includes(players[4].id)); assert.ok(Qz.banOf(g.id, absent)); assert.equal(S.peek(g.id, q, absent).mmr, 995);
  await expire(m); assert.equal(u.matches.length, 0); assert.equal(q.players.length, 3); assert.equal(u.history.length, 0); // cancelada, devolvidos
  u.bans = {}; Qz.clearQueue(g, q);
  // confirmação por voz
  await set({ readyMode: 'voice' }); await joinAll(); m = live(); assert.ok(m.lobbyId);
  for (const id of m.players) await Qz.onVoice({ channelId: null }, { id, channelId: m.lobbyId, guild: g });
  assert.equal(m.phase, 'play'); await Qz.setWinner(g, m.n, 'cancel', OWNER); await set({ readyMode: 'off' });

  // votação de times, capitães, escolha, sorteio de novo, mapas
  const mmr = [1400, 1300, 1100, 1000]; players.slice(0, 4).forEach((x, i) => S.setPlayer(g.id, q, x.id, { mmr: mmr[i] }));
  await set({ teamModes: ['balanced', 'captains'] }); await joinAll(); m = live(); assert.equal(m.phase, 'teams');
  await act(m, m.players[0], 'mode', 'balanced'); await expire(m); assert.equal(m.phase, 'play');
  const sumOf = (t) => G.sum(t.map((id) => S.peek(g.id, q, id).mmr)); assert.equal(sumOf(m.teams[0]), sumOf(m.teams[1])); await Qz.setWinner(g, m.n, 'cancel', OWNER);
  await set({ teamModes: ['captains'], firstPick: 'low' }); await joinAll(); m = live(); assert.equal(m.phase, 'draft'); assert.deepEqual(m.captains, [players[0].id, players[1].id]);
  assert.match(await act(m, players[0].id, 'pick', '', [players[2].id]), /sua vez/);
  await act(m, players[1].id, 'pick', '', [players[3].id]); assert.equal(m.phase, 'play'); assert.deepEqual(m.teams, [[players[0].id, players[2].id], [players[1].id, players[3].id]]); await Qz.setWinner(g, m.n, 'cancel', OWNER);
  await set({ teamModes: ['choose'] }); await joinAll(); m = live(); await act(m, players[0].id, 'team', 0); await act(m, players[1].id, 'team', 0); assert.match(await act(m, players[2].id, 'team', 0), /cheio/); await expire(m); assert.ok(m.teams.every((t) => t.length === 2)); await Qz.setWinner(g, m.n, 'cancel', OWNER);
  await set({ teamModes: ['random'], reshuffle: true, maps: ['A', 'B | https://x.y/z.png', 'C', 'D'], mapBans: true }); await joinAll(); m = live(); assert.equal(m.phase, 'reshuffle');
  for (const id of m.players.slice(0, 3)) await act(m, id, 'again', 'n'); assert.equal(m.phase, 'bans');
  await act(m, m.teams[0][0], 'ban', '', ['A']); await act(m, m.teams[1][0], 'ban', '', ['B']); assert.equal(m.phase, 'map'); assert.deepEqual([...m.mapPool], ['C', 'D']);
  const c = m.mapVote.indexOf('C'); for (const id of m.players.slice(0, 3)) await act(m, id, 'map', c); assert.equal(m.map, 'C'); assert.equal(m.phase, 'play');
  await Qz.setWinner(g, m.n, 'cancel', OWNER); await set({ maps: [], mapBans: false, reshuffle: false });

  // troca de jogador, MVP, tempo esgotado, melhor de 3
  await set({ mvp: true, mmrMvpBonus: 10 }); await joinAll(); m = live(); const out = m.players[0]; await Qz.substitute(g, m.n, out, players[6].id); assert.ok(m.teams.flat().includes(players[6].id) && !m.players.includes(out));
  for (const id of m.players.slice(0, 3)) await act(m, id, 'win', 1); assert.equal(m.phase, 'mvp'); assert.match(await act(m, m.players[0], 'mvp', '', [m.players[0]]), /em você/);
  const star = m.teams[1][0]; for (const id of m.players.filter((x) => x !== star)) await act(m, id, 'mvp', '', [star]); await act(m, star, 'mvp', '', [m.teams[1][1]]);
  assert.equal(u.history[0].mvp, star); assert.equal(S.peek(g.id, q, star).mvp, 1); await set({ mvp: false });
  await joinAll(); m = live(); await act(m, m.players[0], 'win', 1); await expire(m); assert.equal(u.history[0].winner, 1);
  await joinAll(); m = live(); await expire(m); assert.equal(u.history[0].winner, 'tie');
  await set({ bestOf: 3, winPercent: 1 }); await joinAll(); m = live(); const before = S.peek(g.id, q, m.teams[0][0]).mmr;
  await act(m, m.players[0], 'win', 0); assert.deepEqual(m.score, [1, 0]); assert.equal(m.phase, 'play'); await act(m, m.players[0], 'win', 1); await act(m, m.players[0], 'win', 0);
  assert.equal(u.history[0].winner, 0); assert.deepEqual(u.history[0].score, [2, 1]); assert.equal(S.peek(g.id, q, u.history[0].teams[0][0]).mmr - u.history[0].before[u.history[0].teams[0][0]].mmr, u.history[0].changes[u.history[0].teams[0][0]]); assert.ok(before); await set({ bestOf: 1, winPercent: 51 });

  // cargos por MMR e posição, apelido, perda de MMR
  const [bronze, ouro, top] = ['Bronze', 'Ouro', 'Top'].map((n) => g.role(n));
  S.reset(g.id, q, {}); await set({ rankRoles: [{ roleId: bronze, min: 0, max: 1000 }, { roleId: ouro, min: 1000, max: 9999 }], topRoles: [{ roleId: top, top: 1 }], mmrInName: true });
  await joinAll(); m = live(); await Qz.setWinner(g, m.n, 0, OWNER); const win = g.members.cache.get(u.history[0].teams[0][0]), lose = g.members.cache.get(u.history[0].teams[1][0]);
  assert.ok(has(win, ouro) && !has(win, bronze)); assert.ok(has(lose, bronze) && !has(lose, ouro)); assert.match(win.nickname, /^\(1025\) j/);
  await Qz.correctResult(g, u.history[0].n, { winner: 1 }); assert.ok(has(win, bronze) && !has(win, ouro)); assert.match(win.nickname, /^\(975\) j\d+$/); // não acumula prefixo
  await set({ mmrInName: false, rankRoles: [], topRoles: [], decayDays: 1, decayAmount: 10 });
  S.setPlayer(g.id, q, lose.id, { mmr: 1005 }); S.bucket(g.id, q)[lose.id].lastAt = 1; u.decayAt = 0; S.decay(g.id); assert.equal(S.peek(g.id, q, lose.id).mmr, 1000); await set({ decayDays: 0 });

  // ================================================================ aposta
  S.reset(g.id, q, {}); await set({ betOn: true, betMode: 'percent', betPercent: 10, pointsWin: 0 });
  players.slice(0, 4).forEach((x, i) => S.setPlayer(g.id, q, x.id, { pts: [500, 400, 300, 0][i] }));
  const pts = (id) => S.peek(g.id, q, id).pts;
  const total = () => G.sum(players.map((x) => pts(x.id)));
  await joinAll(); m = live(); assert.equal(m.phase, 'bet');
  const poorest = Math.min(...m.teams.map((t) => G.sum(t.map(pts)))); assert.equal(m.betOptions[0], Math.floor(poorest / 10)); // 10% do time com menos pontos
  let t0 = total();
  await act(m, m.teams[0][0], 'bet', m.betOptions[0]); await act(m, m.teams[0][1], 'bet', m.betOptions[0]); assert.equal(m.phase, 'bet'); // só um time aceitou
  await act(m, m.teams[1][0], 'bet', m.betOptions[0]); assert.equal(m.phase, 'bet'); await act(m, m.teams[1][1], 'bet', m.betOptions[0]); assert.equal(m.phase, 'play');
  const stake = m.bet; const wt = m.teams[0].map((id) => [id, pts(id)]); await Qz.setWinner(g, m.n, 0, OWNER);
  assert.equal(G.sum(wt.map(([id, b]) => pts(id) - b)), stake); assert.equal(total(), t0); assert.ok(players.every((x) => pts(x.id) >= 0)); // quem ganha leva, a soma não muda
  await Qz.correctResult(g, u.history[0].n, { winner: 1 }); assert.equal(total(), t0); assert.equal(G.sum(wt.map(([id, b]) => pts(id) - b)), -stake);
  await Qz.correctResult(g, u.history[0].n, { winner: 'cancel' }); assert.deepEqual(wt.map(([id]) => pts(id)), wt.map(([, b]) => b));
  // recusa de um time, tempo esgotado e escolha de valor
  await joinAll(); m = live(); await act(m, m.teams[1][0], 'bet', 0); await act(m, m.teams[1][1], 'bet', 0); assert.equal(m.phase, 'play'); assert.equal(m.bet, 0); await Qz.setWinner(g, m.n, 'cancel', OWNER);
  await joinAll(); m = live(); await expire(m); assert.equal(m.bet, 0); await Qz.setWinner(g, m.n, 'cancel', OWNER);
  players.slice(0, 4).forEach((x) => S.setPlayer(g.id, q, x.id, { pts: 100 }));
  await set({ betMode: 'vote', betOptions: ['50', '10%', '9999'], betMax: 150 }); await joinAll(); m = live(); assert.deepEqual([...m.betOptions], [20, 50, 150]); // 9999 vira o máximo
  assert.match(await act(m, m.players[0], 'bet', 77), /inválido/);
  for (const id of m.players) await act(m, id, 'bet', 50); assert.equal(m.bet, 50); t0 = total(); await Qz.setWinner(g, m.n, 1, OWNER); assert.equal(total(), t0); assert.deepEqual(u.history[0].teams[1].map(pts), [125, 125]);
  // sem pontos: joga sem aposta; fixo sem pedir aceite; em MMR
  players.slice(0, 4).forEach((x) => S.setPlayer(g.id, q, x.id, { pts: 0 })); await joinAll(); m = live(); assert.equal(m.phase, 'play'); assert.ok(!m.bet); await Qz.setWinner(g, m.n, 'cancel', OWNER);
  await set({ betMode: 'fixed', betFixed: 30, betAccept: false, betSource: 'mmr', betReplaceMmr: true, betMax: 0 }); S.reset(g.id, q, {}); await joinAll(); m = live(); assert.equal(m.bet, 30); await Qz.setWinner(g, m.n, 0, OWNER); assert.deepEqual(u.history[0].teams.flat().map((id) => S.peek(g.id, q, id).mmr), [1015, 1015, 985, 985]);
  // ---- cada um aposta ao entrar
  S.reset(g.id, q, {}); await set({ betSource: 'points', betReplaceMmr: false, betMode: 'entry', betMin: 10, betMax: 500 });
  assert.throws(() => Qc.update(q.cfg, { betEntryFixed: 5 }, g, D.roleProblem));
  const modalOf = async (who) => { let shown = null; const out2 = []; await Qz.onComponent({ customId: `vq|j|${q.id}`, guild: g, user: { id: who }, member: g.members.cache.get(who), showModal: async (x) => { shown = x.toJSON(); }, reply: async (p) => out2.push(p.content), deferUpdate: async () => {}, followUp: async () => {} }); return shown || out2.join(); };
  const betIn = async (who, valor) => { const out2 = []; await Qz.onComponent({ customId: `vq|bet|${q.id}`, guild: g, user: { id: who }, fields: { getTextInputValue: () => valor }, deferUpdate: async () => {}, followUp: async (p) => out2.push(p.content) }); return out2.join(); };
  const A = players.slice(0, 4).map((x) => x.id);
  A.forEach((id, i) => S.setPlayer(g.id, q, id, { pts: [1000, 300, 300, 5][i] }));
  assert.equal((await modalOf(A[0])).custom_id, `vq|bet|${q.id}`); assert.match(await modalOf(A[3]), /mínima/); // sem pontos não entra
  for (const [v, re] of [['abc', /inteiro/], ['-5', /inteiro/], ['1.5x', /inteiro/], ['5', /mínima/], ['501', /máxima/], ['', /inteiro/]]) assert.match(await betIn(A[0], v), re);
  assert.match(await betIn(A[1], '400'), /não pode apostar/); assert.equal(q.players.length, 0);
  assert.equal(await betIn(A[0], '500'), ''); assert.match(await betIn(A[0], '10'), /já está/); await betIn(A[1], '100'); await betIn(A[2], '50');
  assert.match(JSON.stringify(Qz.queueMessage(g.id, q).embeds[0].toJSON()), /aposta \*\*500/);
  S.setPlayer(g.id, q, A[3], { pts: 200 }); await betIn(A[3], '200'); m = live(); assert.equal(m.phase, 'play'); assert.deepEqual(A.map((id) => m.bets[id]), [500, 100, 50, 200]);
  t0 = G.sum(A.map(pts)); const tot = m.teams.map((t) => G.sum(t.map((id) => m.bets[id]))); const lowBet = Math.min(...tot); const b0 = Object.fromEntries(A.map((id) => [id, pts(id)])); const bets0 = { ...m.bets }; const tm = m.teams.map((t) => [...t]);
  await Qz.setWinner(g, m.n, 0, OWNER);
  assert.equal(G.sum(A.map(pts)), t0); assert.equal(G.sum(tm[0].map((id) => pts(id) - b0[id])), lowBet); for (const id of tm[1]) assert.ok(b0[id] - pts(id) <= bets0[id] && pts(id) <= b0[id]); // ninguém perde mais do que apostou
  for (const w of [1, 'tie', 'cancel', 0]) { await Qz.correctResult(g, u.history[0].n, { winner: w }); assert.equal(G.sum(A.map(pts)), t0); if (typeof w !== 'number') assert.deepEqual(A.map(pts), A.map((id) => b0[id])); }
  // sem igualar: quem perde paga tudo o que apostou
  await set({ betMatch: false }); A.forEach((id) => S.setPlayer(g.id, q, id, { pts: 1000 })); for (const [i, v] of [['0', '300'], ['1', '10'], ['2', '10'], ['3', '10']]) await betIn(A[i], v); m = live(); const lost = G.sum(m.teams[1].map((id) => m.bets[id])); const m0 = m; await Qz.setWinner(g, m.n, 0, OWNER); assert.equal(G.sum(m0.teams[0].map(pts)), 2000 + lost); await set({ betMatch: true });
  // cancelar, sair e gastar antes de começar não perde pontos; troca de jogador leva a aposta
  A.forEach((id) => S.setPlayer(g.id, q, id, { pts: 100 })); await betIn(A[0], '50'); await click(g, A[0], `vq|l|${q.id}`); assert.equal(pts(A[0]), 100);
  await betIn(A[0], '80'); S.setPlayer(g.id, q, A[0], { pts: 20 }); for (const id of A.slice(1)) await betIn(id, '30'); assert.equal(u.matches.length, 0); assert.ok(!q.players.some((x) => x.id === A[0])); // não pode mais pagar: sai
  await betIn(A[0], '20'); m = live(); S.setPlayer(g.id, q, players[5].id, { pts: 15 }); await Qz.substitute(g, m.n, A[1], players[5].id); assert.equal(m.bets[players[5].id], 15); assert.equal(m.bets[A[1]], undefined); await Qz.setWinner(g, m.n, 'cancel', OWNER); assert.deepEqual([pts(A[0]), pts(A[1]), pts(players[5].id)], [20, 100, 15]);
  // faltou na confirmação: quem confirmou volta com a mesma aposta; valor fixo não abre janela; comando e equipe
  await set({ readyMode: 'button' }); A.forEach((id) => S.setPlayer(g.id, q, id, { pts: 100 })); for (const id of A) await betIn(id, '40'); m = live(); await act(m, A[0], 'ready'); await expire(m); assert.deepEqual([...q.players.map((x) => [x.id, x.bet])], [[A[0], 40]]); u.bans = {}; await set({ readyMode: 'off', betEntryFixed: 25 }); assert.equal(q.players[0].bet, 25);
  for (const id of A.slice(1)) await click(g, id, `vq|j|${q.id}`); m = live(); assert.ok(A.every((id) => m.bets[id] === 25)); await Qz.setWinner(g, m.n, 1, OWNER); rec = u.history[0]; assert.deepEqual(rec.teams.map((t) => t.map(pts)), [[75, 75], [125, 125]]);
  for (const id of rec.teams.flat()) await click(g, id, `vq|again|${rec.n}`); m = live(); assert.equal(m.bets[A[0]], 25); await Qz.setWinner(g, m.n, 'cancel', OWNER);
  await set({ betEntryFixed: 0 }); await assert.rejects(Qz.join(g, q, players[0]), /inteiro/); await Qz.join(g, q, players[0], { bet: 30 }); await Qz.join(g, q, players[1], { force: true }); assert.deepEqual([...q.players.map((x) => x.bet)], [30, 10]); Qz.clearQueue(g, q);
  // milhares de casos: soma zero e ninguém negativo nem perde mais que a aposta
  for (let k = 0; k < 3000; k++) { const h = {}, bb = {}; const tt = Array.from({ length: 2 + (k % 2) }, (_, i) => Array.from({ length: 1 + (k % 4) }, (_x, j) => { const id = `${i}-${j}`; h[id] = Math.floor(Math.random() * 300); bb[id] = Math.floor(Math.random() * 400); return id; })); const r = G.settleEntry(tt, k % tt.length, bb, h, k % 5 > 0); assert.equal(G.sum(Object.values(r)), 0); for (const [id, d] of Object.entries(r)) assert.ok(Number.isInteger(d) && h[id] + d >= 0 && -d <= bb[id]); }
  await set({ betOn: false, betMode: 'percent', betMin: 1, betMax: 0 });

  // ================================================================ reinício, erro do Discord, fila parada
  await joinAll(); m = live(); await storage.flush(); const raw = JSON.parse(fs.readFileSync(path.join(process.env.VANTIS_BOT_DATA_DIR, 'guilds', `util-${g.id}.json`), 'utf8')); assert.equal(raw.util.matches[0].n, m.n); await Qz.setWinner(g, m.n, 'cancel', OWNER);
  const oldCreate = g.channels.create; g.channels.create = async () => { throw new Error('sem permissão'); }; const err = console.error; console.error = () => {};
  await set({ createVoice: true, readyMode: 'voice' }); await joinAll(); m = live(); assert.equal(m.textId, qch.id); for (const id of [...m.players]) await act(m, id, 'ready'); assert.equal(m.phase, 'play'); await Qz.setWinner(g, m.n, 'cancel', OWNER); g.channels.create = oldCreate; console.error = err; assert.ok(g.channels.cache.has(qch.id));
  await set({ createVoice: false, readyMode: 'off' });
  await joinAll(2); q.players[0].at = 1; await Qz.tick(g); assert.equal(q.players.length, 1); q.touchedAt = 1; q.players[0].at = Date.now(); await Qz.tick(g); assert.equal(q.players.length, 0);
  // emergência: ninguém entra nem começa
  storage.getGuildState(g.id).lockdown = { active: true }; assert.match(await click(g, players[0].id, `vq|j|${q.id}`), /emergência/); storage.getGuildState(g.id).lockdown = null;
  // sem assinatura: nada funciona
  g.ownerId = '1'; L.clearActiveCache(); g.members.cache.get(OWNER).permissions = new PermissionsBitField(0n); assert.match(await click(g, players[0].id, `vq|j|${q.id}`), /não estão ativas/); g.ownerId = OWNER; g.members.cache.get(OWNER).permissions = new PermissionsBitField(P.Administrator); L.clearActiveCache();
  await assert.rejects(Qz.substitute(g, 999, '1', '2'));

  // ================================================================ torneio
  const many = Array.from({ length: 40 }, () => g.member());
  for (const tourFormat of ['single', 'double', 'round', 'swiss']) {
    for (const [tourTeams, teamSize] of [[4, 1], [5, 2], [8, 2]]) {
      S.reset(g.id, q, {}); u.history.length = 0;
      await set({ tourOn: true, tourFormat, tourTeams, teamSize, tourEntry: 100, tourFee: 10, tourBonus: 50, tourRoleId: top, tourBestOf: 1, tourThird: true });
      const total2 = tourTeams * teamSize;
      const pool = many.slice(0, total2);
      for (const x of pool) await click(g, x.id, `vq|j|${q.id}`);
      const t = T.running(g.id, q.id); assert.ok(t, tourFormat); assert.equal(t.teams.length, tourTeams); assert.equal(t.pot, 100 * total2); assert.equal(q.players.length, 0); assert.ok(u.matches.length >= 1);
      assert.match(await click(g, pool[0].id, `vq|j|${q.id}`), /partida|torneio/);
      let guard = 0;
      while (t.status === 'running') { assert.ok(guard++ < 200); const mm = u.matches.find((x) => x.tour); assert.ok(mm, `${tourFormat} parou`); assert.ok(new Set(u.matches.flatMap((x) => x.players)).size === u.matches.flatMap((x) => x.players).length); await Qz.setWinner(g, mm.n, Math.random() < 0.5 ? 0 : 1, OWNER); }
      assert.equal(t.status, 'done'); assert.equal(u.matches.length, 0);
      const prize = G.sum(Object.values(t.prizes)); const full = Math.floor(100 * total2 * 0.9) + 50; assert.ok(prize <= full && prize > full - 10, `${prize} ${full}`);
      assert.equal(G.sum(pool.map((x) => pts(x.id))), 1000 * total2 - 100 * total2 + prize);
      for (const x of pool) assert.equal(has(x, top), t.teams[t.placing[0]].players.includes(x.id));
      assert.ok(JSON.stringify(T.view(t, q).toJSON()).length < 6000);
    }
  }
  // ---- modalidade pelo número de inscritos
  for (const [n, want] of [[7, null], [8, 2], [9, 2], [10, 2], [11, 2], [12, 3], [13, 3], [14, 2], [15, 3], [16, 4], [17, 4], [18, 3], [20, 4], [24, 4], [27, 3], [32, 4]]) assert.equal(G.pickSize(n, [2, 3, 4], 4), want, String(n));
  for (let n = 8; n <= 64; n++) { const s = G.pickSize(n, [2, 3, 4], 4); assert.ok(Math.floor(n / s) >= 4 && n % s <= 1, String(n)); } // no máximo 1 pessoa fica de fora
  assert.throws(() => Qc.update(q.cfg, { tourOn: true, tourAuto: true, tourSizes: [] }, g, D.roleProblem));
  assert.throws(() => Qc.update(q.cfg, { tourAuto: true, tourSizes: ['4'], tourMinTeams: 10, tourMaxPlayers: 20 }, g, D.roleProblem));
  S.reset(g.id, q, {}); await set({ tourAuto: true, tourSizes: ['2', '3', '4'], tourMinTeams: 4, tourMaxPlayers: 32, tourWaitMinutes: 10, tourEntry: 0, tourFormat: 'single', tourName: 'T {modalidade}', afkMinutes: 0, resetMinutes: 0 });
  const enter = async (n, from = 0) => { for (const x of many.slice(from, from + n)) await click(g, x.id, `vq|j|${q.id}`); };
  const playAll = async (tt) => { let k = 0; while (tt.status === 'running') { assert.ok(k++ < 200); const mm = u.matches.find((x) => x.tour); assert.ok(mm); await Qz.setWinner(g, mm.n, k % 2, OWNER); } };
  await enter(7); assert.ok(!q.tourAt); assert.match(JSON.stringify(Qz.queueMessage(g.id, q).embeds[0].toJSON()), /Faltam \*\*1\*\*/);
  await enter(1, 7); assert.ok(q.tourAt > Date.now()); const at = q.tourAt; await enter(1, 8); assert.equal(q.tourAt, at); // quem entra depois não reinicia a espera
  await click(g, many[0].id, `vq|l|${q.id}`); assert.ok(q.tourAt); await click(g, many[1].id, `vq|l|${q.id}`); assert.equal(q.tourAt, 0); await enter(2); assert.ok(q.tourAt > 0);
  await Qz.tick(g); assert.ok(!T.running(g.id, q.id)); q.tourAt = 1; await Qz.tick(g);
  let au = T.running(g.id, q.id); assert.equal(au.teamSize, 2); assert.equal(au.teams.length, 4); assert.equal(au.name, 'T 2v2'); assert.equal(q.players.length, 1); await playAll(au); // 9 inscritos: 2v2, sobra 1 para o próximo
  Qz.clearQueue(g, q); await enter(12); q.tourAt = 1; await Qz.tick(g); au = T.running(g.id, q.id); assert.equal(au.teamSize, 3); assert.ok(au.teams.every((x) => x.players.length === 3)); await playAll(au);
  await enter(16); q.tourAt = 1; await Qz.tick(g); au = T.running(g.id, q.id); assert.equal(au.teamSize, 4); assert.equal(u.matches[0].players.length, 8); await playAll(au);
  await enter(32); au = T.running(g.id, q.id); assert.equal(au.teams.length, 8); assert.match(T.view(au, q).toJSON().description, /4v4/); await playAll(au); // cheio: começa na hora
  await enter(5); await Qz.forceStart(g, q); au = T.running(g.id, q.id); assert.deepEqual([au.teamSize, au.teams.length], [2, 2]); await T.cancel(g, q, au); Qz.clearQueue(g, q);
  await set({ tourAutoStart: false }); await enter(10); assert.equal(q.tourAt, 0); Qz.clearQueue(g, q); await set({ tourAuto: false, tourAutoStart: true });

  // sem pontos para a inscrição; ausência; jogo manual; cancelar devolve; melhor de 3
  S.reset(g.id, q, {}); await set({ tourFormat: 'single', tourTeams: 4, teamSize: 1, tourEntry: 100, tourBestOf: 3, readyMode: 'button', winPercent: 100 });
  S.setPlayer(g.id, q, many[30].id, { pts: 50 }); assert.match(await click(g, many[30].id, `vq|j|${q.id}`), /inscrição/);
  for (const x of many.slice(0, 4)) await click(g, x.id, `vq|j|${q.id}`);
  let t = T.running(g.id, q.id); assert.equal(u.matches.length, 2);
  m = u.matches[0]; await act(m, m.teams[1][0], 'ready'); const noShow = m.teams[0][0]; const mmrBefore = S.peek(g.id, q, noShow).mmr; await expire(m); // só o segundo apareceu
  assert.equal(S.peek(g.id, q, noShow).mmr, mmrBefore); assert.ok(!Qz.banOf(g.id, noShow)); assert.equal(u.matches.length, 1);
  m = u.matches[0]; for (const id of m.players) await act(m, id, 'ready'); assert.equal(m.phase, 'play');
  for (let k = 0; k < 2; k++) for (const id of m.players) if (u.matches.includes(m)) await act(m, id, 'win', 0);
  assert.deepEqual(u.history[0].score, [2, 0]); assert.ok(u.matches.length >= 1); // avançou para final e 3º lugar
  assert.match(await act(u.matches[0], u.matches[0].players[0], 'win', 'tie'), /etapa|vencer/);
  await T.cancel(g, q, t); assert.equal(t.status, 'canceled'); assert.equal(u.matches.length, 0); assert.ok(many.slice(0, 4).every((x) => pts(x.id) === 1000));
  await set({ readyMode: 'off', tourAutoMatches: false, tourAutoStart: false, tourBestOf: 1 }); for (const x of many.slice(0, 4)) await click(g, x.id, `vq|j|${q.id}`); assert.ok(!T.running(g.id, q.id)); assert.match(await click(g, many[5].id, `vq|j|${q.id}`), /cheio/);
  await Qz.forceStart(g, q); t = T.running(g.id, q.id); assert.equal(u.matches.length, 0);
  await T.report(g, q, t, 'w1.0', 0, OWNER); await assert.rejects(T.report(g, q, t, 'w1.0', 0, OWNER)); await assert.rejects(T.report(g, q, t, 'w2.0', 0, OWNER));
  await T.startReady(g, q, t); assert.equal(u.matches.length, 1); await Qz.setWinner(g, u.matches[0].n, 'cancel', OWNER); assert.equal(u.matches.length, 0); await T.startReady(g, q, t); await Qz.setWinner(g, u.matches[0].n, 1, OWNER);
  await T.report(g, q, t, 'w2.0', 1, OWNER); await T.report(g, q, t, '3', 0, OWNER); assert.equal(t.status, 'done');
  await assert.rejects(Qz.deleteQueue(g, 'nada')); await Qz.deleteQueue(g, q.id); assert.equal(u.queues.length, 0);

  await wait(1400); await storage.flush();
  console.log('UTILITÁRIO OK: cargos, filas, partidas, MMR, aposta e torneio');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
