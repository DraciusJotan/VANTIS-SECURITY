'use strict';

/** Histórico de mudanças do Mod (quem mudou o quê), com desfazer, e cópia da configuração em arquivo. */
const storage = require('../storage');
const M = require('../messages');
const conf = require('./config');
const rules = require('./rules');
const replies = require('./replies');

const MAX = 80;
const list = (guild) => (storage.getGuildState(guild.id).modHistory ??= []);

/** `undo`: { mod: { opção: valor antigo } } ou { rule: { id, before } }. */
function record(guild, user, what, undo = null) {
  const st = storage.getGuildState(guild.id);
  st.modHistory = [{ id: (st.modHistorySeq = (st.modHistorySeq || 0) + 1), at: Date.now(), byId: user.id, by: user.username, what, undo }, ...list(guild)].slice(0, MAX);
  storage.saveGuildState(guild.id);
}

/** Roda uma mudança na configuração e registra o que havia antes. */
function change(guild, user, run) {
  const state = storage.getGuildState(guild.id);
  const before = JSON.parse(JSON.stringify(conf.getMod(state)));
  const changed = run();
  if (changed.length) {
    const label = (k) => (k === 'enabled' ? 'Moderação' : conf.labelOf(k));
    record(guild, user, changed.length === 1 ? label(changed[0]) : `${changed.slice(0, 3).map(label).join(', ')}${changed.length > 3 ? ` e mais ${changed.length - 3}` : ''}`,
      { mod: Object.fromEntries(changed.map((k) => [k, before[k]])) });
  }
  return changed;
}

function undo(guild, user, id) {
  const h = list(guild).find((x) => x.id === Number(id));
  if (!h) throw new Error('Mudança não encontrada.');
  if (!h.undo || h.undone) throw new Error('Esta mudança não pode ser desfeita.');
  if (h.undo.feat) {
    const K = require('./feat');
    const { id: fid, before } = h.undo.feat;
    const now = structuredClone(K.raw(guild, fid));
    K.putRaw(guild, fid, structuredClone(before));
    record(guild, user, `Desfez: ${h.what}`, { feat: { id: fid, before: { on: now.on, cfg: now.cfg, items: now.items } } });
  } else if (h.undo.rule) {
    const now = rules.find(guild, h.undo.rule.id);
    const snap = now ? JSON.parse(JSON.stringify(now)) : null;
    rules.put(guild, h.undo.rule.id, h.undo.rule.before);
    record(guild, user, `Desfez: ${h.what}`, { rule: { id: h.undo.rule.id, before: snap } });
  } else {
    const state = storage.getGuildState(guild.id);
    const before = JSON.parse(JSON.stringify(conf.getMod(state)));
    const changed = conf.updateMod(state, h.undo.mod, { exact: true });
    record(guild, user, `Desfez: ${h.what}`, { mod: Object.fromEntries(changed.map((k) => [k, before[k]])) });
  }
  h.undone = true;
  storage.saveGuildState(guild.id);
}

// ------------------------------------------------------------------ cópia da configuração
function exportAll(guild) {
  const state = storage.getGuildState(guild.id);
  const mod = conf.getMod(state);
  const keys = new Set([...conf.ALL_SPECS().map((s) => s.key), 'enabled']);
  return {
    vantis: 1, guild: guild.name, at: new Date().toISOString(),
    mod: Object.fromEntries(Object.entries(mod).filter(([k]) => keys.has(k))),
    rules: rules.list(guild), replies: replies.list(guild), messages: state.messages || {}, style: state.style || {}, features: require('./feat').exportAll(guild),
  };
}

/** Importa um arquivo. Canais e cargos de outro servidor são ignorados; o que dependia deles entra desligado. */
function importAll(guild, user, file) {
  if (file?.vantis !== 1 || typeof file.mod !== 'object' || !file.mod) throw new Error('Este arquivo não é uma configuração do VANTIS.');
  const notes = [];
  const chan = (id) => guild.channels.cache.has(String(id));
  const role = (id) => guild.roles.cache.has(String(id));
  const specs = new Map(conf.ALL_SPECS().map((s) => [s.key, s]));
  const values = {};
  for (const [k, v] of Object.entries(file.mod)) {
    const s = specs.get(k);
    if (!s) continue;
    if (s.type === 'channel' && v && !chan(v)) continue;
    if (s.type === 'role' && v && !role(v)) continue;
    values[k] = s.type === 'channels' ? (v || []).filter(chan) : s.type === 'roles' ? (v || []).filter(role) : v;
  }
  // tudo é conferido antes de mudar qualquer coisa
  const fit = (s) => {
    const ok = s?.mode && s.mode !== 'all' ? (s.ids || []).filter((id) => chan(id) || role(id)) : [];
    return { lost: Boolean(s?.mode && s.mode !== 'all' && ok.length !== (s.ids || []).length), value: s?.mode === 'only' && !ok.length ? { mode: 'all', ids: [] } : { mode: s?.mode || 'all', ids: ok } };
  };
  const newRules = []; let off = 0; let skipped = 0;
  for (const r of Array.isArray(file.rules) ? file.rules.slice(0, rules.MAX_RULES) : []) {
    const c = fit(r.channels); const g = fit(r.roles);
    const lost = c.lost || g.lost;
    try { newRules.push(rules.clean(guild, { ...r, channels: c.value, roles: g.value, on: lost ? false : r.on })); if (lost) off++; } catch { skipped++; }
  }
  const newReplies = [];
  for (const r of Array.isArray(file.replies) ? file.replies.slice(0, replies.MAX) : []) {
    const c = (r.channelIds || []).filter(chan); const g = (r.roleIds || []).filter(role);
    const lost = c.length !== (r.channelIds || []).length || g.length !== (r.roleIds || []).length;
    try { newReplies.push(replies.clean({ ...r, channelIds: c, roleIds: g, on: lost ? false : r.on })); if (lost) off++; } catch { skipped++; }
  }
  const state = storage.getGuildState(guild.id);
  conf.updateMod({ mod: JSON.parse(JSON.stringify(conf.getMod(state))) }, values, { exact: true });
  const changed = change(guild, user, () => conf.updateMod(state, values, { exact: true }));
  for (const r of newRules) { if (rules.list(guild).length < rules.MAX_RULES) rules.create(guild, r); else skipped++; }
  for (const r of newReplies) { if (replies.list(guild).length < replies.MAX) replies.create(guild, r); else skipped++; }
  let msgs = 0;
  for (const [id, body] of Object.entries(file.messages || {})) { try { M.set(guild, id, body); msgs++; } catch { skipped++; } }
  try { if (file.style && Object.keys(file.style).length) M.setStyle(guild, file.style); } catch { skipped++; }
  if (newRules.length) notes.push(`${newRules.length} regra(s)`);
  if (newReplies.length) notes.push(`${newReplies.length} resposta(s)`);
  if (file.features) { const r = require('./feat').importAll(guild, file.features); skipped += r.skipped; if (r.n) notes.push(`${r.n} função(ões), todas desligadas`); }
  if (msgs) notes.push(`${msgs} mensagem(ns)`);
  record(guild, user, 'Importou um arquivo de configuração');
  return { changed: changed.length, notes, off, skipped };
}

const view = (guild) => list(guild).map(({ undo: u, ...h }) => ({ ...h, can: Boolean(u) && !h.undone }));

module.exports = { record, change, undo, view, exportAll, importAll };
