'use strict';

/** Estatísticas da equipe: quem moderou, o quê e quando (a partir dos casos guardados). */
const C = require('./cases');

const DAY = 86_400_000;
const PERIODS = [7, 30, 90];

function staffStats(state, days, now = Date.now()) {
  const d = PERIODS.includes(Number(days)) ? Number(days) : 30;
  const since = now - d * DAY;
  const all = C.cases(state);
  const recent = all.filter((c) => c.at >= since);
  const accepted = new Map(); // caso -> recurso aceito
  for (const a of state.modAppeals || []) if (a.status === 'accepted') accepted.set(a.caseId, a);

  const byMod = new Map();
  const perDay = Array.from({ length: d }, (_, i) => ({ day: now - (d - 1 - i) * DAY, manual: 0, auto: 0 }));
  let auto = 0;
  for (const c of recent) {
    const slot = perDay[d - 1 - Math.floor((now - c.at) / DAY)];
    if (c.auto) { auto++; if (slot) slot.auto++; continue; }
    if (slot) slot.manual++;
    if (!byMod.has(c.modId)) byMod.set(c.modId, { id: c.modId, total: 0, types: {}, lastAt: 0, overturned: 0 });
    const m = byMod.get(c.modId);
    m.total++;
    m.types[c.type] = (m.types[c.type] || 0) + 1;
    m.lastAt = Math.max(m.lastAt, c.at);
    if (accepted.has(c.id)) m.overturned++;
  }
  return {
    days: d,
    manual: recent.length - auto,
    auto,
    perDay,
    // o histórico guarda os casos mais recentes; se encheu dentro do período, o total é parcial
    partial: all.length >= 3000 && (all.at(-1)?.at || 0) > since,
    staff: [...byMod.values()].sort((a, b) => b.total - a.total),
  };
}

module.exports = { staffStats, PERIODS };
