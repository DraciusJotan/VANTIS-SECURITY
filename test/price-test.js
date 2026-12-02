'use strict';
// Correção (uma vez) do preço anual que saía mais caro que dois semestrais.
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');
const assert = require('node:assert');
process.env.VANTIS_BOT_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'vbot-price-')); delete process.env.DATABASE_URL;
const src = (m) => require(path.join(__dirname, '..', 'src', m));
const storage = src('storage'), L = src('licensing'), S = src('store');

(async () => {
  await storage.init();
  const g = storage.getGuildState('__global__');
  const live = () => ({ // preços da loja no ar em 02/12/2026
    v: 2, modLaunched: true,
    prices: { monthly: 'R$ 29,90', semiannual: 'R$ 99,90', annual: 'R$ 249,90' },
    extraPrices: { monthly: 'R$ 9,90', semiannual: 'R$ 34,90', annual: 'R$ 64,90' },
    modPrices: { monthly: 'R$ 29,90', semiannual: 'R$ 99,90', annual: 'R$ 249,90' },
    modExtraPrices: { monthly: 'R$ 9,90', semiannual: 'R$ 34,90', annual: 'R$ 64,90' },
    comboPrices: { monthly: 'R$ 54,90', semiannual: 'R$ 159,90', annual: 'R$ 309,90' },
  });
  g.settings = live();
  assert.equal(L.settings().prices.annual, 'R$ 179,90');
  assert.equal(L.settings().modPrices.annual, 'R$ 179,90');
  const before = live();
  for (const k of ['extraPrices', 'modExtraPrices', 'comboPrices']) assert.deepEqual(L.settings()[k], before[k]); // o resto fica igual
  assert.equal(L.settings().prices.monthly, 'R$ 29,90');

  // a tabela toda faz sentido: plano maior custa menos por dia, e o combo custa menos que separado
  const plans = Object.fromEntries(S.plans().map((p) => [p.id, p]));
  const perDay = (id) => plans[id].amount / plans[id].days;
  for (const pre of ['', 'mod_', 'combo_', 'extra_', 'mod_extra_']) {
    assert.ok(perDay(`${pre}semiannual`) < perDay(`${pre}monthly`), pre);
    assert.ok(perDay(`${pre}annual`) < perDay(`${pre}semiannual`), pre);
  }
  for (const t of ['monthly', 'semiannual', 'annual']) assert.ok(plans[`combo_${t}`].amount < plans[t].amount + plans[`mod_${t}`].amount, t);

  // roda uma vez só: se o dono voltar o preço, é respeitado
  L.updateSettings({ prices: { annual: 'R$ 249,90' } });
  assert.equal(L.settings().prices.annual, 'R$ 249,90');
  // preço que o dono já tinha mudado não é mexido
  g.settings = { ...live(), prices: { monthly: 'R$ 29,90', semiannual: 'R$ 99,90', annual: 'R$ 199,00' } };
  assert.equal(L.settings().prices.annual, 'R$ 199,00');
  await storage.flush();
  console.log('PREÇOS OK: anual corrigido uma vez e tabela coerente');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
