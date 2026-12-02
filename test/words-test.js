'use strict';
// Palavras proibidas: comuns, emojis, outros alfabetos, números e símbolos.
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');
const assert = require('node:assert');
process.env.VANTIS_BOT_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'vbot-words-')); delete process.env.DATABASE_URL;
const { wordMatches, wordRegex, normalize, PRESET } = require('../src/mod/automod');

const cases = [
  // emoji
  ['🖕', ['🖕', 'toma 🖕🖕', 'a🖕b', '🖕🏽', '🖕🏿 oi'], ['oi, tudo bem?', 'bom dia', '', '123', '👍', 'ok!! ...']],
  ['🖕🏽', ['🖕🏽'], ['🖕', '🖕🏿']],
  ['❤️', ['❤', '❤️'], ['💔', 'amor']],
  ['👨', ['👨', 'oi 👨🏽'], ['👨‍👩‍👧', '👩']],
  ['👨‍👩‍👧', ['👨‍👩‍👧'], ['👨', '👩 👧']],
  ['🇧🇷', ['vai 🇧🇷'], ['🇵🇹', '🇧🇪']],
  ['<:feio:123456789012345678>', ['<:feio:123456789012345678>', '<a:outro:123456789012345678>'], ['feio', '<:feio:999999999999999999>']],
  ['🖕 sai', ['🖕 sai'], ['sai', '🖕']],
  // outros alfabetos
  ['сука', ['ты сука', 'СУКА!'], ['сукаблят', 'oi, tudo bem?', 'барсука']],
  ['馬鹿', ['お前は馬鹿だ'], ['馬', 'oi, tudo']],
  ['يلا', ['يلا'], ['oi, a']],
  // números e símbolos
  ['123', ['123', 'é 123!', 'a123b'], ['1234', '0123', '1 2 3', 'ie', 'oi, tudo']],
  ['$$$', ['ganhe $$$ já'], ['sss', 's', 'isso']],
  ['???', ['o quê???'], ['o quê??']],
  // nada
  ['   ', [], ['', 'oi', ', ,']], ['', [], ['oi']],
  // comuns: igual a antes
  ['puta', ['puta', 'P.U.T.A', 'puuuta', 'p u t a', 'put@'], ['computador', 'disputa', 'reputação']],
  ['caça', ['caca', 'CAÇA'], ['cacau']],
  ['foda-se', ['foda-se', 'foda se', 'fodase'], ['foda']],
  ['c4', ['c4', 'ca'], ['casa']],
];
for (const [w, yes, no] of cases) {
  for (const t of yes) assert.equal(wordMatches(w, t), true, `"${w}" devia pegar "${t}"`);
  for (const t of no) assert.equal(wordMatches(w, t), false, `"${w}" não devia pegar "${t}"`);
}
// a lista pronta e as palavras comuns decidem exatamente como antes
const texts = ['bom dia', 'seu babaca', 'v.a.d.i.a', 'computador novo', 'que merda!!', 'nigga', 'shiiit', 'oi, tudo bem?', '🖕', 'f0da-se', 'pau no cu', 'viadooo', 'piranha é peixe'];
for (const w of PRESET) for (const t of texts) assert.equal(wordMatches(w, t), wordRegex(w).test(normalize(t)), `${w} / ${t}`);
console.log('PALAVRAS OK: emojis, outros alfabetos e números sem falso positivo');
