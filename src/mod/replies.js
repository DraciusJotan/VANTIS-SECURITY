'use strict';

/** Respostas automáticas: quando alguém escreve um gatilho, o bot responde com a mensagem do servidor. */
const storage = require('../storage');
const licensing = require('../licensing');
const M = require('../messages');
const WL = require('../whitelist');
const { getMod } = require('./config');

const MAX = 50;
const cooldowns = new Map(); // servidor:resposta:canal -> última vez
const MATCH = ['word', 'exact', 'starts', 'contains', 'wild'];
const SNOW = /^\d{17,20}$/;
const plain = (t) => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

const list = (guild) => (storage.getGuildState(guild.id).modReplies ??= []);

function clean(raw) {
  const triggers = [...new Set((Array.isArray(raw.triggers) ? raw.triggers : []).map((t) => String(t).trim().slice(0, 100)).filter((t) => plain(t)))].slice(0, 20);
  if (!triggers.length) throw new Error('Escreva pelo menos um gatilho.');
  const match = MATCH.includes(raw.match) ? raw.match : 'word';
  if (match === 'wild') for (const w of triggers) if (plain(w).replace(/[*\s]/g, '').length < 2) throw new Error(`"${w}" é curto demais.`);
  const channels = [...new Set((Array.isArray(raw.channelIds) ? raw.channelIds : []).map(String))].slice(0, 50);
  if (channels.some((c) => !SNOW.test(c))) throw new Error('Canal inválido.');
  const roles = [...new Set((Array.isArray(raw.roleIds) ? raw.roleIds : []).map(String))].slice(0, 50);
  if (roles.some((c) => !SNOW.test(c))) throw new Error('Cargo inválido.');
  return {
    name: String(raw.name || triggers[0]).trim().slice(0, 60), on: raw.on !== false, triggers, match,
    channelIds: channels, roleIds: roles, cooldown: Math.max(0, Math.min(3600, Math.floor(Number(raw.cooldown ?? 10)) || 0)),
    reply: raw.reply !== false, remove: Boolean(raw.remove), body: M.cleanBody(raw.body),
  };
}

function create(guild, raw) {
  const l = list(guild);
  if (l.length >= MAX) throw new Error(`No máximo ${MAX} respostas por servidor.`);
  const st = storage.getGuildState(guild.id);
  const r = { id: `r${(st.modReplySeq = (st.modReplySeq || 0) + 1)}`, ...clean(raw) };
  l.push(r);
  storage.saveGuildState(guild.id);
  return r;
}
function update(guild, id, raw) {
  const r = list(guild).find((x) => x.id === id);
  if (!r) throw new Error('Resposta não encontrada.');
  Object.assign(r, clean(raw)); for (const k of cooldowns.keys()) if (k.startsWith(`${guild.id}:${id}:`)) cooldowns.delete(k);
  storage.saveGuildState(guild.id);
  return r;
}
function remove(guild, id) {
  const st = storage.getGuildState(guild.id);
  const before = list(guild).length;
  st.modReplies = list(guild).filter((x) => x.id !== id);
  if (st.modReplies.length === before) throw new Error('Resposta não encontrada.');
  storage.saveGuildState(guild.id);
}

const isLetter = (c) => Boolean(c) && /[\p{L}\p{N}_]/u.test(c);
/** O texto aciona este gatilho? */
function matches(text, trigger, mode) {
  const t = plain(text); const g = plain(trigger);
  if (!g) return false;
  if (mode === 'exact') return t === g;
  if (mode === 'wild') return require('./rules').wild(t, g);
  if (mode === 'starts') return t.startsWith(g) && !isLetter(t[g.length]);
  if (mode === 'contains') return t.includes(g);
  for (let i = t.indexOf(g); i >= 0; i = t.indexOf(g, i + 1)) if (!isLetter(t[i - 1]) && !isLetter(t[i + g.length])) return true;
  return false;
}

async function onMessage(message) {
  const { guild } = message;
  if (!guild || message.author?.bot || message.webhookId || !message.member || !message.content) return false;
  const l = storage.getGuildState(guild.id).modReplies;
  if (!l?.length || !licensing.isActive(guild, 'mod') || !getMod(storage.getGuildState(guild.id)).enabled) return false;
  const free = WL.has(guild, message.author.id);
  const r = l.find((x) => x.on && !(free && x.remove) && (!x.channelIds.length || x.channelIds.includes(message.channelId)) && (!x.roleIds.length || x.roleIds.some((id) => message.member.roles.cache.has(id))) && x.triggers.some((t) => matches(message.content, t, x.match)));
  if (!r) return false;
  const key = `${guild.id}:${r.id}:${message.channelId}`;
  const now = Date.now();
  if (now - (cooldowns.get(key) || 0) < r.cooldown * 1000) return false;
  if (cooldowns.size > 5000) cooldowns.clear();
  cooldowns.set(key, now);
  const out = M.payload(guild, r.body, M.varsOf(guild, message.author));
  out.allowedMentions = { users: [message.author.id], repliedUser: false };
  if (r.remove) await message.delete().catch(() => {});
  if (r.reply && !r.remove && message.reply) await message.reply({ ...out, failIfNotExists: false }).catch(() => {});
  else await message.channel.send(out).catch(() => {});
  return true;
}

module.exports = { clean, list, create, update, remove, matches, onMessage, MAX };
