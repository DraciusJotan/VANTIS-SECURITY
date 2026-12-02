'use strict';

/**
 * Painel "Tocando agora": embed com a faixa atual + botões de controle.
 * Uma mensagem por servidor, atualizada a cada troca de faixa.
 */
const { ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const ui = require('../ui');
const { truncate } = require('../util');
const player = require('./player');

const LOOP_LABEL = { off: 'desligado', track: 'repetir faixa', queue: 'repetir fila' };

const fmt = (s) => { s = Math.max(0, Math.round(s || 0)); const h = Math.floor(s / 3600); const m = Math.floor((s % 3600) / 60); const x = s % 60; return (h ? `${h}:${String(m).padStart(2, '0')}` : `${m}`) + `:${String(x).padStart(2, '0')}`; };

/** Barra de progresso em texto: ●────────. */
function bar(elapsed, total, n = 18) {
  if (!total) return '`ao vivo`';
  const pos = Math.min(n - 1, Math.floor((elapsed / total) * n));
  return '`' + '─'.repeat(pos) + '●' + '─'.repeat(n - 1 - pos) + '`';
}

function nowPlayingEmbed(gp) {
  const t = gp.queue.current;
  if (!t) return ui.info('Nada tocando', 'A fila está vazia.');
  const elapsed = gp.elapsedSec();
  const e = ui.titled('Música', truncate(t.title, 200), null)
    .addFields(
      ui.field('Progresso', `${fmt(elapsed)} ${bar(elapsed, t.durationSec)} ${t.durationSec ? fmt(t.durationSec) : '∞'}`),
      ...ui.row(
        ui.field('Pedida por', t.requestedBy || '—'),
        ui.field('Fonte', ({ youtube: 'YouTube', spotify: 'Spotify', soundcloud: 'SoundCloud' }[t.source] || '—')),
        ui.field('Repetição', LOOP_LABEL[gp.queue.loop]),
      ),
    );
  if (t.thumbnail) e.setThumbnail(t.thumbnail);
  const next = gp.queue.tracks[0];
  if (next) e.addFields(ui.field(`A seguir (${gp.queue.size} na fila)`, `**${truncate(next.title, 80)}**`));
  ui.footer(e, gp.playing ? 'tocando' : 'pausado');
  return e;
}

function controls(gp) {
  const btn = (id, label, style = ButtonStyle.Secondary) => new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(style);
  return [new ActionRowBuilder().addComponents(
    btn('music_pause', gp.playing ? 'Pausar' : 'Retomar'),
    btn('music_skip', 'Pular'),
    btn('music_stop', 'Parar', ButtonStyle.Danger),
    btn('music_loop', `Loop: ${{ off: 'off', track: 'faixa', queue: 'fila' }[gp.queue.loop]}`),
    btn('music_shuffle', 'Embaralhar'),
  )];
}

/** Manda (ou troca) a mensagem de "Tocando agora" no canal de texto do player. */
async function announce(gp) {
  if (!gp.textChannel || !gp.queue.current) return;
  const payload = { embeds: [nowPlayingEmbed(gp)], components: controls(gp), allowedMentions: { parse: [] } };
  try {
    if (gp.panelMessage) { await gp.panelMessage.delete().catch(() => {}); gp.panelMessage = null; }
    gp.panelMessage = await gp.textChannel.send(payload);
  } catch (e) { /* sem permissão no canal: ignora */ }
}

/** Atualiza a mensagem existente sem recriá-la (usado pelos botões). */
async function refresh(gp) {
  if (!gp.panelMessage) return announce(gp);
  await gp.panelMessage.edit({ embeds: [nowPlayingEmbed(gp)], components: controls(gp) }).catch(() => {});
}

/** Apaga o painel (ao parar/sair). */
async function clear(gp) {
  if (gp.panelMessage) { await gp.panelMessage.delete().catch(() => {}); gp.panelMessage = null; }
}

/** Trata os botões do painel. Devolve true se era um botão de música. */
async function onButton(interaction) {
  const id = interaction.customId;
  if (!id.startsWith('music_') || id === 'music_pick') return id.startsWith('music_');
  const gp = player.get(interaction.guildId);
  if (!gp) { await interaction.reply({ embeds: [ui.warn('Nada tocando', 'A música já acabou.')], flags: 64 }).catch(() => {}); return true; }
  const vc = interaction.member?.voice?.channel;
  if (!vc || vc.id !== gp.voiceChannelId) { await interaction.reply({ embeds: [ui.warn('Entre no canal', 'Você precisa estar no mesmo canal de voz do bot.')], flags: 64 }).catch(() => {}); return true; }

  try {
    if (id === 'music_pause') { if (gp.playing) gp.pause(); else gp.resume(); await refresh(gp); return ack(interaction, gp.playing ? 'Retomado' : 'Pausado'); }
    if (id === 'music_skip') { await gp.skip(1); return ack(interaction, 'Pulada'); }
    if (id === 'music_stop') { gp.destroy('parado pelo painel'); await interaction.update({ components: [] }).catch(() => {}); return true; }
    if (id === 'music_loop') { const m = gp.queue.cycleLoop(); await refresh(gp); return ack(interaction, `Loop: ${LOOP_LABEL[m]}`); }
    if (id === 'music_shuffle') { gp.queue.shuffle(); await refresh(gp); return ack(interaction, 'Embaralhado'); }
  } catch (e) { await interaction.reply({ content: `Erro: ${e.message}`.slice(0, 180), flags: 64 }).catch(() => {}); }
  return true;
}

async function ack(interaction, text) {
  await interaction.reply({ embeds: [ui.info(text, null)], flags: 64 }).catch(() => interaction.deferUpdate().catch(() => {}));
  return true;
}

module.exports = { nowPlayingEmbed, announce, refresh, clear, onButton, controls };
