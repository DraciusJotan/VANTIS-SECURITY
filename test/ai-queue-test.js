'use strict';
// Fila da análise por IA (OpenAI falsa).
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');
const assert = require('node:assert');
process.env.VANTIS_BOT_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'vbot-ai-')); delete process.env.DATABASE_URL;
process.env.OPENAI_API_KEY = 'TEST';
const { Collection, PermissionsBitField } = require('discord.js');
const src = (m) => require(path.join(__dirname, '..', 'src', m));
const ai = src('mod/ai');
ai.setRetryMs(2);
console.warn = () => {};

let calls = [], now = 0, peak = 0, gate = null, respond = null;
globalThis.fetch = async (_u, o) => {
  const input = JSON.parse(o.body).input[0];
  const id = input.image_url?.url || input.text;
  calls.push(id); now++; peak = Math.max(peak, now);
  try {
    if (gate) await gate.promise; else await new Promise((r) => setTimeout(r, 1));
    const r = respond?.(id, calls.filter((c) => c === id).length);
    if (r === 'throw') throw new Error('rede');
    if (r) return new Response('{}', { status: r.status || r, headers: r.headers });
    const bad = id.includes('bad') ? 0.99 : 0;
    return new Response(JSON.stringify({ results: [{ category_scores: { sexual: bad, hate: bad } }] }));
  } finally { now--; }
};
const reset = () => { calls = []; peak = 0; respond = null; };
const close = () => { let open; gate = { promise: new Promise((r) => { open = r; }) }; return () => { gate = null; open(); }; };
const img = (n) => `https://cdn/${n}.png`;

(async () => {
  // 30 juntas: todas analisadas, no máximo 4 ao mesmo tempo
  let miss = 0;
  let rs = await Promise.all(Array.from({ length: 30 }, (_, i) => ai.checkImage(img(`a${i}${i === 29 ? 'bad' : ''}`), { onMiss: () => miss++ })));
  assert.ok(rs.every(Boolean)); assert.equal(rs[29].nsfw, true); assert.equal(rs[0].nsfw, false);
  assert.equal(peak, 4); assert.equal(miss, 0); assert.equal(calls.length, 30);

  // a mesma imagem várias vezes = uma análise; depois vem do cache
  reset(); await Promise.all(Array.from({ length: 10 }, () => ai.checkImage(`${img('same')}?x=${Math.random()}`))); assert.equal(calls.length, 1);
  await ai.checkImage(img('same')); assert.equal(calls.length, 1);

  // tenta mais 2 vezes em 429, 500 e rede; desiste na terceira; 400 não repete
  for (const r of [429, 500, 'throw']) {
    reset(); respond = (_id, n) => (n < 3 ? r : null);
    assert.ok(await ai.checkImage(img(`retry${r}`))); assert.equal(calls.length, 3);
    reset(); miss = 0; respond = () => r;
    assert.equal(await ai.checkImage(img(`fail${r}`), { onMiss: () => miss++ }), null); assert.equal(calls.length, 3); assert.equal(miss, 1);
  }
  reset(); miss = 0; respond = () => 400; assert.equal(await ai.checkImage(img('e400'), { onMiss: () => miss++ }), null); assert.equal(calls.length, 1); assert.equal(miss, 1);
  reset(); assert.ok(await ai.checkImage(img('e400'))); // falha não fica no cache
  // respeita o "espere" da OpenAI
  reset(); respond = (_i, n) => (n < 2 ? { status: 429, headers: { 'retry-after': '1' } } : null);
  const t0 = Date.now(); await ai.checkImage(img('after')); assert.ok(Date.now() - t0 >= 950);
  assert.equal(ai.stats().jobs, 0);

  // imagens na frente dos textos
  reset(); let open = close();
  const first = [1, 2, 3, 4].map((i) => ai.checkImage(img(`hold${i}`)));
  const t = ai.checkText('texto esperando'); const i = ai.checkImage(img('vip'));
  open(); await Promise.all([...first, t, i]);
  assert.ok(calls.indexOf(img('vip')) < calls.indexOf('texto esperando'));

  // fila cheia (200): texto novo fica de fora; imagem nova toma o lugar do texto mais novo
  reset(); open = close(); const missed = [];
  const all = [];
  for (let n = 0; n < 100; n++) all.push(ai.checkImage(img(`full${n}`)));
  for (let n = 0; n < 100; n++) all.push(ai.checkText(`texto da fila ${n}`, { onMiss: () => missed.push(n) }));
  assert.equal(ai.stats().jobs, 200);
  assert.equal(await ai.checkText('texto que nao cabe', { onMiss: () => missed.push('x') }), null); assert.deepEqual(missed, ['x']);
  all.push(ai.checkImage(img('fullvip'))); await new Promise((r) => setTimeout(r, 5));
  assert.deepEqual(missed, ['x', 99]); assert.equal(ai.stats().jobs, 200);
  open(); rs = await Promise.all(all);
  assert.ok(rs.slice(0, 100).every(Boolean)); assert.ok(rs.at(-1)); assert.equal(ai.stats().jobs, 0); assert.equal(peak, 4);

  // textos com o mesmo começo não dividem o resultado
  reset(); const base = 'x'.repeat(600);
  assert.equal(await ai.checkText(`${base} ok`), null); assert.equal(await ai.checkText(`${base} bad`), 'discurso de ódio');
  // cache não cresce sem fim
  reset(); for (let n = 0; n < 2100; n += 100) await Promise.all(Array.from({ length: 100 }, (_, k) => ai.checkImage(img(`c${n + k}`))));
  assert.ok(ai.stats().cache <= 2000);

  // espera de 2 min: o que não chegou a vez sai da fila
  const { mock } = require('node:test');
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.now() });
  reset(); open = close(); miss = 0;
  const held = [1, 2, 3, 4].map((n) => ai.checkImage(img(`slow${n}`)));
  const late = ai.checkImage(img('late'), { onMiss: () => miss++ });
  mock.timers.tick(2 * 60_000 + 1);
  assert.equal(await late, null); assert.equal(miss, 1);
  mock.timers.reset(); open(); assert.ok((await Promise.all(held)).every(Boolean)); assert.equal(ai.stats().jobs, 0);

  // no automod: pega a imagem ruim e avisa no canal de logs uma vez
  const storage = src('storage'), L = src('licensing'), automod = src('mod/automod'), modConfig = src('mod/config');
  await storage.init();
  const OWNER = '100000000000000009'; const logs = []; let deleted = 0;
  const member = (id) => ({ id, user: { id, username: 'u', bot: false }, permissions: new PermissionsBitField(0n), roles: { cache: new Collection(), highest: { position: 0 } } });
  const guild = { id: '200000000000000001', name: 'T', ownerId: OWNER, client: { user: { id: '3' } }, roles: { cache: new Collection() }, members: { cache: new Collection([[OWNER, member(OWNER)]]) },
    channels: { fetch: async () => ({ isTextBased: () => true, send: async (m) => logs.push(m.embeds[0].data.title) }) } };
  L.grantUser(OWNER, 30, 'x', 'monthly', 'mod');
  Object.assign(modConfig.getMod(storage.getGuildState(guild.id)), { enabled: true, aiNsfw: true, logChannelId: '7', automodNotice: false });
  const send = (urls) => automod.onMessage({ guild, author: member('1').user, member: member('1'), content: '', channelId: '5', channel: { send: async () => ({}) }, embeds: [], mentions: { users: new Collection(), roles: new Collection() },
    attachments: new Collection(urls.map((u, n) => [n, { url: u, name: 'a.png', size: 1, contentType: 'image/png' }])), delete: async () => { deleted++; } });
  reset(); await send([img('ok1'), img('zbad')]); assert.equal(deleted, 1); assert.equal(logs.length, 0);
  respond = () => 500; await send([img('m1'), img('m2')]); await send([img('m3')]); await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual(logs, ['Parte do conteúdo não foi analisada']);
  await storage.flush();
  console.log('FILA DA IA OK: nada é ignorado por excesso, com tentativas e aviso');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
