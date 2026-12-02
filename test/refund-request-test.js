'use strict';
// Reembolso pedido pelo cliente na loja e bloqueio de 2 semanas. Mercado Pago falso.
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');
const assert = require('node:assert');
process.env.VANTIS_BOT_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'vbot-refreq-')); delete process.env.DATABASE_URL;
process.env.MP_ACCESS_TOKEN = 'TEST';
const src = (m) => require(path.join(__dirname, '..', 'src', m));
const storage = src('storage'), L = src('licensing'), S = src('store');

const DAY = 86_400_000;
const mpOrders = new Map();
let refundPosts = [];
let refundMode = 'ok'; // ok | later | refuse | timeout
let getFails = false;
globalThis.fetch = async (url, o = {}) => {
  const u = String(url);
  if (o.method === 'POST' && u.endsWith('/refund')) {
    const id = u.split('/').at(-2);
    refundPosts.push({ id, key: o.headers['X-Idempotency-Key'], body: o.body });
    await new Promise((r) => setTimeout(r, 15));
    if (refundMode === 'refuse') return new Response('{"message":"sem saldo"}', { status: 400 });
    if (refundMode === 'timeout') throw new Error('conexão caiu');
    if (refundMode === 'ok') Object.assign(mpOrders.get(id), { status: 'refunded', status_detail: 'refunded' });
    return new Response('{}', { status: 201 });
  }
  if (o.method === 'POST') {
    const b = JSON.parse(o.body);
    const id = `ORD${b.external_reference}`;
    mpOrders.set(id, { id, external_reference: b.external_reference, currency: 'BRL', status: 'created', total_paid_amount: b.total_amount });
    return new Response(JSON.stringify({ id, checkout_url: 'http://x' }));
  }
  if (getFails) return new Response('{}', { status: 500 });
  return new Response(JSON.stringify(mpOrders.get(u.split('/').pop())));
};

(async () => {
  await storage.init();
  S.onApproved(async (o) => { L.redeem(null, o.keyCode, o.userId); return true; });
  const told = [];
  S.onRefund(async (kind, o) => told.push([kind, o.id]));
  let n = 0;
  const id = () => String(100000000000000000n + BigInt(++n));
  const buy = async (u, plan = 'monthly') => {
    await S.createCheckout({ user: { id: u, username: 'c' }, plan, baseUrl: 'http://x' });
    const o = storage.getGuildState('__global__').orders[0];
    Object.assign(mpOrders.get(o.mpOrderId), { status: 'processed', status_detail: 'accredited' });
    await S.confirmOrder(o.mpOrderId);
    return o;
  };
  const active = (u) => L.userStatus(u).active;
  const fails = (o, u, re) => assert.rejects(S.requestRefund(o.id, u), re);

  // desligado por padrão
  let u = id(); let a = await buy(u);
  assert.equal(S.ordersOf(u)[0].refundable, false);
  await fails(a, u, /desligado/); assert.equal(refundPosts.length, 0);
  L.updateSettings({ refundAuto: true });
  assert.equal(S.ordersOf(u)[0].refundable, true);

  // só o comprador; dois cliques devolvem uma vez; o acesso acaba
  await fails(a, id(), /não encontrado/);
  const [r1, r2] = await Promise.allSettled([S.requestRefund(a.id, u), S.requestRefund(a.id, u)]);
  assert.equal(r1.value.status, 'refunded'); assert.equal(r2.status, 'rejected');
  assert.equal(refundPosts.length, 1); assert.equal(refundPosts[0].body, undefined); // corpo vazio = valor total
  assert.equal(active(u), false); await new Promise((r) => setTimeout(r, 5));
  assert.deepEqual(told, [['done', a.id]]);
  await fails(a, u, /não pode/); assert.equal(refundPosts.length, 1);

  // 2 semanas sem comprar NENHUM plano (nem servidor adicional); outra conta não é afetada
  L.updateSettings({ modLaunched: true });
  for (const p of S.plans()) await assert.rejects(S.createCheckout({ user: { id: u, username: 'c' }, plan: p.id, baseUrl: 'http://x' }), /liberadas em/);
  await buy(id());
  a.refundedAt = Date.now() - 14 * DAY + 60_000; assert.ok(S.purchaseBlockedUntil(u));
  a.refundedAt = Date.now() - 14 * DAY - 1000; assert.equal(S.purchaseBlockedUntil(u), 0);
  await buy(u); // liberado
  a.refundedAt = Date.now(); assert.ok(S.purchaseBlockedUntil(u));
  assert.equal(S.clearPurchaseBlock(u), true); assert.equal(S.purchaseBlockedUntil(u), 0); // o dono libera antes

  // prazo de 7 dias
  u = id(); a = await buy(u); refundPosts = [];
  a.paidAt = Date.now() - 7 * DAY - 1000; await fails(a, u, /7 dias/);
  a.paidAt = Date.now() - 7 * DAY + 60_000; await S.requestRefund(a.id, u); assert.equal(a.status, 'refunded');

  // recusado: nada muda, donos avisados, dá para tentar de novo (com outra chave) e não bloqueia compra
  u = id(); a = await buy(u); refundPosts = []; told.length = 0; refundMode = 'refuse';
  await fails(a, u, /recusou/); await new Promise((r) => setTimeout(r, 5));
  assert.equal(a.status, 'approved'); assert.equal(active(u), true); assert.deepEqual(told, [['failed', a.id]]);
  assert.equal(S.purchaseBlockedUntil(u), 0); assert.equal(S.ordersOf(u)[0].refundable, true);
  refundMode = 'ok'; await S.requestRefund(a.id, u);
  assert.equal(a.status, 'refunded'); assert.notEqual(refundPosts[0].key, refundPosts[1].key);

  // sem resposta: não cancela, não reenvia, fica em andamento e para o dono ver; confirma depois
  u = id(); a = await buy(u); refundPosts = []; told.length = 0; refundMode = 'timeout';
  let r = await S.requestRefund(a.id, u); await new Promise((x) => setTimeout(x, 5));
  assert.equal(r.status, 'approved'); assert.equal(r.refundPending, true); assert.equal(active(u), true);
  assert.deepEqual(told, [['unknown', a.id]]);
  await fails(a, u, /já foi pedido/); assert.equal(refundPosts.length, 1);
  assert.equal(S.allOrders().find((o) => o.id === a.id).refundReview, true);
  assert.ok(S.purchaseBlockedUntil(u)); // não dá para comprar enquanto o reembolso está em andamento
  Object.assign(mpOrders.get(a.mpOrderId), { status: 'refunded', status_detail: 'refunded' });
  await S.confirmOrder(a.mpOrderId); assert.equal(a.status, 'refunded'); assert.equal(active(u), false);

  // Mercado Pago aceita e confirma depois
  u = id(); a = await buy(u); refundMode = 'later';
  r = await S.requestRefund(a.id, u); assert.equal(r.refundPending, true); assert.equal(active(u), true);

  // fora do ar antes de pedir: nada é enviado
  u = id(); a = await buy(u); refundPosts = []; getFails = true;
  await fails(a, u, /não respondeu/); assert.equal(refundPosts.length, 0); assert.equal(a.refundRequestedAt, null); getFails = false;

  // contestado no cartão ou devolvido em parte: não entra
  for (const [st, d] of [['charged_back', 'in_process'], ['processed', 'partially_refunded']]) {
    u = id(); a = await buy(u); refundPosts = [];
    Object.assign(mpOrders.get(a.mpOrderId), { status: st, status_detail: d });
    await fails(a, u, /vai conferir/); assert.equal(refundPosts.length, 0); assert.equal(active(u), true); assert.ok(a.refundNote);
    assert.equal(S.ordersOf(u)[0].refundable, false);
  }
  await storage.flush();
  console.log('REEMBOLSO AUTOMÁTICO OK: devolve uma vez, encerra o acesso e bloqueia compras por 2 semanas');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
