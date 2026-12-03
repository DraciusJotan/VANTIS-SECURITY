'use strict';

/** Carrega as funções na ordem em que elas agem. */
const K = require('./core');
for (const m of ['logs', 'entry', 'cleanup', 'staff', 'tickets', 'panels', 'texts', 'community', 'stats', 'social']) require(`./${m}`);
module.exports = K;
