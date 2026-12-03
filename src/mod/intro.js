'use strict';

/**
 * Apresentação por DM aos administradores quando o bot entra num servidor:
 * o que o VANTIS faz e o passo a passo para ativar a moderação (que chega desligada).
 */
const { ActionRowBuilder, ButtonBuilder, ButtonStyle, PermissionFlagsBits: P } = require('discord.js');
const storage = require('../storage');
const licensing = require('../licensing');
const ui = require('../ui');
const { truncate } = require('../util');

const MAX_ADMINS = 15;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function introEmbeds(guild) {
  const security = licensing.isActive(guild, 'security');
  const mod = licensing.isActive(guild, 'mod');
  const status = (on) => (on ? '`ATIVO`' : '`SEM ASSINATURA`');

  const hello = ui.base('Boas-vindas')
    .setTitle(`O VANTIS chegou em ${truncate(guild.name, 180)}`)
    .setThumbnail(guild.iconURL({ size: 128 }))
    .setDescription('Você recebeu esta mensagem porque é administrador do servidor. O VANTIS tem duas partes, cada uma com a sua assinatura.')
    .addFields(
      ui.field('VANTIS Security', `${status(security)}\nAnti-raid, anti-nuke, backups e restauração automática do servidor.`, true),
      ui.field('VANTIS Mod', `${status(mod)}\nModeração completa: comandos, automod, anti-NSFW e anti-gore com IA, logs e verificação.`, true),
    );

  const guide = ui.base('Guia do VANTIS Mod')
    .setTitle('A moderação chega desligada')
    .setDescription('Para não mexer em nada sem você mandar, nenhum filtro, punição automática ou log começa ligado. Ative em poucos minutos:')
    .addFields(
      ui.field('Passo a passo', ui.steps([
        'Abra o **Hub**, escolha este servidor e troque para **Mod** no topo da barra lateral',
        'Em **Punições → Opções de moderação**, escolha o canal dos casos (um canal só da staff)',
        'Em **Logs e números → Logs básicos**, escolha o canal de logs e ligue o que quer registrar',
        'Em **Automod e canais → Filtros do automod**, ligue os filtros um por um ou aplique um **pacote pronto** (Leve, Equilibrado ou Rígido)',
        'Se quiser, ligue o **anti-NSFW e anti-gore** e a **verificação de novos membros**',
      ])),
      ui.field('Dica', 'Comece com a punição "Só apagar a mensagem" e endureça depois de ver como o servidor reage. Risadas como KKKKK nunca são tratadas como spam ou CAPS.'),
    );
  ui.footer(guide, 'Todos os comandos estão no Hub, na seção Comandos');
  return [hello, guide];
}

function introButtons(guild, hubUrl) {
  if (!hubUrl) return [];
  return [new ActionRowBuilder().addComponents(
    new ButtonBuilder().setLabel('Abrir o Hub').setStyle(ButtonStyle.Link).setURL(`${hubUrl}/#/g/${guild.id}/m/overview`),
    new ButtonBuilder().setLabel('Ver comandos').setStyle(ButtonStyle.Link).setURL(`${hubUrl}/#/comandos`),
    new ButtonBuilder().setLabel('Planos').setStyle(ButtonStyle.Link).setURL(`${hubUrl}/loja`),
  )];
}

/** Dono + membros humanos com Administrador (até 15). */
async function adminsOf(guild) {
  const out = new Map();
  const owner = await guild.fetchOwner().catch(() => null);
  if (owner && !owner.user.bot) out.set(owner.id, owner);
  // Servidores grandes: buscar todos os membros pesa; fica só o dono e quem já está em cache.
  const members = guild.memberCount <= 5000 ? await guild.members.fetch().catch(() => guild.members.cache) : guild.members.cache;
  for (const m of members.values()) {
    if (out.size >= MAX_ADMINS) break;
    if (!m.user.bot && m.permissions.has(P.Administrator)) out.set(m.id, m);
  }
  return [...out.values()];
}

/** Manda a apresentação (uma vez por servidor a cada 7 dias, para não repetir se o bot sair e voltar). */
async function sendIntro(guild, hubUrl) {
  const state = storage.getGuildState(guild.id);
  if (state.introSentAt && Date.now() - state.introSentAt < 7 * 86_400_000) return 0;
  state.introSentAt = Date.now();
  storage.saveGuildState(guild.id);
  const msg = { embeds: introEmbeds(guild), components: introButtons(guild, hubUrl) };
  let sent = 0;
  for (const m of await adminsOf(guild)) {
    if (await m.send(msg).then(() => true, () => false)) sent++;
    await sleep(1200); // sem rajada de DMs
  }
  return sent;
}

module.exports = { sendIntro, introEmbeds };
