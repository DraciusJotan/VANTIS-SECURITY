'use strict';

/** Ficha do membro (para a equipe) e painel do membro (o que a própria pessoa vê). */
const storage = require('../storage');
const licensing = require('../licensing');
const WL = require('../whitelist');
const C = require('./cases');
const conf = require('./config');
const appeals = require('./appeals');
const invites = require('./invites');

const SEEN = new Set(['warn', 'timeout', 'kick', 'ban', 'tempban', 'unban', 'untimeout']);
const K = () => require('./feat');
const on = (guild, id) => K().active(guild, id);

function level(guild, userId) {
  if (!on(guild, 'niveis')) return null;
  const all = K().ctx(guild, 'niveis').data(() => ({ xp: {} })).xp;
  const xp = all[userId] || 0;
  return { xp, ...require('./feat/community').levelOf(xp), rank: xp ? Object.values(all).filter((n) => n > xp).length + 1 : null, people: Object.keys(all).length };
}
function points(guild, userId) {
  if (!on(guild, 'pontos')) return null;
  const c = K().ctx(guild, 'pontos');
  return { n: (c.data(() => ({ pts: {} })).pts || {})[userId] || 0, unit: c.cfg.unit };
}
function tickets(guild, userId) {
  if (!on(guild, 'tickets')) return [];
  const c = K().ctx(guild, 'tickets');
  return Object.values(c.data(() => ({ seq: 0, open: {} })).open).filter((t) => t.user === userId && !t.closed && guild.channels.cache.has(t.ch))
    .map((t) => ({ n: t.n, panel: c.items.find((p) => p.id === t.panel)?.name || 'Atendimento', url: `https://discord.com/channels/${guild.id}/${t.ch}`, subject: t.subject || '', staff: t.staff || null }));
}
function inviteInfo(guild, userId) {
  if (!conf.getMod(storage.getGuildState(guild.id)).invEnabled) return null;
  const s = invites.stats(guild, userId);
  const p = invites.data(guild).people[userId] || null;
  return { total: s.total, left: s.left, fake: s.fake, by: p?.by || null, at: p?.at || null };
}
const caseBase = (c, state) => ({ id: c.id, type: c.type, label: C.TYPES[c.type]?.label || c.type, reason: c.reason, at: c.at, durationMs: c.durationMs || null, auto: Boolean(c.auto), active: c.active !== false, inForce: appeals.inForce(state, c) });

/** O que a pessoa vê sobre ela mesma. Nunca mostra notas da equipe nem quem puniu. */
function self(guild, member, userId) {
  const mine = appeals.mine(guild, userId);
  const state = storage.getGuildState(guild.id);
  const mod = conf.getMod(state);
  const open = Boolean(member && licensing.isActive(guild, 'mod') && mod.enabled && mod.memberPanel);
  if (!open && !mine.length) return null;
  const by = new Map(mine.map((m) => [m.caseId, m]));
  const base = { id: guild.id, name: guild.name, iconUrl: guild.iconURL?.({ size: 128 }) || null, open };
  const own = open ? (state.modCases || []).filter((c) => c.userId === userId && SEEN.has(c.type)).slice(0, 50).map((c) => {
    const { auto, active, ...x } = caseBase(c, state);
    return { ...x, revoked: c.type === 'warn' && !active, canAppeal: Boolean(by.get(c.id)?.canAppeal), appeal: by.get(c.id)?.appeal || null };
  }) : [];
  // recursos que já foram feitos continuam aparecendo
  const rest = mine.filter((m) => !own.some((c) => c.id === m.caseId)).map((m) => ({ id: m.caseId, type: m.type, label: m.label, reason: m.reason, at: m.at, durationMs: null, inForce: m.canAppeal, revoked: false, canAppeal: m.canAppeal, appeal: m.appeal }));
  const out = { ...base, cases: [...own, ...rest] };
  if (!open) return out;
  const inv = inviteInfo(guild, userId);
  return { ...out, warns: C.activeWarns(state, userId).length, level: level(guild, userId), points: points(guild, userId), tickets: tickets(guild, userId).map(({ staff, ...t }) => t), invites: inv ? inv.total : null };
}

/** Tudo o que a equipe sabe da pessoa. `security`: quem abriu pode ver os alertas do Anti-raid. */
async function file(guild, userId, { security = false } = {}) {
  const { client } = guild;
  const member = await guild.members.fetch(userId).catch(() => null);
  const user = member?.user || await client.users.fetch(userId).catch(() => null);
  const state = storage.getGuildState(guild.id);
  const all = C.cases(state).filter((c) => c.userId === userId);
  if (!user && !all.length) throw new Error('Não encontrei essa pessoa.');
  const nameOf = (id) => client.users.cache.get(id)?.username || id;
  const inv = inviteInfo(guild, userId);
  const until = member?.communicationDisabledUntilTimestamp || 0;
  return {
    id: userId, username: user?.username || all[0]?.userTag || userId, name: member?.displayName || user?.globalName || user?.username || userId, avatarUrl: user?.displayAvatarURL?.({ size: 128 }) || null, bot: Boolean(user?.bot),
    createdAt: user?.createdTimestamp || null, joinedAt: member?.joinedTimestamp || null, inServer: Boolean(member), whitelisted: WL.has(guild, userId), timeoutUntil: until > Date.now() ? until : null,
    roles: member ? [...member.roles.cache.values()].filter((r) => r.id !== guild.id).sort((a, b) => (b.position || 0) - (a.position || 0)).slice(0, 40).map((r) => ({ id: r.id, name: r.name, color: r.hexColor })) : [],
    warns: C.activeWarns(state, userId).length,
    cases: all.slice(0, 100).map((c) => ({ ...caseBase(c, state), by: c.auto ? null : nameOf(c.modId) })),
    totalCases: all.length,
    appeals: (state.modAppeals || []).filter((a) => a.userId === userId).slice(0, 20).map((a) => ({ caseId: a.caseId, at: a.at, status: a.status, text: a.text })),
    level: level(guild, userId), points: points(guild, userId), tickets: tickets(guild, userId).map((t) => ({ ...t, staff: t.staff ? nameOf(t.staff) : null })),
    invites: inv && { ...inv, by: inv.by ? nameOf(inv.by) : null },
    alerts: security ? state.incidents.filter((i) => i.executorId === userId).slice(0, 20).map((i) => ({ id: i.id, at: i.at, type: i.type, severity: i.severity })) : [],
  };
}

function note(guild, userId, user, text) {
  const t = String(text || '').trim();
  if (t.length < 2 || t.length > 500) throw new Error('A nota precisa ter de 2 a 500 letras.');
  return C.addCase(guild, { type: 'note', userId, userTag: guild.members.cache.get(userId)?.user?.username || null, modId: user.id, reason: t });
}

module.exports = { self, file, note };
