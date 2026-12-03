'use strict';

/**
 * Automod inteligente: em vez de limites para configurar, cada sinal soma "calor" e o calor esfria com o tempo.
 * Um deslize isolado não dá em nada; vários juntos, sim. Conta nova esquenta mais rápido que membro antigo,
 * e a resposta sobe a cada reincidência. Nunca expulsa nem bane sozinho.
 */
const { findScamHost } = require('../scamlinks');
const { isReactionMessage } = require('../util');

const DAY = 86_400_000;
const LIMITS = { leve: 14, normal: 10, rigoroso: 8 };
const COOL_PER_SEC = 1 / 3;
const WINDOW = 60_000;
const STRIKE_DAYS = 7;
// Reincidência em 7 dias: aviso, 5 min, 30 min, 6 h e, daí em diante, 24 h.
const LADDER = [0, 5, 30, 360, 1440];

// Ofensas de ódio: aqui não importa o contexto. Palavrão comum não entra.
const SLURS = /(?:^|[^a-z])(?:n+i+g+g+(?:e+r+|a+)s?|f+a+g+g+o+t+s?|k+i+k+e+s?|p+r+e+t+o+ +i+m+u+n+d+o+)(?=$|[^a-z])/;
const BAIT = [
  /\bfree\b.{0,25}\b(?:nitro|steam|robux|skins?)\b/, /\b(?:nitro|robux|skins?)\b.{0,25}\b(?:gratis|free|de graca)\b/,
  /\bsteam\b.{0,20}\bgift\b/, /\b(?:airdrop|claim (?:your|now)|crypto casino)\b/, /\b(?:onlyfans|nudes?|leaks?)\b.{0,30}\b(?:free|gratis)\b/,
  /\b(?:ganhe|lucre)\b.{0,30}\b(?:por dia|por semana)\b/, /\b(?:earn|make)\b.{0,20}\b(?:per day|a day|per week|a week)\b/,
];
const ZALGO = /[̀-ͯ҃-҉᪰-᫿᷀-᷿⃐-⃿︠-︯]/g;
const EMOJI = /<a?:\w+:\d+>|\p{Extended_Pictographic}/gu;
const LINK = /https?:\/\/[^\s<>]+/gi;
const MASKED = /\[([^\]]{3,200})\]\(\s*<?(https?:\/\/[^\s)>]+)/gi;

// Cada sinal pertence a um grupo que a equipe pode desligar.
const GROUP = {
  Flood: 'smartFlood', 'Mesma mensagem em vários canais': 'smartFlood', 'Mensagem repetida': 'smartFlood',
  'Conta provavelmente invadida': 'smartScam', 'Link de golpe': 'smartScam', 'Link disfarçado': 'smartScam', 'Isca de golpe': 'smartScam', 'Link de conta nova': 'smartScam',
  'Convite de outro servidor': 'smartInvites', 'Menções em massa': 'smartMentions', 'Tentou marcar todos com um link': 'smartMentions', 'Ofensa de ódio': 'smartHate',
  'Excesso de maiúsculas': 'smartStyle', 'Excesso de emojis': 'smartStyle', 'Texto corrompido': 'smartStyle', 'Mensagem com linhas demais': 'smartStyle', 'Letras repetidas demais': 'smartStyle',
};
// Estes nunca ficam mais fracos: um engano isolado não pode abrir a porta para golpe ou ódio.
const HARD = new Set(['Link de golpe', 'Conta provavelmente invadida', 'Ofensa de ódio']);
/** Quanto vale um sinal depois de `n` enganos apontados pela equipe. */
const learnedFactor = (n) => Math.max(0.4, 0.75 ** (n || 0));

const people = new Map(); // guild:user -> { heat, at, msgs: [] }
let swept = 0;
function sweep(now) {
  if (now - swept < 60_000) return;
  swept = now;
  for (const [k, p] of people) if (now - p.at > 10 * 60_000) people.delete(k);
}

const host = (u) => { try { return new URL(u).hostname.toLowerCase().replace(/^www\./, ''); } catch { return null; } };
/** Texto para comparar repetições: ignora números, pontuação e enfeites trocados entre uma cópia e outra. */
const shape = (text) => text.toLowerCase().replace(/[^\p{L}]/gu, '').slice(0, 300);

/** Quanto confiar na pessoa: >1 esquenta mais rápido, <1 mais devagar. */
function trust(member, strikes, now) {
  const inServer = member.joinedTimestamp ? now - member.joinedTimestamp : 0;
  const age = now - (member.user.createdTimestamp || 0);
  if (inServer < DAY || age < 7 * DAY) return 1.3;
  if (!strikes && inServer > 60 * DAY && age > 180 * DAY) return 0.7;
  return 1;
}

/** Link que mostra um endereço e leva para outro: [discord.com](https://site-falso). */
function maskedLink(text) {
  for (const m of text.matchAll(MASKED)) {
    const shown = /([a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,})/i.exec(m[1])?.[1]?.toLowerCase().replace(/^www\./, '');
    const real = host(m[2]);
    if (shown && real && shown !== real && !real.endsWith(`.${shown}`) && !shown.endsWith(`.${real}`)) return `${shown} → ${real}`;
  }
  return null;
}

/**
 * Avalia uma mensagem. Devolve null ou { rule, detail, minutes, strike, burst }.
 * `norm`: texto normalizado. `foreign`: convites de outros servidores encontrados.
 */
function judge(message, { norm, level = 'normal', strikes = [], foreign = [], edited = false, off = new Set(), learned = {}, ladder = LADDER, days = STRIKE_DAYS, now = Date.now() }) {
  sweep(now);
  const { member } = message;
  const text = message.content || '';
  const key = `${message.guild.id}:${message.author.id}`;
  const p = people.get(key) || { heat: 0, at: now, msgs: [] };
  p.heat = Math.max(0, p.heat - ((now - p.at) / 1000) * COOL_PER_SEC);
  p.at = now;
  p.msgs = p.msgs.filter((m) => now - m.at < WINDOW);
  const recentStrikes = strikes.filter((t) => now - t < days * DAY).length;
  const factor = trust(member, recentStrikes, now);
  const reaction = isReactionMessage(text);
  const signals = [];
  const add = (points, rule, detail = null, opts = {}) => {
    if (off.has(GROUP[rule])) return;
    const n = HARD.has(rule) ? 0 : learned[rule] || 0;
    signals.push({ rule, detail, ...opts, points: points * learnedFactor(n), fixed: Boolean(opts.fixed) && n < 2 });
  };

  if (!edited) {
    const files = [...(message.attachments?.values?.() || [])].map((a) => `${a.name}:${a.size}`).sort().join('|');
    const form = reaction ? '' : shape(text);
    p.msgs.push({ at: now, id: message.id, channelId: message.channelId, form, files, reaction });
    if (p.msgs.length > 100) p.msgs.shift();
    // velocidade: risadas e emojis valem metade
    const fast = p.msgs.filter((m) => now - m.at < 6000).reduce((t, m) => t + (m.reaction ? 0.5 : 1), 0);
    if (fast > 4) add(Math.min(8, (fast - 4) * 1.5), 'Flood', `${Math.round(fast)} mensagens em 6s`, { wide: true });
    if (form.length >= 4) {
      const same = p.msgs.filter((m) => m.form === form);
      const chans = new Set(same.map((m) => m.channelId)).size;
      if (chans >= 3 && form.length >= 15) add(14, 'Mesma mensagem em vários canais', `${chans} canais`, { fixed: true, wide: true });
      else if (same.length >= 3) add(same.length >= 4 ? 8 : 4, 'Mensagem repetida', `${same.length} vezes`, { wide: true });
    }
    if (files) {
      const chans = new Set(p.msgs.filter((m) => m.files === files).map((m) => m.channelId)).size;
      // a mesma imagem espalhada pelos canais é o sinal clássico de conta invadida
      if (chans >= 3) add(20, 'Conta provavelmente invadida', `mesmo arquivo em ${chans} canais`, { fixed: true, wide: true, minutes: 1440 });
    }
  }
  const scam = findScamHost(text);
  if (scam) add(20, 'Link de golpe', scam, { fixed: true, minutes: 1440 });
  const masked = maskedLink(text);
  if (masked) add(12, 'Link disfarçado', masked, { fixed: true });
  const links = text.match(LINK) || [];
  if ((links.length || foreign.length) && BAIT.some((r) => r.test(norm))) add(12, 'Isca de golpe', null, { fixed: true });
  if (foreign.length) add(12, 'Convite de outro servidor', foreign[0], { fixed: true });
  if (links.length && factor > 1) add(2, 'Link de conta nova', host(links[0]));
  const mentions = message.mentions ? message.mentions.users.size + message.mentions.roles.size : 0;
  if (mentions >= 5) add((mentions - 4) * 4, 'Menções em massa', `${mentions} menções`);
  if (/@(?:everyone|here)\b/.test(text) && (links.length || foreign.length)) add(12, 'Tentou marcar todos com um link', null, { fixed: true });
  if (SLURS.test(norm)) add(12, 'Ofensa de ódio', null, { fixed: true });

  const letters = text.replace(/<[^>]+>|https?:\/\/\S+/g, '').replace(/[^\p{L}]/gu, '');
  const zalgo = (text.match(ZALGO) || []).length;
  const emojis = (text.match(EMOJI) || []).length;
  if (!reaction && letters.length >= 20 && new Set(letters.toLowerCase()).size >= 5 && letters.replace(/[^\p{Lu}]/gu, '').length / letters.length >= 0.8) add(3, 'Excesso de maiúsculas');
  if (emojis > 20) add(4, 'Excesso de emojis', `${emojis} emojis`);
  if (zalgo >= 15 && zalgo > letters.length / 2) add(12, 'Texto corrompido', null, { fixed: true });
  if (text.split('\n').length > 25) add(5, 'Mensagem com linhas demais');
  if (/(\S)\1{60,}/.test(text) && !reaction) add(4, 'Letras repetidas demais');

  // sinal "fixed" (golpe, ódio) não fica mais fraco por a pessoa ser antiga: conta antiga também é invadida
  const gain = signals.reduce((t, s) => t + s.points * (s.fixed ? Math.max(1, factor) : factor), 0);
  p.heat = Math.min(60, p.heat + gain);
  people.set(key, p);
  const limit = typeof level === 'number' ? level : LIMITS[level] || LIMITS.normal;
  if (!signals.length || (p.heat < limit && !signals.some((s) => s.fixed))) return null;

  const main = signals.sort((a, b) => b.points - a.points)[0];
  const minutes = Math.max(ladder[Math.min(recentStrikes, ladder.length - 1)], main.minutes || 0);
  // em flood ou repetição, apaga a rajada inteira, não só a última
  const wide = signals.some((s) => s.wide);
  const burst = wide ? p.msgs.filter((m) => m.id).map((m) => ({ id: m.id, channelId: m.channelId })) : [];
  p.heat = limit / 2;
  if (wide) p.msgs = [];
  return { rule: main.rule, detail: main.detail, minutes, strike: recentStrikes + 1, burst };
}

module.exports = { GROUP, HARD, learnedFactor, judge, trust, maskedLink, people, LADDER, STRIKE_DAYS };
