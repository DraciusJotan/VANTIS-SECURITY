'use strict';

const { EmbedBuilder } = require('discord.js');
const { BOT_NAME, truncate } = require('./util');

/**
 * Padrão visual de todas as mensagens do bot: um único embed vermelho, sem emojis,
 * organizado só com recursos de texto do Discord (títulos, negrito, citações, código e subtexto).
 */
const RED = 0xc02a38;
let botIcon = null;

function setBotUser(user) {
  botIcon = user.displayAvatarURL({ size: 128 });
}

/** O parâmetro de cor é ignorado de propósito: todas as mensagens usam o mesmo vermelho. */
function base() {
  return new EmbedBuilder()
    .setColor(RED)
    .setAuthor({ name: BOT_NAME, iconURL: botIcon || undefined })
    .setFooter({ text: 'VANTIS SECURITY  ·  proteção do servidor', iconURL: botIcon || undefined })
    .setTimestamp();
}

const FAIL_RE = /^(falha|não consegui|nenhuma|para recriar|o bot já|responsável não)/i;

/** Linhas de ação com uma etiqueta de texto: `FEITO` para o que deu certo, `ATENÇÃO` para falhas. */
function actionLines(actions) {
  return actions.map((a) => (FAIL_RE.test(a) ? `\`ATENÇÃO\`  ${a}` : `\`FEITO\`  ${a}`)).join('\n');
}

const bullets = (items) => items.map((i) => `› ${i}`).join('\n');
const steps = (items) => items.map((i, n) => `\`${String(n + 1).padStart(2, '0')}\`  ${i}`).join('\n');

function field(name, value, inline = false) {
  return { name: truncate(name, 256), value: truncate(value || '—', 1024), inline };
}

/** Título em caixa alta com uma "tag" de contexto, ex.: [ OK ] Backup criado */
function titled(tag, title, description) {
  return base()
    .setTitle(truncate(`${title}`, 256))
    .setDescription(truncate(`-# ${tag}\n${description || ''}`, 4096));
}

const success = (title, description) => titled('CONCLUÍDO', title, description);
const info = (title, description) => titled('INFORMAÇÃO', title, description);
const warn = (title, description) => titled('ATENÇÃO', title, description);

function error(title, description, hint) {
  const e = titled('ERRO', title, description);
  if (hint) e.addFields(field('Como resolver', `> ${hint}`));
  return e;
}

module.exports = { RED, setBotUser, base, actionLines, bullets, steps, field, success, info, warn, error };
