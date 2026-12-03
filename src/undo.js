'use strict';

/**
 * Desfazer um alerta que foi engano. Cada incidente guarda o que dá para devolver (incident.undo).
 * Mensagens apagadas, canais apagados e expulsões não voltam por aqui.
 */
const { getGuildState, saveGuildState } = require('./storage');
const { BOT_NAME, errMsg } = require('./util');

const why = (by) => `${BOT_NAME}: engano desfeito por ${by}`;
const memberOf = (guild, id) => guild.members.fetch(id).catch(() => null);

const DO = {
  async roles(guild, x, by) {
    const m = await memberOf(guild, x.userId);
    if (!m) throw new Error('a pessoa saiu do servidor');
    const roles = x.roleIds.map((id) => guild.roles.cache.get(id)).filter((r) => r && !m.roles.cache.has(r.id));
    const ok = roles.filter((r) => r.editable);
    if (ok.length) await m.roles.add(ok, why(by));
    if (ok.length < roles.length) throw new Error('um dos cargos está acima do meu');
    return 'Cargos devolvidos';
  },
  async timeout(guild, x, by) {
    const m = await memberOf(guild, x.userId);
    if (!m) throw new Error('a pessoa saiu do servidor');
    const cur = m.communicationDisabledUntilTimestamp || 0;
    if (cur <= Date.now()) return 'O castigo já tinha acabado';
    if (cur > x.until + 60_000) return 'Há um castigo mais novo, dado por outra pessoa. Ele foi mantido';
    await m.timeout(null, why(by));
    return 'Castigo retirado';
  },
  async unban(guild, x, by) {
    const left = [];
    let n = 0;
    for (const id of x.userIds) {
      const ban = await guild.bans.fetch(id).catch(() => null);
      if (!ban || !String(ban.reason || '').startsWith(BOT_NAME)) continue; // já saiu do banimento, ou o banimento é de outra pessoa
      try { await guild.bans.remove(id, why(by)); n++; } catch { left.push(id); }
    }
    x.userIds = left;
    if (left.length) throw new Error(`${left.length} pessoa(s) continuam banidas`);
    return `${n} banimento(s) retirado(s)`;
  },
  async perm(guild, x, by) {
    const role = guild.roles.cache.get(x.roleId);
    if (!role) throw new Error('o cargo não existe mais');
    await role.setPermissions(role.permissions.bitfield | BigInt(x.bits), why(by));
    return `Permissões devolvidas ao cargo ${role.name}`;
  },
  async guild(guild, x, by) {
    await guild.edit({ ...x.data, reason: why(by) });
    return 'Mudança do servidor refeita';
  },
  async lock(guild, x, by) {
    const ld = getGuildState(guild.id).lockdown;
    if (!ld?.active || ld.since !== x.since) return 'O modo de emergência já tinha sido encerrado';
    const r = await require('./lockdown').deactivate(guild, { byId: by });
    if (r.busy) throw new Error('o bloqueio ainda está sendo feito, tente de novo em instantes');
    return 'Modo de emergência encerrado';
  },
  async restore(guild) {
    return require('./autorestore').cancel(guild) ? 'Restauração automática cancelada' : 'Nenhuma restauração estava na fila';
  },
};

/** Desfaz. `forget` tira a pessoa da lista de atacantes. O que falhar continua disponível para tentar de novo. */
const busy = new Set();
async function run(guild, incidentId, by, forget) {
  const incident = getGuildState(guild.id).incidents.find((i) => i.id === incidentId);
  if (!incident) throw new Error('Este alerta é antigo demais.');
  if (!incident.undo?.length) throw new Error(incident.undoneAt ? 'Este alerta já foi desfeito.' : 'Neste alerta não há nada para desfazer.');
  const key = `${guild.id}:${incidentId}`;
  if (busy.has(key)) throw new Error('Já estou desfazendo este alerta.');
  busy.add(key);
  const done = [];
  const failed = [];
  try {
    if (incident.executorId) forget?.(guild, incident.executorId);
    const left = [];
    // a restauração para primeiro, para não passar por cima do que for devolvido
    for (const x of [...incident.undo].sort((a, b) => Number(b.k === 'restore') - Number(a.k === 'restore'))) {
      try { done.push(await DO[x.k](guild, x, by)); } catch (e) { left.push(x); failed.push(errMsg(e)); }
    }
    incident.undo = left;
    if (!left.length) { incident.undoneAt = Date.now(); incident.undoneBy = by; }
    saveGuildState(guild.id);
    require('./incidents').addIncident(guild, { type: 'undone', severity: 'low', summary: `<@${by}> disse que o alerta ${incidentId} foi engano.`, executorId: by, actions: [...done, ...failed.map((f) => `Falha: ${f}`)] });
  } finally { busy.delete(key); }
  return { done, failed };
}

module.exports = { run };
