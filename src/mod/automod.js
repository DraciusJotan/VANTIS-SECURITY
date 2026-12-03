'use strict';

/**
 * Automod do VANTIS Mod: filtros de mensagem + análise de imagens/texto por IA.
 * Ignora bots, a staff (Gerenciar mensagens / Administrador), cargos e canais isentos.
 */
const { MessageFlags, PermissionFlagsBits: P } = require('discord.js');
const storage = require('../storage');
const licensing = require('../licensing');
const ui = require('../ui');
const WL = require('../whitelist');
const { truncate, isReactionMessage } = require('../util');
const { getMod } = require('./config');
const C = require('./cases');
const ai = require('./ai');
const { realEdit } = require('../edits');
const smart = require('./smart');
const M = require('../messages');
const appeals = require('./appeals');
const rules = require('./rules');

// Lista pronta de palavrões e ofensas comuns (PT/EN). As do servidor somam a ela.
const PRESET = [
  'porra', 'caralho', 'puta', 'puto', 'putaria', 'fdp', 'filho da puta', 'vagabunda', 'vadia', 'arrombado', 'arrombada',
  'desgracado', 'desgracada', 'buceta', 'boceta', 'cuzao', 'piranha', 'viado', 'bicha', 'retardado', 'mongoloide', 'otario',
  'babaca', 'escroto', 'corno', 'pau no cu', 'vai se foder', 'foda-se', 'fodase', 'merda',
  'fuck', 'fucking', 'motherfucker', 'shit', 'bitch', 'cunt', 'nigger', 'nigga', 'faggot', 'retard', 'whore', 'slut', 'asshole', 'dickhead',
];

/** Texto "normalizado": minúsculo, sem acento, leetspeak traduzido. */
const LOOKALIKE = { 'а': 'a', 'е': 'e', 'о': 'o', 'р': 'p', 'с': 'c', 'у': 'y', 'х': 'x', 'і': 'i', 'ѕ': 's', 'ј': 'j', 'к': 'k', 'т': 't', 'н': 'h', 'м': 'm', 'в': 'b', 'α': 'a', 'ο': 'o', 'ρ': 'p', 'ι': 'i', 'ν': 'v', 'ε': 'e', 'υ': 'u', 'κ': 'k', 'τ': 't' };
/** Tira caracteres invisíveis e troca letras de outro alfabeto escondidas numa palavra latina ("pоrra" com "о" russo). */
function unmask(text) {
  return String(text || '').replace(/[\u00ad\u200b-\u200f\u2060-\u2064\ufeff]/g, '').normalize('NFKC')
    .replace(/[\p{L}\p{M}\d]+/gu, (w) => (/[a-z]/i.test(w) && /[\u0370-\u03ff\u0400-\u04ff]/.test(w) ? w.toLowerCase().replace(/[\u0370-\u03ff\u0400-\u04ff]/g, (c) => LOOKALIKE[c] || c) : w));
}
function normalize(text) {
  return unmask(text).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[0@4]/g, (c) => ({ 0: 'o', '@': 'a', 4: 'a' }[c])).replace(/1|!/g, 'i').replace(/3/g, 'e').replace(/[5$]/g, 's').replace(/7/g, 't');
}

const regexCache = new Map();
/** Regex de uma palavra: pega "p.u.t.a", "puuuta" e "P U T A", mas não "computador". */
function wordRegex(word) {
  if (regexCache.has(word)) return regexCache.get(word);
  const letters = normalize(word).replace(/[^a-z ]/g, '').split('');
  const body = letters.map((ch) => (ch === ' ' ? '[\\W_]*' : `${ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}+[\\W_]*`)).join('');
  const re = new RegExp(`(?:^|[^a-z])${body.replace(/\[\\W_\]\*$/, '')}(?=$|[^a-z])`, 'i');
  regexCache.set(word, re);
  if (regexCache.size > 5000) regexCache.clear();
  return re;
}

// Emojis são comparados inteiros (👨 não é 👨‍👩‍👧) e, sem cor de pele na regra, valem todas as cores.
const graphemes = (t) => [...new Intl.Segmenter('pt', { granularity: 'grapheme' }).segment(t)].map((s) => s.segment);
const VS16 = /\uFE0F/g;
const SKIN = /[\u{1F3FB}-\u{1F3FF}]/gu;
const NO_SPACES = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}]/u; // escritas sem espaço entre palavras
const matcherCache = new Map();

function buildMatcher(word) {
  const raw = String(word || '').normalize('NFC').trim().toLowerCase();
  if (!raw) return () => false;
  if (/^<a?:\w+:\d+>$/.test(raw)) { // emoji personalizado do Discord: vale pelo ID
    const id = raw.match(/:(\d+)>$/)[1];
    return (text) => text.includes(`:${id}>`);
  }
  const plain = raw.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const emoji = /\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(raw.replace(/[#*\d]/g, ''));
  const otherLetters = /\p{L}/u.test(plain.replace(/[a-z]/g, ''));
  if (/[a-z]/.test(plain) && !emoji && !otherLetters) {
    const re = wordRegex(word); // palavra comum: também pega "p.u.t.a" e "puuuta"
    return (text, norm) => re.test(norm);
  }
  if (emoji) {
    const anySkin = !new RegExp(SKIN.source, 'u').test(raw);
    const clean = (t) => { const x = t.normalize('NFC').toLowerCase().replace(VS16, ''); return anySkin ? x.replace(SKIN, '') : x; };
    const want = clean(raw);
    const parts = graphemes(want);
    return (text) => {
      const t = clean(text);
      if (!t.includes(want)) return false;
      const g = graphemes(t);
      return g.some((_, i) => parts.every((p, k) => g[i + k] === p));
    };
  }
  // Outro alfabeto, números ou símbolos: o texto exato, sem ser pedaço de um número ou palavra maior.
  const esc = raw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const letterEdge = (ch) => (/\d/.test(ch) ? '\\d' : /[\p{L}\p{M}]/u.test(ch) && !NO_SPACES.test(raw) ? '[\\p{L}\\p{M}]' : null);
  const chars = [...raw];
  const [a, b] = [letterEdge(chars[0]), letterEdge(chars[chars.length - 1])];
  const re = new RegExp(`${a ? `(?<!${a})` : ''}${esc}${b ? `(?!${b})` : ''}`, 'u');
  return (text) => re.test(text.normalize('NFC').toLowerCase());
}

/** A mensagem tem esta palavra, emoji, número ou texto proibido? */
function wordMatches(word, text, norm = normalize(text)) {
  let m = matcherCache.get(word);
  if (!m) {
    if (matcherCache.size > 5000) matcherCache.clear();
    matcherCache.set(word, m = buildMatcher(word));
  }
  return m(text, norm);
}

const INVITE_RE = /(?:discord(?:app)?\.com\/invite|discord\.gg|dsc\.gg)\/([\w-]+)/gi;
const LINK_RE = /https?:\/\/([^\s/<>]+)/gi;
const EMOJI_RE = /<a?:\w+:\d+>|\p{Extended_Pictographic}/gu;
const ZALGO_RE = /[̀-ͯ҃-҉᪰-᫿᷀-᷿⃐-⃿︠-︯]/g;

const flood = new Map(); // guild:user -> [timestamps]
const noticeCooldown = new Map();

/** Primeira regra que a mensagem quebra: { rule, detail, action } ou null. Cada filtro tem a sua punição. */
function checkRules(message, mod, { edited = false, foreign = null } = {}) {
  const text = message.content || '';
  const norm = normalize(text);
  const reaction = isReactionMessage(text); // risada/emoji: nunca é CAPS nem conta no flood de texto
  if (mod.amBadWords) {
    const words = [...(mod.amBadWordsPreset ? PRESET : []), ...(mod.badWords || [])];
    const hit = words.find((w) => w && wordMatches(w, text, norm));
    if (hit) return { rule: 'Palavra proibida', detail: hit, action: mod.badWordsAction };
  }
  if (mod.amInvites) {
    for (const m of unmask(text).matchAll(INVITE_RE)) {
      if (m[1] && (foreign ? foreign.includes(m[0]) : m[1] !== message.guild.vanityURLCode)) return { rule: 'Convite de outro servidor', detail: m[0], action: mod.invitesAction };
    }
  }
  if (mod.amLinks) {
    for (const m of text.matchAll(LINK_RE)) {
      const host = m[1].toLowerCase().replace(/^www\./, '').replace(/:\d+$/, '');
      INVITE_RE.lastIndex = 0;
      if (/(^|\.)discord(app)?\.(gg|com)$/.test(host) && INVITE_RE.test(m[0])) { INVITE_RE.lastIndex = 0; continue; } // convites são outra regra
      INVITE_RE.lastIndex = 0;
      const ok = (mod.linkWhitelist || []).some((d) => host === d || host.endsWith(`.${d}`));
      if (!ok) return { rule: 'Link não permitido', detail: host, action: mod.linksAction };
    }
  }
  if (mod.amMentions) {
    const n = message.mentions.users.size + message.mentions.roles.size + (message.mentions.everyone ? 5 : 0);
    if (n > mod.mentionMax) return { rule: 'Menções em massa', detail: `${n} menções`, action: mod.mentionsAction };
  }
  if (mod.amCaps && !reaction) {
    const letters = text.replace(/<[^>]+>|https?:\/\/\S+/g, '').replace(/[^\p{L}]/gu, '');
    // precisa ser texto de verdade: tamanho mínimo e pelo menos 5 letras diferentes (ignora "AAAAAA", "KKKK")
    if (letters.length >= mod.capsMin && new Set(letters.toLowerCase()).size >= 5) {
      const upper = letters.replace(/[^\p{Lu}]/gu, '').length;
      if ((upper / letters.length) * 100 >= mod.capsPercent) return { rule: 'Excesso de maiúsculas', detail: `${Math.round((upper / letters.length) * 100)}% em CAPS`, action: mod.capsAction };
    }
  }
  if (mod.amEmoji) {
    const n = (text.match(EMOJI_RE) || []).length;
    if (n > mod.emojiMax) return { rule: 'Excesso de emojis', detail: `${n} emojis`, action: mod.emojiAction };
  }
  if (mod.amNewlines) {
    const n = text.split('\n').length;
    if (n > mod.newlineMax) return { rule: 'Mensagem com linhas demais', detail: `${n} linhas`, action: mod.newlinesAction };
  }
  if (mod.amZalgo && (text.match(ZALGO_RE) || []).length >= 10) return { rule: 'Texto corrompido (zalgo)', detail: null, action: mod.zalgoAction };
  if (mod.amFlood && !edited) { // corrigir uma mensagem não é flood
    const k = `${message.guild.id}:${message.author.id}`;
    const now = Date.now();
    const list = (flood.get(k) || []).filter((x) => now - x.at < mod.floodWindowSec * 1000);
    list.push({ at: now, id: message.id, channelId: message.channelId });
    flood.set(k, list);
    if (flood.size > 20000) flood.clear();
    if (list.length >= mod.floodMessages) { flood.set(k, []); return { rule: 'Flood', detail: `${list.length} mensagens em ${mod.floodWindowSec}s`, action: mod.floodAction, burst: list }; }
  }
  return null;
}

const IMAGE_EXT = /\.(png|jpe?g|webp|gif|bmp|tiff?)(?:$|\?)/i;
/** Anexo de imagem? Vale pelo tipo informado OU pela extensão (o Discord às vezes não manda o contentType). */
function isImageAttachment(a) {
  if ((a.contentType || '').startsWith('image/')) return true;
  return IMAGE_EXT.test(a.name || '') || IMAGE_EXT.test((a.url || '').split('?')[0]);
}

/** Imagens da mensagem (anexos e embeds de imagem), até 4. */
function imagesOf(message) {
  const out = [];
  for (const a of message.attachments.values()) {
    if (isImageAttachment(a) && a.size < 20 * 1024 * 1024) out.push(a.url);
  }
  for (const e of message.embeds) {
    const u = e.image?.url || e.thumbnail?.url;
    if (u) out.push(u);
  }
  return [...new Set(out)].slice(0, 4);
}

function exempt(message, mod) {
  const m = message.member;
  if (!m || WL.has(message.guild, message.author.id)) return true;
  if (m.permissions.has(P.ManageMessages) || m.permissions.has(P.ModerateMembers) || m.permissions.has(P.Administrator)) return true; // staff
  if ((mod.amExemptChannelIds || []).includes(message.channelId) || (mod.amExemptChannelIds || []).includes(message.channel?.parentId)) return true;
  return (mod.amExemptRoleIds || []).some((id) => m.roles.cache.has(id));
}

/** Apaga o resto da rajada (a mensagem atual já foi), canal por canal. */
async function deleteBurst(message, burst) {
  const by = new Map();
  for (const m of burst) if (m.id && m.id !== message.id) by.set(m.channelId, [...(by.get(m.channelId) || []), m.id]);
  for (const [channelId, ids] of by) {
    const ch = message.guild.channels.cache.get(channelId) || (channelId === message.channelId ? message.channel : null);
    if (ch?.bulkDelete) await ch.bulkDelete(ids.slice(-100), true).catch(() => {});
  }
}

const inviteCache = new Map(); // código -> { guildId, at }
/** Convites da mensagem que levam para OUTRO servidor (o convite do próprio servidor é permitido). */
async function foreignInvites(message) {
  const out = [];
  for (const m of unmask(message.content).matchAll(INVITE_RE)) {
    if (m[1].toLowerCase() === (message.guild.vanityURLCode || '').toLowerCase()) continue;
    if (out.length >= 3) break;
    let c = inviteCache.get(m[1]);
    if (!c || Date.now() - c.at > 10 * 60_000) {
      const inv = await Promise.resolve(message.client?.fetchInvite?.(m[1])).catch(() => null);
      c = { guildId: inv?.guild?.id || null, at: Date.now() };
      if (inviteCache.size > 2000) inviteCache.clear();
      inviteCache.set(m[1], c);
    }
    if (c.guildId !== message.guild.id) out.push(m[0]);
  }
  return out;
}

const SMART_GROUPS = [...new Set(Object.values(smart.GROUP))];

/** Automod inteligente: decide sozinho e guarda a reincidência. */
async function smartCheck(message, mod, { edited, foreign }) {
  const state = storage.getGuildState(message.guild.id);
  const all = (state.modStrikes ??= {});
  const cut = Date.now() - mod.smartDays * 864e5;
  const strikes = (all[message.author.id] || []).filter((t) => t > cut);
  const ladder = [1, 2, 3, 4, 5].map((n) => mod[`smartStep${n}`]);
  const hit = smart.judge(message, { norm: normalize(message.content), level: mod.smartLevel === 'custom' ? mod.smartLimit : mod.smartLevel, days: mod.smartDays, strikes, foreign, edited, off: new Set(SMART_GROUPS.filter((k) => mod[k] === false)), learned: state.modLearn || {}, ladder });
  if (!hit) return false;
  const strikeAt = Date.now();
  all[message.author.id] = [...strikes, strikeAt].slice(-10);
  if (Object.keys(all).length > 3000) for (const [id, l] of Object.entries(all)) if (!l.some((t) => t > cut)) delete all[id];
  storage.saveGuildState(message.guild.id);
  const next = ladder[Math.min(hit.strike, ladder.length - 1)];
  await act(message, { ...hit, action: hit.minutes ? 'delete_timeout' : 'delete', notice: hit.minutes || !next ? null : `Se repetir, o castigo é de ${C.fmtDuration(next * 6e4)}.`, smartAt: strikeAt }, mod);
  return true;
}

/** Registra uma ação do automod e devolve o número dela. */
function addHit(message, rule, extra = {}) {
  const state = storage.getGuildState(message.guild.id);
  state.modHits = state.modHits || [];
  const id = state.modHitSeq = (state.modHitSeq || 0) + 1;
  state.modHits.unshift({ id, at: Date.now(), rule, userId: message.author.id, channelId: message.channelId, ...extra });
  if (state.modHits.length > 1000) state.modHits.length = 1000;
  storage.saveGuildState(message.guild.id);
  return id;
}
/** O que as regras da equipe usam do automod. */
const tools = {
  normalize: (t) => normalize(t), wordMatches: (w, t, n) => wordMatches(w, t, n), preset: PRESET, isReaction: isReactionMessage,
  burst: (message, b) => deleteBurst(message, b), hit: (message, name, ruleId) => addHit(message, name, { ruleId }),
};

/** Apaga, avisa e pune conforme a punição do filtro. */
async function act(message, { rule, detail, action = 'delete', burst = [], minutes = null, notice = null, smartAt = null }, mod) {
  const guild = message.guild;
  await message.delete().catch(() => {});
  await deleteBurst(message, burst);
  const reason = `Automod: ${rule}${detail ? ` (${truncate(detail, 80)})` : ''}`;
  const hitId = addHit(message, rule, smartAt ? { smartAt } : {});

  // aviso rápido no canal (some em 6s), no máximo um a cada 10s por pessoa
  const ck = `${guild.id}:${message.author.id}`;
  if (mod.automodNotice !== false && Date.now() - (noticeCooldown.get(ck) || 0) > 10_000) {
    noticeCooldown.set(ck, Date.now());
    const out = M.build(guild, 'automodNotice', M.varsOf(guild, message.author, { rule, warning: notice || '' }), { content: `<@${message.author.id}>, sua mensagem foi removida: **${rule}**.${notice ? ` ${notice}` : ''}` });
    if (out) message.channel.send({ ...out, allowedMentions: { users: [message.author.id] } })
      .then((m) => setTimeout(() => m.delete().catch(() => {}), (mod.automodNoticeSec || 6) * 1000)).catch(() => {});
  }

  const member = message.member;
  if (action === 'delete_warn' && member) {
    await C.punish(guild, { kind: 'warn', member, user: message.author, modId: guild.client.user.id, reason, auto: true, hitId }).catch(() => {});
  } else if (action === 'delete_timeout' && member?.moderatable) {
    await C.punish(guild, { kind: 'timeout', member, user: message.author, modId: guild.client.user.id, reason, durationMs: (minutes ?? mod.automodTimeoutMin) * 6e4, auto: true, hitId }).catch(() => {});
  } else if (action === 'delete_kick' && member?.kickable) {
    await C.punish(guild, { kind: 'kick', member, user: message.author, modId: guild.client.user.id, reason, auto: true, hitId }).catch(() => {});
  } else if (action === 'delete_ban' && member?.bannable) {
    await C.punish(guild, { kind: 'ban', member, user: message.author, modId: guild.client.user.id, reason, auto: true, hitId }).catch(() => {});
  } else if ((mod.logMessagesChannelId || mod.logChannelId) && mod.logMessages) {
    const ch = await guild.channels.fetch(mod.logMessagesChannelId || mod.logChannelId).catch(() => null);
    if (ch?.isTextBased()) {
      const e = ui.mod('Automod').setTitle('Mensagem apagada pelo automod')
        .addFields(...ui.row(ui.field('Membro', `<@${message.author.id}>`), ui.field('Canal', `<#${message.channelId}>`), ui.field('Regra', rule)),
          ui.field('Conteúdo', truncate(message.content || '*(sem texto)*', 1000)));
      ch.send({ embeds: [e], components: [C.mistakeRow(hitId)], allowedMentions: { parse: [] } }).catch(() => {});
    }
  }
  return true;
}

/** A equipe disse que o automod errou: desfaz a punição, apaga a reincidência e deixa a regra menos sensível. */
async function undoMistake(guild, hitId, byId) {
  const state = storage.getGuildState(guild.id);
  const h = (state.modHits || []).find((x) => x.id === Number(hitId));
  if (!h) throw new Error('Esta ação é antiga demais para desfazer.');
  if (h.mistake) throw new Error('Esta ação já foi marcada como engano.');
  h.mistake = byId; // marcado antes: dois cliques não contam duas vezes
  const done = [];
  const c = C.cases(state).find((x) => x.hitId === h.id);
  if (c && appeals.inForce(state, c)) {
    // um castigo dado depois por outra pessoa continua valendo
    const newer = C.cases(state).some((x) => x.id > c.id && x.userId === c.userId && x.type === c.type && x.type !== 'warn' && appeals.inForce(state, x));
    if (newer) done.push('existe uma punição mais nova, que continua valendo');
    else {
      try { await appeals.undo(guild, state, c, byId, `Engano do automod (caso #${c.id})`); } catch (e) { delete h.mistake; throw e; }
      done.push(`${C.TYPES[c.type].label.toLowerCase()} retirado`);
    }
  } else if (c?.type === 'kick') done.push('a expulsão não dá para desfazer: convide a pessoa de novo');
  if (h.ruleId) { rules.forgive(guild, h.ruleId, h.userId); done.push('não conta mais como reincidência'); }
  if (h.smartAt) {
    const l = state.modStrikes?.[h.userId];
    if (l) state.modStrikes[h.userId] = l.filter((t) => t !== h.smartAt);
    done.push('não conta mais como reincidência');
    if (!smart.HARD.has(h.rule)) {
      const learn = (state.modLearn ??= {});
      learn[h.rule] = Math.min(4, (learn[h.rule] || 0) + 1);
      done.push(`"${h.rule}" ficou menos sensível neste servidor`);
    }
  }
  storage.saveGuildState(guild.id);
  return done;
}

async function onButton(interaction) {
  const [kind, id] = String(interaction.customId).split('|');
  if (kind !== 'vmis') return false;
  const say = (content) => interaction.editReply({ content }).catch(() => {});
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const { guild } = interaction;
  const perms = interaction.memberPermissions;
  const state = guild && storage.getGuildState(guild.id);
  const c = state && C.cases(state).find((x) => x.hitId === Number(id));
  const need = c && /ban/.test(c.type) ? P.BanMembers : P.ModerateMembers;
  if (!guild || !licensing.isActive(guild, 'mod') || !perms?.has(need)) { await say('Só quem modera o servidor pode fazer isso.'); return true; }
  try {
    const done = await undoMistake(guild, id, interaction.user.id);
    await interaction.message?.edit?.({ components: [] }).catch(() => {});
    await say(`Marcado como engano${done.length ? `: ${done.join('; ')}` : ''}.`);
  } catch (e) { await say(e.message); }
  return true;
}

const lastMiss = new Map(); // guildId -> momento do último aviso
/** Algo passou sem análise: avisa no canal de logs do Mod, no máximo uma vez a cada 10 min por servidor. */
async function warnMissed(guild, mod) {
  if (!mod.logChannelId || Date.now() - (lastMiss.get(guild.id) || 0) < 10 * 60_000) return;
  lastMiss.set(guild.id, Date.now());
  const ch = await guild.channels.fetch(mod.logChannelId).catch(() => null);
  if (!ch?.isTextBased()) return;
  const e = ui.mod('Automod').setTitle('Parte do conteúdo não foi analisada')
    .setDescription('A análise por IA está sobrecarregada ou fora do ar. Alguma imagem ou texto passou sem checagem: fique de olho nos canais por alguns minutos.');
  await ch.send({ embeds: [e], allowedMentions: { parse: [] } }).catch(() => {});
}

/** Mensagem editada: passa pelos mesmos filtros de uma mensagem nova (menos o flood). */
async function onEdit(before, after) {
  const message = await realEdit(before, after);
  if (message) await onMessage(message, { edited: true });
}

async function onMessage(message, { edited = false } = {}) {
  if (!message.guild || message.author?.bot || message.webhookId || !message.member) return;
  if (!licensing.isActive(message.guild, 'mod')) return;
  const mod = getMod(storage.getGuildState(message.guild.id));
  if (!mod.enabled || exempt(message, mod)) return;

  const wantInvites = (mod.automodEnabled && (mod.amInvites || mod.smartEnabled)) || rules.needs(message.guild, 'invites');
  const foreign = wantInvites ? await foreignInvites(message) : null;
  // as regras montadas pela equipe vêm antes de tudo
  const own = rules.judge(message, tools, { edited, foreign });
  for (const r of own.dry) rules.logDry(message, r).catch(() => {});
  if (own.hit && (await rules.apply(message, own.hit, tools))) return true;

  if (mod.automodEnabled) {
    // as regras que a equipe configurou vêm primeiro; o inteligente cuida do resto
    const hit = checkRules(message, mod, { edited, foreign });
    if (hit) return act(message, hit, mod);
    if (mod.smartEnabled && (await smartCheck(message, mod, { edited, foreign }))) return true;
  }

  // IA: imagens (NSFW/gore) e texto tóxico
  if (!ai.available()) return;
  const miss = () => warnMissed(message.guild, mod);
  if (mod.aiNsfw || mod.aiGore) {
    // todas entram na fila juntas; o resultado é visto na ordem
    const checks = imagesOf(message).map((url) => ai.checkImage(url, { onMiss: miss }));
    for (const check of checks) {
      const r = await check;
      if (!r) continue;
      // Canal +18 (ou thread dentro de um): nudez é permitida ali. A flag "nsfw" fica no canal-pai da thread.
      const channelNsfw = Boolean(message.channel?.nsfw || message.channel?.parent?.nsfw);
      const nsfwHere = mod.aiNsfw && r.nsfw && !channelNsfw;
      if (r.minors) return act(message, { rule: 'Conteúdo sexual com menores', action: 'delete_timeout' }, { ...mod, automodTimeoutMin: Math.max(mod.automodTimeoutMin, 1440) });
      if (nsfwHere) return act(message, { rule: 'Imagem com nudez (NSFW)', action: mod.nsfwAction }, mod);
      if (mod.aiGore && r.gore) return act(message, { rule: 'Imagem com violência gráfica (gore)', action: mod.goreAction }, mod);
    }
  }
  if (mod.aiText && message.content) {
    const why = await ai.checkText(message.content, { onMiss: miss });
    if (why) return act(message, { rule: `Texto tóxico: ${why}`, action: mod.toxicAction }, mod);
  }
}

module.exports = { tools, undoMistake, onButton, onMessage, onEdit, checkRules, normalize, wordRegex, wordMatches, PRESET, aiReady: ai.available };
