'use strict';
// Teste de ponta a ponta de todos os fluxos de pagamento, com várias contas e servidores.
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');
const assert = require('node:assert');
const BOT = require('node:path').resolve(__dirname, '..');
process.env.VANTIS_BOT_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'vbot-pay-'));
delete process.env.DATABASE_URL; delete process.env.BOT_OWNER_IDS; delete process.env.BOT_OWNER_USERNAMES; delete process.env.PAYMENT_MANAGER_USERNAMES;
const { Collection, PermissionsBitField, PermissionFlagsBits: P } = require(BOT + '/node_modules/discord.js');
const req = (m) => require(path.join(BOT, 'src', m));
const storage = req('storage'), L = req('licensing');
const { startDashboard } = req('dashboard/server');

const U = {
  owner: { id: '681164190756503582', username: 'j9sncgoat' },
  partner: { id: '1571715928604020817', username: 'xgonh' },
  admin: { id: '100000000000000003', username: 'adminzinho' },
  member: { id: '100000000000000004', username: 'membro' },
  admin2: { id: '100000000000000005', username: 'chutador' },
  outsider: { id: '100000000000000006', username: 'estranho' },
};
const users = new Collection(Object.values(U).map((u) => [u.id, { ...u, globalName: u.username, bot: false, displayAvatarURL: () => '' }]));

function mkGuild(id, name, admins, members = []) {
  const g = { id, name, ownerId: '199999999999999999', memberCount: 10, iconURL: () => null, features: [], verificationLevel: 1,
    channels: { cache: new Collection() }, roles: { cache: new Collection() }, members: { cache: new Collection() } };
  g.channels.fetch = async () => g.channels.cache;
  g.roles.fetch = async () => g.roles.cache;
  const everyone = { id, name: '@everyone', managed: false, position: 0, rawPosition: 0, permissions: new PermissionsBitField(0n), colors: { primaryColor: 0 } };
  g.roles.cache.set(id, everyone); g.roles.everyone = everyone;
  const add = (u, perms) => g.members.cache.set(u.id, { id: u.id, user: users.get(u.id), permissions: new PermissionsBitField(perms), roles: { cache: new Collection(), highest: { position: 0 } } });
  admins.forEach((u) => add(u, P.Administrator));
  members.forEach((u) => add(u, 0n));
  g.members.fetch = async (uid) => (typeof uid === 'string' ? g.members.cache.get(uid) || Promise.reject(new Error('x')) : g.members.cache);
  g.members.me = { id: 'bot', permissions: new PermissionsBitField(P.Administrator), roles: { highest: { position: 99 } } };
  return g;
}
const G1 = mkGuild('200000000000000001', 'Cliente', [U.admin, U.admin2], [U.member]);
const G2 = mkGuild('200000000000000002', 'Do Dono', [U.owner, U.admin]);
const G3 = mkGuild('200000000000000003', 'Do Sócio', [U.partner, U.admin]);
const client = { user: { id: '300000000000000000', displayAvatarURL: () => '' }, isReady: () => true,
  guilds: { cache: new Collection([[G1.id, G1], [G2.id, G2], [G3.id, G3]]) },
  users: { cache: users, fetch: async (id) => users.get(id) || Promise.reject(new Error('x')) } };

// OAuth falso: o "code" é o nome da conta.
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, opts) => {
  if (String(url).includes('/oauth2/token')) return new Response(JSON.stringify({ access_token: new URLSearchParams(opts.body).get('code') }));
  if (String(url).includes('/users/@me')) { const u = U[opts.headers.Authorization.split(' ')[1]]; return new Response(JSON.stringify({ id: u.id, username: u.username, global_name: u.username, avatar: null })); }
  return realFetch(url, opts);
};

const PORT = 3998, BASE = `http://localhost:${PORT}`;
async function login(who) {
  const l = await realFetch(`${BASE}/login`, { redirect: 'manual' });
  const state = new URL(l.headers.get('location')).searchParams.get('state');
  const cb = await realFetch(`${BASE}/callback?code=${who}&state=${state}`, { redirect: 'manual', headers: { cookie: `vs_state=${state}` } });
  const sid = cb.headers.getSetCookie().find((c) => c.startsWith('vs_session=')).split(';')[0];
  const call = async (method, p, body, { csrf = true } = {}) => {
    const r = await realFetch(BASE + p, { method, redirect: 'manual', headers: { cookie: sid, ...(csrf ? { 'x-requested-with': 'vantis-dashboard' } : {}), ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const ct = r.headers.get('content-type') || '';
    return { status: r.status, data: ct.includes('json') ? await r.json() : await r.text() };
  };
  return call;
}

let n = 0;
const ok = (msg) => console.log(`  ok ${String(++n).padStart(2, '0')}  ${msg}`);

(async () => {
  await storage.init();
  startDashboard(client, { port: PORT, host: '127.0.0.1', baseUrl: BASE, clientSecret: 'x' });
  await new Promise((r) => setTimeout(r, 300));
  const owner = await login('owner'), partner = await login('partner'), admin = await login('admin');
  const member = await login('member'), admin2 = await login('admin2'), outsider = await login('outsider');
  let r;

  console.log('Acesso e permissões');
  assert.equal((await owner('GET', '/api/me')).data.isOwner, true); ok('j9sncgoat vê a aba Pagamento');
  assert.equal((await partner('GET', '/api/me')).data.isOwner, true); ok('xgonh vê a aba Pagamento');
  assert.equal((await admin('GET', '/api/me')).data.isOwner, false); ok('admin comum não vê a aba Pagamento');
  assert.equal((await admin('GET', '/api/owner')).status, 403); ok('admin comum recebe 403 na API de pagamento');
  assert.equal((await outsider('GET', `/api/guilds/${G1.id}`)).status, 403); ok('quem não é admin do servidor não vê o servidor');
  assert.equal((await member('GET', `/api/guilds/${G1.id}`)).status, 403); ok('membro sem Administrador não vê o servidor');
  assert.equal((await owner('POST', '/api/owner/keys', { plan: 'monthly' }, { csrf: false })).status, 403); ok('gerar key sem o cabeçalho do painel (CSRF) é recusado');

  console.log('Servidores liberados sem key');
  assert.notEqual((await owner('GET', `/api/guilds/${G2.id}`)).data.locked, true); ok('servidor em que o dono é admin: liberado');
  assert.notEqual((await partner('GET', `/api/guilds/${G3.id}`)).data.locked, true); ok('servidor em que o xgonh é admin: liberado');
  r = await admin('GET', `/api/guilds/${G2.id}`);
  assert.equal(r.data.license.owner, true); ok('outro admin no servidor do dono também vê como liberado');
  r = await admin('POST', `/api/guilds/${G2.id}/license`, { code: 'VNTS-AAAA-BBBB-CCCC' });
  assert.equal(r.status, 400); ok('key inexistente é recusada mesmo em servidor do dono');

  console.log('Servidor sem assinatura');
  r = await admin('GET', `/api/guilds/${G1.id}`);
  assert.equal(r.data.locked, true); assert.equal(r.data.config, undefined); ok('servidor de cliente começa travado e sem dados');
  assert.equal(r.data.sales.freeKeyUrl, undefined); assert.ok(!JSON.stringify(r.data).includes('work.ink')); ok('o link do work.ink não aparece no painel');
  assert.equal((await admin('PATCH', `/api/guilds/${G1.id}/config`, { joinLimit: 12 })).status, 402); ok('mudar configuração sem assinatura → 402');
  assert.equal((await admin('POST', `/api/guilds/${G1.id}/backups`, {})).status, 402); ok('criar backup sem assinatura → 402');
  assert.equal((await admin('POST', `/api/guilds/${G1.id}/unlock`)).status, 409); ok('destrancar continua permitido sem assinatura');

  console.log('Gerar keys (aba Pagamento)');
  assert.equal((await owner('POST', '/api/owner/keys', { plan: 'free' })).status, 400); ok('não dá para gerar key "grátis" pela aba Pagamento');
  assert.equal((await owner('POST', '/api/owner/keys', { plan: 'xpto' })).status, 400); ok('plano inexistente é recusado');
  assert.equal((await owner('POST', '/api/owner/keys', { plan: 'custom', days: 0 })).status, 400); ok('personalizado com 0 dias é recusado');
  r = await owner('POST', '/api/owner/keys', { plan: 'monthly', quantity: 2.7, note: 'Pix João' });
  assert.equal(r.data.keys.length, 2); ok('quantidade 2,7 gera 2 keys');
  const [kM1, kM2] = r.data.keys.map((k) => k.code);
  r = await partner('POST', '/api/owner/keys', { plan: 'semiannual' }); const kS = r.data.keys[0].code; ok('xgonh também gera keys');
  r = await owner('POST', '/api/owner/keys', { plan: 'custom', days: 7 }); const k7 = r.data.keys[0]; assert.equal(k7.days, 7); ok('key personalizada de 7 dias');
  r = await owner('POST', '/api/owner/keys', { plan: 'annual', quantity: 500 }); assert.equal(r.data.keys.length, 100); ok('no máximo 100 keys por vez');

  console.log('Ativar keys');
  r = await admin('POST', `/api/guilds/${G1.id}/license`, { code: `  ${kM1.toLowerCase()}  ` });
  assert.equal(r.status, 200); const exp1 = r.data.license.expiresAt;
  assert.ok(Math.abs(exp1 - Date.now() - 30 * 86400000) < 5000); ok('key mensal ativa 30 dias (aceita minúscula e espaços)');
  assert.notEqual((await admin('GET', `/api/guilds/${G1.id}`)).data.locked, true); ok('servidor destrava na hora');
  r = await admin('POST', `/api/guilds/${G1.id}/license`, { code: kS });
  assert.ok(Math.abs(r.data.license.expiresAt - exp1 - 180 * 86400000) < 5000); ok('semestral soma 180 dias ao que restava');
  assert.match((await admin2('POST', `/api/guilds/${G1.id}/license`, { code: kM1 })).data.error, /já foi usada/); ok('key usada não pode ser reutilizada');
  assert.equal((await owner('DELETE', `/api/owner/keys/${kM1}`)).status, 400); ok('não dá para cancelar key já usada');
  assert.equal((await owner('DELETE', `/api/owner/keys/${kM2}`)).status, 200); ok('cancela key não usada');
  assert.match((await admin('POST', `/api/guilds/${G1.id}/license`, { code: kM2 })).data.error, /cancelada/); ok('key cancelada não ativa');

  console.log('Limite de tentativas');
  for (let i = 0; i < 8; i++) await admin2('POST', `/api/guilds/${G1.id}/license`, { code: `VNTS-ZZZZ-ZZZZ-ZZ${String(i).padStart(2, 'A')}` });
  r = await admin2('POST', `/api/guilds/${G1.id}/license`, { code: k7.code });
  assert.match(r.data.error, /Muitas tentativas/); ok('após 8 keys erradas, até a certa é bloqueada por 10 min');
  assert.equal((await owner('GET', '/api/owner')).data.keys.find((k) => k.code === k7.code).redeemedAt, null); ok('a key certa não foi gasta durante o bloqueio');

  console.log('Dar dias e encerrar');
  assert.equal((await owner('POST', '/api/owner/guilds/299999999999999999/grant', { days: 5 })).status, 404); ok('dar dias para servidor em que o bot não está → 404');
  r = await owner('POST', `/api/owner/guilds/${G1.id}/grant`, { days: 10 }); assert.equal(r.status, 200); ok('dar 10 dias funciona');
  assert.equal((await owner('POST', `/api/owner/guilds/${G1.id}/grant`, { days: -3 })).status, 400); ok('dias negativos são recusados');
  r = await owner('POST', `/api/owner/guilds/${G1.id}/cancel`); assert.equal(r.status, 200);
  await owner('POST', `/api/owner/users/${U.admin.id}/cancel`); // o servidor também era coberto pela conta do admin
  assert.equal((await admin('GET', `/api/guilds/${G1.id}`)).data.locked, true); ok('encerrar assinatura trava o servidor na hora');

  console.log('Key grátis');
  r = await admin('POST', '/api/freekey/start'); assert.equal(r.data.url, 'https://work.ink/3cAn/vantis-key'); ok('botão leva ao link fixo do work.ink');
  r = await realFetch(`${BASE}/key/claim`); assert.equal(r.status, 401); ok('/key/claim sem login → pede login');
  r = await admin2('GET', '/key/claim'); assert.equal(r.status, 400); ok('/key/claim sem começar pelo painel → recusado');
  r = await admin('GET', '/key/claim'); assert.equal(r.status, 400); assert.match(r.data, /Muito rápido/); ok('voltar antes do tempo mínimo → recusado');
  await owner('PATCH', '/api/owner/settings', { freeKeyMinSeconds: 1 });
  await admin('POST', '/api/freekey/start'); await new Promise((x) => setTimeout(x, 1100));
  r = await admin('GET', '/key/claim'); const free = (r.data.match(/VNTS-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}/) || [])[0];
  assert.ok(free); ok(`key grátis entregue (${free})`);
  assert.equal((await admin('GET', '/key/claim')).status, 400); ok('a mesma volta do anúncio não gera segunda key');
  assert.equal((await admin('POST', '/api/freekey/start')).status, 429); ok('segunda key grátis no mesmo dia → recusada');
  assert.match((await admin2('POST', `/api/guilds/${G1.id}/license`, { code: free })).data.error, /Muitas tentativas|pessoal/); ok('outra pessoa não consegue usar a key grátis');
  r = await admin('POST', `/api/guilds/${G1.id}/license`, { code: free });
  const left = r.data.license.expiresAt - Date.now(); assert.ok(left > 23.9 * 3600000 && left <= 24 * 3600000); ok('key grátis ativa 24h');
  const ov = (await owner('GET', '/api/owner')).data;
  assert.ok(!ov.keys.some((k) => k.plan === 'free')); assert.equal(ov.freeStats.last24h, 1); ok('keys grátis não poluem a lista; aparecem só na contagem');

  console.log('Configurações de venda');
  r = await owner('PATCH', '/api/owner/settings', { freeKeyUrl: 'https://golpe.example/roubo', prices: { monthly: 'R$ 19,90' } });
  assert.equal(r.status, 200); assert.equal(r.data.settings.freeKeyUrl, undefined); assert.equal(r.data.settings.prices.monthly, 'R$ 19,90');
  assert.equal((await admin('POST', '/api/freekey/start')).status, 429);
  assert.equal(L.freeKeyUrl(), 'https://work.ink/3cAn/vantis-key'); ok('tentar trocar o link pela API é ignorado; o link continua o mesmo');
  assert.equal((await owner('PATCH', '/api/owner/settings', { buyDiscordUrl: 'https://golpe.example' })).status, 400); ok('convite de venda inválido é recusado');
  assert.equal((await owner('PATCH', '/api/owner/settings', { buyDiscordUrl: 'https://discord.gg/vantis' })).status, 200); ok('convite do Discord válido é salvo');
  assert.equal((await admin('PATCH', '/api/owner/settings', { prices: { monthly: 'R$ 0' } })).status, 403); ok('admin comum não muda preços');
  r = await admin('GET', `/api/guilds/${G1.id}`); assert.equal(r.data.sales.buyDiscordUrl, undefined); assert.equal(r.data.sales.prices.monthly, 'R$ 19,90'); ok('cliente vê o preço novo e não recebe mais o link de venda pelo Discord');
  await owner('PATCH', '/api/owner/settings', { freeKeyEnabled: false });
  assert.equal((await admin2('POST', '/api/freekey/start')).status, 400); ok('key grátis desligada → botão recusa');

  console.log('Cancelar plano (cliente)');
  r = await owner('POST', '/api/owner/keys', { plan: 'monthly' });
  await admin('POST', `/api/guilds/${G1.id}/license`, { code: r.data.keys[0].code }).catch(() => {});
  assert.notEqual((await admin('GET', `/api/guilds/${G1.id}`)).data.locked, true);
  assert.equal((await member('POST', `/api/guilds/${G1.id}/license/cancel`)).status, 403); ok('quem não é admin do servidor não cancela o plano');
  r = await admin('POST', `/api/guilds/${G1.id}/license/cancel`);
  assert.equal(r.status, 200); assert.equal(r.data.license.active, false); ok('admin do servidor cancela o plano');
  assert.equal((await admin('GET', `/api/guilds/${G1.id}`)).data.locked, true); ok('servidor trava na hora depois de cancelar');
  assert.equal((await admin('POST', `/api/guilds/${G1.id}/license/cancel`)).status, 400); ok('cancelar sem plano ativo é recusado');
  assert.equal((await owner('POST', `/api/guilds/${G2.id}/license/cancel`)).status, 400); ok('servidor do dono não tem plano para cancelar');
  assert.deepEqual(L.dueNotices(G1), []); ok('cancelar não dispara aviso de "assinatura expirada"');
  console.log('Termos e donos');
  r = await realFetch(`${BASE}/termos`); const termsPage = await r.text();
  assert.equal(r.status, 200);
  assert.ok(termsPage.includes('Não fazemos reembolso'));
  assert.ok(termsPage.includes('R$ 19,90'));
  ok('página /termos abre sem login, diz que não há reembolso e mostra os preços atuais');
  U.impostor = { id: '100000000000000099', username: 'j9sncgoat' };
  const impostor = await login('impostor');
  assert.equal((await impostor('GET', '/api/me')).data.isOwner, false);
  ok('alguém com o nome j9sncgoat mas outro ID não vira dono');
  console.log(`\nPAGAMENTOS: ${n} VERIFICAÇÕES OK`);
  process.exit(0);
})().catch((e) => { console.error('\nFALHOU:', e); process.exit(1); });
