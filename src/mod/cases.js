'use strict';

/**
 * Casos de moderação (ban, kick, castigo, warn, nota...) e as punições em si.
 * Usado pelos comandos (/ban, /warn...) e pelo automod. Cada ação vira um caso numerado,
 * registrado no canal de casos e, se configurado, avisado ao membro por DM.
 */
const { ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const storage = require('../storage');
const ui = require('../ui');
const WL = require('../whitelist');
const { ts, truncate, errMsg, BOT_NAME } = require('../util');
const { getMod, stepsOf } = require('./config');
const M = require('../messages');
const L = require('../lang');

const DM_ID = { warn: 'dmWarn', timeout: 'dmTimeout', kick: 'dmKick', ban: 'dmBan', tempban: 'dmBan', unban: 'dmFree', untimeout: 'dmFree' };

const TYPES = {
  ban: { label: 'Banimento', past: 'banido(a)' },
  tempban: { label: 'Banimento temporário', past: 'banido(a) temporariamente' },
  unban: { label: 'Desbanimento', past: 'desbanido(a)' },
  kick: { label: 'Expulsão', past: 'expulso(a)' },
  timeout: { label: 'Castigo', past: 'castigado(a)' },
  untimeout: { label: 'Castigo removido', past: 'liberado(a) do castigo' },
  warn: { label: 'Warn', past: 'advertido(a)' },
  note: { label: 'Nota', past: null },
  clearwarns: { label: 'Warns apagados', past: null },
};

/** "10m", "2h", "3d", "1w", "45" (min) → ms. Inválido → null. */
function parseDuration(text) {
  const m = String(text || '').trim().toLowerCase().match(/^(\d{1,5})\s*(s|seg|m|min|h|d|w|sem)?$/);
  if (!m) return null;
  const n = Number(m[1]);
  const unit = { s: 1e3, seg: 1e3, m: 6e4, min: 6e4, h: 36e5, d: 864e5, w: 6048e5, sem: 6048e5 }[m[2] || 'm'];
  const ms = n * unit;
  return ms > 0 ? ms : null;
}

function fmtDuration(ms) {
  if (!ms) return 'Permanente';
  const parts = [];
  const d = Math.floor(ms / 864e5); if (d) parts.push(`${d}d`);
  const h = Math.floor((ms % 864e5) / 36e5); if (h) parts.push(`${h}h`);
  const m = Math.round((ms % 36e5) / 6e4); if (m) parts.push(`${m}min`);
  return parts.join(' ') || '1min';
}

function cases(state) {
  if (!state.modCases) state.modCases = [];
  return state.modCases;
}

/** Registra um caso e devolve ele (com número). */
function addCase(guild, { type, userId, userTag = null, modId, reason, durationMs = null, auto = false, hitId = null }) {
  const state = storage.getGuildState(guild.id);
  state.modCaseSeq = (state.modCaseSeq || 0) + 1;
  const c = { id: state.modCaseSeq, type, userId, userTag, modId, reason: truncate(reason || 'Sem motivo informado', 500), durationMs, auto, at: Date.now(), active: true, ...(hitId ? { hitId } : {}) };
  cases(state).unshift(c);
  if (state.modCases.length > 3000) state.modCases.length = 3000;
  storage.saveGuildState(guild.id);
  return c;
}

function caseEmbed(c) {
  const t = TYPES[c.type] || { label: c.type };
  const e = ui.mod(c.auto ? 'Moderação automática' : 'Moderação')
    .setTitle(`Caso #${c.id}  ·  ${t.label}`)
    .addFields(
      ...ui.row(
        ui.field('Membro', `<@${c.userId}>\n-# \`${c.userId}\``),
        ui.field('Moderador', c.auto ? `${BOT_NAME}\n-# automático` : `<@${c.modId}>`),
        ui.field(c.type === 'timeout' || c.type === 'tempban' ? 'Duração' : 'Quando', c.type === 'timeout' || c.type === 'tempban' ? fmtDuration(c.durationMs) : ts(c.at, 'R')),
      ),
      ui.field('Motivo', c.reason),
    )
    .setTimestamp(c.at);
  return ui.footer(e, `Caso #${c.id}`, ui.MOD);
}

/** Botão que desfaz uma ação do automod e ensina o automod inteligente. */
const mistakeRow = (hitId) => new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId(`vmis|${hitId}`).setLabel('Foi engano').setStyle(ButtonStyle.Secondary));

/** Publica o caso no canal de casos (se configurado). */
async function postCase(guild, c) {
  const mod = getMod(storage.getGuildState(guild.id));
  if (!mod.modLogChannelId) return;
  const ch = await guild.channels.fetch(mod.modLogChannelId).catch(() => null);
  if (ch?.isTextBased()) await ch.send({ embeds: [caseEmbed(c)], ...(c.hitId ? { components: [mistakeRow(c.hitId)] } : {}), allowedMentions: { parse: [] } }).catch(() => {});
}

/** Avisa o membro por DM (antes de banir/expulsar, senão a DM não chega). */
async function dmUser(user, guild, c) {
  const mod = getMod(storage.getGuildState(guild.id));
  const t = TYPES[c.type];
  if (!mod.dmOnAction || !t?.past || !user) return false;
  const e = ui.base('Moderação')
    .setTitle(`Você foi ${t.past} em ${truncate(guild.name, 150)}`)
    .addFields(
      ...ui.row(
        ui.field('Servidor', guild.name),
        ui.field('Ação', t.label),
        ui.field('Duração', c.type === 'timeout' || c.type === 'tempban' ? fmtDuration(c.durationMs) : c.type === 'ban' ? 'Permanente' : '—'),
      ),
      ui.field('Motivo', c.reason),
    );
  const appeal = require('./appeals').linkFor(guild, c.type);
  if (appeal) e.addFields(ui.field('Discorda?', `Você pode pedir revisão uma vez: [abrir meus recursos](${appeal})`));
  ui.footer(e, `Caso #${c.id}  ·  fale com a staff do servidor se achar que foi engano`);
  const lang = M.langOf(guild);
  const out = M.build(guild, DM_ID[c.type], M.varsOf(guild, user, {
    reason: c.reason === 'Sem motivo informado' ? L.bit(lang, 'noReason') : c.reason, duration: c.durationMs ? fmtDuration(c.durationMs) : L.bit(lang, 'forever'), case: c.id, appeal: appeal ? `[${L.bit(lang, 'appeal')}](${appeal})` : '',
  }), { embeds: [e] });
  return out ? user.send(out).then(() => true).catch(() => false) : false;
}

/** Warns que ainda contam (não apagados e dentro do prazo). */
function activeWarns(state, userId) {
  const mod = getMod(state);
  const since = mod.warnExpireDays ? Date.now() - mod.warnExpireDays * 864e5 : 0;
  return cases(state).filter((c) => c.type === 'warn' && c.userId === userId && c.active && c.at >= since);
}

/** Pode `actor` agir sobre `target`? Devolve o motivo se não puder. */
function hierarchyError(guild, actorMember, targetMember) {
  if (!targetMember) return null;
  if (WL.has(guild, targetMember.id)) return WL.DENIED;
  if (targetMember.id === guild.ownerId) return 'Não dá para punir o Owner do Servidor.';
  if (targetMember.id === guild.client?.user?.id) return 'Não dá para me punir.';
  if (actorMember && actorMember.id !== guild.ownerId && targetMember.roles.highest.position >= actorMember.roles.highest.position) {
    return 'Essa pessoa tem um cargo igual ou acima do seu.';
  }
  const me = guild.members.me;
  if (me && targetMember.roles.highest.position >= me.roles.highest.position) return 'O cargo dessa pessoa está acima do meu. Arraste o cargo do VANTIS para cima.';
  return null;
}

/**
 * Executa uma punição. `kind`: ban, tempban, kick, timeout, warn, untimeout, unban.
 * Devolve { case, dm, extra: [punições automáticas por acúmulo] } ou lança erro amigável.
 */
async function punish(guild, { kind, user, member, modId, reason, durationMs = null, deleteDays = 0, auto = false, hitId = null }) {
  const state = storage.getGuildState(guild.id);
  const tag = user?.username || member?.user?.username || null;
  const userId = user?.id || member?.id;
  if (kind !== 'unban' && kind !== 'untimeout' && WL.has(guild, userId)) throw new Error(WL.DENIED);
  const audit = truncate(`${BOT_NAME}: ${reason || 'sem motivo'}${auto ? ' (automático)' : ''}`, 500);
  const c = addCase(guild, { type: kind, userId, userTag: tag, modId, reason, durationMs, auto, hitId });
  let dm = false;

  if (kind === 'ban' || kind === 'tempban' || kind === 'kick') dm = await dmUser(user || member?.user, guild, c);
  try {
    if (kind === 'ban' || kind === 'tempban') {
      await guild.members.ban(userId, { reason: audit, deleteMessageSeconds: Math.min(7, deleteDays) * 86400 });
      // Um banimento novo sempre substitui o prazo antigo (ban sem prazo não é desfeito sozinho).
      state.modTempBans = (state.modTempBans || []).filter((b) => b.userId !== userId);
      if (kind === 'tempban') {
        state.modTempBans.push({ userId, until: Date.now() + durationMs, caseId: c.id });
      }
    } else if (kind === 'kick') {
      await member.kick(audit);
    } else if (kind === 'timeout') {
      await member.timeout(Math.min(durationMs, 28 * 864e5), audit);
    } else if (kind === 'untimeout') {
      await member.timeout(null, audit);
    } else if (kind === 'unban') {
      await guild.members.unban(userId, audit);
      state.modTempBans = (state.modTempBans || []).filter((b) => b.userId !== userId);
    }
  } catch (e) {
    // a ação falhou: o caso não vale
    state.modCases = cases(state).filter((x) => x !== c);
    storage.saveGuildState(guild.id);
    throw new Error(`Não consegui aplicar: ${errMsg(e)}`);
  }
  if (kind === 'warn' || kind === 'timeout' || kind === 'untimeout' || kind === 'unban') dm = await dmUser(user || member?.user, guild, c);
  storage.saveGuildState(guild.id);
  await postCase(guild, c);

  const extra = kind === 'warn' && member ? await escalate(guild, member, modId) : [];
  return { case: c, dm, extra };
}

/** Punição automática por acúmulo de warns (a mais grave que se aplica). */
async function escalate(guild, member, modId) {
  const state = storage.getGuildState(guild.id);
  const mod = getMod(state);
  const n = activeWarns(state, member.id).length;
  const step = stepsOf(mod).find((s) => s.at === n);
  if (!step) return [];
  const { kind } = step;
  const reason = `Chegou a ${n} warns`;
  try {
    const r = await punish(guild, { kind, member, user: member.user, modId, reason, durationMs: step.min ? step.min * 6e4 : null, auto: true });
    return [r.case];
  } catch {
    return [];
  }
}

const UNKNOWN_BAN = 10026; // a pessoa já não está banida
const NO_PERMISSION = new Set([50001, 50013]);
const HOUR = 3_600_000;
const ticking = new Set();

/** Avisa a equipe (canal de casos; sem ele, o dono por DM) que o bot não consegue desbanir. */
async function warnStuckBan(guild, b) {
  const mod = getMod(storage.getGuildState(guild.id));
  const embed = ui.mod('Moderação').setTitle('Não consegui desbanir')
    .setDescription(`O banimento temporário de <@${b.userId}> (caso #${b.caseId}) acabou, mas não tenho permissão de **Banir membros**. Devolva a permissão ou desbana à mão. Vou tentar de novo a cada hora.`);
  const ch = mod.modLogChannelId && (await guild.channels.fetch(mod.modLogChannelId).catch(() => null));
  if (ch?.isTextBased()) {
    const ok = await ch.send({ embeds: [embed], allowedMentions: { parse: [] } }).then(() => true, () => false);
    if (ok) return;
  }
  const owner = await guild.fetchOwner().catch(() => null);
  await owner?.send({ content: `Aviso de moderação em **${guild.name}**`, embeds: [embed] }).catch(() => {});
}

/**
 * Desfaz banimentos temporários vencidos (chamado periodicamente). A pessoa só sai da lista quando o
 * desbanimento dá certo (ou ela já não estava banida); se falhar, tenta de novo com espera crescente.
 */
async function tickTempBans(guild) {
  if (ticking.has(guild.id)) return;
  ticking.add(guild.id);
  try {
    const state = storage.getGuildState(guild.id);
    const now = Date.now();
    const due = (state.modTempBans || []).filter((b) => b.until <= now && (b.nextTry || 0) <= now);
    for (const b of due) {
      // Enquanto isso alguém pode ter desbanido ou banido de novo: só age se este prazo ainda vale.
      if (!(state.modTempBans || []).includes(b)) continue;
      const remove = () => {
        state.modTempBans = (state.modTempBans || []).filter((x) => x !== b);
        storage.saveGuildState(guild.id);
      };
      try {
        await guild.members.unban(b.userId, `${BOT_NAME}: fim do banimento temporário (caso #${b.caseId})`);
      } catch (e) {
        if (e.code === UNKNOWN_BAN) { remove(); continue; }
        b.tries = (b.tries || 0) + 1;
        const noPerm = NO_PERMISSION.has(e.code);
        b.nextTry = Date.now() + (noPerm ? HOUR : Math.min(HOUR, 60_000 * 2 ** Math.min(b.tries - 1, 6)));
        const warn = noPerm && !b.warned;
        if (warn) b.warned = true;
        storage.saveGuildState(guild.id);
        console.warn(`[mod] não consegui desbanir ${b.userId} em ${guild.name}: ${errMsg(e)}`);
        if (warn) await warnStuckBan(guild, b);
        continue;
      }
      remove();
      const c = addCase(guild, { type: 'unban', userId: b.userId, modId: guild.client.user.id, reason: `Fim do banimento temporário (caso #${b.caseId})`, auto: true });
      await postCase(guild, c);
    }
  } finally {
    ticking.delete(guild.id);
  }
}

module.exports = { mistakeRow, TYPES, parseDuration, fmtDuration, cases, addCase, caseEmbed, postCase, dmUser, activeWarns, hierarchyError, punish, tickTempBans };
