'use strict';

/**
 * Resolve o que a pessoa pediu (nome ou link) em faixas tocáveis, usando o play-dl.
 * Fontes: YouTube (busca, vídeo, playlist), Spotify (faixa/álbum/playlist, tocados via YouTube)
 * e SoundCloud. O Spotify precisa de credenciais (SPOTIFY_CLIENT_ID / SPOTIFY_CLIENT_SECRET).
 *
 * Faixa: { title, url, durationSec, thumbnail, requestedBy, source, searchQuery? }
 * Quando `url` vem vazia (caso do Spotify), o stream resolve pelo `searchQuery` na hora de tocar.
 */
const play = require('play-dl');

let spotifyReady = false;

/** Liga tokens opcionais (cookie do YouTube contra bloqueio, credenciais do Spotify). Chamar na inicialização. */
async function configure() {
  const tokens = {};
  if (process.env.YOUTUBE_COOKIE) tokens.youtube = { cookie: process.env.YOUTUBE_COOKIE.trim() };
  if (process.env.SPOTIFY_CLIENT_ID && process.env.SPOTIFY_CLIENT_SECRET) {
    tokens.spotify = {
      client_id: process.env.SPOTIFY_CLIENT_ID.trim(),
      client_secret: process.env.SPOTIFY_CLIENT_SECRET.trim(),
      refresh_token: (process.env.SPOTIFY_REFRESH_TOKEN || '').trim(),
      market: process.env.SPOTIFY_MARKET || 'BR',
    };
    spotifyReady = true;
  }
  if (Object.keys(tokens).length) await play.setToken(tokens).catch((e) => console.warn(`[música] setToken: ${e.message}`));
  return { youtube: Boolean(tokens.youtube), spotify: spotifyReady };
}

/** Transforma os erros crus do play-dl numa mensagem clara (e aponta a solução). */
function friendly(e) {
  const m = String(e?.message || e);
  if (/\b429\b|too many requests/i.test(m)) return new Error('O YouTube está limitando este servidor (erro 429). É o bloqueio de IP de datacenter — configure YOUTUBE_COOKIE no Render ou rode o bot num host melhor.');
  if (/sign in to confirm|not a bot|confirm you'?re not a bot|captcha/i.test(m)) return new Error('O YouTube pediu verificação anti-robô para este servidor. Configure YOUTUBE_COOKIE no Render.');
  if (/private|unavailable|age.?restrict|deleted/i.test(m)) return new Error('Esse conteúdo está indisponível, privado ou com restrição de idade.');
  return e instanceof Error ? e : new Error(m);
}

const sec = (v) => Math.max(0, Math.round(Number(v) || 0));
const thumb = (t) => (Array.isArray(t?.thumbnails) ? t.thumbnails.at(-1)?.url : t?.thumbnail?.url) || null;

function ytTrack(v, requestedBy) {
  return { title: v.title || 'Faixa do YouTube', url: v.url, durationSec: sec(v.durationInSec), thumbnail: thumb(v), requestedBy, source: 'youtube' };
}

async function ensureSpotify() {
  if (!spotifyReady) throw new Error('O Spotify não está configurado neste bot. Peça ao dono para adicionar SPOTIFY_CLIENT_ID e SPOTIFY_CLIENT_SECRET, ou use um link do YouTube.');
  if (play.is_expired()) await play.refreshToken().catch(() => {});
}

/** Faixa do Spotify vira uma busca no YouTube (resolvida só quando for tocar). */
function spotifyTrack(t, requestedBy) {
  const artists = (t.artists || []).map((a) => a.name).join(', ');
  const title = artists ? `${t.name} — ${artists}` : t.name;
  return { title, url: null, searchQuery: `${t.name} ${artists}`.trim(), durationSec: sec((t.durationInMs || 0) / 1000), thumbnail: thumb(t), requestedBy, source: 'spotify' };
}

/**
 * Resolve a entrada. Devolve { tracks, playlistTitle }.
 * Lança Error com mensagem amigável (em PT) quando não dá.
 */
async function resolve(input, requestedBy) {
  const query = String(input || '').trim();
  if (!query) throw new Error('Diga o nome ou cole o link da música.');
  try {
    return await resolveInner(query, requestedBy);
  } catch (e) {
    throw friendly(e);
  }
}

async function resolveInner(query, requestedBy) {
  let kind;
  try { kind = play.validate(query); } catch { kind = false; }

  // YouTube
  if (kind === 'yt_video') {
    const info = await play.video_info(query);
    return { tracks: [ytTrack(info.video_details, requestedBy)], playlistTitle: null };
  }
  if (kind === 'yt_playlist') {
    const pl = await play.playlist_info(query, { incomplete: true });
    const vids = await pl.all_videos();
    if (!vids.length) throw new Error('Essa playlist do YouTube está vazia ou é privada.');
    return { tracks: vids.map((v) => ytTrack(v, requestedBy)), playlistTitle: pl.title || 'Playlist do YouTube' };
  }

  // Spotify (via YouTube na hora de tocar)
  if (kind === 'sp_track' || kind === 'sp_album' || kind === 'sp_playlist') {
    await ensureSpotify();
    const sp = await play.spotify(query);
    if (kind === 'sp_track') return { tracks: [spotifyTrack(sp, requestedBy)], playlistTitle: null };
    const all = sp.fetched_tracks ? [...sp.fetched_tracks.values()].flat() : (typeof sp.all_tracks === 'function' ? await sp.all_tracks() : []);
    const tracks = all.map((t) => spotifyTrack(t, requestedBy)).filter((t) => t.searchQuery);
    if (!tracks.length) throw new Error('Não achei faixas nesse link do Spotify.');
    return { tracks, playlistTitle: sp.name || 'Spotify' };
  }

  // SoundCloud
  if ((kind === 'so_track' || kind === 'so_playlist') && typeof play.soundcloud === 'function') {
    const sc = await play.soundcloud(query);
    if (sc.type === 'playlist') {
      const list = typeof sc.all_tracks === 'function' ? await sc.all_tracks() : sc.tracks || [];
      return { tracks: list.map((t) => ({ title: t.name, url: t.url, durationSec: sec(t.durationInSec), thumbnail: thumb(t), requestedBy, source: 'soundcloud' })), playlistTitle: sc.name || 'SoundCloud' };
    }
    return { tracks: [{ title: sc.name, url: sc.url, durationSec: sec(sc.durationInSec), thumbnail: thumb(sc), requestedBy, source: 'soundcloud' }], playlistTitle: null };
  }

  // Texto: busca no YouTube
  const found = await search(query, 1, requestedBy);
  if (!found.length) throw new Error(`Não achei nada para **${query.slice(0, 100)}**.`);
  return { tracks: found, playlistTitle: null };
}

/** Busca no YouTube; devolve até `limit` faixas (para o /search e o /play por nome). */
async function search(query, limit, requestedBy) {
  try {
    const res = await play.search(query, { limit, source: { youtube: 'video' } });
    return res.map((v) => ytTrack(v, requestedBy));
  } catch (e) {
    throw friendly(e);
  }
}

/** Garante que a faixa tem URL tocável (resolve Spotify → YouTube na hora). */
async function ensurePlayable(track) {
  if (track.url) return track;
  if (!track.searchQuery) throw new Error('Faixa sem origem para tocar.');
  const res = await play.search(track.searchQuery, { limit: 1, source: { youtube: 'video' } });
  if (!res.length) throw new Error(`Não achei no YouTube: ${track.title}`);
  track.url = res[0].url;
  if (!track.durationSec) track.durationSec = sec(res[0].durationInSec);
  return track;
}

/** Abre o stream de áudio de uma faixa já com URL. `seekSec` começa a tocar daquele ponto. */
async function stream(track, seekSec = 0) {
  try {
    await ensurePlayable(track);
    const opts = { quality: 2 }; // 2 = melhor áudio disponível
    if (seekSec > 0) opts.seek = Math.floor(seekSec);
    return await play.stream(track.url, opts);
  } catch (e) {
    throw friendly(e);
  }
}

module.exports = { configure, resolve, search, ensurePlayable, stream };
