'use strict';

/**
 * Outros bots do servidor que costumam fazer a mesma coisa que uma função do Mod.
 * Não dá para saber o que cada bot tem ligado: é só um aviso, nunca um bloqueio.
 */
const F = {
  tickets: ['tickets'], niveis: ['niveis'], sorteios: ['sorteios'], numeros: ['estatisticas'],
  geral: ['niveis', 'cargos', 'autocargos', 'proprios', 'welcomeEnabled', 'automodEnabled'],
  cargos: ['cargos', 'autocargos'], chegada: ['welcomeEnabled'], automod: ['automodEnabled'],
};
const KNOWN = [
  [/^ticket ?tool|^tickets?( bot| v2)?$|^helper\.gg/i, F.tickets],
  [/^(mee6|dyno|carl-?bot|probot|sapphire|yagpdb)/i, F.geral],
  [/^(loritta|arcane|amari|tatsu|lurkr)/i, F.niveis],
  [/^giveaway ?(bot|boat)/i, F.sorteios],
  [/^(reaction roles|zira)\b/i, F.cargos],
  [/^(server ?stats|statbot)/i, F.numeros],
  [/^welcomer|^welcome bot/i, F.chegada],
];

/** { função: ['Nome do bot', …] } */
function list(guild) {
  const out = {};
  for (const m of guild.members.cache.values()) {
    if (!m.user?.bot || m.id === guild.client?.user?.id) continue;
    const name = m.user.username || '';
    const keys = new Set(KNOWN.filter(([re]) => re.test(name)).flatMap(([, k]) => k));
    for (const k of keys) (out[k] ??= []).push(name);
  }
  return out;
}

module.exports = { list };
