'use strict';

// Verificação offline (sem token): carrega todos os módulos e valida a definição
// dos comandos de barra contra as regras do Discord.
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');

process.env.VANTIS_BOT_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'vantis-bot-check-'));

for (const m of ['util', 'config', 'storage', 'incidents', 'lockdown', 'antiraid', 'backup', 'commands']) {
  require(path.join(__dirname, '..', 'src', m));
}

const { buildCommands } = require('../src/commands');
const cmds = buildCommands().map((c) => c.toJSON());
let total = 0;
for (const cmd of cmds) {
  const walk = (opts, prefix) => {
    for (const o of opts || []) {
      if (o.type === 1 || o.type === 2) {
        if ((o.options || []).length > 25) throw new Error(`${prefix} ${o.name}: mais de 25 opções`);
        total++;
        walk(o.options, `${prefix} ${o.name}`);
      }
    }
  };
  walk(cmd.options, `/${cmd.name}`);
  console.log(`/${cmd.name}: ${JSON.stringify(cmd).length} bytes`);
}
console.log(`OK — ${cmds.length} comandos, ${total} subcomandos/grupos válidos.`);
fs.rmSync(process.env.VANTIS_BOT_DATA_DIR, { recursive: true, force: true });
