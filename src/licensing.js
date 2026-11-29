'use strict';

/**
 * Assinaturas por servidor, ativadas com keys.
 *
 *  - Keys pagas (mensal/semestral/anual) são geradas pelo dono do bot no painel de dono
 *    e vendidas por fora (ex.: Pix). Ao ativar, somam dias à assinatura do servidor.
 *  - Key grátis de 24h: o usuário passa por um link com anúncio (work.ink, Linkvertise…)
 *    e recebe uma key pessoal. Uma por conta a cada 24h, e só em servidor sem assinatura paga.
 *  - Sem assinatura ativa o bot fica parado no servidor (sem proteção, comandos e painel).
 *  - Servidores cujo dono é dono do bot funcionam sempre.
 */
const crypto = require('node:crypto');
const storage = require('./storage');

const GLOBAL = '__global__';
const DAY = 86_400_000;

const PLANS = {
  free: { label: 'Grátis (24h)', days: 1 },
  monthly: { label: 'Mensal', days: 30 },
  semiannual: { label: 'Semestral', days: 180 },
  annual: { label: 'Anual', days: 365 },
  custom: { label: 'Personalizado', days: null },
};

/** Link com anúncio da key grátis. Fixo no código: o painel não consegue ver nem alterar. */
const FREE_KEY_URL = 'https://work.ink/3cAn/vantis-key';
const DEFAULT_SETTINGS = {
  freeKeyEnabled: true,
  freeKeyMinSeconds: 20, // tempo mínimo entre clicar e chegar no /key/claim
  prices: { monthly: 'R$ 14,90', semiannual: 'R$ 79,90', annual: 'R$ 149,90' },
  buyInfo: 'Entre no nosso servidor do Discord e abra um atendimento: a gente manda o Pix e, assim que o pagamento cair, entrega sua key.', // como comprar
  buyDiscordUrl: '', // convite do servidor de vendas/atendimento (discord.gg/…)
};

const list = (v) => (v || '').split(',').map((s) => s.trim()).filter(Boolean);
// Donos do bot, fixos pelo ID do Discord (o ID nunca muda; o nome de usuário pode mudar e ser reaproveitado).
//   681164190756503582 — j9sncgoat
//   342857260948652032 — xgonh
const DEFAULT_OWNER_IDS = ['681164190756503582', '342857260948652032'];
const ownerIds = new Set([...DEFAULT_OWNER_IDS, ...list(process.env.BOT_OWNER_IDS)]);
// Donos também por nome de usuário do Discord (o ID é descoberto sozinho quando o bot vê a pessoa).
// Reconhecer dono pelo nome de usuário fica DESLIGADO por padrão (nomes podem ser trocados e registrados por outra pessoa).
const ownerUsernames = new Set(list(process.env.BOT_OWNER_USERNAMES).map((u) => u.toLowerCase()));

function setOwners(ids) {
  for (const id of ids) if (id) ownerIds.add(id);
}
/** Dono do bot? Pelo ID, ou pelo nome de usuário (que já registra o ID). */
function isBotOwner(userId, username) {
  if (ownerIds.has(userId)) return true;
  if (username && ownerUsernames.has(String(username).toLowerCase())) {
    ownerIds.add(userId);
    return true;
  }
  return false;
}
const owners = () => [...ownerIds];
const ownerNames = () => [...ownerUsernames];

// Quem pode mexer na aba Pagamento (keys, dias, preços) sem ser dono do bot.
// Diferente do dono, os servidores dessas pessoas NÃO ficam liberados sem key.
const paymentUsernames = new Set(list(process.env.PAYMENT_MANAGER_USERNAMES || '').map((u) => u.toLowerCase()));
const paymentIds = new Set(list(process.env.PAYMENT_MANAGER_IDS));

/** Pode acessar a aba Pagamento? Donos do bot sempre podem. */
function canManagePayments(userId, username) {
  if (isBotOwner(userId, username)) return true;
  return paymentIds.has(userId) || Boolean(username && paymentUsernames.has(String(username).toLowerCase()));
}

function globalState() {
  const g = storage.getGuildState(GLOBAL);
  if (!g.keys) g.keys = [];
  if (!g.freeClaims) g.freeClaims = {};
  g.settings = { ...DEFAULT_SETTINGS, ...(g.settings || {}), prices: { ...DEFAULT_SETTINGS.prices, ...(g.settings?.prices || {}) } };
  delete g.settings.freeKeyUrl; // versões antigas guardavam o link aqui
  if (!g.settings.v || g.settings.v < 2) {
    g.settings.freeKeyEnabled = true; // versão anterior deixava desligada por padrão
    g.settings.v = 2;
  }
  return g;
}
const saveGlobal = () => storage.saveGuildState(GLOBAL);

function settings() {
  return globalState().settings;
}

function updateSettings(partial) {
  const g = globalState();
  const s = g.settings;
  if (typeof partial.freeKeyEnabled === 'boolean') s.freeKeyEnabled = partial.freeKeyEnabled;
  if (partial.freeKeyMinSeconds !== undefined) {
    const n = Number(partial.freeKeyMinSeconds);
    if (!Number.isInteger(n) || n < 0 || n > 600) throw new Error('Tempo mínimo precisa ser entre 0 e 600 segundos');
    s.freeKeyMinSeconds = n;
  }
  if (partial.prices && typeof partial.prices === 'object') {
    for (const k of ['monthly', 'semiannual', 'annual']) if (typeof partial.prices[k] === 'string') s.prices[k] = partial.prices[k].slice(0, 40);
  }
  if (typeof partial.buyInfo === 'string') s.buyInfo = partial.buyInfo.slice(0, 500);
  if (typeof partial.buyDiscordUrl === 'string') {
    const url = partial.buyDiscordUrl.trim();
    if (url && !/^https:\/\/(discord\.gg|(www\.)?discord\.com\/invite|discordapp\.com\/invite)\/[\w-]+\/?$/i.test(url)) {
      throw new Error('O link de compra precisa ser um convite do Discord (https://discord.gg/...)');
    }
    s.buyDiscordUrl = url;
  }
  saveGlobal();
  return s;
}

// ---------------------------------------------------------------------------
// Keys
// ---------------------------------------------------------------------------
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // sem 0/O/1/I para não confundir

function genCode() {
  const group = () => Array.from({ length: 4 }, () => ALPHABET[crypto.randomInt(ALPHABET.length)]).join('');
  return `VNTS-${group()}-${group()}-${group()}`;
}

const normalizeCode = (code) => String(code || '').trim().toUpperCase().replace(/\s+/g, '');

/** Gera keys novas. `days` só é usado no plano "custom". */
function createKeys({ plan, days, quantity = 1, note = '', createdBy, ownerId = null, allowFree = false }) {
  if (!PLANS[plan] || (plan === 'free' && !allowFree)) throw new Error('Plano inválido');
  const d = plan === 'custom' ? Number(days) : PLANS[plan].days;
  if (!Number.isInteger(d) || d < 1 || d > 3650) throw new Error('Duração inválida (1 a 3650 dias)');
  const q = Math.max(1, Math.min(100, Math.floor(Number(quantity)) || 1));
  const g = globalState();
  const used = new Set(g.keys.map((k) => k.code));
  const out = [];
  for (let i = 0; i < q; i++) {
    let code;
    do code = genCode();
    while (used.has(code));
    used.add(code);
    const key = { code, plan, days: d, note: String(note || '').slice(0, 100), createdAt: Date.now(), createdBy: createdBy || null, ownerId, redeemedAt: null, redeemedGuild: null, redeemedBy: null, revoked: false };
    g.keys.unshift(key);
    out.push(key);
  }
  // Keys grátis já usadas ou vencidas não precisam ficar para sempre.
  const cutoff = Date.now() - 30 * DAY;
  g.keys = g.keys.filter((k) => !(k.plan === 'free' && k.createdAt < cutoff));
  saveGlobal();
  return out;
}

/** Keys para a aba Pagamento. As grátis (geradas pelo link com anúncio) ficam de fora, só contadas. */
function listKeys({ includeFree = false } = {}) {
  const keys = globalState().keys;
  return includeFree ? keys : keys.filter((k) => k.plan !== 'free');
}

function freeKeyStats() {
  const keys = globalState().keys.filter((k) => k.plan === 'free');
  const day = Date.now() - DAY;
  return { last24h: keys.filter((k) => k.createdAt > day).length, redeemed: keys.filter((k) => k.redeemedAt).length, total: keys.length };
}

const freeKeyUrl = () => FREE_KEY_URL;

function revokeKey(code) {
  const key = globalState().keys.find((k) => k.code === normalizeCode(code));
  if (!key) throw new Error('Key não encontrada');
  if (key.redeemedAt) throw new Error('Essa key já foi usada; para tirar o acesso, cancele a assinatura do servidor');
  key.revoked = true;
  saveGlobal();
  return key;
}

// ---------------------------------------------------------------------------
// Assinatura do servidor
// ---------------------------------------------------------------------------
/**
 * Servidores do dono do bot funcionam sem key: quando ele é o dono do servidor
 * ou é membro com Administrador.
 */
function isOwnerGuild(guild) {
  if (!guild?.ownerId) return false;
  if (ownerIds.has(guild.ownerId)) return true;
  const members = guild.members?.cache;
  if (!members) return false;
  for (const id of ownerIds) {
    const m = members.get(id);
    if (m && m.permissions?.has?.('Administrator')) return true;
  }
  return false;
}

/** O bot pode funcionar neste servidor? Aceita o objeto do servidor ou só o ID. */
function isActive(guildOrId) {
  if (typeof guildOrId === 'object' && isOwnerGuild(guildOrId)) return true;
  const id = typeof guildOrId === 'object' ? guildOrId.id : guildOrId;
  const lic = storage.getGuildState(id).license;
  return Boolean(lic && lic.expiresAt > Date.now());
}

function status(guild) {
  if (isOwnerGuild(guild)) return { active: true, owner: true, plan: 'owner', label: 'Servidor do dono do bot', expiresAt: null };
  const lic = storage.getGuildState(guild.id).license;
  const active = Boolean(lic && lic.expiresAt > Date.now());
  return {
    active,
    owner: false,
    plan: lic?.plan || null,
    label: lic ? PLANS[lic.plan]?.label || lic.plan : 'Sem assinatura',
    expiresAt: lic?.expiresAt || null,
    since: lic?.since || null,
    history: (lic?.history || []).slice(0, 20),
  };
}

function applyDays(guildId, { plan, days, byId, code = null }) {
  const st = storage.getGuildState(guildId);
  const now = Date.now();
  const cur = st.license;
  const base = cur && cur.expiresAt > now ? cur.expiresAt : now;
  // Plano grátis não soma: vale 24h a partir de agora.
  const expiresAt = plan === 'free' ? now + days * DAY : base + days * DAY;
  // O plano exibido é o mais "forte" já ativo (uma key grátis não rebaixa um plano pago).
  const keepPaid = cur && cur.expiresAt > now && cur.plan !== 'free';
  st.license = {
    plan: keepPaid && plan === 'free' ? cur.plan : plan,
    expiresAt,
    since: cur && cur.expiresAt > now ? cur.since : now,
    notified: {},
    history: [{ at: now, plan, days, byId: byId || null, code }, ...(cur?.history || [])].slice(0, 30),
  };
  storage.saveGuildState(guildId);
  return st.license;
}

/** Ativa uma key num servidor. Devolve a licença ou lança um erro com mensagem amigável. */
const failedRedeems = new Map(); // userId -> [timestamps]
const REDEEM_WINDOW = 10 * 60_000;
const REDEEM_MAX_FAILS = 8;

function redeem(guild, rawCode, userId) {
  const now = Date.now();
  const fails = (failedRedeems.get(userId) || []).filter((t) => now - t < REDEEM_WINDOW);
  if (fails.length >= REDEEM_MAX_FAILS) {
    throw new Error('Muitas tentativas com key errada. Espere alguns minutos e tente de novo.');
  }
  try {
    return redeemOnce(guild, rawCode, userId);
  } catch (e) {
    if (!e.noPenalty) {
      fails.push(now);
      failedRedeems.set(userId, fails);
    }
    throw e;
  }
}

function redeemOnce(guild, rawCode, userId) {
  if (isOwnerGuild(guild)) throw Object.assign(new Error('Este servidor já é liberado (é de um dono do bot); não gaste uma key aqui.'), { noPenalty: true });
  const code = normalizeCode(rawCode);
  if (!/^VNTS-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(code)) throw new Error('Formato de key inválido. Ela tem o formato VNTS-XXXX-XXXX-XXXX.');
  const g = globalState();
  const key = g.keys.find((k) => k.code === code);
  if (!key || key.revoked) throw new Error('Key inválida ou cancelada.');
  if (key.redeemedAt) throw new Error('Essa key já foi usada.');
  if (key.plan === 'free') {
    if (key.ownerId && key.ownerId !== userId) throw new Error('Essa key grátis é pessoal e pertence a outra conta.');
    if (Date.now() - key.createdAt > DAY) throw new Error('Essa key grátis venceu. Pegue outra.');
    const lic = storage.getGuildState(guild.id).license;
    if (lic && lic.expiresAt > Date.now() && lic.plan !== 'free') throw new Error('Este servidor já tem assinatura paga ativa; a key grátis não é necessária.');
  }
  key.redeemedAt = Date.now();
  key.redeemedGuild = guild.id;
  key.redeemedBy = userId;
  saveGlobal();
  return applyDays(guild.id, { plan: key.plan, days: key.days, byId: userId, code });
}

/** Dono do bot: dá dias direto a um servidor (sem key). */
function grant(guildId, days, byId, plan = 'custom') {
  const d = Number(days);
  if (!Number.isInteger(d) || d < 1 || d > 3650) throw new Error('Duração inválida (1 a 3650 dias)');
  return applyDays(guildId, { plan, days: d, byId });
}

/** Dono do bot: encerra a assinatura de um servidor agora. */
function cancel(guildId, byId) {
  const st = storage.getGuildState(guildId);
  if (!st.license) return null;
  st.license.expiresAt = Date.now();
  st.license.notified = { d3: true, d1: true, expired: true }; // foi cancelado, não "expirou": sem aviso de vencimento
  st.license.history = [{ at: Date.now(), plan: 'cancel', days: 0, byId }, ...(st.license.history || [])].slice(0, 30);
  storage.saveGuildState(guildId);
  return st.license;
}

// ---------------------------------------------------------------------------
// Key grátis (link com anúncio)
// ---------------------------------------------------------------------------
function freeKeyAvailableAt(userId) {
  const last = globalState().freeClaims[userId] || 0;
  return last + DAY;
}

/** Gera a key grátis pessoal de 24h. Uma por conta a cada 24h. */
function claimFreeKey(userId) {
  const s = settings();
  if (!s.freeKeyEnabled) throw new Error('A key grátis está desativada no momento.');
  const g = globalState();
  const next = freeKeyAvailableAt(userId);
  if (Date.now() < next) {
    const h = Math.ceil((next - Date.now()) / 3_600_000);
    throw new Error(`Você já pegou uma key grátis nas últimas 24h. Tente de novo em ${h}h.`);
  }
  g.freeClaims[userId] = Date.now();
  // limpa registros com mais de 2 dias
  for (const [id, at] of Object.entries(g.freeClaims)) if (Date.now() - at > 2 * DAY) delete g.freeClaims[id];
  const [key] = createKeys({ plan: 'free', quantity: 1, createdBy: userId, ownerId: userId, note: 'Key grátis (link com anúncio)', allowFree: true });
  return key;
}

/**
 * Avisos de vencimento: devolve o que precisa ser avisado agora ('d3', 'd1', 'expired') e marca como avisado.
 * Quem chama (index.js) manda a mensagem.
 */
function dueNotices(guild) {
  if (isOwnerGuild(guild)) return [];
  const st = storage.getGuildState(guild.id);
  const lic = st.license;
  if (!lic) return [];
  lic.notified = lic.notified || {};
  const left = lic.expiresAt - Date.now();
  const out = [];
  if (left <= 0) {
    if (!lic.notified.expired) out.push('expired');
    lic.notified.expired = true;
  } else if (lic.plan !== 'free') {
    if (left <= DAY && !lic.notified.d1) {
      out.push('d1');
      lic.notified.d1 = lic.notified.d3 = true;
    } else if (left <= 3 * DAY && !lic.notified.d3) {
      out.push('d3');
      lic.notified.d3 = true;
    }
  }
  if (out.length) storage.saveGuildState(guild.id);
  return out;
}

module.exports = {
  PLANS,
  setOwners,
  isBotOwner,
  owners,
  ownerNames,
  canManagePayments,
  settings,
  updateSettings,
  createKeys,
  listKeys,
  freeKeyStats,
  freeKeyUrl,
  revokeKey,
  isActive,
  status,
  redeem,
  grant,
  cancel,
  claimFreeKey,
  freeKeyAvailableAt,
  dueNotices,
  normalizeCode,
};
