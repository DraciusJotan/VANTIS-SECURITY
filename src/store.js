'use strict';

/**
 * Loja: venda de planos pelo Mercado Pago (Checkout Pro).
 *
 * Fluxo:
 *  1. Cliente logado escolhe o plano → createCheckout cria o pedido e uma "order" no
 *     Mercado Pago (API de Orders, Checkout Pro) e devolve o link de pagamento (checkout_url).
 *  2. O cliente paga (Pix, cartão, boleto; não precisa ter conta no Mercado Pago).
 *  3. O Mercado Pago avisa no webhook (evento "Order"), ou o cliente volta para a loja.
 *  4. confirmOrder consulta a order DIRETO na API do Mercado Pago (nunca confia só no aviso),
 *     confere pedido e valor e entrega: gera a key, ativa na conta e manda por DM.
 *     (Avisos antigos do tipo "payment" continuam aceitos por confirmPayment.)
 *
 * Variáveis de ambiente (no Render):
 *   MP_ACCESS_TOKEN      credencial "Access Token" da aplicação no Mercado Pago (obrigatória)
 *   MP_WEBHOOK_SECRET    "assinatura secreta" dos webhooks (recomendada: valida que o aviso veio do Mercado Pago)
 */
const crypto = require('node:crypto');
const storage = require('./storage');
const licensing = require('./licensing');

const GLOBAL = '__global__';
const MP_API = 'https://api.mercadopago.com';
// Produtos da loja. Sem prefixo = VANTIS Security (os ids antigos continuam valendo);
// mod_* = VANTIS Mod; combo_* = os dois juntos.
const PERIODS = { monthly: 30, semiannual: 180, annual: 365 };
const PERIOD_NAMES = { monthly: 'Mensal', semiannual: 'Semestral', annual: 'Anual' };
const PREFIX = { security: '', mod: 'mod_', combo: 'combo_' };
const PRODUCT_NAMES = { security: 'Security', mod: 'Mod', combo: 'Security + Mod' };
const PLAN_DAYS = {};
const PLAN_NAMES = {};
const PLAN_META = {};
for (const product of ['security', 'mod', 'combo']) {
  for (const [period, days] of Object.entries(PERIODS)) {
    const id = `${PREFIX[product]}${period}`;
    PLAN_DAYS[id] = days;
    PLAN_NAMES[id] = product === 'security' ? PERIOD_NAMES[period] : `${PRODUCT_NAMES[product]} ${PERIOD_NAMES[period]}`;
    PLAN_META[id] = { product, period, extra: false };
    if (product === 'combo') continue;
    const xid = `${PREFIX[product]}extra_${period}`;
    PLAN_DAYS[xid] = days;
    PLAN_NAMES[xid] = `${product === 'mod' ? 'Mod: s' : 'S'}ervidor adicional (${days} dias)`;
    PLAN_META[xid] = { product, period, extra: true };
  }
}
const planMeta = (id) => PLAN_META[id] || null;

const token = () => process.env.MP_ACCESS_TOKEN?.trim() || '';
const enabled = () => Boolean(token());

function orders() {
  const g = storage.getGuildState(GLOBAL);
  if (!g.orders) g.orders = [];
  return g.orders;
}
const save = () => storage.saveGuildState(GLOBAL);

/** "R$ 14,90" → 14.9 ; devolve null se não der para entender. */
function parsePrice(text) {
  const t = String(text || '').replace(/[^\d.,]/g, '');
  if (!/\d/.test(t)) return null;
  let v;
  if (t.includes(',')) v = t.replace(/\./g, '').replace(',', '.'); // 1.149,90 (formato brasileiro)
  else if (/^\d+\.\d{1,2}$/.test(t)) v = t; // 19.90
  else v = t.replace(/\./g, ''); // 1.149
  const n = Math.round(Number(v) * 100) / 100;
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** Planos à venda. Antes do lançamento do Mod, só o Security aparece (a não ser com includeHidden). */
function plans({ includeHidden = false } = {}) {
  const s = licensing.settings();
  const hidden = (product) => !includeHidden && !s.modLaunched && product !== 'security';
  const group = { security: [s.prices, s.extraPrices], mod: [s.modPrices, s.modExtraPrices], combo: [s.comboPrices, {}] };
  return Object.keys(PLAN_DAYS).filter((id) => !hidden(PLAN_META[id].product)).map((id) => {
    const { product, period, extra } = PLAN_META[id];
    const label = group[product][extra ? 1 : 0][period];
    return { id, product, period, extra, name: PLAN_NAMES[id], days: PLAN_DAYS[id], label, amount: parsePrice(label) };
  });
}

async function mp(method, path, body, idempotencyKey) {
  const res = await fetch(MP_API + path, {
    method,
    headers: {
      Authorization: `Bearer ${token()}`,
      'Content-Type': 'application/json',
      ...(idempotencyKey ? { 'X-Idempotency-Key': idempotencyKey } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(`Mercado Pago respondeu ${res.status}: ${data.message || data.error || 'erro'}`), { status: res.status });
  return data;
}

// ---------------------------------------------------------------- reembolso pedido pelo cliente
const REFUND_DAYS = 7; // direito de arrependimento: 7 dias a partir do pagamento
const REFUND_BLOCK = 14 * 86_400_000; // depois de um reembolso, 2 semanas sem comprar nenhum plano
const fmtDay = (ms) => new Date(ms).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short' });

/** Até quando esta conta não pode comprar (por ter sido reembolsada), ou 0. */
function purchaseBlockedUntil(userId, now = Date.now()) {
  let until = 0;
  for (const o of orders()) {
    if (o.userId !== userId || o.blockCleared) continue;
    // reembolso confirmado, ou pedido ainda sendo processado
    const at = o.status === 'refunded' ? o.refundedAt : o.refundRequestedAt ? now : 0;
    if (at) until = Math.max(until, at + REFUND_BLOCK);
  }
  return until > now ? until : 0;
}

/** Dono: libera as compras desta conta antes das 2 semanas. */
function clearPurchaseBlock(userId) {
  const mine = orders().filter((o) => o.userId === userId && o.status === 'refunded' && !o.blockCleared);
  for (const o of mine) o.blockCleared = true;
  if (mine.length) save();
  return mine.length > 0;
}

function refundable(o, now = Date.now()) {
  return Boolean(enabled() && licensing.settings().refundAuto && o.status === 'approved' && o.mpOrderId && o.paymentId === o.mpOrderId
    && o.paidAt && now - o.paidAt <= REFUND_DAYS * 86_400_000 && !o.refundNote && !o.refundRequestedAt);
}

let notifyRefund = async () => {}; // definido pelo painel: avisa o cliente e os donos
function onRefund(fn) {
  notifyRefund = fn;
}
const tellRefund = (kind, order, detail) => Promise.resolve().then(() => notifyRefund(kind, order, detail)).catch((e) => console.error('[loja] aviso de reembolso:', e.message));

/**
 * Devolve o valor total de uma compra ao cliente. O acesso só é encerrado quando o Mercado Pago
 * confirma a devolução (settleRefund). Na dúvida (sem resposta), nada é cancelado nem reenviado:
 * o pedido fica "em andamento" e os donos são avisados.
 */
async function requestRefund(orderId, userId) {
  const order = orders().find((o) => o.id === orderId && o.userId === userId);
  if (!order) throw new Error('Pedido não encontrado.');
  if (!licensing.settings().refundAuto) throw new Error('O reembolso pela loja está desligado no momento.');
  if (!refundable(order)) throw new Error(order.refundRequestedAt ? 'O reembolso desta compra já foi pedido.' : 'Esta compra não pode ser reembolsada pela loja. O prazo é de 7 dias a partir do pagamento.');

  // Marca ANTES de falar com o Mercado Pago: dois cliques (ou uma queda do bot) não devolvem duas vezes.
  order.refundRequestedAt = Date.now();
  order.refundTry = order.refundTry || 1;
  save();
  await storage.flush();
  const release = () => { order.refundRequestedAt = null; order.refundTry++; save(); };

  let mo;
  try {
    mo = await mp('GET', `/v1/orders/${encodeURIComponent(order.mpOrderId)}`);
  } catch (e) {
    release(); // nada foi enviado ainda
    throw new Error('O Mercado Pago não respondeu. Nada foi devolvido nem cancelado. Tente de novo em alguns minutos.');
  }
  if (mo.status !== 'refunded' && !PAID(mo)) {
    release();
    settleRefund(order, mo.status, mo.status_detail);
    throw new Error('Esta compra não pode ser reembolsada pela loja agora. Nossa equipe vai conferir.');
  }
  if (mo.status !== 'refunded') {
    try {
      await mp('POST', `/v1/orders/${encodeURIComponent(order.mpOrderId)}/refund`, null, `refund-${order.id}-${order.refundTry}`);
    } catch (e) {
      console.error(`[loja] reembolso do pedido ${order.id}:`, e.message);
      const refused = e.status >= 400 && e.status < 500 && e.status !== 408 && e.status !== 429 && e.status !== 409;
      if (refused) {
        release();
        tellRefund('failed', order, e.message);
        throw new Error('O Mercado Pago recusou a devolução. Nada foi cancelado, e nossa equipe foi avisada.');
      }
      tellRefund('unknown', order, e.message);
    }
  }
  await confirmOrder(order.mpOrderId).catch((e) => console.error('[loja] confirmação do reembolso:', e.message));
  return publicOrder(order);
}

/** Cria o pedido e o link de pagamento. */
async function createCheckout({ user, plan, baseUrl }) {
  if (!enabled()) throw new Error('O pagamento online ainda não está configurado.');
  const blocked = purchaseBlockedUntil(user.id);
  if (blocked) throw new Error(`Você pediu reembolso há pouco tempo. Novas compras ficam liberadas em ${fmtDay(blocked)}.`);
  const p = plans().find((x) => x.id === plan);
  if (!p) throw new Error('Plano inválido.');
  if (!p.amount) throw new Error('O preço deste plano não está configurado corretamente. Tente de novo mais tarde.');

  const order = {
    id: crypto.randomBytes(10).toString('hex'),
    userId: user.id,
    username: user.username,
    plan,
    days: p.days,
    amount: p.amount,
    status: 'pending',
    paymentId: null,
    keyCode: null,
    activated: false,
    createdAt: Date.now(),
    paidAt: null,
  };
  const back = `${baseUrl}/loja?pedido=${order.id}`;
  const price = p.amount.toFixed(2);
  const mpOrder = await mp(
    'POST',
    '/v1/orders',
    {
      type: 'online',
      processing_mode: 'manual', // o único aceito pelo Checkout Pro na API de Orders
      total_amount: price,
      external_reference: order.id,
      expiration_time: 'P1D',
      description: 'VANTIS SECURITY',
      items: [{ external_code: `vantis-${plan}`, title: p.extra ? `VANTIS SECURITY · ${p.name}` : `VANTIS SECURITY · Plano ${p.name} (${p.days} dias)`, unit_price: price, quantity: 1 }],
      config: { online: { success_url: back, pending_url: back, failure_url: back, auto_return: 'approved' } },
    },
    order.id,
  );
  if (!mpOrder.checkout_url) throw new Error('O Mercado Pago não devolveu o link de pagamento. Tente de novo.');
  order.mpOrderId = String(mpOrder.id);
  orders().unshift(order);
  // mantém o histórico enxuto: pedidos não pagos com mais de 30 dias saem
  const g = storage.getGuildState(GLOBAL);
  g.orders = g.orders.filter((o) => o.status === 'approved' || o.status === 'refunded' || Date.now() - o.createdAt < 30 * 86_400_000).slice(0, 2000);
  save();
  return { order: publicOrder(order), checkoutUrl: mpOrder.checkout_url };
}

/**
 * Valida a assinatura do webhook (x-signature) quando MP_WEBHOOK_SECRET está configurado.
 * Mesmo sem isso o pagamento é conferido na API, então um aviso falso nunca libera key.
 */
function verifySignature(headers, dataId) {
  const secret = process.env.MP_WEBHOOK_SECRET?.trim();
  if (!secret) return true;
  const sig = String(headers['x-signature'] || '');
  const parts = Object.fromEntries(sig.split(',').map((kv) => kv.trim().split('=')));
  if (!parts.ts || !parts.v1) return false;
  // ids com letras (ORD...) vão em minúsculas no manifesto; aceita também como veio, por segurança
  const ids = [...new Set([String(dataId).toLowerCase(), String(dataId)])];
  return ids.some((id) => {
    const manifest = `id:${id};request-id:${headers['x-request-id'] || ''};ts:${parts.ts};`;
    const expected = crypto.createHmac('sha256', secret).update(manifest).digest('hex');
    try {
      return crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(parts.v1));
    } catch {
      return false;
    }
  });
}

let deliver = null; // definido pelo servidor do painel (ativar no servidor + DM)
function onApproved(fn) {
  deliver = fn;
}

const inFlight = new Set();
const delivering = new Set(); // pedidos sendo entregues agora (aviso e retorno podem chegar juntos)

/**
 * Consulta um pagamento no Mercado Pago e, se aprovado e válido, entrega o pedido.
 * Idempotente: chamar várias vezes para o mesmo pagamento não gera key duplicada.
 */
async function confirmPayment(paymentId) {
  if (!enabled() || !/^\d{1,20}$/.test(String(paymentId))) return null;
  if (inFlight.has(String(paymentId))) return null;
  inFlight.add(String(paymentId));
  try {
    const pay = await mp('GET', `/v1/payments/${paymentId}`);
    const order = orders().find((o) => o.id === pay.external_reference);
    if (!order) return null;
    if (order.status === 'refunded' || delivering.has(order.id)) return publicOrder(order);
    if (order.status === 'approved' || order.keyCode) {
      // Só o pagamento que liberou o pedido pode desfazê-lo (outro pode ser uma cobrança repetida).
      if (order.mpOrderId && order.paymentId === order.mpOrderId) return confirmOrder(order.mpOrderId);
      if (order.paymentId === String(pay.id) && settleRefund(order, pay.status, pay.status_detail)) return publicOrder(order);
      if (order.status === 'approved') return publicOrder(order);
    }

    if (pay.status !== 'approved') {
      order.status = ['rejected', 'cancelled', 'refunded', 'charged_back'].includes(pay.status) ? 'failed' : 'pending';
      order.paymentId = String(pay.id);
      save();
      return publicOrder(order);
    }
    // Confere valor e moeda: o pagamento tem que ser exatamente o do pedido.
    if (pay.currency_id !== 'BRL' || Math.round(Number(pay.transaction_amount) * 100) !== Math.round(order.amount * 100)) {
      order.status = 'review';
      order.paymentId = String(pay.id);
      order.note = `Valor pago (${pay.transaction_amount} ${pay.currency_id}) diferente do pedido`;
      save();
      return publicOrder(order);
    }

    return fulfill(order, String(pay.id));
  } finally {
    inFlight.delete(String(paymentId));
  }
}

/** Pedido pago e conferido: gera a key, entrega e marca como pago. */
async function fulfill(order, paymentRef) {
  if (order.status === 'approved' || delivering.has(order.id)) return publicOrder(order); // já entregue ou em entrega
  delivering.add(order.id);
  try {
    return await fulfillOnce(order, paymentRef);
  } finally {
    delivering.delete(order.id);
  }
}

/** Pedido que já tem key (o bot caiu no meio da entrega) continua com a MESMA key. */
async function fulfillOnce(order, paymentRef) {
  const meta = planMeta(order.plan) || { product: 'security', period: order.plan, extra: order.plan.startsWith('extra_') };
  const key = order.keyCode ? { code: order.keyCode } : licensing.createKeys({ plan: meta.extra ? 'extra' : meta.period, days: order.days, quantity: 1, createdBy: 'loja', product: meta.product, note: `Loja · pedido ${order.id} · @${order.username}` })[0];
  order.paymentId = paymentRef;
  order.paidAt = order.paidAt || Date.now();
  order.keyCode = key.code;
  save(); // guarda a key antes de entregar: se cair no meio, ela não se perde
  try {
    order.activated = Boolean(await deliver?.(order));
  } catch (e) {
    console.error('[loja] entrega:', e.message);
  }
  // Só aparece como "pago" depois da entrega, para a página do cliente já mostrar o plano ativo.
  order.status = 'approved';
  save();
  console.log(`[loja] Pedido ${order.id} pago (${PLAN_NAMES[order.plan]}, R$ ${order.amount}) por @${order.username}`);
  return publicOrder(order);
}

/**
 * Dinheiro devolvido depois da entrega. Devolução total: tira só o que veio desta compra.
 * Devolução parcial ou contestação (chargeback): não tira nada, só marca para os donos analisarem.
 * Devolve true se tratou.
 */
function settleRefund(order, status, detail) {
  if (status === 'refunded') {
    if (order.keyCode) licensing.reverseKey(order.keyCode);
    order.status = 'refunded';
    order.refundedAt = Date.now();
    order.refundNote = null;
    order.refundRequestedAt = null;
    save();
    tellRefund('done', order);
    console.log(`[loja] Pedido ${order.id} estornado (@${order.username}): acesso desta compra encerrado`);
    return true;
  }
  const partial = detail === 'partially_refunded';
  const disputed = status === 'charged_back';
  if (partial || disputed) {
    order.refundNote = partial ? 'Devolução de só uma parte do valor' : 'Pagamento contestado pelo cliente (chargeback)';
    save();
    return true;
  }
  if (order.refundNote && status === 'processed') { order.refundNote = null; save(); } // contestação desfeita
  return false;
}

const PAID = (x) => Boolean(x && x.status === 'processed' && x.status_detail === 'accredited');
const FAILED = ['failed', 'canceled', 'cancelled', 'refunded', 'expired'];

/**
 * Consulta uma order (API de Orders) no Mercado Pago e, se paga e válida, entrega o pedido.
 * Idempotente: chamar várias vezes para a mesma order não gera key duplicada.
 */
async function confirmOrder(mpOrderId) {
  const ref = String(mpOrderId || '');
  if (!enabled() || !/^[A-Za-z0-9_-]{1,64}$/.test(ref)) return null;
  if (inFlight.has(ref)) return null;
  inFlight.add(ref);
  try {
    const mo = await mp('GET', `/v1/orders/${encodeURIComponent(ref)}`);
    const order = orders().find((o) => o.id === mo.external_reference);
    if (!order) return null;
    if (order.mpOrderId && order.mpOrderId !== String(mo.id)) return null; // tem que ser a order criada para este pedido
    if (order.status === 'refunded' || delivering.has(order.id)) return publicOrder(order);
    if ((order.status === 'approved' || order.keyCode) && settleRefund(order, mo.status, mo.status_detail)) return publicOrder(order);
    if (order.status === 'approved') return publicOrder(order);

    const payments = mo.transactions?.payments || [];
    const paid = PAID(mo) || payments.some(PAID);
    if (!paid) {
      order.status = FAILED.includes(mo.status) ? 'failed' : 'pending';
      save();
      return publicOrder(order);
    }
    // Confere valor e moeda: tem que ser exatamente o do pedido.
    const paidAmount = Number(mo.total_paid_amount ?? payments.filter(PAID).reduce((t, x) => t + Number(x.paid_amount ?? x.amount ?? 0), 0));
    if ((mo.currency && mo.currency !== 'BRL') || Math.round(paidAmount * 100) !== Math.round(order.amount * 100)) {
      order.status = 'review';
      order.paymentId = String(mo.id);
      order.note = `Valor pago (${paidAmount} ${mo.currency || ''}) diferente do pedido`;
      save();
      return publicOrder(order);
    }
    return fulfill(order, String(mo.id));
  } finally {
    inFlight.delete(ref);
  }
}

/** Confere de novo um pedido ainda não pago (na volta do cliente para a loja). */
async function refresh(orderId, userId) {
  const o = orders().find((x) => x.id === orderId && x.userId === userId);
  if (o && o.status !== 'approved' && o.mpOrderId) await confirmOrder(o.mpOrderId);
}

/**
 * Ao ligar: confere os pedidos que ficaram parados (o bot caiu ou perdeu o aviso do Mercado Pago)
 * e entrega os que já foram pagos. Devolve quantos foram entregues.
 */
async function recoverPending(now = Date.now()) {
  if (!enabled() || !deliver) return 0;
  let delivered = 0;
  const stuck = orders().filter((o) => o.status === 'pending' && o.mpOrderId && now - o.createdAt < 30 * 86_400_000);
  for (const o of stuck) {
    try {
      await confirmOrder(o.mpOrderId);
      if (o.status === 'approved') delivered++;
    } catch (e) {
      console.error(`[loja] pedido parado ${o.id}:`, e.message);
    }
  }
  return delivered;
}

const REFUND_WINDOW = 181 * 86_400_000; // o Mercado Pago permite devolver até 180 dias após o pagamento
let refundCheckRunning = false;

/**
 * Uma vez por dia: confere no Mercado Pago as vendas que ainda podem ser devolvidas, para pegar
 * estornos cujo aviso não chegou. O momento fica salvo, então reiniciar o bot não repete a conferência.
 * Se nenhuma consulta funcionar (Mercado Pago fora do ar), tenta de novo na próxima chamada.
 */
async function dailyRefundCheck({ now = Date.now(), pauseMs = 250 } = {}) {
  const g = storage.getGuildState(GLOBAL);
  if (!enabled() || refundCheckRunning || now - (g.refundCheckAt || 0) < 86_400_000) return null;
  refundCheckRunning = true;
  try {
    const list = orders().filter((o) => o.status === 'approved' && now - (o.paidAt || o.createdAt) < REFUND_WINDOW && (o.mpOrderId || o.paymentId));
    const out = { checked: 0, refunded: 0, failed: 0 };
    for (const o of list) {
      try {
        // pago por aviso antigo (payment): confere o pagamento; senão, a order
        if (o.paymentId && o.paymentId !== o.mpOrderId) await confirmPayment(o.paymentId);
        else await confirmOrder(o.mpOrderId);
        out.checked++;
        if (o.status === 'refunded') out.refunded++;
      } catch (e) {
        out.failed++;
        console.error(`[loja] conferência do pedido ${o.id}:`, e.message);
      }
      await new Promise((r) => setTimeout(r, pauseMs)); // sem rajada na API
    }
    if (!out.failed || out.checked) {
      storage.getGuildState(GLOBAL).refundCheckAt = now;
      save();
    }
    return out;
  } finally {
    refundCheckRunning = false;
  }
}

function publicOrder(o) {
  return {
    id: o.id,
    plan: o.plan,
    planName: PLAN_NAMES[o.plan],
    days: o.days,
    amount: o.amount,
    status: o.status,
    keyCode: o.status === 'approved' ? o.keyCode : null,
    activated: o.activated,
    createdAt: o.createdAt,
    paidAt: o.paidAt,
    refundable: refundable(o),
    refundPending: Boolean(o.refundRequestedAt),
  };
}

function ordersOf(userId) {
  return orders().filter((o) => o.userId === userId).slice(0, 50).map(publicOrder);
}

function getOrder(id, userId) {
  const o = orders().find((x) => x.id === id && x.userId === userId);
  return o ? publicOrder(o) : null;
}

/** Para a aba Pagamento. */
function allOrders(limit = 100) {
  return orders().slice(0, limit).map((o) => ({ ...publicOrder(o), username: o.username, userId: o.userId, paymentId: o.paymentId, note: o.refundNote || (o.refundRequestedAt ? 'Reembolso em andamento' : null) || o.note || null, refundReview: Boolean(o.refundNote || o.refundRequestedAt), blockedUntil: o.status === 'refunded' && !o.blockCleared && o.refundedAt + REFUND_BLOCK > Date.now() ? o.refundedAt + REFUND_BLOCK : 0,
    product: PLAN_META[o.plan]?.product || 'security', extra: Boolean(PLAN_META[o.plan]?.extra) }));
}

/** Números das vendas para o resumo da aba Pagamento (todas as vendas, não só as 100 da lista). */
function salesStats(now = Date.now()) {
  const DAY = 86_400_000;
  const startOfDay = (ms) => { const d = new Date(ms); d.setHours(0, 0, 0, 0); return d.getTime(); };
  const today = startOfDay(now);
  const daily = Array.from({ length: 30 }, (_, i) => ({ day: today - (29 - i) * DAY, amount: 0, count: 0 }));
  const byProduct = { security: 0, mod: 0, combo: 0, extra: 0 };
  const out = { revenue: 0, revenue30: 0, revenuePrev30: 0, paid: 0, paid30: 0, pending: 0, failed: 0, review: 0, refunded: 0, refundReview: 0, customers: 0, byProduct, daily };
  const buyers = new Set();
  for (const o of orders()) {
    if (o.status === 'pending') { out.pending++; continue; }
    if (o.status === 'review') { out.review++; continue; }
    if (o.status === 'refunded') { out.refunded++; continue; }
    if (o.status !== 'approved') { out.failed++; continue; }
    if (o.refundNote || o.refundRequestedAt) out.refundReview++;
    const amount = Number(o.amount) || 0;
    const at = o.paidAt || o.createdAt;
    const meta = PLAN_META[o.plan] || { product: 'security', extra: false };
    out.revenue += amount;
    out.paid++;
    if (o.userId) buyers.add(o.userId);
    byProduct[meta.extra ? 'extra' : meta.product] += amount;
    if (at >= now - 30 * DAY) { out.revenue30 += amount; out.paid30++; }
    else if (at >= now - 60 * DAY) out.revenuePrev30 += amount;
    const idx = Math.floor((startOfDay(at) - daily[0].day) / DAY);
    if (idx >= 0 && idx < 30) { daily[idx].amount += amount; daily[idx].count++; }
  }
  out.customers = buyers.size;
  out.ticket = out.paid ? out.revenue / out.paid : 0;
  return out;
}

module.exports = { planMeta, PLAN_META, enabled, plans, parsePrice, createCheckout, verifySignature, confirmPayment, confirmOrder, recoverPending, dailyRefundCheck, requestRefund, purchaseBlockedUntil, clearPurchaseBlock, onRefund, refresh, onApproved, ordersOf, getOrder, allOrders, salesStats, PLAN_NAMES };
