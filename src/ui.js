'use strict';

const { EmbedBuilder } = require('discord.js');
const { BOT_NAME, COLORS, truncate } = require('./util');

/**
 * Padrão visual de todas as mensagens do bot:
 * autor = nome do bot, cor por tipo de mensagem, rodapé fixo e horário.
 */
let botIcon = null;

function setBotUser(user) {
  botIcon = user.displayAvatarURL({ size: 128 });
}

function base(color = COLORS.brand) {
  return new EmbedBuilder()
    .setColor(color)
    .setAuthor({ name: BOT_NAME, iconURL: botIcon || undefined })
    .setFooter({ text: 'Proteção do servidor', iconURL: botIcon || undefined })
    .setTimestamp();
}

/** Linhas de ação: ✅ para o que deu certo, ⚠️ para falhas e avisos. */
function actionLines(actions) {
  return actions
    .map((a) => (/^(falha|não consegui|nenhuma|para recriar)/i.test(a) ? `⚠️ ${a}` : `✅ ${a}`))
    .join('\n');
}

const bullets = (items) => items.map((i) => `› ${i}`).join('\n');
const steps = (items) => items.map((i, n) => `**${n + 1}.** ${i}`).join('\n');

function field(name, value, inline = false) {
  return { name, value: truncate(value || '—', 1024), inline };
}

function success(title, description) {
  return base(COLORS.ok).setTitle(`✅ ${title}`).setDescription(truncate(description, 4096));
}

function info(title, description) {
  return base(COLORS.info).setTitle(title).setDescription(truncate(description, 4096));
}

function warn(title, description) {
  return base(COLORS.warn).setTitle(`⚠️ ${title}`).setDescription(truncate(description, 4096));
}

function error(title, description, hint) {
  const e = base(COLORS.danger).setTitle(`❌ ${title}`).setDescription(truncate(description, 4096));
  if (hint) e.addFields(field('💡 Como resolver', hint));
  return e;
}

module.exports = { setBotUser, base, actionLines, bullets, steps, field, success, info, warn, error };
