'use strict';

/**
 * Automod do VANTIS Mod: filtros de mensagem + análise de imagens/texto por IA.
 * Ignora bots, a staff (Gerenciar mensagens / Administrador), cargos e canais isentos.
 */
const { PermissionFlagsBits: P } = require('discord.js');
const storage = require('../storage');
const licensing = require('../licensing');
const ui = require('../ui');
const { truncate, isReactionMessage } = require('../util');
const { getMod } = require('./config');
const C = require('./cases');
const ai = require('./ai');

// Lista pronta de palavrões e ofensas comuns (PT/EN). As do servidor somam a ela.
const PRESET = [
  'porra', 'caralho', 'puta', 'puto', 'putaria', 'fdp', 'filho da puta', 'vagabunda', 'vadia', 'arrombado', 'arrombada',
  'desgracado', 'desgracada', 'buceta', 'boceta', 'cuzao', 'piranha', 'viado', 'bicha', 'retardado', 'mongoloide', 'otario',
  'babaca', 'escroto', 'corno', 'pau no cu', 'vai se foder', 'foda-se', 'fodase', 'merda',
  'fuck', 'fucking', 'motherfucker', 'shit', 'bitch', 'cunt', 'nigger', 'nigga', 'faggot', 'retard', 'whore', 'slut', 'asshole', 'dickhead',
];

/** Texto "normalizado": minúsculo, sem acento, leetspeak traduzido. */
function normalize(text) {
  return String(text || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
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

const INVITE_RE = /(?:discord(?:app)?\.com\/invite|discord\.gg)\/([\w-]+)/gi;
const LINK_RE = /https?:\/\/([^\s/<>]+)/gi;
const EMOJI_RE = /<a?:\w+:\d+>|\p{Extended_Pictographic}/gu;
const ZALGO_RE = /[̀-ͯ҃-҉᪰-᫿᷀-᷿⃐-⃿︠-︯]/g;

const flood = new Map(); // guild:user -> [timestamps]
const noticeCooldown = new Map();

/** Primeira regra que a mensagem quebra: { rule, detail, action } ou null. Cada filtro tem a sua punição. */
function checkRules(message, mod) {
  const text = message.content || '';
  const norm = normalize(text);
  const reaction = isReactionMessage(text); // risada/emoji: nunca é CAPS nem conta no flood de texto
  if (mod.amBadWords) {
    const words = [...(mod.amBadWordsPreset ? PRESET : []), ...(mod.badWords || [])];
    const hit = words.find((w) => w && wordRegex(w).test(norm));
    if (hit) return { rule: 'Palavra proibida', detail: hit, action: mod.badWordsAction };
  }
  if (mod.amInvites) {
    for (const m of text.matchAll(INVITE_RE)) {
      if (m[1] && m[1] !== message.guild.vanityURLCode) return { rule: 'Convite de outro servidor', detail: m[0], action: mod.invitesAction };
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
  if (mod.amFlood) {
    const k = `${message.guild.id}:${message.author.id}`;
    const now = Date.now();
    const list = (flood.get(k) || []).filter((t) => now - t < mod.floodWindowSec * 1000);
    list.push(now);
    flood.set(k, list);
    if (flood.size > 20000) flood.clear();
    if (list.length >= mod.floodMessages) { flood.set(k, []); return { rule: 'Flood', detail: `${list.length} mensagens em ${mod.floodWindowSec}s`, action: mod.floodAction }; }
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
  if (!m) return true;
  if (m.permissions.has(P.ManageMessages) || m.permissions.has(P.ModerateMembers) || m.permissions.has(P.Administrator)) return true; // staff
  if ((mod.amExemptChannelIds || []).includes(message.channelId) || (mod.amExemptChannelIds || []).includes(message.channel?.parentId)) return true;
  return (mod.amExemptRoleIds || []).some((id) => m.roles.cache.has(id));
}

/** Apaga, avisa e pune conforme a punição do filtro. */
async function act(message, { rule, detail, action = 'delete' }, mod) {
  const guild = message.guild;
  await message.delete().catch(() => {});
  const reason = `Automod: ${rule}${detail ? ` (${truncate(detail, 80)})` : ''}`;
  const state = storage.getGuildState(guild.id);
  state.modHits = state.modHits || [];
  state.modHits.unshift({ at: Date.now(), rule, userId: message.author.id, channelId: message.channelId });
  if (state.modHits.length > 1000) state.modHits.length = 1000;
  storage.saveGuildState(guild.id);

  // aviso rápido no canal (some em 6s), no máximo um a cada 10s por pessoa
  const ck = `${guild.id}:${message.author.id}`;
  if (mod.automodNotice !== false && Date.now() - (noticeCooldown.get(ck) || 0) > 10_000) {
    noticeCooldown.set(ck, Date.now());
    message.channel.send({ content: `<@${message.author.id}>, sua mensagem foi removida: **${rule}**.`, allowedMentions: { users: [message.author.id] } })
      .then((m) => setTimeout(() => m.delete().catch(() => {}), 6000)).catch(() => {});
  }

  const member = message.member;
  if (action === 'delete_warn' && member) {
    await C.punish(guild, { kind: 'warn', member, user: message.author, modId: guild.client.user.id, reason, auto: true }).catch(() => {});
  } else if (action === 'delete_timeout' && member?.moderatable) {
    await C.punish(guild, { kind: 'timeout', member, user: message.author, modId: guild.client.user.id, reason, durationMs: mod.automodTimeoutMin * 6e4, auto: true }).catch(() => {});
  } else if (action === 'delete_kick' && member?.kickable) {
    await C.punish(guild, { kind: 'kick', member, user: message.author, modId: guild.client.user.id, reason, auto: true }).catch(() => {});
  } else if (action === 'delete_ban' && member?.bannable) {
    await C.punish(guild, { kind: 'ban', member, user: message.author, modId: guild.client.user.id, reason, auto: true }).catch(() => {});
  } else if (mod.logChannelId && mod.logMessages) {
    const ch = await guild.channels.fetch(mod.logChannelId).catch(() => null);
    if (ch?.isTextBased()) {
      const e = ui.base('Automod').setTitle('Mensagem apagada pelo automod')
        .addFields(...ui.row(ui.field('Membro', `<@${message.author.id}>`), ui.field('Canal', `<#${message.channelId}>`), ui.field('Regra', rule)),
          ui.field('Conteúdo', truncate(message.content || '*(sem texto)*', 1000)));
      ch.send({ embeds: [e], allowedMentions: { parse: [] } }).catch(() => {});
    }
  }
}

async function onMessage(message) {
  if (!message.guild || message.author?.bot || message.webhookId || !message.member) return;
  if (!licensing.isActive(message.guild, 'mod')) return;
  const mod = getMod(storage.getGuildState(message.guild.id));
  if (!mod.enabled || exempt(message, mod)) return;

  if (mod.automodEnabled) {
    const hit = checkRules(message, mod);
    if (hit) return act(message, hit, mod);
  }

  // IA: imagens (NSFW/gore) e texto tóxico
  if (!ai.available()) return;
  if (mod.aiNsfw || mod.aiGore) {
    for (const url of imagesOf(message)) {
      const r = await ai.checkImage(url);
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
    const why = await ai.checkText(message.content);
    if (why) return act(message, { rule: `Texto tóxico: ${why}`, action: mod.toxicAction }, mod);
  }
}

module.exports = { onMessage, checkRules, normalize, wordRegex, PRESET, aiReady: ai.available };
