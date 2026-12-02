'use strict';
// Estorno: tira só o que veio da compra devolvida. Devolução parcial e contestação só avisam.
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');
const assert = require('node:assert');
process.env.VANTIS_BOT_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'vbot-refund-')); delete process.env.DATABASE_URL;
process.env.MP_ACCESS_TOKEN = 'TEST';
const src = (m) => require(path.join(__dirname, '..', 'src', m));
const storage = src('storage'), L = src('licensing'), S = src('store');

const DAY = 86_400_000;
const mpOrders = new Map();
const payments = new Map();
globalThis.fetch = async (url, o = {}) => {
  if (o.method === 'POST') {
    const b = JSON.parse(o.body);
    const id = `ORD${b.external_reference}`;
    mpOrders.set(id, { id, external_reference: b.external_reference, currency: 'BRL', status: 'created', total_paid_amount: b.total_amount });
    return new Response(JSON.stringify({ id, checkout_url: 'http://x' }));
  }
  const key = String(url).split('/').pop();
  return new Response(JSON.stringify(String(url).includes('/v1/payments/') ? payments.get(key) : mpOrders.get(key)));
};

(async () => {
  await storage.init();
  L.updateSettings({ modLaunched: true });
  S.onApproved(async (o) => { L.redeem(null, o.keyCode, o.userId); return true; });
  const set = async (o, status, status_detail) => { Object.assign(mpOrders.get(o.mpOrderId), { status, status_detail }); await S.confirmOrder(o.mpOrderId); };
  const buy = async (id, plan = 'monthly') => {
    await S.createCheckout({ user: { id, username: 'c' }, plan, baseUrl: 'http://x' });
    const o = storage.getGuildState('__global__').orders[0];
    await set(o, 'processed', 'accredited');
    assert.equal(o.status, 'approved');
    return o;
  };
  const refund = (o) => set(o, 'refunded', 'refunded');
  const st = (id, p) => L.userStatus(id, p);
  const days = (id, p) => Math.round((st(id, p).expiresAt - Date.now()) / DAY);
  let n = 0;
  const id = () => String(100000000000000000n + BigInt(++n));

  let u = id(); // compra única: acaba
  let a = await buy(u); await refund(a);
  assert.equal(a.status, 'refunded'); assert.equal(st(u).active, false);
  assert.equal(S.ordersOf(u)[0].keyCode, null); // a key some para o cliente

  u = id(); // duas compras: perde só uma, mesmo com aviso repetido
  a = await buy(u); const b = await buy(u, 'semiannual');
  await refund(a); await refund(a);
  assert.equal(days(u), 180); assert.equal(b.status, 'approved');

  u = id(); // combo desconta dos dois, sem mexer no resto
  a = await buy(u, 'mod_monthly'); const c = await buy(u, 'combo_monthly'); await refund(c);
  assert.equal(st(u).active, false); assert.equal(days(u, 'mod'), 30);

  u = id(); // servidor adicional: perde só aquela vaga (inclusive em registro antigo, sem a key)
  await buy(u); const x1 = await buy(u, 'extra_monthly'); const x2 = await buy(u, 'extra_monthly');
  assert.equal(st(u).slots, 5); await refund(x2);
  assert.equal(st(u).slots, 4); assert.equal(days(u), 30);
  for (const e of storage.getGuildState('__global__').userLicenses[u].extras) delete e.code;
  await refund(x1); assert.equal(st(u).slots, 3);

  u = id(); // estorno atrasado: não tira dias da assinatura que recomeçou depois
  a = await buy(u);
  const g = storage.getGuildState('__global__');
  const key = g.keys.find((k) => k.code === a.keyCode); key.redeemedAt -= 60 * DAY;
  g.userLicenses[u].expiresAt = Date.now() - 30 * DAY;
  await buy(u); await refund(a);
  assert.equal(days(u), 30);

  u = id(); // parcial e contestação: avisam e não tiram nada; contestação desfeita limpa o aviso
  a = await buy(u); await set(a, 'processed', 'partially_refunded');
  assert.equal(a.status, 'approved'); assert.equal(days(u), 30); assert.equal(S.salesStats().refundReview, 1);
  await set(a, 'charged_back', 'in_process');
  assert.equal(days(u), 30); assert.equal(S.allOrders().find((o) => o.id === a.id).refundReview, true);
  await set(a, 'processed', 'accredited');
  assert.equal(S.salesStats().refundReview, 0);

  u = id(); // key devolvida antes de ser ativada: não vale mais
  a = await buy(u);
  const [k2] = L.createKeys({ plan: 'monthly', createdBy: 'loja' }); a.keyCode = k2.code; await refund(a);
  assert.throws(() => L.redeem(null, k2.code, id()), /inválida ou cancelada/);

  u = id(); // aviso antigo (payment) do pagamento certo estorna; de outro pagamento, não
  a = await buy(u); a.paymentId = '55';
  payments.set('56', { id: 56, status: 'refunded', external_reference: a.id });
  await S.confirmPayment('56'); assert.equal(a.status, 'approved');
  payments.set('55', { id: 55, status: 'refunded', external_reference: a.id });
  await S.confirmPayment('55'); assert.equal(a.status, 'refunded'); assert.equal(st(u).active, false);

  // estornadas saem do total
  const sales = S.salesStats();
  const paid = g.orders.filter((o) => o.status === 'approved').reduce((t, o) => t + o.amount, 0);
  assert.ok(Math.abs(sales.revenue - paid) < 0.001); assert.ok(sales.refunded >= 6); assert.equal(sales.failed, 0);
  // estornado não volta a ser entregue
  const before = L.listKeys().length; await set(a, 'processed', 'accredited');
  assert.equal(a.status, 'refunded'); assert.equal(L.listKeys().length, before);

  // conferência diária: pega o estorno sem aviso, uma vez por dia, e só dentro do prazo de devolução
  const check = (now) => S.dailyRefundCheck({ now, pauseMs: 0 });
  const mark = (o, status) => Object.assign(mpOrders.get(o.mpOrderId), { status, status_detail: status });
  for (const o of g.orders) if (o.status === 'approved') o.status = 'failed'; // limpa o cenário anterior
  const u1 = id(), u2 = id();
  const d1 = await buy(u1), d2 = await buy(u2);
  mark(d1, 'refunded'); // ninguém avisou
  assert.deepEqual(await check(), { checked: 2, refunded: 1, failed: 0 });
  assert.equal(d1.status, 'refunded'); assert.equal(st(u1).active, false); assert.equal(days(u2), 30);
  mark(d2, 'refunded');
  assert.equal(await check(), null); // já conferiu hoje
  assert.equal(d2.status, 'approved');
  // Mercado Pago fora do ar: não desconta nada e tenta de novo na próxima
  const okFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response('{}', { status: 500 });
  const tomorrow = Date.now() + DAY + 1000;
  assert.equal((await check(tomorrow)).failed, 1); assert.equal(days(u2), 30);
  globalThis.fetch = okFetch;
  assert.equal((await check(tomorrow)).refunded, 1); assert.equal(st(u2).active, false);
  // aviso antigo (payment) também entra; venda fora do prazo não
  const d3 = await buy(id()); d3.paymentId = '77';
  payments.set('77', { id: 77, status: 'refunded', external_reference: d3.id });
  const d4 = await buy(id()); d4.paidAt -= 200 * DAY; mark(d4, 'refunded');
  assert.equal((await check(tomorrow + DAY + 1000)).refunded, 1);
  assert.equal(d3.status, 'refunded'); assert.equal(d4.status, 'approved');
  await storage.flush();
  console.log('ESTORNO OK: tira só a compra devolvida');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
