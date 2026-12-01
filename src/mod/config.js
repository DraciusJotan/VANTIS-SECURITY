'use strict';

/**
 * Configuração do VANTIS Mod por servidor (fica em state.mod). Tudo é alterado pelo Hub.
 * Listas (palavras, cargos, canais, domínios) são arrays; limites são números; o resto é ligado/desligado.
 */
const MOD_DEFAULTS = {
  enabled: true,

  // Moderação (comandos e casos)
  modLogChannelId: null, // onde cada caso (ban, warn...) é registrado
  dmOnAction: true, // avisa o membro por DM quando é punido
  warnExpireDays: 30, // warns mais velhos que isso não contam para punição automática (0 = nunca expiram)
  warnTimeoutAt: 3, // ao chegar em N warns: castigo (0 = desligado)
  warnTimeoutMin: 60,
  warnKickAt: 5, // ao chegar em N warns: expulsão (0 = desligado)
  warnBanAt: 7, // ao chegar em N warns: banimento (0 = desligado)

  // Automod
  automodEnabled: true,
  automodAction: 'delete_warn', // delete | delete_warn | delete_timeout
  automodTimeoutMin: 10,
  amBadWords: true,
  amBadWordsPreset: true, // lista pronta de palavrões e ofensas comuns (PT/EN)
  badWords: [],
  amLinks: false, // bloquear links que não estejam na lista de permitidos
  linkWhitelist: ['youtube.com', 'youtu.be', 'tenor.com', 'giphy.com', 'discord.com', 'twitch.tv'],
  amInvites: true,
  amCaps: true,
  capsPercent: 70,
  capsMin: 12,
  amEmoji: true,
  emojiMax: 10,
  amMentions: true,
  mentionMax: 5,
  amNewlines: true,
  newlineMax: 15,
  amZalgo: true,
  amFlood: true,
  floodMessages: 6,
  floodWindowSec: 6,
  amExemptRoleIds: [],
  amExemptChannelIds: [],

  // IA (OpenAI Moderation): imagens e texto
  aiNsfw: true, // nudez e conteúdo sexual em imagens
  aiGore: true, // violência gráfica / gore em imagens
  aiText: false, // texto tóxico (ódio, assédio, ameaças)
  aiAction: 'delete_warn', // delete | delete_warn | delete_timeout

  // Logs do servidor
  logChannelId: null,
  logMessages: true, // mensagens apagadas e editadas
  logMembers: true, // entradas, saídas, banimentos
  logRoles: true, // cargos e apelidos
  logVoice: false, // entrar/sair/trocar de canal de voz

  // Entrada de membros
  verifyEnabled: false,
  verifyChannelId: null,
  verifyRoleId: null,
  minAccountAgeDays: 0, // contas mais novas que isso são expulsas na entrada (anti-alt; 0 = desligado)
  autoRoleIds: [],
  welcomeEnabled: false,
  welcomeChannelId: null,
  welcomeMessage: 'Bem-vindo(a), {user}! Você é o membro número {count} de **{server}**.',
  leaveEnabled: false,
  leaveChannelId: null,
  leaveMessage: '**{username}** saiu do servidor.',
};

const ACTIONS = [
  { name: 'Só apagar', value: 'delete' },
  { name: 'Apagar e dar warn', value: 'delete_warn' },
  { name: 'Apagar e castigar', value: 'delete_timeout' },
];

/**
 * Opções do Hub, por área. Cada item vira um campo e aponta para uma chave de MOD_DEFAULTS.
 * Tipos: bool, int, choice, channel, role, roles, channels, words, domains, text.
 */
const MOD_SPEC = {
  moderacao: {
    title: 'Moderação',
    description: 'Casos, avisos por DM e punição automática por acúmulo de warns',
    options: [
      { key: 'modLogChannelId', type: 'channel', label: 'Canal dos casos de moderação', help: 'Cada ban, kick, castigo e warn vira um caso registrado aqui.' },
      { key: 'dmOnAction', type: 'bool', label: 'Avisar o membro por DM', help: 'Quem for punido recebe uma DM com o motivo.' },
      { key: 'warnExpireDays', type: 'int', min: 0, max: 365, label: 'Warns expiram depois de (dias, 0 = nunca)', help: 'Warns mais antigos que isso não contam para a punição automática.' },
      { key: 'warnTimeoutAt', type: 'int', min: 0, max: 50, label: 'Castigar ao chegar em (warns, 0 = não)', help: 'Quantos warns ativos levam a um castigo automático.' },
      { key: 'warnTimeoutMin', type: 'int', min: 1, max: 40320, label: 'Duração desse castigo (min)', help: 'Quanto tempo dura o castigo automático por warns.' },
      { key: 'warnKickAt', type: 'int', min: 0, max: 50, label: 'Expulsar ao chegar em (warns, 0 = não)', help: 'Quantos warns ativos levam à expulsão automática.' },
      { key: 'warnBanAt', type: 'int', min: 0, max: 50, label: 'Banir ao chegar em (warns, 0 = não)', help: 'Quantos warns ativos levam ao banimento automático.' },
    ],
  },
  automod: {
    title: 'Automod',
    description: 'Filtros de mensagens: palavras, links, convites, caps, emojis, menções e flood',
    options: [
      { key: 'automodEnabled', type: 'bool', label: 'Automod ligado', help: 'Liga ou desliga todos os filtros de mensagens abaixo.' },
      { key: 'automodAction', type: 'choice', choices: ACTIONS, label: 'O que fazer com a mensagem', help: 'Ação quando um filtro pega uma mensagem.' },
      { key: 'automodTimeoutMin', type: 'int', min: 1, max: 40320, label: 'Duração do castigo (min)', help: 'Usado quando a ação é "Apagar e castigar".' },
      { key: 'amBadWords', type: 'bool', label: 'Filtro de palavras', help: 'Apaga mensagens com palavras proibidas.' },
      { key: 'amBadWordsPreset', type: 'bool', label: 'Usar a lista pronta de palavrões e ofensas', help: 'Uma lista comum em português e inglês, além das suas palavras.' },
      { key: 'badWords', type: 'words', label: 'Palavras proibidas', help: 'Uma por linha. Pega a palavra mesmo com acentos, maiúsculas ou letras repetidas.' },
      { key: 'amInvites', type: 'bool', label: 'Bloquear convites de outros servidores', help: 'Apaga links discord.gg de outros servidores.' },
      { key: 'amLinks', type: 'bool', label: 'Bloquear links', help: 'Apaga links que não estejam na lista de sites permitidos.' },
      { key: 'linkWhitelist', type: 'domains', label: 'Sites permitidos', help: 'Um domínio por linha, ex.: youtube.com' },
      { key: 'amCaps', type: 'bool', label: 'Excesso de maiúsculas', help: 'Apaga mensagens quase todas em CAPS.' },
      { key: 'capsPercent', type: 'int', min: 50, max: 100, label: 'Porcentagem de maiúsculas', help: 'Acima disso a mensagem é considerada CAPS.' },
      { key: 'amEmoji', type: 'bool', label: 'Excesso de emojis', help: 'Apaga mensagens com emojis demais.' },
      { key: 'emojiMax', type: 'int', min: 3, max: 100, label: 'Máximo de emojis', help: 'Emojis permitidos numa mensagem.' },
      { key: 'amMentions', type: 'bool', label: 'Menções em massa', help: 'Apaga mensagens que marcam gente demais.' },
      { key: 'mentionMax', type: 'int', min: 2, max: 50, label: 'Máximo de menções', help: 'Menções permitidas numa mensagem.' },
      { key: 'amNewlines', type: 'bool', label: 'Muitas linhas (paredão)', help: 'Apaga mensagens com quebras de linha demais.' },
      { key: 'newlineMax', type: 'int', min: 5, max: 100, label: 'Máximo de linhas', help: 'Linhas permitidas numa mensagem.' },
      { key: 'amZalgo', type: 'bool', label: 'Texto corrompido (zalgo)', help: 'Apaga textos com caracteres empilhados que poluem o chat.' },
      { key: 'amFlood', type: 'bool', label: 'Flood', help: 'Apaga quem manda mensagens rápido demais.' },
      { key: 'floodMessages', type: 'int', min: 3, max: 50, label: 'Mensagens', help: 'Quantas mensagens na janela abaixo contam como flood.' },
      { key: 'floodWindowSec', type: 'int', min: 2, max: 60, label: 'Janela do flood (s)', help: 'Em quantos segundos as mensagens são contadas.' },
      { key: 'amExemptRoleIds', type: 'roles', label: 'Cargos ignorados', help: 'Quem tem um destes cargos não passa pelo automod. A staff (Gerenciar mensagens ou Castigar membros) já é ignorada.' },
      { key: 'amExemptChannelIds', type: 'channels', label: 'Canais ignorados', help: 'O automod não age nestes canais.' },
    ],
  },
  ia: {
    title: 'Anti-NSFW e anti-gore',
    description: 'Inteligência artificial que analisa imagens e texto',
    options: [
      { key: 'aiNsfw', type: 'bool', label: 'Bloquear nudez e conteúdo sexual', help: 'Analisa as imagens enviadas. Canais marcados como +18 são ignorados.' },
      { key: 'aiGore', type: 'bool', label: 'Bloquear gore e violência gráfica', help: 'Analisa as imagens enviadas em todos os canais.' },
      { key: 'aiText', type: 'bool', label: 'Bloquear texto tóxico', help: 'Ódio, assédio, ameaças e incentivo à automutilação.' },
      { key: 'aiAction', type: 'choice', choices: ACTIONS, label: 'O que fazer', help: 'Ação quando a IA encontra algo.' },
    ],
  },
  logs: {
    title: 'Logs',
    description: 'Registro do que acontece no servidor',
    options: [
      { key: 'logChannelId', type: 'channel', label: 'Canal de logs', help: 'Onde os registros abaixo são publicados.' },
      { key: 'logMessages', type: 'bool', label: 'Mensagens apagadas e editadas', help: 'Mostra o conteúdo antes e depois.' },
      { key: 'logMembers', type: 'bool', label: 'Entradas, saídas e banimentos', help: 'Inclui a idade da conta de quem entra.' },
      { key: 'logRoles', type: 'bool', label: 'Cargos e apelidos', help: 'Cargos dados ou tirados e trocas de apelido.' },
      { key: 'logVoice', type: 'bool', label: 'Canais de voz', help: 'Quem entrou, saiu ou trocou de canal de voz.' },
    ],
  },
  entrada: {
    title: 'Entrada de membros',
    description: 'Verificação, anti-alt, cargos automáticos e boas-vindas',
    options: [
      { key: 'verifyEnabled', type: 'bool', label: 'Verificação por botão', help: 'Novos membros clicam em "Verificar" para ganhar o cargo abaixo.' },
      { key: 'verifyChannelId', type: 'channel', label: 'Canal da verificação', help: 'Onde fica a mensagem com o botão.' },
      { key: 'verifyRoleId', type: 'role', label: 'Cargo de verificado', help: 'Cargo dado ao clicar em Verificar. Tire a permissão de ver os canais do @everyone para quem não tem ele.' },
      { key: 'minAccountAgeDays', type: 'int', min: 0, max: 365, label: 'Idade mínima da conta (dias, 0 = não)', help: 'Contas mais novas são expulsas ao entrar (contas fake e alts).' },
      { key: 'autoRoleIds', type: 'roles', label: 'Cargos automáticos', help: 'Dados a todo membro que entra.' },
      { key: 'welcomeEnabled', type: 'bool', label: 'Mensagem de boas-vindas', help: 'Use {user}, {username}, {server} e {count}.' },
      { key: 'welcomeChannelId', type: 'channel', label: 'Canal de boas-vindas', help: 'Onde a mensagem de boas-vindas aparece.' },
      { key: 'welcomeMessage', type: 'text', max: 500, label: 'Texto de boas-vindas', help: '{user} marca a pessoa; {count} é o número de membros.' },
      { key: 'leaveEnabled', type: 'bool', label: 'Mensagem de saída', help: 'Avisa quando alguém sai.' },
      { key: 'leaveChannelId', type: 'channel', label: 'Canal de saída', help: 'Onde a mensagem de saída aparece.' },
      { key: 'leaveMessage', type: 'text', max: 500, label: 'Texto de saída', help: 'Use {username} e {server}.' },
    ],
  },
};

function getMod(state) {
  state.mod = { ...MOD_DEFAULTS, ...(state.mod || {}) };
  return state.mod;
}

const SNOW = /^\d{17,20}$/;
const DOMAIN = /^(?:[a-z0-9-]+\.)+[a-z]{2,}$/i;

/** Valida e aplica uma alteração vinda do Hub. Devolve as chaves alteradas. */
function updateMod(state, partial) {
  const mod = getMod(state);
  const specs = Object.values(MOD_SPEC).flatMap((g) => g.options);
  const changed = [];
  for (const [key, raw] of Object.entries(partial || {})) {
    const spec = specs.find((s) => s.key === key);
    if (!spec && key !== 'enabled') throw new Error(`Opção desconhecida: ${key}`);
    let v = raw;
    const type = spec?.type || 'bool';
    if (type === 'bool') { if (typeof v !== 'boolean') throw new Error(`${spec?.label || key}: use ligado ou desligado`); }
    else if (type === 'int') {
      v = Number(v);
      if (!Number.isInteger(v) || v < spec.min || v > spec.max) throw new Error(`${spec.label}: entre ${spec.min} e ${spec.max}`);
    } else if (type === 'choice') { if (!spec.choices.some((c) => c.value === v)) throw new Error(`${spec.label}: opção inválida`); }
    else if (type === 'channel' || type === 'role') { if (v !== null && v !== '' && !SNOW.test(String(v))) throw new Error(`${spec.label}: inválido`); v = v || null; }
    else if (type === 'roles' || type === 'channels') {
      if (!Array.isArray(v) || v.some((x) => !SNOW.test(String(x)))) throw new Error(`${spec.label}: lista inválida`);
      v = [...new Set(v.map(String))].slice(0, 50);
    } else if (type === 'words') {
      if (!Array.isArray(v)) throw new Error(`${spec.label}: lista inválida`);
      v = [...new Set(v.map((w) => String(w).trim().toLowerCase()).filter(Boolean).map((w) => w.slice(0, 60)))].slice(0, 500);
    } else if (type === 'domains') {
      if (!Array.isArray(v)) throw new Error(`${spec.label}: lista inválida`);
      v = [...new Set(v.map((d) => String(d).trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/.*$/, '')).filter(Boolean))];
      if (v.some((d) => !DOMAIN.test(d))) throw new Error(`${spec.label}: use domínios como youtube.com`);
      v = v.slice(0, 200);
    } else if (type === 'text') {
      v = String(v ?? '').slice(0, spec.max || 500);
    }
    if (JSON.stringify(mod[key]) !== JSON.stringify(v)) { mod[key] = v; changed.push(key); }
  }
  return changed;
}

module.exports = { MOD_DEFAULTS, MOD_SPEC, ACTIONS, getMod, updateMod };
