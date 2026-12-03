'use strict';

/**
 * Regras montadas pela equipe: QUANDO (condições) + ONDE e PARA QUEM + O QUE FAZER (ações por reincidência).
 * Tudo é validado ao salvar; na hora da mensagem só se lê. Regra em teste apenas registra o que faria.
 */
const storage = require('../storage');
const M = require('../messages');
const C = require('./cases');
const ui = require('../ui');
const { truncate, BOT_NAME } = require('../util');
const { roleProblem } = require('./invites');

const MAX_RULES = 50;
const SNOW = /^\d{17,20}$/;
const DOMAIN = /^(?:[a-z0-9-]+\.)+[a-z]{2,}$/i;
const MAX_MIN = 40_320; // 28 dias, limite do castigo no Discord

// ------------------------------------------------------------------ catálogo (o Hub desenha a partir daqui)
const num = (key, label, min, max, def, unit = null) => ({ key, label, type: 'int', min, max, def, unit });
const CONDITIONS = {
  words: { label: 'Tem alguma destas palavras', fields: [{ key: 'list', label: 'Uma por linha', type: 'lines' }, { key: 'mode', label: 'Como procurar', type: 'choice', def: 'word', choices: [['word', 'Palavra inteira, mesmo disfarçada'], ['contains', 'Em qualquer parte do texto'], ['wild', 'Modelo com * (ex.: compr* seguidores)']] }] },
  preset: { label: 'Tem palavrão da lista pronta', fields: [] },
  links: { label: 'Tem link', fields: [{ key: 'mode', label: 'Quais', type: 'choice', def: 'any', choices: [['any', 'Qualquer site'], ['except', 'Qualquer site, menos os da lista'], ['only', 'Só os sites da lista']] }, { key: 'domains', label: 'Sites, um por linha', type: 'lines' }] },
  invites: { label: 'Tem convite de outro servidor', fields: [] },
  files: { label: 'Tem arquivo anexado', fields: [{ key: 'exts', label: 'Tipos, um por linha (vazio = qualquer um)', type: 'lines' }] },
  mentions: { label: 'Marca muita gente', fields: [num('min', 'A partir de', 1, 100, 5)] },
  everyone: { label: 'Tenta marcar @everyone ou @here', fields: [] },
  caps: { label: 'Tem muita letra maiúscula', fields: [num('percent', 'A partir de (%)', 10, 100, 80), num('min', 'Com pelo menos (letras)', 1, 500, 15)] },
  emoji: { label: 'Tem muito emoji', fields: [num('min', 'A partir de', 1, 200, 12)] },
  lines: { label: 'Tem muitas linhas', fields: [num('min', 'A partir de', 2, 200, 15)] },
  length: { label: 'Tamanho do texto', fields: [{ key: 'mode', label: 'Quando', type: 'choice', def: 'min', choices: [['min', 'Tiver pelo menos'], ['max', 'Tiver no máximo']] }, num('n', 'Letras', 0, 4000, 500)] },
  zalgo: { label: 'Tem texto corrompido', fields: [num('min', 'A partir de (marcas)', 3, 200, 10)] },
  flood: { label: 'Manda mensagens rápido demais', fields: [num('count', 'Mensagens', 2, 50, 6), num('sec', 'Em', 1, 600, 6, 'sec')] },
  repeat: { label: 'Repete a mesma mensagem', fields: [num('count', 'Vezes', 2, 50, 3), num('sec', 'Em', 1, 3600, 60, 'sec')] },
  duplicate: { label: 'Repete o mesmo trecho dentro da mensagem', fields: [num('count', 'Vezes', 3, 100, 6)] },
  spoiler: { label: 'Tem spoilers demais', fields: [num('min', 'A partir de', 1, 50, 5)] },
  masked: { label: 'Tem link escondido atrás de um texto', fields: [] },
  stickers: { label: 'Tem figurinha', fields: [] },
  imageFlood: { label: 'Manda imagens rápido demais', fields: [num('count', 'Imagens', 2, 50, 5), num('sec', 'Em', 1, 600, 15, 'sec')] },
  linkFlood: { label: 'Manda links rápido demais (em qualquer canal)', fields: [num('count', 'Mensagens com link', 2, 50, 3), num('sec', 'Em', 1, 3600, 30, 'sec')] },
  mentionFlood: { label: 'Marca gente rápido demais', fields: [num('count', 'Marcações', 2, 100, 5), num('sec', 'Em', 1, 3600, 30, 'sec')] },
  stickerFlood: { label: 'Manda figurinhas rápido demais', fields: [num('count', 'Figurinhas', 2, 50, 3), num('sec', 'Em', 1, 3600, 60, 'sec')] },
  accountAge: { label: 'Conta criada há menos de', fields: [num('days', 'Tempo', 1, 3650, 7, 'day')] },
  memberAge: { label: 'Entrou no servidor há menos de', fields: [num('min', 'Tempo', 1, 525_600, 60, 'min')] },
  hours: { label: 'Dentro de um horário', fields: [num('from', 'Das (hora)', 0, 23, 22), num('to', 'Até (hora)', 0, 24, 6), { key: 'tz', label: 'Fuso', type: 'choice', def: 'America/Sao_Paulo', choices: [['America/Sao_Paulo', 'Brasília'], ['America/Manaus', 'Manaus'], ['America/Rio_Branco', 'Rio Branco'], ['America/Noronha', 'Noronha'], ['Europe/Lisbon', 'Lisboa'], ['UTC', 'UTC']] }] },
};
const ACTIONS = {
  delete: { label: 'Apagar a mensagem', fields: [] },
  reply: { label: 'Avisar no canal', fields: [{ key: 'text', label: 'Texto', type: 'text', max: 1500 }, num('sec', 'Apagar o aviso depois de (0 = fica)', 0, 3600, 8, 'sec')] },
  dm: { label: 'Mandar mensagem privada', fields: [{ key: 'text', label: 'Texto', type: 'text', max: 1500 }] },
  warn: { label: 'Dar warn', fields: [] },
  timeout: { label: 'Castigar', fields: [num('min', 'Por', 1, MAX_MIN, 10, 'min')] },
  kick: { label: 'Expulsar', fields: [] },
  ban: { label: 'Banir', fields: [] },
  addRole: { label: 'Dar um cargo', fields: [{ key: 'roleId', label: 'Cargo', type: 'role' }] },
  removeRole: { label: 'Tirar um cargo', fields: [{ key: 'roleId', label: 'Cargo', type: 'role' }] },
  log: { label: 'Registrar num canal', fields: [{ key: 'channelId', label: 'Canal', type: 'channel' }] },
};
const VARS = { user: 'marca a pessoa', username: 'nome', server: 'servidor', rule: 'nome da regra', times: 'quantas vezes quebrou', channel: 'canal' };
/** Pontos de partida: abrem no editor, nada é ligado sozinho. */
const TEMPLATES = [
  { name: 'Canal só de imagens', conds: [{ type: 'files', not: true, exts: ['png', 'jpg', 'jpeg', 'gif', 'webp'] }], channels: { mode: 'only', ids: [] }, steps: [{ at: 1, actions: [{ type: 'delete' }, { type: 'reply', text: '{user}, aqui só imagens.', sec: 6 }] }] },
  { name: 'Palavras proibidas', conds: [{ type: 'words', list: [], mode: 'word' }], steps: [{ at: 1, actions: [{ type: 'delete' }, { type: 'reply', text: '{user}, essa palavra não é permitida.', sec: 8 }] }, { at: 3, actions: [{ type: 'delete' }, { type: 'timeout', min: 30 }] }] },
  { name: 'Link só de sites permitidos', conds: [{ type: 'links', mode: 'except', domains: ['youtube.com', 'youtu.be', 'tenor.com'] }], steps: [{ at: 1, actions: [{ type: 'delete' }, { type: 'warn' }] }] },
  { name: 'Conta nova mandando link', match: 'all', conds: [{ type: 'accountAge', days: 7 }, { type: 'links', mode: 'any', domains: [] }], steps: [{ at: 1, actions: [{ type: 'delete' }, { type: 'reply', text: '{user}, contas novas ainda não podem mandar links.', sec: 8 }] }] },
  { name: 'Anti-divulgação', match: 'any', conds: [{ type: 'invites' }, { type: 'words', list: ['compr* seguidores', 'entr* no meu servidor'], mode: 'wild' }], steps: [{ at: 1, actions: [{ type: 'delete' }, { type: 'warn' }] }, { at: 2, actions: [{ type: 'delete' }, { type: 'timeout', min: 1440 }] }] },
  { name: 'Anti-flood', conds: [{ type: 'flood', count: 6, sec: 6 }], steps: [{ at: 1, actions: [{ type: 'delete' }, { type: 'timeout', min: 5 }] }] },
  { name: 'Silêncio de madrugada', conds: [{ type: 'hours', from: 0, to: 6, tz: 'America/Sao_Paulo' }], channels: { mode: 'only', ids: [] }, steps: [{ at: 1, actions: [{ type: 'delete' }] }] },
];

// ------------------------------------------------------------------ validação
const ctrl = (t) => String(t ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '');
function cleanField(f, raw, label) {
  if (f.type === 'int') {
    const n = raw === undefined ? f.def : Number(raw);
    if (!Number.isInteger(n) || n < f.min || n > f.max) throw new Error(`${label} (${f.label}): use um número entre ${f.min} e ${f.max}.`);
    return n;
  }
  if (f.type === 'choice') {
    const v = raw ?? f.def;
    if (!f.choices.some(([c]) => c === v)) throw new Error(`${label}: opção inválida.`);
    return v;
  }
  if (f.type === 'lines') return [...new Set((Array.isArray(raw) ? raw : []).map((x) => ctrl(x).trim().toLowerCase().slice(0, 80)).filter(Boolean))].slice(0, 300);
  if (f.type === 'text') { const t = ctrl(raw).trim().slice(0, f.max); if (!t) throw new Error(`${label}: escreva o texto.`); return t; }
  if (!SNOW.test(String(raw || ''))) throw new Error(`${label}: escolha ${f.type === 'role' ? 'um cargo' : 'um canal'}.`);
  return String(raw);
}
function cleanPart(catalog, raw) {
  if (!Object.hasOwn(catalog, raw?.type || '')) throw new Error('Opção desconhecida na regra.');
  const spec = catalog[raw.type];
  const out = { type: raw.type };
  for (const f of spec.fields) out[f.key] = cleanField(f, raw[f.key], spec.label);
  return out;
}
function scope(raw, what) {
  const mode = ['all', 'only', 'except'].includes(raw?.mode) ? raw.mode : 'all';
  const ids = mode === 'all' ? [] : [...new Set((Array.isArray(raw.ids) ? raw.ids : []).map(String))];
  if (ids.length > 100 || ids.some((i) => !SNOW.test(i))) throw new Error(`Lista de ${what} inválida.`);
  if (mode === 'only' && !ids.length) throw new Error(`Escolha pelo menos um item em "Só nestes ${what}".`);
  return { mode, ids };
}

function clean(guild, raw) {
  const name = ctrl(raw?.name).replace(/\s+/g, ' ').trim().slice(0, 60);
  if (!name) throw new Error('Dê um nome para a regra.');
  if (!Array.isArray(raw.conds) || !raw.conds.length) throw new Error('Escolha pelo menos uma condição.');
  if (raw.conds.length > 10) throw new Error('No máximo 10 condições por regra.');
  const conds = raw.conds.map((c) => {
    const out = cleanPart(CONDITIONS, c);
    if (c.not) out.not = true;
    if (out.type === 'words' && !out.list.length) throw new Error('Escreva pelo menos uma palavra.');
    if (out.type === 'words' && out.mode === 'wild') for (const w of out.list) if (w.replace(/[*\s]/g, '').length < 2) throw new Error(`O modelo "${w}" é curto demais.`);
    if (out.type === 'links') {
      out.domains = [...new Set(out.domains.map((d) => d.replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/[/?#].*$/, '')))];
      const bad = out.domains.find((d) => !DOMAIN.test(d));
      if (bad) throw new Error(`"${bad}" não é um site. Use, por exemplo, youtube.com.`);
      if (out.mode !== 'any' && !out.domains.length) throw new Error('Escreva pelo menos um site.');
    }
    if (out.type === 'files') out.exts = out.exts.map((e) => e.replace(/[^a-z0-9]/g, '')).filter(Boolean);
    if (out.type === 'hours' && out.from === out.to) throw new Error('O horário precisa ter começo e fim diferentes.');
    return out;
  });
  if (!Array.isArray(raw.steps) || !raw.steps.length || raw.steps.length > 8) throw new Error('A regra precisa ter de 1 a 8 etapas.');
  const steps = raw.steps.map((s) => {
    const at = Number(s?.at);
    if (!Number.isInteger(at) || at < 1 || at > 50) throw new Error('Cada etapa começa entre a 1ª e a 50ª vez.');
    if (!Array.isArray(s.actions) || !s.actions.length || s.actions.length > 8) throw new Error('Cada etapa precisa ter de 1 a 8 ações.');
    const actions = s.actions.map((a) => {
      const out = cleanPart(ACTIONS, a);
      if (out.type === 'addRole') { const why = roleProblem(guild, guild.roles.cache.get(out.roleId)); if (why) throw new Error(why); }
      if (out.type === 'removeRole' && !guild.roles.cache.has(out.roleId)) throw new Error('Cargo não encontrado.');
      if (out.type === 'log' && !guild.channels.cache.has(out.channelId)) throw new Error('Canal não encontrado.');
      return out;
    });
    if (actions.filter((a) => ['timeout', 'kick', 'ban', 'warn'].includes(a.type)).length > 1) throw new Error('Use só uma punição por etapa.');
    return { at, actions };
  }).sort((a, b) => a.at - b.at);
  if (new Set(steps.map((s) => s.at)).size !== steps.length) throw new Error('Duas etapas começam na mesma vez.');
  const windowMin = Number(raw.windowMin ?? 1440);
  if (!Number.isInteger(windowMin) || windowMin < 1 || windowMin > 525_600) throw new Error('O tempo para esquecer precisa ser entre 1 minuto e 365 dias.');
  return {
    name, on: raw.on !== false, dry: Boolean(raw.dry), match: raw.match === 'any' ? 'any' : 'all', conds, steps, windowMin,
    channels: scope(raw.channels, 'canais'), roles: scope(raw.roles, 'cargos'), edits: raw.edits !== false,
  };
}

// ------------------------------------------------------------------ guardar
const list = (guild) => (storage.getGuildState(guild.id).modRules ??= []);
const find = (guild, id) => list(guild).find((r) => r.id === id);
const save = (guild) => storage.saveGuildState(guild.id);

function create(guild, raw) {
  if (list(guild).length >= MAX_RULES) throw new Error(`No máximo ${MAX_RULES} regras por servidor.`);
  const st = storage.getGuildState(guild.id);
  const rule = { id: `g${(st.modRuleSeq = (st.modRuleSeq || 0) + 1)}`, ...clean(guild, raw) };
  list(guild).push(rule);
  save(guild);
  return rule;
}
function update(guild, id, raw) {
  const i = list(guild).findIndex((r) => r.id === id);
  if (i < 0) throw new Error('Regra não encontrada.');
  list(guild)[i] = { id, ...clean(guild, raw) };
  save(guild);
  return list(guild)[i];
}
function remove(guild, id) {
  const st = storage.getGuildState(guild.id);
  if (!find(guild, id)) throw new Error('Regra não encontrada.');
  st.modRules = list(guild).filter((r) => r.id !== id);
  if (st.modRuleHits) delete st.modRuleHits[id];
  save(guild);
}
/** A primeira regra que combinar vale: a ordem importa. */
function reorder(guild, ids) {
  const l = list(guild);
  if (!Array.isArray(ids) || ids.length !== l.length || new Set(ids).size !== l.length || ids.some((id) => !find(guild, id))) throw new Error('Ordem inválida.');
  storage.getGuildState(guild.id).modRules = ids.map((id) => find(guild, id));
  save(guild);
}
/** Volta uma regra para como era (desfazer). */
function put(guild, id, before) {
  const st = storage.getGuildState(guild.id);
  const l = list(guild);
  const i = l.findIndex((r) => r.id === id);
  if (!before) { st.modRules = l.filter((r) => r.id !== id); save(guild); return; }
  const rule = { id, ...clean(guild, before) };
  if (i >= 0) l[i] = rule; else if (l.length < MAX_RULES) l.push(rule); else throw new Error(`No máximo ${MAX_RULES} regras por servidor.`);
  save(guild);
}

// ------------------------------------------------------------------ conferir
const LINK_RE = /https?:\/\/([^\s/<>?#]+)/gi;
const EMOJI_RE = /<a?:\w+:\d+>|\p{Extended_Pictographic}/gu;
const ZALGO_RE = /[̀-ͯ҃-҉᪰-᫿᷀-᷿⃐-⃿︠-︯]/g;
const plain = (t) => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** Modelo com *: cada * vale qualquer texto. Busca em linha reta, sem regex, então não trava com texto malicioso. */
function wild(text, pattern) {
  let at = 0;
  for (const part of plain(pattern).split('*').filter(Boolean)) {
    const i = text.indexOf(part, at);
    if (i < 0) return false;
    at = i + part.length;
  }
  return true;
}

const recent = new Map(); // servidor:pessoa -> [{ at, id, channelId, form }]
let swept = 0;
function remember(message, now) {
  if (now - swept > 60_000) { swept = now; for (const [k, l] of recent) if (now - l[l.length - 1].at > 3_600_000) recent.delete(k); }
  const k = `${message.guild.id}:${message.author.id}`;
  const l = recent.get(k) || [];
  l.push({ at: now, id: message.id, channelId: message.channelId, imgs: [...(message.attachments?.values?.() || [])].filter((a) => /^image\//.test(a.contentType || '') || /\.(png|jpe?g|gif|webp)$/i.test(a.name || '')).length, links: /https?:\/\//i.test(message.content || '') ? 1 : 0, pings: message.mentions ? message.mentions.users.size + message.mentions.roles.size : 0, stick: message.stickers?.size || 0,
    form: plain(message.content).replace(/\s+/g, ' ').trim().slice(0, 200) });
  if (l.length > 60) l.shift();
  recent.set(k, l);
  return l;
}

const hourFormats = new Map();
function hourIn(tz, now) {
  if (!hourFormats.has(tz)) hourFormats.set(tz, new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hourCycle: 'h23', timeZone: tz }));
  return Number(hourFormats.get(tz).format(now));
}

const CHECK = {
  words: (c, x) => (c.mode === 'word' ? c.list.some((w) => x.wordMatches(w, x.text, x.norm)) : c.list.some((w) => (c.mode === 'wild' ? wild(x.plain, w) : x.plain.includes(plain(w))))),
  preset: (c, x) => x.preset.some((w) => x.wordMatches(w, x.text, x.norm)),
  links: (c, x) => {
    const listed = (h) => c.domains.some((d) => h === d || h.endsWith(`.${d}`));
    return x.hosts.some((h) => (c.mode === 'any' ? true : c.mode === 'except' ? !listed(h) : listed(h)));
  },
  invites: (c, x) => x.foreign.length > 0,
  files: (c, x) => x.files.some((n) => !c.exts.length || c.exts.includes(n.split('.').pop())),
  mentions: (c, x) => x.mentions >= c.min,
  everyone: (c, x) => /@(?:everyone|here)\b/.test(x.text),
  caps: (c, x) => x.letters.length >= c.min && !x.reaction && (x.letters.replace(/[^\p{Lu}]/gu, '').length / x.letters.length) * 100 >= c.percent,
  emoji: (c, x) => (x.text.match(EMOJI_RE) || []).length >= c.min,
  lines: (c, x) => x.text.split('\n').length >= c.min,
  length: (c, x) => (c.mode === 'min' ? x.text.length >= c.n : x.text.length <= c.n),
  zalgo: (c, x) => (x.text.match(ZALGO_RE) || []).length >= c.min,
  flood: (c, x) => x.history.filter((m) => x.now - m.at < c.sec * 1000).length >= c.count,
  repeat: (c, x) => { const f = x.history[x.history.length - 1]?.form; return Boolean(f) && x.history.filter((m) => m.form === f && x.now - m.at < c.sec * 1000).length >= c.count; },
  duplicate: (c, x) => { const w = x.plain.split(/\s+/).filter(Boolean); const n = {}; for (const k of w) n[k] = (n[k] || 0) + 1; return Math.max(0, ...Object.entries(n).filter(([k]) => k.length > 2).map(([, v]) => v)) >= c.count || (x.plain.length < 2000 && new RegExp(`(.{4,40}?)\\1{${c.count - 1},}`, 's').test(x.plain)); },
  spoiler: (c, x) => (x.text.match(/\|\|[^|]+\|\|/g) || []).length >= c.min,
  masked: (c, x) => /\[[^\]\n]{1,200}\]\(\s*<?https?:\/\/[^)\s]+>?/i.test(x.text),
  stickers: (c, x) => x.stickers > 0,
  ...Object.fromEntries([['imageFlood', 'imgs'], ['linkFlood', 'links'], ['mentionFlood', 'pings'], ['stickerFlood', 'stick']].map(([t, k]) => [t, (c, x) => { const last = x.history[x.history.length - 1]; return Boolean(last?.[k]) && x.history.filter((m) => x.now - m.at < c.sec * 1000).reduce((a, m) => a + (m[k] || 0), 0) >= c.count; }])),
  accountAge: (c, x) => x.now - x.created < c.days * 864e5,
  memberAge: (c, x) => x.joined > 0 && x.now - x.joined < c.min * 6e4,
  hours: (c, x) => { const h = hourIn(c.tz, x.now); return c.from < c.to ? h >= c.from && h < c.to : h >= c.from || h < c.to; },
};
/** `tools`: o que o automod já sabe fazer (texto normalizado, palavras). */
function facts(tools, f) {
  const text = f.text || '';
  return {
    text, plain: plain(text), norm: tools.normalize(text), wordMatches: tools.wordMatches, preset: tools.preset, reaction: tools.isReaction(text),
    hosts: [...text.matchAll(LINK_RE)].map((m) => m[1].toLowerCase().replace(/^www\./, '').replace(/:\d+$/, '')),
    letters: text.replace(/<[^>]+>|https?:\/\/\S+/g, '').replace(/[^\p{L}]/gu, ''), foreign: [], files: [], stickers: 0, mentions: 0, history: [], created: 0, joined: 0, now: Date.now(), ...f.extra,
  };
}
const holds = (c, x) => Boolean(CHECK[c.type]?.(c, x)) !== Boolean(c.not);
function matches(rule, x) { return rule.match === 'any' ? rule.conds.some((c) => holds(c, x)) : rule.conds.every((c) => holds(c, x)); }
const inScope = (s, has) => (s.mode === 'all' ? true : s.mode === 'only' ? s.ids.some(has) : !s.ids.some(has));

/** Condições que olham as mensagens anteriores, e quais delas fazem parte da rajada. */
const BURST = { flood: () => true, repeat: (m, last) => m.form === last?.form, imageFlood: (m) => m.imgs > 0, linkFlood: (m) => m.links > 0, mentionFlood: (m) => m.pings > 0, stickerFlood: (m) => m.stick > 0 };
const needs = (guild, type) => list(guild).some((r) => r.on && r.conds.some((c) => c.type === type));

/** Primeira regra que a mensagem quebra, ou null. As que estão em teste vêm em `dry`. */
function judge(message, tools, { edited = false, foreign = [], now = Date.now() } = {}) {
  const rules = list(message.guild);
  if (!rules.some((r) => r.on)) return { hit: null, dry: [] };
  const k = `${message.guild.id}:${message.author.id}`;
  const history = edited ? recent.get(k) || [] : remember(message, now);
  const x = facts(tools, { text: message.content, extra: {
    foreign: foreign || [], history, now, created: message.author.createdTimestamp || 0, joined: message.member.joinedTimestamp || 0,
    files: [...(message.attachments?.values?.() || [])].map((a) => String(a.name || '').toLowerCase()),
    stickers: message.stickers?.size || 0,
    mentions: message.mentions ? message.mentions.users.size + message.mentions.roles.size + (message.mentions.everyone ? 5 : 0) : 0,
  } });
  const dry = [];
  const ch = (id) => id === message.channelId || id === message.channel?.parentId || id === message.channel?.parent?.parentId;
  for (const r of rules) {
    if (!r.on || (edited && (!r.edits || r.conds.some((c) => BURST[c.type])))) continue;
    if (!inScope(r.channels, ch) || !inScope(r.roles, (id) => message.member.roles.cache.has(id)) || !matches(r, x)) continue;
    if (r.dry) { dry.push(r); continue; }
    // numa rajada, as mensagens que fizeram a regra valer saem juntas
    const c = r.conds.find((k2) => BURST[k2.type] && !k2.not);
    const burst = c ? history.filter((m) => now - m.at < c.sec * 1000 && BURST[c.type](m, history[history.length - 1])) : [];
    if (c) recent.delete(k);
    return { hit: { rule: r, burst }, dry };
  }
  return { hit: null, dry };
}

/** Conta a reincidência e devolve a etapa que vale agora. */
function count(guild, rule, userId, now = Date.now()) {
  const all = ((storage.getGuildState(guild.id).modRuleHits ??= {})[rule.id] ??= {});
  const cut = now - rule.windowMin * 6e4;
  const l = [...(all[userId] || []).filter((t) => t > cut), now].slice(-50);
  all[userId] = l;
  if (Object.keys(all).length > 2000) for (const [id, ts] of Object.entries(all)) if (!ts.some((t) => t > cut)) delete all[id];
  return { times: l.length, step: [...rule.steps].reverse().find((s) => s.at <= l.length) || null };
}

async function logDry(message, rule) {
  const mod = require('./config').getMod(storage.getGuildState(message.guild.id));
  const id = mod.logChannelId || mod.modLogChannelId;
  const ch = id && await message.guild.channels.fetch(id).catch(() => null);
  if (!ch?.isTextBased()) return;
  const e = ui.base('Regra em teste').setTitle(`${rule.name}: teria agido`).setDescription('Esta regra está em teste. Nada foi feito com a mensagem.')
    .addFields(...ui.row(ui.field('Membro', `<@${message.author.id}>`), ui.field('Canal', `<#${message.channelId}>`)), ui.field('Conteúdo', truncate(message.content || '*(sem texto)*', 800)));
  await ch.send({ embeds: [e], allowedMentions: { parse: [] } }).catch(() => {});
}

/** Executa as ações da etapa. `tools.hit` registra e devolve o número da ação; `tools.burst` apaga a rajada. */
async function apply(message, { rule, burst }, tools) {
  const { guild, member, author } = message;
  const { times, step } = count(guild, rule, author.id);
  if (!step) { storage.saveGuildState(guild.id); return false; } // ainda não chegou na primeira etapa
  const vars = M.varsOf(guild, author, { rule: rule.name, times, channel: `<#${message.channelId}>` });
  const has = (t) => step.actions.some((a) => a.type === t);
  const reason = `Regra: ${rule.name}${times > 1 ? ` (${times}ª vez)` : ''}`;
  if (has('delete')) { await message.delete().catch(() => {}); await tools.burst(message, burst); }
  const hitId = tools.hit(message, rule.name, rule.id);
  const punish = (kind, extra = {}) => C.punish(guild, { kind, member, user: author, modId: guild.client.user.id, reason, auto: true, hitId, ...extra }).catch(() => {});
  for (const a of step.actions) {
    if (a.type === 'reply') {
      const m = await message.channel.send({ content: truncate(M.fill(a.text, vars), 1900), allowedMentions: { users: [author.id] } }).catch(() => null);
      if (m && a.sec) setTimeout(() => m.delete().catch(() => {}), a.sec * 1000).unref?.();
    } else if (a.type === 'dm') await author.send?.({ content: truncate(M.fill(a.text, vars), 1900), allowedMentions: { parse: [] } }).catch(() => {});
    else if (a.type === 'warn') await punish('warn');
    else if (a.type === 'timeout' && member.moderatable) await punish('timeout', { durationMs: a.min * 6e4 });
    else if (a.type === 'kick' && member.kickable) await punish('kick');
    else if (a.type === 'ban' && member.bannable) await punish('ban');
    else if (a.type === 'addRole' && !roleProblem(guild, guild.roles.cache.get(a.roleId))) await member.roles.add(a.roleId, `${BOT_NAME}: ${reason}`).catch(() => {});
    else if (a.type === 'removeRole' && guild.roles.cache.has(a.roleId)) await member.roles.remove(a.roleId, `${BOT_NAME}: ${reason}`).catch(() => {});
    else if (a.type === 'log') {
      const ch = await guild.channels.fetch(a.channelId).catch(() => null);
      const e = ui.base('Regras').setTitle(rule.name).addFields(...ui.row(ui.field('Membro', `<@${author.id}>`), ui.field('Canal', `<#${message.channelId}>`), ui.field('Vez', `${times}ª`)), ui.field('Conteúdo', truncate(message.content || '*(sem texto)*', 1000)));
      if (ch?.isTextBased()) await ch.send({ embeds: [e], components: [C.mistakeRow(hitId)], allowedMentions: { parse: [] } }).catch(() => {});
    }
  }
  storage.saveGuildState(guild.id);
  return has('delete') || has('kick') || has('ban') || has('timeout') || has('warn');
}

/** "Foi engano" numa regra: a última vez deixa de contar. */
function forgive(guild, ruleId, userId) {
  const l = storage.getGuildState(guild.id).modRuleHits?.[ruleId]?.[userId];
  if (l?.length) l.pop();
}

/** Teste do editor: o que cada condição responde para um texto. */
function preview(guild, raw, text, tools, extra = {}) {
  const rule = clean(guild, { ...raw, name: raw?.name || 'teste', channels: null, roles: null });
  const x = facts(tools, { text: String(text || '').slice(0, 4000), extra: { history: [], created: 0, joined: 0, ...extra } });
  const live = new Set(['flood', 'repeat', 'accountAge', 'memberAge', 'files', 'invites', 'mentions']);
  return { match: matches(rule, x), conds: rule.conds.map((c) => ({ type: c.type, ok: holds(c, x), live: live.has(c.type) })) };
}

const catalog = () => ({
  conditions: CONDITIONS, actions: ACTIONS, vars: VARS, templates: TEMPLATES, max: MAX_RULES,
});

module.exports = { list, find, create, update, remove, reorder, put, judge, apply, logDry, needs, forgive, preview, catalog, clean, wild, recent, MAX_RULES };
