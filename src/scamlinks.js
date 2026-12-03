'use strict';

/** Detecta links que imitam Discord, Nitro ou Steam. */

/** Domínios oficiais que nunca são tratados como golpe. */
const OFFICIAL_DOMAINS = [
  'discord.com', 'discord.gg', 'discordapp.com', 'discordapp.net', 'discord.media', 'discord.new', 'discord.gift', 'discord.co',
  'discordstatus.com', 'dis.gd', 'steampowered.com', 'steamcommunity.com', 'steamstatic.com', 'steamdeck.com', 'steam.tv',
];
const URL_RE = /\bhttps?:\/\/([^\s/<>"'?#]+)/gi;

const isOfficial = (host) => OFFICIAL_DOMAINS.some((d) => host === d || host.endsWith(`.${d}`));

/** Troca letras/números parecidos (0→o, 1→l, rn→m…) para pegar imitações como "dlscord" ou "disc0rd". */
function deconfuse(host) {
  return host
    .toLowerCase()
    .replace(/rn/g, 'm')
    .replace(/0/g, 'o')
    .replace(/[1!|]/g, 'l')
    .replace(/3/g, 'e')
    .replace(/[4@]/g, 'a')
    .replace(/[5$]/g, 's')
    .replace(/7/g, 't')
    .replace(/[^a-z.-]/g, '');
}

/** Distância de edição até `max`, contando troca de letras vizinhas ("discrod", "dicsord"…). */
function closeTo(word, target, max) {
  if (word === target || Math.abs(word.length - target.length) > max) return false;
  const dp = Array.from({ length: word.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= target.length; j++) dp[0][j] = j;
  for (let i = 1; i <= word.length; i++) {
    for (let j = 1; j <= target.length; j++) {
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (word[i - 1] === target[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && word[i - 1] === target[j - 2] && word[i - 2] === target[j - 1]) {
        dp[i][j] = Math.min(dp[i][j], dp[i - 2][j - 2] + 1);
      }
    }
  }
  return dp[word.length][target.length] <= max;
}

/** Palavras que, junto com "discord" num domínio não oficial, indicam golpe. */
const BAIT = ['nitro', 'gift', 'free', 'promo', 'claim', 'login', 'verify', 'airdrop', 'giveaway', 'drop', 'app', 'auth', 'secur', 'support', 'boost'];
const TYPO_TARGETS = ['discord', 'discordapp', 'steamcommunity', 'steampowered'];

/** Devolve o domínio suspeito encontrado no texto, ou null. */
function findScamHost(content) {
  for (const m of String(content).matchAll(URL_RE)) {
    const host = m[1].toLowerCase().replace(/^www\./, '').replace(/:\d+$/, '');
    if (isOfficial(host)) continue;
    const plain = deconfuse(host);
    const flat = plain.replace(/[.-]/g, '');
    const disguised = plain !== host.replace(/[^a-z.-]/g, ''); // usou 0→o, 1→l etc.
    // Marcas que golpistas imitam e que não aparecem em sites legítimos de terceiros.
    if (['nitro', 'steamcommunity', 'steampowered', 'steamgift', 'steamtrade'].some((b) => flat.includes(b))) return host;
    // "discord" num domínio não oficial: golpe se estiver disfarçado ou vier com isca (gift, login, app…).
    if (flat.includes('discord') && (disguised || BAIT.some((w) => flat.replace('discord', '').includes(w)))) return host;
    // Erros de digitação de propósito: "dlscord", "discrod", "steamcommunlty".
    const labels = plain.split(/[.-]/).filter((l) => l.length >= 6);
    if (labels.some((l) => TYPO_TARGETS.some((t) => closeTo(l, t, t.length >= 10 ? 2 : 1)))) return host;
  }
  return null;
}

module.exports = { findScamHost };
