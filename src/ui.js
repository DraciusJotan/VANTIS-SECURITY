'use strict';

const { EmbedBuilder } = require('discord.js');
const { BOT_NAME, truncate } = require('./util');

/**
 * Padrão visual de todas as mensagens do bot: um único embed vermelho, sem emojis.
 *
 *  - Autor:      "VANTIS SECURITY · <contexto>" (de onde vem a mensagem)
 *  - Título:     curto, em frase normal (o que aconteceu)
 *  - Descrição:  uma ou duas frases
 *  - Campos:     fatos curtos em linhas de 3 (inline), listas em campos de largura total
 *  - Rodapé:     referência (ID de incidente, backup) + horário
 */
const RED = 0x8a0f1d; // vermelho escuro
const BRAND = 'VANTIS SECURITY';
// de qual produto veio o registro (canais de logs)
const MOD = 'VANTIS MOD';
const RAID = 'VANTIS ANTI-RAID';
let botIcon = null;

function setBotUser(user) {
  botIcon = user.displayAvatarURL({ size: 128 });
}

/** Embed base. `context` aparece no autor, ao lado do nome do bot. */
function base(context, brand = BRAND) {
  return new EmbedBuilder()
    .setColor(RED)
    .setAuthor({ name: typeof context === 'string' && context ? `${brand}  ·  ${context}` : brand, iconURL: botIcon || undefined })
    .setFooter({ text: brand, iconURL: botIcon || undefined })
    .setTimestamp();
}

/** Rodapé com uma referência (ex.: ID do incidente). */
function footer(embed, text, brand = BRAND) {
  return embed.setFooter({ text: truncate(`${brand}  ·  ${text}`, 2048), iconURL: botIcon || undefined });
}

/** Registros: dizem de qual produto vieram. */
const mod = (context) => base(context, MOD);
const raid = (context) => base(context, RAID);

const FAIL_RE = /^(falha|não consegui|nenhuma|para recriar|o bot já|responsável não)/i;

/** Linhas de ação: `FEITO` para o que deu certo, `ATENÇÃO` para falhas. */
function actionLines(actions) {
  return actions.map((a) => (FAIL_RE.test(a) ? `\`ATENÇÃO\`  ${a}` : `\`FEITO\`  ${a}`)).join('\n');
}

const bullets = (items) => items.map((i) => `› ${i}`).join('\n');
const steps = (items) => items.map((i, n) => `**${n + 1}.**  ${i}`).join('\n');
/** Situação ligado/desligado em uma linha: `LIGADO` Nome */
const onOff = (on, label) => `\`${on ? 'LIGADO' : 'DESLIGADO'}\`  ${label}`;

function field(name, value, inline = false) {
  return { name: truncate(name, 256), value: truncate(value || '—', 1024), inline };
}

/** Campo vazio para completar uma linha de campos inline. */
const spacer = () => ({ name: '​', value: '​', inline: true });

/** Linha de campos inline sempre com 3 colunas, para tudo ficar alinhado. */
function row(...fields) {
  const list = fields.filter(Boolean).map((f) => ({ ...f, inline: true }));
  while (list.length % 3) list.push(spacer());
  return list;
}

function titled(context, title, description) {
  const e = base(context).setTitle(truncate(title, 256));
  if (description) e.setDescription(truncate(description, 4096));
  return e;
}

const success = (title, description) => titled('Concluído', title, description);
const info = (title, description) => titled('Informação', title, description);
const warn = (title, description) => titled('Atenção', title, description);

function error(title, description, hint) {
  const e = titled('Erro', title, description);
  if (hint) e.addFields(field('Como resolver', hint));
  return e;
}

module.exports = { RED, BRAND, MOD, RAID, mod, raid, setBotUser, base, footer, actionLines, bullets, steps, onOff, field, spacer, row, success, info, warn, error };
