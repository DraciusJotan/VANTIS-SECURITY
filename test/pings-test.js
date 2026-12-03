'use strict';
// Sistema de ping do Normalize: painel já publicado, /chamar e /canal-ping, num Discord falso.
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');
const assert = require('node:assert');
process.env.VANTIS_BOT_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'vbot-ping-')); delete process.env.DATABASE_URL;
const { Collection, PermissionsBitField, PermissionFlagsBits: P } = require('discord.js');
const storage = require('../src/storage'), L = require('../src/licensing'), N = require('../src/pings');

const OWNER = '100000000000000000';
let seq = 500000000000000000n;
const nid = () => String(++seq);
function mkGuild(id) {
  const g = { id, name: 'T', ownerId: OWNER, channels: { cache: new Collection() }, roles: { cache: new Collection() }, members: { cache: new Collection() } };
  g.members.me = { roles: { highest: { position: 50 } } };
  g.members.fetch = async (x) => g.members.cache.get(x);
  g.role = (perms = 0n, position = 5) => { const r = { id: nid(), managed: false, position, permissions: new PermissionsBitField(perms) }; g.roles.cache.set(r.id, r); return r.id; };
  g.chan = () => { const c = { id: nid(), sent: [], send: async (p) => c.sent.push(p) }; g.channels.cache.set(c.id, c); return c; };
  g.member = (perms = 0n, mid = nid()) => { const roles = new Collection(); const m = { id: mid, permissions: new PermissionsBitField(perms), roles: { cache: roles, add: async (r) => roles.set(r, {}), remove: async (r) => roles.delete(r) } }; g.members.cache.set(mid, m); return m; };
  return g;
}
const run = async (guild, member, commandName, opts) => { let out; await N.handle({ guild, member, commandName, deferReply: async () => {}, editReply: async (p) => { out = p.content; }, options: { getString: (k) => opts[k] ?? null, getChannel: (k) => opts[k] ?? null } }); return out; };
const click = async (guild, user, customId) => { let out; const used = await N.onButton({ customId, guild, user, deferReply: async () => {}, editReply: async (p) => { out = p.content; } }); return used ? out : false; };

(async () => {
  await storage.init();
  L.grantUser(OWNER, 300, 'x', 'annual', 'mod');
  const g = mkGuild(N.GUILD_ID), other = mkGuild(nid());
  const admin = g.member(P.Administrator, OWNER), player = g.member(), staff = g.member(P.ManageMessages);
  L.clearActiveCache();
  assert.deepEqual(N.buildCommands().map((c) => c.name), ['chamar', 'canal-ping']);
  // dados gravados pela versão anterior
  const spar = g.chan(), tor = g.chan(), q = g.chan();
  const roles = Object.fromEntries(Object.keys(N.CALLS).map((k) => [k, g.role()]));
  storage.getGuildState(`util-${g.id}`).util = { queues: [{}], normalize: { roles, channels: { spar: spar.id, torneio: tor.id }, panel: 'p1', calls: {} } };
  // painel
  assert.match(await click(g, player, `vr|p1|${roles.spar}`), /recebeu/); assert.ok(player.roles.cache.has(roles.spar));
  assert.match(await click(g, player, `vr|p1|${roles.spar}`), /perdeu/); assert.ok(!player.roles.cache.has(roles.spar));
  assert.match(await click(g, player, `vr|p1|${g.role()}`), /não está mais ativo/); // cargo que não é do painel
  g.roles.cache.get(roles.evento).permissions = new PermissionsBitField(P.Administrator);
  assert.match(await click(g, player, `vr|p1|${roles.evento}`), /Não consegui/); assert.equal(player.roles.cache.size, 0);
  g.roles.cache.get(roles.aviso).position = 60; assert.match(await click(g, player, `vr|p1|${roles.aviso}`), /Não consegui/);
  assert.equal(await click(g, player, 'outro|x'), false);
  assert.match(await click(other, player, `vr|p1|${roles.spar}`), /não está mais ativo/);
  // chamadas
  assert.match(await run(g, player, 'chamar', { tipo: 'spar', mensagem: 'bora @everyone' }), /enviada/); assert.deepEqual(spar.sent[0].allowedMentions, { roles: [roles.spar], users: [] });
  assert.match(await run(g, player, 'chamar', { tipo: 'spar' }), /há pouco/);
  assert.match(await run(g, player, 'chamar', { tipo: 'torneio' }), /equipe/); assert.match(await run(g, staff, 'chamar', { tipo: 'torneio' }), /enviada/);
  assert.match(await run(g, player, 'chamar', { tipo: 'queue' }), /canal-ping/);
  assert.match(await run(g, player, 'canal-ping', { tipo: 'queue', canal: q }), /administradores/);
  assert.match(await run(g, admin, 'canal-ping', { tipo: 'queue', canal: q }), /Pronto/); assert.match(await run(g, player, 'chamar', { tipo: 'queue' }), /enviada/); assert.equal(q.sent.length, 1);
  N.state(g).calls.spar = 1; const send = spar.send; spar.send = async () => { throw new Error('x'); }; assert.match(await run(g, player, 'chamar', { tipo: 'spar' }), /Não consegui/); spar.send = send; assert.match(await run(g, player, 'chamar', { tipo: 'spar' }), /enviada/); // falhou: não gasta o intervalo
  assert.match(await run(other, player, 'chamar', { tipo: 'spar' }), /não existe/);
  await storage.flush();
  console.log('PINGS OK: painel, /chamar e /canal-ping');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
