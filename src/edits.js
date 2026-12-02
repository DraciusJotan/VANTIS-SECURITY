'use strict';

/**
 * Mensagem editada de verdade, pronta para passar pelos filtros (ou null).
 * O Discord também manda "edição" quando carrega a prévia de um link ou fixa a mensagem: o texto
 * não mudou, então não conta.
 */
const licensing = require('./licensing');

const FRESH_MS = 60_000;

async function realEdit(before, after) {
  const guild = after.guild;
  if (!guild || after.webhookId || after.system) return null;
  if (!licensing.isActive(guild, 'security') && !licensing.isActive(guild, 'mod')) return null;
  // Mensagem antiga (fora da memória): o texto de antes é desconhecido; vale se a edição acabou de acontecer.
  if (!before || before.partial) {
    if (!after.editedTimestamp || Date.now() - after.editedTimestamp > FRESH_MS) return null;
  } else if (before.content === after.content) return null;

  const message = after.partial ? await after.fetch().catch(() => null) : after;
  if (!message?.author || message.author.bot || !message.content) return null;
  if (!message.member) await guild.members.fetch(message.author.id).catch(() => null);
  return message.member ? message : null;
}

module.exports = { realEdit };
