'use strict';
// Teste de ponta a ponta de todos os fluxos de pagamento, com várias contas e servidores.
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');
const assert = require('node:assert');
const BOT = require('node:path').resolve(__dirname, '..');
process.env.VANTIS_BOT_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'vbot-acct-'));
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

const PORT = 3996, BASE = `http://localhost:${PORT}`;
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
  // ---- Mercado Pago simulado (mesmos formatos da API real) ----
  process.env.MP_ACCESS_TOKEN = 'TEST-token';
  process.env.MP_WEBHOOK_SECRET = 'segredo-webhook';
  const mpPayments = new Map(); // paymentId -> pagamento
  const mpPrefs = new Map();
  let nextPay = 9000;
  const prevFetch = globalThis.fetch;
  globalThis.fetch = async (url, opts = {}) => {
    const u = String(url);
    if (u.startsWith('https://api.mercadopago.com/')) {
      if (opts.headers?.Authorization !== 'Bearer TEST-token') return new Response(JSON.stringify({ message: 'unauthorized' }), { status: 401 });
      if (u.endsWith('/v1/orders') && opts.method === 'POST') {
        if (!opts.headers['X-Idempotency-Key']) return new Response(JSON.stringify({ errors: [{ code: 'empty_required_header' }] }), { status: 400 });
        const b = JSON.parse(opts.body);
        const sum = b.items.reduce((t, it) => t + Number(it.unit_price) * it.quantity, 0);
        if (b.type !== 'online' || b.processing_mode !== 'manual' || typeof b.total_amount !== 'string' || Math.round(sum * 100) !== Math.round(Number(b.total_amount) * 100)) {
          return new Response(JSON.stringify({ errors: [{ code: 'order_items_total_amount_mismatch' }] }), { status: 400 });
        }
        const id = `ORDTST${String(mpPrefs.size + 1).padStart(6, '0')}`;
        mpPrefs.set(id, { ...b, id, status: 'created', status_detail: 'created', currency: 'BRL', total_paid_amount: '0.00', transactions: { payments: [] } });
        return new Response(JSON.stringify({ id, status: 'created', checkout_url: `https://www.mercadopago.com.br/checkout/v1/redirect?order_id=${id}` }), { status: 201 });
      }
      const mo = u.match(/\/v1\/orders\/([A-Za-z0-9_-]+)$/);
      if (mo) { const o = mpPrefs.get(mo[1]); return o ? new Response(JSON.stringify(o)) : new Response(JSON.stringify({ errors: [{ code: 'order_not_found' }] }), { status: 404 }); }
      const m = u.match(/\/v1\/payments\/(\d+)$/);
      if (m) { const p = mpPayments.get(m[1]); return p ? new Response(JSON.stringify(p)) : new Response(JSON.stringify({ message: 'not found' }), { status: 404 }); }
    }
    return prevFetch(url, opts);
  };
  // simula o cliente pagando a order no Checkout Pro
  const pay = (orderId, { status = 'approved', amount } = {}) => {
    const o = mpPrefs.get(orderId); const paid = String(amount ?? o.total_amount);
    const ok = status === 'approved';
    Object.assign(o, ok
      ? { status: 'processed', status_detail: 'accredited', total_paid_amount: Number(paid).toFixed(2) }
      : { status: 'failed', status_detail: 'rejected_by_issuer', total_paid_amount: '0.00' });
    o.transactions.payments = [{ id: `PAY${nextPay++}`, amount: paid, paid_amount: ok ? paid : '0.00', status: o.status, status_detail: o.status_detail }];
    return orderId;
  };
  const crypto = require('node:crypto');
  const webhook = async (paymentId, { sign = true, secret = 'segredo-webhook' } = {}) => {
    const ts = String(Date.now()); const reqId = 'req-' + paymentId;
    const v1 = crypto.createHmac('sha256', secret).update(`id:${paymentId.toLowerCase()};request-id:${reqId};ts:${ts};`).digest('hex');
    return realFetch(`${BASE}/webhooks/mercadopago?type=order&data.id=${paymentId}`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-request-id': reqId, ...(sign ? { 'x-signature': `ts=${ts},v1=${v1}` } : {}) },
      body: JSON.stringify({ type: 'order', action: 'order.processed', data: { id: paymentId } }),
    });
  };
  const sleep = (ms) => new Promise((x) => setTimeout(x, ms));

  await storage.init();
  startDashboard(client, { port: PORT, host: '127.0.0.1', baseUrl: BASE, clientSecret: 'x' });
  await sleep(300);
  const owner = await login('owner'), admin = await login('admin'), admin2 = await login('admin2'), member = await login('member'), outsider = await login('outsider');
  let r;

  console.log('Assinatura por conta');
  r = await owner('POST', '/api/owner/keys', { plan: 'monthly', quantity: 3 });
  const [k1, k2, k3] = r.data.keys.map((k) => k.code);
  assert.equal((await admin('GET', `/api/guilds/${G1.id}`)).data.locked, true); ok('antes da key: servidor do cliente travado');
  r = await admin('POST', `/api/guilds/${G1.id}/license`, { code: k1 });
  assert.equal(r.status, 200); assert.equal(r.data.license.via, 'account'); ok('key ativa na CONTA de quem ativou');
  assert.notEqual((await admin('GET', `/api/guilds/${G1.id}`)).data.locked, true); ok('servidor onde ativou a key já usa a 1ª vaga');
  // o admin também é admin do G2 e G3 (servidores do dono e do sócio) e de nenhum outro
  const G4 = mkGuild('200000000000000004', 'Outro do Cliente', [U.admin]);
  client.guilds.cache.set(G4.id, G4);
  assert.notEqual((await admin('GET', `/api/guilds/${G4.id}`)).data.locked, true); ok('outro servidor dele entra SOZINHO na 2ª vaga, sem clicar');
  const G5 = mkGuild('200000000000000005', 'Só membro', [U.admin2], [U.admin]);
  client.guilds.cache.set(G5.id, G5);
  assert.equal((await admin2('GET', `/api/guilds/${G5.id}`)).data.locked, true); ok('servidor em que o assinante é só membro: NÃO fica liberado');
  r = await admin('GET', '/api/me'); assert.equal(r.data.account.active, true); ok('/api/me mostra a assinatura da conta');
  assert.equal(r.data.account.keyCode, k1); ok('aba Assinatura mostra a key paga da conta');
  assert.equal((await admin('POST', `/api/guilds/${G2.id}/license/assign`)).status, 400); ok('servidor do dono do bot não gasta vaga');
  assert.equal((await member('POST', `/api/guilds/${G1.id}/license/assign`)).status, 403); ok('quem não é admin do servidor não usa vaga nele');
  r = await admin('POST', `/api/guilds/${G4.id}/license`, { code: k2 });
  assert.ok(Math.abs(r.data.license.expiresAt - Date.now() - 60 * 86400000) < 10000); ok('segunda key soma: 60 dias na conta');
  assert.equal(r.data.account.keyCode, k1); ok('renovar NÃO cria outra key: a conta continua com uma key só');
  r = await admin2('GET', `/api/guilds/${G1.id}`);
  assert.equal(r.data.license.subscriberName, 'adminzinho'); ok('outro admin do servidor vê de quem é a assinatura que cobre');
  assert.ok(!JSON.stringify(r.data).includes(k1)); ok('outro admin NÃO vê a key de quem pagou');
  assert.equal((await admin2('POST', `/api/guilds/${G1.id}/license/cancel`)).status, 403); ok('outro admin NÃO cancela a assinatura de quem pagou');
  assert.match((await owner('POST', `/api/guilds/${G2.id}/license`, { code: k3 })).data.error, /dono do bot/); ok('dono do bot não gasta key');

  console.log('Vagas (3 por plano)');
  const G6 = mkGuild('200000000000000006', 'Terceiro', [U.admin]); client.guilds.cache.set(G6.id, G6);
  const G7 = mkGuild('200000000000000007', 'Quarto', [U.admin]); client.guilds.cache.set(G7.id, G7);
  assert.notEqual((await admin('GET', `/api/guilds/${G6.id}`)).data.locked, true); ok('3º servidor entra sozinho na 3ª vaga');
  assert.equal((await admin('GET', `/api/guilds/${G7.id}`)).data.locked, true); ok('4º servidor fica sem proteção: as 3 vagas estão em uso');
  r = await admin('POST', `/api/guilds/${G7.id}/license/assign`);
  assert.equal(r.status, 400); assert.equal(r.data.code, 'NO_SLOT'); ok('forçar o 4º servidor é recusado');
  r = await admin('GET', `/api/guilds/${G7.id}`); assert.equal(r.data.account.slots, 3); assert.equal(r.data.account.serverList.length, 3); ok('painel mostra as 3 vagas e quais servidores as usam');
  r = await owner('POST', '/api/owner/keys', { plan: 'extra', days: 30 }); const kx = r.data.keys[0].code;
  r = await admin('POST', `/api/guilds/${G7.id}/license`, { code: kx }); assert.equal(r.status, 200);
  assert.notEqual((await admin('GET', `/api/guilds/${G7.id}`)).data.locked, true); ok('servidor adicional: +1 vaga e o 4º servidor já entra nela');
  r = await admin('GET', '/api/me'); assert.equal(r.data.account.slots, 4); assert.equal(r.data.account.keyCode, k1); ok('conta tem 4 vagas e continua com a mesma key');
  r = await admin('POST', `/api/guilds/${G7.id}/license/release`, { guildId: G6.id }); assert.equal(r.status, 200);
  assert.equal((await admin('GET', `/api/guilds/${G6.id}`)).data.locked, true); ok('liberar vaga desliga aquele servidor e ele não volta sozinho');
  assert.equal((await admin('POST', `/api/guilds/${G6.id}/license/assign`)).status, 200);
  assert.notEqual((await admin('GET', `/api/guilds/${G6.id}`)).data.locked, true); ok('"Proteger este servidor" usa a vaga liberada de novo');

  console.log('Produtos: Security e Mod separados, combo');
  assert.equal((await admin('GET', '/api/me')).data.modAccount.active, false); ok('ter Security não libera o Mod');
  assert.equal(L.isActive(G1, 'mod'), false); ok('servidor com Security não tem Mod');
  r = await owner('POST', '/api/owner/keys', { plan: 'monthly', product: 'mod' }); const kMod = r.data.keys[0].code;
  assert.equal(r.data.keys[0].product, 'mod');
  r = await admin('POST', '/api/account/redeem', { code: kMod });
  assert.equal(r.status, 200); assert.equal(r.data.product, 'mod');
  assert.equal(r.data.modAccount.active, true); assert.equal(r.data.modAccount.keyCode, kMod); ok('key do Mod ativa só o Mod, com key própria');
  assert.equal(r.data.account.keyCode, k1); ok('key do Security continua a mesma');
  assert.equal(L.isActive(G1, 'mod'), true); ok('servidores do assinante entram sozinhos nas vagas do Mod');
  r = await owner('POST', '/api/owner/keys', { plan: 'extra', days: 30, product: 'mod' }); const kModX = r.data.keys[0].code;
  r = await admin('POST', '/api/account/redeem', { code: kModX });
  assert.equal(r.data.modAccount.slots, 4); assert.equal(r.data.account.slots, 4); ok('servidor adicional do Mod soma vaga só no Mod');
  r = await owner('POST', '/api/owner/keys', { plan: 'monthly', product: 'combo' }); const kCombo = r.data.keys[0].code;
  r = await member('POST', '/api/account/redeem', { code: kCombo });
  assert.equal(r.status, 200); assert.equal(r.data.account.active, true); assert.equal(r.data.modAccount.active, true); ok('key combo ativa Security e Mod de uma vez');
  assert.equal(r.data.account.keyCode, kCombo); assert.equal(r.data.modAccount.keyCode, kCombo); ok('combo: a mesma key aparece nos dois');
  assert.equal((await owner('POST', '/api/owner/keys', { plan: 'extra', days: 30, product: 'combo' })).status, 400); ok('combo não vale para servidor adicional');
  const freeMod = L.claimFreeKey(U.outsider.id, 'mod'); assert.equal(freeMod.product, 'mod');
  assert.ok(L.claimFreeKey(U.outsider.id, 'security')); ok('key grátis é separada por produto (uma de cada a cada 24h)');
  assert.throws(() => L.claimFreeKey(U.outsider.id, 'mod'), /Mod/); ok('segunda key grátis do Mod em 24h é recusada');
  r = await admin('POST', '/api/account/cancel', { product: 'mod' });
  assert.equal(r.data.modAccount.active, false); assert.equal(r.data.account.active, true); ok('cancelar o Mod não mexe no Security');

  console.log('Cancelar (conta)');
  r = await admin('POST', `/api/guilds/${G4.id}/license/cancel`); assert.equal(r.status, 200);
  assert.equal((await admin('GET', `/api/guilds/${G1.id}`)).data.locked, true);
  assert.equal((await admin('GET', `/api/guilds/${G4.id}`)).data.locked, true); ok('cancelar desliga TODOS os servidores da conta na hora');
  assert.deepEqual(L.userDueNotices().filter((n) => n.userId === U.admin.id), []); ok('cancelar não manda aviso de "expirou"');

  console.log('Aba Pagamento (contas)');
  r = await owner('POST', `/api/owner/users/${U.admin.id}/grant`, { days: 10 }); assert.equal(r.status, 200);
  assert.notEqual((await admin('GET', `/api/guilds/${G1.id}`)).data.locked, true); ok('dono dá 10 dias para a conta pela aba Pagamento');
  r = await owner('GET', '/api/owner'); const sub = r.data.subscribers.find((x) => x.userId === U.admin.id);
  assert.ok(sub && sub.active && sub.username === 'adminzinho'); ok('lista de assinantes mostra a conta e o nome');
  assert.equal((await owner('POST', `/api/owner/users/${U.admin.id}/cancel`)).status, 200);
  assert.equal((await admin('GET', `/api/guilds/${G1.id}`)).data.locked, true); ok('dono encerra a assinatura da conta');
  assert.equal((await admin('GET', '/api/owner')).status, 403); ok('cliente não acessa a aba Pagamento');

  console.log('Key grátis (conta)');
  await owner('PATCH', '/api/owner/settings', { freeKeyEnabled: true, freeKeyMinSeconds: 0 });
  await admin('POST', '/api/freekey/start');
  r = await admin('GET', '/key/claim'); const free = (r.data.match(/VNTS-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}/) || [])[0];
  assert.ok(free); r = await admin('POST', `/api/guilds/${G1.id}/license`, { code: free });
  assert.equal(r.status, 200); assert.ok(r.data.license.expiresAt - Date.now() <= 86400000 + 1000); ok('key grátis ativa 24h na conta');

  console.log('Loja (Mercado Pago simulado)');
  r = await realFetch(`${BASE}/api/store/plans`); r = await r.json();
  assert.equal(r.enabled, true); assert.deepEqual(r.plans.filter((p) => p.product === 'security' && !p.extra).map((p) => p.amount), [14.9, 79.9, 149.9]); ok('planos com preço em reais lidos da aba Pagamento');
  r = await realFetch(`${BASE}/loja`); assert.equal(r.status, 200); ok('página /loja abre sem login');
  r = await realFetch(`${BASE}/login?next=/loja`, { redirect: 'manual' });
  assert.ok(r.headers.getSetCookie().some((c) => c.startsWith('vs_next=%2Floja'))); ok('"Entrar" na loja volta para a loja depois do login');
  r = await realFetch(`${BASE}/login?next=/loja&trocar=1`, { redirect: 'manual' });
  assert.equal(new URL(r.headers.get('location')).searchParams.get('prompt'), 'consent'); ok('"Trocar de conta" mostra a tela do Discord para escolher a conta');
  r = await realFetch(`${BASE}/login`, { redirect: 'manual' });
  assert.equal(new URL(r.headers.get('location')).searchParams.get('prompt'), 'none'); ok('login normal do painel continua direto');
  r = await realFetch(`${BASE}/login?next=//golpe.com`, { redirect: 'manual' });
  assert.ok(r.headers.getSetCookie().some((c) => c.startsWith('vs_next=%2F;'))); ok('retorno para site externo depois do login é bloqueado');
  assert.equal((await owner('POST', '/api/store/checkout', { plan: 'monthly' })).status, 400); ok('dono do bot não compra');
  assert.equal((await admin2('POST', '/api/store/checkout', { plan: 'xpto' })).status, 400); ok('plano inválido na loja é recusado');
  r = await admin2('POST', '/api/store/checkout', { plan: 'semiannual' });
  assert.equal(r.status, 200); assert.ok(r.data.checkoutUrl.includes('mercadopago')); const order = r.data.order;
  const pref = mpPrefs.get([...mpPrefs.keys()].pop());
  assert.equal(pref.total_amount, '79.90'); assert.equal(pref.items[0].unit_price, '79.90'); assert.equal(pref.external_reference, order.id);
  assert.equal(pref.config.online.success_url, `${BASE}/loja?pedido=${order.id}`); ok('compra cria a order no Mercado Pago (API de Orders) com valor, pedido e retorno certos');

  // pagamento recusado
  const pRej = pay([...mpPrefs.keys()].pop(), { status: 'rejected' });
  r = await admin2('GET', `/api/store/orders/${order.id}`); assert.equal(r.data.order.status, 'failed');
  pRej && mpPrefs.set(pRej, { ...mpPrefs.get(pRej), status: 'created', status_detail: 'created', transactions: { payments: [] } }); ok('pagamento recusado não libera nada'); // e o cliente tenta de novo
  // aviso falso (sem assinatura válida)
  const pOk = pay([...mpPrefs.keys()].pop());
  assert.equal((await webhook(pOk, { secret: 'errado' })).status, 401); ok('aviso com assinatura falsa é recusado');
  // aviso verdadeiro
  assert.equal((await webhook(pOk)).status, 200);
  for (let i = 0; i < 20; i++) { r = await admin2('GET', `/api/store/orders/${order.id}`); if (r.data.order.status === 'approved') break; await sleep(100); }
  assert.equal(r.data.order.status, 'approved'); assert.ok(r.data.order.keyCode); assert.equal(r.data.order.activated, true); ok('aviso verdadeiro do Mercado Pago: pedido pago, key gerada e ativada na conta');
  assert.notEqual((await admin2('GET', `/api/guilds/${G5.id}`)).data.locked, true); ok('depois da compra, o servidor do comprador já fica protegido sozinho');
  r = await admin2('GET', '/api/me'); assert.match(r.data.account.keyCode || '', /^VNTS-/); ok('a key comprada aparece na aba Assinatura');
  const exp = (await admin2('GET', '/api/me')).data.account.expiresAt;
  await webhook(pOk); await admin2('GET', `/api/store/orders/${order.id}`); await sleep(200);
  assert.equal((await admin2('GET', '/api/me')).data.account.expiresAt, exp); ok('aviso repetido não gera key nem dias em dobro');
  // valor adulterado
  r = await admin2('POST', '/api/store/checkout', { plan: 'annual' }); const o2 = r.data.order;
  const pCheap = pay([...mpPrefs.keys()].pop(), { amount: 1 });
  r = await admin2('GET', `/api/store/orders/${o2.id}`); assert.equal(r.data.order.status, 'review'); ok('pagamento com valor menor que o plano fica em análise, sem key');
  // produtos na loja: escondidos até o dono lançar o Mod
  r = await (await realFetch(`${BASE}/api/store/plans`)).json();
  assert.ok(!r.plans.some((p) => p.product !== 'security')); ok('antes do lançamento, a loja só mostra o Security');
  assert.equal((await admin2('POST', '/api/store/checkout', { plan: 'mod_monthly' })).status, 400); ok('antes do lançamento, não dá para comprar o Mod');
  await owner('PATCH', '/api/owner/settings', { modLaunched: true });
  r = await realFetch(`${BASE}/api/store/plans`); r = await r.json();
  assert.equal(r.plans.find((p) => p.id === 'mod_monthly').amount, 14.9); assert.equal(r.plans.find((p) => p.id === 'combo_monthly').amount, 24.9); ok('loja tem os planos do Mod e o combo com preço próprio');
  assert.equal((await outsider('POST', '/api/store/checkout', { plan: 'mod_extra_monthly' })).status, 400); ok('adicional do Mod exige plano do Mod');
  // servidor adicional pela loja
  r = await realFetch(`${BASE}/api/store/plans`); r = await r.json();
  assert.deepEqual(r.plans.filter((p) => p.product === 'security' && p.extra).map((p) => p.amount), [4.9, 24.9, 44.9]); ok('loja tem o servidor adicional com preço menor (R$ 4,90/30 dias)');
  assert.equal((await outsider('POST', '/api/store/checkout', { plan: 'extra_monthly' })).status, 400); ok('sem plano ativo não dá para comprar servidor adicional');
  { // key grátis não libera a compra; plano pago (mesmo por cima da grátis) e dias dados pelo dono liberam
    const u = U.outsider.id;
    const hadSec = L.userStatus(u).active;
    assert.equal(hadSec, false);
    const n0 = storage.getGuildState('__global__').orders.length;
    for (const product of ['security', 'mod']) {
      const pre = product === 'mod' ? 'mod_' : '';
      const free = L.createKeys({ plan: 'free', createdBy: u, ownerId: u, allowFree: true, product })[0];
      L.redeem(null, free.code, u);
      assert.equal(L.userStatus(u, product).active, true);
      const r0 = await outsider('POST', '/api/store/checkout', { plan: `${pre}extra_monthly` });
      assert.equal(r0.status, 400); assert.match(r0.data.error, /grátis não conta/);
    }
    assert.equal(storage.getGuildState('__global__').orders.length, n0); ok('key grátis não libera a compra de servidor adicional (Security e Mod)');
    const gift = L.createKeys({ plan: 'extra', days: 30, createdBy: 'dono' })[0];
    L.redeem(null, gift.code, u); assert.equal(L.userStatus(u).slots, 4); ok('key de servidor adicional gerada pelo dono continua valendo com a key grátis');
    L.grantUser(u, 5, 'dono'); assert.equal(L.hasPaidPlan(u), true); assert.equal(L.hasPaidPlan(u, 'mod'), false);
    assert.equal((await outsider('POST', '/api/store/checkout', { plan: 'extra_monthly' })).status, 200);
    assert.equal((await outsider('POST', '/api/store/checkout', { plan: 'mod_extra_monthly' })).status, 400); ok('dias dados pelo dono liberam só o produto deles');
    for (const product of ['security', 'mod']) L.cancelUser(u, u, product);
    const o = storage.getGuildState('__global__').orders; o.splice(o.findIndex((x) => x.userId === u), 1);
  }
  const before = (await admin2('GET', '/api/me')).data.account.slots;
  r = await admin2('POST', '/api/store/checkout', { plan: 'extra_monthly' }); assert.equal(r.status, 200);
  assert.equal(mpPrefs.get([...mpPrefs.keys()].pop()).items[0].unit_price, '4.90');
  const pX = pay([...mpPrefs.keys()].pop()); await webhook(pX);
  for (let i = 0; i < 20; i++) { if ((await admin2('GET', '/api/me')).data.account.slots > before) break; await sleep(100); }
  assert.equal((await admin2('GET', '/api/me')).data.account.slots, before + 1); ok('compra de servidor adicional aprovada: +1 vaga na conta');

  // pedido de outra pessoa
  assert.equal((await admin('GET', `/api/store/orders/${order.id}`)).status, 404); ok('ninguém vê o pedido de outra pessoa');
  // pagamento de outro pedido usado no pedido errado
  r = await admin('POST', '/api/store/checkout', { plan: 'monthly' }); const o3 = r.data.order;
  r = await admin('GET', `/api/store/orders/${o3.id}?payment_id=${pOk}`); assert.equal(r.data.order.status, 'pending'); ok('pagamento de um pedido não libera outro pedido');
  r = await admin2('GET', '/api/store/me'); assert.ok(r.data.orders.some((x) => x.keyCode)); ok('"Suas compras" mostra a key do pedido pago');
  r = await owner('GET', '/api/owner'); assert.ok(r.data.orders.some((x) => x.status === 'approved' && x.username === 'chutador')); ok('vendas aparecem na aba Pagamento');

  console.log(`\nCONTA + LOJA: ${n} VERIFICAÇÕES OK`);
  process.exit(0);
})().catch((e) => { console.error('\nFALHOU:', e); process.exit(1); });
