'use strict';

/**
 * Alertas por DM: cada administrador escolhe o que quer receber e em que horário não quer.
 * Ataque crítico sempre chega a quem ligou os avisos, e ao Owner mesmo que ele não tenha escolhido nada.
 */
const { PermissionFlagsBits: P } = require('discord.js');
const { getGuildState, saveGuildState } = require('./storage');

const LEVELS = ['critical', 'high', 'medium', 'low'];
const RANK = { critical: 3, high: 2, medium: 1, low: 0 };
const MAX_PEOPLE = 25;
const MAX_DM = 8; // por pessoa, a cada 10 minutos (crítico não conta)

const all = (guild) => (getGuildState(guild.id).alertPrefs ??= {});
const get = (guild, userId) => all(guild)[userId] || null;

const hour = (v) => { const n = Number(v); if (!Number.isInteger(n) || n < 0 || n > 23) throw new Error('Horário inválido.'); return n; };
function set(guild, userId, raw) {
  const list = all(guild);
  if (raw.level === 'off') {
    delete list[userId];
    saveGuildState(guild.id);
    return null;
  }
  if (!LEVELS.includes(raw.level)) throw new Error('Escolha quais alertas quer receber.');
  if (!list[userId] && Object.keys(list).length >= MAX_PEOPLE) throw new Error(`No máximo ${MAX_PEOPLE} pessoas por servidor.`);
  let tz = 'America/Sao_Paulo';
  try { new Intl.DateTimeFormat('en', { timeZone: String(raw.tz) }); tz = String(raw.tz).slice(0, 60); } catch { /* fuso desconhecido */ }
  const quiet = raw.quiet ? { from: hour(raw.quiet.from), to: hour(raw.quiet.to) } : null;
  if (quiet && quiet.from === quiet.to) throw new Error('O começo e o fim do silêncio não podem ser iguais.');
  list[userId] = { level: raw.level, quiet, tz };
  saveGuildState(guild.id);
  return list[userId];
}

function quietNow(pref, now = Date.now()) {
  if (!pref.quiet) return false;
  const h = Number(new Intl.DateTimeFormat('en-GB', { timeZone: pref.tz, hour: '2-digit', hourCycle: 'h23' }).format(now));
  const { from, to } = pref.quiet;
  return from < to ? h >= from && h < to : h >= from || h < to;
}
/** A pessoa quer este alerta agora? */
function wants(pref, severity, now = Date.now()) {
  if (severity === 'critical') return true;
  return RANK[severity] >= RANK[pref.level] && !quietNow(pref, now);
}

const sent = new Map();
function tooMany(guild, userId, severity) {
  if (severity === 'critical') return false;
  const k = `${guild.id}:${userId}`;
  const l = (sent.get(k) || []).filter((t) => Date.now() - t < 600_000);
  if (l.length >= MAX_DM) { sent.set(k, l); return true; }
  l.push(Date.now());
  sent.set(k, l);
  return false;
}

/** Manda para quem pediu (menos o Owner, que tem regra própria). Quem deixou de ser administrador sai da lista. */
async function notify(guild, severity, payload) {
  for (const [userId, pref] of Object.entries(all(guild))) {
    if (userId === guild.ownerId || !wants(pref, severity)) continue;
    let m;
    try { m = await guild.members.fetch(userId); } catch (e) {
      if (e?.code !== 10007) continue; // falha do Discord: tenta no próximo alerta
    }
    if (!m?.permissions?.has?.(P.Administrator)) { delete all(guild)[userId]; saveGuildState(guild.id); continue; }
    if (!tooMany(guild, userId, severity)) await m.send(payload).catch(() => {});
  }
}

/** O Owner recebe por DM? Sem escolha própria, vale `byDefault`. */
function ownerWants(guild, severity, byDefault, must) {
  if (must || severity === 'critical') return byDefault || Boolean(get(guild, guild.ownerId));
  const pref = get(guild, guild.ownerId);
  return pref ? wants(pref, severity) : byDefault;
}

module.exports = { LEVELS, get, set, wants, quietNow, notify, ownerWants };
