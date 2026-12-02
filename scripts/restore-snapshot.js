'use strict';

/**
 * Volta uma cópia de segurança dos dados do bot. Rode SÓ com o bot desligado: ligado, ele sobrescreve o que for restaurado.
 *   npm run snapshot                          lista as cópias
 *   npm run snapshot -- <id>                  mostra o que a cópia tem
 *   npm run snapshot -- <id> --restaurar      restaura (antes, salva uma cópia do estado atual)
 * Usa DATABASE_URL do .env; sem ela, a pasta data/.
 */
const storage = require('../src/storage');
const snapshots = require('../src/snapshots');

(async () => {
  console.log(`Usando ${await storage.init()}`);
  const [id, flag] = process.argv.slice(2);
  if (!id) {
    const all = await snapshots.list();
    if (!all.length) console.log('Nenhuma cópia ainda.');
    for (const s of all) console.log(`${s.id}  ${new Date(s.createdAt).toLocaleString('pt-BR')}  ${Math.ceil(s.size / 1024)} KB`);
    return;
  }
  const { createdAt, states } = await snapshots.open(id);
  const g = states.__global__ || {};
  console.log(`Cópia de ${new Date(createdAt).toLocaleString('pt-BR')}: ${Object.keys(states).length} registro(s), ${(g.orders || []).length} venda(s), ${(g.keys || []).length} key(s), ${Object.keys(g.userLicenses || {}).length + Object.keys(g.modLicenses || {}).length} assinatura(s).`);
  if (flag !== '--restaurar') return console.log('Nada foi mudado. Para restaurar, desligue o bot e acrescente --restaurar.');
  const safety = await snapshots.create();
  console.log(`Estado atual salvo em ${safety.id}.`);
  await storage.importStates(states);
  console.log('Restaurado. Ligue o bot de novo.');
})().catch((e) => {
  console.error(`Falhou: ${e.message}`);
  process.exitCode = 1;
}).finally(() => storage.close().catch(() => {}));
