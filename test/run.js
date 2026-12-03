'use strict';
// Roda todas as suítes de teste, uma por vez (cada uma usa uma pasta de dados temporária).
const { spawnSync } = require('node:child_process');
const path = require('node:path');
const suites = ['smoke', 'raid', 'owner-test', 'pay-e2e', 'acct-e2e', 'mod-e2e', 'persist-test', 'recover-test', 'stuck-order-test', 'refund-test', 'access-test', 'refund-request-test', 'price-test', 'notice-test', 'edit-test', 'words-test', 'tempban-test', 'ai-queue-test', 'features-test', 'pings-test', 'smart-test', 'custom-test', 'invites-test', 'rules-test', 'feat-test', 'client-test', 'member-test'];
let failed = 0;
for (const s of suites) {
  const r = spawnSync(process.execPath, [path.join(__dirname, `${s}.js`)], { encoding: 'utf8', env: { ...process.env, DATABASE_URL: '', MP_ACCESS_TOKEN: '', OPENAI_API_KEY: '' } });
  const last = (r.stdout || '').trim().split('\n').pop();
  if (r.status === 0) console.log(`ok    ${s}  ${last}`);
  else { failed++; console.log(`FALHOU ${s}\n${(r.stdout || '').slice(-1500)}\n${(r.stderr || '').slice(-1500)}`); }
}
console.log(failed ? `\n${failed} suíte(s) falharam` : '\nTodas as suítes passaram');
process.exit(failed ? 1 : 0);
