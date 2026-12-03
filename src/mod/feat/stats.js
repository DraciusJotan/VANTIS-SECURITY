'use strict';

/** Estatísticas do servidor: só contagens por dia, nunca o conteúdo das mensagens. */
const K = require('./core');
const C = require('../cases');
const storage = require('../../storage');

const { f } = K;
const KEEP = 180;
const day = (t = Date.now()) => new Date(t - 3 * 36e5).toISOString().slice(0, 10); // dia de Brasília
const store = (ctx) => ctx.data(() => ({ days: {}, today: null }));
function slot(ctx) {
  const d = store(ctx); const k = day();
  if (d.today?.k !== k) d.today = { k, who: {} }; // quem falou hoje (só para contar pessoas)
  return (d.days[k] ??= { msgs: 0, joins: 0, leaves: 0, members: ctx.guild.memberCount, chat: 0, cmds: {}, ch: {}, voice: 0 });
}
// a gravação é juntada: no máximo uma por minuto por servidor
const dirty = new Map();
const touch = (ctx) => { if (!dirty.has(ctx.guild.id)) dirty.set(ctx.guild.id, setTimeout(() => { dirty.delete(ctx.guild.id); ctx.save(); }, 60_000).unref?.()); };
const count = (o, k, max = 60) => { if (o[k] === undefined && Object.keys(o).length >= max) return; o[k] = (o[k] || 0) + 1; };

function report(ctx, query = {}) {
  const span = [1, 7, 30, 90].includes(Number(query.days)) ? Number(query.days) : 7;
  const d = store(ctx); const now = Date.now(); const st = storage.getGuildState(ctx.guild.id);
  const keys = (from) => Array.from({ length: span }, (_, n) => day(now - (from + span - 1 - n) * 864e5));
  const range = (ks) => {
    const set = new Set(ks); const mod = {}; const rules = {}; const mods = {}; const cases = {}; const hits = {};
    for (const c of C.cases(st)) { const k = day(c.at); if (!set.has(k)) continue; cases[k] = (cases[k] || 0) + 1; const n = C.TYPES[c.type]?.label || c.type; mod[n] = (mod[n] || 0) + 1; if (!c.auto) mods[c.modId] = (mods[c.modId] || 0) + 1; }
    for (const h of st.modHits || []) { const k = day(h.at); if (!set.has(k)) continue; hits[k] = (hits[k] || 0) + 1; rules[h.rule] = (rules[h.rule] || 0) + 1; }
    const rows = ks.map((k) => { const x = d.days[k] || {}; return { k, msgs: x.msgs || 0, joins: x.joins || 0, leaves: x.leaves || 0, members: x.members || null, chat: x.chat || 0, voice: x.voice || 0, cmds: Object.values(x.cmds || {}).reduce((a, b) => a + b, 0), mod: cases[k] || 0, auto: hits[k] || 0 }; });
    const sum = (f2) => rows.reduce((a, r) => a + r[f2], 0); const merge = (f2) => { const o = {}; for (const k of ks) for (const [n, v] of Object.entries(d.days[k]?.[f2] || {})) o[n] = (o[n] || 0) + v; return o; };
    const top = (o) => Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, 8);
    return { rows, totals: { msgs: sum('msgs'), joins: sum('joins'), leaves: sum('leaves'), net: sum('joins') - sum('leaves'), chat: Math.round(sum('chat') / span), auto: sum('auto'), mod: sum('mod'), cmds: sum('cmds') }, top: { rules: top(rules), mods: top(mods), cmds: top(merge('cmds')), channels: top(merge('ch')), types: top(mod) } };
  };
  const cur = range(keys(0)); const prev = range(keys(span));
  const named = (l, get) => l.map(([id, n]) => [get(id) || id, n]);
  cur.top.mods = named(cur.top.mods, (id) => ctx.guild.client.users.cache.get(id)?.username); cur.top.channels = named(cur.top.channels, (id) => { const c = ctx.guild.channels.cache.get(id); return c ? `#${c.name}` : 'canal apagado'; });
  return { span, members: ctx.guild.memberCount, ...cur, prev: prev.totals };
}
K.add({
  id: 'estatisticas', group: 'servidor', name: 'Estatísticas', desc: 'Membros, mensagens, moderação e comandos em gráficos, com arquivo para baixar.', icon: 'pulse', panel: true, page: true,
  help: 'Conta a partir de quando você liga. Guarda só números por dia, nunca o texto das mensagens.',
  fields: [f.channels('ignored', 'Canais que não contam', { kind: 'any' })],
  on: {
    message(ctx, m) {
      if (ctx.cfg.ignored.some((c) => [m.channelId, m.channel?.parentId].includes(c))) return;
      const s = slot(ctx); s.msgs++; count(s.ch, m.channelId, 200); const { who } = store(ctx).today; if (!who[m.author.id]) { who[m.author.id] = 1; s.chat++; } touch(ctx);
    },
    memberAdd(ctx) { const s = slot(ctx); s.joins++; s.members = ctx.guild.memberCount; touch(ctx); },
    memberRemove(ctx) { const s = slot(ctx); s.leaves++; s.members = ctx.guild.memberCount; touch(ctx); },
    voice(ctx, b, a) { if (!b.channelId && a.channelId) { slot(ctx).voice++; touch(ctx); } },
    command(ctx, i) { count(slot(ctx).cmds, i.commandName); touch(ctx); },
  },
  async tick(ctx) { const d = store(ctx); const k = day(); if (d.days[k]) return; slot(ctx); const ks = Object.keys(d.days).sort(); while (ks.length > KEEP) delete d.days[ks.shift()]; ctx.save(); },
  panel: report,
});

module.exports = { report, day };
