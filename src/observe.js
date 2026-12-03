'use strict';

/** Modo de observação: por alguns dias o VANTIS só avisa o que teria feito. Acaba sozinho. */
const { getGuildState, saveGuildState } = require('./storage');

const DAYS = [3, 7];
const DAY = 86_400_000;

const until = (guild) => { const t = getGuildState(guild.id).observeUntil; return t && t > Date.now() ? t : null; };
const active = (guild) => until(guild) !== null;

function start(guild, days) {
  if (!DAYS.includes(days)) throw new Error('Escolha 3 ou 7 dias.');
  getGuildState(guild.id).observeUntil = Date.now() + days * DAY;
  saveGuildState(guild.id);
}
function stop(guild) {
  const state = getGuildState(guild.id);
  if (!state.observeUntil) return false;
  delete state.observeUntil;
  saveGuildState(guild.id);
  return true;
}
/** O prazo acabou? Limpa e devolve true uma única vez. */
function ended(guild) {
  const t = getGuildState(guild.id).observeUntil;
  return Boolean(t && t <= Date.now() && stop(guild));
}

module.exports = { DAYS, until, active, start, stop, ended };
