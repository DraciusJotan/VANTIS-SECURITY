'use strict';

/** Limites pelo tamanho do servidor. Servidor grande recebe mais gente por minuto sem ser ataque. */
const { DEFAULT_CONFIG } = require('./config');

const TABLE = [
  [100_000, { joinLimit: 100, newAccountLimit: 30, banKickLimit: 12, raidSpamUsers: 10 }],
  [25_000, { joinLimit: 60, newAccountLimit: 18, banKickLimit: 10, raidSpamUsers: 8 }],
  [5_000, { joinLimit: 30, newAccountLimit: 10, banKickLimit: 8, raidSpamUsers: 6 }],
  [1_000, { joinLimit: 18, newAccountLimit: 7, banKickLimit: 6, raidSpamUsers: 5 }],
];

/** Só o que ainda está no padrão e pode subir. Escolha do dono nunca muda. */
function suggest(guild, config) {
  const row = TABLE.find(([n]) => (guild.memberCount || 0) >= n)?.[1] || {};
  return Object.fromEntries(Object.entries(row).filter(([k, v]) => config[k] === DEFAULT_CONFIG[k] && v > DEFAULT_CONFIG[k]));
}

module.exports = { suggest };
