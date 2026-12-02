'use strict';

/**
 * Player de música de um servidor: liga a fila (queue.js) ao áudio de voz (@discordjs/voice).
 * Um por servidor, guardado em `players`. Sai do canal sozinho quando fica só ou quando a fila
 * acaba e passa um tempo parado.
 */
const {
  joinVoiceChannel, createAudioPlayer, createAudioResource, entersState,
  AudioPlayerStatus, VoiceConnectionStatus, NoSubscriberBehavior, StreamType,
} = require('@discordjs/voice');
const { Queue } = require('./queue');
const sources = require('./sources');

const players = new Map(); // guildId -> GuildPlayer
const IDLE_LEAVE_MS = 2 * 60_000; // fila vazia: sai depois de 2 min
const ALONE_LEAVE_MS = 30_000;    // sozinho no canal: sai depois de 30 s

class GuildPlayer {
  constructor(guild, voiceChannel, textChannel) {
    this.guild = guild;
    this.voiceChannelId = voiceChannel.id;
    this.textChannel = textChannel;
    this.queue = new Queue();
    this.connection = null;
    this.player = createAudioPlayer({ behaviors: { noSubscriber: NoSubscriberBehavior.Play } });
    this.leaveTimer = null;
    this.destroyed = false;
    this.startedAt = 0; // quando a faixa atual começou (ms) — para a barra de progresso
    this.playing = false;

    this.player.on(AudioPlayerStatus.Idle, () => this.onTrackEnd());
    this.player.on('error', (e) => {
      console.warn(`[música] erro no player (${guild.name}): ${e.message}`);
      this.onTrackEnd(); // pula a faixa problemática
    });
    players.set(guild.id, this);
  }

  async connect(voiceChannel) {
    this.voiceChannelId = voiceChannel.id;
    this.connection = joinVoiceChannel({
      channelId: voiceChannel.id,
      guildId: this.guild.id,
      adapterCreator: this.guild.voiceAdapterCreator,
      selfDeaf: true,
    });
    this.connection.subscribe(this.player);
    this.connection.on(VoiceConnectionStatus.Disconnected, async () => {
      try {
        await Promise.race([
          entersState(this.connection, VoiceConnectionStatus.Signalling, 5_000),
          entersState(this.connection, VoiceConnectionStatus.Connecting, 5_000),
        ]);
      } catch {
        this.destroy('desconectado');
      }
    });
    await entersState(this.connection, VoiceConnectionStatus.Ready, 20_000);
  }

  /** Enfileira faixas. Devolve quantas entraram. Começa a tocar se estiver parado. */
  async enqueue(tracks, { front = false } = {}) {
    const added = this.queue.addMany(tracks, { front });
    this.cancelLeave();
    if (!this.playing && !this.queue.current) await this.advance();
    else if (!this.playing && this.queue.current) await this.playCurrent();
    return added;
  }

  /** Vai para a próxima faixa (respeita o loop) e toca. Agenda a saída se acabar. */
  async advance(opts = {}) {
    const track = this.queue.next(opts);
    if (!track) { this.playing = false; this.announceClear(); this.scheduleLeave(IDLE_LEAVE_MS); return; }
    await this.playCurrent();
  }

  async playCurrent(seekSec = 0) {
    const track = this.queue.current;
    if (!track) return;
    try {
      const s = await sources.stream(track, seekSec); // resolve Spotify→YouTube e abre o stream
      const resource = createAudioResource(s.stream, { inputType: s.type ?? StreamType.Arbitrary, inlineVolume: true });
      resource.volume?.setVolume(this.queue.volume / 100);
      this.player.play(resource);
      this.playing = true;
      this.startedAt = Date.now() - seekSec * 1000;
      this.cancelLeave();
      this.announce();
    } catch (e) {
      console.warn(`[música] não deu para tocar "${track?.title}": ${e.message}`);
      this.textChannel?.send(`Não consegui tocar **${track?.title || 'a faixa'}** (${e.message}). Pulando.`).catch(() => {});
      await this.advance({ skip: true });
    }
  }

  onTrackEnd() {
    if (this.destroyed) return;
    this.playing = false;
    this.advance().catch((e) => console.warn(`[música] avançar: ${e.message}`));
  }

  // ---- controles (devolvem algo simples para o comando responder) ----
  pause() { const r = this.player.pause(); this.playing = !r && this.playing; return r; }
  resume() { const r = this.player.unpause(); if (r) this.playing = true; return r; }

  async skip(n = 1) {
    if (!this.queue.current) return null;
    const next = this.queue.skip(n);
    if (next) await this.playCurrent(); else { this.player.stop(); this.playing = false; this.announceClear(); this.scheduleLeave(IDLE_LEAVE_MS); }
    return next;
  }

  async back() {
    const prev = this.queue.back();
    if (prev) await this.playCurrent();
    return prev;
  }

  async jump(pos) {
    const t = this.queue.jump(pos);
    if (t) await this.playCurrent();
    return t;
  }

  setVolume(v) {
    const vol = this.queue.setVolume(v);
    const res = this.player.state.resource;
    res?.volume?.setVolume(vol / 100);
    return vol;
  }

  stop() { this.queue.clear(); this.queue.current = null; this.player.stop(); this.playing = false; this.announceClear(); this.scheduleLeave(IDLE_LEAVE_MS); }

  /** Reinicia a faixa atual a partir de `sec` segundos. */
  async seek(sec) {
    if (!this.queue.current) return false;
    await this.playCurrent(Math.max(0, Math.floor(sec)));
    return true;
  }

  /** Posição atual da faixa em segundos (para a barra de progresso). */
  elapsedSec() {
    if (!this.playing || !this.startedAt) return 0;
    const played = this.player.state.status === AudioPlayerStatus.Playing ? (Date.now() - this.startedAt) / 1000 : 0;
    return Math.min(Math.round(played), this.queue.current?.durationSec || played);
  }

  // ---- saída automática ----
  scheduleLeave(ms) {
    this.cancelLeave();
    this.leaveTimer = setTimeout(() => this.destroy('ocioso'), ms);
  }
  cancelLeave() { if (this.leaveTimer) { clearTimeout(this.leaveTimer); this.leaveTimer = null; } }

  destroy(reason = '') {
    if (this.destroyed) return;
    this.destroyed = true;
    this.cancelLeave();
    try { this.player.stop(); } catch {}
    try { this.connection?.destroy(); } catch {}
    this.announceClear();
    players.delete(this.guild.id);
    if (reason) console.log(`[música] saí do canal em ${this.guild.name} (${reason})`);
  }

  // panel.js desenha o "Tocando agora"; require tardio evita dependência circular.
  announce() { try { require('./panel').announce(this); } catch (e) { console.warn('[música] painel:', e.message); } }
  announceClear() { try { require('./panel').clear(this); } catch {} }
}

/** Pega o player do servidor (ou null). */
const get = (guildId) => players.get(guildId) || null;

/** Cria (ou reaproveita) o player e garante a conexão no canal de voz. */
async function ensure(guild, voiceChannel, textChannel) {
  let gp = players.get(guild.id);
  if (!gp) gp = new GuildPlayer(guild, voiceChannel, textChannel);
  gp.textChannel = textChannel || gp.textChannel;
  if (!gp.connection || gp.voiceChannelId !== voiceChannel.id || gp.connection.state.status === VoiceConnectionStatus.Destroyed) {
    await gp.connect(voiceChannel);
  }
  return gp;
}

/**
 * Chamado no VoiceStateUpdate: se o bot ficou sozinho no canal, agenda a saída;
 * se alguém voltou, cancela. Também sai se tirarem o bot do canal.
 */
function handleVoiceUpdate(oldState, newState) {
  const guildId = (newState || oldState)?.guild?.id;
  const gp = guildId && players.get(guildId);
  if (!gp) return;
  const me = newState.guild.members.me;
  const channel = me?.voice?.channel;
  if (!channel) { gp.destroy('removido do canal'); return; }
  const humans = channel.members.filter((m) => !m.user.bot).size;
  if (humans === 0) gp.scheduleLeave(ALONE_LEAVE_MS);
  else gp.cancelLeave();
}

/** Desliga todos os players (num deploy/encerramento). */
function shutdownAll() { for (const gp of [...players.values()]) gp.destroy('desligando'); }

module.exports = { players, get, ensure, handleVoiceUpdate, shutdownAll, GuildPlayer };
