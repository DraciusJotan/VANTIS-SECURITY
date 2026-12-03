'use strict';

/* ================================================================
   VANTIS · Security — painel do bot
   Mesmo visual e estrutura do site de estudos (vantis-base.css).
   Texto vindo do servidor entra no DOM só via textContent.
   ================================================================ */
(() => {
  const I18N = window.VT_I18N;
  const t_ = I18N.t;
  const root = document.getElementById('app');
  const S = { me: null, data: null, guildId: null, tab: 'overview', dirty: {}, filter: 'all', poll: null, product: localStorage.getItem('vs_product') === 'mod' ? 'mod' : 'security', modDirty: {}, caseFilter: 'all', accountProduct: 'security' };
  // VANTIS Mod: área separada, com assinatura própria
  const MOD_TABS = [['overview', 'Visão geral'], ['functions', 'Todas as funções'], ['modules', 'Todos os módulos'], ['cases', 'Casos'], ['appeals', 'Recursos'], ['member', 'Ficha do membro'], ['staff', 'Equipe'], ['whitelist', 'Whitelist'], ['rules', 'Regras'], ['messages', 'Mensagens'], ['replies', 'Respostas'], ['invites', 'Convites'], ['config', 'Todas as opções'], ['history', 'Histórico']];
  const MOD_TAB_ICON = { overview: 'pulse', functions: 'gear', modules: 'modules', cases: 'archive', appeals: 'undo', member: 'search', staff: 'users', whitelist: 'key', messages: 'msg', replies: 'bot', invites: 'link', config: 'sliders', rules: 'shield', history: 'restore' };
  const MOD_GROUPS = [['moderacao', 'Opções de moderação'], ['automod', 'Filtros do automod'], ['ia', 'Anti-NSFW e gore'], ['logs', 'Logs básicos'], ['convites', 'Opções de convites'], ['entrada', 'Boas-vindas e verificação']];
  // Setores do menu: [id, nome, ícone, explicação, páginas]. Páginas misturam abas, áreas da configuração e funções.
  const MOD_SECTORS = [
    ['inicio', 'Início', 'pulse', 'Resumo do servidor e listas com tudo.', ['overview', 'functions', 'modules', 'config']],
    ['punicoes', 'Punições', 'archive', 'Casos, recursos, equipe e como as punições funcionam.', ['cases', 'member', 'appeals', 'staff', 'moderacao', 'modextra']],
    ['filtros', 'Automod e canais', 'shield', 'O que o VANTIS apaga ou barra sozinho.', ['automod', 'rules', 'ia', 'autodelete', 'limpeza', 'lento', 'fechar']],
    ['entradas', 'Entrada e convites', 'door', 'Boas-vindas, verificação, quem pode entrar e quem convidou.', ['entrada', 'bloqueio', 'invites', 'convites']],
    ['cargosset', 'Cargos', 'users', 'Cargos automáticos, por painel, por comando e com prazo.', ['autocargos', 'cargos', 'ranks', 'cargostemp']],
    ['textos', 'Mensagens e comandos', 'msg', 'Textos do VANTIS, respostas e comandos criados por você.', ['messages', 'mensagens', 'programadas', 'replies', 'proprios', 'tags', 'reacoes', 'voztexto']],
    ['atende', 'Atendimento', 'mail', 'Tickets e formulários.', ['tickets', 'forms']],
    ['comuni', 'Comunidade', 'modules', 'Níveis, pontos, sorteios e o que anima o servidor.', ['niveis', 'pontos', 'sorteios', 'enquetes', 'mural', 'avisos', 'lembretes', 'ausente']],
    ['sociais', 'Redes sociais', 'link', 'Avisos de vídeos, lives e posts.', ['youtube', 'reddit', 'twitch', 'kick']],
    ['dados', 'Logs e números', 'eye', 'Registros, estatísticas e o que mudou na configuração.', ['logs', 'registros', 'estatisticas', 'history']],
    ['acessos', 'Acesso', 'key', 'Quem o VANTIS ignora e quem pode usar cada coisa.', ['whitelist', 'comandos', 'acesso']],
  ];
  const SECTORS = [
    ['inicio', 'Início', 'pulse', 'Resumo do servidor e listas com tudo.', ['overview', 'guia', 'modules', 'config']],
    ['raids', 'Proteção', 'shield', 'O que o VANTIS detecta e como ele reage.', ['geral', 'entradas', 'protecao']],
    ['chat', 'Mensagens do chat', 'msg', 'Spam, links de golpe e convites.', ['spam', 'links']],
    ['copias', 'Backups', 'archive', 'Cópias do servidor e de quanto em quanto tempo elas são feitas.', ['backups', 'backup']],
    ['avisos', 'Alertas e textos', 'alert', 'O que aconteceu no servidor e o que o VANTIS escreve.', ['incidents', 'messages']],
    ['acessos', 'Acesso', 'key', 'Quem o VANTIS ignora e quem liga e desliga a proteção.', ['whitelist', 'access']],
  ];
  const PAGE_DESC = { overview: 'Como está o servidor agora.', functions: 'Todas as funções numa lista só.', modules: 'Liga e desliga rápido.', config: 'Todas as opções numa página só.', cases: 'Punições já aplicadas.', appeals: 'Pedidos de revisão.', member: 'Tudo sobre uma pessoa numa tela só.', staff: 'O que cada moderador fez.', rules: 'Regras criadas por você.', messages: 'Textos que o VANTIS envia.', replies: 'Respostas automáticas.', invites: 'Quem convidou quem, e prêmios.', history: 'Veja e desfaça mudanças.', whitelist: 'Contas com que o VANTIS não faz nada.', guia: 'Primeiros passos.', backups: 'Cópias salvas.', incidents: 'Ataques e alertas.', access: 'Quem liga e desliga a proteção.' };
  const canSeeMod = () => Boolean(S.me?.isOwner || S.me?.modLaunched);
  const isMod = () => S.product === 'mod' && canSeeMod();

  const TABS = [
    ['overview', 'Visão geral'],
    ['guia', 'Guia inicial'],
    ['modules', 'Todos os módulos'],
    ['whitelist', 'Whitelist'],
    ['messages', 'Mensagens'],
    ['config', 'Todas as opções'],
    ['backups', 'Backups'],
    ['incidents', 'Incidentes'],
  ];
  const TAB_ICON = { overview: 'pulse', guia: 'shield', modules: 'modules', whitelist: 'key', messages: 'msg', config: 'sliders', backups: 'archive', incidents: 'alert' };
  // Subpáginas da Configuração (no Hub, abaixo de "Configuração").
  const CONFIG_GROUPS = [['geral', 'Geral e emergência'], ['entradas', 'Entradas'], ['protecao', 'Estrutura'], ['spam', 'Spam'], ['links', 'Links'], ['backup', 'Opções de backup'], ['access', 'Quem liga e desliga']];
  const GROUP_INTRO = {
    geral: 'Liga e desliga a proteção, define onde chegam os alertas e como o modo de emergência se comporta.',
    entradas: 'Detecta raids pela quantidade de pessoas entrando ao mesmo tempo e pela idade das contas.',
    protecao: 'Limites por pessoa. Quem passar de um deles dentro da janela de tempo é tratado como ataque (nuke).',
    spam: 'Flood, mensagens repetidas e menções em massa. Quem tem “Gerenciar mensagens” é ignorado.',
    links: 'Apaga links de golpe que imitam Discord, Nitro e Steam e, se quiser, convites para outros servidores.',
    backup: 'O bot salva a estrutura sozinho de tempos em tempos. Backups manuais nunca são apagados automaticamente.',
  };
  const SEV = { low: 'Baixa', medium: 'Média', high: 'Alta', critical: 'Crítica' };

  // ---------------------------------------------------------------- utilidades
  function el(tag, attrs = {}, ...kids) {
    const node = document.createElement(tag);
    const tr = !['textarea', 'code', 'pre'].includes(tag) && !(tag === 'option' && !('value' in (attrs || {})));
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v === false || v == null) continue;
      if (k === 'class') node.className = v;
      else if (k === 'text') node.textContent = v;
      else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
      else node.setAttribute(k, v === true ? '' : ['title', 'placeholder', 'aria-label'].includes(k) ? t_(v) : v);
    }
    for (const c of kids.flat(Infinity)) {
      if (c == null || c === false) continue;
      node.append(c instanceof Node ? c : document.createTextNode(tr ? t_(String(c)) : String(c)));
    }
    return node;
  }

  /** **negrito** e `código` sem innerHTML. */
  function rich(text) {
    const s = t_(String(text || ''));
    const frag = document.createDocumentFragment();
    let last = 0;
    for (const m of s.matchAll(/(\*\*[^*]+\*\*|`[^`]+`)/g)) {
      frag.append(s.slice(last, m.index));
      frag.append(m[0].startsWith('**') ? el('strong', {}, m[0].slice(2, -2)) : el('code', {}, m[0].slice(1, -1)));
      last = m.index + m[0].length;
    }
    frag.append(s.slice(last));
    return frag;
  }

  function ago(ms) {
    const s = Math.round((Date.now() - ms) / 1000);
    if (s < 60) return 'agora mesmo';
    const m = Math.round(s / 60);
    if (m < 60) return `há ${m} min`;
    const h = Math.round(m / 60);
    if (h < 48) return `há ${h} h`;
    return `há ${Math.round(h / 24)} dias`;
  }
  const fmtDate = (ms) => new Date(ms).toLocaleString(I18N.locale, { dateStyle: 'short', timeStyle: 'short' });

  function toast(text, kind = 'success') {
    const t = el('div', { class: `toast ${kind}`, role: kind === 'error' ? 'alert' : 'status' },
      el('span', {}, text),
      el('button', { class: 'toast-x', type: 'button', 'aria-label': 'Fechar', onclick: () => t.remove() }, '×'));
    document.getElementById('toasts').append(t);
    setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 250); }, kind === 'error' ? 7000 : 4500);
  }

  async function api(method, path, body) {
    const res = await fetch(path, {
      method,
      credentials: 'same-origin',
      headers: { 'X-Requested-With': 'vantis-dashboard', ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 401) {
      S.me = null;
      mount(viewLanding());
      throw new Error(data.error || 'Sessão expirada. Entre de novo.');
    }
    if (!res.ok) throw new Error(data.error || `Erro ${res.status}`);
    return data;
  }

  function mount(...nodes) {
    root.replaceChildren(...nodes.flat().filter(Boolean));
    afterMount(root);
  }

  // ---------------------------------------------------------------- movimento
  // Tudo respeita "reduzir movimento" do sistema: sem animação, o estado final aparece direto.
  const motionOK = () => !window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /** Conta um número de 0 até o valor (ease-out). */
  function countUp(node, to, { suffix = '', prefix = '', dur = 900, delay = 0 } = {}) {
    if (!motionOK() || !to) { node.textContent = `${prefix}${to}${suffix}`; return; }
    node.textContent = `${prefix}0${suffix}`;
    const run = (start) => {
      const step = (now) => {
        const t = Math.min(1, (now - start) / dur);
        node.textContent = `${prefix}${Math.round(to * (1 - Math.pow(1 - t, 3)))}${suffix}`;
        if (t < 1) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    };
    setTimeout(() => requestAnimationFrame(run), delay);
  }

  /** Revela elementos uma vez, quando entram na tela, em cascata. */
  const revealIO = 'IntersectionObserver' in window
    ? new IntersectionObserver((entries, obs) => {
        for (const e of entries) if (e.isIntersecting) { e.target.classList.add('in'); obs.unobserve(e.target); }
      }, { rootMargin: '0px 0px -6% 0px' })
    : null;
  const REVEAL = 'main .summary, main .stats, main .act-card, main .signal-card, main .practice-card, main .module, main .set-card, main .inc-list > *, main .sess-list > *, main .hero, main .module-area > h2, main .picker-head';

  function afterMount(scope) {
    if (!motionOK()) return;
    if (S.skipReveal) { S.skipReveal = false; return; }
    // números com data-count contam do zero
    scope.querySelectorAll('[data-count]').forEach((n, i) => {
      countUp(n, Number(n.dataset.count), { suffix: n.dataset.suffix || '', prefix: n.dataset.prefix || '', delay: 120 + i * 60 });
    });
    // cascata de entrada (por grupo de irmãos, até 8 passos)
    if (revealIO) {
      const seen = new Map();
      scope.querySelectorAll(REVEAL).forEach((node) => {
        const parent = node.parentElement;
        const i = seen.get(parent) || 0;
        seen.set(parent, i + 1);
        node.classList.add('reveal');
        node.style.setProperty('--d', `${Math.min(i, 8) * 55}ms`);
        revealIO.observe(node);
      });
    }
  }

  /** Campo de "rede" com uma varredura de radar que acende os nós ao passar. */
  function radarField(cls = 'radar') {
    const canvas = el('canvas', { class: cls, 'aria-hidden': 'true' });
    const ctx = canvas.getContext('2d');
    let W = 0; let H = 0; let nodes = []; let edges = []; let raf = 0; let sweep = 0.15; let last = 0;
    let seed = 20261130;
    const rnd = () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647; };
    function build() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      W = canvas.clientWidth; H = canvas.clientHeight;
      if (!W || !H) return;
      canvas.width = W * dpr; canvas.height = H * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      seed = 20261130;
      const n = Math.max(22, Math.min(70, Math.round((W * H) / 12000)));
      nodes = Array.from({ length: n }, () => ({ x: rnd() * W, y: rnd() * H, p: rnd() * 6.28 }));
      edges = [];
      for (let i = 0; i < nodes.length; i++) for (let j = i + 1; j < nodes.length; j++) {
        const d = Math.hypot(nodes[i].x - nodes[j].x, nodes[i].y - nodes[j].y);
        if (d < 150) edges.push([i, j, d]);
      }
    }
    function draw(sx, t = 0) {
      ctx.clearRect(0, 0, W, H);
      const band = 160;
      const glow = (x) => (sx < 0 ? 0 : Math.max(0, 1 - Math.abs(x - sx) / band));
      for (const [i, j, d] of edges) {
        const a = nodes[i]; const b = nodes[j];
        const g = Math.max(glow(a.x), glow(b.x));
        ctx.strokeStyle = `rgba(${g > 0.02 ? '232,64,74' : '150,110,108'}, ${(1 - d / 150) * 0.12 + g * 0.5})`;
        ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
      }
      for (const nd of nodes) {
        const g = glow(nd.x);
        const twinkle = 0.35 + 0.25 * Math.sin(t / 900 + nd.p);
        ctx.beginPath(); ctx.arc(nd.x, nd.y, g > 0.3 ? 2.6 : 1.7, 0, 7);
        ctx.fillStyle = g > 0.1 ? `rgba(255,138,145,${0.5 + g * 0.5})` : `rgba(160,120,118,${twinkle})`;
        ctx.fill();
      }
      if (sx >= 0) {
        const grad = ctx.createLinearGradient(sx - band, 0, sx + band, 0);
        grad.addColorStop(0, 'rgba(232,64,74,0)');
        grad.addColorStop(0.5, 'rgba(232,64,74,0.10)');
        grad.addColorStop(1, 'rgba(232,64,74,0)');
        ctx.fillStyle = grad; ctx.fillRect(sx - band, 0, band * 2, H);
        ctx.strokeStyle = 'rgba(255,138,145,0.35)';
        ctx.beginPath(); ctx.moveTo(sx, 0); ctx.lineTo(sx, H); ctx.stroke();
      }
    }
    function frame(t) {
      if (!document.contains(canvas)) { cancelAnimationFrame(raf); return; }
      if (document.hidden) { raf = requestAnimationFrame(frame); return; }
      if (!W) build();
      const dt = last ? Math.min(t - last, 60) : 16; last = t;
      sweep = (sweep + dt * 0.00012) % 1.6; // 0..1 varre, 1..1.6 pausa
      draw(sweep <= 1 ? sweep * W : -999, t);
      raf = requestAnimationFrame(frame);
    }
    const onResize = () => { if (!document.contains(canvas)) { window.removeEventListener('resize', onResize); return; } W = 0; };
    window.addEventListener('resize', onResize);
    requestAnimationFrame(() => { build(); if (motionOK()) raf = requestAnimationFrame(frame); else draw(W * 0.62); });
    return canvas;
  }

  const LOGO = () => el('img', { class: 'brand-mark', src: '/vantis.webp', alt: '', 'aria-hidden': 'true' });

  // Ícones de traço (SVG), sem emoji.
  const ICONS = {
    servers: 'M4 4.5h16v6H4zM4 13.5h16v6H4zM7.5 7.5h.01M7.5 16.5h.01',
    store: 'M5.5 8h13l-1.2 12H6.7L5.5 8zM9 8V7a3 3 0 0 1 6 0v1',
    pay: 'M3 6.5h18v11H3zM3 10.5h18M7 14.5h4',
    lock: 'M7 11V8a5 5 0 0 1 10 0v3M5.5 11h13v9.5h-13zM12 15v2.5',
    left: 'M14.5 6l-6 6 6 6',
    right: 'M9.5 6l6 6-6 6',
    chev: 'M7 10l5 5 5-5',
    pulse: 'M3 12h4l2.5-6 4 12 2.5-6H21',
    modules: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
    sliders: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 5v4M9 15v4',
    archive: 'M3 4.5h18v4H3zM5 8.5v11h14v-11M9.5 12.5h5',
    alert: 'M12 3.5l9.5 16.5h-19L12 3.5zM12 10v4.5M12 17.5h.01',
    search: 'M10.5 4a6.5 6.5 0 1 1 0 13 6.5 6.5 0 0 1 0-13zM15.5 15.5L20 20',
    shield: 'M12 3l7.5 3v5.5c0 4.5-3.2 8-7.5 9.5-4.3-1.5-7.5-5-7.5-9.5V6L12 3z',
    door: 'M5 21V4h10v17M15 6.5h4V21M11.5 12.5h.01M3 21h18',
    eye: 'M2.5 12s3.5-6.5 9.5-6.5S21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12zM12 9.5a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5z',
    bot: 'M6 8.5h12v10H6zM12 4.5v4M9.5 13h.01M14.5 13h.01M3.5 12.5v3M20.5 12.5v3',
    key: 'M14.5 4a5.5 5.5 0 1 1-4.9 8L4 17.6V20h3v-2h2v-2h2l1.1-1.1M16 8.5h.01',
    undo: 'M9 8H4V3M4.5 8A8 8 0 1 1 6 17.5',
    gear: 'M12 4.5l1.8 1.1 2.1-.3.9 1.9 1.9.9-.3 2.1L19.5 12l-1.1 1.8.3 2.1-1.9.9-.9 1.9-2.1-.3L12 19.5l-1.8-1.1-2.1.3-.9-1.9-1.9-.9.3-2.1L4.5 12l1.1-1.8-.3-2.1 1.9-.9.9-1.9 2.1.3L12 4.5zM12 9.5a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5z',
    link: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1',
    mail: 'M4 6.5h16v11H4zM4 7l8 6 8-6',
    restore: 'M4 12a8 8 0 1 0 2.3-5.7M4 4v4.5h4.5M12 8v4l3 2',
    users: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 20a6.5 6.5 0 0 1 13 0M16 4.3a3.5 3.5 0 0 1 0 6.4M18 14.5a6.5 6.5 0 0 1 3.5 5.5',
    msg: 'M4 5h16v11H9l-5 4V5zM8 9.5h8M8 12.5h5',
  };
  function icon(name, cls = 'ico') {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('class', cls); svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('aria-hidden', 'true');
    const p = document.createElementNS(ns, 'path');
    p.setAttribute('d', ICONS[name]);
    svg.append(p);
    return svg;
  }

  /** Foto de perfil: se o link falhar, cai no avatar padrão do Discord. */
  function avatarImg(user, cls) {
    const img = el('img', { class: cls, src: user.avatarUrl, alt: '', 'aria-hidden': 'true' });
    img.addEventListener('error', () => {
      const fallback = `https://cdn.discordapp.com/embed/avatars/${Number((BigInt(user.id) >> 22n) % 6n)}.png`;
      if (img.src !== fallback) img.src = fallback;
    }, { once: true });
    return img;
  }

  const HUB_KEY = 'vs_hub';
  const hubCompact = () => localStorage.getItem(HUB_KEY) === 'icons';

  /** Hub: navegação principal à esquerda. Dentro de um servidor, mostra o seletor e as seções dele. */
  function hub() {
    const inGuild = Boolean(S.data && S.guildId);
    const where = S.appealsView ? 'appeals' : S.ownerView ? 'pay' : S.commandsView ? 'commands' : (S.accountView ? 'account' : (inGuild ? null : 'servers'));
    const item = (id, href, label, ico, extra) => el('a', {
      class: `hub-item${where === id ? ' active' : ''}`, href, title: label, 'aria-current': where === id ? 'page' : null,
    }, icon(ico), el('span', { class: 'hub-label' }, label), extra || null);
    const toggle = el('button', { class: 'hub-toggle', type: 'button' });
    const paintToggle = () => {
      const c = hubCompact();
      toggle.replaceChildren(icon(c ? 'right' : 'left'));
      toggle.title = c ? 'Mostrar ícones com legenda' : 'Mostrar só os ícones';
      toggle.setAttribute('aria-pressed', String(c));
      toggle.setAttribute('aria-label', toggle.title);
    };
    paintToggle();
    toggle.addEventListener('click', () => {
      localStorage.setItem(HUB_KEY, hubCompact() ? 'full' : 'icons');
      document.querySelector('.shell')?.classList.toggle('compact', hubCompact());
      paintToggle();
    });
    return el('aside', { class: 'hub', 'aria-label': 'Hub' },
      el('a', { class: 'hub-brand', href: '#/', title: 'VANTIS SECURITY' }, LOGO(),
        el('span', { class: 'hub-label hub-brand-text' }, 'VANTIS', el('small', {}, 'Hub'))),
      canSeeMod() ? productSwitch() : null,
      inGuild ? (isMod() ? modGuildNav() : guildNav()) : null,
      el('nav', { class: 'hub-group', 'aria-label': 'Hub' },
        el('p', { class: 'hub-title hub-label' }, 'Hub'),
        item('servers', '#/', 'Servidores', 'servers'),
        where === 'servers' ? serversSub() : null,
        item('commands', '#/comandos', 'Comandos', 'msg'),
        where === 'commands' ? commandsSub() : null,
        item('appeals', '#/recursos', 'Meu painel', 'users'),
        item('store', '/loja', 'Loja', 'store')),
      S.me.isOwner
        ? el('nav', { class: 'hub-group owner', 'aria-label': 'Somente para o dono' },
            el('p', { class: 'hub-title' }, icon('lock', 'ico tiny'), el('span', { class: 'hub-label' }, 'Somente dono')),
            item('pay', '#/pagamento', 'Pagamento', 'pay'),
            S.ownerView ? el('div', { class: 'hub-sub' }, OWNER_TABS.map(([id, label]) => el('a', { class: `hub-subitem${S.ownerTab === id ? ' active' : ''}`, href: `#/pagamento/${id}`, 'aria-current': S.ownerTab === id ? 'page' : null }, label))) : null)
        : null,
      el('div', { class: 'hub-foot' }, hubAccount(), toggle));
  }

  /** Subitens de "Servidores": cada servidor, com a situação no produto aberto. */
  function serversSub() {
    const guilds = S.me.guilds || [];
    const mod = isMod();
    const MAX = 8;
    return el('div', { class: 'hub-sub' },
      guilds.slice(0, MAX).map((g) => {
        const lic = mod ? g.modLicense : g.license;
        const st = !mod && g.lockdown ? 'alert' : lic?.active ? 'ok' : 'off';
        const tip = !mod && g.lockdown ? 'Em emergência' : lic?.active ? (mod ? 'Mod ativo' : 'Protegido') : 'Sem assinatura';
        return el('a', { class: 'hub-subitem with-dot', href: mod ? `#/g/${g.id}/m/overview` : `#/g/${g.id}/overview`, title: `${g.name} · ${tip}` },
          el('span', { class: `dot ${st}`, 'aria-hidden': 'true' }), el('span', { class: 'sub-name' }, g.name));
      }),
      guilds.length > MAX ? el('a', { class: 'hub-subitem more', href: '#/' }, `+${guilds.length - MAX} servidores`) : null,
      S.me.inviteUrl ? el('a', { class: 'hub-subitem add', href: S.me.inviteUrl, target: '_blank', rel: 'noopener' }, '+ Adicionar servidor') : null);
  }

  /** Grupos da página Comandos, na mesma ordem em que aparecem nela. */
  const cmdSlug = (product, group) => `${product}-${fold(group).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}`;
  function commandGroups() {
    const all = (S.commands || []).filter((c) => (c.product === 'security' || canSeeMod()) && (S.cmdProduct === 'all' || !S.cmdProduct || c.product === S.cmdProduct));
    const seen = new Map();
    for (const c of all) {
      const k = cmdSlug(c.product, c.group);
      if (!seen.has(k)) seen.set(k, { slug: k, group: c.group, product: c.product, n: 0 });
      seen.get(k).n++;
    }
    return [...seen.values()];
  }
  function commandsSub() {
    const groups = commandGroups();
    if (!groups.length) return null;
    const split = new Set(groups.map((g) => g.product)).size > 1;
    const out = [];
    let last = null;
    for (const g of groups) {
      if (split && g.product !== last) out.push(el('span', { class: `hub-subhead ${g.product}` }, g.product === 'mod' ? 'Mod' : 'Security'));
      last = g.product;
      out.push(el('a', {
        class: `hub-subitem with-n${S.cmdGroup === g.slug ? ' active' : ''}`, href: `#/comandos/${g.slug}`, 'aria-current': S.cmdGroup === g.slug ? 'true' : null,
      }, el('span', { class: 'sub-name' }, g.group), el('span', { class: 'sub-n' }, String(g.n))));
    }
    return el('div', { class: 'hub-sub' }, out);
  }

  /** Security | Mod: cada produto tem as próprias seções no Hub. */
  function productSwitch() {
    const go = (product) => {
      if (S.product === product) return;
      if (Object.keys(S.dirty).length || Object.keys(S.modDirty).length) { toast('Salve ou descarte as alterações antes de trocar.', 'error'); return; }
      S.product = product;
      localStorage.setItem('vs_product', product);
      const id = S.guildId;
      S.data = null;
      if (id) location.hash = product === 'mod' ? `#/g/${id}/m/overview` : `#/g/${id}/overview`;
      else route();
    };
    const b = (product, label, ico) => el('button', {
      class: `pswitch-btn${S.product === product ? ' on' : ''}`, type: 'button', title: product === 'mod' ? 'VANTIS Mod: moderação' : 'VANTIS Security: anti-raid',
      'aria-pressed': String(S.product === product), onclick: () => go(product),
    }, icon(ico), el('span', { class: 'hub-label' }, label));
    return el('div', { class: `pswitch${S.product === 'mod' ? ' is-mod' : ''}`, role: 'group', 'aria-label': 'Produto' },
      el('span', { class: 'pswitch-thumb', 'aria-hidden': 'true' }),
      b('security', 'Security', 'shield'), b('mod', 'Mod', 'users'));
  }

  /** Cartão da conta no pé do Hub: foto, nome e situação do plano (abre a Assinatura). */
  function hubAccount() {
    const u = S.me.user;
    const acc = S.me.account || {};
    const status = acc.owner ? 'Dono do bot' : acc.active ? `${acc.label} · ${daysLeft(acc.expiresAt)}d` : 'Sem plano';
    return el('a', { class: `hub-account${S.accountView ? ' active' : ''}`, href: '#/assinatura', title: `Assinatura de @${u.username}` },
      avatarImg(u, 'hub-avatar'),
      el('span', { class: 'hub-label hub-account-text' }, el('b', {}, u.globalName || u.username),
        el('small', { class: acc.owner || acc.active ? 'ok' : 'off' }, status)));
  }

  /** Seletor de servidor + seções do servidor aberto. */
  function guildNav() {
    const d = S.data;
    const crit = d.incidents ? d.incidents.filter((i) => i.severity === 'critical' && i.at > Date.now() - 86_400_000).length : 0;
    const list = el('div', { class: 'switcher-list', role: 'menu', hidden: true },
      (S.me.guilds || []).map((g) => el('a', {
        class: `switcher-row${g.id === S.guildId ? ' current' : ''}`, role: 'menuitem', href: `#/g/${g.id}/overview`,
      }, guildIco(g), el('span', { class: 'grow' }, g.name),
        el('span', { class: `dot ${g.lockdown ? 'alert' : g.license?.active ? 'ok' : 'off'}`, title: g.lockdown ? 'Em emergência' : g.license?.active ? 'Protegido' : 'Sem assinatura' }))),
      el('a', { class: 'switcher-row all', role: 'menuitem', href: '#/' }, icon('servers'), el('span', {}, 'Todos os servidores')));
    const btn = el('button', { class: 'switcher', type: 'button', 'aria-haspopup': 'menu', 'aria-expanded': 'false', title: `Servidor: ${d.guild.name}` },
      guildIco(d.guild),
      el('span', { class: 'hub-label switcher-name' }, el('small', {}, 'Servidor'), d.guild.name),
      el('span', { class: 'hub-label' }, icon('chev', 'ico tiny')));
    const close = () => { list.hidden = true; btn.setAttribute('aria-expanded', 'false'); document.removeEventListener('click', onDoc); };
    const onDoc = (e) => { if (!wrap.contains(e.target)) close(); };
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (list.hidden) { list.hidden = false; btn.setAttribute('aria-expanded', 'true'); document.addEventListener('click', onDoc); list.querySelector('a')?.focus(); }
      else close();
    });
    list.addEventListener('keydown', (e) => { if (e.key === 'Escape') { close(); btn.focus(); } });
    const wrap = el('div', { class: 'switcher-wrap' }, btn, list);

    return el('nav', { class: 'hub-group guild', 'aria-label': 'Servidor' }, wrap, sectorNav({ incidents: crit }));
  }

  // ---------------------------------------------------------------- setores
  const inMod = () => S.data?.product === 'mod';
  const modOnlyHere = () => (S.me.guilds || []).some((g) => g.id === S.guildId && g.modOnly);
  const pageHref = (id) => `#/g/${S.guildId}/${inMod() ? 'm/' : ''}${id}`;
  const curPage = () => (inMod() ? S.modSection || S.modFeat || S.modTab : S.section || S.tab);
  const curSector = () => (inMod() ? S.modSector : S.sector);
  function pageInfo(id) {
    if (!inMod()) {
      const t = TABS.find(([x]) => x === id) || CONFIG_GROUPS.find(([x]) => x === id);
      return t && { id, name: t[1], icon: TAB_ICON[id] || (id === 'access' ? 'users' : 'sliders'), desc: PAGE_DESC[id] || GROUP_INTRO[id] || '' };
    }
    if (id === 'whitelist' && modOnlyHere()) return null;
    const t = MOD_TABS.find(([x]) => x === id); if (t) return { id, name: t[1], icon: MOD_TAB_ICON[id], desc: PAGE_DESC[id] || '' };
    const c = MOD_GROUPS.find(([x]) => x === id); if (c) return { id, name: c[1], icon: 'sliders', desc: S.data.spec?.[id]?.description || '' };
    const x = S.data.features?.find((y) => y.id === id); return x ? { id, name: x.name, icon: x.icon, desc: x.desc, feat: x } : null;
  }
  /** Setores do produto aberto. Função nova que ninguém encaixou num setor aparece em "Início". */
  function sectors() {
    const list = inMod() ? MOD_SECTORS : SECTORS; const used = new Set(list.flatMap((x) => x[4]));
    const lost = inMod() ? (S.data.features || []).map((x) => x.id).filter((x) => !used.has(x)) : [];
    return list.map(([id, name, ico, desc, pages]) => ({ id, name, icon: ico, desc, pages: [...pages, ...(id === 'inicio' ? lost : [])].map(pageInfo).filter(Boolean) }));
  }
  const sectorOf = (page) => sectors().find((x) => x.pages.some((p) => p.id === page));
  const sectorHref = (x) => pageHref(x.id === 'inicio' ? 'overview' : `s_${x.id}`);
  function sectorNav(badges) {
    if (S.data.locked || S.data.limited) return el('a', { class: 'hub-item active', href: pageHref('overview'), 'aria-current': 'page' }, icon('pulse'), el('span', { class: 'hub-label' }, 'Situação'));
    const at = curSector() || sectorOf(curPage())?.id; const page = curSector() ? null : curPage();
    const badge = (n) => (n ? el('span', { class: 'hub-badge', 'aria-label': `${n} para ver` }, String(n)) : null);
    return sectors().map((x) => {
      const open = x.id === at; const here = curSector() === x.id;
      return [
        el('a', { class: `hub-item${open ? (page ? ' within' : ' active') : ''}`, href: sectorHref(x), title: x.name, 'aria-current': here ? 'page' : null }, icon(x.icon), el('span', { class: 'hub-label' }, x.name), badge(x.pages.reduce((n, p) => n + (badges[p.id] || 0), 0))),
        open ? el('div', { class: 'hub-sub feat-sub-nav' }, x.pages.map((p) => el('a', { class: `hub-subitem${page === p.id ? ' active' : ''}`, href: pageHref(p.id), 'aria-current': page === p.id ? 'page' : null }, p.feat ? el('span', { class: `dot ${p.feat.on ? 'ok' : 'off'}`, 'aria-hidden': 'true' }) : null, p.name, badges[p.id] ? ` (${badges[p.id]})` : ''))) : null,
      ];
    });
  }
  /** Caminho de volta para o setor, no alto de cada página. */
  function sectorBack() {
    if (S.data.locked || S.data.limited || curSector()) return null;
    const x = sectorOf(curPage());
    if (x?.id === 'inicio') return el('nav', { class: 'chips home-pages', 'aria-label': 'Páginas do início' }, x.pages.map((p) => el('a', { class: 'chip', href: pageHref(p.id), 'aria-current': p.id === curPage() ? 'page' : null }, p.name)));
    return x ? el('div', { class: 'feat-crumb' }, el('a', { href: sectorHref(x) }, x.name), ' / ', pageInfo(curPage()).name) : null;
  }
  function sectorCrumbs() {
    if (S.data.locked || S.data.limited) return [el('span', {}, 'Situação')];
    if (curSector()) return [el('span', {}, sectors().find((x) => x.id === curSector()).name)];
    const x = sectorOf(curPage()); const p = pageInfo(curPage());
    return [x && x.id !== 'inicio' ? el('a', { href: sectorHref(x) }, x.name) : null, p ? el('span', {}, p.name) : null].filter(Boolean);
  }
  function viewSector() {
    const x = sectors().find((y) => y.id === curSector()); const ids = new Set(x.pages.map((p) => p.id));
    const card = (p) => (p.feat ? featTile(p.feat, () => (inMod() ? renderModGuild() : null)) : el('article', { class: 'module page-card' },
      el('div', { class: 'module-head' }, el('span', { class: 'module-ico' }, icon(p.icon))), el('h3', {}, p.name), el('p', {}, p.desc),
      el('div', { class: 'module-foot' }, el('span', { class: 'module-state' }, ''), el('a', { href: pageHref(p.id), 'aria-label': `Abrir ${p.name}` }, 'Abrir'))));
    const quick = (inMod() ? modModuleSections : moduleSections)(ids);
    return [pageHead(x.name, x.desc),
      el('section', { class: 'module-area' }, quick.length ? el('h2', {}, 'Páginas deste setor') : null, el('div', { class: 'module-grid' }, x.pages.map(card))),
      quick.length ? el('section', { class: 'module-area' }, el('h2', {}, 'Liga e desliga rápido'), el('div', { class: 'module-grid' }, quick)) : null];
  }

  /** Tela logada: Hub à esquerda, barra de cima e conteúdo à direita. */
  function shell(...nodes) {
    return el('div', { class: `shell${hubCompact() ? ' compact' : ''}` }, hub(), el('div', { class: 'shell-main' }, ...nodes));
  }

  function guildIco(g) {
    if (g.iconUrl) return el('img', { class: 'guild-ico', src: g.iconUrl, alt: '' });
    return el('span', { class: 'guild-ico', 'aria-hidden': 'true' }, g.name.split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase());
  }

  // Mesma rede de pontos da tela de entrada do site.
  function networkBackdrop() {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('class', 'net');
    svg.setAttribute('viewBox', '0 0 1200 800');
    svg.setAttribute('preserveAspectRatio', 'xMidYMid slice');
    svg.setAttribute('aria-hidden', 'true');
    let seed = 11;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    const pts = Array.from({ length: 46 }, () => [rnd() * 1200, rnd() * 800]);
    const g = document.createElementNS(ns, 'g');
    pts.forEach(([x1, y1], i) => {
      pts.slice(i + 1).forEach(([x2, y2]) => {
        const d = Math.hypot(x2 - x1, y2 - y1);
        if (d > 190) return;
        const l = document.createElementNS(ns, 'line');
        Object.entries({ x1, y1, x2, y2 }).forEach(([k, v]) => l.setAttribute(k, v.toFixed(1)));
        l.style.setProperty('--len', d.toFixed(0));
        l.style.animationDelay = `${(x1 / 1200) * 1.4}s`;
        g.append(l);
      });
    });
    pts.forEach(([cx, cy]) => {
      const c = document.createElementNS(ns, 'circle');
      c.setAttribute('cx', cx.toFixed(1)); c.setAttribute('cy', cy.toFixed(1)); c.setAttribute('r', '2.2');
      g.append(c);
    });
    svg.append(g);
    return svg;
  }

  // ---------------------------------------------------------------- diálogos
  const dlg = document.getElementById('modal');
  function openDialog({ title, body, actions, wide = false }) {
    document.getElementById('modal-title').textContent = t_(title);
    document.getElementById('modal-body').replaceChildren(...[body].flat().filter(Boolean));
    document.getElementById('modal-actions').replaceChildren(...actions);
    dlg.classList.toggle('wide', wide);
    if (!dlg.open) dlg.showModal();
    return () => dlg.open && dlg.close();
  }

  function confirmBox({ title, text, ok = 'Confirmar', danger = true }) {
    return new Promise((resolve) => {
      let close;
      const yes = el('button', { class: danger ? 'btn danger' : 'btn', type: 'button', onclick: () => { close(); resolve(true); } }, ok);
      const no = el('button', { class: 'btn ghost', type: 'button', onclick: () => { close(); resolve(false); } }, 'Cancelar');
      close = openDialog({ title, body: el('p', {}, rich(text)), actions: [no, yes] });
      dlg.addEventListener('cancel', () => resolve(false), { once: true });
      yes.focus();
    });
  }

  // ---------------------------------------------------------------- estrutura
  function topbar() {
    const inGuild = Boolean(S.data);
    const crumbs = [];
    if (inGuild && S.data.product === 'mod') {
      crumbs.push(el('a', { href: `#/g/${S.guildId}/m/overview` }, S.data.guild.name), el('span', { class: 'crumb-tag mod' }, 'Mod'));
      crumbs.push(...sectorCrumbs());
    } else if (inGuild) {
      crumbs.push(el('a', { href: `#/g/${S.guildId}/overview` }, S.data.guild.name));
      crumbs.push(...sectorCrumbs());
    } else {
      crumbs.push(el('span', {}, S.appealsView ? 'Meu painel' : S.ownerView ? 'Pagamento' : S.commandsView ? 'Comandos' : S.accountView ? 'Assinatura' : 'Servidores'));
      if (S.ownerView) { crumbs.push(el('span', { class: 'crumb-tag' }, 'somente dono')); const t = OWNER_TABS.find(([id]) => id === S.ownerTab); if (t) crumbs.push(el('span', {}, t[1])); }
    }
    const trail = el('nav', { class: 'crumbs', 'aria-label': 'Você está em' },
      crumbs.map((c, i) => [i ? el('span', { class: 'crumb-sep', 'aria-hidden': 'true' }, '/') : null, c]));
    const search = el('button', { class: 'search-btn', type: 'button', onclick: openPalette, 'aria-keyshortcuts': 'Control+K' },
      icon('search'), el('span', { class: 'search-text' }, 'Buscar'), el('kbd', {}, 'Ctrl K'));
    return el('header', { class: 'topbar' }, trail, search, profileMenu());
  }

  function profileMenu() {
    const u = S.me.user;
    const name = u.globalName || u.username;
    const avatar = (cls) => avatarImg(u, cls);
    const btn = el('button', { class: 'profile-btn', type: 'button', 'aria-haspopup': 'menu', 'aria-expanded': 'false', 'aria-controls': 'profile-menu' },
      avatar('avatar'), el('span', { class: 'profile-name', 'aria-hidden': 'true' }, name), el('span', { class: 'chev', 'aria-hidden': 'true' }),
      el('span', { class: 'sr-only' }, `Menu da conta de ${name}`));
    const menu = el('div', { class: 'menu', id: 'profile-menu', role: 'menu', 'aria-label': 'Conta', hidden: true },
      el('div', { class: 'menu-head' }, avatar('avatar lg'),
        el('div', {}, el('b', {}, name), el('small', {}, `@${u.username}`), el('span', { class: 'role-tag' }, S.me.isOwner ? 'Dono do bot' : (S.me.guilds || []).length ? 'Administrador' : 'Membro'))),
      el('a', { role: 'menuitem', href: '#/recursos' }, 'Meu painel'),
      el('a', { role: 'menuitem', href: '#/assinatura' }, 'Assinatura'),
      el('a', { role: 'menuitem', href: '#/' }, 'Trocar de servidor'),
      el('a', { role: 'menuitem', href: S.me.inviteUrl, target: '_blank', rel: 'noopener' }, 'Adicionar o bot a outro servidor'),
      el('div', { class: 'menu-sep', role: 'separator' }),
      el('div', { class: 'menu-langs', role: 'group', 'aria-label': 'Idioma' }, Object.entries(I18N.LANGS).map(([id, label]) => el('button', { role: 'menuitem', type: 'button', lang: id, class: id === I18N.lang ? 'on' : '', 'aria-current': id === I18N.lang ? 'true' : null, title: label, onclick: () => I18N.set(id) }, id.toUpperCase()))),
      el('div', { class: 'menu-sep', role: 'separator' }),
      el('button', { role: 'menuitem', type: 'button', class: 'danger-item', onclick: logout }, 'Sair'));
    const wrap = el('div', { class: 'profile' }, btn, menu);
    const items = () => [...menu.querySelectorAll('[role=menuitem]')];
    const onDoc = (e) => { if (!wrap.contains(e.target)) close(); };
    const onKey = (e) => {
      const list = items();
      const i = list.indexOf(document.activeElement);
      if (e.key === 'Escape') { e.preventDefault(); close(); btn.focus(); }
      else if (e.key === 'ArrowDown') { e.preventDefault(); list[(i + 1) % list.length].focus(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); list[(i - 1 + list.length) % list.length].focus(); }
      else if (e.key === 'Tab') close();
    };
    function open() {
      menu.hidden = false; btn.setAttribute('aria-expanded', 'true');
      document.addEventListener('click', onDoc); menu.addEventListener('keydown', onKey);
      items()[0].focus();
    }
    function close() {
      menu.hidden = true; btn.setAttribute('aria-expanded', 'false');
      document.removeEventListener('click', onDoc); menu.removeEventListener('keydown', onKey);
    }
    btn.addEventListener('click', (e) => { e.stopPropagation(); menu.hidden ? open() : close(); });
    menu.addEventListener('click', (e) => { if (e.target.closest('[role=menuitem]')) close(); });
    return wrap;
  }

  function footer() {
    return el('footer', { class: 'site-foot' },
      el('span', {}, 'VANTIS · Security — painel de proteção do servidor'),
      el('span', {}, 'beyond the invisible network.'));
  }

  const loading = (text) => el('main', { class: 'page skeleton-page', 'aria-busy': 'true' },
    el('p', { class: 'sr-only', role: 'status' }, text),
    el('div', { class: 'sk sk-title' }), el('div', { class: 'sk sk-line' }),
    el('div', { class: 'sk-grid' }, el('div', { class: 'sk sk-card' }), el('div', { class: 'sk sk-card' }), el('div', { class: 'sk sk-card' })),
    el('div', { class: 'sk sk-block' }));

  // ---------------------------------------------------------------- entrada
  const loginHref = () => (/^#\/[\w\-/]+$/.test(location.hash) ? `/login?next=${encodeURIComponent(`/${location.hash}`)}` : '/login');

  /** Página inicial: o que o bot faz, planos e dúvidas. */
  function landingSections() {
    const FEATURES = [
      ['shield', 'Para ataques sozinho', 'Pune quem ataca, desfaz o estrago e tranca o servidor em segundos.'],
      ['restore', 'Recupera o servidor', 'Salva canais, cargos e permissões e recria tudo depois do ataque.'],
      ['link', 'Barra golpes', 'Apaga links falsos de Nitro, Discord e Steam antes do clique.'],
      ['users', 'Modera o dia a dia', 'Com o Mod: palavrões, spam, imagens impróprias, punições e logs.'],
    ];
    const STEPS = [['Entre com o Discord', 'Não precisa criar senha.'], ['Adicione o bot', 'E arraste o cargo dele para o topo.'], ['Siga o guia', 'Cinco passos, poucos minutos.']];
    const ROWS = [
      ['Anti-raid e anti-nuke', 1, 0], ['Backup e restauração', 1, 0], ['Modo de emergência', 1, 0], ['Links de golpe', 1, 0],
      ['Filtros de mensagens', 0, 1], ['Anti-nudez e anti-gore com IA', 0, 1], ['Punições, warns e recursos', 0, 1], ['Logs e verificação de membros', 0, 1],
    ];
    const FAQ = [
      ['O bot lê minhas mensagens?', 'Ele analisa as mensagens na hora para achar spam, golpes e quebras de regra. O texto completo não fica guardado no nosso banco de dados. Veja os detalhes nos Termos.'],
      ['Por que ele pede Administrador?', 'Para conseguir tirar cargos de quem ataca, trancar canais e recriar o que foi apagado. Sem isso, parte da proteção não funciona.'],
      ['Quantos servidores um plano protege?', 'Até 3 servidores em que você é Owner do Servidor ou administrador. Dá para comprar vagas a mais.'],
      ['Ele recupera mensagens apagadas?', 'Não. O backup guarda canais, cargos e permissões, mas não as mensagens.'],
      ['Posso desistir da compra?', 'Sim, em até 7 dias. Depois de um reembolso, a conta fica 2 semanas sem poder comprar.'],
      ['Ele impede todo ataque?', 'Nenhum bot garante isso. O VANTIS reage rápido e ajuda a recuperar o que foi perdido.'],
    ];
    const yes = (v) => el('td', { class: v ? 'yes' : 'no' }, v ? 'Sim' : 'Não');
    const compare = el('div', { class: 'land-compare', hidden: true });
    // Preços de verdade; o Mod e o combo só aparecem se estiverem à venda.
    fetch('/api/store/plans').then((r) => r.json()).then((info) => {
      const price = (product) => info.plans.find((p) => p.product === product && p.period === 'monthly' && !p.extra)?.label;
      const cols = [['security', 'Security'], ['mod', 'Mod'], ['combo', 'Combo']].filter(([id]) => price(id));
      const has = (id, sec, mod) => (id === 'combo' ? 1 : id === 'mod' ? mod : sec);
      compare.replaceChildren(el('table', {},
        el('thead', {}, el('tr', {}, el('th', { scope: 'col' }, 'Recurso'), cols.map(([, n]) => el('th', { scope: 'col' }, n)))),
        el('tbody', {}, ROWS.filter((r) => cols.some(([id]) => has(id, r[1], r[2]))).map((r) => el('tr', {}, el('th', { scope: 'row' }, r[0]), cols.map(([id]) => yes(has(id, r[1], r[2]))))),
          el('tr', { class: 'price' }, el('th', { scope: 'row' }, 'Por mês'), cols.map(([id]) => el('td', {}, price(id)))))));
      compare.hidden = false;
    }).catch(() => {});
    const sec = (id, title, ...kids) => el('section', { class: 'land-sec', id }, el('h2', {}, title), kids);
    return el('div', { class: 'landing' },
      sec('como-funciona', 'O que o VANTIS faz', el('div', { class: 'land-grid' }, FEATURES.map(([ico, t, d]) => el('article', {}, el('span', { class: 'module-ico' }, icon(ico)), el('h3', {}, t), el('p', {}, d))))),
      sec('comecar', 'Como começar', el('ol', { class: 'land-steps' }, STEPS.map(([t, d]) => el('li', {}, el('b', {}, t), el('span', {}, d))))),
      sec('planos', 'Compare os planos', compare, el('a', { class: 'btn', href: '/loja' }, 'Ver todos os planos')),
      sec('duvidas', 'Dúvidas comuns', el('div', { class: 'land-faq' }, FAQ.map(([q, a]) => el('details', {}, el('summary', {}, q), el('p', {}, a))))),
      el('footer', { class: 'land-foot' }, el('a', { class: 'btn discord', href: loginHref() }, 'Entrar com Discord'), el('a', { href: '/status' }, 'Status'), el('a', { href: '/termos' }, 'Termos de uso')));
  }

  const viewLanding = () => [viewGate(), landingSections()];

  function viewGate() {
    const params = new URLSearchParams(location.search);
    const erro = params.get('erro');
    if (erro) history.replaceState(null, '', '/');
    const errText = {
      cancelado: 'O login foi cancelado no Discord. Clique em Entrar com Discord para tentar de novo.',
      estado: 'O login expirou ou foi aberto em outra aba. Clique em Entrar com Discord de novo.',
      oauth: 'O Discord recusou o login. Tente de novo em alguns segundos.',
    }[erro];
    const discordIco = () => {
      const ns = 'http://www.w3.org/2000/svg';
      const svg = document.createElementNS(ns, 'svg');
      svg.setAttribute('class', 'btn-discord-ico'); svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('aria-hidden', 'true');
      const p = document.createElementNS(ns, 'path');
      p.setAttribute('d', 'M20.3 4.4A19.7 19.7 0 0 0 15.4 3l-.6 1.3a18.3 18.3 0 0 0-5.6 0L8.6 3a19.6 19.6 0 0 0-4.9 1.5C.6 9.1-.3 13.6.1 18a19.9 19.9 0 0 0 6 3l1.3-2.1a12.9 12.9 0 0 1-2-1l.5-.4a14.2 14.2 0 0 0 12.2 0l.5.4c-.6.4-1.3.7-2 1l1.3 2.1a19.8 19.8 0 0 0 6-3c.5-5.1-.8-9.6-3.6-13.6ZM8 15.3c-1.2 0-2.2-1.1-2.2-2.4S6.8 10.5 8 10.5s2.2 1.1 2.2 2.4-1 2.4-2.2 2.4Zm8 0c-1.2 0-2.2-1.1-2.2-2.4s1-2.4 2.2-2.4 2.2 1.1 2.2 2.4-1 2.4-2.2 2.4Z');
      svg.append(p);
      return svg;
    };
    // Um ataque do começo ao fim, do jeito que o VANTIS responde (o "replay" da tela de entrada).
    const REPLAY = [
      ['21:04:07', 'alert', '12 contas novas entraram em 15 segundos', 'Onda de entradas acima do limite do servidor.'],
      ['21:04:08', 'lock', 'Servidor trancado', 'Convites pausados, verificação no máximo e quem entra é expulso.'],
      ['21:04:09', 'shield', 'Atacante neutralizado', 'Cargos removidos de quem apagou 3 canais. Canais falsos apagados.'],
      ['21:04:56', 'restore', 'Servidor restaurado', 'O ataque parou e o backup de antes dele voltou sozinho.'],
    ];
    const replay = el('ol', { class: 'replay', 'aria-label': 'Exemplo: como o VANTIS reage a um raid' },
      REPLAY.map(([t, ico, title, text], i) => el('li', { class: `replay-step step-${i}${i === REPLAY.length - 1 ? ' done' : ''}` },
        el('time', {}, t),
        el('span', { class: 'replay-node' }, icon(ico)),
        el('div', {}, el('b', {}, title), el('p', {}, text)))));

    return el('main', { class: 'gate gate-v2' },
      radarField('radar gate-radar'),
      el('section', { class: 'gate-story' },
        el('a', { class: 'gate-mark', href: '/loja', 'aria-label': 'VANTIS SECURITY' }, LOGO(), el('span', {}, 'VANTIS'), el('small', {}, 'Security')),
        el('h1', { class: 'gate-title' }, 'Seu servidor do Discord, vigiado a cada segundo.'),
        el('p', { class: 'gate-lead' }, 'Anti-raid, anti-nuke e backups que agem sozinhos. Você acompanha e ajusta tudo pelo Hub.'),
        el('figure', { class: 'replay-card' },
          replay,
          el('figcaption', {}, 'Um raid do começo ao fim, em 49 segundos, sem ninguém da staff online.'))),
      el('section', { class: 'gate-panel' },
        el('a', { class: 'gate-mark gate-mark-mobile', href: '/loja', 'aria-hidden': 'true', tabindex: '-1' }, LOGO(), el('span', {}, 'VANTIS'), el('small', {}, 'Security')),
        el('div', { class: 'gate-card' },
          el('h2', {}, 'Entrar no Hub'),
          el('p', { class: 'sub' }, 'Use sua conta do Discord. Você verá os servidores em que é ', el('strong', {}, 'Owner do Servidor ou administrador'), '.'),
          errText ? el('div', { class: 'form-msg error', role: 'alert' }, errText) : null,
          el('a', { class: 'btn block discord', href: loginHref() }, discordIco(), 'Entrar com Discord'),
          el('div', { class: 'gate-alt' },
            el('span', {}, 'Ainda não tem plano?'),
            el('a', { href: '/loja' }, 'Ver planos e preços'))),
        el('p', { class: 'gate-legal' }, el('a', { href: '#como-funciona' }, 'Como funciona'), el('span', { 'aria-hidden': 'true' }, ' / '), el('a', { href: '/status' }, 'Status'), el('span', { 'aria-hidden': 'true' }, ' / '), el('a', { href: '/termos' }, 'Termos de uso'))));
  }

  async function logout() {
    await fetch('/logout', { method: 'POST' }).catch(() => {});
    S.me = null; S.data = null; S.guildId = null;
    location.hash = '';
    mount(viewLanding());
  }

  // ---------------------------------------------------------------- servidores
  function viewPicker() {
    const { guilds, inviteUrl } = S.me;
    const cards = guilds.map((g) => {
      const mod = isMod();
      const lic = mod ? g.modLicense : g.license;
      const status = !mod && g.lockdown ? 'alert' : lic?.active ? 'ok' : 'off';
      return el('button', { class: `practice-card server-card st-${status}`, type: 'button', onclick: () => (location.hash = mod ? `#/g/${g.id}/m/overview` : `#/g/${g.id}/overview`) },
        el('span', { class: 'server-glow', 'aria-hidden': 'true' }),
        el('div', { class: 'card-top' }, guildIco(g),
          el('div', { class: 'server-id' }, el('h2', {}, g.name), el('p', {}, `${g.memberCount ?? '?'} membros`))),
        el('div', { class: 'server-status' },
          el('span', { class: `dot ${status}`, 'aria-hidden': 'true' }),
          !mod && g.lockdown ? el('span', { class: 'sig alert' }, 'Modo de emergência ativo') : mod && !lic?.active ? el('span', { class: 'sig alert' }, 'Sem o Mod') : licenseBadge(lic)),
        el('span', { class: 'go' }, 'Abrir painel', icon('right', 'ico tiny')));
    });
    if (!guilds.length) cards.push(el('a', { class: 'practice-card', href: '#/recursos' }, el('h2', {}, 'Meu painel'), el('p', {}, 'Suas punições, nível, tickets e convites em cada servidor.'), el('span', { class: 'go' }, 'Abrir', icon('right', 'ico tiny'))));
    cards.push(el('a', { class: 'practice-card add', href: inviteUrl, target: '_blank', rel: 'noopener' },
      el('h2', {}, '+ Adicionar a outro servidor'),
      el('p', {}, 'Convide o bot para mais um servidor. Ele aparece aqui assim que entrar.'),
      el('span', { class: 'go' }, 'Abrir convite')));
    return shell(topbar(), el('main', { class: 'page', id: 'main' },
      accountSummary(),
      el('div', { class: 'section-head picker-head' },
        el('div', {}, el('h2', {}, 'Seus servidores'),
          el('p', {}, guilds.length ? 'Escolha o servidor que você quer proteger ou configurar.' : 'O bot ainda não está em nenhum servidor em que você é administrador.'))),
      el('div', { class: 'practice-grid' }, cards)), footer());
  }

  /** Resumo da conta no topo do Hub: plano, vagas, servidores protegidos e alertas da semana. */
  function accountSummary() {
    const u = S.me.user;
    const acc = S.me.account || {};
    const guilds = S.me.guilds || [];
    const first = (u.globalName || u.username).split(' ')[0];
    const protectedCount = guilds.filter((g) => g.license?.active).length;
    const used = (acc.servers || []).length;

    let planValue; let planSub;
    if (acc.owner) { planValue = 'Dono do bot'; planSub = 'Seus servidores funcionam sem plano'; }
    else if (acc.active) { planValue = acc.label; planSub = `Válido até ${new Date(acc.expiresAt).toLocaleDateString(I18N.locale)} · ${daysLeft(acc.expiresAt)} dia(s)`; }
    else { planValue = acc.expiresAt ? 'Expirado' : 'Sem plano'; planSub = 'Compre na Loja ou ative uma key'; }

    const slots = acc.owner
      ? el('div', { class: 'sum-metric' }, el('span', { class: 'sum-k' }, 'Vagas'), el('b', {}, 'Sem limite'), el('small', {}, 'Conta de dono'))
      : el('div', { class: 'sum-metric' }, el('span', { class: 'sum-k' }, 'Vagas de servidor'),
          el('b', {}, acc.active ? `${used} de ${acc.slots}` : '—'),
          acc.active
            ? el('div', { class: 'meter', role: 'meter', 'aria-valuemin': '0', 'aria-valuemax': String(acc.slots), 'aria-valuenow': String(used), 'aria-label': 'Vagas em uso' },
                el('span', { style: null, class: 'meter-fill', 'data-pct': String(Math.round((used / Math.max(acc.slots, 1)) * 100)) }))
            : el('small', {}, 'Sem plano ativo'));

    const alerts = S.me.alerts || [];
    const alertList = alerts.length
      ? el('ul', { class: 'sum-alerts' }, alerts.map((a) => el('li', {},
          el('a', { href: `#/g/${a.guildId}/incidents` },
            el('span', { class: `dot ${a.severity === 'critical' ? 'alert' : 'warn'}`, 'aria-hidden': 'true' }),
            el('span', { class: 'grow' }, el('b', {}, a.label), el('small', {}, a.guildName)),
            el('time', {}, ago(a.at))))))
      : el('p', { class: 'sum-quiet' }, 'Nenhum alerta grave nos seus servidores nos últimos 7 dias.');

    const box = el('section', { class: 'summary', 'aria-label': 'Resumo da sua conta' },
      radarField('radar sum-radar'),
      el('div', { class: 'sum-id' },
        avatarImg(u, 'sum-avatar'),
        el('div', {}, el('h1', {}, `Olá, ${first}`), el('p', {}, `@${u.username}`)),
        el('a', { class: 'btn ghost small sum-cta', href: acc.owner || acc.active ? '#/assinatura' : '/loja' }, acc.owner || acc.active ? 'Minha assinatura' : 'Ver planos')),
      el('div', { class: 'sum-metrics' },
        el('div', { class: 'sum-metric' }, el('span', { class: 'sum-k' }, 'Plano'), el('b', {}, planValue), el('small', {}, planSub)),
        slots,
        el('div', { class: 'sum-metric' }, el('span', { class: 'sum-k' }, 'Servidores protegidos'), el('b', { 'data-count': protectedCount, 'data-suffix': ` de ${guilds.length}` }, `${protectedCount} de ${guilds.length}`), el('small', {}, guilds.length ? 'em que o bot está e você é admin' : 'Convide o bot para começar'))),
      el('div', { class: 'sum-feed' }, el('h2', {}, 'Alertas da semana'), alertList));
    // largura da barra de vagas sem estilo inline (CSP): aplicada depois de montar
    requestAnimationFrame(() => box.querySelectorAll('.meter-fill').forEach((f) => { f.style.width = `${f.dataset.pct}%`; }));
    return box;
  }

  // ---------------------------------------------------------------- servidor
  async function openGuild(id, tab) {
    if (tab === 'trusted') tab = 'whitelist'; // endereço antigo
    S.sector = SECTORS.find(([x]) => tab === `s_${x}`)?.[0] || null;
    const group = CONFIG_GROUPS.some(([g]) => g === tab);
    S.tab = TABS.some(([t]) => t === tab) ? tab : (group ? 'config' : S.sector ? 'sector' : 'overview');
    S.section = group ? tab : null;
    if (S.guildId !== id || !S.data || S.data.product === 'mod') {
      S.dirty = {};
      mount(loading('Carregando servidor…'));
      try {
        S.data = await api('GET', `/api/guilds/${id}`);
        S.guildId = id; S.custom = null;
      } catch (e) {
        toast(e.message, 'error');
        location.hash = '#/';
        return;
      }
    }
    renderGuild();
  }

  async function refresh() {
    if (!S.guildId) return;
    S.data = await api('GET', `/api/guilds/${S.guildId}`);
    renderGuild();
  }

  function renderGuild() {
    clearTimeout(S.poll);
    S.ownerView = false; S.accountView = false;
    if (S.data.restoring) S.poll = setTimeout(() => refresh().catch(() => {}), 3000);
    const view = S.data.limited ? viewLimited : S.data.locked ? viewLocked : { sector: viewSector, overview: viewOverview, guia: viewGuide, modules: viewModules, whitelist: viewWhitelist, messages: viewMessages, config: viewConfig, backups: viewBackups, incidents: viewIncidents }[S.tab];
    mount(shell(topbar(), el('main', { class: S.tab === 'overview' && !S.data.locked ? 'page home' : 'page', id: 'main' }, sectorBack(), view()), footer(), saveBar()));
    if (S.tab === 'config') applyDeps(securitySpecs(), valueOf);
    flashPending();
  }

  /** "?" ao lado do título: para que serve, como usar e como fica no Discord. */
  function helpBtn(id, name) {
    if (!id) { if (!S.data || curSector()) return null; id = curPage(); }
    const h = window.VT_HELP?.[id];
    if (!h) return null;
    const label = name || pageInfo(id)?.name || 'Ajuda';
    return el('button', { class: 'help-btn', type: 'button', title: 'Ajuda', 'aria-label': `Ajuda: ${label}`, onclick: (e) => { e.preventDefault(); e.stopPropagation(); openHelp(label, h); } }, '?');
  }
  function discordMock(m) {
    const react = m.react ? el('div', { class: 'dc-react' }, m.react.split(/\s+/).map((r) => el('span', {}, `${r} 1`))) : null;
    const text = el('div', { class: 'dc-text' }, rich(m.text));
    return el('div', { class: 'dc', role: 'img', 'aria-label': [m.cmd, m.title, m.text, m.button].filter(Boolean).join('. ') },
      m.cmd ? el('div', { class: 'dc-cmd' }, el('b', {}, 'Ana'), el('span', {}, m.cmd)) : null,
      el('div', { class: 'dc-msg' }, el('img', { class: 'dc-ava', src: '/vantis.webp', alt: '' }),
        el('div', { class: 'grow' },
          el('div', { class: 'dc-top' }, el('b', {}, 'VANTIS'), el('i', {}, 'APP'), el('small', {}, '12:00')),
          m.title ? el('div', { class: 'dc-embed' }, el('b', {}, m.title), text) : text,
          m.button ? el('span', { class: 'dc-btn' }, m.button) : null, react)));
  }
  function openHelp(label, [why, steps, mock]) {
    const close = openDialog({ title: label, body: [
      el('p', {}, why), el('h3', { class: 'help-h' }, 'Como usar'), el('ol', { class: 'help-steps' }, steps.map((x) => el('li', {}, rich(x)))),
      mock ? el('h3', { class: 'help-h' }, 'Como fica no Discord') : null, mock ? discordMock(mock) : null,
    ], actions: [el('button', { class: 'btn', type: 'button', onclick: () => close() }, 'Entendi')] });
  }

  function pageHead(title, text, extra) {
    return el('div', { class: 'page-head' },
      el('h1', {}, title, helpBtn()), text ? el('p', {}, text) : null, extra ? el('div', { class: 'head-extra' }, extra) : null);
  }

  // ---------------------------------------------------------------- visão geral
  /** Nota de segurança e o que falta, do que vale mais para o que vale menos. */
  function scoreCard(d) {
    const left = d.score.items.filter((i) => !i.ok);
    const gid = d.guild.id;
    if (!left.length) {
      return el('div', { class: 'signal-card' }, el('h2', {}, 'Nota 100: tudo certo'), el('p', {}, 'O bot está pronto para agir sozinho em qualquer ataque.'));
    }
    const fix = (i) => {
      const canSet = i.set && !('enabled' in i.set && !d.access.canToggle);
      if (canSet) {
        return el('button', { class: 'btn small', type: 'button', onclick: async (e) => { e.currentTarget.disabled = true; await saveConfig(i.set); } }, 'Corrigir');
      }
      return i.go ? el('a', { class: 'btn ghost small', href: `#/g/${gid}/${i.go}` }, 'Abrir') : null;
    };
    return el('section', { class: `signal-card ${d.score.value < 50 ? 'alert' : 'attention'} score-card` },
      el('h2', {}, `Nota ${d.score.value} de 100 · ${d.score.grade}`),
      el('p', {}, `Faltam ${left.length} item(ns) para a nota máxima.`),
      el('ul', { class: 'score-list' }, left.map((i) => el('li', {},
        el('span', { class: 'score-pts' }, `+${i.points}`),
        el('div', { class: 'grow' }, el('b', {}, i.label), el('small', {}, i.why)),
        fix(i)))),
      el('div', { class: 'signal-facts' }, el('a', { href: `#/g/${gid}/guia` }, 'Abrir o guia inicial')));
  }

  /** Guia inicial: o essencial, em ordem, com o controle de cada passo na própria página. */
  function viewGuide() {
    const d = S.data;
    const item = (id) => d.score.items.find((i) => i.id === id) || { ok: false };
    const pick = (label, value, options, key) => el('select', { 'aria-label': label, onchange: (e) => saveConfig({ [key]: e.target.value || null }) },
      el('option', { value: '' }, 'Escolha…'), options.map(([id, name]) => el('option', { value: id, selected: id === value }, name)));
    const steps = [
      [item('health').ok, 'Coloque o VANTIS no topo', d.health[0] || 'No Discord: Configurações do servidor → Cargos. Arraste o cargo do VANTIS para o topo.',
        el('button', { class: 'btn ghost small', type: 'button', onclick: () => refresh().catch((e) => toast(e.message, 'error')) }, 'Conferir de novo')],
      [item('log').ok, 'Escolha o canal de alertas', 'Um canal que só a equipe veja.', pick('Canal de alertas', d.config.logChannelId, d.channels.map((c) => [c.id, `#${c.name}`]), 'logChannelId')],
      [item('role').ok, 'Escolha quem será avisado', 'O cargo marcado quando houver um ataque.', pick('Cargo avisado', d.config.alertRoleId, d.roles.map((r) => [r.id, `@${r.name}`]), 'alertRoleId')],
      [item('enabled').ok, 'Ligue a proteção', 'O bot começa a vigiar entradas, canais, cargos e mensagens.',
        d.access.canToggle ? el('button', { class: 'btn small', type: 'button', onclick: () => saveConfig({ enabled: true }) }, 'Ligar') : el('span', { class: 'hint' }, 'Só o Owner do Servidor')],
      [item('backup').ok, 'Faça um backup', 'Guarda canais, cargos e permissões de hoje.',
        el('button', { class: 'btn small', type: 'button', onclick: async (e) => {
          const b = e.currentTarget; b.disabled = true; b.textContent = 'Salvando…';
          try { await api('POST', `/api/guilds/${S.guildId}/backups`, { name: 'Primeiro backup' }); toast('Backup criado.'); await refresh(); } catch (err) { toast(err.message, 'error'); b.disabled = false; b.textContent = 'Criar backup'; }
        } }, 'Criar backup')],
    ];
    const done = steps.filter(([ok]) => ok).length;
    return [pageHead('Guia inicial', `${done} de ${steps.length} passos feitos. O essencial para o bot proteger o servidor.`),
      el('section', { class: 'guide-card security' }, el('ol', { class: 'guide-steps' }, steps.map(([ok, title, text, ctl]) => el('li', { class: ok ? 'done' : '' },
        el('div', { class: 'grow' }, el('b', {}, title), el('span', {}, ok ? 'Pronto.' : text)),
        ok ? el('span', { class: 'sig ok' }, 'Feito') : ctl)))),
      el('div', { class: 'section' }, scoreCard(d))];
  }

  function ring(done, total, sub = 'pronto') {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('class', 'ring'); svg.setAttribute('viewBox', '0 0 120 120'); svg.setAttribute('aria-hidden', 'true');
    const C = 2 * Math.PI * 52;
    const mk = (tag, attrs, text) => { const n = document.createElementNS(ns, tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v); if (text) n.textContent = text; return n; };
    const pct = Math.round((done / total) * 100);
    const target = (C * (1 - done / total)).toFixed(1);
    const fill = mk('circle', { class: 'ring-fill', cx: 60, cy: 60, r: 52, 'stroke-dasharray': C.toFixed(1) });
    fill.style.strokeDashoffset = motionOK() ? C.toFixed(1) : target;
    const label = mk('text', { class: 'ring-pct', x: 60, y: 66 }, sub === 'nota' ? String(pct) : `${pct}%`);
    svg.append(mk('circle', { class: 'ring-track', cx: 60, cy: 60, r: 52 }), fill, label, mk('text', { class: 'ring-sub', x: 60, y: 84 }, t_(sub)));
    if (motionOK()) setTimeout(() => { fill.style.strokeDashoffset = target; countUp(label, pct, { suffix: sub === 'nota' ? '' : '%', dur: 1100 }); }, 300);
    return svg;
  }

  async function setObserve(days) {
    if (days && !(await confirmBox({ title: `Só observar por ${days} dias?`, text: 'Enquanto durar, o VANTIS **não barra ataques**: só avisa o que teria feito. Depois a proteção completa liga sozinha.', ok: 'Só observar' }))) return;
    try { await api('POST', `/api/guilds/${S.guildId}/observe`, { days }); toast(days ? 'Modo de observação ligado.' : 'Proteção completa ligada.'); await refresh(); }
    catch (e) { toast(e.message, 'error'); }
  }
  /** Para quem ainda quer ver como o VANTIS decide, antes de deixar agir. */
  function observeCard() {
    const d = S.data;
    if (d.observeUntil || !d.config.enabled || d.lockdown || !d.access.canToggle) return null;
    return el('section', { class: 'preset-card' },
      el('div', {}, el('h2', {}, 'Só observar'), el('p', {}, 'Está começando? Veja o que o VANTIS faria, sem ele agir. Ataques não são barrados nesse tempo.')),
      el('div', { class: 'row-actions' }, [3, 7].map((n) => el('button', { class: 'btn ghost', type: 'button', onclick: () => setObserve(n) }, `Observar por ${n} dias`))));
  }

  function viewOverview() {
    const d = S.data;
    const day = Date.now() - 86_400_000;
    const inc24 = d.incidents.filter((i) => i.at >= day);
    const crit = inc24.filter((i) => i.severity === 'critical').length;
    const l = d.lockdown;

    // O estado do servidor é o protagonista do hero: uma palavra, a cor e a constelação mudam com ele.
    let state; let word; let line; let meta; let actions;
    if (l) {
      state = 'state-alert';
      word = 'Em emergência';
      line = `Trancado desde ${fmtDate(l.since)}, ${l.auto ? 'pelo próprio bot' : `por ${l.by || 'um administrador'}`}. Motivo: ${l.reason}`;
      meta = `${l.blockedJoins} entrada(s) barrada(s)${l.unlockAt ? `. Abre sozinho em ${fmtDate(l.unlockAt)}` : '. Só abre quando alguém desbloquear'}.`;
      actions = [el('button', { class: 'btn ok hero-cta', type: 'button', onclick: doUnlock }, 'Desbloquear servidor')];
    } else if (!d.config.enabled) {
      state = 'state-paused';
      word = 'Pausado';
      line = 'O anti-raid está desligado e nada está sendo monitorado.';
      meta = 'Ligue de novo para voltar a proteger entradas, canais, cargos e mensagens.';
      actions = [el('button', { class: 'btn hero-cta', type: 'button', onclick: () => saveConfig({ enabled: true }) }, 'Ligar proteção')];
    } else if (d.observeUntil) {
      state = 'state-paused';
      word = 'Observando';
      line = 'O VANTIS só avisa o que teria feito. Ataques não são barrados.';
      meta = `A proteção completa liga sozinha em ${fmtDate(d.observeUntil)}.`;
      actions = [el('button', { class: 'btn hero-cta', type: 'button', onclick: () => setObserve(0) }, 'Ligar a proteção completa agora')];
    } else {
      state = 'state-ok';
      word = 'Protegido';
      line = 'Entradas, canais, cargos, permissões e mensagens monitorados em tempo real.';
      meta = inc24.length ? `${inc24.length} incidente(s) nas últimas 24h, ${crit ? `${crit} crítico(s)` : 'nenhum crítico'}.` : 'Nenhum incidente nas últimas 24h.';
      actions = [el('button', { class: 'btn ghost', type: 'button', onclick: lockdownDialog }, 'Ativar modo de emergência')];
    }

    const hero = el('section', { class: `hero ${state}${l ? ' alert' : ''}` },
      radarField('radar hero-radar'),
      el('div', { class: 'hero-grad', 'aria-hidden': 'true' }),
      el('div', { class: 'hero-inner' },
        el('div', { class: 'hero-copy' },
          el('p', { class: 'hero-guild' }, guildIco(d.guild), el('span', {}, d.guild.name)),
          el('h1', { class: 'hero-title' }, el('span', { class: 'state-dot', 'aria-hidden': 'true' }), word),
          el('p', { class: 'hero-lead' },
            el('span', { class: 'hero-next' }, line),
            el('span', { class: 'hero-meta' }, meta)),
          el('div', { class: 'hero-actions' }, actions)),
        el('div', { class: 'hero-ring' }, ring(d.score.value, 100, 'nota'), el('p', { class: 'hero-ring-sub' }, `Segurança: ${d.score.grade}`))));

    const stats = el('div', { class: 'stats' },
      el('div', { class: 'stat' }, el('b', { 'data-count': d.backups.length }, d.backups.length), el('span', {}, d.backups[0] ? `backups · último ${ago(d.backups[0].createdAt)}` : 'backups · nenhum ainda')),
      el('div', { class: `stat${crit ? ' alert' : ''}` }, el('b', { 'data-count': inc24.length }, inc24.length), el('span', {}, crit ? `incidentes em 24h · ${crit} crítico(s)` : 'incidentes em 24h')),
      el('a', { class: 'stat link', href: `#/g/${d.guild.id}/modules` }, el('b', { 'data-count': modulesOn(d.config), 'data-suffix': `/${MODULE_COUNT}` }, `${modulesOn(d.config)}/${MODULE_COUNT}`), el('span', {}, 'módulos ligados')),
      el('div', { class: 'stat' }, d.guild.memberCount ? el('b', { 'data-count': d.guild.memberCount }, d.guild.memberCount) : el('b', {}, '—'), el('span', {}, 'membros no servidor')));

    const signal = scoreCard(d);

    const recent = d.incidents.slice(0, 3);
    return [hero, stats, setupCard(), observeCard(), activityCard(d.activity || []), el('div', { class: 'section' }, signal),
      el('div', { class: 'section' },
        el('div', { class: 'section-head' },
          el('div', {}, el('h2', {}, 'Últimos incidentes'), el('p', {}, 'O que o bot detectou e fez mais recentemente.')),
          el('a', { class: 'btn ghost small', href: `#/g/${d.guild.id}/incidents` }, 'Ver todos')),
        recent.length ? el('div', { class: 'inc-list' }, recent.map(incidentItem)) : el('div', { class: 'empty' }, 'Nenhum incidente registrado até agora.'))];
  }

  // ---------------------------------------------------------------- página Comandos
  async function openCommands() {
    clearTimeout(S.poll);
    S.data = null; S.guildId = null; S.ownerView = false; S.accountView = false; S.commandsView = true;
    if (!S.commands) {
      mount(loading('Carregando comandos…'));
      try { S.commands = (await api('GET', '/api/commands')).commands; } catch (e) { toast(e.message, 'error'); return; }
    }
    S.cmdProduct = S.cmdProduct || 'all';
    const slug = (location.hash.match(/^#\/comandos\/([\w-]+)/) || [])[1] || null;
    // Grupo de um produto escondido pelo filtro: volta para "Todos" para ele aparecer.
    if (slug && S.cmdProduct !== 'all' && !slug.startsWith(`${S.cmdProduct}-`)) S.cmdProduct = 'all';
    S.cmdGroup = slug;
    if (slug) S.cmdQuery = ''; // uma busca antiga poderia esconder o grupo
    renderCommands();
    if (slug && document.getElementById(`cmd-${slug}`)) {
      requestAnimationFrame(() => {
        const sec = document.getElementById(`cmd-${slug}`);
        if (!sec) return;
        window.scrollTo({ top: sec.getBoundingClientRect().top + window.scrollY - 84, behavior: motionOK() ? 'smooth' : 'auto' });
        sec.classList.remove('flash'); void sec.offsetWidth; sec.classList.add('flash');
      });
    }
  }

  /** Enquanto rola a página Comandos, o subitem do grupo visível fica marcado no Hub. */
  function trackCommandGroups() {
    if (S.cmdObserver) S.cmdObserver.disconnect();
    if (!('IntersectionObserver' in window)) return;
    S.cmdObserver = new IntersectionObserver((entries) => {
      const vis = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
      if (!vis || !S.commandsView) return;
      const slug = vis.target.dataset.slug;
      S.cmdGroup = slug;
      document.querySelectorAll('.hub-sub .hub-subitem.with-n').forEach((a) => {
        const on = a.getAttribute('href') === `#/comandos/${slug}`;
        a.classList.toggle('active', on);
        if (on) a.setAttribute('aria-current', 'true'); else a.removeAttribute('aria-current');
      });
    }, { rootMargin: '-90px 0px -65% 0px' });
    document.querySelectorAll('.cmd-group[data-slug]').forEach((s) => S.cmdObserver.observe(s));
  }

  function renderCommands() {
    const all = S.commands.filter((c) => c.product === 'security' || canSeeMod());
    const input = el('input', { class: 'cmd-search', type: 'text', placeholder: 'Buscar comando (ex.: ban, cargo, apagar)', 'aria-label': 'Buscar comando', value: S.cmdQuery || '', autocomplete: 'off' });
    const listBox = el('div', { class: 'cmd-groups' });
    const paint = () => {
      const q = fold(input.value.trim());
      S.cmdQuery = input.value;
      const shown = all.filter((c) => (S.cmdProduct === 'all' || c.product === S.cmdProduct)
        && (!q || fold(`${c.name} ${c.description} ${c.group} ${c.options.map((o) => `${o.name} ${o.description}`).join(' ')}`).includes(q)));
      const groups = [...new Set(shown.map((c) => `${c.product}|${c.group}`))];
      listBox.replaceChildren(...(groups.length ? groups.map((g) => {
        const [product, group] = g.split('|');
        return el('section', { class: 'cmd-group', id: `cmd-${cmdSlug(product, group)}`, 'data-slug': cmdSlug(product, group) },
          el('h2', {}, group, el('span', { class: `prod-tag ${product === 'mod' ? 'mod' : ''}` }, product === 'mod' ? 'Mod' : 'Security')),
          el('div', { class: 'cmd-grid' }, shown.filter((c) => `${c.product}|${c.group}` === g).map(cmdCard)));
      }) : [el('div', { class: 'empty' }, 'Nenhum comando encontrado. Tente outra palavra.')]));
      if (listBox.isConnected) trackCommandGroups();
    };
    input.addEventListener('input', paint);
    const chips = canSeeMod()
      ? el('div', { class: 'chips', role: 'tablist', 'aria-label': 'Produto' }, [['all', 'Todos'], ['security', 'Security'], ['mod', 'Mod']].map(([id, label]) => el('button', {
          class: 'chip', type: 'button', role: 'tab', 'aria-selected': String(S.cmdProduct === id), onclick: () => { S.cmdProduct = id; renderCommands(); },
        }, label, el('span', { class: 'chip-n' }, String(id === 'all' ? all.length : all.filter((c) => c.product === id).length)))))
      : null;
    mount(shell(topbar(), el('main', { class: 'page', id: 'main' },
      pageHead('Comandos', `Todos os ${all.length} comandos do VANTIS. Digite / no Discord e escolha o comando; os campos entre colchetes são opcionais. Só aparece para quem tem a permissão indicada.`),
      el('div', { class: 'cmd-toolbar' }, input, chips),
      listBox), footer()));
    paint();
  }

  function cmdCard(c) {
    const usage = `/${c.name} ${c.options.map((o) => (o.required ? o.name : `[${o.name}]`)).join(' ')}`.trim();
    return el('article', { class: 'cmd-card' },
      el('div', { class: 'cmd-head' }, el('code', { class: 'cmd-name' }, `/${c.name}`), c.perms.length ? el('span', { class: 'cmd-perm', title: 'Permissão necessária' }, icon('lock', 'ico tiny'), c.perms.join(', ')) : null),
      el('p', {}, c.description),
      el('code', { class: 'cmd-usage' }, usage),
      c.options.length ? el('ul', { class: 'cmd-opts' }, c.options.map((o) => el('li', {},
        el('b', {}, o.name), o.required ? el('span', { class: 'req' }, 'obrigatório') : el('span', { class: 'opt' }, 'opcional'),
        el('span', { class: 'desc' }, o.description, o.choices.length ? ` (${o.choices.join(', ')})` : '')))) : null);
  }

  // ---------------------------------------------------------------- opções que dependem de outras
  /** Mesmo critério do servidor (mod/config.js depOk). */
  function depOk(dep, get) {
    if (!dep) return true;
    if (dep.any) return dep.any.some((k) => Boolean(get(k)));
    const v = get(dep.key);
    if (dep.gt !== undefined) return Number(v) > dep.gt;
    if (dep.is) return dep.is.includes(v);
    return Array.isArray(v) ? v.length > 0 : Boolean(v);
  }

  /** Escurece e bloqueia as opções cuja dependência está desligada, com o aviso do porquê. */
  function applyDeps(specs, get) {
    const byKey = Object.fromEntries(specs.map((sp) => [sp.key, sp]));
    // a opção só vale se a de cima também valer
    const free = (sp) => !sp?.dependsOn || (depOk(sp.dependsOn, get) && (!sp.dependsOn.key || free(byKey[sp.dependsOn.key])));
    for (const sp of specs) {
      if (!sp.dependsOn) continue;
      const row = document.querySelector(`.cfg-row[data-key="${CSS.escape(sp.key)}"]`);
      if (!row) continue;
      const ok = free(sp);
      row.classList.toggle('locked', !ok);
      row.querySelectorAll('input, select, textarea, button').forEach((c) => { c.disabled = !ok; });
      let note = row.querySelector('.dep-note');
      if (!ok) {
        const dep = sp.dependsOn;
        const parent = byKey[dep.key || dep.any?.[0]];
        const text = dep.gt !== undefined ? `Disponível quando "${parent?.label || dep.key}" for maior que ${dep.gt}.` : `Disponível quando "${parent?.label || dep.key}" estiver ligado.`;
        if (!note) { note = el('div', { class: 'dep-note' }); row.firstElementChild.append(note); }
        note.textContent = text;
      } else if (note) note.remove();
    }
    // blocos: somem quando nada dentro vale, e o selo acompanha a chave principal
    document.querySelectorAll('.cfg-sec').forEach((sec) => {
      sec.hidden = !sec.querySelector('.cfg-row:not(.locked)');
      const pill = sec.querySelector('[data-lead]');
      if (!pill) return;
      const lead = byKey[pill.dataset.lead];
      const on = lead && get(lead.key) && depOk(lead.dependsOn, get);
      pill.className = `sig ${on ? 'ok' : 'idle'}`;
      pill.textContent = on ? 'Ligado' : 'Desligado';
    });
  }
  const securitySpecs = () => Object.values(S.data?.spec || {}).flatMap((g) => g.options);
  const modSpecs = () => Object.values(S.data?.spec || {}).flatMap((g) => g.options);

  // ================================================================ mensagens, respostas e configuração com um clique
  async function loadCustom() {
    if (S.custom?.gid === S.guildId) return S.custom;
    const gid = S.guildId;
    const data = await api('GET', `/api/guilds/${gid}/custom`);
    if (S.guildId === gid) S.custom = { ...data, gid };
    return S.custom;
  }
  /** Caixa que carrega os dados e depois desenha. */
  function customBox(draw) {
    const box = el('div', {}, el('p', { class: 'hint' }, 'Carregando…'));
    const run = async () => {
      try { await loadCustom(); box.replaceChildren(...[draw(S.custom, run)].flat().filter(Boolean)); }
      catch (e) { box.replaceChildren(el('div', { class: 'empty' }, e.message)); }
    };
    run();
    return box;
  }
  const customCall = async (method, path, body, text, after) => {
    try { const r = await api(method, `/api/guilds/${S.guildId}/custom/${path}`, body); if (text) toast(text); await after?.(r); return true; }
    catch (e) { toast(e.message, 'error'); return false; }
  };

  const BODY_FIELDS = [['content', 'Texto', 'area', 1800], ['author', 'Nome no topo do quadro', 'line', 200], ['title', 'Título do quadro', 'line', 250], ['url', 'Link do título (https)', 'line', 500], ['description', 'Texto do quadro', 'area', 3500], ['image', 'Imagem grande (link https)', 'line', 500], ['thumbnail', 'Imagem pequena (link https, {avatar} ou {icon})', 'line', 500], ['footer', 'Rodapé', 'line', 300]];
  /** Como a mensagem fica no Discord (aproximado). */
  function msgPreview(body, style, sampleVars) {
    const put = (t) => String(t || '').replace(/\{random:([^{}]+)\}/g, (_, o) => o.split('|')[0].trim()).replace(/\{(\w+)\}/g, (m, k) => sampleVars[k] ?? m);
    const lines = (t) => put(t).split('\n').filter((l, i, a) => l || a[i - 1]).map((l) => el('div', {}, rich(l) || '', l ? null : '\u00a0'));
    const pic = (u) => (/^https:\/\/cdn\.discordapp\.com\//.test(u) ? el('img', { src: u, alt: '' }) : u ? el('span', { class: 'dmsg-pic' }, 'imagem') : null);
    const embed = body.title || body.description || body.image || body.fields?.length;
    const card = embed ? el('div', { class: 'dmsg-embed' },
      el('div', { class: 'dmsg-in' },
        el('div', { class: 'grow' }, body.author || style.name ? el('small', {}, put(body.author || style.name)) : null, body.title ? el('b', {}, put(body.title)) : null, body.description ? el('div', { class: 'dmsg-text' }, lines(body.description)) : null, body.fields?.length ? el('div', { class: 'dmsg-fields' }, body.fields.map((x) => el('div', { class: x.inline ? 'inline' : '' }, el('b', {}, put(x.name)), el('div', { class: 'dmsg-text' }, lines(x.value))))) : null),
        body.thumbnail ? el('span', { class: 'dmsg-pic small' }, 'imagem') : null),
      body.image ? pic(body.image) : null, body.footer || style.footer ? el('small', {}, put(body.footer || style.footer)) : null) : null;
    if (card) card.style.borderLeftColor = body.color || style.color || '#8a0f1d';
    return el('div', { class: 'dmsg' }, el('div', { class: 'dmsg-who' }, el('b', {}, 'VANTIS'), el('span', {}, 'APP')), body.content ? el('div', { class: 'dmsg-text' }, lines(body.content)) : null, card, body.button ? el('span', { class: 'dmsg-btn' }, body.button) : null);
  }
  const SAMPLE_VARS = () => ({ user: '@Ana', username: 'Ana', server: S.data.guild.name, count: S.data.guild.memberCount ?? 100, reason: 'Exemplo de motivo', duration: '30min', case: 12, rule: 'Flood', warning: 'Se repetir, o castigo é de 5min.', answer: 'Resposta da equipe', days: 7, link: 'exemplo.com', inviter: '@Carlos', invitername: 'Carlos', invites: 10, code: 'abc123', source: 'YouTube', role: 'Divulgador', appeal: 'Pedir revisão' });

  /** Campos de uma mensagem + prévia ao vivo. Devolve { nodes, read }. */
  let bodySeq = 0;
  function bodyEditor(start, { vars, style, button = false, onchange = null }) {
    const state = { ...start, fields: (start.fields || []).map((x) => ({ ...x })) };
    const uid = `msg${++bodySeq}`;
    const prev = el('div', {});
    const read = () => Object.fromEntries(Object.entries(state).filter(([, v]) => v !== '' && v != null && !(Array.isArray(v) && !v.length)));
    const draw = () => { prev.replaceChildren(msgPreview(state, style, SAMPLE_VARS())); onchange?.(read()); };
    let last = null;
    const field = ([key, label, kind, max]) => {
      const input = el(kind === 'area' ? 'textarea' : 'input', { id: `${uid}-${key}`, maxlength: String(max), ...(kind === 'area' ? { rows: '3' } : { type: 'text' }), oninput: (e) => { state[key] = e.target.value; draw(); }, onfocus: (e) => { last = e.target; } });
      input.value = state[key] || '';
      return el('div', { class: 'msg-field' }, el('label', { for: `${uid}-${key}` }, label), input);
    };
    const color = el('input', { type: 'color', id: `${uid}-color`, value: state.color || style.color || '#8a0f1d', oninput: (e) => { state.color = e.target.value; draw(); } });
    const chips = el('div', { class: 'var-chips' }, Object.entries(vars).map(([k, text]) => el('button', { type: 'button', class: 'pick', title: text, onclick: () => {
      const t = last || document.getElementById(`${uid}-content`);
      const tag = `{${k}}`;
      const at = t.selectionStart ?? t.value.length;
      t.value = t.value.slice(0, at) + tag + t.value.slice(t.selectionEnd ?? at);
      t.dispatchEvent(new Event('input')); t.focus(); t.setSelectionRange(at + tag.length, at + tag.length);
    } }, `{${k}}`, el('small', {}, ` ${text}`))));
    const extra = el('div', { class: 'msg-field' });
    const drawFields = () => extra.replaceChildren(el('span', { class: 'msg-label' }, 'Campos do quadro'), ...state.fields.map((x, n) => {
      const name = el('input', { type: 'text', maxlength: '200', placeholder: 'Nome', 'aria-label': 'Nome do campo', oninput: (e) => { x.name = e.target.value; draw(); } }); name.value = x.name || '';
      const value = el('textarea', { rows: '2', maxlength: '1000', placeholder: 'Texto', 'aria-label': 'Texto do campo', oninput: (e) => { x.value = e.target.value; draw(); } }); value.value = x.value || '';
      return el('div', { class: 'rule-part' }, name, value, el('div', { class: 'row-actions' }, el('label', { class: 'check' }, el('input', { type: 'checkbox', checked: x.inline, onchange: (e) => { x.inline = e.target.checked; draw(); } }), 'Lado a lado'), el('button', { class: 'btn ghost small', type: 'button', onclick: () => { state.fields.splice(n, 1); drawFields(); draw(); } }, 'Tirar')));
    }), state.fields.length < 15 ? el('button', { class: 'btn ghost small', type: 'button', onclick: () => { state.fields.push({ name: '', value: '', inline: false }); drawFields(); } }, 'Adicionar campo') : null);
    drawFields();
    prev.replaceChildren(msgPreview(state, style, SAMPLE_VARS()));
    return {
      nodes: el('div', { class: 'msg-edit' }, el('div', {}, BODY_FIELDS.map(field), button ? field(['button', 'Texto do botão', 'line', 80]) : null,
        el('div', { class: 'msg-field' }, el('label', { for: `${uid}-color` }, 'Cor do quadro'), color), extra),
        el('div', { class: 'msg-side' }, el('h3', {}, 'Como vai ficar'), prev, el('h3', {}, 'Clique para inserir'), chips)),
      read,
    };
  }

  function editMessage(item, redraw) {
    const D = S.custom;
    const start = { ...(item.custom || item.def) };
    const on = el('input', { type: 'checkbox', checked: item.custom ? item.custom.on : true });
    const ed = bodyEditor(start, { vars: item.vars, style: D.style, button: item.hasButton });
    const body = () => ({ ...ed.read(), on: on.checked });
    const test = el('button', { class: 'btn ghost', type: 'button', onclick: () => customCall('POST', `messages/${item.id}/test`, ed.read(), 'Enviei um exemplo na sua DM.') }, 'Testar na minha DM');
    const save = el('button', { class: 'btn', type: 'button', onclick: () => customCall('PUT', `messages/${item.id}`, body(), 'Mensagem salva. Já está valendo.', (r) => { item.custom = r.custom; close(); redraw(); }) }, 'Salvar');
    const back = item.custom ? el('button', { class: 'btn ghost', type: 'button', onclick: () => customCall('DELETE', `messages/${item.id}`, null, 'Voltou ao padrão.', () => { item.custom = null; close(); redraw(); }) }, 'Voltar ao padrão') : null;
    const close = openDialog({ title: item.label, wide: true, body: [
      el('p', { class: 'hint' }, item.where, item.needs ? ` · ${item.needs}` : ''),
      item.fixed ? null : el('label', { class: 'msg-on' }, el('span', { class: 'toggle' }, on, el('span', {})), 'Enviar esta mensagem'), ed.nodes],
    actions: [el('button', { class: 'btn ghost', type: 'button', onclick: () => close() }, 'Cancelar'), back, test, save].filter(Boolean) });
  }

  function styleCard(D, redraw) {
    const st = { ...D.style };
    const line = (key, label, max, ph) => { const i = el('input', { type: 'text', id: `sty-${key}`, maxlength: String(max), placeholder: ph, oninput: (e) => { st[key] = e.target.value; } }); i.value = st[key] || ''; return el('div', { class: 'msg-field' }, el('label', { for: `sty-${key}` }, label), i); };
    return el('section', { class: 'set-card' },
      el('div', { class: 'set-desc' }, el('h2', {}, 'Aparência'), el('p', {}, 'A cor e o nome do seu servidor em todas as mensagens aos membros. Os alertas da equipe não mudam.')),
      el('div', { class: 'set-body' },
        el('div', { class: 'msg-field' }, el('label', { for: 'sty-color' }, 'Cor'), el('input', { type: 'color', id: 'sty-color', value: st.color || '#8a0f1d', oninput: (e) => { st.color = e.target.value; } })),
        el('div', { class: 'msg-field' }, el('label', { for: 'sty-lang' }, 'Idioma das mensagens aos membros'), el('select', { id: 'sty-lang', onchange: (e) => { st.lang = e.target.value; } }, Object.entries(I18N.LANGS).map(([v, l]) => el('option', { value: v, selected: (st.lang || 'pt') === v }, l))), el('small', { class: 'hint' }, 'Vale para os textos padrão. O que você escreveu fica como está.')),
        line('name', 'Nome no topo do quadro', 60, 'VANTIS SECURITY'), line('footer', 'Rodapé', 120, 'VANTIS SECURITY'),
        el('div', { class: 'row-actions' },
          el('button', { class: 'btn ghost small', type: 'button', onclick: () => customCall('PUT', 'style', { lang: st.lang }, 'Aparência padrão de volta.', (r) => { D.style = r.style; redraw(); }) }, 'Voltar ao padrão'),
          el('button', { class: 'btn small', type: 'button', onclick: () => customCall('PUT', 'style', st, 'Aparência salva.', () => { S.custom = null; isMod() ? renderModGuild() : renderGuild(); }) }, 'Salvar aparência'))));
  }

  function viewMessages() {
    const product = isMod() ? 'mod' : 'security';
    return [pageHead('Mensagens', 'Tudo o que o bot diz aos membros, do seu jeito. Sem mudar nada, vale o texto padrão.'), customBox((D, redraw) => {
      const items = D.items.filter((i) => i.product === product);
      return [styleCard(D, redraw), el('div', { class: 'msg-list' }, items.map((i) => {
        const [st, cls] = i.custom ? (i.custom.on ? ['Personalizada', 'ok'] : ['Desligada', 'idle']) : i.optIn ? ['Desligada', 'idle'] : ['Padrão', 'idle'];
        const text = i.custom || i.def;
        return el('article', { class: 'appeal' },
          el('div', { class: 'inc-top' }, el('b', {}, i.label), el('span', { class: `sig ${cls}` }, st), el('span', { class: 'inc-when' }, i.where)),
          el('p', { class: 'hint msg-cut' }, text.title || text.content || text.description || ''),
          el('button', { class: 'btn ghost small', type: 'button', 'aria-label': `Editar: ${i.label}`, onclick: () => editMessage(i, redraw) }, 'Editar'));
      }))];
    })];
  }

  // ---------------------------------------------------------------- respostas automáticas
  function editReply(r, redraw) {
    const D = S.custom;
    const st = r ? JSON.parse(JSON.stringify(r)) : { name: '', on: true, triggers: [], match: 'word', channelIds: [], roleIds: [], cooldown: 10, reply: true, remove: false, body: {} };
    const ed = bodyEditor(st.body, { vars: { user: 'marca a pessoa', username: 'nome da pessoa', server: 'nome do servidor', count: 'número de membros', 'random:a|b': 'sorteia um dos textos' }, style: D.style });
    const F = (label, ctl, help) => el('div', { class: 'msg-field' }, el('label', {}, label, help ? el('small', { class: 'hint' }, ` ${help}`) : null, ctl));
    const trig = el('textarea', { rows: '2', class: 'list-area', placeholder: 'um gatilho por linha, ex.: !regras' }); trig.value = st.triggers.join('\n');
    const name = el('input', { type: 'text', maxlength: '60', placeholder: 'Regras' }); name.value = st.name;
    const match = el('select', {}, [['word', 'Tem esta palavra ou frase'], ['exact', 'É exatamente isto'], ['starts', 'Começa com isto'], ['contains', 'Tem isto em qualquer parte'], ['wild', 'Modelo com * (ex.: como * servidor)']].map(([v, l]) => el('option', { value: v, selected: v === st.match }, l)));
    const cd = el('input', { type: 'number', min: '0', max: '3600', value: String(st.cooldown) });
    const check = (key, label) => el('label', { class: 'msg-on' }, el('span', { class: 'toggle' }, el('input', { type: 'checkbox', checked: st[key], onchange: (e) => { st[key] = e.target.checked; } }), el('span', {})), label);
    const picks = (key, items) => { const set = new Set(st[key]); return el('div', { class: 'pick-list' }, items.map(([id, label]) => el('button', { type: 'button', class: `pick${set.has(id) ? ' on' : ''}`, 'aria-pressed': String(set.has(id)), onclick: (e) => { if (set.has(id)) set.delete(id); else set.add(id); st[key] = [...set]; e.currentTarget.classList.toggle('on'); e.currentTarget.setAttribute('aria-pressed', String(set.has(id))); } }, label))); };
    const group = (label, node) => el('div', { class: 'msg-field' }, el('span', { class: 'msg-label' }, label), node);
    const read = () => ({ ...st, name: name.value, triggers: trig.value.split('\n').map((x) => x.trim()).filter(Boolean), match: match.value, cooldown: Number(cd.value), body: ed.read() });
    const save = el('button', { class: 'btn', type: 'button', onclick: () => customCall(r ? 'PUT' : 'POST', r ? `replies/${r.id}` : 'replies', read(), 'Resposta salva. Já está valendo.', async () => { S.custom = null; close(); redraw(); }) }, 'Salvar');
    const close = openDialog({ title: r ? `Resposta: ${r.name}` : 'Nova resposta', wide: true, body: [
      check('on', 'Ligada'), F('Nome', name), F('Gatilhos', trig), F('Quando responder', match), F('Espera entre respostas (segundos)', cd, 'no mesmo canal'),
      check('reply', 'Responder à mensagem da pessoa'), check('remove', 'Apagar a mensagem da pessoa'),
      group('Só nestes canais (nenhum = todos)', picks('channelIds', D.channels.map((c) => [c.id, `#${c.name}`]))), group('Só para estes cargos (nenhum = todos)', picks('roleIds', D.roles.map((x) => [x.id, `@${x.name}`]))), ed.nodes],
    actions: [el('button', { class: 'btn ghost', type: 'button', onclick: () => close() }, 'Cancelar'), save] });
  }

  function viewReplies() {
    return [pageHead('Respostas automáticas', 'Alguém escreve um gatilho e o bot responde. Serve para regras, dúvidas comuns e comandos seus, como !regras.'), customBox((D, redraw) => [
      el('div', { class: 'row-actions' }, el('button', { class: 'btn', type: 'button', onclick: () => editReply(null, redraw) }, 'Nova resposta'), el('span', { class: 'hint' }, `${D.replies.length} de ${D.replyMax}`)),
      D.replies.length ? el('div', { class: 'msg-list' }, D.replies.map((r) => el('article', { class: 'appeal' },
        el('div', { class: 'inc-top' }, el('b', {}, r.name), el('span', { class: `sig ${r.on ? 'ok' : 'idle'}` }, r.on ? 'Ligada' : 'Desligada')),
        el('p', { class: 'hint msg-cut' }, r.triggers.join(' · ')),
        el('div', { class: 'row-actions' },
          el('button', { class: 'btn ghost small', type: 'button', 'aria-label': `Editar: ${r.name}`, onclick: () => editReply(r, redraw) }, 'Editar'),
          el('button', { class: 'btn danger small', type: 'button', 'aria-label': `Apagar: ${r.name}`, onclick: async () => {
            if (!(await confirmBox({ title: `Apagar a resposta ${r.name}?`, text: 'Isso não pode ser desfeito.', ok: 'Apagar' }))) return;
            await customCall('DELETE', `replies/${r.id}`, null, 'Resposta apagada.', () => { S.custom = null; redraw(); });
          } }, 'Apagar'))))) : el('div', { class: 'empty mt-16' }, 'Nenhuma resposta ainda.')])];
  }

  // ---------------------------------------------------------------- convites
  function viewInvites() {
    const box = el('div', {}, el('p', { class: 'hint' }, 'Carregando…'));
    const gid = S.guildId;
    let D = null;
    S.invPeriod = S.invPeriod || 'all';
    const call = async (method, path, body, text) => {
      try { D = await api(method, `/api/guilds/${gid}/mod/invites${path}`, body); if (text) toast(typeof text === 'function' ? text(D) : text); paint(); return true; }
      catch (e) { toast(e.message, 'error'); if (!D) box.replaceChildren(el('div', { class: 'empty' }, e.message)); return false; }
    };
    const who = (id) => (id ? `@${D.names[id] || id}` : 'desconhecido');
    const roleName = (id) => { const r = S.data.roles.find((x) => x.id === id); return r ? `@${r.name}` : 'cargo apagado'; };

    function rankCard() {
      const list = S.invPeriod === 'all' ? D.ranking : D.month;
      return el('section', { class: 'section' },
        el('div', { class: 'section-head' }, el('div', {}, el('h2', {}, 'Ranking')), el('div', { class: 'chips' }, [['all', 'Desde sempre'], ['month', '30 dias']].map(([id, l]) => el('button', { class: 'chip', type: 'button', 'aria-selected': String(S.invPeriod === id), 'aria-pressed': String(S.invPeriod === id), onclick: () => { S.invPeriod = id; paint(); } }, l)))),
        list.length ? el('ol', { class: 'staff-list inv-rank' }, list.slice(0, 25).map((r, n) => {
          const bar = el('i', {}); requestAnimationFrame(() => { bar.style.width = `${Math.max(0, Math.round((r.total / Math.max(1, list[0].total)) * 100))}%`; });
          return el('li', {}, el('div', { class: 'staff-top' }, el('b', {}, `${n + 1}. ${who(r.id)}`), el('span', {}, `${r.total} convite(s)`)), el('div', { class: 'staff-bar', 'aria-hidden': 'true' }, bar),
            el('small', {}, `${r.real} no servidor · ${r.left} saíram · ${r.fake} não contaram`, r.bonus ? ` · ${r.bonus > 0 ? '+' : ''}${r.bonus} da equipe` : '', r.imported ? ` · ${r.imported} de antes do bot` : ''));
        })) : el('div', { class: 'empty' }, 'Ninguém convidou ainda.'));
    }
    function rewardCard() {
      const at = el('input', { type: 'number', min: '1', max: '100000', value: '5', 'aria-label': 'Convites' });
      const role = el('select', { 'aria-label': 'Cargo' }, S.data.roles.map((r) => el('option', { value: r.id }, `@${r.name}`)));
      const put = (rewards, text) => call('PUT', '/rewards', { rewards }, text);
      return el('section', { class: 'set-card' }, el('div', { class: 'set-desc' }, el('h2', {}, 'Prêmios'), el('p', {}, 'Quem chega ao número ganha o cargo sozinho. Cargos de staff não podem ser prêmio.')),
        el('div', { class: 'set-body' },
          D.rewards.length ? el('ul', { class: 'trust-list' }, D.rewards.map((r) => el('li', {}, el('div', { class: 'grow' }, el('b', {}, `${r.at} convites`), el('small', {}, roleName(r.roleId))),
            el('button', { class: 'btn ghost small', type: 'button', 'aria-label': `Tirar o prêmio de ${r.at} convites`, onclick: () => put(D.rewards.filter((x) => x !== r), 'Prêmio retirado. Quem já tem o cargo continua com ele.') }, 'Tirar')))) : el('p', { class: 'hint' }, 'Nenhum prêmio ainda.'),
          el('div', { class: 'inv-form' }, at, role, el('button', { class: 'btn small', type: 'button', onclick: () => put([...D.rewards, { at: Number(at.value), roleId: role.value }], (d) => (d.given ? `Prêmio criado. ${d.given} cargo(s) já entregue(s).` : 'Prêmio criado.')) }, 'Adicionar'))));
    }
    function codesCard() {
      return el('section', { class: 'section' }, el('div', { class: 'section-head' }, el('div', {}, el('h2', {}, 'Convites'), el('p', {}, 'Dê um nome a cada convite para saber de onde as pessoas vêm, como YouTube ou TikTok.'))),
        D.codes.length ? el('ul', { class: 'trust-list' }, D.codes.map((c) => {
          const name = el('input', { type: 'text', maxlength: '40', placeholder: 'Nome da divulgação', 'aria-label': `Nome do convite ${c.code}` }); name.value = c.label;
          name.addEventListener('change', () => call('PUT', '/label', { code: c.code, label: name.value }, 'Nome salvo.'));
          const pct = c.joins ? ` (${Math.round((c.stayed / c.joins) * 100)}%)` : '';
          return el('li', { class: 'inv-code' }, el('div', { class: 'grow' }, el('b', {}, c.code), el('small', {}, `${c.live ? `de ${who(c.by)}` : 'não existe mais'} · ${c.joins} entrada(s) · ${c.stayed} ficaram${pct}${c.uses != null ? ` · ${c.uses} usos no Discord` : ''}`)), name);
        })) : el('div', { class: 'empty' }, 'Nenhum convite ainda.'));
    }
    function staffCard() {
      const id = el('input', { type: 'text', placeholder: 'ID da pessoa', inputmode: 'numeric', maxlength: '20', 'aria-label': 'ID da pessoa' });
      const n = el('input', { type: 'number', value: '1', min: '-10000', max: '10000', 'aria-label': 'Quantidade' });
      return el('section', { class: 'set-card' }, el('div', { class: 'set-desc' }, el('h2', {}, 'Ajustes da equipe'), el('p', {}, 'Dar ou tirar convites, trazer os números antigos ou começar do zero.')),
        el('div', { class: 'set-body' },
          el('div', { class: 'inv-form' }, id, n, el('button', { class: 'btn small', type: 'button', onclick: () => call('POST', '/bonus', { userId: id.value.trim(), amount: Number(n.value) }, 'Convites ajustados.') }, 'Aplicar')),
          el('p', { class: 'hint' }, 'Use um número negativo para tirar.'),
          el('div', { class: 'row-actions' },
            el('button', { class: 'btn ghost small', type: 'button', onclick: async () => {
              if (await confirmBox({ title: 'Trazer os usos antigos?', text: 'Soma os usos que os convites atuais já tinham antes do bot. O Discord não diz se essas pessoas ainda estão no servidor.', ok: 'Trazer', danger: false })) call('POST', '/import', {}, (d) => `${d.imported.uses} uso(s) de ${d.imported.people} pessoa(s).`);
            } }, 'Trazer usos antigos'),
            el('button', { class: 'btn danger small', type: 'button', onclick: async () => {
              if (await confirmBox({ title: 'Zerar todos os convites?', text: 'O ranking inteiro volta a zero. **Isso não pode ser desfeito.**', ok: 'Zerar tudo' })) call('POST', '/reset', {}, 'Convites zerados.');
            } }, 'Zerar tudo'))));
    }
    function paint() {
      const max = Math.max(1, ...D.days);
      const chart = el('div', { class: 'inv-days', role: 'img', 'aria-label': `Entradas nos últimos 14 dias: ${D.days.join(', ')}` }, D.days.map((v, n) => { const b = el('i', { title: `${v} entrada(s), ${13 - n ? `há ${13 - n} dia(s)` : 'hoje'}` }); b.style.height = `${Math.max(4, Math.round((v / max) * 100))}%`; return b; }));
      box.replaceChildren(...[
        !D.enabled ? el('div', { class: 'signal-card attention' }, el('h2', {}, 'O rastreador está desligado'), el('p', {}, 'Ligue para saber quem convidou cada pessoa. Só conta quem entrar depois de ligar.'),
          el('div', { class: 'signal-facts' }, el('button', { class: 'btn', type: 'button', onclick: async () => { await saveMod({ invEnabled: true }); } }, 'Ligar rastreador'))) : null,
        !D.readable ? el('div', { class: 'signal-card alert' }, el('h2', {}, 'Não consigo ler os convites'), el('p', {}, 'Dê ao VANTIS a permissão Gerenciar servidor. Sem ela, não dá para saber quem convidou.')) : null,
        el('div', { class: 'mini-stats' },
          el('div', { class: 'mini-stat' }, el('span', {}, 'Entradas em 7 dias'), el('b', {}, String(D.stats.joins7))),
          el('div', { class: 'mini-stat' }, el('span', {}, 'Ainda no servidor'), el('b', {}, String(D.stats.stayed7))),
          el('div', { class: 'mini-stat' }, el('span', {}, 'Sem convite descoberto'), el('b', {}, String(D.stats.unknown7)))),
        el('p', { class: 'hint mt-16' }, 'Entradas por dia, nas últimas duas semanas'), chart,
        rankCard(), rewardCard(), codesCard(),
        el('section', { class: 'section' }, el('div', { class: 'section-head' }, el('h2', {}, 'Últimas entradas')),
          D.recent.length ? el('ul', { class: 'trust-list' }, D.recent.map((p) => el('li', {}, el('div', { class: 'grow' }, el('b', {}, who(p.id)), el('small', {}, p.by ? `convite de ${who(p.by)} (${p.code})` : p.code ? `convite ${p.code}` : 'não descobri o convite', ` · ${ago(p.at)}`)),
            p.fake ? el('span', { class: 'sig attention' }, p.fake === 'new' ? 'conta nova' : 'próprio convite') : p.left ? el('span', { class: 'sig idle' }, 'saiu') : null))) : el('div', { class: 'empty' }, 'Ninguém entrou desde que o rastreador foi ligado.')),
        staffCard()].filter(Boolean));
    }
    call('GET', '');
    return [pageHead('Convites', 'Quem convidou cada pessoa, o ranking e os prêmios.', el('a', { class: 'btn ghost small', href: `#/g/${gid}/m/convites` }, 'Configurar')), box];
  }

  /** "Configurar para mim": mostra o que vai fazer e só age com o clique. */
  function setupCard() {
    return customBox((D, redraw) => (D.setup.length ? el('section', { class: 'preset-card' },
      el('div', {}, el('h2', {}, 'Configurar para mim'), el('p', {}, 'O bot preenche só o que falta. O que você já escolheu não muda.')),
      el('div', {}, el('ul', { class: 'setup-list' }, D.setup.map((s) => el('li', {}, s.text))),
        el('button', { class: 'btn', type: 'button', onclick: async (e) => {
          e.currentTarget.disabled = true;
          const b = e.currentTarget;
          const okk = await customCall('POST', 'setup', {}, null, async (r) => {
            for (const f of r.failed) toast(f, 'error');
            if (r.done.length) toast('Pronto, configurado.');
            S.custom = null;
            if (isMod()) await reloadMod(); else await refresh();
          });
          if (!okk) b.disabled = false;
        } }, 'Configurar agora'))) : null));
  }

  /** O que o automod inteligente aprendeu com os enganos apontados. */
  function learnedCard() {
    return customBox((D, redraw) => {
      const list = Object.entries(D.learned);
      return list.length ? el('section', { class: 'preset-card' },
        el('div', {}, el('h2', {}, 'O que ele aprendeu'), el('p', {}, 'Cada "Foi engano" deixa a regra menos sensível neste servidor.')),
        el('div', {}, el('ul', { class: 'setup-list' }, list.map(([rule, n]) => el('li', {}, `${rule}: ${n} engano(s)`))),
          el('button', { class: 'btn ghost small', type: 'button', onclick: () => customCall('DELETE', 'learned', null, 'Aprendizado zerado.', () => { S.custom = null; redraw(); }) }, 'Zerar aprendizado'))) : null;
    });
  }

  // ================================================================ opções: tempo com unidade, blocos e busca
  const UNITS = [['seg', 1], ['min', 60], ['horas', 3600], ['dias', 86400], ['semanas', 604800]];
  const cleanLabel = (t) => t.replace(/\s*\((?:min|s|h|segundos|minutos|dias)\)/, '').replace(/\((?:min|s|h), /, '(');
  /** Campo de tempo: número + unidade. Guarda sempre na unidade que a opção usa. */
  function durationField({ id, value, min, max, base, onchange }) {
    const total = Number(value) * base;
    const units = UNITS.filter(([, n]) => n >= base && n <= max * base);
    let unit = [...units].reverse().find(([, n]) => total && total % n === 0) || units[0];
    const input = el('input', { type: 'number', id, min: '0', step: '1', inputmode: 'numeric', value: String(total / unit[1]) });
    const sel = el('select', { 'aria-label': 'Unidade de tempo' }, units.map((u) => el('option', { value: u[0], selected: u === unit }, u[0])));
    const read = () => {
      const n = (Number(input.value) * unit[1]) / base;
      const ok = input.value !== '' && Number.isInteger(n) && n >= min && n <= max;
      input.setAttribute('aria-invalid', String(!ok));
      const show = (x) => { const u = [...units].reverse().find(([, k]) => x && (x * base) % k === 0) || units[0]; return `${(x * base) / u[1]} ${u[0]}`; };
      input.title = ok ? '' : `Entre ${show(min)} e ${show(max)}`;
      if (ok) onchange(n);
    };
    input.addEventListener('input', read);
    sel.addEventListener('change', () => { unit = units.find((u) => u[0] === sel.value); read(); });
    return el('div', { class: 'dur-field' }, input, sel);
  }
  function baseOf(key) {
    if (key === 'capsMin') return 0;
    if (/Sec$/.test(key)) return 1;
    if (/Min$|^smartStep\d$/.test(key)) return 60;
    if (/Hours$/.test(key)) return 3600;
    if (/Days$/.test(key)) return 86400;
    return 0;
  }

  /** Linhas de um grupo; as que têm assunto ficam em blocos que abrem e fecham. */
  function optionRows(specs, row, get) {
    const out = [];
    let cur = null;
    for (const sp of specs) {
      if (!sp.section) { out.push(row(sp)); cur = null; continue; }
      if (!cur || cur.name !== sp.section) {
        const key = `${S.guildId}:${sp.section}`;
        const name = sp.section;
        const body = el('div', { class: 'cfg-sec-body' });
        const lead = specs.find((x) => x.section === name && x.type === 'bool');
        const on = lead && get(lead.key) && depOk(lead.dependsOn, get);
        const box = el('details', { class: 'cfg-sec', open: Boolean(S.openSec?.[key]), ontoggle: (e) => { (S.openSec ??= {})[key] = e.currentTarget.open; } },
          el('summary', {}, el('b', {}, name), lead ? el('span', { 'data-lead': lead.key, class: `sig ${on ? 'ok' : 'idle'}` }, on ? 'Ligado' : 'Desligado') : null), body);
        cur = { name, body };
        out.push(box);
      }
      cur.body.append(row(sp));
    }
    return out;
  }
  /** Busca: mostra só as opções que combinam, abrindo os blocos. */
  function optionSearch() {
    const norm = (t) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    const none = el('p', { class: 'hint', hidden: true }, 'Nenhuma opção com esse nome.');
    const input = el('input', { type: 'search', class: 'opt-search', placeholder: 'Procurar uma opção', 'aria-label': 'Procurar uma opção', oninput: (e) => {
      const q = norm(e.target.value.trim());
      let found = 0;
      document.querySelectorAll('.cfg-row').forEach((r) => { const hit = !q || norm(r.textContent).includes(q); r.classList.toggle('no-match', !hit); if (hit) found++; });
      document.querySelectorAll('.cfg-sec').forEach((s) => {
        const any = s.querySelector('.cfg-row:not(.no-match)');
        s.classList.toggle('no-match', !any);
        if (q) { s.dataset.was ??= String(s.open); s.open = Boolean(any); } else if (s.dataset.was) { s.open = s.dataset.was === 'true'; delete s.dataset.was; }
      });
      document.querySelectorAll('.set-card').forEach((c) => c.classList.toggle('no-match', Boolean(q) && !c.querySelector('.cfg-row:not(.no-match)')));
      none.hidden = found > 0;
    } });
    return el('div', { class: 'opt-search-box' }, input, none);
  }

  /** Punições por número de warns: quantas etapas a equipe quiser. */
  const STEP_KINDS = [['timeout', 'Castigar'], ['kick', 'Expulsar'], ['tempban', 'Banir por um tempo'], ['ban', 'Banir para sempre']];
  function stepsControl(id, value, set) {
    const list = JSON.parse(JSON.stringify(value || []));
    const box = el('div', { class: 'steps', id });
    const push = () => set(JSON.parse(JSON.stringify(list)));
    const draw = () => box.replaceChildren(
      ...list.map((s, i) => {
        const at = el('input', { type: 'number', min: '1', max: '100', value: String(s.at), 'aria-label': 'Número de warns', oninput: (e) => { s.at = Number(e.target.value); push(); } });
        const kind = el('select', { 'aria-label': 'O que fazer', onchange: (e) => { s.kind = e.target.value; s.min = { timeout: 60, tempban: 1440 }[s.kind] || 0; push(); draw(); } }, STEP_KINDS.map(([v, l]) => el('option', { value: v, selected: v === s.kind }, l)));
        return el('div', { class: 'step-row' }, el('span', {}, 'Com'), at, el('span', {}, 'warns:'), kind,
          s.kind === 'timeout' || s.kind === 'tempban' ? durationField({ value: s.min, min: 1, max: s.kind === 'timeout' ? 40320 : 525600, base: 60, onchange: (n) => { s.min = n; push(); } }) : null,
          el('button', { class: 'btn ghost small', type: 'button', 'aria-label': `Tirar a etapa ${i + 1}`, onclick: () => { list.splice(i, 1); push(); draw(); } }, 'Tirar'));
      }),
      list.length ? null : el('p', { class: 'hint' }, 'Nenhuma punição automática.'),
      el('button', { class: 'btn ghost small', type: 'button', disabled: list.length >= 20, onclick: () => { list.push({ at: Math.min(100, Math.max(0, ...list.map((s) => s.at)) + 3), kind: 'timeout', min: 60 }); push(); draw(); } }, 'Adicionar etapa'));
    const raw = box.replaceChildren.bind(box);
    box.replaceChildren = (...n) => raw(...n.filter(Boolean));
    draw();
    return box;
  }

  // ================================================================ regras montadas pela equipe
  const modCall = async (method, path, body, text) => {
    try { const r = await api(method, `/api/guilds/${S.guildId}/mod/${path}`, body); if (text) toast(text); return r; }
    catch (e) { toast(e.message, 'error'); return null; }
  };
  function partText(cat, p) {
    const spec = cat[p.type];
    if (!spec) return p.type;
    const bits = spec.fields.map((f) => {
      const v = p[f.key];
      if (f.type === 'lines') return v?.length ? v.slice(0, 3).join(', ') + (v.length > 3 ? '…' : '') : '';
      if (f.type === 'int') { const s = f.unit && { sec: 1, min: 60, day: 86400 }[f.unit] * v; const u = s && [...UNITS].reverse().find(([, n]) => s % n === 0); return u ? `${s / u[1]} ${u[0]}` : String(v); }
      if (f.type === 'role') return `@${S.data.roles.find((r) => r.id === v)?.name || 'cargo apagado'}`;
      if (f.type === 'channel') return `#${S.data.channels.find((c) => c.id === v)?.name || 'canal apagado'}`;
      return '';
    }).filter(Boolean);
    return `${p.not ? 'NÃO ' : ''}${spec.label}${bits.length ? `: ${bits.join(' · ')}` : ''}`;
  }
  const idPicker = (ids, items, onchange) => {
    const set = new Set(ids);
    return el('div', { class: 'pick-list' }, items.map(([id, label]) => el('button', { type: 'button', class: `pick${set.has(id) ? ' on' : ''}`, 'aria-pressed': String(set.has(id)), onclick: (e) => {
      if (set.has(id)) set.delete(id); else set.add(id);
      e.currentTarget.classList.toggle('on', set.has(id)); e.currentTarget.setAttribute('aria-pressed', String(set.has(id))); onchange([...set]);
    } }, label)));
  };

  function editRule(rule, D, redraw) {
    const cat = D.catalog;
    const st = { on: true, dry: false, edits: true, match: 'all', windowMin: 1440, conds: [], steps: [], channels: { mode: 'all', ids: [] }, roles: { mode: 'all', ids: [] }, name: '', ...JSON.parse(JSON.stringify(rule || {})) };
    const fresh = (catalog, type) => ({ type, ...Object.fromEntries(catalog[type].fields.map((f) => [f.key, f.def ?? (f.type === 'lines' ? [] : '')])) });
    const root = el('div', { class: 'rule-edit' });
    const fieldOf = (f, p) => {
      let ctl;
      if (f.type === 'choice') ctl = el('select', { onchange: (e) => { p[f.key] = e.target.value; } }, f.choices.map(([v, l]) => el('option', { value: v, selected: v === p[f.key] }, l)));
      else if (f.type === 'lines') { ctl = el('textarea', { rows: '3', class: 'list-area', oninput: (e) => { p[f.key] = e.target.value.split('\n').map((x) => x.trim()).filter(Boolean); } }); ctl.value = (p[f.key] || []).join('\n'); }
      else if (f.type === 'text') { ctl = el('textarea', { rows: '2', maxlength: String(f.max), oninput: (e) => { p[f.key] = e.target.value; } }); ctl.value = p[f.key] || ''; }
      else if (f.type === 'int') {
        ctl = f.unit ? durationField({ value: p[f.key], min: f.min, max: f.max, base: { sec: 1, min: 60, day: 86400 }[f.unit], onchange: (n) => { p[f.key] = n; } })
          : el('input', { type: 'number', min: String(f.min), max: String(f.max), value: String(p[f.key]), oninput: (e) => { p[f.key] = Number(e.target.value); } });
      } else {
        const items = f.type === 'role' ? S.data.roles.map((r) => [r.id, `@${r.name}`]) : S.data.channels.map((c) => [c.id, `#${c.name}`]);
        ctl = el('select', { onchange: (e) => { p[f.key] = e.target.value; } }, el('option', { value: '' }, 'Escolha'), items.map(([v, l]) => el('option', { value: v, selected: v === p[f.key] }, l)));
      }
      const lab = ctl.className === 'dur-field' ? 'div' : 'label';
      return el(lab, { class: 'msg-field' }, el('span', { class: 'msg-label' }, f.label), ctl);
    };
    const part = (catalog, arr, i, { not = false } = {}) => {
      const p = arr[i];
      return el('div', { class: 'rule-part' },
        el('div', { class: 'rule-part-head' },
          not ? el('select', { class: 'mini', 'aria-label': 'Tem ou não tem', onchange: (e) => { p.not = e.target.value === '1'; } }, el('option', { value: '0', selected: !p.not }, 'Se'), el('option', { value: '1', selected: Boolean(p.not) }, 'Se NÃO')) : null,
          el('select', { 'aria-label': 'Tipo', onchange: (e) => { const keep = p.not; arr[i] = fresh(catalog, e.target.value); if (keep) arr[i].not = true; draw(); } }, Object.entries(catalog).map(([v, s]) => el('option', { value: v, selected: v === p.type }, s.label))),
          el('button', { class: 'btn ghost small', type: 'button', 'aria-label': 'Tirar', onclick: () => { arr.splice(i, 1); draw(); } }, 'Tirar')),
        catalog[p.type].fields.length ? el('div', { class: 'rule-fields' }, catalog[p.type].fields.map((f) => fieldOf(f, p))) : null);
    };
    const scopeBox = (key, label, words, items) => el('div', { class: 'rule-scope' },
      el('label', { class: 'msg-field' }, el('span', { class: 'msg-label' }, label), el('select', { onchange: (e) => { st[key].mode = e.target.value; draw(); } }, [['all', words[0]], ['only', words[1]], ['except', words[2]]].map(([v, l]) => el('option', { value: v, selected: v === st[key].mode }, l)))),
      st[key].mode === 'all' ? null : idPicker(st[key].ids, items, (ids) => { st[key].ids = ids; }));
    const check = (key, label) => el('label', { class: 'msg-on' }, el('span', { class: 'toggle' }, el('input', { type: 'checkbox', checked: st[key], onchange: (e) => { st[key] = e.target.checked; } }), el('span', {})), label);
    const name = el('input', { type: 'text', maxlength: '60', placeholder: 'Ex.: Canal só de imagens', oninput: (e) => { st.name = e.target.value; } });
    name.value = st.name;
    const sample = el('textarea', { rows: '2', placeholder: 'Escreva uma mensagem de exemplo', 'aria-label': 'Mensagem de exemplo' });
    const result = el('div', { class: 'hint', role: 'status' });
    const test = el('button', { class: 'btn ghost small', type: 'button', onclick: async () => {
      const r = await modCall('POST', 'rules/test', { rule: st, text: sample.value });
      if (!r) return;
      result.replaceChildren(el('b', {}, r.match ? 'A regra agiria.' : 'A regra não agiria.'),
        el('ul', {}, r.conds.map((c) => el('li', {}, `${cat.conditions[c.type].label}: ${c.live ? 'só dá para conferir no servidor' : c.ok ? 'sim' : 'não'}`))));
    } }, 'Testar');
    const sec = (title, help, ...nodes) => el('section', { class: 'rule-sec' }, el('h3', {}, title), help ? el('p', { class: 'hint' }, help) : null, ...nodes);
    function draw() {
      const nodes = [
        sec('Nome', null, name, check('on', 'Ligada'), check('dry', 'Modo teste: só avisa nos logs, não faz nada')),
        sec('Quando', 'O que a mensagem precisa ter.',
          st.conds.length > 1 ? el('select', { 'aria-label': 'Como juntar', onchange: (e) => { st.match = e.target.value; } }, el('option', { value: 'all', selected: st.match === 'all' }, 'Todas as condições juntas'), el('option', { value: 'any', selected: st.match === 'any' }, 'Qualquer uma das condições')) : null,
          ...st.conds.map((_, i) => part(cat.conditions, st.conds, i, { not: true })),
          el('button', { class: 'btn ghost small', type: 'button', disabled: st.conds.length >= 10, onclick: () => { st.conds.push(fresh(cat.conditions, 'words')); draw(); } }, 'Adicionar condição')),
        sec('Onde e para quem', 'Dono, administradores e equipe nunca são punidos.',
          scopeBox('channels', 'Canais', ['Todos os canais', 'Só nestes', 'Todos, menos estes'], S.data.channels.map((c) => [c.id, `#${c.name}`])),
          scopeBox('roles', 'Cargos', ['Todos os membros', 'Só quem tem estes', 'Todos, menos quem tem estes'], S.data.roles.map((r) => [r.id, `@${r.name}`])),
          check('edits', 'Conferir também mensagens editadas')),
        sec('O que fazer', 'Quem repete pode receber uma ação mais forte.',
          ...st.steps.map((s, si) => el('div', { class: 'rule-step' },
            el('div', { class: 'rule-part-head' }, el('span', {}, 'A partir da'), el('input', { class: 'mini', type: 'number', min: '1', max: '50', value: String(s.at), 'aria-label': 'A partir de qual vez', oninput: (e) => { s.at = Number(e.target.value); } }), el('span', {}, 'ª vez'),
              st.steps.length > 1 ? el('button', { class: 'btn ghost small', type: 'button', onclick: () => { st.steps.splice(si, 1); draw(); } }, 'Tirar etapa') : null),
            ...s.actions.map((_, i) => part(cat.actions, s.actions, i)),
            el('button', { class: 'btn ghost small', type: 'button', disabled: s.actions.length >= 8, onclick: () => { s.actions.push(fresh(cat.actions, 'delete')); draw(); } }, 'Adicionar ação'))),
          el('div', { class: 'row-actions' }, el('button', { class: 'btn ghost small', type: 'button', disabled: st.steps.length >= 8, onclick: () => { st.steps.push({ at: Math.max(0, ...st.steps.map((s) => s.at)) + (st.steps.length ? 2 : 1), actions: [fresh(cat.actions, 'delete')] }); draw(); } }, 'Adicionar etapa')),
          el('div', { class: 'msg-field' }, el('span', { class: 'msg-label' }, 'Esquecer cada vez depois de'), durationField({ value: st.windowMin, min: 1, max: 525600, base: 60, onchange: (n) => { st.windowMin = n; } })),
          el('p', { class: 'hint' }, 'Nos textos: ', Object.entries(cat.vars).map(([k, t]) => `{${k}} ${t}`).join(' · '))),
        sec('Testar com um texto', null, sample, test, result),
      ];
      root.replaceChildren(...nodes);
    }
    draw();
    const save = el('button', { class: 'btn', type: 'button', onclick: async () => {
      const r = await modCall(rule?.id ? 'PUT' : 'POST', rule?.id ? `rules/${rule.id}` : 'rules', st, 'Regra salva. Já está valendo.');
      if (r) { D.rules = r.rules; close(); redraw(); }
    } }, 'Salvar regra');
    const close = openDialog({ title: rule?.id ? `Regra: ${rule.name}` : 'Nova regra', wide: true, body: root, actions: [el('button', { class: 'btn ghost', type: 'button', onclick: () => close() }, 'Cancelar'), save] });
  }

  function viewRules() {
    const gid = S.guildId;
    const box = el('div', {}, el('p', { class: 'hint' }, 'Carregando…'));
    let D = null;
    const draw = () => {
      const move = async (i, by) => { const ids = D.rules.map((r) => r.id); [ids[i], ids[i + by]] = [ids[i + by], ids[i]]; const r = await modCall('PUT', 'rules/order', { ids }); if (r) { D.rules = r.rules; draw(); } };
      const blank = { conds: [{ type: 'words', list: [], mode: 'word' }], steps: [{ at: 1, actions: [{ type: 'delete' }] }] };
      box.replaceChildren(
        el('div', { class: 'row-actions' }, el('button', { class: 'btn', type: 'button', onclick: () => editRule(blank, D, draw) }, 'Criar regra'), el('span', { class: 'hint' }, `${D.rules.length} de ${D.catalog.max}. Vale a primeira que combinar, de cima para baixo.`)),
        S.data.mod.enabled ? '' : el('p', { class: 'form-msg info mt-16' }, 'A moderação está pausada: nenhuma regra age até você ligar em Todos os módulos.'),
        D.rules.length ? el('div', { class: 'msg-list' }, D.rules.map((r, i) => el('article', { class: 'appeal rule-card' },
          el('div', { class: 'inc-top' }, el('b', {}, r.name), el('span', { class: `sig ${r.on && !r.dry ? 'ok' : 'idle'}` }, !r.on ? 'Desligada' : r.dry ? 'Em teste' : 'Ligada'),
            el('label', { class: 'toggle rule-on' }, el('input', { type: 'checkbox', checked: r.on, 'aria-label': `Ligar a regra ${r.name}`, onchange: async (e) => { const x = await modCall('PUT', `rules/${r.id}`, { ...r, on: e.target.checked }); if (x) D.rules = x.rules; draw(); } }), el('span', {}))),
          el('p', { class: 'rule-line' }, el('small', {}, 'Quando'), r.conds.map((c) => partText(D.catalog.conditions, c)).join(r.match === 'any' ? ' OU ' : ' E ')),
          r.steps.map((s) => el('p', { class: 'rule-line' }, el('small', {}, s.at === 1 && r.steps.length === 1 ? 'Faz' : `${s.at}ª vez`), s.actions.map((a) => partText(D.catalog.actions, a)).join(' + '))),
          el('div', { class: 'row-actions' },
            el('button', { class: 'btn ghost small', type: 'button', 'aria-label': `Editar: ${r.name}`, onclick: () => editRule(r, D, draw) }, 'Editar'),
            el('button', { class: 'btn ghost small', type: 'button', 'aria-label': `Duplicar: ${r.name}`, onclick: () => editRule({ ...r, id: undefined, name: `${r.name} (cópia)`.slice(0, 60) }, D, draw) }, 'Duplicar'),
            el('button', { class: 'btn ghost small', type: 'button', disabled: i === 0, 'aria-label': `Subir: ${r.name}`, onclick: () => move(i, -1) }, 'Subir'),
            el('button', { class: 'btn ghost small', type: 'button', disabled: i === D.rules.length - 1, 'aria-label': `Descer: ${r.name}`, onclick: () => move(i, 1) }, 'Descer'),
            el('button', { class: 'btn danger small', type: 'button', 'aria-label': `Apagar: ${r.name}`, onclick: async () => {
              if (!(await confirmBox({ title: `Apagar a regra ${r.name}?`, text: 'Você pode trazer de volta em Logs e números → Histórico.', ok: 'Apagar' }))) return;
              const x = await modCall('DELETE', `rules/${r.id}`, null, 'Regra apagada.'); if (x) { D.rules = x.rules; draw(); }
            } }, 'Apagar'))))) : el('div', { class: 'empty mt-16' }, 'Nenhuma regra ainda. Crie do zero ou comece por um modelo abaixo.'),
        el('section', { class: 'preset-card mt-16' }, el('div', {}, el('h2', {}, 'Começar por um modelo'), el('p', {}, 'Abre no editor para você mudar o que quiser. Nada vale antes de salvar.')),
          el('div', { class: 'preset-grid' }, D.catalog.templates.map((t) => el('button', { class: 'preset', type: 'button', onclick: () => editRule(t, D, draw) }, el('b', {}, t.name), el('span', {}, t.conds.map((c) => partText(D.catalog.conditions, c)).join(t.match === 'any' ? ' OU ' : ' E '))))))
      );
    };
    api('GET', `/api/guilds/${gid}/mod/rules`).then((r) => { if (S.guildId === gid) { D = r; draw(); } }).catch((e) => box.replaceChildren(el('div', { class: 'empty' }, e.message)));
    return [pageHead('Regras', 'Monte as suas: quando acontecer isto, neste canal, faça aquilo.'), box];
  }

  // ================================================================ histórico e cópia da configuração
  function viewHistory() {
    const gid = S.guildId;
    const box = el('div', {}, el('p', { class: 'hint' }, 'Carregando…'));
    const draw = (D) => {
      const file = el('input', { type: 'file', accept: 'application/json,.json', hidden: true, onchange: async (e) => {
        const f = e.target.files[0];
        e.target.value = '';
        if (!f) return;
        let data;
        try { if (f.size > 500_000) throw new Error('x'); data = JSON.parse(await f.text()); } catch { toast('Não consegui ler este arquivo.', 'error'); return; }
        if (!(await confirmBox({ title: `Importar ${f.name}?`, text: 'As opções do Mod passam a ser as do arquivo. Regras e respostas do arquivo são somadas às suas.', ok: 'Importar' }))) return;
        const r = await modCall('POST', 'history/import', data);
        if (!r) return;
        toast([`Importado: ${[`${r.changed} opção(ões)`, ...r.notes].join(', ')}.`, r.off ? `${r.off} ficou desligada porque usava canais ou cargos de outro servidor.` : '', r.skipped ? `${r.skipped} item(ns) não coube ou não é válido.` : ''].filter(Boolean).join(' '));
        S.custom = null; S.modDirty = {}; await reloadMod();
      } });
      box.replaceChildren(
        el('section', { class: 'preset-card' }, el('div', {}, el('h2', {}, 'Cópia da configuração'), el('p', {}, 'Guarde tudo num arquivo ou leve para outro servidor: opções, regras, respostas e mensagens.')),
          el('div', { class: 'row-actions' }, el('button', { class: 'btn ghost small', type: 'button', onclick: async () => {
            const r = await modCall('GET', 'history/export');
            if (!r) return;
            const a = el('a', { href: URL.createObjectURL(new Blob([JSON.stringify(r, null, 1)], { type: 'application/json' })), download: `vantis-mod-${gid}.json` });
            document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
          } }, 'Baixar cópia'), el('button', { class: 'btn ghost small', type: 'button', onclick: () => file.click() }, 'Importar arquivo'), file)),
        copyCard(),
        D.history.length ? el('div', { class: 'msg-list' }, D.history.map((h) => el('article', { class: 'appeal' },
          el('div', { class: 'inc-top' }, el('b', {}, h.what), h.undone ? el('span', { class: 'sig idle' }, 'Desfeita') : null, el('span', { class: 'inc-when' }, `${h.by} · ${new Date(h.at).toLocaleString(I18N.locale, { dateStyle: 'short', timeStyle: 'short' })}`)),
          h.can ? el('div', { class: 'row-actions' }, el('button', { class: 'btn ghost small', type: 'button', 'aria-label': `Desfazer: ${h.what}`, onclick: async () => {
            if (!(await confirmBox({ title: 'Desfazer esta mudança?', text: `${h.what} volta a ser como era antes dela.`, ok: 'Desfazer', danger: false }))) return;
            const r = await modCall('POST', `history/${h.id}/undo`, {}, 'Mudança desfeita.');
            if (r) { S.modDirty = {}; await reloadMod(); }
          } }, 'Desfazer')) : null))) : el('div', { class: 'empty mt-16' }, 'Nenhuma mudança registrada ainda.'));
    };
    api('GET', `/api/guilds/${gid}/mod/history`).then((r) => { if (S.guildId === gid) draw(r); }).catch((e) => box.replaceChildren(el('div', { class: 'empty' }, e.message)));
    return [pageHead('Histórico', 'Quem mudou o quê no Mod. Dá para voltar atrás.'), box];
  }

  // ================================================================ funções (uma página para cada)
  const featCall = async (method, path, body, text) => {
    const gid = S.guildId;
    const r = await modCall(method, `features${path ? `/${path}` : ''}`, body);
    if (!r || gid !== S.guildId) return null;
    if (r.features) { S.feat = { ...r, gid }; syncFeatures(); }
    if (r.message || text) toast(r.message || text);
    return r;
  };
  async function loadFeat() {
    if (S.feat?.gid === S.guildId) return S.feat;
    const gid = S.guildId;
    const r = await api('GET', `/api/guilds/${gid}/mod/features`);
    if (gid === S.guildId) S.feat = { ...r, gid };
    return S.feat;
  }
  /** O menu e a lista de funções usam o resumo que veio com o servidor. */
  function syncFeatures() {
    S.data.features = S.feat.features.map(({ id, group, name, desc, icon: ic, on, always, commands, items }) => ({ id, group, name, desc, icon: ic, on, always, commands, n: items.length }));
  }
  const fShown = (f, o) => !f.hidden && (!f.show || (f.show.is ? f.show.is.includes(o[f.show.key]) : f.show.not ? !f.show.not.includes(o[f.show.key]) : Boolean(o[f.show.key])));
  const UNIT_SEC = { sec: 1, min: 60, hour: 3600, day: 86400 };
  let featSeq = 0;

  /** Lista de canais ou cargos: os escolhidos aparecem como etiquetas e o resto fica num menu. */
  function multiPick(ids, items, set, label) {
    const list = [...(ids || [])];
    const box = el('div', { class: 'multi-pick', role: 'group', 'aria-label': label });
    const draw = () => {
      const name = new Map(items);
      const sel = el('select', { 'aria-label': `Adicionar em ${label}`, onchange: (e) => { if (!e.target.value) return; list.push(e.target.value); set([...list]); draw(); } }, el('option', { value: '' }, 'Adicionar…'), items.filter(([id]) => !list.includes(id)).map(([id, l]) => el('option', { value: id }, l)));
      box.replaceChildren(...list.map((id) => el('button', { type: 'button', class: 'pick on', title: 'Tirar', onclick: () => { list.splice(list.indexOf(id), 1); set([...list]); draw(); } }, name.get(id) || 'não existe mais', ' ×')), sel);
    };
    draw();
    return box;
  }
  function featItems(kind) {
    const D = S.feat;
    const text = D.channels.map((c) => [c.id, `#${c.name}`]); const other = (k) => D.others.filter((c) => c.kind === k).map((c) => [c.id, c.name]);
    return kind === 'voice' ? other('voice') : kind === 'category' ? other('category') : kind === 'any' ? [...text, ...other('category').map(([i, n]) => [i, `Categoria: ${n}`]), ...other('voice').map(([i, n]) => [i, `Voz: ${n}`])] : text;
  }
  const featRoles = () => S.feat.roles.map((r) => [r.id, `@${r.name}`]);

  /** Um campo. Muda `o[f.key]` e chama `changed`. */
  function featField(f, o, changed) {
    const id = `ff${++featSeq}`;
    const set = (v) => { o[f.key] = v; changed(f); };
    const v = o[f.key] ?? f.def;
    if (f.type === 'note') return el('p', { class: 'hint' }, f.label);
    const head = () => [el('label', { for: id }, f.label, f.required ? el('span', { class: 'req-dot', title: 'Obrigatório' }, ' *') : null), f.help ? el('small', { class: 'hint' }, f.help) : null];
    const wrap = (ctl, cls = '') => el('div', { class: `msg-field ${cls}` }, head(), ctl);
    switch (f.type) {
      case 'bool': return el('div', { class: 'msg-field' }, el('label', { class: 'msg-on' }, el('span', { class: 'toggle' }, el('input', { type: 'checkbox', id, checked: Boolean(v), onchange: (e) => set(e.target.checked) }), el('span', {})), f.label), f.help ? el('small', { class: 'hint' }, f.help) : null);
      case 'int': {
        if (f.unit) return wrap(durationField({ id, value: v, min: f.min, max: f.max, base: UNIT_SEC[f.unit], onchange: set }));
        return wrap(el('input', { type: 'number', id, min: f.min, max: f.max, step: '1', value: v, oninput: (e) => { const n = Number(e.target.value); const good = e.target.value !== '' && Number.isInteger(n) && n >= f.min && n <= f.max; e.target.setAttribute('aria-invalid', String(!good)); set(good ? n : e.target.value); } }), 'short');
      }
      case 'text': case 'emoji': { const i = el('input', { type: 'text', id, maxlength: f.max, placeholder: f.type === 'emoji' ? 'Ex.: ⭐ ou <:nome:id>' : null, oninput: (e) => set(e.target.value) }); i.value = v || ''; return wrap(i); }
      case 'area': { const i = el('textarea', { id, rows: '3', maxlength: f.max, oninput: (e) => set(e.target.value) }); i.value = v || ''; return wrap(i); }
      case 'lines': { const i = el('textarea', { id, rows: '3', class: 'list-area', oninput: (e) => set(e.target.value.split('\n').map((x) => x.trim()).filter(Boolean)) }); i.value = (v || []).join('\n'); return wrap(i); }
      case 'choice': return wrap(el('select', { id, onchange: (e) => set(e.target.value) }, f.choices.map(([c, l]) => el('option', { value: c, selected: c === v }, l))));
      case 'multi': {
        const on = new Set(v || []); const groups = new Map();
        for (const [c, l] of f.choices) { const [g, rest] = l.includes(': ') ? [l.split(': ')[0], l.slice(l.indexOf(': ') + 2)] : ['', l]; if (!groups.has(g)) groups.set(g, []); groups.get(g).push([c, rest]); }
        return el('div', { class: 'msg-field' }, el('span', { class: 'msg-label' }, f.label), [...groups].map(([g, l]) => {
          const boxes = el('div', { class: 'check-grid' }, l.map(([c, t]) => el('label', { class: 'check' }, el('input', { type: 'checkbox', checked: on.has(c), onchange: (e) => { if (e.target.checked) on.add(c); else on.delete(c); set([...on]); } }), t)));
          return el('div', { class: 'check-group' }, g ? el('div', { class: 'check-head' }, el('b', {}, g), el('button', { type: 'button', class: 'btn ghost small', onclick: () => { const all = l.every(([c]) => on.has(c)); for (const [c] of l) if (all) on.delete(c); else on.add(c); boxes.querySelectorAll('input').forEach((x) => { x.checked = !all; }); set([...on]); } }, 'Todos')) : null, boxes);
        }));
      }
      case 'channel': return wrap(el('select', { id, onchange: (e) => set(e.target.value || null) }, el('option', { value: '' }, 'Nenhum'), featItems(f.kind).map(([c, l]) => el('option', { value: c, selected: c === v }, l))));
      case 'role': return wrap(el('select', { id, onchange: (e) => set(e.target.value || null) }, el('option', { value: '' }, 'Nenhum'), featRoles().map(([c, l]) => el('option', { value: c, selected: c === v }, l))));
      case 'channels': return el('div', { class: 'msg-field' }, el('span', { class: 'msg-label' }, f.label), f.help ? el('small', { class: 'hint' }, f.help) : null, multiPick(v, featItems(f.kind), set, f.label));
      case 'roles': return el('div', { class: 'msg-field' }, el('span', { class: 'msg-label' }, f.label), f.help ? el('small', { class: 'hint' }, f.help) : null, multiPick(v, featRoles(), set, f.label));
      case 'color': return wrap(el('div', { class: 'row-actions' }, el('input', { type: 'color', id, value: v || '#8a0f1d', onchange: (e) => set(e.target.value) }), el('button', { class: 'btn ghost small', type: 'button', onclick: () => set(null) }, 'Cor padrão')));
      case 'date': { const i = el('input', { type: 'datetime-local', id, onchange: (e) => set(e.target.value ? new Date(e.target.value).getTime() : null) }); if (v) { const d = new Date(v); i.value = new Date(v - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16); } return wrap(i); }
      case 'body': {
        const box = el('div', { class: 'body-box' });
        const closed = () => { const cur = o[f.key]; box.replaceChildren(cur ? msgPreview(cur, S.feat.style, SAMPLE_VARS()) : el('p', { class: 'hint' }, 'Vazia'), el('div', { class: 'row-actions' }, el('button', { class: 'btn ghost small', type: 'button', onclick: open }, cur ? 'Editar mensagem' : 'Escrever mensagem'), cur ? el('button', { class: 'btn ghost small', type: 'button', onclick: () => { set(null); closed(); } }, 'Limpar') : null)); };
        const open = () => { const ed = bodyEditor(o[f.key] || {}, { vars: f.vars || {}, style: S.feat.style, onchange: (b) => set(Object.keys(b).length ? b : null) }); box.replaceChildren(ed.nodes, el('div', { class: 'row-actions' }, el('button', { class: 'btn ghost small', type: 'button', onclick: closed }, 'Fechar editor'))); };
        closed();
        return el('div', { class: 'msg-field' }, el('span', { class: 'msg-label' }, f.label, f.required ? ' *' : ''), box);
      }
      case 'list': {
        const list = (o[f.key] = JSON.parse(JSON.stringify(v || [])));
        const box = el('div', { class: 'sub-list' });
        const draw = () => box.replaceChildren(
          ...list.map((x, n) => el('div', { class: 'rule-part' }, featForm(f.fields, x, () => changed(f)), el('div', { class: 'row-actions' },
            el('button', { class: 'btn ghost small', type: 'button', disabled: n === 0, onclick: () => { [list[n - 1], list[n]] = [list[n], list[n - 1]]; changed(f); draw(); } }, 'Subir'),
            el('button', { class: 'btn ghost small', type: 'button', onclick: () => { list.splice(n, 1); changed(f); draw(); } }, 'Tirar')))),
          list.length < f.max ? el('button', { class: 'btn ghost small', type: 'button', onclick: () => { list.push(Object.fromEntries(f.fields.map((x) => [x.key, x.def ?? null]))); changed(f); draw(); } }, 'Adicionar') : el('span', { class: 'hint' }, `Máximo de ${f.max}.`));
        draw();
        return el('div', { class: 'msg-field' }, el('span', { class: 'msg-label' }, f.label), f.help ? el('small', { class: 'hint' }, f.help) : null, box);
      }
      default: return el('span', {});
    }
  }
  /** Vários campos. Os que dependem de outro aparecem e somem sozinhos. */
  function featForm(fields, o, changed) {
    const rows = fields.map((f) => [f, featField(f, o, (x) => { sync(); changed(x); })]);
    const sync = () => rows.forEach(([f, n]) => { n.hidden = !fShown(f, o); });
    sync();
    return el('div', { class: 'feat-form' }, rows.map(([, n]) => n));
  }

  function editFeatItem(feat, item, redraw) {
    const L = feat.list; const o = { ...Object.fromEntries(L.fields.map((f) => [f.key, f.def ?? null])), ...JSON.parse(JSON.stringify(item || {})) };
    let dirty = false; const form = featForm(L.fields, o, () => { dirty = true; });
    const fresh = !item?.id;
    const close = openDialog({ title: fresh ? `${L.fem ? 'Nova' : 'Novo'} ${L.name}` : item._title || L.name, wide: true, body: [form], actions: [
      el('button', { class: 'btn ghost', type: 'button', onclick: async () => { if (!dirty || window.confirm('Sair sem salvar?')) close(); } }, 'Cancelar'),
      el('button', { class: 'btn', type: 'button', onclick: async (e) => { const b = e.currentTarget; b.disabled = true; const r = await featCall(fresh ? 'POST' : 'PUT', `${feat.id}/items${fresh ? '' : `/${item.id}`}`, { ...o, on: item?.on !== false }, 'Salvo.'); b.disabled = false; if (r) { close(); redraw(); } } }, 'Salvar')] });
  }

  function viewFeature() {
    const box = el('div', {}, el('p', { class: 'hint' }, 'Carregando…'));
    const id = S.modFeat;
    const draw = () => { const feat = S.feat.features.find((x) => x.id === id); if (feat && S.modFeat === id) box.replaceChildren(...featurePage(feat, draw).filter(Boolean)); };
    loadFeat().then(draw).catch((e) => box.replaceChildren(el('div', { class: 'empty' }, e.message)));
    return [box];
  }
  function featurePage(feat, redraw) {
    const cfg = JSON.parse(JSON.stringify(feat.cfg));
    const save = el('button', { class: 'btn', type: 'button', disabled: true, onclick: async () => { const r = await featCall('PUT', `${feat.id}/cfg`, cfg, 'Opções salvas. Já estão valendo.'); if (r) redraw(); } }, 'Salvar opções');
    const sw = feat.always ? null : el('label', { class: 'toggle big', title: feat.on ? 'Desligar' : 'Ligar' }, el('input', { type: 'checkbox', checked: feat.on, 'aria-label': `${feat.name}: ${feat.on ? 'ligada' : 'desligada'}`, onchange: async (e) => {
      const t = e.target; const on = t.checked; t.disabled = true;
      if (on && !(await clashOk(feat.id, feat.name))) { t.checked = false; t.disabled = false; return; }
      const unsaved = on && !save.disabled ? await featCall('PUT', `${feat.id}/cfg`, cfg) : true; // liga já com o que está escrito
      const r = unsaved && (await featCall('PUT', `${feat.id}/on`, { on }, `${feat.name}: ${on ? 'ligado' : 'desligado'}.`));
      if (!r) { t.checked = !on; t.disabled = false; return; }
      renderModGuild();
    } }), el('span', {}));
    const L = feat.list;
    const items = L ? el('section', { class: 'feat-list' },
      el('div', { class: 'row-actions' }, el('button', { class: 'btn', type: 'button', disabled: feat.items.length >= L.max, onclick: () => editFeatItem(feat, null, redraw) }, `Criar ${L.name}`), el('span', { class: 'hint' }, `${feat.items.length} de ${L.max}`)),
      feat.items.length ? el('div', { class: 'msg-list' }, feat.items.map((it) => el('article', { class: 'appeal rule-card' },
        el('div', { class: 'inc-top' }, el('b', {}, it._title || L.name), it._state ? el('span', { class: 'sig idle' }, it._state) : null,
          L.noToggle ? null : el('label', { class: 'toggle rule-on' }, el('input', { type: 'checkbox', checked: it.on !== false, 'aria-label': `Ligar ${it._title}`, onchange: async (e) => { if (!(await featCall('PUT', `${feat.id}/items/${it.id}/on`, { on: e.target.checked }))) e.target.checked = !e.target.checked; else redraw(); } }), el('span', {}))),
        itemLine(feat, it),
        el('div', { class: 'row-actions' },
          el('button', { class: 'btn ghost small', type: 'button', 'aria-label': `Editar: ${it._title}`, onclick: () => editFeatItem(feat, it, redraw) }, 'Editar'),
          L.actions.map((a) => el('button', { class: `btn small${a.danger ? ' danger' : a.id === 'publish' || a.id === 'start' ? '' : ' ghost'}`, type: 'button', 'aria-label': `${a.label}: ${it._title}`, onclick: async (e) => { const b = e.currentTarget; if (a.confirm && !(await confirmBox({ title: `${a.label}?`, text: a.confirm, ok: a.label, danger: Boolean(a.danger) }))) return; b.disabled = true; const r = await featCall('POST', `${feat.id}/items/${it.id}/${a.id}`, {}); b.disabled = false; if (r) redraw(); } }, a.label)),
          el('button', { class: 'btn ghost small', type: 'button', disabled: feat.items.length >= L.max, 'aria-label': `Duplicar: ${it._title}`, onclick: () => { const c = JSON.parse(JSON.stringify(it)); for (const k of ['id', 'msgId', 'msgChannel', 'ref', 'refOf']) delete c[k]; if (c.name) c.name = `${c.name} 2`.slice(0, 60); editFeatItem(feat, c, redraw); } }, 'Duplicar'),
          el('button', { class: 'btn danger small', type: 'button', 'aria-label': `Apagar: ${it._title}`, onclick: async () => { if (!(await confirmBox({ title: `Apagar ${it._title || L.name}?`, text: 'Você pode trazer de volta em Logs e números → Histórico.', ok: 'Apagar' }))) return; if (await featCall('DELETE', `${feat.id}/items/${it.id}`, null, 'Apagado.')) redraw(); } }, 'Apagar'))))) : el('div', { class: 'empty mt-16' }, L.fem ? `Nenhuma ${L.name} ainda.` : `Nenhum ${L.name} ainda.`),
      L.templates.length ? el('section', { class: 'preset-card mt-16' }, el('div', {}, el('h2', {}, 'Começar por um modelo'), el('p', {}, 'Abre no editor para você mudar o que quiser.')), el('div', { class: 'preset-grid' }, L.templates.map((t) => el('button', { class: 'preset', type: 'button', onclick: () => editFeatItem(feat, t, redraw) }, el('b', {}, t.name))))) : null) : null;
    return [
      el('div', { class: 'feat-head' }, pageHead(feat.name, feat.desc), sw),
      feat.help ? el('p', { class: 'form-msg info' }, feat.help) : null,
      clashOf(feat.id).length ? el('p', { class: 'form-msg info' }, `${clashOf(feat.id).join(', ')} também costuma fazer isso. Se já faz aqui, use só um dos dois.`) : null,
      S.data.mod.enabled ? null : el('p', { class: 'form-msg info' }, 'A moderação está pausada: nada funciona até você ligar em Todos os módulos.'),
      feat.commands.length ? el('p', { class: 'hint' }, 'Comandos: ', feat.commands.map((c) => [el('code', {}, `/${c}`), ' '])) : null,
      feat.fields.length ? el('section', { class: 'feat-opts' }, el('h2', {}, 'Opções'), featForm(feat.fields, cfg, () => { save.disabled = false; }), el('div', { class: 'row-actions' }, save, feat.actions.map((a) => el('button', { class: `btn small${a.danger ? ' danger' : ' ghost'}`, type: 'button', onclick: async () => { if (a.confirm && !(await confirmBox({ title: `${a.label}?`, text: a.confirm, ok: a.label }))) return; if (await featCall('POST', `${feat.id}/action/${a.id}`, {})) redraw(); } }, a.label)))) : null,
      feat.id === 'comandos' ? commandControl(feat, redraw) : items,
      feat.panel && feat.id !== 'comandos' ? featPanel(feat) : null,
    ];
  }
  const itemLine = (feat, it) => (it._sub || it.channel ? el('p', { class: 'hint msg-cut' }, [it._sub, it.channel && `#${S.feat.channels.find((c) => c.id === it.channel)?.name || 'canal apagado'}`].filter(Boolean).join(' · ')) : null);

  /** Todos os comandos do Mod, com liga/desliga e limites. */
  function commandControl(feat, redraw) {
    const box = el('div', {}, el('p', { class: 'hint' }, 'Carregando…'));
    const draw = () => {
      const groups = new Map(); for (const c of S.commands.filter((x) => x.product === 'mod')) { const n = c.name.split(' ')[0]; if (!groups.has(c.group)) groups.set(c.group, new Map()); if (!groups.get(c.group).has(n)) groups.get(c.group).set(n, c.description); }
      const find = (n) => feat.items.find((x) => x.command === n); const set = async (n, on) => { const it = find(n); return it ? featCall('PUT', `comandos/items/${it.id}/on`, { on }) : on ? true : featCall('POST', 'comandos/items', { command: n, on: false }); };
      const q = el('input', { class: 'cmd-search', type: 'text', placeholder: 'Buscar comando', 'aria-label': 'Buscar comando' }); const out = el('div', {});
      const paint = () => out.replaceChildren(...[...groups].map(([g, l]) => {
        const names = [...l].filter(([n, d]) => fold(`${n} ${d}`).includes(fold(q.value))); if (!names.length) return null;
        const all = async (on) => { for (const [n] of names) if ((find(n)?.on !== false) !== on) { const r = await set(n, on); if (!r) break; feat = S.feat.features.find((x) => x.id === 'comandos'); } redraw(); };
        return el('section', { class: 'feat-opts' }, el('div', { class: 'check-head' }, el('h2', {}, g), el('div', { class: 'row-actions' }, el('button', { class: 'btn ghost small', type: 'button', onclick: () => all(true) }, 'Ligar todos'), el('button', { class: 'btn ghost small', type: 'button', onclick: () => all(false) }, 'Desligar todos'))),
          names.map(([n, d]) => { const it = find(n); return el('div', { class: 'cmd-line' }, el('div', { class: 'grow' }, el('code', {}, `/${n}`), el('p', { class: 'hint' }, d, it && [...it.roles, ...it.denyRoles, ...it.channels, ...it.denyChannels].length ? el('b', {}, ' · com limites') : null)), el('button', { class: 'btn ghost small', type: 'button', 'aria-label': `Limites de ${n}`, onclick: () => editFeatItem({ ...feat, list: { ...feat.list, fields: feat.list.fields.filter((x) => x.key !== 'command') } }, { ...(it || { command: n }), _title: `/${n}` }, redraw) }, 'Limites'), el('label', { class: 'toggle' }, el('input', { type: 'checkbox', checked: it?.on !== false, 'aria-label': `Comando ${n}`, onchange: async (e) => { if (await set(n, e.target.checked)) redraw(); else e.target.checked = !e.target.checked; } }), el('span', {}))); }));
      }).filter(Boolean));
      q.addEventListener('input', paint); paint();
      box.replaceChildren(el('div', { class: 'cmd-toolbar' }, q), out);
    };
    (S.commands ? Promise.resolve() : api('GET', '/api/commands').then((r) => { S.commands = r.commands; })).then(draw).catch((e) => box.replaceChildren(el('div', { class: 'empty' }, e.message)));
    return box;
  }

  // ---------------------------------------------------------------- o que cada função mostra
  function featPanel(feat) {
    const box = el('section', { class: 'feat-panel' });
    const who = (P, id) => (id ? `@${P.names[id] || id}` : '—');
    const when = (t) => new Date(t).toLocaleString(I18N.locale, { dateStyle: 'short', timeStyle: 'short' });
    const table = (head, rows, empty) => (rows.length ? el('div', { class: 'table-wrap' }, el('table', { class: 'feat-table' }, el('thead', {}, el('tr', {}, head.map((h) => el('th', {}, h)))), el('tbody', {}, rows.map((r) => el('tr', {}, r.map((c) => el('td', {}, c))))))) : el('p', { class: 'hint' }, empty));
    const load = (query = '') => api('GET', `/api/guilds/${S.guildId}/mod/features/${feat.id}/panel${query}`).then((P) => {
      const title = (t) => el('h2', {}, t);
      const DRAW = {
        tickets: () => [title(`Abertos agora: ${P.open.length}`), table(['Nº', 'Pessoa', 'Painel', 'Atende', 'Aberto em'], P.open.map((t) => [`#${t.n}`, who(P, t.user), t.panel, who(P, t.staff), when(t.at)]), 'Nenhum atendimento aberto.')],
        forms: () => [title('Últimas respostas'), P.subs.length ? P.subs.map((s) => el('details', { class: 'feat-sub' }, el('summary', {}, `#${s.id} ${s.name} · ${s.user ? who(P, s.user) : 'anônima'} · ${{ open: 'esperando', ok: 'aprovada', no: 'recusada' }[s.status]} · ${when(s.at)}`), s.answers.map(([a, b]) => el('p', {}, el('b', {}, `${a}: `), b || '—')))) : el('p', { class: 'hint' }, 'Nenhuma resposta ainda.')],
        niveis: () => [title('Ranking'), table(['', 'Pessoa', 'Nível', 'XP'], P.ranking.map((r, n) => [`${n + 1}º`, who(P, r.id), String(r.level), String(r.xp)]), 'Ninguém ganhou XP ainda.')],
        pontos: () => [title('Ranking'), table(['', 'Pessoa', 'Pontos'], P.ranking.map((r, n) => [`${n + 1}º`, who(P, r.id), String(r.xp)]), 'Ninguém tem pontos ainda.')],
        cargos: () => { const n = Object.values(P.uses).reduce((a, b) => a + b, 0); return [el('p', { class: 'hint' }, `Usado ${n} vez(es) nos últimos 100 dias.`)]; },
        proprios: () => [title('Mais usados'), table(['Comando', 'Vezes'], Object.entries(P.uses).sort((a, b) => b[1] - a[1]).slice(0, 20).map(([id, n]) => [feat.items.find((x) => x.id === id)?.name || 'apagado', String(n)]), 'Ninguém usou ainda.')],
        sorteios: () => [title('Situação'), table(['Sorteio', 'Participantes', 'Fim', 'Ganhou'], Object.entries(P.run).map(([id, r]) => [feat.items.find((x) => x.id === id)?.name || 'apagado', String(r.n), when(r.ended || r.end), r.winners.map((w) => who(P, w)).join(', ') || '—']), 'Nenhum sorteio começou ainda.')],
        estatisticas: () => statsPanel(P, load),
      };
      if (P.missingKey) { box.replaceChildren(el('p', { class: 'form-msg info' }, 'Falta a chave desta rede na hospedagem. Os avisos ficam guardados, mas nada é enviado.')); return; }
      box.replaceChildren(...(DRAW[feat.id]?.() || []).flat().filter(Boolean));
    }).catch((e) => box.replaceChildren(el('div', { class: 'empty' }, e.message)));
    load();
    return box;
  }
  function dayChart(title, rows, key, fmt = (n) => String(n)) {
    const ns = 'http://www.w3.org/2000/svg'; const mk = (t, a, x) => { const n = document.createElementNS(ns, t); for (const [k, v] of Object.entries(a)) n.setAttribute(k, v); if (x != null) n.textContent = x; return n; };
    const W = 360; const H = 130; const base = 104; const top = 8; const gap = rows.length > 40 ? 1 : 2; const bw = Math.min(24, (W - gap * (rows.length - 1)) / Math.max(1, rows.length)); const step = (W - bw) / Math.max(1, rows.length - 1);
    const vals = rows.map((r) => r[key] || 0); const max = Math.max(1, ...vals); const total = vals.reduce((a, b) => a + b, 0); const date = (k) => k.split('-').reverse().slice(0, 2).join('/');
    const svg = mk('svg', { class: 'rev-chart day-chart', viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': `${title}: ${total} no período` });
    svg.append(mk('line', { class: 'rev-grid', x1: 0, x2: W, y1: (base + top) / 2, y2: (base + top) / 2 }), mk('line', { class: 'rev-base', x1: 0, x2: W, y1: base + 0.5, y2: base + 0.5 }));
    const tip = el('span', { class: 'day-tip' }, rows.length ? `pico ${fmt(max === 1 && !total ? 0 : max)}` : '');
    const idle = tip.textContent;
    rows.forEach((r, i) => { const x = rows.length === 1 ? W / 2 - bw / 2 : i * step; const h = (vals[i] / max) * (base - top); const g = mk('g', { tabindex: '0', 'aria-label': `${date(r.k)}: ${vals[i]}` }); g.append(mk('rect', { class: 'rev-slot', x, y: top, width: Math.max(bw, step), height: base - top })); if (h) g.append(mk('path', { class: 'rev-bar', d: (() => { const q = Math.min(4, bw / 2, h); return `M${x} ${base}V${base - h + q}Q${x} ${base - h} ${x + q} ${base - h}H${x + bw - q}Q${x + bw} ${base - h} ${x + bw} ${base - h + q}V${base}Z`; })() })); const on = () => { tip.textContent = `${date(r.k)}: ${fmt(vals[i])}`; }; const off = () => { tip.textContent = idle; }; g.addEventListener('mouseenter', on); g.addEventListener('focus', on); g.addEventListener('mouseleave', off); g.addEventListener('blur', off); svg.append(g); });
    if (rows.length > 1) { svg.append(mk('text', { class: 'rev-day', x: 0, y: H - 6, 'text-anchor': 'start' }, date(rows[0].k))); const t = mk('text', { class: 'rev-day', x: W, y: H - 6 }, 'hoje'); t.style.textAnchor = 'end'; svg.append(t); svg.querySelector('text').style.textAnchor = 'start'; }
    return el('article', { class: 'day-card' }, el('div', { class: 'check-head' }, el('h3', {}, title), tip), svg);
  }
  function statsPanel(P, load) {
    const t = P.totals; const delta = (k) => { const d = t[k] - P.prev[k]; return !P.prev[k] && !t[k] ? 'igual' : `${d > 0 ? '+' : ''}${d} que no período anterior`; };
    const tile = (label, v, k) => el('div', { class: 'stat' }, el('b', {}, String(v)), el('span', {}, label), k ? el('small', { class: 'hint' }, delta(k)) : null);
    const top = (title, l) => el('article', { class: 'day-card' }, el('h3', {}, title), l.length ? el('ol', { class: 'top-list' }, l.map(([n, v]) => el('li', {}, el('span', { class: 'grow' }, n), el('b', {}, String(v))))) : el('p', { class: 'hint' }, 'Nada no período.'));
    const csv = () => { const cols = [['k', 'dia'], ['members', 'membros'], ['joins', 'entradas'], ['leaves', 'saidas'], ['msgs', 'mensagens'], ['chat', 'pessoas_falando'], ['voice', 'entradas_voz'], ['cmds', 'comandos'], ['auto', 'automod'], ['mod', 'moderacao']]; const text = [cols.map(([, l]) => l).join(','), ...P.rows.map((r) => cols.map(([k]) => r[k] ?? '').join(','))].join('\r\n'); const a = el('a', { href: URL.createObjectURL(new Blob([`﻿${text}`], { type: 'text/csv' })), download: `estatisticas-${P.span}d.csv` }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); };
    return [
      el('div', { class: 'row-actions' }, el('div', { class: 'chips', role: 'tablist', 'aria-label': 'Período' }, [[1, 'Hoje'], [7, '7 dias'], [30, '30 dias'], [90, '90 dias']].map(([n, l]) => el('button', { class: 'chip', type: 'button', role: 'tab', 'aria-selected': String(P.span === n), onclick: () => load(`?days=${n}`) }, l))), el('button', { class: 'btn ghost small', type: 'button', onclick: csv }, 'Baixar planilha')),
      el('div', { class: 'stats feat-stats' }, tile('Membros', P.members), tile('Saldo de membros', `${t.net > 0 ? '+' : ''}${t.net}`, 'net'), tile('Mensagens', t.msgs, 'msgs'), tile('Pessoas falando por dia', t.chat, 'chat'), tile('Ações do automod', t.auto, 'auto'), tile('Ações da equipe e do bot', t.mod, 'mod')),
      P.span > 1 ? el('div', { class: 'day-grid' }, [['Mensagens', 'msgs'], ['Pessoas falando', 'chat'], ['Entradas', 'joins'], ['Saídas', 'leaves'], ['Automod', 'auto'], ['Punições e casos', 'mod'], ['Comandos', 'cmds'], ['Entradas na voz', 'voice']].map(([l, k]) => dayChart(l, P.rows, k))) : null,
      el('div', { class: 'day-grid' }, top('Canais com mais mensagens', P.top.channels), top('Comandos mais usados', P.top.cmds), top('Regras que mais agiram', P.top.rules), top('Equipe', P.top.mods), top('Tipos de caso', P.top.types)),
      el('details', { class: 'feat-sub' }, el('summary', {}, 'Ver em tabela'), el('div', { class: 'table-wrap' }, el('table', { class: 'feat-table' }, el('thead', {}, el('tr', {}, ['Dia', 'Mensagens', 'Pessoas', 'Entradas', 'Saídas', 'Automod', 'Casos'].map((h) => el('th', {}, h)))), el('tbody', {}, P.rows.map((r) => el('tr', {}, [r.k, r.msgs, r.chat, r.joins, r.leaves, r.auto, r.mod].map((c) => el('td', {}, String(c))))))))),
    ];
  }

  /** Outro bot do servidor costuma fazer o mesmo: pergunta antes de ligar. */
  const clashOf = (key) => S.data.conflicts?.[key] || [];
  async function clashOk(key, name) {
    const bots = clashOf(key);
    return !bots.length || confirmBox({ title: `Ligar ${name}?`, text: `${bots.join(', ')} também costuma fazer isso. Se já faz aqui, vai sair **tudo em dobro**. Desligue lá antes.`, ok: 'Ligar assim mesmo', danger: false });
  }
  function featTile(m, done) {
    return el('article', { class: `module${m.on ? ' live' : ''}` },
      el('div', { class: 'module-head' }, el('span', { class: 'module-ico' }, icon(m.icon)), m.always ? null : el('label', { class: 'toggle' }, el('input', { type: 'checkbox', checked: m.on, 'aria-label': `${m.name}: ${m.on ? 'ligada' : 'desligada'}`, onchange: async (e) => { const t = e.target; const on = t.checked; if (on && !(await clashOk(m.id, m.name))) { t.checked = false; return; } const r = await featCall('PUT', `${m.id}/on`, { on }, `${m.name}: ${on ? 'ligado' : 'desligado'}.`); if (!r) { t.checked = !on; if (on) location.hash = `#/g/${S.guildId}/m/${m.id}`; } else { m.on = on; done(); } } }), el('span', {}))),
      el('h3', {}, m.name, helpBtn(m.id, m.name)), el('p', {}, m.desc), el('div', { class: 'module-foot' }, el('span', { class: 'module-state' }, m.always ? 'Sempre ativo' : m.on ? 'Ligado' : 'Desligado', m.n ? ` · ${m.n}` : ''), el('a', { href: `#/g/${S.guildId}/m/${m.id}` }, 'Ajustar')));
  }

  // ---------------------------------------------------------------- todas as funções
  function viewFunctions() {
    const d = S.data; const out = el('div', {}); const q = el('input', { class: 'cmd-search', type: 'text', placeholder: 'Buscar função (ex.: ticket, cargo, sorteio)', 'aria-label': 'Buscar função', autocomplete: 'off' });
    const tile = (m) => featTile(m, () => paint());
    const paint = () => { const l = S.data.features.filter((m) => fold(`${m.name} ${m.desc} ${m.commands.join(' ')}`).includes(fold(q.value.trim()))); out.replaceChildren(...(l.length ? d.featureGroups.map(([g, label]) => { const x = l.filter((m) => m.group === g); return x.length ? el('section', { class: 'module-area' }, el('h2', {}, label), el('div', { class: 'module-grid' }, x.map(tile))) : null; }).filter(Boolean) : [el('div', { class: 'empty' }, 'Nada encontrado.')])); };
    q.addEventListener('input', paint); paint();
    return [pageHead('Todas as funções', `${d.features.filter((m) => m.on && !m.always).length} de ${d.features.filter((m) => !m.always).length} ligadas. Todas começam desligadas.`), el('div', { class: 'cmd-toolbar' }, q), out];
  }

  // ================================================================ VANTIS Mod
  async function openModGuild(id, tab) {
    S.modSector = MOD_SECTORS.find(([x]) => tab === `s_${x}`)?.[0] || null;
    const group = MOD_GROUPS.some(([g]) => g === tab);
    S.modTab = MOD_TABS.some(([t]) => t === tab) ? tab : (group ? 'config' : S.modSector ? 'sector' : 'overview');
    S.modSection = group ? tab : null;
    S.modFeat = null;
    if (S.guildId !== id || !S.data || S.data.product !== 'mod') {
      S.modDirty = {};
      mount(loading('Carregando moderação…'));
      try {
        S.data = await api('GET', `/api/guilds/${id}/mod`);
        S.guildId = id; S.custom = null; S.feat = null;
      } catch (e) {
        toast(e.message, 'error');
        location.hash = '#/';
        return;
      }
    }
    if (!group && S.data.features?.some((x) => x.id === tab)) { S.modFeat = tab; S.modTab = 'functions'; }
    renderModGuild();
  }

  function renderModGuild() {
    clearTimeout(S.poll);
    const d = S.data;
    const view = d.locked ? viewModLocked : { sector: viewSector, functions: S.modFeat ? viewFeature : viewFunctions, overview: viewModOverview, modules: viewModModules, cases: viewModCases, member: viewMember, appeals: viewModAppeals, staff: viewModStaff, whitelist: viewWhitelist, messages: viewMessages, replies: viewReplies, invites: viewInvites, rules: viewRules, history: viewHistory, config: viewModConfig }[S.modTab];
    mount(shell(topbar(), el('main', { class: 'page', id: 'main' }, sectorBack(), view()), footer(), modSaveBar()));
    if (!d.locked && S.modTab === 'config') applyDeps(modSpecs(), modValue);
    flashPending();
  }

  async function reloadMod() {
    S.data = await api('GET', `/api/guilds/${S.guildId}/mod`);
    renderModGuild();
  }

  function modGuildNav() {
    const d = S.data;
    const list = el('div', { class: 'switcher-list', role: 'menu', hidden: true },
      (S.me.guilds || []).map((g) => el('a', { class: `switcher-row${g.id === S.guildId ? ' current' : ''}`, role: 'menuitem', href: `#/g/${g.id}/m/overview` },
        guildIco(g), el('span', { class: 'grow' }, g.name), el('span', { class: `dot ${g.modLicense?.active ? 'ok' : 'off'}`, title: g.modLicense?.active ? 'Com o Mod' : 'Sem o Mod' }))),
      el('a', { class: 'switcher-row all', role: 'menuitem', href: '#/' }, icon('servers'), el('span', {}, 'Todos os servidores')));
    const btn = el('button', { class: 'switcher', type: 'button', 'aria-haspopup': 'menu', 'aria-expanded': 'false', title: `Servidor: ${d.guild.name}` },
      guildIco(d.guild), el('span', { class: 'hub-label switcher-name' }, el('small', {}, 'Servidor · Mod'), d.guild.name), el('span', { class: 'hub-label' }, icon('chev', 'ico tiny')));
    const wrap = el('div', { class: 'switcher-wrap' }, btn, list);
    const close = () => { list.hidden = true; btn.setAttribute('aria-expanded', 'false'); document.removeEventListener('click', onDoc); };
    const onDoc = (e) => { if (!wrap.contains(e.target)) close(); };
    btn.addEventListener('click', (e) => { e.stopPropagation(); if (list.hidden) { list.hidden = false; btn.setAttribute('aria-expanded', 'true'); document.addEventListener('click', onDoc); } else close(); });
    return el('nav', { class: 'hub-group guild', 'aria-label': 'Moderação do servidor' }, wrap, sectorNav({ appeals: (d.appeals || []).filter((x) => x.status === 'pending').length }));
  }

  function viewModLocked() {
    const d = S.data;
    const acc = d.account || {};
    const free = (acc.slots || 0) - (acc.servers || []).length;
    let card;
    if (acc.active && !acc.owner) {
      card = el('div', { class: 'signal-card attention' },
        el('h2', {}, free > 0 ? 'O Mod ainda não está ligado aqui' : 'Suas vagas do Mod estão em uso'),
        el('p', {}, free > 0 ? `Seu VANTIS Mod tem ${free} vaga(s) livre(s). Use uma aqui.` : 'Libere a vaga de outro servidor na sua Assinatura ou compre um servidor adicional do Mod.'),
        el('div', { class: 'signal-facts' }, el('a', { class: 'btn ghost', href: '#/assinatura' }, 'Abrir minha assinatura')));
    } else {
      card = el('div', { class: 'signal-card alert' },
        el('h2', {}, 'Este servidor não tem o VANTIS Mod'),
        el('p', {}, 'A moderação completa (comandos, automod, anti-NSFW e anti-gore, logs, verificação) é uma assinatura separada do Security.'),
        el('div', { class: 'signal-facts' }, el('a', { class: 'btn', href: '/loja' }, 'Ver planos do Mod'), el('a', { class: 'btn ghost', href: '#/assinatura' }, 'Ativar uma key')));
    }
    return [pageHead(d.guild.name, 'Moderação deste servidor.'), card];
  }

  function viewModOverview() {
    const d = S.data;
    const st = d.stats;
    const mod = d.mod;
    const word = mod.enabled ? 'Moderação ativa' : 'Moderação pausada';
    const hero = el('section', { class: `hero ${mod.enabled ? 'state-ok' : 'state-paused'}` },
      radarField('radar hero-radar'),
      el('div', { class: 'hero-grad', 'aria-hidden': 'true' }),
      el('div', { class: 'hero-inner' },
        el('div', { class: 'hero-copy' },
          el('p', { class: 'hero-guild' }, guildIco(d.guild), el('span', {}, d.guild.name), el('span', { class: 'crumb-tag mod' }, 'VANTIS Mod')),
          el('h1', { class: 'hero-title' }, el('span', { class: 'state-dot', 'aria-hidden': 'true' }), word),
          el('p', { class: 'hero-lead' },
            el('span', { class: 'hero-next' }, mod.enabled ? 'Automod, comandos de moderação e logs funcionando neste servidor.' : 'Nada está sendo moderado automaticamente.'),
            el('span', { class: 'hero-meta' }, d.aiAvailable ? 'Análise de imagens por IA ligada.' : 'Análise de imagens por IA ainda não configurada neste bot.')),
          el('div', { class: 'hero-actions' },
            mod.enabled
              ? el('a', { class: 'btn ghost', href: `#/g/${d.guild.id}/m/modules` }, 'Ver módulos')
              : el('button', { class: 'btn hero-cta', type: 'button', onclick: () => saveMod({ enabled: true }) }, 'Ligar moderação')))));
    const stats = el('div', { class: 'stats' },
      el('div', { class: 'stat' }, el('b', { 'data-count': st.cases24h }, st.cases24h), el('span', {}, 'casos em 24h')),
      el('div', { class: 'stat' }, el('b', { 'data-count': st.automod24h }, st.automod24h), el('span', {}, 'mensagens barradas em 24h')),
      el('div', { class: 'stat' }, el('b', { 'data-count': st.warnsActive }, st.warnsActive), el('span', {}, 'warns ativos')),
      el('a', { class: 'stat link', href: `#/g/${d.guild.id}/m/modules` }, el('b', { 'data-count': modModulesOn(mod), 'data-suffix': `/${MOD_MODULE_COUNT}` }, `${modModulesOn(mod)}/${MOD_MODULE_COUNT}`), el('span', {}, 'módulos ligados')));
    const gid = d.guild.id;
    const steps = [
      [Boolean(mod.modLogChannelId), 'Escolha o canal dos casos', 'Onde cada ban, kick, castigo e warn fica registrado.', 'moderacao'],
      [Boolean(mod.logChannelId && (mod.logMessages || mod.logMembers || mod.logRoles || mod.logVoice)), 'Ligue os logs', 'Mensagens apagadas, entradas, saídas e cargos num canal da staff.', 'logs'],
      [Boolean(mod.automodEnabled && MOD_MODULES[0].items.some((m) => !m.master && mod[m.key])), 'Ligue o Automod', 'Um pacote pronto ou filtro por filtro, cada um com a sua punição.', 'automod'],
      [Boolean(mod.aiNsfw || mod.aiGore || mod.aiText), 'Proteja contra NSFW e gore', 'A IA apaga imagens impróprias e texto tóxico.', 'ia'],
      [Boolean(mod.verifyEnabled || mod.minAccountAgeDays || (mod.autoRoleIds || []).length || mod.welcomeEnabled), 'Configure a entrada de membros', 'Verificação, bloqueio de contas novas e boas-vindas.', 'entrada'],
    ];
    const done = steps.filter(([ok]) => ok).length;
    const signal = done < steps.length
      ? el('section', { class: 'guide-card' },
          el('div', { class: 'section-head' }, el('div', {}, el('h2', {}, 'Guia de ativação'), el('p', {}, `O Mod chega desligado para não mexer no seu servidor sem você mandar. ${done} de ${steps.length} passos feitos.`)),
            el('a', { class: 'btn ghost small', href: '#/comandos' }, 'Ver todos os comandos')),
          el('ol', { class: 'guide-steps' }, steps.map(([ok, title, text, g]) => el('li', { class: ok ? 'done' : '' },
            el('div', { class: 'grow' }, el('b', {}, title), el('span', {}, text)),
            ok ? el('span', { class: 'sig ok' }, 'Feito') : el('a', { class: 'btn small', href: `#/g/${gid}/m/${g}` }, 'Configurar')))))
      : null;
    const recent = d.cases.slice(0, 5);
    return [hero, stats, setupCard(), signal ? el('div', { class: 'section' }, signal) : null,
      el('div', { class: 'section' },
        el('div', { class: 'section-head' }, el('div', {}, el('h2', {}, 'Últimos casos'), el('p', {}, 'Ações de moderação mais recentes, manuais e automáticas.')),
          el('a', { class: 'btn ghost small', href: `#/g/${d.guild.id}/m/cases` }, 'Ver todos')),
        recent.length ? el('div', { class: 'inc-list' }, recent.map(caseItem)) : el('div', { class: 'empty' }, 'Nenhum caso ainda. Use /warn, /timeout, /ban ou deixe o automod trabalhar.'))];
  }

  function caseItem(c) {
    const sev = { ban: 'critical', tempban: 'high', kick: 'high', timeout: 'medium', warn: 'medium' }[c.type] || 'low';
    return el('div', { class: `inc sev-${sev} case-item${c.type === 'warn' && !c.active ? ' revoked' : ''}` },
      el('div', { class: 'inc-top' },
        el('b', {}, `#${c.id}  ${c.label}`),
        el('span', { class: `sig ${c.auto ? 'idle' : 'ok'}` }, c.auto ? 'automático' : `por @${c.modName || 'moderador'}`),
        c.type === 'warn' && !c.active ? el('span', { class: 'sig idle' }, 'anulado') : null,
        el('span', { class: 'inc-when' }, ago(c.at))),
      el('p', { class: 'inc-sum' }, el('button', { class: 'link-btn', type: 'button', title: 'Ficha do membro', onclick: () => openMember(c.userId) }, `@${c.userName || c.userId}`), `  ${c.reason}`),
      c.type === 'warn' && c.active ? el('div', { class: 'inc-actions' }, el('button', { class: 'btn ghost small', type: 'button', onclick: () => revokeWarn(c.id) }, 'Anular warn')) : null);
  }

  async function revokeWarn(n) {
    try { await api('POST', `/api/guilds/${S.guildId}/mod/cases/${n}/revoke`); toast(`Warn #${n} anulado: não conta mais.`); await reloadMod(); }
    catch (e) { toast(e.message, 'error'); }
  }

  function viewModCases() {
    const d = S.data;
    const F = [['all', 'Todos', () => true], ['warn', 'Warns', (c) => c.type === 'warn'], ['ban', 'Banimentos', (c) => c.type === 'ban' || c.type === 'tempban'],
      ['timeout', 'Castigos', (c) => c.type === 'timeout'], ['kick', 'Expulsões', (c) => c.type === 'kick'], ['auto', 'Automáticos', (c) => c.auto]];
    const f = F.find(([id]) => id === S.caseFilter) || F[0];
    const list = d.cases.filter(f[2]);
    return [pageHead('Casos', `Tudo o que a moderação fez neste servidor. ${d.stats.totalCases} caso(s) no total; os 100 mais recentes aparecem aqui.`),
      el('div', { class: 'chips', role: 'tablist' }, F.map(([id, label, fn]) => el('button', { class: 'chip', type: 'button', role: 'tab', 'aria-selected': String(S.caseFilter === id || (!S.caseFilter && id === 'all')), onclick: () => { S.caseFilter = id; renderModGuild(); } },
        label, el('span', { class: 'chip-n' }, String(d.cases.filter(fn).length))))),
      list.length ? el('div', { class: 'inc-list mt-16' }, list.map(caseItem)) : el('div', { class: 'empty mt-16' }, 'Nenhum caso com esse filtro.')];
  }

  // ---------------------------------------------------------------- recursos (equipe)
  const APPEAL_ST = { pending: ['Esperando resposta', 'attention'], working: ['Respondendo', 'attention'], accepted: ['Aceito', 'ok'], denied: ['Negado', 'alert'] };
  function viewModAppeals() {
    const d = S.data;
    const item = (a) => {
      const [label, cls] = APPEAL_ST[a.status] || [a.status, 'idle'];
      const answer = el('textarea', { rows: '2', maxlength: '500', placeholder: 'Resposta para a pessoa (opcional)', 'aria-label': `Resposta ao recurso ${a.id}` });
      const send = async (kind, e) => {
        const box = e.currentTarget.parentElement;
        box.querySelectorAll('button').forEach((b) => { b.disabled = true; });
        try { await api('POST', `/api/guilds/${S.guildId}/mod/appeals/${a.id}/${kind}`, { answer: answer.value }); toast(kind === 'accept' ? 'Recurso aceito.' : 'Recurso negado.'); await reloadMod(); }
        catch (err) { toast(err.message, 'error'); box.querySelectorAll('button').forEach((b) => { b.disabled = false; }); }
      };
      return el('article', { class: 'appeal' },
        el('div', { class: 'inc-top' }, el('b', {}, `@${a.username || a.userId}`), el('span', { class: `sig ${cls}` }, label), el('span', { class: 'inc-when' }, ago(a.at))),
        a.case ? el('p', { class: 'hint' }, `Caso #${a.case.id} · ${a.case.label}${a.case.auto ? ' automático' : a.modName ? ` por @${a.modName}` : ''}: ${a.case.reason}`) : el('p', { class: 'hint' }, 'O caso não está mais no histórico.'),
        el('p', { class: 'appeal-text' }, a.text),
        a.answer ? el('p', { class: 'hint' }, `Resposta${a.decidedByName ? ` de @${a.decidedByName}` : ''}: ${a.answer}`) : null,
        a.status === 'pending' ? el('div', { class: 'appeal-act' }, answer,
          a.case && !a.case.inForce ? el('p', { class: 'hint' }, 'Esta punição já acabou.') : null,
          el('div', { class: 'row-actions' },
            el('button', { class: 'btn danger small', type: 'button', onclick: (e) => send('deny', e) }, 'Negar'),
            el('button', { class: 'btn small', type: 'button', onclick: (e) => send('accept', e) }, 'Aceitar e retirar punição'))) : null);
    };
    return [pageHead('Recursos', 'Pedidos de revisão de quem foi punido. Aceitar retira a punição na hora.'),
      !d.mod.appealsEnabled ? el('div', { class: 'signal-card attention' }, el('h2', {}, 'Os recursos estão desligados'), el('p', {}, 'Ligue para quem foi punido poder pedir revisão pelo site.'),
        el('div', { class: 'signal-facts' }, el('button', { class: 'btn', type: 'button', onclick: () => saveMod({ appealsEnabled: true }) }, 'Ligar recursos'))) : null,
      d.appeals.length ? el('div', { class: 'appeal-list' }, d.appeals.map(item)) : el('div', { class: 'empty mt-16' }, 'Nenhum recurso ainda.')];
  }

  // ---------------------------------------------------------------- equipe (estatísticas)
  function viewModStaff() {
    S.staffDays = S.staffDays || 30;
    const body = el('div', {}, el('p', { class: 'hint' }, 'Carregando…'));
    const TYPE = { ban: 'ban', tempban: 'ban temp.', unban: 'desban', kick: 'expulsão', timeout: 'castigo', untimeout: 'castigo retirado', warn: 'warn', note: 'nota', clearwarns: 'limpeza de warns' };
    const load = async () => {
      const gid = S.guildId;
      try {
        const r = await api('GET', `/api/guilds/${gid}/mod/stats?days=${S.staffDays}`);
        const max = Math.max(1, ...r.staff.map((m) => m.total));
        body.replaceChildren(el('div', {},
          el('div', { class: 'mini-stats' },
            el('div', { class: 'mini-stat' }, el('span', {}, 'Ações da equipe'), el('b', {}, String(r.manual))),
            el('div', { class: 'mini-stat' }, el('span', {}, 'Ações automáticas'), el('b', {}, String(r.auto))),
            el('div', { class: 'mini-stat' }, el('span', {}, 'Pessoas ativas'), el('b', {}, String(r.staff.length)))),
          r.partial ? el('p', { class: 'hint mt-16' }, 'O histórico guarda os 3.000 casos mais recentes: os números deste período estão incompletos.') : null,
          r.staff.length
            ? el('ul', { class: 'staff-list' }, r.staff.map((m) => {
                const bar = el('i', {}); requestAnimationFrame(() => { bar.style.width = `${Math.round((m.total / max) * 100)}%`; });
                return el('li', {},
                  el('div', { class: 'staff-top' }, el('b', {}, m.username ? `@${m.username}` : m.id), el('span', {}, `${m.total} ${m.total === 1 ? 'ação' : 'ações'} · última ${ago(m.lastAt)}`)),
                  el('div', { class: 'staff-bar', 'aria-hidden': 'true' }, bar),
                  el('small', {}, Object.entries(m.types).sort((a, b) => b[1] - a[1]).map(([t, n]) => `${n} ${TYPE[t] || t}`).join(' · '), m.overturned ? ` · ${m.overturned} revertida(s) por recurso` : ''));
              }))
            : el('div', { class: 'empty mt-16' }, 'Ninguém da equipe moderou pelo bot neste período.')));
      } catch (e) { body.replaceChildren(el('div', { class: 'empty' }, e.message)); }
    };
    load();
    return [pageHead('Equipe', 'Quem moderou pelo bot, quanto e quando. Ações feitas direto no Discord não entram.',
      el('div', { class: 'chips' }, [7, 30, 90].map((n) => el('button', { class: 'chip', type: 'button', 'aria-pressed': String(S.staffDays === n), 'aria-selected': String(S.staffDays === n), onclick: () => { S.staffDays = n; renderModGuild(); } }, `${n} dias`)))), body];
  }

  // ---------------------------------------------------------------- ficha do membro (equipe)
  const raw = (x) => document.createTextNode(String(x ?? '')); // nome e texto de gente: nunca traduz
  function openMember(id) {
    S.memberId = id;
    const to = `#/g/${S.guildId}/m/member`;
    if (location.hash === to) renderModGuild(); else location.hash = to;
  }
  const statBox = (label, value, sub) => el('div', { class: 'mini-stat' }, el('span', {}, label), el('b', {}, String(value)), sub ? el('small', { class: 'hint' }, sub) : null);
  const levelSub = (l) => [l.rank ? `${l.rank}º de ${l.people}` : null, `Faltam ${l.next - l.rest} XP para o nível ${l.level + 1}`].filter(Boolean).map((x) => t_(x)).join(' · ');
  const ticketItem = (x, extra) => el('article', { class: 'appeal' },
    el('div', { class: 'inc-top' }, el('b', {}, raw(`#${x.n} ${x.panel}`)), extra ? el('span', { class: 'sig idle' }, raw(extra)) : null, el('a', { class: 'btn ghost small inc-when', href: x.url, target: '_blank', rel: 'noopener' }, 'Abrir no Discord')),
    x.subject ? el('p', { class: 'hint' }, raw(x.subject)) : null);
  function viewMember() {
    const gid = S.guildId;
    const box = el('div', { class: 'mt-16' });
    let run = 0; // só a última busca pode desenhar
    const still = (n) => n === run && S.guildId === gid && S.modTab === 'member';
    const q = el('input', { class: 'cmd-search', type: 'search', placeholder: 'Procure pelo nome ou cole o ID', 'aria-label': 'Procure pelo nome ou cole o ID', autocomplete: 'off', maxlength: '60' });
    const wait = () => { box.replaceChildren(el('p', { class: 'hint' }, 'Carregando…')); return ++run; };
    const fail = (n, e) => { if (still(n)) box.replaceChildren(el('div', { class: 'empty' }, e.message)); };
    const open = async (id) => {
      S.memberId = id;
      const n = wait();
      try { const f = await api('GET', `/api/guilds/${gid}/mod/member/${id}`); if (still(n)) draw(f); } catch (e) { fail(n, e); }
    };
    const find = async () => {
      const v = q.value.trim();
      if (!v) return;
      const id = v.match(/^<?@?!?(\d{17,20})>?$/)?.[1];
      if (id) { open(id); return; }
      S.memberId = null;
      const n = wait();
      try {
        const r = await api('GET', `/api/guilds/${gid}/mod/member?q=${encodeURIComponent(v)}`);
        if (!still(n)) return;
        box.replaceChildren(r.rows.length ? el('div', { class: 'member-rows' }, r.rows.map((m) => el('button', { class: 'member-row', type: 'button', onclick: () => open(m.id) },
          m.avatarUrl ? el('img', { src: m.avatarUrl, alt: '' }) : el('span', { class: 'member-no' }), el('span', { class: 'grow' }, el('b', {}, raw(m.name)), el('small', {}, raw(`@${m.username}`))), m.inServer === false ? el('span', { class: 'sig idle' }, 'Fora do servidor') : null)))
          : el('div', { class: 'empty' }, 'Ninguém encontrado.'));
      } catch (e) { fail(n, e); }
    };
    const draw = (f) => {
      const text = el('textarea', { rows: '2', maxlength: '500', placeholder: 'Só a equipe vê esta nota.', 'aria-label': 'Adicionar nota' });
      const form = el('form', { class: 'appeal-act', onsubmit: async (e) => {
        e.preventDefault();
        const n = run;
        const b = form.querySelector('button'); b.disabled = true;
        try { const r = await api('POST', `/api/guilds/${gid}/mod/member/${f.id}/notes`, { text: text.value }); toast('Nota guardada.'); if (still(n)) draw(r); }
        catch (err) { toast(err.message, 'error'); b.disabled = false; }
      } }, text, el('button', { class: 'btn small', type: 'submit' }, 'Adicionar nota'));
      const part = (title, node) => el('section', { class: 'section' }, el('h2', {}, title), node);
      const line = [f.createdAt ? `${t_('Conta criada')}: ${fmtDate(f.createdAt)}` : null, f.joinedAt ? `${t_('Entrou no servidor')}: ${fmtDate(f.joinedAt)}` : null, f.invites?.by ? `${t_('Convidado por')}: @${f.invites.by}` : null];
      const pill = (r) => { const d = el('span', { class: 'dot' }); if (r.color && r.color !== '#000000') d.style.background = r.color; return el('span', { class: 'role-pill' }, d, raw(r.name)); };
      const appeal = (a) => { const [label, cls] = APPEAL_ST[a.status] || [a.status, 'idle']; return el('article', { class: 'appeal' }, el('div', { class: 'inc-top' }, el('b', {}, `#${a.caseId}`), el('span', { class: `sig ${cls}` }, label), el('span', { class: 'inc-when' }, ago(a.at))), el('p', { class: 'appeal-text' }, raw(a.text))); };
      box.replaceChildren(el('div', {},
        el('section', { class: 'member-card' }, f.avatarUrl ? el('img', { src: f.avatarUrl, alt: '' }) : el('span', { class: 'member-no' }),
          el('div', { class: 'grow' }, el('h2', {}, raw(f.name)), el('p', { class: 'hint' }, raw(`@${f.username} · ${f.id}`)),
            el('div', { class: 'member-tags' }, f.inServer ? null : el('span', { class: 'sig idle' }, 'Fora do servidor'), f.bot ? el('span', { class: 'sig idle' }, 'Bot') : null, f.whitelisted ? el('span', { class: 'sig ok' }, 'Na whitelist') : null, f.timeoutUntil ? el('span', { class: 'sig alert' }, 'Em castigo') : null),
            el('p', { class: 'hint' }, raw(line.filter(Boolean).join(' · '))))),
        el('div', { class: 'mini-stats' }, statBox('Warns que contam', f.warns), statBox('Casos', f.totalCases), f.level ? statBox('Nível', f.level.level) : null, f.points ? statBox('Pontos', f.points.n) : null, f.invites ? statBox('Convites', f.invites.total) : null, statBox('Tickets abertos', f.tickets.length)),
        f.roles.length ? part('Cargos', el('div', { class: 'member-tags' }, f.roles.map(pill))) : null,
        part('Casos', f.cases.length ? el('div', { class: 'inc-list' }, f.cases.map((c) => caseItem({ ...c, userId: f.id, userName: f.username, modName: c.by }))) : el('div', { class: 'empty' }, 'Nenhuma punição.')),
        part('Adicionar nota', form),
        f.appeals.length ? part('Recursos', el('div', { class: 'appeal-list' }, f.appeals.map(appeal))) : null,
        f.tickets.length ? part('Tickets abertos', el('div', { class: 'appeal-list' }, f.tickets.map((x) => ticketItem(x, x.staff ? `@${x.staff}` : '')))) : null,
        f.alerts.length ? part('Alertas do Anti-raid', el('div', { class: 'appeal-list' }, f.alerts.map((a) => el('article', { class: 'appeal' }, el('div', { class: 'inc-top' }, el('b', {}, a.label), el('span', { class: 'sig idle' }, SEV[a.severity] || a.severity), el('span', { class: 'inc-when' }, ago(a.at))))))) : null));
    };
    if (S.memberGuild !== gid) { if (S.memberGuild) S.memberId = null; S.memberGuild = gid; }
    if (S.memberId) open(S.memberId);
    return [pageHead('Ficha do membro', 'Tudo sobre uma pessoa numa tela só.'),
      el('form', { class: 'cmd-toolbar', onsubmit: (e) => { e.preventDefault(); find(); } }, q, el('button', { class: 'btn small', type: 'submit' }, 'Buscar')), box];
  }

  // ---------------------------------------------------------------- alertas no celular
  async function openAlertPrefs() {
    const gid = S.guildId;
    let r;
    try { r = await api('GET', `/api/guilds/${gid}/alerts`); } catch (e) { toast(e.message, 'error'); return; }
    const p = r.pref;
    const opts = [['off', r.owner ? 'Não escolher (só o que precisa de você)' : 'Nenhum'], ['critical', 'Só ataques graves'], ['high', 'Graves e altos'], ['medium', 'Graves, altos e médios'], ['low', 'Todos']];
    const level = el('select', { id: 'al-level' }, opts.map(([v, l]) => el('option', { value: v, selected: (p?.level || 'off') === v }, l)));
    const hours = (id, v) => el('select', { id }, Array.from({ length: 24 }, (_, h) => el('option', { value: String(h), selected: h === v }, `${String(h).padStart(2, '0')}:00`)));
    const from = hours('al-from', p?.quiet?.from ?? 23); const to = hours('al-to', p?.quiet?.to ?? 8);
    const on = el('input', { type: 'checkbox', checked: Boolean(p?.quiet) });
    const when = el('div', { class: 'al-hours' }, el('label', { for: 'al-from' }, 'Das ', from), el('label', { for: 'al-to' }, 'até ', to));
    const quiet = el('label', { class: 'msg-on' }, el('span', { class: 'toggle' }, on, el('span', {})), 'Não me avisar num horário');
    const sync = () => { quiet.hidden = level.value === 'off'; when.hidden = quiet.hidden || !on.checked; };
    level.addEventListener('change', sync); on.addEventListener('change', sync); sync();
    const save = el('button', { class: 'btn', type: 'button', onclick: async () => {
      save.disabled = true;
      try {
        await api('PUT', `/api/guilds/${gid}/alerts`, { level: level.value, quiet: on.checked ? { from: Number(from.value), to: Number(to.value) } : null, tz: Intl.DateTimeFormat().resolvedOptions().timeZone });
        toast('Avisos salvos.'); close();
      } catch (e) { toast(e.message, 'error'); save.disabled = false; }
    } }, 'Salvar avisos');
    const close = openDialog({ title: 'Alertas no meu celular', body: [
      el('p', {}, 'O VANTIS manda por mensagem privada. Com o Discord no celular, chega a notificação. Vale só para você e só neste servidor.'),
      el('div', { class: 'msg-field' }, el('label', { for: 'al-level' }, 'O que quero receber'), level), quiet, when,
      el('p', { class: 'hint' }, 'Com os avisos ligados, ataque grave chega a qualquer hora. Sua DM precisa aceitar mensagens de membros do servidor.'),
    ], actions: [el('button', { class: 'btn ghost', type: 'button', onclick: () => close() }, 'Cancelar'), save] });
  }

  // ---------------------------------------------------------------- copiar de outro servidor
  function copyCard() {
    const gid = S.guildId;
    const box = el('div', {});
    const reload = async () => { S.custom = null; S.feat = null; S.modDirty = {}; S.dirty = {}; if (inMod()) await reloadMod(); else { S.data = await api('GET', `/api/guilds/${gid}`); renderGuild(); } };
    const draw = (r) => {
      if (!r.servers.length && !r.last) return;
      const sel = el('select', { 'aria-label': 'Copiar de outro servidor' }, r.servers.map((x) => el('option', { value: x.id }, raw(x.name))));
      const go = () => {
        const from = r.servers.find((x) => x.id === sel.value);
        const here = inMod() ? 'mod' : 'security';
        const picks = [['security', 'Anti-raid: limites e reações'], ['mod', 'Mod: opções, regras, respostas, mensagens e funções']].filter(([k]) => from[k]).map(([k, label]) => [k, el('input', { type: 'checkbox', checked: k === here }), label]);
        const ok = el('button', { class: 'btn', type: 'button', onclick: async () => {
          ok.disabled = true;
          try {
            const out = await api('POST', `/api/guilds/${gid}/copy`, { from: from.id, ...Object.fromEntries(picks.map(([k, i]) => [k, i.checked])) });
            close();
            toast([`${out.notes.join('. ')}.`, out.lost ? `${out.lost} item(ns) ficou de fora ou desligado.` : ''].filter(Boolean).join(' '));
            if (S.guildId === gid) await reload();
          } catch (e) { toast(e.message, 'error'); ok.disabled = false; }
        } }, 'Copiar');
        const close = openDialog({ title: `Copiar de ${from.name}?`, body: [
          el('p', {}, 'As opções daqui passam a ser as de lá. Canais e cargos são achados pelo nome. As funções do Mod chegam desligadas, para você conferir.'),
          ...picks.map(([, i, label]) => el('label', { class: 'msg-on' }, el('span', { class: 'toggle' }, i, el('span', {})), label)),
          el('p', { class: 'hint' }, 'Whitelist, acessos e backups não são copiados. Dá para desfazer.'),
        ], actions: [el('button', { class: 'btn ghost', type: 'button', onclick: () => close() }, 'Cancelar'), ok] });
      };
      box.replaceChildren(el('section', { class: 'preset-card mt-16' }, el('div', {}, el('h2', {}, 'Copiar de outro servidor'), el('p', {}, 'Use aqui a mesma configuração de outro servidor seu.')),
        el('div', { class: 'row-actions' }, r.servers.length ? [sel, el('button', { class: 'btn ghost small', type: 'button', onclick: go }, 'Copiar')] : null,
          r.last ? el('button', { class: 'btn ghost small', type: 'button', onclick: async () => {
            if (!(await confirmBox({ title: 'Desfazer a cópia?', text: `A configuração volta a ser como era antes de copiar de ${r.last.from}, em ${fmtDate(r.last.at)}. O que você mudou depois também volta.`, ok: 'Desfazer' }))) return;
            try { await api('POST', `/api/guilds/${gid}/copy/undo`, {}); toast('Cópia desfeita.'); if (S.guildId === gid) await reload(); } catch (e) { toast(e.message, 'error'); }
          } }, 'Desfazer a cópia') : null)));
    };
    if (!modOnlyHere()) api('GET', `/api/guilds/${gid}/copy`).then((r) => { if (S.guildId === gid) draw(r); }).catch(() => {});
    return box;
  }

  // ---------------------------------------------------------------- meu painel (qualquer pessoa)
  async function openAppeals() {
    clearTimeout(S.poll);
    Object.assign(S, { data: null, guildId: null, ownerView: false, accountView: false, commandsView: false, appealsView: true });
    mount(loading('Carregando…'));
    let servers;
    try { servers = (await api('GET', '/api/member')).servers; } catch (e) { toast(e.message, 'error'); return; }
    if (!S.appealsView || !location.hash.startsWith('#/recursos')) return;
    const caseCard = (g, c) => {
      const st = c.appeal && (APPEAL_ST[c.appeal.status] || [c.appeal.status, 'idle']);
      const text = el('textarea', { rows: '4', maxlength: '1000', placeholder: 'Explique por que a punição deve ser revista (20 a 1000 letras).', 'aria-label': `${t_('Pedir revisão')}: ${t_(c.label)}` });
      const form = el('form', { class: 'appeal-act', onsubmit: async (e) => {
        e.preventDefault();
        const b = form.querySelector('button'); b.disabled = true;
        try { await api('POST', '/api/appeals', { guildId: g.id, caseId: c.id, text: text.value }); toast('Recurso enviado.'); openAppeals(); }
        catch (err) { toast(err.message, 'error'); b.disabled = false; }
      } }, text, el('p', { class: 'hint' }, 'Você só pode pedir uma vez por punição.'), el('button', { class: 'btn small', type: 'submit' }, 'Enviar recurso'));
      return el('article', { class: 'appeal' },
        el('div', { class: 'inc-top' }, el('b', {}, c.label), el('span', { class: `sig ${c.revoked || !c.inForce ? 'idle' : 'alert'}` }, c.revoked ? 'Anulado' : c.inForce ? 'Valendo' : 'Encerrada'), st ? el('span', { class: `sig ${st[1]}` }, st[0]) : null, el('span', { class: 'inc-when' }, ago(c.at))),
        el('p', { class: 'hint' }, `Motivo: ${c.reason}`),
        c.appeal ? [el('p', { class: 'appeal-text' }, raw(c.appeal.text)), c.appeal.answer ? el('p', { class: 'hint' }, `Resposta da equipe: ${c.appeal.answer}`) : null]
          : c.canAppeal ? el('details', { class: 'ask' }, el('summary', {}, 'Pedir revisão'), form) : null);
    };
    const server = (g) => el('section', { class: 'member-server' },
      el('div', { class: 'member-head' }, guildIco(g), el('h2', {}, raw(g.name))),
      g.open ? el('div', { class: 'mini-stats' }, statBox('Warns que contam', g.warns), g.level ? statBox('Nível', g.level.level, levelSub(g.level)) : null, g.points ? statBox('Pontos', g.points.n) : null, g.invites != null ? statBox('Convites', g.invites) : null, statBox('Tickets abertos', g.tickets.length)) : null,
      g.open && g.tickets.length ? [el('h3', {}, 'Tickets abertos'), el('div', { class: 'appeal-list' }, g.tickets.map((x) => ticketItem(x)))] : null,
      el('h3', {}, 'Punições'),
      g.cases.length ? el('div', { class: 'appeal-list' }, g.cases.map((c) => caseCard(g, c))) : el('div', { class: 'empty' }, 'Nenhuma punição.'));
    mount(shell(topbar(), el('main', { class: 'page', id: 'main' },
      pageHead('Meu painel', 'Suas punições, nível, tickets e convites em cada servidor.'),
      servers.length ? servers.map(server) : el('div', { class: 'empty mt-16' }, el('b', {}, 'Nada por aqui ainda'), el('p', {}, 'Nenhum servidor em que você está usa o painel do membro.'))), footer()));
  }

  // módulos do Mod (interruptores que valem na hora)
  const MOD_MODULES = [
    { area: 'Automod', items: [
      { key: 'automodEnabled', name: 'Automod', desc: 'Liga todos os filtros de mensagens.', icon: 'shield', go: 'automod', master: true },
      { key: 'smartEnabled', name: 'Automod inteligente', desc: 'Decide sozinho e aprende com os enganos.', icon: 'eye', go: 'automod' },
      { key: 'amBadWords', name: 'Palavras proibidas', desc: 'Palavrões, ofensas e a sua lista, mesmo disfarçados.', icon: 'msg', go: 'automod' },
      { key: 'amInvites', name: 'Convites', desc: 'Apaga convites de outros servidores.', icon: 'mail', go: 'automod' },
      { key: 'amLinks', name: 'Links', desc: 'Só deixa links dos sites permitidos.', icon: 'link', go: 'automod' },
      { key: 'amMentions', name: 'Menções em massa', desc: 'Barra quem marca gente demais.', icon: 'users', go: 'automod' },
      { key: 'amCaps', name: 'CAPS', desc: 'Apaga mensagens quase todas em maiúsculas.', icon: 'alert', go: 'automod' },
      { key: 'amEmoji', name: 'Emojis', desc: 'Barra mensagens com emojis demais.', icon: 'modules', go: 'automod' },
      { key: 'amFlood', name: 'Flood', desc: 'Barra quem manda mensagens rápido demais.', icon: 'pulse', go: 'automod' },
      { key: 'amNewlines', name: 'Paredão', desc: 'Barra mensagens com linhas demais.', icon: 'sliders', go: 'automod' },
      { key: 'amZalgo', name: 'Zalgo', desc: 'Apaga texto corrompido que polui o chat.', icon: 'eye', go: 'automod' },
    ] },
    { area: 'Inteligência artificial', items: [
      { key: 'aiNsfw', name: 'Anti-NSFW', desc: 'Apaga imagens com nudez fora dos canais +18.', icon: 'eye', go: 'ia', ai: true },
      { key: 'aiGore', name: 'Anti-gore', desc: 'Apaga imagens com violência gráfica.', icon: 'alert', go: 'ia', ai: true },
      { key: 'aiText', name: 'Texto tóxico', desc: 'Ódio, assédio e ameaças, mesmo sem palavrão.', icon: 'msg', go: 'ia', ai: true },
    ] },
    { area: 'Logs', items: [
      { key: 'logMessages', name: 'Mensagens', desc: 'Apagadas e editadas, com o conteúdo.', icon: 'msg', go: 'logs' },
      { key: 'logMembers', name: 'Membros', desc: 'Entradas, saídas e banimentos.', icon: 'users', go: 'logs' },
      { key: 'logRoles', name: 'Cargos e apelidos', desc: 'Quem ganhou ou perdeu cargo.', icon: 'key', go: 'logs' },
      { key: 'logVoice', name: 'Voz', desc: 'Entradas e trocas de canal de voz.', icon: 'pulse', go: 'logs' },
    ] },
    { area: 'Entrada e moderação', items: [
      { key: 'verifyEnabled', name: 'Verificação', desc: 'Botão "Verificar" para liberar o servidor.', icon: 'lock', go: 'entrada' },
      { key: 'invEnabled', name: 'Convites', desc: 'Descobre quem convidou cada pessoa.', icon: 'link', go: 'convites' },
      { key: 'welcomeEnabled', name: 'Boas-vindas', desc: 'Mensagem para quem entra.', icon: 'door', go: 'entrada' },
      { key: 'leaveEnabled', name: 'Saída', desc: 'Aviso quando alguém sai.', icon: 'undo', go: 'entrada' },
      { key: 'appealsEnabled', name: 'Recursos', desc: 'Quem foi punido pode pedir revisão pelo site.', icon: 'undo', go: 'moderacao' },
      { key: 'dmOnAction', name: 'DM ao punir', desc: 'Quem é punido recebe o motivo por DM.', icon: 'mail', go: 'moderacao' },
    ] },
  ];
  const MOD_SWITCHABLE = MOD_MODULES.flatMap((g) => g.items).filter((m) => !m.master);
  const MOD_MODULE_COUNT = MOD_SWITCHABLE.length;
  const modModulesOn = (mod) => MOD_SWITCHABLE.filter((m) => mod[m.key]).length;

  const modModuleSections = (ids) => MOD_MODULES.flatMap((g) => g.items).filter((m) => ids.has(m.go)).map(modTile);
  function modTile(m) {
    const d = S.data;
    const mod = d.mod;
      const on = Boolean(mod[m.key]);
      const needsAi = m.ai && !d.aiAvailable;
      const live = on && mod.enabled && (!m.ai || d.aiAvailable) && (m.master || m.go !== 'automod' || mod.automodEnabled);
      return el('article', { class: `module${live ? ' live' : ''}${m.master ? ' master' : ''}${S.justToggled === m.key ? (on ? ' just-on' : ' just-off') : ''}` },
        el('div', { class: 'module-head' }, el('span', { class: 'module-ico' }, icon(m.icon)),
          el('label', { class: 'toggle', title: on ? 'Desligar' : 'Ligar' },
            el('input', { type: 'checkbox', checked: on, 'aria-label': `${m.name}: ${on ? 'ligado' : 'desligado'}`, onchange: (e) => toggleModModule(m, e.target.checked, e.target) }), el('span', {}))),
        el('h3', {}, m.name), el('p', {}, m.desc),
        el('div', { class: 'module-foot' },
          el('span', { class: 'module-state' }, !on ? 'Desligado' : needsAi ? 'Ligado, mas a IA não está configurada' : live ? 'Armado' : 'Ligado, mas o automod está desligado'),
          el('a', { href: `#/g/${S.guildId}/m/${m.go}` }, 'Ajustar')));
  }
  function viewModModules() {
    const d = S.data;
    const mod = d.mod;
    return [pageHead('Módulos do Mod', `${modModulesOn(mod)} de ${MOD_MODULE_COUNT} módulos ligados. Cada um vale na hora.`),
      !mod.enabled ? el('div', { class: 'signal-card alert' }, el('h2', {}, 'A moderação está pausada'), el('p', {}, 'Nenhum módulo age enquanto ela estiver pausada.'),
        el('div', { class: 'signal-facts' }, el('button', { class: 'btn', type: 'button', onclick: () => saveMod({ enabled: true }) }, 'Ligar moderação'))) : null,
      MOD_MODULES.map((g) => el('section', { class: 'module-area' }, el('h2', {}, g.area), el('div', { class: 'module-grid' }, g.items.map(modTile))))];
  }

  async function toggleModModule(m, on, ctl) {
    if (on && !(await clashOk(m.key, m.name))) { if (ctl) ctl.checked = false; return; }
    if (ctl) ctl.disabled = true;
    try {
      const r = await api('PATCH', `/api/guilds/${S.guildId}/mod`, { [m.key]: on });
      S.data.mod = r.mod;
      toast(`${m.name}: ${on ? 'ligado' : 'desligado'}.`);
      S.justToggled = m.key; S.skipReveal = true;
      renderModGuild();
      S.justToggled = null;
    } catch (e) { toast(e.message, 'error'); if (ctl) { ctl.disabled = false; ctl.checked = !on; } }
  }

  async function saveMod(partial) {
    try {
      const r = await api('PATCH', `/api/guilds/${S.guildId}/mod`, partial);
      S.data.mod = r.mod;
      S.modDirty = {};
      toast(r.changed ? 'Configuração do Mod salva. Já está valendo.' : 'Nada mudou.');
      renderModGuild();
    } catch (e) { toast(e.message, 'error'); }
  }

  const modValue = (key) => (key in S.modDirty ? S.modDirty[key] : S.data.mod[key]);
  function setModDirty(key, value) {
    if (JSON.stringify(value) === JSON.stringify(S.data.mod[key])) delete S.modDirty[key];
    else S.modDirty[key] = value;
    document.querySelectorAll(`[data-mkey="${key}"]`).forEach((r) => r.classList.toggle('dirty', key in S.modDirty));
    document.getElementById('savebar').replaceWith(modSaveBar());
    applyDeps(modSpecs(), modValue);
  }
  function modSaveBar() {
    const n = Object.keys(S.modDirty).length;
    if (!n || !isMod()) return el('div', { id: 'savebar', hidden: true });
    return el('div', { id: 'savebar', class: 'savebar', role: 'region', 'aria-label': 'Alterações não salvas' },
      el('span', {}, `${n} alteração(ões) não salva(s)`),
      el('button', { class: 'btn ghost small', type: 'button', onclick: () => { S.modDirty = {}; renderModGuild(); } }, 'Descartar'),
      el('button', { class: 'btn small', type: 'button', onclick: () => saveMod(S.modDirty) }, 'Salvar'));
  }

  function modControl(spec) {
    const d = S.data;
    const v = modValue(spec.key);
    const id = `mcfg-${spec.key}`;
    const set = (val) => setModDirty(spec.key, val);
    if (spec.type === 'bool') return el('label', { class: 'toggle' }, el('input', { type: 'checkbox', id, checked: Boolean(v), onchange: (e) => set(e.target.checked) }), el('span', {}));
    if (spec.type === 'steps') return stepsControl(id, v, set);
    if (spec.type === 'int' && baseOf(spec.key)) return durationField({ id, value: v, min: spec.min, max: spec.max, base: baseOf(spec.key), onchange: set });
    if (spec.type === 'int') {
      return el('label', { class: 'num-field', for: id }, el('input', { type: 'number', id, min: spec.min, max: spec.max, step: '1', value: v, inputmode: 'numeric',
        oninput: (e) => { const n = Number(e.target.value); if (Number.isInteger(n) && n >= spec.min && n <= spec.max) set(n); } }));
    }
    const select = (opts) => el('select', { id, onchange: (e) => set(e.target.value || null) }, opts);
    if (spec.type === 'choice') return select(spec.choices.map((c) => el('option', { value: c.value, selected: c.value === v }, c.name)));
    if (spec.type === 'channel') return select([el('option', { value: '' }, 'Nenhum'), ...d.channels.map((c) => el('option', { value: c.id, selected: c.id === v }, `#${c.name}${c.parent ? ` · ${c.parent}` : ''}`))]);
    if (spec.type === 'role') return select([el('option', { value: '' }, 'Nenhum'), ...d.roles.map((r) => el('option', { value: r.id, selected: r.id === v }, `@${r.name}`))]);
    if (spec.type === 'roles' || spec.type === 'channels') {
      const items = spec.type === 'roles' ? d.roles.map((r) => [r.id, `@${r.name}`]) : d.channels.map((c) => [c.id, `#${c.name}`]);
      const chosen = new Set(v || []);
      return el('div', { class: 'pick-list', id, role: 'group', 'aria-label': spec.label },
        items.length ? items.map(([iid, label]) => el('button', { class: `pick${chosen.has(iid) ? ' on' : ''}`, type: 'button', 'aria-pressed': String(chosen.has(iid)), onclick: (e) => {
          if (chosen.has(iid)) chosen.delete(iid); else chosen.add(iid);
          e.currentTarget.classList.toggle('on'); e.currentTarget.setAttribute('aria-pressed', String(chosen.has(iid)));
          set([...chosen]);
        } }, label)) : el('span', { class: 'hint' }, 'Nada para escolher.'));
    }
    if (spec.type === 'words' || spec.type === 'domains') {
      return el('textarea', { id, rows: '5', class: 'list-area', placeholder: spec.type === 'words' ? 'uma palavra por linha' : 'um site por linha', oninput: (e) => set(e.target.value.split('\n').map((x) => x.trim()).filter(Boolean)) }, (v || []).join('\n'));
    }
    if (spec.type === 'text') return el('textarea', { id, rows: '3', maxlength: String(spec.max || 500), oninput: (e) => set(e.target.value) }, v || '');
    return el('span', {}, String(v));
  }

  function viewModConfig() {
    const d = S.data;
    const only = S.modSection;
    const groups = Object.entries(d.spec).filter(([id]) => !only || id === only);
    const wide = (t) => ['roles', 'channels', 'words', 'domains', 'text', 'steps'].includes(t);
    const cards = groups.map(([id, group]) => el('section', { class: 'set-card', id: `mgrp-${id}` },
      el('div', { class: 'set-desc' }, el('h2', {}, group.title), el('p', {}, group.description),
        group.guide ? el('div', { class: 'guide-box' }, el('b', {}, 'Como usar'), el('p', {}, group.guide)) : null,
        id === 'ia' && !d.aiAvailable ? el('p', { class: 'form-msg info mt-16' }, 'A análise por IA ainda não está configurada neste bot. Os filtros funcionam assim que ela for ligada.') : null,
        id === 'entrada' ? el('button', { class: 'btn ghost small mt-16', type: 'button', onclick: async (e) => {
          e.currentTarget.disabled = true;
          try { await api('POST', `/api/guilds/${S.guildId}/mod/verify-panel`); toast('Mensagem de verificação publicada no canal.'); }
          catch (err) { toast(err.message, 'error'); }
          e.currentTarget.disabled = false;
        } }, 'Publicar mensagem de verificação') : null),
      el('div', { class: 'set-body wide' }, optionRows(group.options, (spec) =>
        el('div', { class: `cfg-row${wide(spec.type) ? ' stacked' : ''}${spec.key in S.modDirty ? ' dirty' : ''}`, 'data-mkey': spec.key, 'data-key': spec.key },
          el('div', {}, el('label', { for: `mcfg-${spec.key}`, class: 'cfg-label' }, cleanLabel(spec.label)), el('div', { class: 'hint' }, spec.help)),
          el('div', { class: 'cfg-ctl' }, modControl(spec))), modValue))));
    const presets = !only || only === 'automod' ? [presetCard(), learnedCard()] : null;
    if (only) return [pageHead(d.spec[only]?.title || 'Configuração', d.spec[only]?.description || ''), presets, optionSearch(), cards];
    return [pageHead('Configuração do Mod', 'O Mod chega desligado: nada age até você ligar. As mesmas opções também estão separadas por setor no menu.'), presets, optionSearch(), cards];
  }

  /** Pacotes prontos: atalho para quem não quer ligar filtro por filtro. Só aplica com confirmação. */
  function presetCard() {
    const P = S.data.presets || {};
    return el('section', { class: 'preset-card' },
      el('div', {}, el('h2', {}, 'Pacotes prontos'), el('p', {}, 'Um atalho para ligar o Automod de uma vez. Você pode ajustar cada filtro depois.')),
      el('div', { class: 'preset-grid' }, Object.entries(P).map(([id, pr]) => el('button', { class: 'preset', type: 'button', onclick: async () => {
        if (Object.keys(S.modDirty).length) { toast('Salve ou descarte as alterações antes.', 'error'); return; }
        const ok = await confirmBox({ title: `Aplicar o pacote ${pr.label}?`, text: `${pr.text} As outras opções continuam como estão.`, ok: 'Aplicar', danger: false });
        if (!ok) return;
        try { const r = await api('POST', `/api/guilds/${S.guildId}/mod/preset`, { name: id }); S.data.mod = r.mod; toast(`Pacote ${pr.label} aplicado.`); renderModGuild(); }
        catch (e) { toast(e.message, 'error'); }
      } }, el('b', {}, pr.label), el('span', {}, pr.text)))));
  }

  // ---------------------------------------------------------------- módulos
  // Cada módulo é uma proteção que liga e desliga na hora. Os que não têm chave própria
  // funcionam enquanto a Proteção geral estiver ligada.
  const MODULES = [
    { area: 'Contra raids', items: [
      { key: 'enabled', name: 'Proteção geral', desc: 'Liga toda a detecção automática do VANTIS neste servidor.', icon: 'shield', go: 'geral', master: true },
      { name: 'Entrada em massa', desc: 'Detecta ondas de entradas e contas recém-criadas entrando juntas.', icon: 'users', go: 'entradas' },
      { key: 'autoLockdown', name: 'Emergência automática', desc: 'Tranca o servidor sozinho assim que um ataque é detectado.', icon: 'lock', go: 'geral' },
      { key: 'blockJoinsInLockdown', name: 'Portas fechadas na emergência', desc: 'Pausa os convites e expulsa quem conseguir entrar durante o bloqueio.', icon: 'door', go: 'geral' },
      { key: 'raiseVerification', name: 'Verificação máxima na emergência', desc: 'Exige telefone verificado enquanto o servidor estiver trancado.', icon: 'eye', go: 'geral' },
    ] },
    { area: 'Contra nuke', items: [
      { name: 'Limites por pessoa', desc: 'Pune quem apaga ou cria canais, cargos e permissões em massa.', icon: 'sliders', go: 'protecao' },
      { key: 'quarantineBots', name: 'Quarentena de bots', desc: 'Tira as permissões perigosas de bots que entram com Administrador.', icon: 'bot', go: 'protecao' },
      { key: 'blockBotAdds', name: 'Bots não autorizados', desc: 'Segura as permissões do bot e pergunta se é para liberar ou expulsar.', icon: 'bot', go: 'protecao' },
      { key: 'revertDangerousPerms', name: 'Permissões perigosas', desc: 'Desfaz Administrador e permissões críticas dadas por quem está fora da whitelist.', icon: 'key', go: 'protecao' },
      { key: 'undoCreations', name: 'Limpeza do ataque', desc: 'Apaga os canais e cargos criados por quem passou do limite.', icon: 'undo', go: 'protecao' },
      { key: 'protectServerSettings', name: 'Configurações do servidor', desc: 'Desfaz mudanças de nome, ícone, banner e verificação feitas por quem está fora da whitelist.', icon: 'gear', go: 'protecao' },
    ] },
    { area: 'Mensagens', items: [
      { name: 'Anti-spam', desc: 'Flood, mensagens repetidas e menções em massa.', icon: 'msg', go: 'spam' },
      { key: 'blockScamLinks', name: 'Links de golpe', desc: 'Apaga links falsos de Nitro, Discord e Steam antes do clique.', icon: 'link', go: 'links' },
      { key: 'blockInvites', name: 'Convites de outros servidores', desc: 'Apaga convites discord.gg enviados por membros comuns.', icon: 'mail', go: 'links' },
    ] },
    { area: 'Recuperação', items: [
      { key: 'autoRestore', name: 'Restauração automática', desc: 'Quando o ataque termina, volta o servidor ao backup de antes dele.', icon: 'restore', go: 'protecao' },
      { key: 'backupIntervalHours', hours: true, name: 'Backup automático', desc: 'Salva canais, cargos e permissões de tempos em tempos.', icon: 'archive', go: 'backup' },
    ] },
  ];
  const SWITCHABLE = MODULES.flatMap((g) => g.items).filter((m) => m.key && !m.master);
  const MODULE_COUNT = SWITCHABLE.length;
  const moduleOn = (cfg, m) => (m.hours ? Number(cfg[m.key]) > 0 : Boolean(cfg[m.key]));
  const modulesOn = (cfg) => SWITCHABLE.filter((m) => moduleOn(cfg, m)).length;

  const moduleSections = (ids) => MODULES.flatMap((g) => g.items).filter((m) => m.key && ids.has(m.go)).map(secTile);
  function secTile(m) {
    const d = S.data;
    const cfg = d.config;
    const master = Boolean(cfg.enabled);
      const on = m.key ? moduleOn(cfg, m) : master;
      const live = m.master ? on : master && on;
      const sw = m.key
        ? el('label', { class: 'toggle', title: on ? 'Desligar' : 'Ligar' },
            el('input', { type: 'checkbox', checked: on, disabled: m.master && !d.access.canToggle, 'aria-label': `${m.name}: ${on ? 'ligado' : 'desligado'}`, onchange: (e) => toggleModule(m, e.target.checked, e.target) }),
            el('span', {}))
        : null;
      return el('article', { class: `module${live ? ' live' : ''}${m.master ? ' master' : ''}${S.justToggled === m.key ? (on ? ' just-on' : ' just-off') : ''}` },
        el('div', { class: 'module-head' },
          el('span', { class: 'module-ico' }, icon(m.icon)),
          sw),
        el('h3', {}, m.name),
        el('p', {}, m.desc),
        el('div', { class: 'module-foot' },
          el('span', { class: 'module-state' }, m.key ? (on ? (live ? 'Armado' : 'Ligado, mas a proteção geral está desligada') : 'Desligado') : (master ? 'Sempre ativo com a proteção geral' : 'Parado: proteção geral desligada')),
          el('a', { href: `#/g/${S.guildId}/${m.go}` }, 'Ajustar')));
  }
  function viewModules() {
    const d = S.data;
    const cfg = d.config;
    const master = Boolean(cfg.enabled);
    return [
      pageHead('Módulos', `${modulesOn(cfg)} de ${MODULE_COUNT} módulos ligados. Cada um vale na hora em que você liga ou desliga.`),
      !master ? el('div', { class: 'signal-card alert' },
        el('h2', {}, 'A proteção geral está desligada'),
        el('p', {}, 'Nenhum módulo age enquanto ela estiver desligada. Ligue para voltar a proteger o servidor.'),
        el('div', { class: 'signal-facts' }, d.access.canToggle ? el('button', { class: 'btn', type: 'button', onclick: (e) => toggleModule(MODULES[0].items[0], true, e.currentTarget) }, 'Ligar proteção geral') : el('span', {}, 'Só o Owner do Servidor, ou quem ele autorizou, pode ligar.'))) : null,
      MODULES.map((g) => el('section', { class: 'module-area' },
        el('h2', {}, g.area),
        el('div', { class: 'module-grid' }, g.items.map(secTile)))),
    ];
  }

  async function toggleModule(m, on, ctl) {
    if (ctl) ctl.disabled = true;
    const value = m.hours ? (on ? 24 : 0) : on;
    try {
      const r = await api('PATCH', `/api/guilds/${S.guildId}/config`, { [m.key]: value });
      S.data.config = r.config;
      S.data.score = r.score;
      toast(`${m.name}: ${on ? 'ligado' : 'desligado'}.`);
      S.justToggled = m.key;
      S.skipReveal = true; // não refaz a cascata de entrada só por ligar um módulo
      renderGuild();
      S.justToggled = null;
    } catch (e) {
      toast(e.message, 'error');
      if (ctl) { ctl.disabled = false; if (ctl.type === 'checkbox') ctl.checked = !on; }
    }
  }

  // ---------------------------------------------------------------- atividade (14 dias)
  const SEV_ORDER = ['low', 'medium', 'high', 'critical'];
  function activityCard(rows) {
    const total = rows.reduce((t, r) => t + SEV_ORDER.reduce((a, k) => a + (r[k] || 0), 0), 0);
    const ns = 'http://www.w3.org/2000/svg';
    const mk = (tag, attrs, text) => { const n = document.createElementNS(ns, tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v); if (text != null) n.textContent = text; return n; };
    const W = 700, H = 150, top = 10, base = 124, gap = 10;
    const bw = (W - gap * (rows.length - 1)) / rows.length;
    const max = Math.max(3, ...rows.map((r) => SEV_ORDER.reduce((a, k) => a + (r[k] || 0), 0)));
    const svg = mk('svg', { class: 'activity', viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': `Incidentes por dia nos últimos 14 dias: ${total} no total` });
    svg.append(mk('line', { class: 'act-base', x1: 0, x2: W, y1: base + 0.5, y2: base + 0.5 }));
    rows.forEach((r, i) => {
      const x = i * (bw + gap);
      const dayTotal = SEV_ORDER.reduce((a, k) => a + (r[k] || 0), 0);
      const [, mm, dd] = r.day.split('-');
      const g = mk('g', {});
      g.append(mk('title', {}, `${dd}/${mm}: ${dayTotal} incidente(s)${dayTotal ? ` (${SEV_ORDER.filter((k) => r[k]).map((k) => `${r[k]} ${SEV[k].toLowerCase()}`).join(', ')})` : ''}`));
      g.append(mk('rect', { class: 'act-slot', x, y: top, width: bw, height: base - top, rx: 4 }));
      let y = base;
      for (const k of SEV_ORDER) {
        const h = ((r[k] || 0) / max) * (base - top);
        if (!h) continue;
        y -= h;
        const seg = mk('rect', { class: `act-${k} act-seg`, x, y, width: bw, height: Math.max(h - 1, 1), rx: 3 });
        seg.style.setProperty('--i', String(i));
        g.append(seg);
      }
      if (i % 2 === (rows.length - 1) % 2) g.append(mk('text', { class: 'act-day', x: x + bw / 2, y: H - 6 }, `${dd}/${mm}`));
      svg.append(g);
    });
    const legend = el('ul', { class: 'act-legend' }, SEV_ORDER.map((k) => el('li', {}, el('span', { class: `sw act-${k}` }), SEV[k])));
    return el('section', { class: 'section act-card' },
      el('div', { class: 'section-head' },
        el('div', {}, el('h2', {}, 'Atividade nos últimos 14 dias'),
          el('p', {}, total ? `${total} incidente(s) detectado(s). Passe o mouse sobre um dia para ver o detalhe.` : 'Nenhum incidente nos últimos 14 dias.')),
        legend),
      svg);
  }

  // ---------------------------------------------------------------- busca rápida (Ctrl+K)
  const fold = (t) => String(t).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

  function paletteEntries() {
    const out = [];
    const add = (group, label, hint, go, key) => out.push({ group, label, hint, go, key, hay: fold(`${label} ${hint || ''} ${group}`) });
    add('Hub', 'Servidores', 'Todos os seus servidores', '#/');
    add('Hub', 'Assinatura', 'Plano, key e vagas', '#/assinatura');
    add('Hub', 'Loja', 'Planos e servidores adicionais', '/loja');
    add('Hub', 'Comandos', 'Todos os comandos do bot', '#/comandos');
    if (S.me.isOwner) add('Somente dono', 'Pagamento', 'Keys, assinantes e vendas', '#/pagamento');
    for (const g of S.me.guilds || []) add('Servidores', g.name, 'Abrir o servidor', `#/g/${g.id}/overview`);
    if (S.data && S.guildId && !S.data.locked && S.data.product === 'mod') {
      const gid = S.guildId;
      for (const x of sectors()) { if (x.id !== 'inicio') add('Setores', x.name, x.desc, sectorHref(x)); for (const p of x.pages) add(x.name, p.name, p.desc, pageHref(p.id)); }
      for (const [id, group] of Object.entries(S.data.spec || {})) for (const o of group.options) add(`Mod · ${group.title}`, o.label, o.help, `#/g/${gid}/m/${id}`, o.key);
    } else if (S.data && S.guildId && !S.data.locked) {
      const gid = S.guildId;
      for (const x of sectors()) { if (x.id !== 'inicio') add('Setores', x.name, x.desc, sectorHref(x)); for (const p of x.pages) add(x.name, p.name, p.desc, pageHref(p.id)); }
      for (const [id, group] of Object.entries(S.data.spec || {})) {
        for (const o of group.options) add(`Ajuste · ${group.title}`, o.label, o.help, `#/g/${gid}/${id}`, o.key);
      }
      for (const g of MODULES) for (const m of g.items) add('Módulos', m.name, m.desc, `#/g/${gid}/modules`);
    }
    return out;
  }

  function openPalette() {
    if (document.querySelector('.palette-back')) return;
    const all = paletteEntries();
    const input = el('input', { class: 'palette-input', type: 'text', placeholder: 'Buscar servidor, página ou ajuste', 'aria-label': 'Buscar', autocomplete: 'off', spellcheck: 'false', role: 'combobox', 'aria-expanded': 'true', 'aria-controls': 'palette-list' });
    const list = el('ul', { class: 'palette-list', id: 'palette-list', role: 'listbox' });
    let shown = [];
    let sel = 0;
    const back = el('div', { class: 'palette-back' });
    const close = () => { back.remove(); document.removeEventListener('keydown', onKey, true); };
    const go = (e) => {
      if (!e) return;
      close();
      if (e.key) S.flashKey = e.key;
      if (e.go.startsWith('#')) { if (location.hash === e.go) { route(); } else location.hash = e.go; } else location.href = e.go;
    };
    const paint = () => {
      const q = fold(input.value.trim());
      shown = (q ? all.filter((e) => q.split(/\s+/).every((w) => e.hay.includes(w))) : all.filter((e) => !e.key)).slice(0, 40);
      sel = Math.min(sel, Math.max(shown.length - 1, 0));
      list.replaceChildren(...(shown.length ? shown.map((e, i) => el('li', {
        class: `palette-row${i === sel ? ' sel' : ''}`, role: 'option', 'aria-selected': String(i === sel), id: `pal-${i}`,
        onmousedown: (ev) => { ev.preventDefault(); go(e); },
      }, el('span', { class: 'pal-label' }, e.label), el('span', { class: 'pal-group' }, e.group))) : [el('li', { class: 'palette-empty' }, 'Nada encontrado. Tente outra palavra.')]));
      input.setAttribute('aria-activedescendant', shown.length ? `pal-${sel}` : '');
      list.querySelector('.sel')?.scrollIntoView({ block: 'nearest' });
    };
    const onKey = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); close(); }
      else if (e.key === 'ArrowDown') { e.preventDefault(); sel = Math.min(sel + 1, shown.length - 1); paint(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); sel = Math.max(sel - 1, 0); paint(); }
      else if (e.key === 'Enter') { e.preventDefault(); go(shown[sel]); }
    };
    input.addEventListener('input', () => { sel = 0; paint(); });
    back.addEventListener('mousedown', (e) => { if (e.target === back) close(); });
    back.append(el('div', { class: 'palette', role: 'dialog', 'aria-label': 'Busca rápida' },
      el('div', { class: 'palette-field' }, icon('search'), input, el('kbd', {}, 'Esc')),
      list,
      el('p', { class: 'palette-hint' }, 'Setas para escolher, Enter para abrir.')));
    document.body.append(back);
    document.addEventListener('keydown', onKey, true);
    paint();
    input.focus();
  }

  /** Depois de abrir um ajuste pela busca, rola até ele e dá um destaque. */
  function flashPending() {
    const key = S.flashKey;
    if (!key) return;
    S.flashKey = null;
    const row = document.querySelector(`.cfg-row[data-key="${CSS.escape(key)}"]`);
    if (!row) return;
    const sec = row.closest('details');
    if (sec) { sec.hidden = false; sec.open = true; }
    row.classList.add('flash');
    row.scrollIntoView({ block: 'center' });
    row.querySelector('input, select')?.focus({ preventScroll: true });
    setTimeout(() => row.classList.remove('flash'), 1800);
  }

  function lockdownDialog() {
    const reason = el('input', { id: 'ld-reason', maxlength: '300', placeholder: 'Ex.: raid em andamento' });
    const dur = el('select', { id: 'ld-dur' },
      [['0', 'Até eu desbloquear'], ['15', '15 minutos'], ['30', '30 minutos'], ['60', '1 hora'], ['180', '3 horas'], ['720', '12 horas']].map(([v, t]) => el('option', { value: v }, t)));
    const go = el('button', { class: 'btn', type: 'button' }, 'Ativar bloqueio');
    const cancel = el('button', { class: 'btn ghost', type: 'button' }, 'Cancelar');
    const close = openDialog({
      title: 'Ativar modo de emergência?',
      body: [
        el('p', {}, rich('Membros comuns **não poderão enviar mensagens**, os convites ficam pausados e quem tentar entrar é expulso. Administradores continuam com acesso normal. Ao desbloquear, tudo volta exatamente como era.')),
        el('label', { for: 'ld-reason' }, 'Motivo'), reason,
        el('label', { for: 'ld-dur' }, 'Duração'), dur,
      ],
      actions: [cancel, go],
    });
    cancel.onclick = close;
    go.onclick = async () => {
      go.disabled = true; go.textContent = 'Bloqueando…';
      try {
        const r = await api('POST', `/api/guilds/${S.guildId}/lockdown`, { reason: reason.value, durationMin: Number(dur.value) });
        close();
        toast(`Servidor bloqueado. ${r.actions[0] || ''}`);
        await refresh();
      } catch (e) { toast(e.message, 'error'); go.disabled = false; go.textContent = 'Ativar bloqueio'; }
    };
    reason.focus();
  }

  async function doUnlock(e) {
    const b = e.currentTarget;
    b.disabled = true; b.textContent = 'Desbloqueando…';
    try {
      const r = await api('POST', `/api/guilds/${S.guildId}/unlock`);
      toast(`Servidor desbloqueado. ${r.actions[0] || ''}`);
      await refresh();
    } catch (err) { toast(err.message, 'error'); b.disabled = false; b.textContent = 'Desbloquear servidor'; }
  }

  // ---------------------------------------------------------------- assinatura
  const fmtDay = (ms) => new Date(ms).toLocaleString(I18N.locale, { dateStyle: 'long', timeStyle: 'short' });

  function licenseBadge(lic) {
    if (lic.owner) return el('span', { class: 'sig ok' }, 'Servidor do dono');
    if (lic.active) return el('span', { class: 'sig ok' }, `${lic.label} · até ${new Date(lic.expiresAt).toLocaleDateString(I18N.locale)}`);
    return el('span', { class: 'sig alert' }, lic.expiresAt ? 'Assinatura expirada' : 'Sem assinatura');
  }

  /** Servidor sem proteção: o que falta e o atalho para resolver. */
  /** Autorizado pelo dono, sem ser admin: só o liga/desliga da proteção. */
  function viewLimited() {
    const d = S.data;
    const flip = async (e) => {
      const btn = e.currentTarget;
      if (d.enabled && !(await confirmBox({ title: 'Desligar a proteção?', text: `O VANTIS deixa de reagir a ataques em **${d.guild.name}**. O Owner do Servidor será avisado.`, ok: 'Desligar' }))) return;
      btn.disabled = true;
      try {
        S.data = await api('PATCH', `/api/guilds/${S.guildId}/config`, { enabled: !d.enabled });
        toast(S.data.enabled ? 'Proteção ligada.' : 'Proteção desligada.');
        renderGuild();
      } catch (err) { toast(err.message, 'error'); btn.disabled = false; }
    };
    return [pageHead(d.guild.name, 'O Owner do Servidor autorizou você a ligar e desligar a proteção deste servidor.'),
      !d.active
        ? el('div', { class: 'signal-card alert' }, el('h2', {}, 'Este servidor não tem assinatura'), el('p', {}, 'A proteção está parada até um administrador ativar um plano.'))
        : el('div', { class: `signal-card${d.enabled ? '' : ' alert'}` },
            el('h2', {}, d.enabled ? 'A proteção está ligada' : 'A proteção está desligada'),
            el('p', {}, 'O Owner do Servidor recebe uma mensagem a cada mudança.'),
            el('div', { class: 'signal-facts' }, el('button', { class: d.enabled ? 'btn danger' : 'btn', type: 'button', onclick: flip }, d.enabled ? 'Desligar proteção' : 'Ligar proteção')))];
  }

  function viewLocked() {
    const d = S.data;
    const lic = d.license;
    const acc = d.account || {};
    const used = (acc.servers || []).length;
    const free = (acc.slots || 0) - used;
    const unlock = d.lockdown
      ? el('div', { class: 'signal-facts' }, el('span', {}, 'O servidor está trancado em modo de emergência. Você pode destrancá-lo mesmo sem assinatura.'), el('button', { class: 'btn ok small', type: 'button', onclick: doUnlock }, 'Desbloquear servidor'))
      : null;
    let card;
    if (acc.active && !acc.owner) {
      card = el('div', { class: 'signal-card attention' },
        el('h2', {}, free > 0 ? 'Este servidor ainda não está protegido' : 'Suas vagas estão todas em uso'),
        el('p', {}, free > 0
          ? `Sua assinatura tem ${free} vaga(s) livre(s). Use uma aqui para ligar a proteção.`
          : `Sua assinatura protege até ${acc.slots} servidores e todos já estão em uso. Libere a vaga de outro servidor na sua Assinatura ou compre um servidor adicional.`),
        el('div', { class: 'signal-facts' },
          free > 0
            ? el('button', { class: 'btn', type: 'button', onclick: assignSlot }, 'Proteger este servidor')
            : el('a', { class: 'btn', href: '/loja#adicional' }, 'Comprar servidor adicional'),
          el('a', { class: 'btn ghost', href: '#/assinatura' }, 'Abrir minha assinatura'),
          el('span', {}, `${used} de ${acc.slots} vagas em uso`)),
        unlock);
    } else {
      card = el('div', { class: 'signal-card alert' },
        el('h2', {}, lic.expiresAt || acc.expiresAt ? 'Assinatura expirada' : 'Este servidor não tem assinatura'),
        el('p', {}, 'Sem assinatura o VANTIS fica parado aqui: sem anti-raid, sem bloqueio automático, sem backups e sem configuração. Compre um plano na Loja ou ative uma key na sua Assinatura.'),
        el('div', { class: 'signal-facts' },
          el('a', { class: 'btn', href: '/loja' }, 'Ver planos na Loja'),
          el('a', { class: 'btn ghost', href: '#/assinatura' }, 'Ativar uma key')),
        unlock);
    }
    return [pageHead(d.guild.name, 'O VANTIS ainda não protege este servidor.'), card];
  }

  async function openAccount() {
    clearTimeout(S.poll);
    S.data = null; S.guildId = null; S.ownerView = false; S.accountView = true; S.commandsView = false;
    try {
      S.me = await api('GET', '/api/me');
    } catch (e) {
      toast(e.message, 'error');
      return;
    }
    renderAccount();
  }

  function renderAccount() {
    mount(shell(topbar(), el('main', { class: 'page', id: 'main' }, viewAccount()), footer()));
  }

  /** Assinatura da conta (menu do perfil): plano, key, vagas, ativar key. */
  function viewAccount() {
    const product = canSeeMod() ? S.accountProduct : 'security';
    const pname = product === 'mod' ? 'VANTIS Mod' : 'VANTIS Security';
    const acc = (product === 'mod' ? S.me.modAccount : S.me.account) || {};
    const sales = S.me.sales || {};
    const freeAt = product === 'mod' ? sales.modFreeKeyAvailableAt : sales.freeKeyAvailableAt;
    const used = (acc.servers || []).length;
    const slotsLine = `${used} de ${acc.slots} vagas em uso`;

    let statusCard;
    if (acc.owner) {
      statusCard = el('div', { class: 'signal-card' }, el('h2', {}, 'Você é dono do bot'), el('p', {}, 'Seus servidores funcionam sem assinatura.'));
    } else if (acc.active) {
      statusCard = el('div', { class: 'signal-card' },
        el('h2', {}, `${pname} ativo · ${acc.label}`),
        el('p', {}, `Válida até ${fmtDay(acc.expiresAt)} (${daysLeft(acc.expiresAt)} dia(s) restantes). Protege até ${acc.slots} servidores em que você é Owner do Servidor ou administrador: ${slotsLine}.`),
        el('div', { class: 'signal-facts' },
          el('a', { class: 'btn ghost small', href: '/loja' }, 'Renovar na Loja'),
          el('button', { class: 'btn danger small', type: 'button', onclick: cancelPlan }, 'Cancelar plano')));
    } else {
      statusCard = el('div', { class: 'signal-card alert' },
        el('h2', {}, acc.expiresAt ? `${pname}: assinatura expirada` : `Você ainda não tem o ${pname}`),
        el('p', {}, product === 'mod'
          ? 'Com o VANTIS Mod, a moderação completa (comandos, automod, anti-NSFW e logs) funciona em até 3 servidores seus. Compre na Loja ou ative uma key abaixo.'
          : 'Com a assinatura, o VANTIS protege até 3 servidores em que você é Owner do Servidor ou administrador. Compre na Loja ou ative uma key abaixo.'),
        el('div', { class: 'signal-facts' }, el('a', { class: 'btn', href: '/loja' }, 'Ver planos na Loja')));
    }

    const keyCard = acc.active && !acc.owner && acc.keyCode
      ? el('section', { class: 'set-card' },
          el('div', { class: 'set-desc' }, el('h2', {}, 'Sua key'), el('p', {}, 'A key paga da sua conta. Renovar soma tempo nesta mesma key.')),
          el('div', { class: 'set-body wide' },
            el('div', { class: 'key-box' }, acc.keyCode),
            el('div', { class: 'signal-facts mt-16' },
              el('button', { class: 'btn ghost small', type: 'button', onclick: async () => {
                try { await navigator.clipboard.writeText(acc.keyCode); toast('Key copiada.'); } catch { toast('Não deu para copiar. Selecione a key e copie.', 'error'); }
              } }, 'Copiar key')),
            el('p', { class: 'hint' }, 'Não compartilhe sua key: ela é da sua conta e não funciona em outra.')))
      : null;

    const slotsCard = acc.active && !acc.owner
      ? el('section', { class: 'set-card' },
          el('div', { class: 'set-desc' }, el('h2', {}, 'Suas vagas'), el('p', {}, `O plano protege ${acc.baseSlots} servidores${(acc.extras || []).length ? ` + ${acc.extras.length} adicional(is)` : ''}. Seus servidores entram sozinhos; libere uma vaga para trocar de servidor.`)),
          el('div', { class: 'set-body wide' },
            (acc.serverList || []).length
              ? el('ul', { class: 'trust-list' }, acc.serverList.map((g) => el('li', {},
                  el('div', { class: 'grow' }, el('b', {}, g.name), el('small', {}, g.id)),
                  el('a', { class: 'btn ghost small', href: product === 'mod' ? `#/g/${g.id}/m/overview` : `#/g/${g.id}/overview` }, 'Abrir'),
                  el('button', { class: 'btn ghost small', type: 'button', onclick: () => releaseSlot(g.id, g.name) }, 'Liberar vaga'))))
              : el('p', { class: 'hint' }, 'Nenhum servidor usa vaga ainda. Abra um servidor em que você é administrador e ele entra sozinho.'),
            el('p', { class: 'hint mt-16' }, `${slotsLine}. `, el('a', { href: '/loja#adicional' }, 'Comprar servidor adicional'))))
      : null;

    const pending = sessionStorage.getItem('vs_pending_key') || '';
    const input = el('input', { id: 'key-code', class: 'mono', placeholder: 'VNTS-XXXX-XXXX-XXXX', value: pending, autocomplete: 'off', spellcheck: 'false', 'aria-label': 'Key' });
    const btn = el('button', { class: 'btn', type: 'submit' }, 'Ativar key');
    const redeem = el('form', { class: 'create-row', onsubmit: async (e) => {
      e.preventDefault();
      btn.disabled = true; btn.textContent = 'Ativando…';
      try {
        const r = await api('POST', '/api/account/redeem', { code: input.value });
        sessionStorage.removeItem('vs_pending_key');
        S.me.account = r.account;
        S.me.modAccount = r.modAccount;
        if (r.product === 'mod') S.accountProduct = 'mod';
        if (r.product === 'security') S.accountProduct = 'security';
        toast(r.product === 'combo' ? 'Combo ativado: Security e Mod na sua conta.' : `Key do ${r.product === 'mod' ? 'Mod' : 'Security'} ativada. Seus servidores já entram sozinhos nas vagas.`);
        renderAccount();
      } catch (err) { toast(err.message, 'error'); btn.disabled = false; btn.textContent = 'Ativar key'; }
    } }, input, btn);
    const redeemCard = acc.owner ? null : el('section', { class: 'set-card' },
      el('div', { class: 'set-desc' }, el('h2', {}, acc.keyCode ? 'Renovar com uma key' : 'Ativar key'), el('p', {}, acc.keyCode
        ? 'Recebeu uma key de renovação ou de servidor adicional? Cole aqui: o tempo soma na sua key, você continua com uma só.'
        : 'Cole a key que você recebeu (VNTS-XXXX-XXXX-XXXX). Ela vira a key da sua conta e seus servidores entram sozinhos nas vagas.')),
      el('div', { class: 'set-body wide' }, redeem,
        el('p', { class: 'hint' }, 'Ao ativar uma key você concorda com os ', el('a', { href: '/termos', target: '_blank', rel: 'noopener' }, 'Termos de uso'), '.')));

    const freeAvailable = sales.freeKeyEnabled && Date.now() >= (freeAt || 0);
    const freeCard = sales.freeKeyEnabled && !acc.owner && !(acc.active && acc.plan !== 'free')
      ? el('section', { class: 'set-card' },
          el('div', { class: 'set-desc' }, el('h2', {}, `Key grátis de 24h do ${product === 'mod' ? 'Mod' : 'Security'}`), el('p', {}, 'Passe por um link rápido com anúncio e receba uma key pessoal válida por 24h. Uma por conta a cada 24h, para cada produto.')),
          el('div', { class: 'set-body wide' },
            freeAvailable
              ? el('button', { class: 'btn', type: 'button', onclick: async (e) => {
                  e.currentTarget.disabled = true;
                  try { const r = await api('POST', '/api/freekey/start', { product }); location.href = r.url; }
                  catch (err) { toast(err.message, 'error'); e.currentTarget.disabled = false; }
                } }, 'Pegar key grátis')
              : el('p', { class: 'hint' }, `Você já pegou uma key grátis. A próxima fica disponível em ${fmtDay(freeAt)}.`)))
      : null;

    const history = (acc.history || []).length
      ? el('section', { class: 'set-card' },
          el('div', { class: 'set-desc' }, el('h2', {}, 'Histórico'), el('p', {}, 'Ativações e alterações da sua assinatura.')),
          el('div', { class: 'set-body wide' },
            el('ul', { class: 'trust-list' }, acc.history.map((h) =>
              el('li', {}, el('div', { class: 'grow' },
                el('b', {}, h.plan === 'cancel' ? 'Assinatura encerrada' : h.plan === 'refund' ? `Compra estornada · ${h.days} dia(s)` : `${PLAN_LABEL[h.plan] || h.plan} · +${h.days} dia(s)`),
                el('small', {}, fmtDay(h.at))))))))
      : null;

    const tabs = canSeeMod()
      ? el('div', { class: 'chips acct-tabs', role: 'tablist', 'aria-label': 'Produto' },
          [['security', 'VANTIS Security'], ['mod', 'VANTIS Mod']].map(([id, label]) => el('button', {
            class: 'chip', type: 'button', role: 'tab', 'aria-selected': String(product === id),
            onclick: () => { S.accountProduct = id; renderAccount(); },
          }, label)))
      : null;
    return [
      pageHead('Assinatura', 'Cada produto tem a própria assinatura, que protege até 3 servidores em que você é Owner do Servidor ou administrador. Servidores a mais entram como adicionais.', tabs),
      statusCard, keyCard, slotsCard, redeemCard, freeCard, history,
    ];
  }

  async function assignSlot(e) {
    const b = e?.currentTarget;
    if (b) b.disabled = true;
    try {
      await api('POST', `/api/guilds/${S.guildId}/license/assign`);
      toast('Servidor protegido. Ele agora usa uma vaga da sua assinatura.');
      const id = S.guildId;
      S.data = null;
      await openGuild(id, 'overview');
    } catch (err) { toast(err.message, 'error'); if (b) b.disabled = false; }
  }

  async function releaseSlot(guildId, name) {
    const ok = await confirmBox({
      title: 'Liberar esta vaga?',
      text: `A proteção de **${name || 'aquele servidor'}** para na hora, e a vaga fica livre para outro servidor. Ele só volta a ser protegido se você clicar em **Proteger este servidor** nele.`,
      ok: 'Liberar vaga',
    });
    if (!ok) return;
    try {
      const r = await api('POST', '/api/account/release', { guildId, product: S.accountProduct });
      S.me.account = r.account;
      S.me.modAccount = r.modAccount;
      toast('Vaga liberada.');
      renderAccount();
    } catch (e) { toast(e.message, 'error'); }
  }

  async function cancelPlan() {
    const product = S.accountProduct;
    const acc = product === 'mod' ? S.me.modAccount : S.me.account;
    const ok = await confirmBox({
      title: `Cancelar o ${product === 'mod' ? 'VANTIS Mod' : 'VANTIS Security'}?`,
      text: `O plano **${acc.label}** termina **agora**, mesmo com tempo restante (até ${fmtDay(acc.expiresAt)}). A proteção para na hora em **todos os servidores** da sua conta e o tempo que sobrou é perdido. Para voltar, é preciso uma nova key.`,
      ok: 'Cancelar plano',
    });
    if (!ok) return;
    try {
      const r = await api('POST', '/api/account/cancel', { product });
      S.me.account = r.account;
      S.me.modAccount = r.modAccount;
      toast('Assinatura cancelada.');
      renderAccount();
    } catch (e) { toast(e.message, 'error'); }
  }

  const daysLeft = (ms) => Math.max(1, Math.ceil((ms - Date.now()) / 86_400_000));

  const PLAN_LABEL = { free: 'Grátis (24h)', monthly: 'Mensal', semiannual: 'Semestral', annual: 'Anual', custom: 'Personalizado', extra: 'Servidor adicional' };

  // ---------------------------------------------------------------- aba Pagamento (somente dono do bot)
  const OWNER_TABS = [
    ['resumo', 'Resumo', 'pulse'],
    ['vendas', 'Vendas', 'store'],
    ['assinantes', 'Assinantes', 'users'],
    ['keys', 'Keys', 'key'],
    ['servidores', 'Servidores', 'servers'],
    ['loja', 'Loja e preços', 'sliders'],
    ['copias', 'Cópias', 'archive'],
  ];
  const brl = (n) => Number(n || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  const priceNum = (s) => { const n = parseFloat(String(s || '').replace(/[^\d,.]/g, '').replace(/\./g, '').replace(',', '.')); return Number.isFinite(n) ? n : 0; };
  const PRODUCT_TAG = { security: ['Security', ''], mod: ['Mod', 'mod'], combo: ['Combo', 'combo'], extra: ['Vaga extra', 'extra'] };
  const prodTag = (p) => { const [t, c] = PRODUCT_TAG[p] || PRODUCT_TAG.security; return el('span', { class: `prod-tag ${c}` }, t); };
  const shortDate = (ms) => new Date(ms).toLocaleDateString(I18N.locale, { day: '2-digit', month: 'short' }).replace('.', '');

  async function copyText(text, what = 'Copiado') {
    try { await navigator.clipboard.writeText(text); toast(`${what}.`); } catch { toast('Não deu para copiar. Selecione e copie manualmente.', 'error'); }
  }
  const copyBtn = (text, label = 'Copiar') => el('button', { class: 'copy-btn', type: 'button', title: label, 'aria-label': `${label}: ${text}`, onclick: () => copyText(text, 'Key copiada') }, icon('link', 'ico tiny'), el('span', {}, label));

  async function openOwner(tab) {
    S.data = null; S.guildId = null; S.accountView = false;
    S.ownerTab = OWNER_TABS.some(([id]) => id === tab) ? tab : 'resumo';
    if (!S.owner) mount(loading('Carregando pagamento…'));
    try {
      S.owner = await api('GET', '/api/owner');
    } catch (e) {
      toast(e.message, 'error');
      location.hash = '#/';
      return;
    }
    mount(viewOwner());
  }
  const reloadOwner = () => openOwner(S.ownerTab);

  /** Contadores que mudam de seção: assinaturas vencendo, keys livres, vendas a conferir. */
  function ownerCounts() {
    const o = S.owner;
    const week = Date.now() + 7 * 86_400_000;
    const subs = o.subscribers || [];
    return {
      active: subs.filter((s) => s.active),
      expiring: subs.filter((s) => s.active && s.expiresAt && s.expiresAt <= week),
      freeKeys: (o.keys || []).filter((k) => !k.redeemedAt && !k.revoked && k.plan !== 'free'),
      attention: (o.orders || []).filter((x) => x.status === 'review' || x.status === 'pending'),
      paidGuilds: (o.guilds || []).filter((g) => g.license.active && !g.license.owner),
    };
  }

  function viewOwner() {
    const c = ownerCounts();
    const badge = { assinantes: c.expiring.length, vendas: (S.owner.orders || []).filter(needsReview).length };
    const tabs = el('nav', { class: 'owner-tabs', 'aria-label': 'Seções do pagamento' }, OWNER_TABS.map(([id, label, ico]) => el('a', {
      class: `owner-tab${S.ownerTab === id ? ' active' : ''}`, href: `#/pagamento/${id}`, 'aria-current': S.ownerTab === id ? 'page' : null,
    }, icon(ico, 'ico tiny'), el('span', {}, label), badge[id] ? el('span', { class: 'owner-tab-n' }, String(badge[id])) : null)));
    const views = { resumo: ownerSummary, vendas: ownerSales, assinantes: ownerSubscribers, keys: ownerKeys, servidores: ownerGuilds, loja: ownerStore, copias: ownerSnapshots };
    return shell(topbar(), el('main', { class: 'page owner-page', id: 'main' },
      el('header', { class: 'owner-head' },
        el('div', {},
          el('p', { class: 'owner-kicker' }, icon('lock', 'ico tiny'), 'Somente o dono do bot vê esta área'),
          el('h1', {}, 'Pagamento'),
          el('p', { class: 'owner-lead' }, 'Vendas, assinaturas, keys e preços do VANTIS num só lugar.')),
        el('div', { class: 'owner-status' },
          statusChip(S.owner.storeEnabled, 'Mercado Pago conectado', 'Mercado Pago desligado'),
          statusChip(S.owner.settings.modLaunched, 'Mod à venda', 'Mod oculto'),
          statusChip(S.owner.settings.freeKeyEnabled, 'Key grátis ligada', 'Key grátis desligada'))),
      tabs,
      el('div', { class: 'owner-view' }, views[S.ownerTab]())), footer());
  }
  const statusChip = (on, yes, no) => el('span', { class: `status-chip ${on ? 'on' : 'off'}` }, el('i', { 'aria-hidden': 'true' }), on ? yes : no);

  const panel = (title, text, body, extra) => el('section', { class: 'o-panel' },
    el('div', { class: 'o-panel-head' }, el('div', {}, el('h2', {}, title), text ? el('p', {}, text) : null), extra || null), body);

  // ---------- Resumo
  function ownerSummary() {
    const o = S.owner;
    const s = o.sales || { revenue: 0, revenue30: 0, revenuePrev30: 0, paid: 0, paid30: 0, pending: 0, review: 0, failed: 0, customers: 0, ticket: 0, byProduct: {}, daily: [] };
    const c = ownerCounts();
    const delta = s.revenuePrev30 ? Math.round(((s.revenue30 - s.revenuePrev30) / s.revenuePrev30) * 100) : null;
    const secActive = c.active.filter((x) => x.product !== 'mod').length;
    const modActive = c.active.length - secActive;
    const kpi = (label, value, sub, cls = '') => el('div', { class: `kpi ${cls}` }, el('span', { class: 'kpi-label' }, label), el('b', { class: 'kpi-value' }, value), el('span', { class: 'kpi-sub' }, sub));
    const kpis = el('div', { class: 'kpis' },
      kpi('Receita total', brl(s.revenue), `${s.paid} venda(s) paga(s) · ${s.customers} cliente(s)`, 'lead'),
      kpi('Últimos 30 dias', brl(s.revenue30), delta == null ? `${s.paid30} venda(s)` : `${delta >= 0 ? '+' : ''}${delta}% sobre os 30 dias anteriores`, delta == null ? '' : delta >= 0 ? 'up' : 'down'),
      kpi('Assinaturas ativas', String(c.active.length), `${secActive} Security · ${modActive} Mod`),
      kpi('Ticket médio', brl(s.ticket), `${c.freeKeys.length} key(s) pronta(s) para vender`));

    const att = [];
    if (!o.storeEnabled) att.push(['alert', 'A loja não recebe pagamentos', 'Configure MP_ACCESS_TOKEN no Render para o checkout funcionar.', '#/pagamento/loja']);
    if (s.review) att.push(['alert', `${s.review} venda(s) com valor para revisar`, 'O valor pago não bateu com o preço. Confira no Mercado Pago.', '#/pagamento/vendas']);
    if (s.refundReview) att.push(['alert', `${s.refundReview} venda(s) com reembolso em andamento ou contestação`, 'O acesso continua ativo. Confira no Mercado Pago e decida.', '#/pagamento/vendas']);
    if (c.expiring.length) att.push(['attention', `${c.expiring.length} assinatura(s) vencem em até 7 dias`, 'Bom momento para lembrar o cliente de renovar.', '#/pagamento/assinantes']);
    if (s.pending) att.push(['idle', `${s.pending} pagamento(s) aguardando`, 'O cliente abriu o checkout e ainda não pagou.', '#/pagamento/vendas']);
    const attention = panel('Precisa da sua atenção', null,
      att.length
        ? el('ul', { class: 'att-list' }, att.map(([k, t, d, href]) => el('li', { class: `att ${k}` }, el('i', { 'aria-hidden': 'true' }), el('div', {}, el('b', {}, t), el('span', {}, d)), el('a', { class: 'btn ghost small', href }, 'Ver'))))
        : el('div', { class: 'all-good' }, el('b', {}, 'Tudo em ordem'), el('span', {}, 'Nenhuma venda para revisar e nenhuma assinatura perto de vencer.')));

    const recent = (o.orders || []).slice(0, 6);
    return [kpis,
      el('div', { class: 'o-grid two-one' }, revenueChart(s), productSplit(s)),
      el('div', { class: 'o-grid' }, attention,
        panel('Últimas vendas', null,
          recent.length ? el('ul', { class: 'mini-list' }, recent.map((x) => el('li', {},
            el('span', { class: 'mini-avatar', 'aria-hidden': 'true' }, (x.username || '?').slice(0, 2).toUpperCase()),
            el('div', { class: 'mini-main' }, el('b', {}, x.username ? `@${x.username}` : 'Cliente'), el('span', {}, `${x.planName} · ${ago(x.createdAt)}`)),
            el('div', { class: 'mini-end' }, el('b', {}, brl(x.amount)), orderSig(x.status)))))
            : el('div', { class: 'empty' }, 'Nenhuma venda ainda.'),
          el('a', { class: 'btn ghost small', href: '#/pagamento/vendas' }, 'Ver todas')))];
  }

  function revenueChart(s) {
    const rows = s.daily || [];
    const ns = 'http://www.w3.org/2000/svg';
    const mk = (tag, attrs, text) => { const n = document.createElementNS(ns, tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v); if (text != null) n.textContent = text; return n; };
    const W = 720, H = 190, top = 12, base = 160, gap = 5;
    const bw = (W - gap * (rows.length - 1)) / Math.max(rows.length, 1);
    const max = Math.max(1, ...rows.map((r) => r.amount));
    const svg = mk('svg', { class: 'rev-chart', viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': `Receita por dia nos últimos 30 dias: ${brl(s.revenue30)} no total` });
    [0.5, 1].forEach((f) => svg.append(mk('line', { class: 'rev-grid', x1: 0, x2: W, y1: base - (base - top) * f, y2: base - (base - top) * f })));
    svg.append(mk('line', { class: 'rev-base', x1: 0, x2: W, y1: base + 0.5, y2: base + 0.5 }));
    rows.forEach((r, i) => {
      const x = i * (bw + gap);
      const h = (r.amount / max) * (base - top);
      const g = mk('g', {});
      g.append(mk('title', {}, `${shortDate(r.day)}: ${brl(r.amount)} em ${r.count} venda(s)`));
      g.append(mk('rect', { class: 'rev-slot', x, y: top, width: bw, height: base - top, rx: 3 }));
      if (h) { const bar = mk('rect', { class: 'rev-bar', x, y: base - h, width: bw, height: h, rx: 3 }); bar.style.setProperty('--i', String(i)); g.append(bar); }
      if (i % 5 === (rows.length - 1) % 5) {
        const last = i === rows.length - 1;
        const t = mk('text', { class: 'rev-day', x: last ? x + bw : x + bw / 2, y: H - 8 }, last ? 'hoje' : shortDate(r.day));
        if (last) t.style.textAnchor = 'end';
        g.append(t);
      }
      svg.append(g);
    });
    return panel('Receita nos últimos 30 dias', `${brl(s.revenue30)} em ${s.paid30} venda(s). Passe o mouse num dia para ver o detalhe.`, svg,
      el('span', { class: 'rev-max' }, `pico ${brl(max === 1 && !rows.some((r) => r.amount) ? 0 : max)}`));
  }

  function productSplit(s) {
    const p = s.byProduct || {};
    const parts = [['security', 'Security'], ['mod', 'Mod'], ['combo', 'Combo'], ['extra', 'Vagas extras']].map(([k, label]) => [k, label, p[k] || 0]);
    const total = parts.reduce((t, [, , v]) => t + v, 0);
    const bar = el('div', { class: 'split-bar', role: 'img', 'aria-label': 'Divisão da receita por produto' },
      total ? parts.filter(([, , v]) => v).map(([k, label, v]) => { const seg = el('span', { class: `seg ${k}`, title: `${label}: ${brl(v)}` }); seg.style.width = `${(v / total) * 100}%`; return seg; }) : el('span', { class: 'seg none' }));
    return panel('Receita por produto', 'De onde vem o dinheiro, desde a primeira venda.',
      el('div', {}, bar, el('ul', { class: 'split-legend' }, parts.map(([k, label, v]) => el('li', {},
        el('span', { class: `sw ${k}` }), el('span', { class: 'grow' }, label), el('b', {}, brl(v)), el('small', {}, total ? `${Math.round((v / total) * 100)}%` : '0%'))))));
  }

  // ---------- filtros reutilizáveis (chips + busca)
  function filterBar({ chips, current, onChip, query, onQuery, placeholder }) {
    const input = el('input', { class: 'o-search', type: 'search', placeholder, 'aria-label': placeholder, value: query || '', autocomplete: 'off' });
    input.addEventListener('input', () => onQuery(input.value));
    return el('div', { class: 'o-filters' },
      el('div', { class: 'chips', role: 'tablist' }, chips.map(([id, label, n]) => el('button', {
        class: 'chip', type: 'button', role: 'tab', 'aria-selected': String(current === id), onclick: () => onChip(id),
      }, label, n != null ? el('span', { class: 'chip-n' }, String(n)) : null))),
      el('label', { class: 'o-search-wrap' }, icon('search', 'ico tiny'), input));
  }

  // ---------- Vendas
  const ORDER_ST = { approved: ['Pago', 'ok'], pending: ['Aguardando', 'attention'], failed: ['Recusado', 'alert'], review: ['Revisar valor', 'alert'], refunded: ['Estornado', 'idle'] };
  const needsReview = (x) => x.status === 'review' || Boolean(x.refundReview);
  const orderSig = (st) => { const [t, c] = ORDER_ST[st] || [st, 'idle']; return el('span', { class: `sig ${c}` }, t); };

  function ownerSales() {
    const list = S.owner.orders || [];
    const s = S.owner.sales || {};
    S.salesF = S.salesF || { st: 'all', q: '' };
    const body = el('div', {});
    const paint = () => {
      const q = fold(S.salesF.q.trim());
      const shown = list.filter((x) => (S.salesF.st === 'all' || (S.salesF.st === 'review' ? needsReview(x) : x.status === S.salesF.st)) && (!q || fold(`${x.username || ''} ${x.planName} ${x.keyCode || ''} ${x.paymentId || ''}`).includes(q)));
      body.replaceChildren(shown.length
        ? el('div', { class: 'o-table' }, el('table', {},
            el('thead', {}, el('tr', {}, ['Cliente', 'Plano', 'Valor', 'Situação', 'Key', 'Data'].map((t) => el('th', {}, t)))),
            el('tbody', {}, shown.map((x) => el('tr', {},
              el('td', {}, el('div', { class: 'who' }, el('span', { class: 'mini-avatar', 'aria-hidden': 'true' }, (x.username || '?').slice(0, 2).toUpperCase()), el('span', {}, x.username ? `@${x.username}` : '—'))),
              el('td', {}, el('div', { class: 'plan-cell' }, el('span', {}, x.planName), prodTag(x.extra ? 'extra' : x.product))),
              el('td', { class: 'num' }, brl(x.amount)),
              el('td', {}, orderSig(x.status), x.note ? el('small', { class: 'muted' }, ` ${x.note}`) : null,
                x.blockedUntil ? el('button', { class: 'btn ghost small', type: 'button', title: `Sem poder comprar até ${fmtDate(x.blockedUntil)}`, onclick: async (e) => {
                  e.currentTarget.disabled = true;
                  try { await api('POST', `/api/owner/users/${x.userId}/unblock`, {}); toast('Cliente liberado para comprar.'); await reloadOwner(); }
                  catch (err) { toast(err.message, 'error'); }
                } }, 'Liberar compra') : null),
              el('td', {}, x.keyCode ? el('div', { class: 'key-cell' }, el('code', {}, x.keyCode), copyBtn(x.keyCode, 'Copiar')) : el('span', { class: 'muted' }, '—')),
              el('td', { class: 'nowrap muted' }, fmtDate(x.createdAt)))))))
        : el('div', { class: 'empty' }, list.length ? 'Nenhuma venda com esse filtro.' : 'Nenhuma venda ainda. Quando alguém comprar na loja, aparece aqui.'));
    };
    const count = (st) => list.filter((x) => x.status === st).length;
    const bar = () => filterBar({
      chips: [['all', 'Todas', list.length], ['approved', 'Pagas', count('approved')], ['pending', 'Aguardando', count('pending')], ['review', 'Revisar', list.filter(needsReview).length], ['refunded', 'Estornadas', count('refunded')], ['failed', 'Recusadas', count('failed')]],
      current: S.salesF.st, onChip: (id) => { S.salesF.st = id; const nb = bar(); barBox.replaceWith(nb); barBox = nb; paint(); },
      query: S.salesF.q, onQuery: (v) => { S.salesF.q = v; paint(); }, placeholder: 'Buscar por cliente, plano ou key',
    });
    let barBox = bar();
    paint();
    const mini = (label, value) => el('div', { class: 'mini-stat' }, el('span', {}, label), el('b', {}, value));
    return [el('div', { class: 'mini-stats' },
      mini('Receita total', brl(s.revenue)), mini('Vendas pagas', String(s.paid || 0)), mini('Ticket médio', brl(s.ticket)), mini('Clientes', String(s.customers || 0))),
    panel('Histórico de vendas', S.owner.storeEnabled ? 'Pedidos feitos na loja pelo Mercado Pago. Pagos geram a key e ativam a conta sozinhos.' : 'A loja ainda não tem o Mercado Pago configurado (MP_ACCESS_TOKEN no Render).',
      el('div', {}, barBox, body))];
  }

  // ---------- Assinantes
  function ownerSubscribers() {
    const subs = S.owner.subscribers || [];
    const week = Date.now() + 7 * 86_400_000;
    S.subsF = S.subsF || { f: 'active', q: '' };
    const match = (x) => ({ all: true, active: x.active, expiring: x.active && x.expiresAt && x.expiresAt <= week, expired: !x.active, security: x.product !== 'mod', mod: x.product === 'mod' })[S.subsF.f];
    const body = el('div', {});
    const paint = () => {
      const q = fold(S.subsF.q.trim());
      const shown = subs.filter((x) => match(x) && (!q || fold(`${x.username || ''} ${x.userId}`).includes(q)));
      body.replaceChildren(shown.length ? el('ul', { class: 'sub-list' }, shown.map(subRow)) : el('div', { class: 'empty' }, subs.length ? 'Ninguém com esse filtro.' : 'Nenhuma conta assinante ainda.'));
    };
    let barBox;
    const bar = () => filterBar({
      chips: [['active', 'Ativas', subs.filter((x) => x.active).length], ['expiring', 'Vencendo em 7 dias', subs.filter((x) => x.active && x.expiresAt && x.expiresAt <= week).length], ['expired', 'Expiradas', subs.filter((x) => !x.active).length], ['security', 'Security'], ['mod', 'Mod'], ['all', 'Todas', subs.length]],
      current: S.subsF.f, onChip: (id) => { S.subsF.f = id; const nb = bar(); barBox.replaceWith(nb); barBox = nb; paint(); },
      query: S.subsF.q, onQuery: (v) => { S.subsF.q = v; paint(); }, placeholder: 'Buscar por nome ou ID',
    });
    barBox = bar();
    paint();
    return panel('Assinantes', 'Cada conta usa a assinatura em até 3 servidores (mais as vagas extras compradas). A barra mostra quanto tempo ainda resta.', el('div', {}, barBox, body));
  }

  function subRow(x) {
    const total = x.since && x.expiresAt ? x.expiresAt - x.since : 30 * 86_400_000;
    const left = x.expiresAt ? Math.max(0, x.expiresAt - Date.now()) : 0;
    const pct = Math.max(0, Math.min(100, (left / total) * 100));
    const days = Math.ceil(left / 86_400_000);
    const tone = !x.active ? 'off' : days <= 3 ? 'alert' : days <= 7 ? 'attention' : 'ok';
    const meter = el('div', { class: `time-meter ${tone}` }, el('span', {}));
    meter.firstChild.style.width = `${pct}%`;
    return el('li', { class: 'sub-row' },
      el('span', { class: 'mini-avatar lg', 'aria-hidden': 'true' }, (x.username || '?').slice(0, 2).toUpperCase()),
      el('div', { class: 'sub-main' },
        el('div', { class: 'sub-top' }, el('b', {}, x.username ? `@${x.username}` : x.userId), prodTag(x.product === 'mod' ? 'mod' : 'security'), el('span', { class: 'muted' }, x.label)),
        el('span', { class: 'mono muted small' }, x.userId)),
      el('div', { class: 'sub-time' },
        el('span', { class: `sub-days ${tone}` }, x.active ? (days <= 1 ? 'vence hoje' : `${days} dias restantes`) : 'expirada'),
        meter,
        el('small', { class: 'muted' }, x.expiresAt ? `${x.active ? 'até' : 'desde'} ${new Date(x.expiresAt).toLocaleDateString(I18N.locale)}` : '')),
      el('div', { class: 'sub-slots' }, el('b', {}, x.active ? `${x.used}/${x.slots}` : '—'), el('small', { class: 'muted' }, 'servidores')),
      el('div', { class: 'row-actions' },
        x.active ? el('button', { class: 'btn danger small', type: 'button', onclick: async () => {
          if (!(await confirmBox({ title: 'Encerrar assinatura da conta?', text: `A ${x.product === 'mod' ? 'moderação' : 'proteção'} para em **todos os servidores** de ${x.username ? `@${x.username}` : 'essa conta'}.`, ok: 'Encerrar' }))) return;
          try { await api('POST', `/api/owner/users/${x.userId}/cancel`, { product: x.product }); toast('Assinatura encerrada.'); await reloadOwner(); } catch (e) { toast(e.message, 'error'); }
        } }, 'Encerrar') : null));
  }

  // ---------- Keys
  function ownerKeys() {
    const product = el('select', { id: 'k-product' }, [['security', 'VANTIS Security'], ['mod', 'VANTIS Mod'], ['combo', 'Combo (os dois)']].map(([v, t]) => el('option', { value: v }, t)));
    const plan = el('select', { id: 'k-plan' }, [['monthly', 'Mensal (30 dias)'], ['semiannual', 'Semestral (180 dias)'], ['annual', 'Anual (365 dias)'], ['custom', 'Personalizado'], ['extra', 'Servidor adicional']].map(([v, t]) => el('option', { value: v }, t)));
    const days = el('input', { id: 'k-days', type: 'number', min: '1', max: '3650', value: '30', disabled: true });
    const qty = el('input', { id: 'k-qty', type: 'number', min: '1', max: '100', value: '1' });
    const note = el('input', { id: 'k-note', maxlength: '100', placeholder: 'Ex.: comprador, Pix de 14,90' });
    const field = (id, label, ctl) => el('div', { class: 'field' }, el('label', { for: id }, label), ctl);
    const daysField = field('k-days', 'Dias', days);
    daysField.hidden = true;
    const summary = el('p', { class: 'gen-summary' });
    const paintSummary = () => {
      const n = Math.max(1, Number(qty.value) || 1);
      summary.replaceChildren('Vai gerar ', el('b', {}, `${n} key${n > 1 ? 's' : ''}`), ' de ', el('b', {}, product.options[product.selectedIndex].text),
        ' · ', el('b', {}, plan.value === 'extra' ? `vaga extra de ${days.value} dias` : `${days.value} dias`), '.');
    };
    product.addEventListener('change', () => {
      [...plan.options].forEach((op) => { op.disabled = product.value === 'combo' && op.value === 'extra'; });
      if (product.value === 'combo' && plan.value === 'extra') { plan.value = 'monthly'; plan.dispatchEvent(new Event('change')); }
      paintSummary();
    });
    plan.addEventListener('change', () => {
      const free = plan.value === 'custom' || plan.value === 'extra';
      days.disabled = !free;
      daysField.hidden = !free;
      if (!free) days.value = { monthly: 30, semiannual: 180, annual: 365 }[plan.value];
      paintSummary();
    });
    qty.addEventListener('input', paintSummary);
    days.addEventListener('input', paintSummary);
    paintSummary();
    const out = el('div', {});
    const gen = el('form', { class: 'gen-form', onsubmit: async (e) => {
      e.preventDefault();
      const btn = e.currentTarget.querySelector('button[type=submit]');
      btn.disabled = true;
      try {
        const r = await api('POST', '/api/owner/keys', { product: product.value, plan: plan.value, days: Number(days.value), quantity: Number(qty.value), note: note.value });
        const codes = r.keys.map((k) => k.code).join('\n');
        out.replaceChildren(el('div', { class: 'gen-out' },
          el('div', { class: 'gen-out-head' }, el('b', {}, `${r.keys.length} key(s) gerada(s)`), el('button', { class: 'btn small', type: 'button', onclick: () => copyText(codes, 'Keys copiadas') }, 'Copiar todas')),
          el('pre', { class: 'key-box' }, codes),
          el('p', { class: 'hint' }, 'Envie ao comprador. A key ativa na conta de quem usar, em até 3 servidores.')));
        S.owner = await api('GET', '/api/owner');
        keysBox.replaceWith(keysBox = keysList());
      } catch (err) { toast(err.message, 'error'); }
      btn.disabled = false;
    } },
      el('div', { class: 'gen-grid' }, field('k-product', 'Produto', product), field('k-plan', 'Plano', plan), daysField, field('k-qty', 'Quantidade', qty), el('div', { class: 'field span2' }, el('label', { for: 'k-note' }, 'Anotação (opcional)'), note)),
      el('div', { class: 'gen-foot' }, summary, el('button', { class: 'btn', type: 'submit' }, icon('key', 'ico tiny'), 'Gerar keys')));
    let keysBox = keysList();
    return [panel('Gerar keys', 'Para vender fora da loja (Pix direto, parceiros, sorteios). Cada key vale uma assinatura.', el('div', {}, gen, out)), keysBox];
  }

  function keysList() {
    const keys = (S.owner.keys || []).filter((k) => k.plan !== 'free');
    S.keysF = S.keysF || { f: 'available', q: '' };
    const stOf = (k) => (k.revoked ? 'revoked' : k.redeemedAt ? 'used' : 'available');
    const body = el('div', {});
    const paint = () => {
      const q = fold(S.keysF.q.trim());
      const shown = keys.filter((k) => (S.keysF.f === 'all' || stOf(k) === S.keysF.f) && (!q || fold(`${k.code} ${k.note || ''} ${k.redeemedGuildName || ''}`).includes(q)));
      body.replaceChildren(shown.length
        ? el('div', { class: 'o-table' }, el('table', {},
            el('thead', {}, el('tr', {}, ['Key', 'Produto e plano', 'Situação', 'Anotação', 'Criada', ''].map((t) => el('th', {}, t)))),
            el('tbody', {}, shown.map((k) => el('tr', {},
              el('td', {}, el('div', { class: 'key-cell' }, el('code', {}, k.code), stOf(k) === 'available' ? copyBtn(k.code) : null)),
              el('td', {}, el('div', { class: 'plan-cell' }, prodTag(k.plan === 'extra' ? 'extra' : k.product), el('span', {}, `${PLAN_LABEL[k.plan] || k.plan} · ${k.days}d`))),
              el('td', {}, stOf(k) === 'available' ? el('span', { class: 'sig ok' }, 'Disponível') : stOf(k) === 'used' ? el('span', { class: 'sig idle', title: k.redeemedGuildName || '' }, 'Usada') : el('span', { class: 'sig alert' }, 'Cancelada')),
              el('td', { class: 'muted' }, k.note || '—'),
              el('td', { class: 'nowrap muted' }, new Date(k.createdAt).toLocaleDateString(I18N.locale)),
              el('td', { class: 'end' }, stOf(k) === 'available' ? el('button', { class: 'btn ghost small', type: 'button', onclick: async () => {
                if (!(await confirmBox({ title: 'Cancelar key?', text: `A key **${k.code}** deixa de funcionar.`, ok: 'Cancelar key' }))) return;
                try { await api('DELETE', `/api/owner/keys/${encodeURIComponent(k.code)}`); toast('Key cancelada.'); await reloadOwner(); } catch (e) { toast(e.message, 'error'); }
              } }, 'Cancelar') : null))))))
        : el('div', { class: 'empty' }, keys.length ? 'Nenhuma key com esse filtro.' : 'Nenhuma key gerada ainda.'));
    };
    let barBox;
    const n = (f) => keys.filter((k) => stOf(k) === f).length;
    const bar = () => filterBar({
      chips: [['available', 'Disponíveis', n('available')], ['used', 'Usadas', n('used')], ['revoked', 'Canceladas', n('revoked')], ['all', 'Todas', keys.length]],
      current: S.keysF.f, onChip: (id) => { S.keysF.f = id; const nb = bar(); barBox.replaceWith(nb); barBox = nb; paint(); },
      query: S.keysF.q, onQuery: (v) => { S.keysF.q = v; paint(); }, placeholder: 'Buscar key ou anotação',
    });
    barBox = bar();
    paint();
    const free = S.owner.freeStats || {};
    return panel('Keys geradas', `Keys pagas criadas por você ou pela loja. Grátis de 24h: ${free.last24h || 0} hoje, ${free.redeemed || 0} usadas no total.`, el('div', {}, barBox, body));
  }

  // ---------- Servidores
  function ownerGuilds() {
    const guilds = S.owner.guilds || [];
    S.guildsF = S.guildsF || { f: 'all', q: '' };
    const kind = (g) => (g.license.owner ? 'owner' : g.license.active ? 'paid' : 'none');
    const body = el('div', {});
    const paint = () => {
      const q = fold(S.guildsF.q.trim());
      const shown = guilds.filter((g) => (S.guildsF.f === 'all' || kind(g) === S.guildsF.f) && (!q || fold(`${g.name} ${g.id}`).includes(q)));
      body.replaceChildren(shown.length ? el('ul', { class: 'sub-list' }, shown.map((g) => el('li', { class: 'sub-row guild' },
        guildIco(g),
        el('div', { class: 'sub-main' }, el('div', { class: 'sub-top' }, el('b', {}, g.name), licenseBadge(g.license)), el('span', { class: 'mono muted small' }, g.id)),
        el('div', { class: 'sub-slots' }, el('b', {}, Number(g.memberCount || 0).toLocaleString(I18N.locale)), el('small', { class: 'muted' }, 'membros')),
        el('div', { class: 'row-actions' },
          g.license.active && !g.license.owner ? el('button', { class: 'btn danger small', type: 'button', onclick: async () => {
            if (!(await confirmBox({ title: 'Encerrar assinatura?', text: `A proteção de **${g.name}** para agora.`, ok: 'Encerrar' }))) return;
            try { await api('POST', `/api/owner/guilds/${g.id}/cancel`); toast('Assinatura encerrada.'); await reloadOwner(); } catch (e) { toast(e.message, 'error'); }
          } }, 'Encerrar') : null)))) : el('div', { class: 'empty' }, 'Nenhum servidor com esse filtro.'));
    };
    let barBox;
    const n = (f) => guilds.filter((g) => kind(g) === f).length;
    const bar = () => filterBar({
      chips: [['all', 'Todos', guilds.length], ['paid', 'Com assinatura', n('paid')], ['none', 'Sem assinatura', n('none')], ['owner', 'Seus', n('owner')]],
      current: S.guildsF.f, onChip: (id) => { S.guildsF.f = id; const nb = bar(); barBox.replaceWith(nb); barBox = nb; paint(); },
      query: S.guildsF.q, onQuery: (v) => { S.guildsF.q = v; paint(); }, placeholder: 'Buscar servidor por nome ou ID',
    });
    barBox = bar();
    paint();
    const members = guilds.reduce((t, g) => t + (g.memberCount || 0), 0);
    const mini = (label, value) => el('div', { class: 'mini-stat' }, el('span', {}, label), el('b', {}, value));
    return [el('div', { class: 'mini-stats' }, mini('Servidores com o bot', String(guilds.length)), mini('Com assinatura', String(n('paid'))), mini('Sem assinatura', String(n('none'))), mini('Membros alcançados', members.toLocaleString(I18N.locale))),
      panel('Servidores', 'Todos os servidores em que o bot está e a situação da assinatura de cada um.', el('div', {}, barBox, body))];
  }

  // ---------- Loja e preços
  function ownerStore() {
    const s = S.owner.settings;
    const PERIODS = [['monthly', 'Mensal', '30 dias'], ['semiannual', 'Semestral', '180 dias'], ['annual', 'Anual', '365 dias']];
    const ROWS = [
      ['prices', 'Security', 'Plano com 3 servidores', ''],
      ['extraPrices', 'Security · vaga extra', 'Um servidor a mais', ''],
      ['modPrices', 'Mod', 'Plano com 3 servidores', 'mod'],
      ['modExtraPrices', 'Mod · vaga extra', 'Um servidor a mais', 'mod'],
      ['comboPrices', 'Combo', 'Security + Mod juntos', 'combo'],
    ];
    const inputs = {};
    const cell = (group, period, label) => {
      const input = el('input', { value: String(s[group]?.[period] || '').replace(/^\s*R\$\s*/i, ''), inputmode: 'decimal', placeholder: '0,00', autocomplete: 'off', 'aria-label': label });
      (inputs[group] = inputs[group] || {})[period] = input;
      input.addEventListener('input', paintSavings);
      return el('td', {}, el('label', { class: 'affix-field' }, el('span', { class: 'affix' }, 'R$'), input));
    };
    const savings = el('div', { class: 'savings' });
    function paintSavings() {
      if (!inputs.comboPrices) return;
      savings.replaceChildren(...PERIODS.map(([p, label]) => {
        const sep = priceNum(inputs.prices[p].value) + priceNum(inputs.modPrices[p].value);
        const combo = priceNum(inputs.comboPrices[p].value);
        const off = sep && combo ? Math.round((1 - combo / sep) * 100) : null;
        return el('div', { class: `saving ${off != null && off <= 0 ? 'bad' : ''}` }, el('span', {}, label),
          el('b', {}, off == null ? '—' : off > 0 ? `${off}% mais barato` : 'Combo não compensa'),
          el('small', {}, sep ? `separado ${brl(sep)} · combo ${brl(combo)}` : 'preencha os preços'));
      }));
    }
    const table = el('div', { class: 'o-table prices' }, el('table', {},
      el('thead', {}, el('tr', {}, el('th', {}, 'Produto'), PERIODS.map(([, l, d]) => el('th', {}, l, el('small', {}, d))))),
      el('tbody', {}, ROWS.map(([g, name, sub, tag]) => el('tr', {},
        el('th', { scope: 'row' }, el('div', { class: 'price-name' }, el('b', {}, name, tag ? el('span', { class: `dot-tag ${tag}` }) : null), el('small', {}, sub))),
        PERIODS.map(([p, l]) => cell(g, p, `${name}, ${l}`)))))));
    paintSavings();

    const fLaunch = el('input', { type: 'checkbox', id: 's-launch', checked: Boolean(s.modLaunched) });
    const fFree = el('input', { type: 'checkbox', id: 's-free', checked: s.freeKeyEnabled });
    const fMin = el('input', { id: 's-min', type: 'number', min: '0', max: '600', value: s.freeKeyMinSeconds, inputmode: 'numeric' });
    const minRow = el('div', { class: 'switch-row' },
      el('div', {}, el('label', { for: 's-min', class: 'cfg-label' }, 'Tempo mínimo no anúncio'), el('div', { class: 'hint' }, 'Quem voltar antes disso não recebe a key.')),
      el('label', { class: 'num-field', for: 's-min' }, fMin, el('span', { class: 'num-unit' }, 's')));
    const syncFree = () => { minRow.classList.toggle('locked', !fFree.checked); fMin.disabled = !fFree.checked; };
    fFree.addEventListener('change', syncFree);
    syncFree();
    const fRefund = el('input', { type: 'checkbox', id: 's-refund', checked: s.refundAuto });
    const asPrice = (inp) => (inp.value.trim() ? `R$ ${inp.value.trim()}` : '');
    const pack = (g) => Object.fromEntries(PERIODS.map(([p]) => [p, asPrice(inputs[g][p])]));
    const free = S.owner.freeStats || {};
    const form = el('form', { class: 'store-form', onsubmit: async (e) => {
      e.preventDefault();
      const btn = e.currentTarget.querySelector('button[type=submit]');
      btn.disabled = true;
      try {
        await api('PATCH', '/api/owner/settings', {
          freeKeyEnabled: fFree.checked, freeKeyMinSeconds: Number(fMin.value),
          prices: pack('prices'), extraPrices: pack('extraPrices'), modPrices: pack('modPrices'), modExtraPrices: pack('modExtraPrices'), comboPrices: pack('comboPrices'),
          modLaunched: fLaunch.checked, refundAuto: fRefund.checked,
        });
        S.me.modLaunched = fLaunch.checked;
        toast('Loja e preços salvos.');
        await reloadOwner();
      } catch (err) { toast(err.message, 'error'); btn.disabled = false; }
    } },
      panel('Tabela de preços', 'O que o cliente vê na loja. Deixe vazio para tirar o plano da venda.', el('div', {}, table,
        el('h3', { class: 'sub-h' }, 'Desconto do combo'), savings)),
      el('div', { class: 'o-grid' },
        panel('VANTIS Mod', null, el('div', { class: 'switch-row' },
          el('div', {}, el('label', { for: 's-launch', class: 'cfg-label' }, 'Lançar o VANTIS Mod'), el('div', { class: 'hint' }, 'Ligado: o Mod e o combo aparecem na loja, no Hub e nos comandos de todos os servidores. Desligado: só você vê.')),
          el('label', { class: 'toggle' }, fLaunch, el('span', {})))),
        panel('Key grátis de 24h', `${free.last24h || 0} pegas nas últimas 24h · ${free.redeemed || 0} usadas de ${free.total || 0} no total.`, el('div', {},
          el('div', { class: 'switch-row' },
            el('div', {}, el('label', { for: 's-free', class: 'cfg-label' }, 'Mostrar "Pegar key grátis"'), el('div', { class: 'hint' }, 'Aparece na Assinatura de quem ainda não tem plano.')),
            el('label', { class: 'toggle' }, fFree, el('span', {}))),
          minRow))),
      panel('Reembolso automático', null, el('div', { class: 'switch-row' },
        el('div', {}, el('label', { for: 's-refund', class: 'cfg-label' }, 'Cliente pode pedir reembolso na loja'), el('div', { class: 'hint' }, 'O bot devolve o dinheiro sozinho, sem ninguém aprovar, até 7 dias após o pagamento. Não dá para desfazer. O cliente fica 2 semanas sem poder comprar.')),
        el('label', { class: 'toggle' }, fRefund, el('span', {})))),
      el('div', { class: 'store-save' }, el('span', { class: 'muted' }, 'As mudanças valem na loja assim que você salvar.'), el('button', { class: 'btn', type: 'submit' }, 'Salvar loja e preços')));
    return [el('div', { class: 'store-status' },
      storeStatusCard(S.owner.storeEnabled, 'Checkout do Mercado Pago', S.owner.storeEnabled ? 'Recebendo Pix e cartão. A key é entregue sozinha após o pagamento.' : 'Desligado. Configure MP_ACCESS_TOKEN e MP_WEBHOOK_SECRET no Render.'),
      storeStatusCard(s.modLaunched, 'VANTIS Mod', s.modLaunched ? 'À venda para todos.' : 'Oculto: só você vê o Mod e o combo.'),
      storeStatusCard(s.freeKeyEnabled, 'Key grátis', s.freeKeyEnabled ? `Ligada · mínimo de ${s.freeKeyMinSeconds}s no anúncio.` : 'Desligada.')), form];
  }
  /** Cópias de segurança dos dados do bot. */
  function ownerSnapshots() {
    const body = el('div', {}, el('p', { class: 'hint' }, 'Carregando…'));
    const paint = ({ snapshots, keep }) => body.replaceChildren(el('div', {},
      el('p', { class: 'hint' }, `Uma por dia, guardando as ${keep} mais recentes. Tem vendas, keys e assinaturas de todos: guarde o arquivo em lugar seguro.`),
      snapshots.length ? el('ul', { class: 'trust-list' }, snapshots.map((x) => el('li', {},
        el('div', { class: 'grow' }, el('b', {}, fmtDate(x.createdAt)), el('small', {}, `${x.id} · ${Math.max(1, Math.round(x.size / 1024))} KB`)),
        el('a', { class: 'btn ghost small', href: `/api/owner/snapshots/${x.id}`, download: '' }, 'Baixar')))) : el('div', { class: 'empty' }, 'Nenhuma cópia ainda.')));
    const run = async (method) => { try { paint(await api(method, '/api/owner/snapshots')); return true; } catch (e) { body.replaceChildren(el('div', { class: 'empty' }, e.message)); return false; } };
    run('GET');
    const now = el('button', { class: 'btn small', type: 'button', onclick: async () => { now.disabled = true; if (await run('POST')) toast('Cópia criada e conferida.'); now.disabled = false; } }, 'Fazer cópia agora');
    return panel('Cópias de segurança', 'Para recuperar vendas e assinaturas se algo der errado.', el('div', {}, now, body));
  }

  const storeStatusCard = (on, title, text) => el('div', { class: `status-card ${on ? 'on' : 'off'}` }, el('i', { 'aria-hidden': 'true' }), el('div', {}, el('b', {}, title), el('span', {}, text)));

  // ---------------------------------------------------------------- configuração
  const valueOf = (key) => (key in S.dirty ? S.dirty[key] : S.data.config[key]);

  function setDirty(key, value) {
    if (value === S.data.config[key]) delete S.dirty[key];
    else S.dirty[key] = value;
    document.querySelectorAll(`[data-key="${key}"]`).forEach((r) => r.classList.toggle('dirty', key in S.dirty));
    document.getElementById('savebar').replaceWith(saveBar());
    applyDeps(securitySpecs(), valueOf);
  }

  function control(spec) {
    const d = S.data;
    const v = valueOf(spec.key);
    const id = `cfg-${spec.key}`;
    if (spec.type === 'bool') {
      return el('label', { class: 'toggle' },
        el('input', { type: 'checkbox', id, checked: Boolean(v), disabled: spec.key === 'enabled' && !d.access.canToggle, onchange: (e) => setDirty(spec.key, e.target.checked) }), el('span', {}));
    }
    if (spec.type === 'int' && baseOf(spec.key)) return durationField({ id, value: v, min: spec.min, max: spec.max, base: baseOf(spec.key), onchange: (n) => setDirty(spec.key, n) });
    if (spec.type === 'int') {
      // Número com a unidade dentro do próprio campo.
      const input = el('input', { type: 'number', id, min: spec.min, max: spec.max, step: '1', value: v, inputmode: 'numeric',
        oninput: (e) => { const n = Number(e.target.value); if (Number.isInteger(n) && n >= spec.min && n <= spec.max) setDirty(spec.key, n); } });
      return el('label', { class: 'num-field', for: id }, input);
    }
    const select = (opts) => el('select', { id, onchange: (e) => setDirty(spec.key, e.target.value || null) }, opts);
    if (spec.type === 'choice') return select(spec.choices.map((c) => el('option', { value: c.value, selected: c.value === v }, c.name)));
    if (spec.type === 'channel') return select([el('option', { value: '' }, 'Nenhum (DM ao Owner do Servidor)'), ...d.channels.map((c) => el('option', { value: c.id, selected: c.id === v }, `#${c.name}${c.parent ? ` · ${c.parent}` : ''}`))]);
    if (spec.type === 'role') return select([el('option', { value: '' }, 'Nenhum'), ...d.roles.map((r) => el('option', { value: r.id, selected: r.id === v }, `@${r.name}`))]);
    return el('span', {}, String(v));
  }

  function viewConfig() {
    const d = S.data;
    const only = S.section;
    if (only === 'access') return [pageHead('Acesso', 'Quem pode ligar e desligar a proteção deste servidor.'), accessCard()];
    const groups = Object.entries(d.spec).filter(([id]) => !only || id === only);
    const cards = groups.map(([id, group]) =>
      el('section', { class: 'set-card', id: `grp-${id}` },
        el('div', { class: 'set-desc' }, el('h2', {}, group.title), el('p', {}, GROUP_INTRO[id] || group.description)),
        el('div', { class: 'set-body wide' },
          group.options.map((spec) =>
            el('div', { class: `cfg-row${spec.key in S.dirty ? ' dirty' : ''}`, 'data-key': spec.key },
              el('div', {}, el('label', { for: `cfg-${spec.key}`, class: 'cfg-label' }, cleanLabel(spec.label)), el('div', { class: 'hint' }, spec.help, spec.key === 'enabled' && !d.access.canToggle ? ' Só o Owner do Servidor, ou quem ele autorizou, pode mudar.' : '')),
              el('div', { class: 'cfg-ctl' }, control(spec)))))));
    if (only) return [pageHead(d.spec[only]?.title || 'Configuração', GROUP_INTRO[only] || ''), cards];
    return [pageHead('Configuração', 'Ajuste como o bot detecta e responde a ataques. As mudanças valem na hora em que você salva. As mesmas opções também estão separadas por setor no menu.'),
      optionSearch(), cards, trustedCard(), accessCard()];
  }

  /** Cargos autorizados a ligar/desligar a proteção. Só o dono mexe, e cada pessoa precisa ser confirmada. */
  function accessCard() {
    const d = S.data;
    const body = el('div', { class: 'set-body wide' });
    const base = `/api/guilds/${S.guildId}/access`;
    const call = async (method, path, data, msg) => {
      try { const r = await api(method, path, data); if (msg) toast(msg); paint(r); }
      catch (e) { toast(e.message, 'error'); }
    };
    const paint = (a) => {
      const chosen = new Set(a.roleIds);
      const save = el('button', { class: 'btn small mt-16', type: 'button', onclick: () => call('PATCH', base, { roleIds: [...chosen] }, 'Cargos salvos. Agora confirme as pessoas.') }, 'Salvar cargos');
      body.replaceChildren(el('div', {},
        el('div', { class: 'pick-list', role: 'group', 'aria-label': 'Cargos autorizados' },
          d.roles.length ? d.roles.map((r) => el('button', { class: `pick${chosen.has(r.id) ? ' on' : ''}`, type: 'button', 'aria-pressed': String(chosen.has(r.id)), onclick: (e) => {
            if (chosen.has(r.id)) chosen.delete(r.id); else chosen.add(r.id);
            e.currentTarget.classList.toggle('on'); e.currentTarget.setAttribute('aria-pressed', String(chosen.has(r.id)));
          } }, `@${r.name}`)) : el('span', { class: 'hint' }, 'Nenhum cargo para escolher.')),
        save,
        a.roleIds.length && !a.members.length ? el('p', { class: 'hint mt-16' }, 'Ninguém tem esses cargos ainda.') : null,
        a.members.length ? el('ul', { class: 'trust-list' }, a.members.map((m) => el('li', {},
          m.avatarUrl ? el('img', { class: 'avatar', src: m.avatarUrl, alt: '' }) : el('span', { class: 'avatar' }, '?'),
          el('div', { class: 'grow' }, el('b', {}, m.name), el('small', {}, m.confirmed ? 'Pode ligar e desligar' : 'Tem o cargo, falta confirmar')),
          m.confirmed
            ? el('button', { class: 'btn danger small', type: 'button', onclick: () => call('DELETE', `${base}/${m.id}`, null, 'Autorização retirada.') }, 'Retirar')
            : el('button', { class: 'btn small', type: 'button', onclick: () => call('POST', `${base}/${m.id}`, {}, 'Pessoa autorizada.') }, 'Confirmar')))) : null));
    };
    if (d.access.isOwner) { body.append(el('p', { class: 'hint' }, 'Carregando…')); call('GET', base); }
    else body.append(el('p', { class: 'hint' }, 'Só o Owner do Servidor pode escolher.'));
    return el('section', { class: 'set-card', id: 'grp-access' },
      el('div', { class: 'set-desc' }, el('h2', {}, 'Quem liga e desliga'),
        el('p', {}, 'O Owner do Servidor sempre pode. Para autorizar outras pessoas, escolha os cargos e confirme cada uma. Ter só o cargo não basta.')),
      body);
  }

  function trustedCard() {
    return el('section', { class: 'set-card', id: 'grp-trusted' },
      el('div', { class: 'set-desc' }, el('h2', {}, 'Whitelist'), el('p', {}, 'Contas com que o VANTIS não faz nada.')),
      el('div', { class: 'set-body wide' }, el('a', { class: 'btn', href: `#/g/${S.guildId}/whitelist` }, 'Abrir a whitelist')));
  }

  /** Whitelist: uma lista só, igual no Security e no Mod. */
  function viewWhitelist() {
    const gid = S.guildId; const W = { type: 'people', q: '', rows: [], seq: 0 };
    const tabs = el('div', { class: 'chips wl-tabs', role: 'tablist', 'aria-label': 'Quem mostrar' });
    const note = el('p', { class: 'hint wl-note' }); const box = el('div', {}); const more = el('div', { class: 'wl-more' });
    const q = el('input', { class: 'cmd-search', type: 'text', placeholder: 'Buscar por nome ou colar um ID', 'aria-label': 'Buscar na lista', autocomplete: 'off' });
    const autoIn = el('input', { type: 'checkbox', disabled: true, 'aria-label': 'Bots verificados entram sozinhos' });
    autoIn.addEventListener('change', async () => {
      autoIn.disabled = true;
      try { await api('PUT', `/api/guilds/${gid}/whitelist/auto`, { on: autoIn.checked }); toast(autoIn.checked ? 'Bots verificados entram sozinhos.' : 'Bots verificados não entram mais sozinhos.'); } catch (e) { toast(e.message, 'error'); }
      load();
    });
    const TYPES = [['people', 'Membros'], ['bots', 'Bots'], ['listed', 'Na whitelist']];
    const paintTabs = () => tabs.replaceChildren(...TYPES.map(([id, label]) => el('button', { class: `chip${W.type === id ? ' on' : ''}`, type: 'button', role: 'tab', 'aria-selected': String(W.type === id), onclick: () => { if (W.type !== id) { W.type = id; paintTabs(); load(); } } }, label, W.counts && !(W.partial && id !== 'listed') ? ` ${W.counts[id]}` : '')));
    const change = async (u, input) => {
      input.disabled = true;
      try {
        if (input.checked) await api('POST', `/api/guilds/${gid}/trusted`, { userId: u.id }); else await api('DELETE', `/api/guilds/${gid}/trusted/${u.id}`);
        u.listed = input.checked; u.auto = u.listed && u.verified && W.autoVerified; W.counts.listed += u.listed ? 1 : -1;
        toast(u.listed ? `${u.name} entrou na whitelist.` : `${u.name} saiu da whitelist.`);
        paint();
      } catch (e) { input.checked = !input.checked; input.disabled = false; toast(e.message, 'error'); }
    };
    const row = (u) => {
      const input = el('input', { type: 'checkbox', checked: u.listed, disabled: !W.canEdit, 'aria-label': `${u.name} na whitelist` });
      input.addEventListener('change', () => change(u, input));
      return el('li', { class: u.listed ? 'wl-on' : '' },
        u.avatarUrl ? el('img', { class: 'avatar', src: u.avatarUrl, alt: '', loading: 'lazy' }) : el('span', { class: 'avatar' }, '?'),
        el('div', { class: 'grow' }, el('b', {}, u.name, u.bot ? el('span', { class: 'wl-tag' }, u.verified ? 'Bot verificado' : 'Bot') : null, u.auto ? el('span', { class: 'wl-tag auto' }, 'Automático') : null, u.inServer ? null : el('span', { class: 'wl-tag' }, 'Fora do servidor')), el('small', {}, u.username ? `@${u.username} · ${u.id}` : u.id)),
        u.owner ? el('span', { class: 'hint' }, 'Owner: sempre livre') : el('label', { class: 'toggle' }, input, el('span', {})));
    };
    const paint = () => {
      paintTabs();
      note.textContent = [W.canEdit ? '' : 'Só o Owner do Servidor pode mudar esta lista.', W.partial ? 'Servidor grande: a lista mostra uma parte. Use a busca para achar o resto.' : ''].filter(Boolean).join(' ');
      note.hidden = !note.textContent;
      autoIn.checked = W.autoVerified; autoIn.disabled = !W.canEdit;
      box.replaceChildren(W.rows.length ? el('ul', { class: 'trust-list' }, W.rows.map(row)) : el('p', { class: 'hint' }, W.q ? 'Ninguém encontrado.' : W.type === 'listed' ? 'Ninguém na whitelist ainda.' : 'Nada para mostrar.'));
      more.replaceChildren(...(W.next ? [el('button', { class: 'btn ghost', type: 'button', onclick: (e) => { e.currentTarget.disabled = true; load(W.next); } }, `Mostrar mais (${W.total - W.rows.length})`)] : []));
    };
    async function load(offset = 0) {
      const seq = ++W.seq;
      if (!offset) { box.replaceChildren(el('p', { class: 'hint' }, 'Carregando…')); more.replaceChildren(); }
      try {
        const x = await api('GET', `/api/guilds/${gid}/whitelist?type=${W.type}&offset=${offset}&q=${encodeURIComponent(W.q)}`);
        if (seq !== W.seq) return; // a pessoa já trocou de aba ou de busca
        W.rows = offset ? [...W.rows, ...x.rows] : x.rows;
        Object.assign(W, { next: x.next, total: x.total, counts: x.counts, partial: x.partial, canEdit: x.canEdit, autoVerified: x.autoVerified });
        paint();
      } catch (e) { if (seq === W.seq) box.replaceChildren(el('p', { class: 'hint' }, e.message)); }
    }
    let timer; q.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(() => { W.q = q.value.trim(); load(); }, 300); });
    paintTabs(); load();
    return [pageHead('Whitelist', 'O VANTIS não faz nada com quem está aqui: não pune, não expulsa, não apaga mensagens e não tira cargos. Vale para o Anti-raid e para o Mod.'),
      el('div', { class: 'form-msg info wl-warn' }, 'Use só com quem você confia muito. Se uma dessas contas for invadida, o VANTIS não vai impedir o ataque.'),
      el('label', { class: 'msg-on wl-auto' }, el('span', { class: 'toggle' }, autoIn, el('span', {})), el('span', {}, el('b', {}, 'Bots verificados entram sozinhos'), el('small', { class: 'hint' }, 'Vale para todo bot com o selo do Discord, novo ou que já está aqui. Você pode tirar um por um.'))),
      el('div', { class: 'cmd-toolbar' }, q), tabs, note, box, more];
  }

  function saveBar() {
    const n = Object.keys(S.dirty).length;
    if (!n) return el('div', { id: 'savebar', hidden: true });
    return el('div', { id: 'savebar', class: 'savebar', role: 'region', 'aria-label': 'Alterações não salvas' },
      el('span', {}, `${n} alteração(ões) não salva(s)`),
      el('button', { class: 'btn ghost small', type: 'button', onclick: () => { S.dirty = {}; renderGuild(); } }, 'Descartar'),
      el('button', { class: 'btn small', type: 'button', onclick: () => saveConfig(S.dirty) }, 'Salvar'));
  }

  async function saveConfig(partial) {
    try {
      const r = await api('PATCH', `/api/guilds/${S.guildId}/config`, partial);
      S.data.config = r.config;
      S.data.score = r.score;
      S.dirty = {};
      toast(r.changed ? 'Configuração salva. Já está valendo.' : 'Nada mudou.');
      renderGuild();
    } catch (e) { toast(e.message, 'error'); }
  }

  // ---------------------------------------------------------------- backups
  function boxIcon() {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('class', 'sess-ico'); svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('aria-hidden', 'true');
    for (const d of ['M3 7h18v13H3z', 'M2 3h20v4H2z', 'M9 11h6']) {
      const p = document.createElementNS(ns, 'path'); p.setAttribute('d', d); svg.append(p);
    }
    return svg;
  }

  function viewBackups() {
    const d = S.data;
    const name = el('input', { id: 'bk-name', maxlength: '60', placeholder: 'Nome do backup (opcional)', 'aria-label': 'Nome do backup' });
    const btn = el('button', { class: 'btn', type: 'submit' }, 'Criar backup agora');
    const last = d.lastRestore;
    return [
      pageHead('Backups', 'Cada backup guarda categorias, canais de texto e voz, cargos, hierarquia, permissões e overwrites. Mensagens não são incluídas.'),
      copyCard(),
      d.restoring ? el('div', { class: 'signal-card attention' }, el('h2', {}, 'Restauração em andamento'), el('p', {}, 'O bot está recriando a estrutura. Esta página atualiza sozinha.')) : null,
      last && !d.restoring ? el('div', { class: `signal-card${last.ok ? '' : ' attention'}` },
        el('h2', {}, last.error ? 'A última restauração falhou' : last.ok ? 'Última restauração concluída' : 'Última restauração concluída com avisos'),
        el('p', {}, `Backup ${last.backupId} · ${fmtDate(last.at)}${last.error ? ` · ${last.error}` : ''}`),
        el('ul', {}, [...last.actions, ...last.details].map((a) => el('li', { class: /falha/i.test(a) ? 'alert' : '' }, rich(a))))) : null,
      el('form', { class: 'create-row', onsubmit: async (e) => {
        e.preventDefault();
        btn.disabled = true; btn.textContent = 'Salvando…';
        try { const r = await api('POST', `/api/guilds/${S.guildId}/backups`, { name: name.value }); toast(`Backup ${r.id} criado.`); await refresh(); }
        catch (err) { toast(err.message, 'error'); btn.disabled = false; btn.textContent = 'Criar backup agora'; }
      } }, name, btn),
      d.access.isOwner && (S.me.guilds || []).some((g) => g.id !== d.guild.id && g.license?.active && !g.limited) ? el('button', { class: 'btn ghost small copy-from', type: 'button', onclick: copyFromFlow }, 'Copiar de outro servidor') : null,
      d.backups.length
        ? el('ul', { class: 'sess-list' }, d.backups.map((b) => {
            const c = b.counts || {};
            return el('li', { class: `sess${b.auto ? '' : ' is-current'}` },
              boxIcon(),
              el('div', {},
                el('div', { class: 'sess-top' }, el('strong', {}, b.name),
                  b.id === d.recommendedBackupId ? el('span', { class: 'pill-s active' }, '⭐ recomendado') : null,
                  b.safety ? el('span', { class: 'pill-s idle' }, 'antes de restaurar') : d.lastAttackAt && b.createdAt > d.lastAttackAt ? el('span', { class: 'sig attention' }, 'depois do ataque') : null,
                  el('span', { class: `pill-s ${b.auto ? 'idle' : 'current'}` }, b.auto ? 'automático' : b.id.startsWith('imp-') ? 'de outro servidor' : 'manual')),
                el('div', { class: 'sess-meta' },
                  el('span', {}, `${fmtDate(b.createdAt)} (${ago(b.createdAt)})`),
                  el('span', {}, `${c.categories ?? '?'} categorias · ${c.text ?? '?'} texto · ${c.voice ?? '?'} voz · ${c.roles ?? '?'} cargos`),
                  el('span', { class: 'mono' }, b.id))),
              el('div', { class: 'row-actions' },
                el('a', { class: 'btn ghost small', href: `/api/guilds/${S.guildId}/backups/${b.id}/download`, download: '' }, 'Baixar'),
                el('button', { class: 'btn ghost small', type: 'button', disabled: d.restoring, onclick: () => restoreFlow(b) }, 'Restaurar'),
                !d.access.isOwner ? null : el('button', { class: 'btn danger small', type: 'button', onclick: async () => {
                  if (!(await confirmBox({ title: 'Apagar backup?', text: `O backup **${b.name}** (\`${b.id}\`) será apagado para sempre.`, ok: 'Apagar' }))) return;
                  try { await api('DELETE', `/api/guilds/${S.guildId}/backups/${b.id}`); toast('Backup apagado.'); await refresh(); } catch (e) { toast(e.message, 'error'); }
                } }, 'Apagar')));
          }))
        : el('div', { class: 'empty mt-16' }, 'Nenhum backup ainda. Crie o primeiro acima. Sem backup não dá para recriar o servidor depois de um ataque.'),
    ];
  }

  /** Traz um backup de outro servidor para a lista deste. Nada muda no servidor até a pessoa restaurar. */
  function copyFromFlow() {
    const guilds = S.me.guilds.filter((g) => g.id !== S.guildId && g.license?.active && !g.limited);
    const which = el('select', { 'aria-label': 'Backup' });
    const go = el('button', { class: 'btn', type: 'button', disabled: true }, 'Trazer backup');
    const load = async (id) => {
      go.disabled = true; which.replaceChildren(el('option', {}, 'Carregando…'));
      try {
        const { backups } = await api('GET', `/api/guilds/${id}/backups`);
        which.replaceChildren(...(backups.length ? backups.map((b) => el('option', { value: b.id }, `${b.name} · ${fmtDate(b.createdAt)}`)) : [el('option', { value: '' }, 'Nenhum backup')]));
        go.disabled = !backups.length;
      } catch (e) { which.replaceChildren(el('option', { value: '' }, e.message)); }
    };
    const from = el('select', { 'aria-label': 'Servidor de origem', onchange: (e) => load(e.target.value) }, guilds.map((g) => el('option', { value: g.id }, g.name)));
    const no = el('button', { class: 'btn ghost', type: 'button', onclick: () => close() }, 'Cancelar');
    const close = openDialog({ title: 'Copiar de outro servidor', body: [
      el('p', {}, 'O backup entra na lista deste servidor. Nada muda até você clicar em Restaurar e ver a prévia.'),
      el('p', { class: 'hint' }, 'Copia canais, cargos e permissões de cargos. Permissões dadas a pessoas e mensagens não vão.'),
      el('div', { class: 'copy-form' }, from, which)], actions: [no, go] });
    go.addEventListener('click', async () => {
      go.disabled = true;
      try { await api('POST', `/api/guilds/${S.guildId}/backups/import`, { fromGuildId: from.value, backupId: which.value }); close(); toast('Backup trazido. Veja a prévia antes de restaurar.'); await refresh(); }
      catch (e) { toast(e.message, 'error'); go.disabled = false; }
    });
    load(from.value);
  }

  function restoreFlow(b) {
    let removeExtras = false;
    const go = el('button', { class: 'btn', type: 'button', disabled: true }, 'Confirmar restauração');
    const cancel = el('button', { class: 'btn ghost', type: 'button' }, 'Cancelar');
    const body = el('div', {}, el('p', {}, 'Calculando o que vai mudar…'));
    const close = openDialog({ title: 'Restaurar backup', body, actions: [cancel, go], wide: true });
    cancel.onclick = close;

    async function load() {
      go.disabled = true;
      body.replaceChildren(el('p', {}, 'Calculando o que vai mudar…'));
      let p;
      try { p = await api('POST', `/api/guilds/${S.guildId}/backups/${b.id}/plan`, { removeExtras }); }
      catch (e) { body.replaceChildren(el('div', { class: 'form-msg error' }, e.message)); return; }
      const group = (title, names, prefix = '') => el('div', { class: 'plan-group' },
        el('b', {}, `${title} (${names.length})`),
        el('div', {}, names.length ? names.slice(0, 20).map((n) => prefix + n).join(', ') + (names.length > 20 ? ` e mais ${names.length - 20}` : '') : 'nenhum'));
      const extras = [...p.extraChannels.map((n) => `#${n}`), ...p.extraRoles.map((n) => `@${n}`)];
      body.replaceChildren(...[
        el('p', {}, rich(`Backup **${p.backup.name}**, de ${fmtDate(p.backup.createdAt)}. Nada muda até você confirmar.`)),
        group('Cargos a recriar', p.missingRoles, '@'),
        group('Categorias a recriar', p.missingCategories),
        group('Canais a recriar', p.missingChannels, '#'),
        el('div', { class: 'hint' }, 'Também são ajustados: permissões dos cargos e do @everyone, overwrites de cada canal, canais nas categorias certas, ordem dos canais e hierarquia dos cargos (quando possível). Antes de começar, o bot salva um backup do estado atual, para você poder desfazer.'),
        el('label', { class: 'check-row' },
          el('input', { type: 'checkbox', checked: removeExtras, onchange: (e) => { removeExtras = e.target.checked; load(); } }),
          el('span', {}, el('strong', {}, 'Apagar o que não está no backup'), el('small', {}, 'Canais e cargos criados depois do backup, como os de uma raid.'))),
        removeExtras ? el('div', { class: 'form-msg error' }, rich(`**Serão apagados para sempre (${extras.length}):** ${extras.slice(0, 25).join(', ') || 'nada'}${extras.length > 25 ? '…' : ''}`)) : null,
        p.lockdown ? el('div', { class: 'form-msg info' }, 'O bloqueio está ativo e será reaplicado depois da restauração.') : null,
        ...(p.warnings || []).map((w) => el('div', { class: 'form-msg error' }, w)),
      ].filter(Boolean));
      go.disabled = false;
    }

    go.onclick = async () => {
      go.disabled = true;
      try {
        await api('POST', `/api/guilds/${S.guildId}/backups/${b.id}/restore`, { removeExtras });
        close();
        toast('Restauração iniciada. O resumo também vai para o canal de logs.');
        await refresh();
      } catch (e) { toast(e.message, 'error'); go.disabled = false; }
    };
    load();
  }

  // ---------------------------------------------------------------- incidentes
  async function undoIncident(i, b) {
    if (!(await confirmBox({ title: 'Foi engano?', text: 'O VANTIS devolve o que dá: cargos, permissões, castigos, banimentos e o bloqueio. **Mensagens apagadas, canais apagados e expulsões não voltam por aqui.**', ok: 'Desfazer' }))) return;
    b.disabled = true;
    try {
      const r = await api('POST', `/api/guilds/${S.guildId}/undo`, { id: i.id });
      for (const f of r.failed) toast(f, 'error');
      if (r.done.length) toast(r.done.join('. ') + '.');
      await refresh();
    } catch (e) { toast(e.message, 'error'); b.disabled = false; }
  }
  function incidentItem(i) {
    return el('details', { class: `inc ${i.severity}` },
      el('summary', {},
        el('div', { class: 'inc-title' }, i.label, el('span', { class: `sig ${i.severity}` }, SEV[i.severity] || i.severity), i.observed ? el('span', { class: 'sig idle' }, 'Só observado') : null, i.undoneAt ? el('span', { class: 'sig idle' }, 'Desfeito') : null),
        el('div', { class: 'inc-when', title: fmtDate(i.at) }, ago(i.at)),
        el('div', { class: 'inc-sum' }, rich(i.summary))),
      el('div', { class: 'inc-body' },
        i.meaning ? el('div', { class: 'recs' }, el('h4', {}, 'O que isso significa'), el('div', { class: 'muted' }, i.meaning)) : null,
        i.executor ? el('div', {}, el('h4', {}, 'Responsável'), el('div', {}, i.executor)) : null,
        i.details.length ? el('div', {}, el('h4', {}, 'O que foi detectado'), el('ul', {}, i.details.map((x) => el('li', {}, rich(x))))) : null,
        i.actions.length ? el('div', {}, el('h4', {}, i.observed ? 'O que o bot faria' : 'O que o bot fez'), el('ul', {}, i.actions.map((x) => el('li', {}, rich(x))))) : null,
        i.why ? el('div', {}, el('h4', {}, i.observed ? 'Por que avisou' : 'Por que agiu'), el('div', { class: 'muted' }, i.why)) : null,
        i.go || (i.canUndo && S.data.canUndo) ? el('div', { class: 'row-actions' },
          i.canUndo && S.data.canUndo ? el('button', { class: 'btn small', type: 'button', onclick: (e) => undoIncident(i, e.currentTarget) }, 'Foi engano: desfazer') : null,
          i.go ? el('a', { class: 'btn ghost small', href: `#/g/${S.guildId}/${i.go}` }, 'Mudar este ajuste') : null) : null,
        el('div', { class: 'inc-foot' }, `${fmtDate(i.at)} · incidente ${i.id}`)));
  }

  function viewIncidents() {
    const d = S.data;
    const STAFF = ['lockdown', 'unlock', 'backup_restore', 'config_change', 'access_role'];
    const filters = [
      ['all', 'Todos', () => true],
      ['critical', 'Críticos', (i) => i.severity === 'critical'],
      ['attacks', 'Ataques', (i) => !STAFF.includes(i.type) && i.type !== 'spam' && i.type !== 'spam_raid'],
      ['spam', 'Spam', (i) => i.type === 'spam' || i.type === 'spam_raid'],
      ['staff', 'Ações da staff', (i) => STAFF.includes(i.type)],
    ];
    const active = filters.find(([id]) => id === S.filter) || filters[0];
    const list = d.incidents.filter(active[2]);
    return [
      pageHead('Incidentes', 'Tudo o que o bot detectou e fez, do mais recente para o mais antigo. Clique em um incidente para ver os detalhes.',
        el('div', { class: 'audit-filters', role: 'tablist', 'aria-label': 'Filtro' },
          filters.map(([id, label, fn]) => el('button', { class: 'chip', type: 'button', role: 'tab', 'aria-selected': String(S.filter === id), onclick: () => { S.filter = id; renderGuild(); } },
            label, el('span', { class: 'chip-n' }, d.incidents.filter(fn).length))),
          el('button', { class: 'btn ghost small', type: 'button', onclick: openAlertPrefs }, 'Alertas no meu celular'))),
      list.length ? el('div', { class: 'inc-list' }, list.map(incidentItem)) : el('div', { class: 'empty mt-16' }, S.filter === 'all' ? 'Nenhum incidente registrado até agora.' : 'Nenhum incidente neste filtro.'),
    ];
  }

  // ---------------------------------------------------------------- rotas
  async function leaveCheck() {
    if (!Object.keys(S.dirty).length) return true;
    return confirmBox({ title: 'Descartar alterações?', text: 'Você tem alterações **não salvas** na configuração.', ok: 'Descartar' });
  }

  let lastHash = location.hash;
  async function route() {
    if (!S.me) return;
    const mm = location.hash.match(/^#\/g\/(\d+)\/m(?:\/(\w+))?$/); // "m" é um trecho próprio: "#/g/id/modules" é do Security
    if (mm && canSeeMod()) {
      if (Object.keys(S.dirty).length && !(await leaveCheck())) { history.replaceState(null, '', lastHash || '#/'); return; }
      S.dirty = {};
      if (S.modTab === 'config' && Object.keys(S.modDirty).length && (mm[1] !== S.guildId || mm[2] !== S.modSection) && !(await leaveCheck())) { history.replaceState(null, '', lastHash || '#/'); return; }
      lastHash = location.hash;
      window.scrollTo(0, 0);
      S.ownerView = false; S.accountView = false; S.appealsView = false;
      if (S.product !== 'mod') { S.product = 'mod'; localStorage.setItem('vs_product', 'mod'); }
      return openModGuild(mm[1], mm[2] || 'overview');
    }
    S.modDirty = {};
    const m = location.hash.match(/^#\/g\/(\d+)(?:\/(\w+))?(?:\/(\w+))?/);
    if (m?.[3] && m[2] !== 'm') S.flashKey = m[3]; // link do alerta: abre direto no ajuste
    // quem tem só acesso ao Mod não entra na área do Security
    if (m && canSeeMod() && (S.me.guilds || []).some((g) => g.id === m[1] && g.modOnly)) { location.replace(`#/g/${m[1]}/m/functions`); return; }
    if (m && S.product === 'mod') { S.product = 'security'; localStorage.setItem('vs_product', 'security'); }
    const leavingGuild = S.guildId && (!m || m[1] !== S.guildId);
    const leavingConfig = S.tab === 'config' && (!m || m[2] !== 'config');
    if ((leavingGuild || leavingConfig) && Object.keys(S.dirty).length) {
      if (!(await leaveCheck())) { history.replaceState(null, '', lastHash || '#/'); return; }
      S.dirty = {};
    }
    lastHash = location.hash;
    window.scrollTo(0, 0);
    const act = location.hash.match(/^#\/ativar\/([\w-]+)/);
    if (act) {
      sessionStorage.setItem('vs_pending_key', decodeURIComponent(act[1]));
      history.replaceState(null, '', '#/assinatura');
    }
    S.appealsView = false;
    if (location.hash.startsWith('#/recursos')) return openAppeals();
    if (location.hash.startsWith('#/assinatura')) return openAccount();
    if (location.hash.startsWith('#/comandos')) return openCommands();
    S.commandsView = false;
    if ((location.hash.startsWith('#/pagamento') || location.hash.startsWith('#/dono')) && S.me.isOwner) { S.ownerView = true; return openOwner((location.hash.match(/^#\/pagamento\/(\w+)/) || [])[1]); }
    S.ownerView = false; S.accountView = false;
    if (m) return openGuild(m[1], m[2] || 'overview');
    clearTimeout(S.poll);
    S.data = null; S.guildId = null;
    mount(viewPicker());
  }

  async function boot() {
    window.addEventListener('beforeunload', (e) => { if (Object.keys(S.dirty).length) e.preventDefault(); });
    try {
      S.me = await api('GET', '/api/me');
    } catch {
      if (!S.me) mount(viewLanding());
      return;
    }
    window.addEventListener('hashchange', route);
    document.addEventListener('keydown', (e) => {
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || '');
      if ((e.key === 'k' || e.key === 'K') && (e.ctrlKey || e.metaKey)) { e.preventDefault(); openPalette(); }
      else if (e.key === '/' && !typing && !dlg.open) { e.preventDefault(); openPalette(); }
    });
    route();
  }

  boot();
})();
