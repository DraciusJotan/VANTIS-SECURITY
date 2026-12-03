'use strict';

/**
 * Recursos: quem foi punido entra no Hub com o Discord e pede revisão. A equipe aceita ou nega no Hub.
 * Um recurso por punição. Vale para banimento, castigo e warn que ainda estão valendo.
 */
const storage = require('../storage');
const licensing = require('../licensing');
const ui = require('../ui');
const M = require('../messages');
const { truncate, errMsg, BOT_NAME } = require('../util');
const { getMod } = require('./config');
const C = require('./cases');

const MIN_TEXT = 20;
const MAX_TEXT = 1000;
const MAX_PENDING = 3;
const MAX_KEPT = 500;
const UNKNOWN_BAN = 10026;

let hubUrl = null;
const setHubUrl = (url) => { hubUrl = url; };

function list(state) {
  if (!state.modAppeals) state.modAppeals = [];
  return state.modAppeals;
}

/** Os recursos funcionam neste servidor? */
function enabled(guild) {
  if (!licensing.isActive(guild, 'mod')) return false;
  const mod = getMod(storage.getGuildState(guild.id));
  return Boolean(mod.enabled && mod.appealsEnabled);
}

/** Link que vai na DM da punição, ou null. */
const linkFor = (guild, kind) => (hubUrl && ['ban', 'tempban', 'timeout', 'warn'].includes(kind) && enabled(guild) ? `${hubUrl}/#/recursos` : null);

/** Esta punição ainda está valendo? */
function inForce(state, c, now = Date.now()) {
  const later = (type) => C.cases(state).some((x) => x.userId === c.userId && x.type === type && x.id > c.id);
  if (c.type === 'ban') return !later('unban');
  if (c.type === 'tempban') return c.at + (c.durationMs || 0) > now && !later('unban');
  if (c.type === 'timeout') return c.at + (c.durationMs || 0) > now && !later('untimeout');
  if (c.type === 'warn') return C.activeWarns(state, c.userId).includes(c);
  return false;
}

/** Punições desta pessoa neste servidor que podem ter recurso, e os recursos que ela já fez. */
function mine(guild, userId) {
  const state = storage.getGuildState(guild.id);
  const appeals = (state.modAppeals || []).filter((a) => a.userId === userId);
  const on = enabled(guild);
  const out = [];
  for (const c of state.modCases || []) {
    if (c.userId !== userId) continue;
    const appeal = appeals.find((a) => a.caseId === c.id) || null;
    if (!appeal && !(on && inForce(state, c))) continue;
    out.push({
      guildId: guild.id, guildName: guild.name, caseId: c.id, type: c.type, label: C.TYPES[c.type]?.label || c.type, reason: c.reason, at: c.at,
      canAppeal: on && !appeal,
      appeal: appeal && { text: appeal.text, at: appeal.at, status: appeal.status === 'working' ? 'pending' : appeal.status, answer: appeal.answer || null, decidedAt: appeal.decidedAt || null },
    });
  }
  return out;
}

async function submit(guild, { userId, username, caseId, text }) {
  if (!enabled(guild)) throw new Error('Este servidor não aceita recursos pelo site.');
  const state = storage.getGuildState(guild.id);
  const c = C.cases(state).find((x) => x.id === Number(caseId) && x.userId === userId);
  if (!c || !inForce(state, c)) throw new Error('Esta punição não existe ou já acabou.');
  const all = list(state);
  if (all.some((a) => a.caseId === c.id && a.userId === userId)) throw new Error('Você já pediu revisão desta punição.');
  if (all.filter((a) => a.userId === userId && a.status === 'pending').length >= MAX_PENDING) throw new Error('Espere a resposta dos seus outros pedidos.');
  const t = String(text || '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim();
  if (t.length < MIN_TEXT || t.length > MAX_TEXT) throw new Error(`Explique em ${MIN_TEXT} a ${MAX_TEXT} letras.`);
  state.modAppealSeq = (state.modAppealSeq || 0) + 1;
  const a = { id: state.modAppealSeq, caseId: c.id, userId, username: username || null, text: t, at: Date.now(), status: 'pending' };
  all.unshift(a);
  if (all.length > MAX_KEPT) {
    // os já respondidos mais antigos saem primeiro
    for (let i = all.length - 1; i >= 0 && all.length > MAX_KEPT; i--) if (all[i].status !== 'pending') all.splice(i, 1);
    all.length = Math.min(all.length, MAX_KEPT);
  }
  storage.saveGuildState(guild.id);

  const mod = getMod(state);
  const ch = mod.modLogChannelId && (await guild.channels.fetch(mod.modLogChannelId).catch(() => null));
  if (ch?.isTextBased()) {
    const e = ui.base('Recurso').setTitle(`Pedido de revisão  ·  Caso #${c.id}`)
      .setDescription(`<@${userId}> pediu revisão de: **${C.TYPES[c.type]?.label || c.type}**. Responda no Hub, em **Recursos**.`)
      .addFields(ui.field('Motivo da punição', truncate(c.reason, 300)), ui.field('O que a pessoa disse', truncate(t, 1000)));
    await ch.send({ embeds: [e], allowedMentions: { parse: [] } }).catch(() => {});
  }
  return a;
}

/** Desfaz a punição de um recurso aceito. */
async function undo(guild, state, c, byId, reason = `Recurso aceito (caso #${c.id})`) {
  if (c.type === 'warn') {
    c.active = false;
    storage.saveGuildState(guild.id);
    return;
  }
  if (c.type === 'timeout') {
    const member = await guild.members.fetch(c.userId).catch(() => null);
    if (!member) return; // saiu do servidor: não há castigo para tirar
    await C.punish(guild, { kind: 'untimeout', member, user: member.user, modId: byId, reason });
    return;
  }
  try {
    await guild.members.unban(c.userId, `${BOT_NAME}: ${reason}`);
  } catch (e) {
    if (e.code !== UNKNOWN_BAN) throw new Error(`Não consegui desbanir: ${errMsg(e)}`);
  }
  state.modTempBans = (state.modTempBans || []).filter((b) => b.userId !== c.userId);
  const n = C.addCase(guild, { type: 'unban', userId: c.userId, userTag: c.userTag, modId: byId, reason });
  await C.postCase(guild, n);
}

async function decide(guild, id, { accept, byId, answer }) {
  const state = storage.getGuildState(guild.id);
  const a = list(state).find((x) => x.id === Number(id));
  if (!a) throw new Error('Recurso não encontrado.');
  if (a.userId === byId) throw new Error('Você não pode responder ao seu próprio recurso.');
  if (a.status !== 'pending') throw new Error('Este recurso já foi respondido.');
  const c = C.cases(state).find((x) => x.id === a.caseId);
  a.status = 'working'; // dois cliques não desfazem duas vezes
  try {
    if (accept && c && inForce(state, c)) await undo(guild, state, c, byId);
  } catch (e) {
    a.status = 'pending';
    throw e;
  }
  Object.assign(a, { status: accept ? 'accepted' : 'denied', decidedBy: byId, decidedAt: Date.now(), answer: truncate(String(answer || '').trim(), 500) || null });
  storage.saveGuildState(guild.id);

  const user = await guild.client.users.fetch(a.userId).catch(() => null);
  const e = ui.base('Recurso').setTitle(accept ? 'Seu recurso foi aceito' : 'Seu recurso foi negado')
    .setDescription(accept ? `A punição do caso #${a.caseId} em **${truncate(guild.name, 150)}** foi retirada.` : `A punição do caso #${a.caseId} em **${truncate(guild.name, 150)}** continua valendo.`);
  if (a.answer) e.addFields(ui.field('Resposta da equipe', a.answer));
  const out = M.build(guild, accept ? 'appealAccepted' : 'appealDenied', M.varsOf(guild, user, { case: a.caseId, answer: a.answer || '' }), { embeds: [e] });
  if (out) await user?.send(out).catch(() => {});
  return a;
}

/** Lista para a equipe: os que esperam resposta primeiro. */
function forStaff(guild, limit = 100) {
  const state = storage.getGuildState(guild.id);
  return [...(state.modAppeals || [])]
    .sort((x, y) => Number(y.status === 'pending') - Number(x.status === 'pending') || y.at - x.at)
    .slice(0, limit)
    .map((a) => {
      const c = (state.modCases || []).find((x) => x.id === a.caseId);
      return { ...a, case: c ? { id: c.id, type: c.type, label: C.TYPES[c.type]?.label || c.type, reason: c.reason, at: c.at, modId: c.modId, auto: c.auto, inForce: inForce(state, c) } : null };
    });
}

/** Depois de um reinício, um recurso que ficou no meio volta a esperar resposta. */
function recover(state) {
  for (const a of state.modAppeals || []) if (a.status === 'working') a.status = 'pending';
}

module.exports = { undo, inForce, setHubUrl, enabled, linkFor, mine, submit, decide, forStaff, recover };
