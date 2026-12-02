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
  extra: { label: 'Servidor adicional', days: null }, // +1 vaga na assinatura da conta
};

/** Vagas de servidor incluídas em toda assinatura. Mais que isso, só com servidor adicional. */
const BASE_SLOTS = 3;

/**
 * Produtos vendidos separadamente, cada um com a sua assinatura (key, vagas, key grátis):
 *   security  anti-raid, anti-nuke, backups (o VANTIS original)
 *   mod       moderação completa (automod, comandos, anti-NSFW, logs...)
 * Uma key "combo" ativa os dois de uma vez.
 */
const PRODUCTS = {
  security: { id: 'security', name: 'VANTIS Security', short: 'Security' },
  mod: { id: 'mod', name: 'VANTIS Mod', short: 'Mod' },
};
const KEY_PRODUCTS = ['security', 'mod', 'combo'];
const productOf = (p) => (p === 'mod' ? 'mod' : 'security');

/** Link com anúncio da key grátis. Fixo no código: o painel não consegue ver nem alterar. */
const FREE_KEY_URL = 'https://work.ink/3cAn/vantis-key';
const DEFAULT_SETTINGS = {
  freeKeyEnabled: true,
  freeKeyMinSeconds: 20, // tempo mínimo entre clicar e chegar no /key/claim
  prices: { monthly: 'R$ 14,90', semiannual: 'R$ 79,90', annual: 'R$ 149,90' },
  extraPrices: { monthly: 'R$ 4,90', semiannual: 'R$ 24,90', annual: 'R$ 44,90' }, // por servidor adicional
  modPrices: { monthly: 'R$ 14,90', semiannual: 'R$ 79,90', annual: 'R$ 149,90' }, // VANTIS Mod
  modExtraPrices: { monthly: 'R$ 4,90', semiannual: 'R$ 24,90', annual: 'R$ 44,90' },
  comboPrices: { monthly: 'R$ 24,90', semiannual: 'R$ 134,90', annual: 'R$ 249,90' }, // Security + Mod juntos
  modLaunched: false, // o VANTIS Mod só aparece na loja e no Hub dos clientes depois que o dono lançar
  buyInfo: '', // (antigo: venda pelo Discord; não aparece mais para o cliente)
  refundAuto: false, // botão "Pedir reembolso" na loja (devolve o dinheiro sozinho); desligado até o dono ligar
};

const list = (v) => (v || '').split(',').map((s) => s.trim()).filter(Boolean);
// Donos do bot, fixos pelo ID do Discord (o ID nunca muda; o nome de usuário pode mudar e ser reaproveitado).
//   681164190756503582 — j9sncgoat
//   342857260948652032 — xgonh
//   1571715928604020817 — terceiro admin (adicionado em 01/12/2026)
const DEFAULT_OWNER_IDS = ['681164190756503582', '342857260948652032', '1571715928604020817'];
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
  g.settings = {
    ...DEFAULT_SETTINGS,
    ...(g.settings || {}),
    prices: { ...DEFAULT_SETTINGS.prices, ...(g.settings?.prices || {}) },
    extraPrices: { ...DEFAULT_SETTINGS.extraPrices, ...(g.settings?.extraPrices || {}) },
    modPrices: { ...DEFAULT_SETTINGS.modPrices, ...(g.settings?.modPrices || {}) },
    modExtraPrices: { ...DEFAULT_SETTINGS.modExtraPrices, ...(g.settings?.modExtraPrices || {}) },
    comboPrices: { ...DEFAULT_SETTINGS.comboPrices, ...(g.settings?.comboPrices || {}) },
  };
  delete g.settings.buyDiscordUrl; // não há mais servidor do Discord para atendimento
  delete g.settings.freeKeyUrl; // versões antigas guardavam o link aqui
  if (!g.settings.v || g.settings.v < 2) {
    g.settings.freeKeyEnabled = true; // versão anterior deixava desligada por padrão
    g.settings.v = 2;
  }
  if (g.settings.v < 3) {
    // O anual (R$ 249,90) saía mais caro que dois semestrais (2 × R$ 99,90). Só muda se os preços ainda forem esses.
    for (const group of ['prices', 'modPrices']) {
      const p = g.settings[group];
      if (p.semiannual === 'R$ 99,90' && p.annual === 'R$ 249,90') p.annual = 'R$ 179,90';
    }
    g.settings.v = 3;
  }
  return g;
}
// Cache curto de "o produto está ativo neste servidor?" (chamado a cada mensagem). Qualquer
// mudança em assinaturas passa por saveGlobal, que limpa o cache na hora.
const activeCache = new Map(); // `${produto}:${guildId}` -> { at, v }
const ACTIVE_TTL = 15_000;
const saveGlobal = () => { activeCache.clear(); storage.saveGuildState(GLOBAL); };

function settings() {
  return globalState().settings;
}

function updateSettings(partial) {
  const g = globalState();
  const s = g.settings;
  if (typeof partial.freeKeyEnabled === 'boolean') s.freeKeyEnabled = partial.freeKeyEnabled;
  if (typeof partial.modLaunched === 'boolean') s.modLaunched = partial.modLaunched;
  if (typeof partial.refundAuto === 'boolean') s.refundAuto = partial.refundAuto;
  if (partial.freeKeyMinSeconds !== undefined) {
    const n = Number(partial.freeKeyMinSeconds);
    if (!Number.isInteger(n) || n < 0 || n > 600) throw new Error('Tempo mínimo precisa ser entre 0 e 600 segundos');
    s.freeKeyMinSeconds = n;
  }
  if (partial.prices && typeof partial.prices === 'object') {
    for (const k of ['monthly', 'semiannual', 'annual']) {
      if (typeof partial.prices[k] !== 'string') continue;
      // A loja cobra o valor escrito aqui: precisa ter um número (ex.: "R$ 14,90").
      if (!/\d/.test(partial.prices[k])) throw new Error('O preço precisa ter um valor, por exemplo "R$ 14,90".');
      s.prices[k] = partial.prices[k].slice(0, 40);
    }
  }
  for (const group of ['extraPrices', 'modPrices', 'modExtraPrices', 'comboPrices']) {
    if (!partial[group] || typeof partial[group] !== 'object') continue;
    for (const k of ['monthly', 'semiannual', 'annual']) {
      if (typeof partial[group][k] !== 'string') continue;
      if (!/\d/.test(partial[group][k])) throw new Error('Todo preço precisa ter um valor, por exemplo "R$ 14,90".');
      s[group][k] = partial[group][k].slice(0, 40);
    }
  }
  if (typeof partial.buyInfo === 'string') s.buyInfo = partial.buyInfo.slice(0, 500);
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

/** Gera keys novas. `days` só é usado no plano "custom" e no servidor adicional. `product`: security, mod ou combo. */
function createKeys({ plan, days, quantity = 1, note = '', createdBy, ownerId = null, allowFree = false, product = 'security' }) {
  if (!PLANS[plan] || (plan === 'free' && !allowFree)) throw new Error('Plano inválido');
  if (!KEY_PRODUCTS.includes(product)) throw new Error('Produto inválido');
  if (product === 'combo' && (plan === 'extra' || plan === 'free')) throw new Error('O combo vale só para planos (mensal, semestral, anual ou personalizado).');
  const d = plan === 'custom' || plan === 'extra' ? Number(days) : PLANS[plan].days;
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
    const key = { code, product, plan, days: d, note: String(note || '').slice(0, 100), createdAt: Date.now(), createdBy: createdBy || null, ownerId, redeemedAt: null, redeemedGuild: null, redeemedBy: null, revoked: false };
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

// ---------------------------------------------------------------------------
// Assinatura da CONTA: a key ativa na conta de quem comprou e cobre todos os
// servidores em que essa pessoa é dona ou administradora.
// (Licenças antigas por servidor continuam valendo até vencer.)
// ---------------------------------------------------------------------------
/** Licenças das contas de um produto (Security fica em userLicenses, por compatibilidade). */
function userLicenses(product = 'security') {
  const g = globalState();
  const field = productOf(product) === 'mod' ? 'modLicenses' : 'userLicenses';
  if (!g[field]) g[field] = {};
  return g[field];
}
const liveLic = (lic) => Boolean(lic && lic.expiresAt > Date.now());

/** Quantas vagas de servidor a conta tem agora (3 do plano + servidores adicionais em dia). */
function capacity(lic) {
  if (!liveLic(lic)) return 0;
  return BASE_SLOTS + (lic.extras || []).filter((x) => x.expiresAt > Date.now()).length;
}

/** Servidores que ocupam vaga (na ordem em que foram escolhidos; os que passarem da capacidade ficam de fora). */
function coveredServers(lic) {
  return (lic?.servers || []).slice(0, capacity(lic));
}

const isAdminOf = (guild, uid) => {
  if (guild.ownerId === uid) return true;
  const m = guild.members?.cache?.get(uid);
  return Boolean(m && m.permissions?.has?.('Administrator'));
};

/**
 * Quem cobre este servidor: um assinante ativo que ainda é dono ou admin dele.
 * Servidores do assinante entram SOZINHOS nas vagas livres (sem clicar em nada),
 * menos os que ele liberou de propósito.
 */
function coveringSubscriber(guild, product = 'security') {
  if (!guild?.id) return null;
  const all = Object.entries(userLicenses(product));
  for (const [uid, lic] of all) {
    if (coveredServers(lic).includes(guild.id) && isAdminOf(guild, uid)) return uid;
  }
  if (isOwnerGuild(guild)) return null;
  for (const [uid, lic] of all) {
    if (!liveLic(lic) || !isAdminOf(guild, uid) || (lic.released || []).includes(guild.id)) continue;
    if (claimSlot(lic, guild.id)) return uid;
  }
  return null;
}

/** Põe o servidor numa vaga livre da conta. Devolve false se não houver vaga. */
function claimSlot(lic, guildId) {
  // tira da lista quem já não cabe ou foi para trás (mantém a ordem de quem já estava)
  lic.servers = coveredServers(lic).filter((id) => id !== guildId);
  if (lic.servers.length >= capacity(lic)) return false;
  lic.servers.push(guildId);
  saveGlobal();
  return true;
}

/** Preenche as vagas livres da conta com os servidores (do bot) em que a pessoa é dona ou admin. */
function fillSlots(userId, guilds, product = 'security') {
  const lic = userLicenses(product)[userId];
  if (!liveLic(lic)) return;
  const list = [...guilds].sort((a, b) => (a.joinedTimestamp || 0) - (b.joinedTimestamp || 0));
  for (const guild of list) {
    if (coveredServers(lic).length >= capacity(lic)) break;
    if (coveredServers(lic).includes(guild.id) || (lic.released || []).includes(guild.id)) continue;
    if (isOwnerGuild(guild) || !isAdminOf(guild, userId)) continue;
    if (coveringSubscriber(guild, product)) continue; // já protegido por outra pessoa
    claimSlot(lic, guild.id);
  }
}

/** Usa uma vaga da conta para proteger este servidor. */
function assignServer(userId, guild, product = 'security') {
  const lic = userLicenses(product)[userId];
  if (!liveLic(lic)) throw new Error('Sua conta não tem plano ativo.');
  if (isOwnerGuild(guild)) throw new Error('Este servidor já é liberado pelo dono do bot; não gaste uma vaga.');
  if (!isAdminOf(guild, userId)) throw new Error('Você precisa ser Owner do Servidor ou administrador.');
  lic.released = (lic.released || []).filter((id) => id !== guild.id);
  if (coveredServers(lic).includes(guild.id)) { saveGlobal(); return lic; }
  if (!claimSlot(lic, guild.id)) {
    saveGlobal();
    const cap = capacity(lic);
    throw Object.assign(new Error(`Suas ${cap} vagas já estão em uso. Libere a vaga de outro servidor ou compre um servidor adicional.`), { code: 'NO_SLOT' });
  }
  return lic;
}

/** Libera a vaga de um servidor (ele deixa de ser protegido por esta conta). */
function releaseServer(userId, guildId, product = 'security') {
  const lic = userLicenses(product)[userId];
  if (!lic?.servers?.includes(guildId)) return false;
  lic.servers = lic.servers.filter((id) => id !== guildId);
  // liberado de propósito: não volta sozinho para a vaga
  lic.released = [...new Set([...(lic.released || []), guildId])].slice(-100);
  saveGlobal();
  return true;
}

/** O produto pode funcionar neste servidor? Aceita o objeto do servidor ou só o ID. */
function isActive(guildOrId, product = 'security') {
  const guild = typeof guildOrId === 'object' ? guildOrId : null;
  const id = guild ? guild.id : guildOrId;
  const ck = `${product}:${id}:${guild ? 1 : 0}`;
  const hit = activeCache.get(ck);
  if (hit && Date.now() - hit.at < ACTIVE_TTL) return hit.v;
  const v = computeActive(guild, id, product);
  activeCache.set(ck, { at: Date.now(), v });
  if (activeCache.size > 5000) activeCache.clear();
  return v;
}

function computeActive(guild, id, product) {
  if (guild && isOwnerGuild(guild)) return true;
  if (productOf(product) === 'security' && liveLic(storage.getGuildState(id).license)) return true; // licença antiga do servidor
  return Boolean(guild && coveringSubscriber(guild, product));
}

function describe(lic) {
  return {
    plan: lic?.plan || null,
    label: lic ? PLANS[lic.plan]?.label || lic.plan : 'Sem assinatura',
    expiresAt: lic?.expiresAt || null,
    since: lic?.since || null,
    history: (lic?.history || []).slice(0, 20),
  };
}

/** Situação da assinatura de um servidor (para o painel e o bot). */
function status(guild, product = 'security') {
  if (isOwnerGuild(guild)) return { active: true, owner: true, via: 'owner', plan: 'owner', label: 'Servidor do dono do bot', expiresAt: null };
  const sub = coveringSubscriber(guild, product);
  if (sub) {
    // Outros admins do servidor veem que está coberto, mas nunca a key de quem pagou.
    const d = describe(userLicenses(product)[sub]);
    return { active: true, owner: false, via: 'account', subscriberId: sub, ...d, history: d.history.map(({ code, ...h }) => h) };
  }
  if (productOf(product) !== 'security') return { active: false, owner: false, via: null, ...describe(null) };
  const lic = storage.getGuildState(guild.id).license;
  if (liveLic(lic)) return { active: true, owner: false, via: 'server', ...describe(lic) };
  return { active: false, owner: false, via: null, ...describe(lic) };
}

/** Situação da assinatura da conta de uma pessoa. */
function userStatus(userId, product = 'security') {
  if (isBotOwner(userId)) return { product: productOf(product), active: true, owner: true, plan: 'owner', label: 'Dono do bot', expiresAt: null, history: [] };
  const lic = userLicenses(product)[userId];
  const extrasLive = (lic?.extras || []).filter((x) => x.expiresAt > Date.now());
  return {
    product: productOf(product),
    active: liveLic(lic),
    owner: false,
    ...describe(lic),
    slots: capacity(lic),
    baseSlots: BASE_SLOTS,
    extras: extrasLive.map((x) => ({ expiresAt: x.expiresAt })),
    servers: coveredServers(lic),
    keyCode: liveLic(lic) && lic.plan !== 'free' ? lic.keyCode || null : null,
  };
}

/** A conta tem plano ativo que não seja a key grátis? (Dias dados pelo dono contam.) */
function hasPaidPlan(userId, product = 'security') {
  const lic = userLicenses(product)[userId];
  return liveLic(lic) && lic.plan !== 'free';
}

/** Soma dias a uma licença (conta ou servidor). Plano grátis não soma: vale 24h a partir de agora. */
function nextLicense(cur, { plan, days, byId, code = null }) {
  const now = Date.now();
  const live = liveLic(cur);
  const base = live ? cur.expiresAt : now;
  const keepPaid = live && cur.plan !== 'free';
  return {
    servers: cur?.servers || [],
    released: cur?.released || [],
    extras: cur?.extras || [],
    // UMA key paga por conta: renovar soma tempo nessa mesma key.
    keyCode: keepPaid && cur.keyCode ? cur.keyCode : plan === 'free' ? null : code || genCode(),
    plan: keepPaid && plan === 'free' ? cur.plan : plan,
    expiresAt: plan === 'free' ? Math.max(now + days * DAY, live ? cur.expiresAt : 0) : base + days * DAY,
    since: live ? cur.since : now,
    notified: {},
    history: [{ at: now, plan, days, byId: byId || null, code }, ...(cur?.history || [])].slice(0, 30),
  };
}

function applyDays(guildId, opts) {
  activeCache.clear();
  const st = storage.getGuildState(guildId);
  st.license = nextLicense(st.license, opts);
  storage.saveGuildState(guildId);
  return st.license;
}

function applyUserDays(userId, opts, product = 'security') {
  const all = userLicenses(product);
  all[userId] = nextLicense(all[userId], opts);
  saveGlobal();
  return all[userId];
}

/** Ativa uma key NA CONTA de quem ativou. Devolve a licença da conta ou lança um erro amigável. */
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
  if (isBotOwner(userId)) throw Object.assign(new Error('Você é dono do bot: seus servidores já funcionam sem key. Não gaste uma key.'), { noPenalty: true });
  const code = normalizeCode(rawCode);
  if (!/^VNTS-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(code)) throw new Error('Formato de key inválido. Ela tem o formato VNTS-XXXX-XXXX-XXXX.');
  const g = globalState();
  const key = g.keys.find((k) => k.code === code);
  if (!key || key.revoked) throw new Error('Key inválida ou cancelada.');
  if (key.redeemedAt) throw new Error('Essa key já foi usada.');
  const keyProduct = key.product || 'security';
  const targets = keyProduct === 'combo' ? ['security', 'mod'] : [keyProduct];
  const label = keyProduct === 'combo' ? 'Security e Mod' : PRODUCTS[keyProduct].short;
  if (key.plan === 'free') {
    if (key.ownerId && key.ownerId !== userId) throw new Error('Essa key grátis é pessoal e pertence a outra conta.');
    if (Date.now() - key.createdAt > DAY) throw new Error('Essa key grátis venceu. Pegue outra.');
    const mine = userLicenses(keyProduct)[userId];
    if (liveLic(mine) && mine.plan !== 'free') throw Object.assign(new Error(`Sua conta já tem plano pago ativo do ${label}; a key grátis não é necessária.`), { noPenalty: true });
  }
  if (key.plan === 'extra' && !liveLic(userLicenses(keyProduct)[userId])) {
    throw Object.assign(new Error(`Servidor adicional só pode ser ativado em conta com plano ativo do ${label}. Ative um plano primeiro.`), { noPenalty: true });
  }
  key.redeemedAt = Date.now();
  key.redeemedGuild = guild?.id || null; // só para registro: a key vale para a conta
  key.redeemedBy = userId;
  saveGlobal();
  let first = null;
  for (const product of targets) {
    const lic = key.plan === 'extra'
      ? addExtraSlot(userId, key.days, userId, code, product)
      : applyUserDays(userId, { plan: key.plan, days: key.days, byId: userId, code }, product);
    if (key.plan !== 'extra' && lic.keyCode !== code) key.mergedInto = lic.keyCode; // renovação: somou na key da conta
    first ??= lic;
    // Ativou dentro de um servidor: ele já ocupa a primeira vaga livre.
    if (guild) {
      try {
        assignServer(userId, guild, product);
      } catch {
        /* sem vaga ou servidor do dono: a pessoa escolhe depois */
      }
    }
  }
  saveGlobal();
  return Object.assign(first, { activatedProduct: keyProduct });
}

/** Esta key já foi ativada por esta conta? */
function redeemedByUser(code, userId) {
  const key = globalState().keys.find((k) => k.code === normalizeCode(code));
  return Boolean(key?.redeemedAt && key.redeemedBy === userId);
}

/**
 * Compra devolvida: a key deixa de valer e a conta que a ativou perde só o que veio dela
 * (os dias do plano, ou a vaga do servidor adicional). Repetir não desconta de novo.
 */
function reverseKey(code) {
  const key = globalState().keys.find((k) => k.code === normalizeCode(code));
  if (!key || key.refundedAt) return false;
  const now = Date.now();
  key.refundedAt = now;
  key.revoked = true;
  const keyProduct = key.product || 'security';
  for (const product of keyProduct === 'combo' ? ['security', 'mod'] : [keyProduct]) {
    const lic = key.redeemedBy && userLicenses(product)[key.redeemedBy];
    if (!lic) continue;
    const entry = { at: now, plan: 'refund', days: key.days, byId: null, code: key.code };
    if (key.plan === 'extra') {
      // vagas antigas não guardavam a key: acha pelo momento da ativação
      const extras = lic.extras || [];
      let i = extras.findIndex((x) => x.code === key.code);
      if (i < 0) i = extras.findIndex((x) => !x.code && Math.abs((x.boughtAt || 0) - key.redeemedAt) < 5000);
      if (i < 0) continue;
      lic.extras = extras.filter((_, n) => n !== i);
    } else {
      // A assinatura já acabou, ou recomeçou depois desta compra: estes dias não estão mais nela.
      if (!liveLic(lic) || lic.since > key.redeemedAt + 5000) continue;
      lic.expiresAt = Math.max(now, lic.expiresAt - key.days * DAY);
      if (lic.expiresAt <= now) lic.notified = { d3: true, d1: true, expired: true };
    }
    lic.history = [entry, ...(lic.history || [])].slice(0, 30);
  }
  saveGlobal();
  return true;
}

/** +1 servidor adicional na conta por `days` dias. */
function addExtraSlot(userId, days, byId, code = null, product = 'security') {
  const lic = userLicenses(product)[userId];
  if (!liveLic(lic)) throw new Error('A conta precisa ter plano ativo.');
  lic.extras = (lic.extras || []).filter((x) => x.expiresAt > Date.now());
  lic.extras.push({ expiresAt: Date.now() + Number(days) * DAY, boughtAt: Date.now(), code });
  lic.history = [{ at: Date.now(), plan: 'extra', days: Number(days), byId: byId || null, code }, ...(lic.history || [])].slice(0, 30);
  saveGlobal();
  return lic;
}

/** Dono do bot: dá dias direto a um servidor (sem key). */
function grant(guildId, days, byId, plan = 'custom') {
  const d = Number(days);
  if (!Number.isInteger(d) || d < 1 || d > 3650) throw new Error('Duração inválida (1 a 3650 dias)');
  return applyDays(guildId, { plan, days: d, byId });
}

/** Dono do bot: dá dias direto a uma conta (sem key). */
function grantUser(userId, days, byId, plan = 'custom', product = 'security') {
  const d = Number(days);
  if (!Number.isInteger(d) || d < 1 || d > 3650) throw new Error('Duração inválida (1 a 3650 dias)');
  return applyUserDays(userId, { plan, days: d, byId }, product);
}

function endLicense(lic, byId) {
  lic.expiresAt = Date.now();
  lic.notified = { d3: true, d1: true, expired: true }; // foi cancelado, não "expirou": sem aviso de vencimento
  lic.history = [{ at: Date.now(), plan: 'cancel', days: 0, byId }, ...(lic.history || [])].slice(0, 30);
}

/** Encerra agora a licença antiga de um servidor. */
function cancel(guildId, byId) {
  activeCache.clear();
  const st = storage.getGuildState(guildId);
  if (!st.license) return null;
  endLicense(st.license, byId);
  storage.saveGuildState(guildId);
  return st.license;
}

/** Encerra agora a assinatura de uma conta (todos os servidores dela param). */
function cancelUser(userId, byId, product = 'security') {
  const lic = userLicenses(product)[userId];
  if (!lic) return null;
  endLicense(lic, byId);
  saveGlobal();
  return lic;
}

/** Assinantes (contas) para a aba Pagamento. */
function subscribers(product = 'security') {
  return Object.entries(userLicenses(product))
    .map(([userId, lic]) => ({ userId, product: productOf(product), active: liveLic(lic), ...describe(lic), slots: capacity(lic), used: coveredServers(lic).length }))
    .sort((a, b) => Number(b.active) - Number(a.active) || (b.expiresAt || 0) - (a.expiresAt || 0));
}

/** Avisos de vencimento das contas: [{ userId, kind }] ('d3', 'd1', 'expired'). */
function userDueNotices(product = 'security') {
  const out = [];
  let silent = false;
  for (const [userId, lic] of Object.entries(userLicenses(product))) {
    lic.notified = lic.notified || {};
    const left = lic.expiresAt - Date.now();
    if (left <= 0) {
      if (!lic.notified.expired) {
        // O Mod não avisava antes: quem venceu há mais de 2 dias só é marcado, sem receber aviso atrasado.
        if (productOf(product) === 'mod' && left < -2 * DAY) silent = true;
        else out.push({ userId, kind: 'expired', product: productOf(product) });
      }
      lic.notified.expired = true;
    } else if (lic.plan !== 'free') {
      if (left <= DAY && !lic.notified.d1) {
        out.push({ userId, kind: 'd1', product: productOf(product) });
        lic.notified.d1 = lic.notified.d3 = true;
      } else if (left <= 3 * DAY && !lic.notified.d3) {
        out.push({ userId, kind: 'd3', product: productOf(product) });
        lic.notified.d3 = true;
      }
    }
  }
  if (out.length || silent) saveGlobal();
  return out;
}

/** Texto do aviso de vencimento da conta, com o produto. */
function noticeText(kind, product = 'security') {
  const { name, id } = PRODUCTS[productOf(product)];
  const stops = id === 'mod' ? 'a moderação para' : 'a proteção para';
  return {
    title: kind === 'expired' ? `Sua assinatura do ${name} expirou` : kind === 'd1' ? `Sua assinatura do ${name} vence amanhã` : `Sua assinatura do ${name} vence em 3 dias`,
    body: kind === 'expired'
      ? `${id === 'mod' ? 'A moderação parou' : 'A proteção parou'} nos servidores cobertos por esta assinatura.`
      : `Quando vencer, ${stops} nos servidores cobertos por esta assinatura.`,
  };
}

// ---------------------------------------------------------------------------
// Key grátis (link com anúncio)
// ---------------------------------------------------------------------------
const claimId = (userId, product) => (productOf(product) === 'mod' ? `mod:${userId}` : userId);

function freeKeyAvailableAt(userId, product = 'security') {
  const last = globalState().freeClaims[claimId(userId, product)] || 0;
  return last + DAY;
}

/** Gera a key grátis pessoal de 24h. Uma por conta a cada 24h. */
function claimFreeKey(userId, product = 'security') {
  const s = settings();
  if (!s.freeKeyEnabled) throw new Error('A key grátis está desativada no momento.');
  const g = globalState();
  const next = freeKeyAvailableAt(userId, product);
  if (Date.now() < next) {
    const h = Math.ceil((next - Date.now()) / 3_600_000);
    throw new Error(`Você já pegou uma key grátis do ${PRODUCTS[productOf(product)].short} nas últimas 24h. Tente de novo em ${h}h.`);
  }
  g.freeClaims[claimId(userId, product)] = Date.now();
  // limpa registros com mais de 2 dias
  for (const [id, at] of Object.entries(g.freeClaims)) if (Date.now() - at > 2 * DAY) delete g.freeClaims[id];
  const [key] = createKeys({ plan: 'free', quantity: 1, createdBy: userId, ownerId: userId, note: `Key grátis do ${PRODUCTS[productOf(product)].short} (link com anúncio)`, allowFree: true, product: productOf(product) });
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

/**
 * Recuperação (roda uma vez): antes de uma correção, as assinaturas das contas sumiam a cada reinício.
 * Os registros das keys ficaram salvos (quem ativou e quando), então refaz as assinaturas a partir deles,
 * na ordem em que foram ativadas. Só cria o que estiver faltando; não mexe em assinatura que já existe.
 */
function recoverLicensesFromKeys() {
  const g = globalState();
  if (g.settings.licRecovered) return 0;
  // g.keys guarda as mais novas primeiro: inverte para a ordem de criação e desempata por ela
  const redeemed = [...g.keys].reverse()
    .filter((k) => k.redeemedAt && k.redeemedBy && !isBotOwner(k.redeemedBy))
    .sort((a, b) => a.redeemedAt - b.redeemedAt || (a.plan === 'extra') - (b.plan === 'extra'));
  let rebuilt = 0;
  const realNow = Date.now;
  try {
    for (const key of redeemed) {
      const targets = (key.product || 'security') === 'combo' ? ['security', 'mod'] : [key.product || 'security'];
      for (const product of targets) {
        const all = userLicenses(product);
        const existing = all[key.redeemedBy];
        if (existing && !existing.recovered) continue; // já existe de verdade: não mexe
        Date.now = () => key.redeemedAt; // refaz como se fosse no momento da ativação
        if (key.plan === 'extra') {
          if (liveLic(all[key.redeemedBy])) {
            const lic = all[key.redeemedBy];
            lic.extras = [...(lic.extras || []), { expiresAt: key.redeemedAt + key.days * DAY, boughtAt: key.redeemedAt }];
          }
        } else {
          all[key.redeemedBy] = { ...nextLicense(existing, { plan: key.plan, days: key.days, byId: key.redeemedBy, code: key.code }), recovered: true };
          rebuilt++;
        }
      }
    }
  } finally {
    Date.now = realNow;
  }
  for (const product of ['security', 'mod']) for (const lic of Object.values(userLicenses(product))) delete lic.recovered;
  g.settings.licRecovered = true;
  saveGlobal();
  return rebuilt;
}

module.exports = {
  clearActiveCache: () => activeCache.clear(),
  PLANS,
  recoverLicensesFromKeys,
  PRODUCTS,
  KEY_PRODUCTS,
  productOf,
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
  redeemedByUser,
  reverseKey,
  grant,
  cancel,
  claimFreeKey,
  freeKeyAvailableAt,
  dueNotices,
  userStatus,
  grantUser,
  cancelUser,
  subscribers,
  userDueNotices,
  hasPaidPlan,
  noticeText,
  coveringSubscriber,
  assignServer,
  releaseServer,
  fillSlots,
  addExtraSlot,
  BASE_SLOTS,
  normalizeCode,
};
