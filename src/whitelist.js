'use strict';

/**
 * Whitelist: o VANTIS não faz NADA com quem está nela. Uma lista só, que vale para o Anti-raid e para o Mod.
 * Só o Owner do Servidor muda. Fica em config.trustedUserIds.
 * Bot verificado pelo Discord entra sozinho (config.whitelistVerified), sem ocupar a lista feita à mão.
 */
const { UserFlags } = require('discord.js');
const { getGuildState, saveGuildState } = require('./storage');

const DENIED = 'Essa conta está na **whitelist**: o VANTIS não faz nada com ela. Tire da whitelist no Hub para poder agir.';
const manual = (guild) => getGuildState(guild.id).config.trustedUserIds;
const isVerified = (user) => Boolean(user?.bot && user.flags?.has?.(UserFlags.VerifiedBot));

/** Este bot é verificado? Usa o que o Discord mandou agora; sem isso, o que já foi visto neste servidor. */
function verified(guild, userId) {
  const user = guild.members?.cache?.get?.(userId)?.user || guild.client?.users?.cache?.get?.(userId);
  if (user && !user.bot) return false;
  return user?.flags ? isVerified(user) : Boolean(getGuildState(guild.id).verifiedBots?.includes(userId));
}
function auto(guild, userId) {
  const { config } = getGuildState(guild.id);
  return Boolean(config.whitelistVerified) && !config.whitelistRemoved?.includes(userId) && verified(guild, userId);
}
/** Guarda que o bot é verificado, para valer mesmo quando ele não estiver na memória. */
function note(guild, user) {
  if (!isVerified(user) || user.id === guild.client?.user?.id) return false;
  const state = getGuildState(guild.id); const l = (state.verifiedBots ??= []);
  if (!l.includes(user.id)) { l.push(user.id); if (l.length > 500) l.shift(); saveGuildState(guild.id); }
  return true;
}
/** Procura os bots verificados que já estão no servidor. Cada bot tem um cargo próprio com o ID dele. */
async function scan(guild) {
  const missing = [...guild.roles.cache.values()].map((r) => r.tags?.botId).filter((id) => id && !guild.members.cache.has(id)).slice(0, 100);
  if (missing.length) await guild.members.fetch({ user: missing }).catch(() => {});
  for (const m of guild.members.cache.values()) note(guild, m.user);
}
const has = (guild, userId) => Boolean(guild && userId) && (manual(guild).includes(userId) || auto(guild, userId));
/** Todos os IDs que valem agora (à mão e automáticos). */
const ids = (guild) => [...new Set([...manual(guild), ...[...(guild.members?.cache?.values?.() || [])].filter((m) => m.user?.bot).map((m) => m.id), ...(getGuildState(guild.id).verifiedBots || [])])].filter((id) => has(guild, id));

const PAGE = 60;
const BIG = 5000; // acima disto não se baixa a lista inteira: usa o que já está na memória e a busca do Discord
const lastFetch = new Map();
const fold = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

async function load(guild) {
  if (Date.now() - (lastFetch.get(guild.id) || 0) < 60_000) return;
  lastFetch.set(guild.id, Date.now());
  if (guild.memberCount <= BIG) await guild.members.fetch().catch(() => lastFetch.delete(guild.id));
  await scan(guild); // num servidor grande, acha os bots sem baixar todo mundo
}

const view = (guild, id, user, member) => ({
  id, bot: Boolean(user?.bot), name: member?.displayName || user?.globalName || user?.username || 'Conta desconhecida', username: user?.username || null,
  avatarUrl: user?.displayAvatarURL?.({ size: 64 }) || null, listed: has(guild, id), verified: isVerified(user), auto: auto(guild, id) && !manual(guild).includes(id), owner: id === guild.ownerId, inServer: Boolean(member),
});

/** Uma página da lista. `type`: people, bots ou listed. */
async function list(guild, client, { type = 'people', q = '', offset = 0 } = {}) {
  await load(guild);
  const text = fold(q).trim().slice(0, 100);
  const big = guild.memberCount > BIG;
  if (big && text && !/^\d+$/.test(text)) await guild.members.fetch({ query: text, limit: 100 }).catch(() => {});
  const rows = new Map();
  for (const m of guild.members.cache.values()) if (m.id !== client.user.id) rows.set(m.id, view(guild, m.id, m.user, m));
  // na whitelist, mas fora do servidor: continua aparecendo para poder ser tirado
  for (const id of manual(guild)) if (!rows.has(id)) rows.set(id, view(guild, id, await client.users.fetch(id).catch(() => null), await guild.members.fetch(id).catch(() => null)));
  // ID colado na busca: serve para liberar um bot antes de ele entrar
  if (/^\d{17,20}$/.test(text) && text !== client.user.id && !rows.has(text)) {
    const user = await client.users.fetch(text).catch(() => null);
    if (user) rows.set(text, view(guild, text, user, await guild.members.fetch(text).catch(() => null)));
  }
  const all = [...rows.values()];
  const counts = { people: all.filter((x) => !x.bot && x.inServer).length, bots: all.filter((x) => x.bot && x.inServer).length, listed: all.filter((x) => x.listed).length };
  const match = (x) => !text || x.id === text || fold(x.name).includes(text) || fold(x.username).includes(text);
  const found = all.filter((x) => match(x) && (type === 'listed' ? x.listed : x.bot === (type === 'bots')) && (x.inServer || x.listed || x.id === text))
    .sort((a, b) => Number(b.listed) - Number(a.listed) || Number(b.owner) - Number(a.owner) || a.name.localeCompare(b.name));
  const from = Math.max(0, Math.floor(Number(offset) || 0));
  return { rows: found.slice(from, from + PAGE), total: found.length, next: from + PAGE < found.length ? from + PAGE : null, counts, partial: big, memberCount: guild.memberCount, autoVerified: Boolean(getGuildState(guild.id).config.whitelistVerified) };
}

module.exports = { has, ids, isVerified, verified, note, scan, list, DENIED, PAGE };
