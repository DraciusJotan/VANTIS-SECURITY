'use strict';

/**
 * Rastreador de convites: descobre quem convidou cada pessoa, conta os convites válidos e dá cargos de prêmio.
 *
 * O Discord não diz qual convite foi usado. O bot guarda quantos usos cada convite tinha e, quando alguém
 * entra, vê qual subiu. As entradas de um servidor são tratadas uma por vez para não misturar duas pessoas.
 * Na dúvida, fica "desconhecido": nunca dá crédito no chute.
 */
const { PermissionFlagsBits: P } = require('discord.js');
const storage = require('../storage');
const licensing = require('../licensing');
const M = require('../messages');
const WL = require('../whitelist');
const { getMod } = require('./config');
const { BOT_NAME } = require('../util');

const MAX_PEOPLE = 10_000; // por servidor; as entradas mais antigas viram só números
const MAX_QUEUE = 15; // numa enxurrada de entradas (raid), não consulta o Discord uma a uma
const DELETED_MS = 15_000;
const DAY = 86_400_000;
const SNOW = /^\d{17,20}$/;
const DANGEROUS = P.Administrator | P.ManageGuild | P.ManageRoles | P.ManageChannels | P.ManageWebhooks | P.BanMembers | P.KickMembers
  | P.ModerateMembers | P.ManageMessages | P.MentionEveryone | P.ManageNicknames | P.MoveMembers | P.MuteMembers | P.DeafenMembers | P.ViewAuditLog;

// ------------------------------------------------------------------ dados
const key = (guild) => `inv-${guild.id}`;
function data(guild) {
  const s = storage.getGuildState(key(guild));
  const d = (s.inv ??= {});
  d.people ??= {}; // pessoa -> { by, code, at, fake, left }
  d.bonus ??= {}; // ajuste dado pela equipe
  d.imported ??= {}; // usos que os convites já tinham antes do bot
  d.base ??= {}; // pessoas antigas já somadas: { n, left, fake }
  d.labels ??= {}; // código -> nome da divulgação
  d.labelBase ??= {}; // entradas antigas por código
  d.rewards ??= []; // [{ roleId, at }]
  return d;
}
const save = (guild) => storage.saveGuildState(key(guild));

function modOf(guild) {
  if (!guild || !licensing.isActive(guild, 'mod')) return null;
  const mod = getMod(storage.getGuildState(guild.id));
  return mod.enabled && mod.invEnabled ? mod : null;
}

const empty = () => ({ real: 0, left: 0, fake: 0, bonus: 0, imported: 0, total: 0 });
function finish(s) { s.total = s.real + s.bonus + s.imported; return s; }
function addPerson(s, p) { if (p.fake) s.fake++; else if (p.left) s.left++; else s.real++; }

/** Números de uma pessoa. `real`: entrou pela pessoa, é conta válida e continua no servidor. */
function stats(guild, userId) {
  const d = data(guild);
  const s = empty();
  for (const p of Object.values(d.people)) if (p.by === userId) addPerson(s, p);
  const b = d.base[userId];
  if (b) { s.real += b.n; s.left += b.left; s.fake += b.fake; }
  s.bonus = d.bonus[userId] || 0;
  s.imported = d.imported[userId] || 0;
  return finish(s);
}

/** Todos que convidaram alguém, do maior para o menor. `since`: só entradas a partir daí (sem bônus nem importados). */
function ranking(guild, { since = 0 } = {}) {
  const d = data(guild);
  const all = new Map();
  const of = (id) => { if (!all.has(id)) all.set(id, empty()); return all.get(id); };
  for (const p of Object.values(d.people)) if (p.by && p.at >= since) addPerson(of(p.by), p);
  if (!since) {
    for (const [id, b] of Object.entries(d.base)) { const s = of(id); s.real += b.n; s.left += b.left; s.fake += b.fake; }
    for (const [id, n] of Object.entries(d.bonus)) of(id).bonus = n;
    for (const [id, n] of Object.entries(d.imported)) of(id).imported = n;
  }
  return [...all].map(([id, s]) => ({ id, ...finish(s) })).sort((a, b) => b.total - a.total || b.real - a.real || (a.id < b.id ? -1 : 1));
}

/** Guarda só números das pessoas mais antigas, para o registro não crescer sem fim. */
function prune(d) {
  const ids = Object.keys(d.people);
  if (ids.length <= MAX_PEOPLE) return;
  // primeiro quem já saiu, depois os mais antigos
  ids.sort((a, b) => Number(Boolean(d.people[b].left)) - Number(Boolean(d.people[a].left)) || d.people[a].at - d.people[b].at);
  for (const id of ids.slice(0, ids.length - MAX_PEOPLE + 500)) {
    const p = d.people[id];
    if (p.by) {
      const b = (d.base[p.by] ??= { n: 0, left: 0, fake: 0 });
      if (p.fake) b.fake++; else if (p.left) b.left++; else b.n++;
    }
    if (p.code && d.labels[p.code]) { const l = (d.labelBase[p.code] ??= { joins: 0, stayed: 0 }); l.joins++; if (!p.left && !p.fake) l.stayed++; }
    delete d.people[id];
  }
}

// ------------------------------------------------------------------ usos dos convites
const caches = new Map(); // servidor -> { codes: Map(código -> { uses, by, max, expires }), vanity, gone: [] }
const queues = new Map(); // servidor -> { tail, size }

const snap = (i) => ({ uses: i.uses || 0, by: i.inviterId || i.inviter?.id || null, max: i.maxUses || 0, expires: i.expiresTimestamp || null, channelId: i.channelId || i.channel?.id || null });
async function read(guild) {
  const list = await guild.invites.fetch({ cache: false });
  const codes = new Map([...list.values()].filter((i) => i.code !== guild.vanityURLCode).map((i) => [i.code, snap(i)]));
  let vanity = null;
  if (guild.features?.includes('VANITY_URL')) vanity = await guild.fetchVanityData().then((v) => v.uses ?? null).catch(() => null);
  return { codes, vanity };
}
/** Lê os convites de agora e guarda. Devolve false se faltar permissão. */
async function load(guild) {
  try {
    const now = await read(guild);
    caches.set(guild.id, { ...now, gone: [], at: Date.now() });
    return true;
  } catch { return false; }
}
async function loadAll(client) {
  for (const g of client.guilds.cache.values()) if (modOf(g)) await load(g);
}

function onInviteCreate(invite) {
  const c = caches.get(invite.guild?.id);
  if (c && !c.codes.has(invite.code)) c.codes.set(invite.code, snap(invite));
}
function onInviteDelete(invite) {
  const c = caches.get(invite.guild?.id);
  const old = c?.codes.get(invite.code);
  if (!old) return;
  c.codes.delete(invite.code);
  c.gone.push({ code: invite.code, ...old, goneAt: Date.now() });
  c.gone = c.gone.slice(-50);
}

/** Qual convite foi usado agora? `waiting`: pessoas na fila, contando esta. { code, by, vanity } ou null. */
async function detect(guild, waiting) {
  const before = caches.get(guild.id);
  const now = await read(guild);
  const t = Date.now();
  if (!before) { caches.set(guild.id, { ...now, gone: [], at: t }); return null; }
  // usos que sobraram só valem para quem entra logo em seguida; depois disso são de alguém que o bot não viu
  const fresh = !before.left || t - before.at < DELETED_MS;
  const base = fresh ? before : before.left;
  const uses = (code) => base.codes.get(code)?.uses ?? 0;
  const gone = before.gone.filter((g) => t - g.goneAt < DELETED_MS);
  // sumiu da lista sem o aviso de exclusão ter chegado
  for (const [code, o] of before.codes) if (!now.codes.has(code)) gone.push({ code, ...o, goneAt: t });
  const up = [...now.codes].filter(([code, n]) => n.uses > uses(code));
  const vanityUp = now.vanity !== null && base.vanity !== null && now.vanity > base.vanity;
  // convite de uso contado que chegou ao fim: o Discord apaga quando é usado pela última vez
  const spent = gone.filter((g) => g.max && g.uses === g.max - 1 && (!g.expires || g.expires > t));
  const options = [
    ...up.map(([code, n]) => ({ code, by: n.by, n: n.uses - uses(code) })),
    ...spent.map((g) => ({ code: g.code, by: g.by, n: 1, spent: g })),
    ...(vanityUp ? [{ code: guild.vanityURLCode || 'vanity', by: null, vanity: true, n: now.vanity - base.vanity }] : []),
  ];
  // mais de uma origem possível e gente de menos na fila para explicar: não dá para saber
  const sure = options.length === 1 || (options.length > 1 && options.reduce((a, o) => a + o.n, 0) <= waiting);
  const hit = sure ? options[0] : null;
  const codes = new Map(now.codes);
  for (const [code, n] of up) codes.set(code, { ...n, uses: uses(code) + (hit?.code === code && !hit.spent ? 1 : 0) });
  const vanity = vanityUp ? base.vanity + (hit?.vanity ? 1 : 0) : now.vanity ?? base.vanity;
  const rest = [...codes].some(([c, n]) => n.uses !== now.codes.get(c).uses) || vanity !== (now.vanity ?? base.vanity);
  caches.set(guild.id, { codes, vanity, gone: gone.filter((g) => g !== hit?.spent), at: t, left: rest ? now : null });
  return hit && { code: hit.code, by: hit.by, vanity: Boolean(hit.vanity) };
}

// ------------------------------------------------------------------ entrada e saída
/** Trata uma entrada por vez. Devolve { by, code, vanity, stats, rejoin, fake } ou null se o rastreador está desligado. */
function onJoin(member) {
  const { guild } = member;
  if (!modOf(guild) || member.user.bot) return Promise.resolve(null);
  const q = queues.get(guild.id) || { tail: Promise.resolve(), size: 0 };
  queues.set(guild.id, q);
  q.size++;
  const run = q.tail.then(() => handle(member, q.size));
  q.tail = run.catch(() => {}).then(() => { if (--q.size === 0) queues.delete(guild.id); });
  return run;
}

async function handle(member, waiting) {
  const { guild } = member;
  const mod = modOf(guild);
  if (!mod) return null;
  let hit = null;
  if (waiting > MAX_QUEUE) caches.delete(guild.id); // raid: recomeça a contagem depois, sem dar crédito errado
  else hit = await detect(guild, waiting).catch(() => null);
  const d = data(guild);
  const old = d.people[member.id];
  const ageDays = (Date.now() - member.user.createdTimestamp) / DAY;
  const by = hit?.by || null;
  let fake = null;
  if (by === member.id) fake = 'self';
  else if (by && mod.invMinAgeDays && ageDays < mod.invMinAgeDays) fake = 'new';
  const rejoin = Boolean(old);
  if (old) {
    // sair e voltar não rende outro convite: o crédito continua com quem trouxe primeiro
    delete old.left;
  } else {
    d.people[member.id] = { by, code: hit?.code || null, at: Date.now(), ...(fake ? { fake } : {}) };
    prune(d);
  }
  save(guild);
  const credited = d.people[member.id]?.by || null;
  if (credited) await syncRewards(guild, credited).catch(() => {});
  const out = { by, code: hit?.code || null, vanity: Boolean(hit?.vanity), label: hit ? d.labels[hit.code] || null : null, rejoin, fake, stats: by ? stats(guild, by) : null };
  await announce(guild, mod, 'inviteJoin', member, out);
  return out;
}

async function onLeave(member) {
  const { guild } = member;
  const mod = modOf(guild);
  if (!mod || member.user?.bot) return null;
  const q = queues.get(guild.id);
  if (q) await q.tail; // entrou e saiu na mesma hora: a entrada é registrada primeiro
  const d = data(guild);
  const p = d.people[member.id];
  if (!p) { d.people[member.id] = { by: null, code: null, at: member.joinedTimestamp || Date.now(), left: Date.now(), old: true }; prune(d); save(guild); } // já estava aqui antes do rastreador
  else { p.left = Date.now(); save(guild); if (p.by) await syncRewards(guild, p.by).catch(() => {}); }
  const out = { by: p?.by || null, code: p?.code || null, label: p?.code ? d.labels[p.code] || null : null, stats: p?.by ? stats(guild, p.by) : null };
  await announce(guild, mod, 'inviteLeave', member, out);
  return out;
}

/** Variáveis de convite para as mensagens. */
function vars(guild, info) {
  const inviter = info?.by ? guild.members.cache.get(info.by)?.user?.username || guild.client?.users?.cache?.get?.(info.by)?.username : null;
  return {
    inviter: info?.by ? `<@${info.by}>` : info?.vanity ? 'o link do servidor' : 'alguém (não descobri)',
    invitername: inviter || (info?.vanity ? 'link do servidor' : 'desconhecido'),
    invites: info?.stats?.total ?? 0, code: info?.code || '—', source: info?.label || info?.code || '—',
  };
}

async function announce(guild, mod, id, member, info) {
  if (!mod.invChannelId || !(id === 'inviteJoin' ? mod.invJoinMsg : mod.invLeaveMsg)) return;
  const ch = await guild.channels.fetch(mod.invChannelId).catch(() => null);
  if (!ch?.isTextBased()) return;
  const out = M.build(guild, id, M.varsOf(guild, member, vars(guild, info)), { content: M.fill(M.CATALOG[id].def.content, M.varsOf(guild, member, vars(guild, info))) });
  if (out) await ch.send({ ...out, allowedMentions: { parse: [] } }).catch(() => {});
}

// ------------------------------------------------------------------ prêmios
function roleProblem(guild, role) {
  if (!role || role.id === guild.id) return 'Cargo não encontrado.';
  if (role.managed) return 'Este cargo é controlado por um bot ou pelo Discord.';
  if (role.permissions?.bitfield & DANGEROUS) return `O cargo ${role.name} tem permissões de staff e não pode ser prêmio.`;
  const top = guild.members.me?.roles?.highest?.position ?? 0;
  if ((role.position ?? 0) >= top) return `O cargo ${role.name} está acima do cargo do VANTIS.`;
  return null;
}

function setRewards(guild, raw) {
  if (!Array.isArray(raw) || raw.length > 20) throw new Error('No máximo 20 prêmios.');
  const seen = new Set();
  const list = raw.map((r) => {
    const at = Number(r?.at); const roleId = String(r?.roleId || '');
    if (!Number.isInteger(at) || at < 1 || at > 100_000) throw new Error('O número de convites precisa ser entre 1 e 100.000.');
    if (!SNOW.test(roleId) || seen.has(roleId)) throw new Error('Escolha um cargo diferente para cada prêmio.');
    seen.add(roleId);
    const why = roleProblem(guild, guild.roles.cache.get(roleId));
    if (why) throw new Error(why);
    return { roleId, at };
  }).sort((a, b) => a.at - b.at);
  data(guild).rewards = list;
  save(guild);
  return list;
}

/** Dá os cargos conquistados (e tira os perdidos, se a equipe escolheu isso). */
async function syncRewards(guild, userId) {
  const mod = modOf(guild);
  const { rewards } = data(guild);
  if (!mod || !rewards.length) return [];
  const member = guild.members.cache.get(userId) || await guild.members.fetch(userId).catch(() => null);
  if (!member || member.user.bot) return [];
  const { total } = stats(guild, userId);
  const won = [];
  for (const r of rewards) {
    const role = guild.roles.cache.get(r.roleId);
    if (roleProblem(guild, role)) continue; // conferido de novo: o cargo pode ter ganhado poder depois
    const has = member.roles.cache.has(r.roleId);
    if (total >= r.at && !has) {
      if (await member.roles.add(r.roleId, `${BOT_NAME}: ${r.at} convites`).then(() => true).catch(() => false)) won.push({ ...r, name: role.name });
    } else if (total < r.at && has && mod.invRemoveRoles && !WL.has(guild, userId)) await member.roles.remove(r.roleId, `${BOT_NAME}: menos de ${r.at} convites`).catch(() => {});
  }
  if (won.length && mod.invChannelId) {
    const ch = await guild.channels.fetch(mod.invChannelId).catch(() => null);
    const v = M.varsOf(guild, member, { invites: total, role: won.map((w) => `**${w.name}**`).join(', ') });
    const out = ch?.isTextBased() && M.build(guild, 'inviteReward', v, { content: M.fill(M.CATALOG.inviteReward.def.content, v) });
    if (out) await ch.send({ ...out, allowedMentions: { users: [userId] } }).catch(() => {});
  }
  return won;
}
/** Confere os prêmios de todos os que convidaram alguém. */
async function syncAll(guild) {
  let n = 0;
  for (const r of ranking(guild).slice(0, 500)) n += (await syncRewards(guild, r.id)).length;
  return n;
}

// ------------------------------------------------------------------ ações da equipe
async function addBonus(guild, userId, n) {
  if (!SNOW.test(String(userId))) throw new Error('Pessoa inválida.');
  const v = Number(n);
  if (!Number.isInteger(v) || !v || Math.abs(v) > 10_000) throw new Error('Use um número entre -10.000 e 10.000.');
  const d = data(guild);
  d.bonus[userId] = Math.max(-100_000, Math.min(100_000, (d.bonus[userId] || 0) + v));
  if (!d.bonus[userId]) delete d.bonus[userId];
  save(guild);
  await syncRewards(guild, userId);
  return stats(guild, userId);
}

/** Soma os usos que os convites já tinham antes do bot (o que ele não viu acontecer). Pode repetir sem contar duas vezes. */
async function importUses(guild) {
  const { codes } = await read(guild).catch(() => { throw new Error('Não consegui ler os convites. Dê ao VANTIS a permissão Gerenciar servidor.'); });
  const d = data(guild);
  const seen = {};
  for (const p of Object.values(d.people)) if (p.code) seen[p.code] = (seen[p.code] || 0) + 1;
  const out = {};
  for (const [code, i] of codes) if (i.by) out[i.by] = (out[i.by] || 0) + Math.max(0, i.uses - (seen[code] || 0));
  d.imported = Object.fromEntries(Object.entries(out).filter(([, n]) => n > 0));
  save(guild);
  await syncAll(guild);
  return { people: Object.keys(d.imported).length, uses: Object.values(d.imported).reduce((a, b) => a + b, 0) };
}

/** Zera uma pessoa ou tudo. Quem já entrou continua marcado, para não contar de novo se sair e voltar. */
function reset(guild, userId = null) {
  const d = data(guild);
  for (const p of Object.values(d.people)) if (!userId || p.by === userId) p.by = null;
  if (userId) for (const k of ['bonus', 'imported', 'base']) delete d[k][userId];
  else Object.assign(d, { bonus: {}, imported: {}, base: {} });
  save(guild);
}

function setLabel(guild, code, label) {
  if (!/^[\w-]{2,32}$/.test(String(code))) throw new Error('Convite inválido.');
  const d = data(guild);
  const text = String(label || '').replace(/[\u0000-\u001f]/g, '').trim().slice(0, 40);
  if (!text) { delete d.labels[code]; delete d.labelBase[code]; }
  else {
    if (!Object.hasOwn(d.labels, code) && Object.keys(d.labels).length >= 100) throw new Error('No máximo 100 nomes.');
    d.labels[code] = text;
  }
  save(guild);
}

/** Tudo para a tela do Hub. */
async function view(guild) {
  const mod = getMod(storage.getGuildState(guild.id));
  const d = data(guild);
  const now = Date.now();
  let live = null;
  if (mod.invEnabled) live = await read(guild).catch(() => null);
  const by = {};
  let joins7 = 0; let stayed7 = 0; let unknown7 = 0;
  const days = Array.from({ length: 14 }, () => 0);
  for (const p of Object.values(d.people)) {
    if (p.code) { const x = (by[p.code] ??= { joins: 0, stayed: 0 }); x.joins++; if (!p.left && !p.fake) x.stayed++; }
    if (p.old) continue; // não vimos esta entrada
    const ago = now - p.at;
    if (ago < 7 * DAY) { joins7++; if (!p.left) stayed7++; if (!p.code) unknown7++; }
    const day = Math.floor(ago / DAY);
    if (day < 14) days[13 - day]++;
  }
  const codes = new Set([...(live?.codes.keys() || []), ...Object.keys(d.labels), ...Object.keys(by)]);
  return {
    readable: !mod.invEnabled || Boolean(live), enabled: mod.invEnabled, rewards: d.rewards, days,
    stats: { joins7, stayed7, unknown7 },
    ranking: ranking(guild).slice(0, 100),
    month: ranking(guild, { since: now - 30 * DAY }).slice(0, 100),
    codes: [...codes].map((code) => {
      const i = live?.codes.get(code); const o = d.labelBase[code] || { joins: 0, stayed: 0 }; const x = by[code] || { joins: 0, stayed: 0 };
      return { code, label: d.labels[code] || '', by: i?.by || null, uses: i?.uses ?? null, max: i?.max || 0, expires: i?.expires || null, live: Boolean(i), joins: x.joins + o.joins, stayed: x.stayed + o.stayed };
    }).sort((a, b) => b.joins - a.joins || (b.uses || 0) - (a.uses || 0)).slice(0, 100),
    recent: Object.entries(d.people).filter(([, p]) => !p.old).sort((a, b) => b[1].at - a[1].at).slice(0, 50).map(([id, p]) => ({ id, ...p })),
  };
}

module.exports = { data, stats, ranking, load, loadAll, onInviteCreate, onInviteDelete, onJoin, onLeave, vars, setRewards, roleProblem, syncRewards, syncAll, addBonus, importUses, reset, setLabel, view, prune, MAX_PEOPLE, caches };
