'use strict';

/**
 * Motor das funções do Mod. Cada função é um arquivo que descreve suas opções, sua lista de itens, seus comandos
 * e o que faz quando algo acontece no servidor. O Hub desenha a página a partir desta descrição.
 * Tudo nasce desligado. Configuração: registro "feat-<servidor>"; dados que crescem: "fdat-<servidor>".
 */
const { MessageFlags } = require('discord.js');
const storage = require('../../storage');
const licensing = require('../../licensing');
const M = require('../../messages');
const { errMsg } = require('../../util');
const { getMod } = require('../config');
const { roleProblem } = require('../invites');

const SNOW = /^\d{17,20}$/;
const EPH = { flags: MessageFlags.Ephemeral };
const ALL = new Map();
const GROUPS = [['moderacao', 'Moderação'], ['utilidades', 'Utilidades'], ['comunidade', 'Comunidade'], ['redes', 'Redes sociais'], ['servidor', 'Servidor']];

function add(...defs) { for (const d of defs) { for (const k of ['fields']) d[k] ??= []; ALL.set(d.id, d); } }
const get = (id) => ALL.get(id) || null;
const all = () => [...ALL.values()];

// ------------------------------------------------------------------ campos (atalhos para escrever as funções)
const f = {
  bool: (key, label, def = false, o = {}) => ({ key, label, type: 'bool', def, ...o }),
  int: (key, label, min, max, def, o = {}) => ({ key, label, type: 'int', min, max, def, ...o }),
  text: (key, label, max, o = {}) => ({ key, label, type: 'text', max, def: '', ...o }),
  area: (key, label, max, o = {}) => ({ key, label, type: 'area', max, def: '', ...o }),
  choice: (key, label, choices, o = {}) => ({ key, label, type: 'choice', choices, def: choices[0][0], ...o }),
  multi: (key, label, choices, o = {}) => ({ key, label, type: 'multi', choices, def: [], ...o }),
  lines: (key, label, max, o = {}) => ({ key, label, type: 'lines', max, def: [], ...o }),
  channel: (key, label, o = {}) => ({ key, label, type: 'channel', kind: 'text', def: null, ...o }),
  channels: (key, label, o = {}) => ({ key, label, type: 'channels', kind: 'text', def: [], ...o }),
  role: (key, label, o = {}) => ({ key, label, type: 'role', def: null, ...o }),
  roles: (key, label, o = {}) => ({ key, label, type: 'roles', def: [], ...o }),
  body: (key, label, vars, o = {}) => ({ key, label, type: 'body', vars, def: null, ...o }),
  color: (key, label, o = {}) => ({ key, label, type: 'color', def: null, ...o }),
  emoji: (key, label, o = {}) => ({ key, label, type: 'emoji', max: 80, def: '', ...o }),
  date: (key, label, o = {}) => ({ key, label, type: 'date', def: null, ...o }),
  list: (key, label, max, fields, o = {}) => ({ key, label, type: 'list', max, fields, def: [], ...o }),
  /** Recado só para leitura dentro do formulário. */
  note: (label, o = {}) => ({ key: `n${label.length}`, label, type: 'note', ...o }),
};

const ctrl = (t) => String(t ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '');
const shown = (fd, o) => !fd.show || (fd.show.is ? fd.show.is.includes(o[fd.show.key]) : fd.show.not ? !fd.show.not.includes(o[fd.show.key]) : Boolean(o[fd.show.key]));
const EMOJI_OK = (e) => /^<a?:\w{2,32}:\d{17,20}>$/.test(e) || (/\p{Extended_Pictographic}|\p{Regional_Indicator}|[0-9#*]️?⃣/u.test(e) && e.length <= 24);

function cleanField(guild, fd, raw, out) {
  const need = fd.required && shown(fd, out);
  const miss = () => { if (need) throw new Error(`Preencha "${fd.label}".`); };
  const ids = (v) => {
    const l = [...new Set((Array.isArray(v) ? v : []).map(String))];
    if (l.length > (fd.max || 100) || l.some((x) => !SNOW.test(x))) throw new Error(`"${fd.label}": lista inválida.`);
    if (!l.length) miss();
    return l;
  };
  switch (fd.type) {
    case 'bool': return Boolean(raw ?? fd.def);
    case 'int': {
      const n = raw === undefined || raw === null || raw === '' ? fd.def : Number(raw);
      if (!Number.isFinite(n) || (!fd.float && !Number.isInteger(n)) || n < fd.min || n > fd.max) throw new Error(`"${fd.label}": use um número entre ${fd.min} e ${fd.max}.`);
      return n;
    }
    case 'text': case 'area': {
      let v = ctrl(raw ?? fd.def); if (fd.type === 'text') v = v.replace(/\s+/g, ' '); v = v.trim();
      if (v.length > fd.max) throw new Error(`"${fd.label}": no máximo ${fd.max} letras.`);
      if (!v) miss();
      if (v && fd.url && !/^https:\/\/[^\s]+$/.test(v)) throw new Error(`"${fd.label}": use um link que começa com https://`);
      return v;
    }
    case 'choice': { const v = raw ?? fd.def; if (!fd.choices.some(([c]) => c === v)) throw new Error(`"${fd.label}": opção inválida.`); return v; }
    case 'multi': return [...new Set((Array.isArray(raw) ? raw : fd.def))].filter((v) => fd.choices.some(([c]) => c === v));
    case 'lines': {
      const l = [...new Set((Array.isArray(raw) ? raw : fd.def).map((x) => ctrl(x).trim().slice(0, fd.each || 100)).filter(Boolean))];
      if (l.length > fd.max) throw new Error(`"${fd.label}": no máximo ${fd.max}.`);
      if (!l.length) miss();
      return l;
    }
    case 'channel': {
      if (!raw) { miss(); return null; }
      if (!SNOW.test(raw)) throw new Error(`"${fd.label}": canal inválido.`);
      if (!guild.channels.cache.has(String(raw))) { if (need) throw new Error(`"${fd.label}": este canal não existe mais.`); return null; }
      return String(raw);
    }
    case 'role': {
      if (!raw) { miss(); return null; }
      const r = guild.roles.cache.get(String(raw));
      if (!r) { if (need) throw new Error(`"${fd.label}": este cargo não existe mais.`); return null; }
      if (fd.give) { const why = roleProblem(guild, r); if (why) throw new Error(why); }
      return String(raw);
    }
    case 'channels': return ids(raw ?? fd.def);
    case 'roles': { const l = ids(raw ?? fd.def); if (fd.give) for (const id of l) { const why = roleProblem(guild, guild.roles.cache.get(id)); if (why) throw new Error(why); } return l; }
    case 'body': { if (!raw || !Object.values(raw).some((v) => (typeof v === 'string' ? v.trim() : v))) { miss(); return null; } return M.cleanBody(raw); }
    case 'color': { if (!raw) return null; if (!/^#[0-9a-f]{6}$/i.test(raw)) throw new Error(`"${fd.label}": cor inválida.`); return raw.toLowerCase(); }
    case 'emoji': { const v = ctrl(raw).trim(); if (!v) { miss(); return ''; } if (!EMOJI_OK(v)) throw new Error(`"${fd.label}": use um emoji normal ou no formato <:nome:id>.`); return v; }
    case 'date': { if (!raw) { miss(); return null; } const t = typeof raw === 'number' ? raw : Date.parse(raw); if (!Number.isFinite(t)) throw new Error(`"${fd.label}": data inválida.`); return t; }
    case 'list': {
      const l = Array.isArray(raw) ? raw : fd.def;
      if (l.length > fd.max) throw new Error(`"${fd.label}": no máximo ${fd.max}.`);
      if (fd.min && l.length < fd.min) throw new Error(`"${fd.label}": pelo menos ${fd.min}.`);
      return l.map((x) => cleanFields(guild, fd.fields, x));
    }
    default: return undefined;
  }
}
function cleanFields(guild, fields, raw) {
  const out = {};
  for (const fd of fields) { if (fd.type === 'note') continue; const v = cleanField(guild, fd, raw?.[fd.key], out); out[fd.key] = v; }
  return out;
}
const defaults = (fields) => Object.fromEntries(fields.filter((x) => x.type !== 'note').map((x) => [x.key, structuredClone(x.def ?? null)]));

// ------------------------------------------------------------------ guardar
const confId = (guild) => `feat-${guild.id}`;
const dataId = (guild) => `fdat-${guild.id}`;
const conf = (guild) => (storage.getGuildState(confId(guild)).features ??= {});
const saveConf = (guild) => storage.saveGuildState(confId(guild));
const saveData = (guild) => storage.saveGuildState(dataId(guild));
/** Dados que a função guarda sozinha (níveis, sorteios abertos…). */
const data = (guild, id, init = () => ({})) => { const d = (storage.getGuildState(dataId(guild)).data ??= {}); return (d[id] ??= init()); };
const raw = (guild, id) => { const c = conf(guild); return (c[id] ??= { on: false, cfg: {}, items: [] }); };

/** Tudo que a função precisa saber do servidor. */
function ctx(guild, id) {
  const def = get(id);
  const r = conf(guild)[id] || { on: false, cfg: {}, items: [] };
  return { guild, id, on: Boolean(r.on), cfg: { ...defaults(def.fields), ...r.cfg }, items: (r.items || []).map((i) => (i.on === undefined ? { ...i, on: true } : i)), data: (init) => data(guild, id, init), save: () => saveData(guild) };
}
const paused = (guild) => !licensing.isActive(guild, 'mod') || !getMod(storage.getGuildState(guild.id)).enabled;
const active = (guild, id) => Boolean(conf(guild)[id]?.on) && !paused(guild);

const snap = (guild, id) => { const r = structuredClone(raw(guild, id)); return JSON.stringify(r).length > 60_000 ? undefined : { on: r.on, cfg: r.cfg, items: r.items }; };
let onCommands = () => {};
const setOnCommands = (fn) => { onCommands = fn; };
const refresh = (guild) => onCommands(guild);
const changed = (guild, def, what, user, before) => {
  saveConf(guild);
  if (user) require('../history').record(guild, user, `${def.name}: ${what}`, before === undefined ? null : { feat: { id: def.id, before } });
  if (def.commands) onCommands(guild);
};

async function setOn(guild, id, on, user) {
  const def = must(id);
  const before = snap(guild, id);
  const r = raw(guild, id);
  if (Boolean(r.on) === Boolean(on)) return;
  if (on) {
    const c = { ...defaults(def.fields), ...r.cfg };
    for (const fd of def.fields) if (fd.required && shown(fd, c) && (c[fd.key] === null || c[fd.key] === '' || (Array.isArray(c[fd.key]) && !c[fd.key].length))) throw new Error(`Antes de ligar, preencha "${fd.label}".`);
  }
  r.on = Boolean(on);
  changed(guild, def, on ? 'ligou' : 'desligou', user, before);
  await def.toggled?.(ctx(guild, id), r.on);
}
async function setCfg(guild, id, values, user) {
  const def = must(id);
  const before = snap(guild, id);
  const r = raw(guild, id);
  const cfg = cleanFields(guild, def.fields.map((x) => (r.on ? x : { ...x, required: false })), { ...r.cfg, ...values });
  def.check?.(guild, cfg);
  r.cfg = cfg;
  changed(guild, def, 'mudou as opções', user, before);
  await def.saved?.(ctx(guild, id));
}
function must(id) { const d = get(id); if (!d) throw new Error('Função não encontrada.'); return d; }
function mustItem(guild, id, itemId) { const it = raw(guild, id).items.find((x) => x.id === itemId); if (!it) throw new Error('Item não encontrado.'); return it; }

async function saveItem(guild, id, itemId, values, user) {
  const def = must(id);
  if (!def.list) throw new Error('Esta função não tem itens.');
  const r = raw(guild, id);
  const before = snap(guild, id);
  const old = itemId ? mustItem(guild, id, itemId) : null;
  if (!old && r.items.length >= def.list.max) throw new Error(`No máximo ${def.list.max}.`);
  const clean = cleanFields(guild, def.list.fields, values);
  def.list.check?.(guild, clean, old, r.items.filter((x) => x !== old));
  let item;
  if (old) { for (const k of Object.keys(clean)) old[k] = clean[k]; old.on = values.on !== false; item = old; }
  else { item = { id: `${id.slice(0, 3)}${(r.seq = (r.seq || 0) + 1)}`, on: values.on !== false, ...clean }; r.items.push(item); }
  changed(guild, def, `${old ? 'mudou' : 'criou'} ${titleOf(def, item)}`, user, before);
  await def.list.saved?.(ctx(guild, id), item, old ? 'update' : 'create');
  return item;
}
async function removeItem(guild, id, itemId, user) {
  const def = must(id);
  const before = snap(guild, id);
  const it = mustItem(guild, id, itemId);
  await def.list.removed?.(ctx(guild, id), it);
  const r = raw(guild, id);
  r.items = r.items.filter((x) => x.id !== itemId);
  changed(guild, def, `apagou ${titleOf(def, it)}`, user, before);
}
async function toggleItem(guild, id, itemId, on, user) {
  const def = must(id); const before = snap(guild, id); const it = mustItem(guild, id, itemId);
  it.on = Boolean(on);
  changed(guild, def, `${on ? 'ligou' : 'desligou'} ${titleOf(def, it)}`, user, before);
  await def.list.saved?.(ctx(guild, id), it, 'toggle');
}
const titleOf = (def, it) => (def.list.title ? def.list.title(it) : it.name) || 'um item';
async function itemAction(guild, id, itemId, action, user, body) {
  const def = must(id);
  const a = (def.list?.actions || []).find((x) => x.id === action);
  if (!a) throw new Error('Ação não encontrada.');
  if (!active(guild, id)) throw new Error('Ligue a função antes.');
  return a.run(ctx(guild, id), mustItem(guild, id, itemId), user, body);
}
async function featAction(guild, id, action, user, body) {
  const a = (must(id).actions || []).find((x) => x.id === action);
  if (!a) throw new Error('Ação não encontrada.');
  if (!a.always && !active(guild, id)) throw new Error('Ligue a função antes.');
  return a.run(ctx(guild, id), user, body);
}
/** Muda algo num item (ex.: guardar onde ele foi publicado), sem passar pelo histórico. */
function patchItem(guild, id, itemId, values) { const it = raw(guild, id).items.find((x) => x.id === itemId); if (it) { Object.assign(it, values); saveConf(guild); } }
function putRaw(guild, id, before) { const def = must(id); const r = raw(guild, id); r.on = before.on; r.cfg = before.cfg; r.items = before.items; changed(guild, def, 'voltou', null); }

// ------------------------------------------------------------------ cópia da configuração
function exportAll(guild) { return Object.fromEntries(Object.entries(conf(guild)).filter(([id]) => get(id) && !get(id).noExport).map(([id, r]) => [id, structuredClone({ on: r.on, cfg: r.cfg, items: r.items })])); }
/** O que vem de fora entra desligado; o que aponta para canal ou cargo que não existe aqui é descartado. */
function importAll(guild, file) {
  let n = 0; let skipped = 0;
  for (const [id, src] of Object.entries(file || {})) {
    const def = get(id);
    if (!def || def.noExport || !src || typeof src !== 'object') continue;
    const r = raw(guild, id);
    try { const c = cleanFields(guild, def.fields.map((x) => ({ ...x, required: false })), src.cfg); if (Object.keys(c).length) { r.cfg = c; } n++; } catch { skipped++; }
    const plain = (x, c) => JSON.stringify(Object.keys(c).sort().map((k) => [k, x[k]])); // item igual não entra de novo
    for (const it of Array.isArray(src.items) ? [...src.items] : []) {
      if (!def.list || r.items.length >= def.list.max) { skipped++; continue; }
      try { const c = cleanFields(guild, def.list.fields, it); if (r.items.some((x) => plain(x, c) === plain(c, c))) continue; def.list.check?.(guild, c, null, r.items); r.items.push({ id: `${id.slice(0, 3)}${(r.seq = (r.seq || 0) + 1)}`, ...c, on: false }); } catch { skipped++; }
    }
    r.on = false;
    if (def.commands) onCommands(guild);
  }
  saveConf(guild);
  return { n, skipped };
}

// ------------------------------------------------------------------ acontecimentos
const failed = new Map();
async function run(def, name, fn) {
  try { return await fn(); } catch (e) {
    const k = `${def.id}:${name}`; // o mesmo erro não enche o registro
    if (Date.now() - (failed.get(k) || 0) > 60_000) { failed.set(k, Date.now()); console.error(`[${def.id}] ${name}:`, errMsg(e)); }
    return null;
  }
}
/** Avisa as funções ligadas. Uma que falha não atrapalha as outras. Devolve true se alguma pediu para parar. */
async function emit(event, guild, ...args) {
  if (!guild) return false;
  const c = storage.getGuildState(confId(guild)).features;
  if (!c || paused(guild)) return false;
  for (const def of ALL.values()) {
    if (!def.on?.[event] || !c[def.id]?.on) continue;
    if ((await run(def, event, () => def.on[event](ctx(guild, def.id), ...args))) === true) return true;
  }
  return false;
}
const ticking = new Set();
async function tick(guild, now = Date.now()) {
  if (ticking.has(guild.id) || paused(guild)) return;
  ticking.add(guild.id);
  try { for (const def of ALL.values()) if (def.tick && conf(guild)[def.id]?.on) await run(def, 'tick', () => def.tick(ctx(guild, def.id), now)); } finally { ticking.delete(guild.id); }
}
/** Botões, menus e formulários: "vm|função|…". */
async function component(i) {
  const [p, id, ...rest] = String(i.customId || '').split('|');
  if (p !== 'vm') return false;
  const def = get(id);
  if (!def?.component || !i.guild) return true;
  if (!active(i.guild, id)) { await i.reply({ content: 'Esta função está desligada neste servidor.', ...EPH }).catch(() => {}); return true; }
  try { await def.component(ctx(i.guild, id), i, rest); } catch (e) { await say(i, `Não deu certo: ${errMsg(e)}`); }
  return true;
}
const say = (i, content, extra = {}) => { const p = { content, allowedMentions: { parse: [] }, ...extra }; return (i.deferred || i.replied ? i.editReply(p) : i.reply({ ...p, ...EPH })).catch(() => {}); };

// ------------------------------------------------------------------ comandos
const allCommands = () => all().flatMap((d) => (d.commands ? d.commands() : []));
const commandOwner = (name) => all().find((d) => d.commandNames?.includes(name)) || null;
/** Só os comandos das funções ligadas aparecem no servidor. */
const commandsFor = (guild) => all().filter((d) => d.commands && (d.always || conf(guild)[d.id]?.on)).flatMap((d) => d.commands());
/** O comando está liberado para esta pessoa neste canal? Devolve o motivo se não. */
function commandBlocked(guild, name, member, channel) {
  const it = (conf(guild).comandos?.items || []).find((x) => x.command === name);
  if (!it || member.id === guild.ownerId) return null;
  if (it.on === false) return 'Este comando foi desligado neste servidor.';
  const has = (l) => l.some((r) => member.roles.cache.has(r));
  const here = (l) => l.some((c) => c === channel?.id || c === channel?.parentId);
  if (it.denyRoles?.length && has(it.denyRoles)) return 'Seu cargo não pode usar este comando.';
  if (it.roles?.length && !has(it.roles)) return 'Seu cargo não pode usar este comando.';
  if (it.denyChannels?.length && here(it.denyChannels)) return 'Este comando não funciona neste canal.';
  if (it.channels?.length && !here(it.channels)) return 'Este comando não funciona neste canal.';
  return null;
}
const commandOff = (guild, name) => (conf(guild).comandos?.items || []).some((x) => x.command === name && x.on === false);

// ------------------------------------------------------------------ utilidades das funções
async function send(guild, channelId, payload) {
  const ch = channelId && (await guild.channels.fetch(channelId).catch(() => null));
  if (!ch?.isTextBased?.()) return null;
  return ch.send({ allowedMentions: { parse: [] }, ...payload }).catch(() => null);
}
const channelOf = async (guild, id) => (id ? guild.channels.fetch(id).catch(() => null) : null);
const isStaff = (member) => Boolean(member?.permissions?.has?.('ManageGuild'));
const hasAny = (member, ids) => Boolean(ids?.some((r) => member.roles.cache.has(r)));
/** `allow` vazio = todos; `deny` ganha. */
const allowed = (member, channel, o) => {
  const chans = [channel?.id, channel?.parentId, channel?.parent?.parentId];
  if (o.denyRoles?.length && hasAny(member, o.denyRoles)) return false;
  if (o.roles?.length && !hasAny(member, o.roles)) return false;
  if (o.denyChannels?.length && o.denyChannels.some((c) => chans.includes(c))) return false;
  if (o.channels?.length && !o.channels.some((c) => chans.includes(c))) return false;
  return true;
};
async function giveRole(member, roleId, on = true, why = 'VANTIS') {
  const role = member.guild.roles.cache.get(roleId);
  if (!role || roleProblem(member.guild, role)) return false;
  if (on === member.roles.cache.has(roleId)) return true;
  return (on ? member.roles.add(roleId, why) : member.roles.remove(roleId, why)).then(() => true, () => false);
}
const SCOPE = [f.roles('roles', 'Só estes cargos (vazio = todos)'), f.roles('denyRoles', 'Menos estes cargos'), f.channels('channels', 'Só nestes canais (vazio = todos)'), f.channels('denyChannels', 'Menos nestes canais')];

// ------------------------------------------------------------------ para o Hub
function view(guild) {
  return {
    groups: GROUPS,
    features: all().map((d) => {
      const r = conf(guild)[d.id] || {};
      return {
        id: d.id, group: d.group, name: d.name, desc: d.desc, icon: d.icon || 'modules', always: Boolean(d.always), on: Boolean(r.on || d.always), fields: d.fields, cfg: { ...defaults(d.fields), ...r.cfg }, help: d.help || '', tabs: d.tabs || null,
        commands: d.commandNames || [], actions: (d.actions || []).map(({ run: _r, ...a }) => a), panel: Boolean(d.panel),
        list: d.list ? { name: d.list.name, plural: d.list.plural, fem: Boolean(d.list.fem), max: d.list.max, fields: d.list.fields, templates: d.list.templates || [], actions: (d.list.actions || []).map(({ run: _r, ...a }) => a), noToggle: Boolean(d.list.noToggle) } : null,
        items: (r.items || []).map((it) => ({ ...it, _title: d.list ? titleOf(d, it) : '', _sub: d.list?.sub ? d.list.sub(it, guild) : '', _state: d.list?.state ? d.list.state(it, guild) : '' })),
      };
    }),
  };
}
async function panel(guild, id, query) { const d = must(id); return d.panel ? d.panel(ctx(guild, id), query) : {}; }

module.exports = { add, get, all, f, SCOPE, ctx, data, saveData, saveConf, conf, raw, patchItem, putRaw, setOn, setCfg, saveItem, removeItem, toggleItem, itemAction, featAction, exportAll, importAll, emit, tick, component, say, EPH, allCommands, commandOwner, commandsFor, commandBlocked, commandOff, setOnCommands, refresh, send, channelOf, isStaff, hasAny, allowed, giveRole, active, paused, view, panel, cleanFields, EMOJI_OK };
