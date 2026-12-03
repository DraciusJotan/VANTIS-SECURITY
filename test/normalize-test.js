'use strict';
// Servidor Normalize: montagem, apostas fora do painel, chamadas. Usa o Discord falso do utility-test.
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
process.env.BET_GUILD_IDS = '';
const file = path.join(__dirname, 'utility-test.js');
const head = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n').split('(async () => {\n  await storage.init')[0];
const body = `
const N = src('utility/normalize'), API = src('utility/api');
(async () => {
  await storage.init();
  L.grantUser(OWNER, 300, 'x', 'annual', 'mod');
  const g = mkGuild(); g.channels.cache.delete(g.id); g.roles.cache.delete(g.id); const old = g.id; g.id = '1575328405828796558';
  g.roles.cache.set(g.id, { id: g.id, name: '@everyone', managed: false, position: 0, permissions: new PermissionsBitField(0n) });
  g.roles.create = async (o) => { const id = g.role(o.name, 0n, 5); Object.assign(g.roles.cache.get(id), { mentionable: o.mentionable }); return g.roles.cache.get(id); };
  const other = mkGuild(); assert.ok(N.allowed(g) && !N.allowed(other) && old);
  const names = N.buildCommands().map((c) => c.name); assert.deepEqual(names, ['montar', 'aposta', 'chamar']);
  const admin = g.members.cache.get(OWNER); const player = g.member(); const staffer = g.member(P.ManageMessages);
  const run = async (commandName, opts, member = admin, guild = g) => { let out; await N.handle({ guild, member, commandName, deferReply: async () => {}, editReply: async (p) => { out = p.content; }, options: { getString: (k) => opts[k] ?? null, getBoolean: (k) => opts[k] ?? null, getChannel: (k) => opts[k] ?? null } }); return out; };

  // só neste servidor, só administrador, e prévia não cria nada
  assert.match(await run('montar', { confirmar: true }, other.members.cache.get(OWNER), other), /não existe/); assert.equal(D.data(other.id).queues.length, 0);
  assert.match(await run('montar', { confirmar: true }, player), /administradores/);
  const before = [g.channels.cache.size, g.roles.cache.size];
  const spar = g.chan('⚔️・spar'); // já existe, com enfeite no nome
  assert.match(await run('montar', {}), /prévia/); assert.deepEqual([g.channels.cache.size - 1, g.roles.cache.size], before);
  const qch = g.chan('queue-chat');
  const neat = g.chan('⊱⧽3v3'); const cat = await g.channels.create({ name: '⌞ Apostas⌝', type: 4 }); const bet3ch = g.chan('⊱⧽3v3'); bet3ch.parentId = cat.id; // há um 3v3 do NeatQueue fora da categoria
  assert.match(await run('montar', { confirmar: true, canal_queue: qch }), /fila Aposta 3v3/);
  const s = N.state(g); const u = D.data(g.id);
  assert.equal(s.channels.spar, spar.id); assert.equal(s.channels.bet3, bet3ch.id); assert.ok(!Object.values(s.channels).includes(neat.id)); assert.equal(new Set(['bet3', 'bet4', 'tour2', 'tour3', 'tour4'].map((k) => s.channels[k])).size, 5); assert.equal(s.cats.bets, cat.id); assert.equal(u.queues.length, 5); assert.equal(Object.keys(s.roles).length, 6); assert.equal(u.panels.length, 1);
  assert.ok(Object.values(s.roles).every((id) => g.roles.cache.get(id).mentionable === false));
  const size = [g.channels.cache.size, g.roles.cache.size, u.queues.length, u.panels.length];
  assert.match(await run('montar', { confirmar: true }), /Nada novo/); assert.deepEqual([g.channels.cache.size, g.roles.cache.size, u.queues.length, u.panels.length], size); // rodar de novo não duplica
  // algo falhou: diz o que foi e completa depois
  Qz.clearQueue(g, u.queues[0]); await Qz.deleteQueue(g, s.queues.bet3); g.channels.cache.delete(s.channels.bet3); const create = g.channels.create; g.channels.create = async () => { throw new Error('sem permissão'); };
  assert.match(await run('montar', { confirmar: true }), /Não deu certo[^]*Apostas › 3v3/); g.channels.create = create; assert.match(await run('montar', { confirmar: true }), /fila Aposta 3v3/);

  // cargos: só clicando
  await click(g, player.id, 'vr|' + s.panel + '|' + s.roles.spar); assert.ok(player.roles.cache.has(s.roles.spar));

  // aposta fora do painel
  const view = API.view(g); const text = JSON.stringify(view);
  assert.deepEqual(view.queues.map((q) => q.cfg.name), ['Torneio 2v2', 'Torneio 3v3', 'Torneio 4v4']); assert.ok(!/aposta/i.test(JSON.stringify(view.spec)) && !/"bet/.test(text) && !/Aposta/.test(JSON.stringify(view.queues)));
  const bet2 = Qz.getQueue(g.id, s.queues.bet3); const tour = Qz.getQueue(g.id, s.queues.tour2);
  const api = async (m, p, b = {}) => (await API.handle(g, p.split('/'), m, b, OWNER)).status;
  assert.equal(await api('PATCH', 'queues/' + bet2.id, { name: 'x' }), 404); assert.equal(await api('DELETE', 'queues/' + bet2.id), 404); assert.equal(await api('PATCH', 'queues/' + tour.id, { betOn: true }), 400); assert.equal(await api('PATCH', 'queues/' + tour.id, { txtBet: 'x' }), 400);
  assert.equal(await api('POST', 'queues', { name: 'c', channelId: qch.id, teamSize: 1, numTeams: 2, copyFrom: bet2.id }), 404); assert.equal(tour.cfg.betOn, false); assert.equal(await api('PATCH', 'queues/' + tour.id, { tourTeams: 4 }), 200);
  assert.deepEqual([tour.cfg.tourAuto, [...tour.cfg.tourSizes]], [true, ['2']]);
  assert.ok(!/aposta/i.test(JSON.stringify(src('utility/commands').buildUtilityCommands())));

  // o link não está no código: é definido por comando e vai também para o torneio
  assert.ok(!/https/.test(bet2.cfg.details) && !fs.readFileSync(path.join(__dirname, '..', 'src', 'utility', 'normalize.js'), 'utf8').includes('LinkCode'));
  assert.match(await run('aposta', { campo: 'link', valor: 'https://exemplo.test/ps' }), /5 fila/); assert.match(tour.cfg.details, /exemplo/);
  // fila de aposta completa, com o link e os pontos divididos entre 2v2 e 3v3
  const four = Array.from({ length: 6 }, () => g.member());
  const bet = async (q, id, v) => { const out = []; await Qz.onComponent({ customId: 'vq|bet|' + q.id, guild: g, user: { id }, fields: { getTextInputValue: () => v }, deferUpdate: async () => {}, followUp: async (p) => out.push(p.content) }); return out.join(); };
  assert.match(await bet(bet2, four[0].id, '5'), /mínima/);
  for (const [i, x] of four.entries()) await bet(bet2, x.id, String([100, 200, 50, 50, 100, 100][i]));
  let m = u.matches[0]; assert.equal(m.phase, 'ready'); for (const id of m.players) await click(g, id, 'vq|m|' + m.n + '|ready|'); for (const id of m.players.slice(0, 4)) await click(g, id, 'vq|m|' + m.n + '|mode|balanced'); assert.equal(m.phase, 'play');
  assert.ok(g.channels.cache.get(m.textId).sent.some((x) => JSON.stringify(x.payload).includes('https://exemplo.test/ps')));
  await Qz.setWinner(g, m.n, 0, OWNER); const bet3 = Qz.getQueue(g.id, s.queues.bet4);
  assert.equal(G.sum(four.map((x) => S.peek(g.id, bet2, x.id).pts)), 6000); assert.equal(S.peek(g.id, bet3, four[0].id).pts, S.peek(g.id, bet2, four[0].id).pts); assert.notEqual(S.peek(g.id, bet2, four[0].id).pts, 1000);
  assert.equal(API.view(g).history.length, 0); assert.equal(await api('POST', 'matches/' + m.n, { winner: 'tie' }), 404);
  // ajustes
  assert.match(await run('aposta', { campo: 'betMin', valor: '50' }), /2 fila/); assert.deepEqual([bet2.cfg.betMin, bet3.cfg.betMin], [50, 50]);
  for (const [campo, valor] of [['betMin', 'abc'], ['betMax', '10'], ['link', 'http://x'], ['betOn', 'talvez'], ['pointsStart', '-1']]) assert.ok(!/Pronto/.test(await run('aposta', { campo, valor })), campo);
  await run('aposta', { campo: 'link', valor: 'https://x.y/z' }); assert.match(bet3.cfg.details, /x\\.y/); assert.match(await run('aposta', { campo: 'betMin', valor: '1' }, player), /administradores/);

  // chamadas: cargo certo, canal certo, intervalo e só a equipe nos avisos
  assert.match(await run('chamar', { tipo: 'spar', mensagem: 'bora @everyone' }, player), /enviada/); const sent = spar.sent.at(-1).payload; assert.deepEqual(sent.allowedMentions, { roles: [s.roles.spar], users: [] });
  assert.match(await run('chamar', { tipo: 'spar' }, player), /há pouco/); assert.match(await run('chamar', { tipo: 'queue' }, player), /enviada/); assert.equal(qch.sent.length, 1);
  assert.match(await run('chamar', { tipo: 'torneio' }, player), /equipe/); assert.match(await run('chamar', { tipo: 'torneio' }, staffer), /enviada/);
  s.calls.spar = 1; const send = spar.send; spar.send = async () => { throw new Error('x'); }; assert.match(await run('chamar', { tipo: 'spar' }, player), /Não consegui/); spar.send = send; assert.match(await run('chamar', { tipo: 'spar' }, player), /enviada/); // falhou: não gasta o intervalo
  const two = await Promise.all([run('chamar', { tipo: 'aposta' }, player), run('chamar', { tipo: 'aposta' }, staffer)]); assert.equal(two.filter((x) => /enviada/.test(x)).length, 1);
  await wait(1400); await storage.flush();
  console.log('NORMALIZE OK: montagem, aposta fora do painel e chamadas');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
`;
const m = new Module(__filename, module);
m.filename = __filename;
m.paths = module.paths;
m._compile(head + body, __filename);
