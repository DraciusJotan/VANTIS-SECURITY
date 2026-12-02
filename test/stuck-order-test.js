'use strict';
// Pedido pago cuja entrega foi interrompida (o bot caiu): precisa ser retomado, sem key nem tempo em dobro.
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');
const assert = require('node:assert');
process.env.VANTIS_BOT_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'vbot-stuck-')); delete process.env.DATABASE_URL;
process.env.MP_ACCESS_TOKEN = 'TEST'; delete process.env.MP_WEBHOOK_SECRET;
const src = (m) => require(path.join(__dirname, '..', 'src', m));
const storage = src('storage'), L = src('licensing'), S = src('store');
const { startDashboard } = src('dashboard/server');

const mpOrders = new Map();
const paid = new Set();
globalThis.fetch = async (url, o = {}) => {
  if (o.method === 'POST') {
    const b = JSON.parse(o.body);
    const id = `ORD${b.external_reference}`;
    mpOrders.set(id, { id, external_reference: b.external_reference, currency: 'BRL', total: b.total_amount });
    return new Response(JSON.stringify({ id, checkout_url: 'http://x' }));
  }
  const m = mpOrders.get(String(url).split('/').pop());
  return new Response(JSON.stringify(paid.has(m.id) ? { ...m, status: 'processed', status_detail: 'accredited', total_paid_amount: m.total } : { ...m, status: 'created' }));
};

(async () => {
  await storage.init();
  assert.equal(await S.recoverPending(), 0); // sem entrega configurada não mexe em nada
  let dms = 0;
  const client = { user: { id: '300000000000000000' }, isReady: () => true, guilds: { cache: new Map() },
    users: { cache: new Map(), fetch: async () => ({ send: async () => { dms++; await new Promise((r) => setTimeout(r, 20)); } }) } };
  // startDashboard registra a entrega de verdade (a mesma usada em produção)
  const server = startDashboard(client, { port: 0, host: '127.0.0.1', baseUrl: 'http://localhost:3000', clientSecret: 'x' });
  const buy = async (id) => {
    await S.createCheckout({ user: { id, username: 'c' }, plan: 'monthly', baseUrl: 'http://x' });
    return storage.getGuildState('__global__').orders[0];
  };
  const keys = () => L.listKeys().length;
  const days = (id) => Math.round((L.userStatus(id).expiresAt - Date.now()) / 86_400_000);
  const A = '100000000000000001', B = '100000000000000002', C = '100000000000000003', D = '100000000000000004';

  const a = await buy(A); paid.add(a.mpOrderId); // caiu antes de gerar a key
  const b = await buy(B); paid.add(b.mpOrderId); // caiu com a key gerada, sem ativar
  b.keyCode = L.createKeys({ plan: 'monthly', createdBy: 'loja' })[0].code;
  const c = await buy(C); paid.add(c.mpOrderId); // caiu com a key já ativada
  c.keyCode = L.createKeys({ plan: 'monthly', createdBy: 'loja' })[0].code;
  L.redeem(null, c.keyCode, C);
  const d = await buy(D); // não pagou
  const [bk, ck] = [b.keyCode, c.keyCode];

  assert.equal(await S.recoverPending(), 3);
  for (const [o, id] of [[a, A], [b, B], [c, C]]) {
    assert.equal(o.status, 'approved'); assert.equal(o.activated, true); assert.equal(days(id), 30);
  }
  assert.equal(b.keyCode, bk); assert.equal(c.keyCode, ck); assert.equal(keys(), 3);
  assert.equal(d.status, 'pending'); assert.equal(L.userStatus(D).active, false);
  assert.equal(await S.recoverPending(), 0); assert.equal(keys(), 3); assert.equal(dms, 3);

  // order e payment ao mesmo tempo, com entrega lenta: uma entrega só
  paid.add(d.mpOrderId);
  const orderFetch = globalThis.fetch;
  globalThis.fetch = async (url, o) => (String(url).includes('/v1/payments/')
    ? new Response(JSON.stringify({ id: 77, status: 'approved', external_reference: d.id, currency_id: 'BRL', transaction_amount: d.amount })) : orderFetch(url, o));
  await Promise.all([S.confirmOrder(d.mpOrderId), S.confirmPayment('77')]);
  assert.equal(d.status, 'approved'); assert.equal(keys(), 4); assert.equal(dms, 4); assert.equal(days(D), 30);
  server.close();
  await storage.flush();
  console.log('PEDIDO PARADO OK: entrega retomada sem duplicar');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
