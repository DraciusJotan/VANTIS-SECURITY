'use strict';

/**
 * Copiar a configuração de um servidor para outro.
 * Canais e cargos são encontrados pelo nome. Whitelist, acessos e backups nunca são copiados.
 */
const storage = require('./storage');
const actions = require('./actions');
const history = require('./mod/history');
const conf = require('./mod/config');
const rules = require('./mod/rules');
const replies = require('./mod/replies');

const NEVER = new Set(['enabled', 'maxBackups']); // só o Owner muda estes, um por um
const fold = (s) => String(s).toLowerCase().trim();

/** id de lá → id daqui, quando existe um só com o mesmo nome e tipo. */
function mapIds(from, to) {
  const map = new Map();
  const pair = (a, b, kind) => {
    const by = new Map();
    for (const x of b) { const k = kind(x); by.set(k, by.has(k) ? null : x.id); }
    const seen = new Map();
    for (const x of a) seen.set(kind(x), (seen.get(kind(x)) || 0) + 1);
    for (const x of a) { const id = by.get(kind(x)); if (id && seen.get(kind(x)) === 1) map.set(x.id, id); }
  };
  pair([...from.channels.cache.values()], [...to.channels.cache.values()], (c) => `${c.type}:${fold(c.name)}`);
  const roles = (g) => [...g.roles.cache.values()].filter((r) => r.id !== g.id && !r.managed);
  pair(roles(from), roles(to), (r) => fold(r.name));
  map.set(from.id, to.id);
  return map;
}
function swap(value, map) {
  if (typeof value === 'string') return value.replace(/\d{17,20}/g, (id) => map.get(id) || id);
  if (Array.isArray(value)) return value.map((x) => swap(x, map));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, swap(v, map)]));
  return value;
}

function security(from, to, user, map) {
  const src = storage.getGuildState(from.id).config;
  const values = {};
  let lost = 0;
  for (const spec of actions.ALL_SPECS) {
    if (NEVER.has(spec.key)) continue;
    let v = src[spec.key];
    if (spec.type === 'channel' || spec.type === 'role') {
      if (!v) continue; // lá não tem: o daqui fica
      if (!map.has(v)) { lost++; continue; }
      v = map.get(v);
    }
    values[spec.key] = v;
  }
  const before = { ...storage.getGuildState(to.id).config };
  const { changes, errors } = actions.applyConfig(to, values, user.id);
  if (errors.length) throw new Error(errors.join('\n'));
  return { changed: changes.length, lost, before: Object.fromEntries(changes.map((c) => [c.spec.key, before[c.spec.key]])) };
}

/** Faz a cópia e guarda como estava, para desfazer. */
function run(from, to, user, parts) {
  if (from.id === to.id) throw new Error('Escolha outro servidor.');
  if (!parts.security && !parts.mod) throw new Error('Escolha o que copiar.');
  const map = mapIds(from, to);
  const st = storage.getGuildState(to.id);
  const K = require('./mod/feat');
  const snap = { at: Date.now(), from: from.name, by: user.id };
  const out = { notes: [], lost: 0 };
  if (parts.mod) {
    snap.mod = structuredClone({ mod: conf.getMod(st), rules: rules.list(to), replies: replies.list(to), messages: st.messages || {}, style: st.style || {}, features: K.conf(to) });
    const r = history.importAll(to, user, swap(structuredClone(history.exportAll(from)), map));
    out.notes.push(`Mod: ${[`${r.changed} opção(ões)`, ...r.notes].join(', ')}`);
    const theirs = conf.getMod(storage.getGuildState(from.id));
    out.lost += r.off + r.skipped + conf.ALL_SPECS().filter((x) => /^(channel|role)s?$/.test(x.type)).reduce((n, x) => n + [theirs[x.key] || []].flat().filter((id) => !map.has(id)).length, 0);
  }
  if (parts.security) {
    const r = security(from, to, user, map);
    snap.security = r.before;
    out.notes.push(`Security: ${r.changed} opção(ões)`);
    out.lost += r.lost;
  }
  st.copyUndo = snap;
  storage.saveGuildState(to.id);
  return out;
}

function undo(guild, user) {
  const st = storage.getGuildState(guild.id);
  const s = st.copyUndo;
  if (!s) throw new Error('Nenhuma cópia para desfazer.');
  if (s.security) { const r = actions.applyConfig(guild, s.security, user.id); if (r.errors.length) throw new Error(r.errors.join('\n')); }
  if (s.mod) {
    const K = require('./mod/feat');
    st.mod = s.mod.mod;
    st.modRules = s.mod.rules;
    st.modReplies = s.mod.replies;
    st.messages = s.mod.messages;
    st.style = s.mod.style;
    const c = K.conf(guild);
    for (const k of Object.keys(c)) delete c[k];
    Object.assign(c, s.mod.features);
    K.saveConf(guild);
    K.refresh(guild);
    history.record(guild, user, `Desfez a cópia de ${s.from}`);
  }
  delete st.copyUndo;
  storage.saveGuildState(guild.id);
}
const last = (guild) => { const s = storage.getGuildState(guild.id).copyUndo; return s ? { at: s.at, from: s.from } : null; };

module.exports = { run, undo, last, mapIds };
