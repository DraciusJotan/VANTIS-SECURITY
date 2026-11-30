'use strict';

/* ================================================================
   VANTIS · Security — painel do bot
   Mesmo visual e estrutura do site de estudos (vantis-base.css).
   Texto vindo do servidor entra no DOM só via textContent.
   ================================================================ */
(() => {
  const root = document.getElementById('app');
  const S = { me: null, data: null, guildId: null, tab: 'overview', dirty: {}, filter: 'all', poll: null };

  const TABS = [
    ['overview', 'Visão geral'],
    ['config', 'Configuração'],
    ['backups', 'Backups'],
    ['incidents', 'Incidentes'],
  ];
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
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v === false || v == null) continue;
      if (k === 'class') node.className = v;
      else if (k === 'text') node.textContent = v;
      else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
      else node.setAttribute(k, v === true ? '' : v);
    }
    for (const c of kids.flat(Infinity)) {
      if (c == null || c === false) continue;
      node.append(c instanceof Node ? c : document.createTextNode(String(c)));
    }
    return node;
  }

  /** **negrito** e `código` sem innerHTML. */
  function rich(text) {
    const s = String(text || '');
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
  const fmtDate = (ms) => new Date(ms).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });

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
      mount(viewGate());
      throw new Error(data.error || 'Sessão expirada. Entre de novo.');
    }
    if (!res.ok) throw new Error(data.error || `Erro ${res.status}`);
    return data;
  }

  function mount(...nodes) {
    root.replaceChildren(...nodes.flat().filter(Boolean));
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

  /** Hub: navegação principal à esquerda. A área do dono fica separada embaixo. */
  function hub() {
    const where = S.ownerView ? 'pay' : (S.accountView ? 'account' : 'servers');
    const item = (id, href, label, ico) => el('a', {
      class: `hub-item${where === id ? ' active' : ''}`, href, title: label, 'aria-current': where === id ? 'page' : null,
    }, icon(ico), el('span', { class: 'hub-label' }, label));
    const toggle = el('button', { class: 'hub-toggle', type: 'button' });
    const paintToggle = () => {
      const c = hubCompact();
      toggle.replaceChildren(icon(c ? 'right' : 'left'), el('span', { class: 'hub-label' }, 'Só ícones'));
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
      el('nav', { class: 'hub-group', 'aria-label': 'Hub' },
        el('p', { class: 'hub-title hub-label' }, 'Hub'),
        item('servers', '#/', 'Servidores', 'servers'),
        item('store', '/loja', 'Loja', 'store')),
      S.me.isOwner
        ? el('nav', { class: 'hub-group owner', 'aria-label': 'Somente para o dono' },
            el('p', { class: 'hub-title' }, icon('lock', 'ico tiny'), el('span', { class: 'hub-label' }, 'Somente dono')),
            item('pay', '#/pagamento', 'Pagamento', 'pay'))
        : null,
      el('div', { class: 'hub-foot' }, toggle));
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
    document.getElementById('modal-title').textContent = title;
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
    const crit = inGuild && S.data.incidents ? S.data.incidents.filter((i) => i.severity === 'critical' && i.at > Date.now() - 86_400_000).length : 0;
    let left;
    if (inGuild && !S.data.locked) {
      left = el('nav', { class: 'topnav', 'aria-label': 'Seções do servidor' },
        TABS.map(([id, label]) => el('a', {
          href: `#/g/${S.guildId}/${id}`, class: S.tab === id ? 'active' : '', 'aria-current': S.tab === id ? 'page' : null,
        }, label, id === 'incidents' && crit ? el('span', { class: 'badge danger', 'aria-label': `${crit} críticos em 24h` }, crit) : null)));
    } else {
      const title = inGuild ? S.data.guild.name : S.ownerView ? 'Pagamento · somente dono' : S.accountView ? 'Assinatura' : 'Servidores';
      left = el('p', { class: 'top-title' }, title);
    }
    return el('header', { class: 'topbar' }, left, profileMenu());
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
        el('div', {}, el('b', {}, name), el('small', {}, `@${u.username}`), el('span', { class: 'role-tag' }, S.me.isOwner ? 'Dono do bot' : 'Administrador'))),
      el('a', { role: 'menuitem', href: '#/assinatura' }, 'Assinatura'),
      el('a', { role: 'menuitem', href: '#/' }, 'Trocar de servidor'),
      el('a', { role: 'menuitem', href: S.me.inviteUrl, target: '_blank', rel: 'noopener' }, 'Adicionar o bot a outro servidor'),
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

  const loading = (text) => el('main', { class: 'page' }, el('div', { class: 'loading' }, el('div', {}, el('div', { class: 'spinner' }), el('p', {}, text))));

  // ---------------------------------------------------------------- entrada
  function viewGate() {
    const params = new URLSearchParams(location.search);
    const erro = params.get('erro');
    if (erro) history.replaceState(null, '', '/');
    const errText = {
      cancelado: 'O login foi cancelado no Discord.',
      estado: 'O login expirou ou foi aberto em outra aba. Tente de novo.',
      oauth: 'O Discord recusou o login. Confira o Client Secret e o Redirect no Developer Portal.',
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
    return el('main', { class: 'gate' },
      networkBackdrop(),
      el('div', { class: 'gate-inner' },
        el('div', { class: 'gate-brand' }, LOGO(), el('span', {}, 'VANTIS')),
        el('p', { class: 'tagline' }, 'security · painel de proteção'),
        el('div', { class: 'gate-card' },
          el('h2', {}, 'Entrar no painel'),
          el('p', { class: 'sub' }, 'Use sua conta do Discord. Você verá só os servidores em que é ', el('strong', {}, 'administrador'), '.'),
          errText ? el('div', { class: 'form-msg error', role: 'alert' }, errText) : null,
          el('a', { class: 'btn block', href: '/login' }, discordIco(), 'Entrar com Discord'),
          el('p', { class: 'privacy-hint' }, 'O painel recebe apenas seu nome e avatar do Discord. Nenhuma mensagem sua é lida.'))));
  }

  async function logout() {
    await fetch('/logout', { method: 'POST' }).catch(() => {});
    S.me = null; S.data = null; S.guildId = null;
    location.hash = '';
    mount(viewGate());
  }

  // ---------------------------------------------------------------- servidores
  function viewPicker() {
    const { guilds, inviteUrl } = S.me;
    const first = (S.me.user.globalName || S.me.user.username).split(' ')[0];
    const cards = guilds.map((g) =>
      el('button', { class: 'practice-card', type: 'button', onclick: () => (location.hash = `#/g/${g.id}/overview`) },
        el('div', { class: 'card-top' }, guildIco(g),
          el('div', {}, el('h2', {}, g.name), el('p', {}, `${g.memberCount ?? '?'} membros`))),
        el('p', {}, g.lockdown ? el('span', { class: 'sig alert' }, 'Modo de emergência ativo') : null, ' ', licenseBadge(g.license)),
        el('span', { class: 'go' }, 'Abrir painel')));
    cards.push(el('a', { class: 'practice-card add', href: inviteUrl, target: '_blank', rel: 'noopener' },
      el('h2', {}, '+ Adicionar a outro servidor'),
      el('p', {}, 'Convide o bot para mais um servidor. Ele aparece aqui assim que entrar.'),
      el('span', { class: 'go' }, 'Abrir convite')));
    return shell(topbar(), el('main', { class: 'page', id: 'main' },
      el('div', { class: 'page-head' },
        el('h1', {}, `Olá, ${first}`),
        el('p', {}, guilds.length ? 'Escolha o servidor que você quer proteger ou configurar.' : 'O bot ainda não está em nenhum servidor em que você é administrador.')),
      el('div', { class: 'practice-grid' }, cards)), footer());
  }

  // ---------------------------------------------------------------- servidor
  async function openGuild(id, tab) {
    S.tab = TABS.some(([t]) => t === tab) ? tab : (['geral', 'entradas', 'protecao', 'spam', 'backup', 'trusted'].includes(tab) ? 'config' : 'overview');
    if (S.guildId !== id || !S.data) {
      S.dirty = {};
      mount(loading('Carregando servidor…'));
      try {
        S.data = await api('GET', `/api/guilds/${id}`);
        S.guildId = id;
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
    const view = S.data.locked ? viewLocked : { overview: viewOverview, config: viewConfig, backups: viewBackups, incidents: viewIncidents }[S.tab];
    mount(shell(topbar(), el('main', { class: S.tab === 'overview' && !S.data.locked ? 'page home' : 'page', id: 'main' }, view()), footer(), saveBar()));
  }

  function pageHead(title, text, extra) {
    return el('div', { class: 'page-head' },
      el('h1', {}, title), text ? el('p', {}, text) : null, extra ? el('div', { class: 'head-extra' }, extra) : null);
  }

  // ---------------------------------------------------------------- visão geral
  function setupChecklist(d) {
    // [ok, o que falta fazer]
    return [
      [d.config.enabled, 'Ligar a proteção (Configuração → Geral)'],
      [Boolean(d.config.logChannelId), 'Escolher um canal para os alertas (Configuração → Geral)'],
      [Boolean(d.config.alertRoleId), 'Escolher um cargo para ser marcado nos alertas, como @Staff (Configuração → Geral)'],
      [d.backups.length > 0, 'Criar o primeiro backup (aba Backups)'],
      [d.health.length === 0, 'BOT_HEALTH'],
      [d.config.backupIntervalHours > 0, 'Ligar o backup automático (Configuração → Backup)'],
    ];
  }

  function ring(done, total) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('class', 'ring'); svg.setAttribute('viewBox', '0 0 120 120'); svg.setAttribute('aria-hidden', 'true');
    const C = 2 * Math.PI * 52;
    const mk = (tag, attrs, text) => { const n = document.createElementNS(ns, tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v); if (text) n.textContent = text; return n; };
    svg.append(
      mk('circle', { class: 'ring-track', cx: 60, cy: 60, r: 52 }),
      mk('circle', { class: 'ring-fill', cx: 60, cy: 60, r: 52, 'stroke-dasharray': C.toFixed(1), 'stroke-dashoffset': (C * (1 - done / total)).toFixed(1) }),
      mk('text', { class: 'ring-pct', x: 60, y: 66 }, `${Math.round((done / total) * 100)}%`),
      mk('text', { class: 'ring-sub', x: 60, y: 84 }, 'pronto'));
    return svg;
  }

  function viewOverview() {
    const d = S.data;
    const day = Date.now() - 86_400_000;
    const inc24 = d.incidents.filter((i) => i.at >= day);
    const crit = inc24.filter((i) => i.severity === 'critical').length;
    const checks = setupChecklist(d);
    const done = checks.filter(([ok]) => ok).length;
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
    } else {
      state = 'state-ok';
      word = 'Protegido';
      line = 'Entradas, canais, cargos, permissões e mensagens monitorados em tempo real.';
      meta = inc24.length ? `${inc24.length} incidente(s) nas últimas 24h, ${crit ? `${crit} crítico(s)` : 'nenhum crítico'}.` : 'Nenhum incidente nas últimas 24h.';
      actions = [el('button', { class: 'btn ghost', type: 'button', onclick: lockdownDialog }, 'Ativar modo de emergência')];
    }

    const hero = el('section', { class: `hero ${state}${l ? ' alert' : ''}` },
      networkBackdrop(),
      el('div', { class: 'hero-grad', 'aria-hidden': 'true' }),
      el('div', { class: 'hero-inner' },
        el('div', { class: 'hero-copy' },
          el('p', { class: 'hero-guild' }, guildIco(d.guild), el('span', {}, d.guild.name)),
          el('h1', { class: 'hero-title' }, el('span', { class: 'state-dot', 'aria-hidden': 'true' }), word),
          el('p', { class: 'hero-lead' },
            el('span', { class: 'hero-next' }, line),
            el('span', { class: 'hero-meta' }, meta)),
          el('div', { class: 'hero-actions' }, actions)),
        el('div', { class: 'hero-ring' }, ring(done, checks.length), el('p', { class: 'hero-ring-sub' }, `${done} de ${checks.length} itens configurados`))));

    const stats = el('div', { class: 'stats' },
      el('div', { class: 'stat' }, el('b', {}, d.backups.length), el('span', {}, d.backups[0] ? `backups · último ${ago(d.backups[0].createdAt)}` : 'backups · nenhum ainda')),
      el('div', { class: `stat${crit ? ' alert' : ''}` }, el('b', {}, inc24.length), el('span', {}, crit ? `incidentes em 24h · ${crit} crítico(s)` : 'incidentes em 24h')),
      el('div', { class: 'stat' }, el('b', {}, d.trusted.length), el('span', {}, 'usuários confiáveis')),
      el('div', { class: 'stat' }, el('b', {}, d.guild.memberCount ?? '—'), el('span', {}, 'membros no servidor')));

    const pending = checks.filter(([ok]) => !ok);
    const signal = pending.length
      ? el('div', { class: `signal-card ${d.health.length ? 'alert' : 'attention'}` },
          el('h2', {}, 'Falta pouco para a proteção ficar completa'),
          el('p', {}, 'Faça o que está abaixo para o bot conseguir agir em qualquer ataque.'),
          el('ul', {},
            d.health.map((x) => el('li', { class: 'alert' }, x)),
            pending.filter(([, label]) => label !== 'BOT_HEALTH').map(([, label]) => el('li', {}, label))),
          el('div', { class: 'signal-facts' },
            el('a', { href: `#/g/${d.guild.id}/config` }, 'Abrir configuração'),
            !d.backups.length ? el('a', { href: `#/g/${d.guild.id}/backups` }, 'Criar backup') : null))
      : el('div', { class: 'signal-card' },
          el('h2', {}, 'Tudo configurado'),
          el('p', {}, 'Canal de alertas, backups e permissões estão em ordem. O bot está pronto para agir sozinho.'));

    const recent = d.incidents.slice(0, 3);
    return [hero, stats, el('div', { class: 'section' }, signal),
      el('div', { class: 'section' },
        el('div', { class: 'section-head' },
          el('div', {}, el('h2', {}, 'Últimos incidentes'), el('p', {}, 'O que o bot detectou e fez mais recentemente.')),
          el('a', { class: 'btn ghost small', href: `#/g/${d.guild.id}/incidents` }, 'Ver todos')),
        recent.length ? el('div', { class: 'inc-list' }, recent.map(incidentItem)) : el('div', { class: 'empty' }, 'Nenhum incidente registrado até agora.'))];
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
  const fmtDay = (ms) => new Date(ms).toLocaleString('pt-BR', { dateStyle: 'long', timeStyle: 'short' });

  function licenseBadge(lic) {
    if (lic.owner) return el('span', { class: 'sig ok' }, 'Servidor do dono');
    if (lic.active) return el('span', { class: 'sig ok' }, `${lic.label} · até ${new Date(lic.expiresAt).toLocaleDateString('pt-BR')}`);
    return el('span', { class: 'sig alert' }, lic.expiresAt ? 'Assinatura expirada' : 'Sem assinatura');
  }

  /** Servidor sem proteção: o que falta e o atalho para resolver. */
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
    S.data = null; S.guildId = null; S.ownerView = false; S.accountView = true;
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
    const acc = S.me.account || {};
    const sales = S.me.sales || {};
    const used = (acc.servers || []).length;
    const slotsLine = `${used} de ${acc.slots} vagas em uso`;

    let statusCard;
    if (acc.owner) {
      statusCard = el('div', { class: 'signal-card' }, el('h2', {}, 'Você é dono do bot'), el('p', {}, 'Seus servidores funcionam sem assinatura.'));
    } else if (acc.active) {
      statusCard = el('div', { class: 'signal-card' },
        el('h2', {}, `Assinatura ativa · ${acc.label}`),
        el('p', {}, `Válida até ${fmtDay(acc.expiresAt)} (${daysLeft(acc.expiresAt)} dia(s) restantes). Protege até ${acc.slots} servidores em que você é dono ou administrador: ${slotsLine}.`),
        el('div', { class: 'signal-facts' },
          el('a', { class: 'btn ghost small', href: '/loja' }, 'Renovar na Loja'),
          el('button', { class: 'btn danger small', type: 'button', onclick: cancelPlan }, 'Cancelar plano')));
    } else {
      statusCard = el('div', { class: 'signal-card alert' },
        el('h2', {}, acc.expiresAt ? 'Assinatura expirada' : 'Você ainda não tem assinatura'),
        el('p', {}, 'Com a assinatura, o VANTIS protege até 3 servidores em que você é dono ou administrador. Compre na Loja ou ative uma key abaixo.'),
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
                  el('a', { class: 'btn ghost small', href: `#/g/${g.id}/overview` }, 'Abrir'),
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
        toast('Key ativada na sua conta. Seus servidores já entram sozinhos nas vagas.');
        renderAccount();
      } catch (err) { toast(err.message, 'error'); btn.disabled = false; btn.textContent = 'Ativar key'; }
    } }, input, btn);
    const redeemCard = acc.owner ? null : el('section', { class: 'set-card' },
      el('div', { class: 'set-desc' }, el('h2', {}, acc.keyCode ? 'Renovar com uma key' : 'Ativar key'), el('p', {}, acc.keyCode
        ? 'Recebeu uma key de renovação ou de servidor adicional? Cole aqui: o tempo soma na sua key, você continua com uma só.'
        : 'Cole a key que você recebeu (VNTS-XXXX-XXXX-XXXX). Ela vira a key da sua conta e seus servidores entram sozinhos nas vagas.')),
      el('div', { class: 'set-body wide' }, redeem,
        el('p', { class: 'hint' }, 'Ao ativar uma key você concorda com os ', el('a', { href: '/termos', target: '_blank', rel: 'noopener' }, 'Termos de uso'), '.')));

    const freeAvailable = sales.freeKeyEnabled && Date.now() >= (sales.freeKeyAvailableAt || 0);
    const freeCard = sales.freeKeyEnabled && !acc.owner && !(acc.active && acc.plan !== 'free')
      ? el('section', { class: 'set-card' },
          el('div', { class: 'set-desc' }, el('h2', {}, 'Key grátis de 24h'), el('p', {}, 'Passe por um link rápido com anúncio e receba uma key pessoal válida por 24h. Uma por conta a cada 24h.')),
          el('div', { class: 'set-body wide' },
            freeAvailable
              ? el('button', { class: 'btn', type: 'button', onclick: async (e) => {
                  e.currentTarget.disabled = true;
                  try { const r = await api('POST', '/api/freekey/start'); location.href = r.url; }
                  catch (err) { toast(err.message, 'error'); e.currentTarget.disabled = false; }
                } }, 'Pegar key grátis')
              : el('p', { class: 'hint' }, `Você já pegou uma key grátis. A próxima fica disponível em ${fmtDay(sales.freeKeyAvailableAt)}.`)))
      : null;

    const history = (acc.history || []).length
      ? el('section', { class: 'set-card' },
          el('div', { class: 'set-desc' }, el('h2', {}, 'Histórico'), el('p', {}, 'Ativações e alterações da sua assinatura.')),
          el('div', { class: 'set-body wide' },
            el('ul', { class: 'trust-list' }, acc.history.map((h) =>
              el('li', {}, el('div', { class: 'grow' },
                el('b', {}, h.plan === 'cancel' ? 'Assinatura encerrada' : `${PLAN_LABEL[h.plan] || h.plan} · +${h.days} dia(s)`),
                el('small', {}, fmtDay(h.at))))))))
      : null;

    return [
      pageHead('Assinatura', 'A assinatura é da sua conta e protege até 3 servidores em que você é dono ou administrador. Servidores a mais entram como adicionais.'),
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
      const r = await api('POST', '/api/account/release', { guildId });
      S.me.account = r.account;
      toast('Vaga liberada.');
      renderAccount();
    } catch (e) { toast(e.message, 'error'); }
  }

  async function cancelPlan() {
    const acc = S.me.account;
    const ok = await confirmBox({
      title: 'Cancelar a assinatura da sua conta?',
      text: `O plano **${acc.label}** termina **agora**, mesmo com tempo restante (até ${fmtDay(acc.expiresAt)}). A proteção para na hora em **todos os servidores** da sua conta e o tempo que sobrou é perdido. Para voltar, é preciso uma nova key.`,
      ok: 'Cancelar plano',
    });
    if (!ok) return;
    try {
      const r = await api('POST', '/api/account/cancel');
      S.me.account = r.account;
      toast('Assinatura cancelada.');
      renderAccount();
    } catch (e) { toast(e.message, 'error'); }
  }

  const daysLeft = (ms) => Math.max(1, Math.ceil((ms - Date.now()) / 86_400_000));

  const PLAN_LABEL = { free: 'Grátis (24h)', monthly: 'Mensal', semiannual: 'Semestral', annual: 'Anual', custom: 'Personalizado', extra: 'Servidor adicional' };

  // ---------------------------------------------------------------- aba Pagamento
  async function openOwner() {
    S.data = null; S.guildId = null; S.accountView = false;
    mount(loading('Carregando pagamento…'));
    try {
      S.owner = await api('GET', '/api/owner');
    } catch (e) {
      toast(e.message, 'error');
      location.hash = '#/';
      return;
    }
    mount(viewOwner());
  }

  function viewOwner() {
    const o = S.owner;
    const plan = el('select', { id: 'k-plan' }, [['monthly', 'Mensal (30 dias)'], ['semiannual', 'Semestral (180 dias)'], ['annual', 'Anual (365 dias)'], ['custom', 'Plano personalizado'], ['extra', 'Servidor adicional']].map(([v, t]) => el('option', { value: v }, t)));
    const days = el('input', { id: 'k-days', type: 'number', min: '1', max: '3650', value: '7', 'aria-label': 'Dias (só no plano personalizado)', title: 'Dias (só no plano personalizado)', disabled: true });
    plan.addEventListener('change', () => {
      days.disabled = plan.value !== 'custom' && plan.value !== 'extra';
      if (plan.value === 'extra' && !days.value) days.value = '30';
    });
    const qty = el('input', { id: 'k-qty', type: 'number', min: '1', max: '100', value: '1', 'aria-label': 'Quantidade' });
    const note = el('input', { id: 'k-note', maxlength: '100', placeholder: 'Anotação (ex.: comprador, Pix)', 'aria-label': 'Anotação' });
    const out = el('div', {});
    const gen = el('form', { class: 'owner-gen', onsubmit: async (e) => {
      e.preventDefault();
      try {
        const r = await api('POST', '/api/owner/keys', { plan: plan.value, days: Number(days.value), quantity: Number(qty.value), note: note.value });
        out.replaceChildren(el('div', { class: 'key-box' }, r.keys.map((k) => k.code).join('\n')), el('p', { class: 'hint' }, 'Copie e envie ao comprador. A key ativa na conta de quem usar (até 3 servidores).'));
        S.owner = await api('GET', '/api/owner');
        document.getElementById('owner-keys').replaceWith(keysTable());
      } catch (err) { toast(err.message, 'error'); }
    } }, plan, days, qty, note, el('button', { class: 'btn', type: 'submit' }, 'Gerar'));

    const s = o.settings;
    const fFree = el('input', { type: 'checkbox', checked: s.freeKeyEnabled });
    const fMin = el('input', { id: 's-min', type: 'number', min: '0', max: '600', value: s.freeKeyMinSeconds });
    const pM = el('input', { id: 's-pm', value: s.prices.monthly });
    const pS = el('input', { id: 's-ps', value: s.prices.semiannual });
    const pA = el('input', { id: 's-pa', value: s.prices.annual });
    const xM = el('input', { id: 's-xm', value: s.extraPrices?.monthly || '' });
    const xS = el('input', { id: 's-xs', value: s.extraPrices?.semiannual || '' });
    const xA = el('input', { id: 's-xa', value: s.extraPrices?.annual || '' });
    const buy = el('textarea', { id: 's-buy', maxlength: '500', rows: '3' }, s.buyInfo);
    const buyUrl = el('input', { id: 's-buyurl', value: s.buyDiscordUrl || '', placeholder: 'https://discord.gg/seu-convite' });
    const settingsForm = el('form', { onsubmit: async (e) => {
      e.preventDefault();
      try {
        await api('PATCH', '/api/owner/settings', { freeKeyEnabled: fFree.checked, freeKeyMinSeconds: Number(fMin.value), prices: { monthly: pM.value, semiannual: pS.value, annual: pA.value }, extraPrices: { monthly: xM.value, semiannual: xS.value, annual: xA.value }, buyInfo: buy.value, buyDiscordUrl: buyUrl.value });
        toast('Configurações de venda salvas.');
      } catch (err) { toast(err.message, 'error'); }
    } },
      el('label', { class: 'check-row' }, fFree, el('span', {}, el('strong', {}, 'Key grátis de 24h ativada'), el('small', {}, 'Mostra o botão "Pegar key grátis" no painel dos clientes.'))),
      el('label', { for: 's-min' }, 'Tempo mínimo no anúncio (segundos)'), fMin,
      el('label', { for: 's-pm' }, 'Preço mensal'), pM,
      el('label', { for: 's-ps' }, 'Preço semestral'), pS,
      el('label', { for: 's-pa' }, 'Preço anual'), pA,
      el('label', { for: 's-xm' }, 'Servidor adicional: 30 dias'), xM,
      el('label', { for: 's-xs' }, 'Servidor adicional: 180 dias'), xS,
      el('label', { for: 's-xa' }, 'Servidor adicional: 365 dias'), xA,
      el('div', { class: 'hint' }, 'Cada plano protege 3 servidores. O servidor adicional libera mais uma vaga pelo período comprado.'),
      el('label', { for: 's-buyurl' }, 'Convite do servidor de vendas (botão "Comprar pelo Discord")'), buyUrl,
      el('div', { class: 'hint' }, 'Use um convite que não expira (Configurações do convite → Expira em: Nunca).'),
      el('label', { for: 's-buy' }, 'Como comprar (aparece para os clientes)'), buy,
      el('div', { class: 'form-actions' }, el('button', { class: 'btn', type: 'submit' }, 'Salvar')));

    const guildRows = el('ul', { class: 'sess-list' }, o.guilds.map((g) => {
      const daysIn = el('input', { type: 'number', min: '1', max: '3650', value: '30', 'aria-label': 'Dias', class: 'days-in' });
      return el('li', { class: 'sess' },
        guildIco(g),
        el('div', {},
          el('div', { class: 'sess-top' }, el('strong', {}, g.name), licenseBadge(g.license)),
          el('div', { class: 'sess-meta' }, el('span', {}, `${g.memberCount} membros`), el('span', { class: 'mono' }, g.id))),
        el('div', { class: 'row-actions' }, daysIn,
          el('button', { class: 'btn ghost small', type: 'button', onclick: async () => {
            try { await api('POST', `/api/owner/guilds/${g.id}/grant`, { days: Number(daysIn.value) }); toast(`+${daysIn.value} dia(s) para ${g.name}.`); await openOwner(); } catch (e) { toast(e.message, 'error'); }
          } }, 'Dar dias'),
          g.license.active && !g.license.owner ? el('button', { class: 'btn danger small', type: 'button', onclick: async () => {
            if (!(await confirmBox({ title: 'Encerrar assinatura?', text: `A proteção de **${g.name}** para agora.`, ok: 'Encerrar' }))) return;
            try { await api('POST', `/api/owner/guilds/${g.id}/cancel`); toast('Assinatura encerrada.'); await openOwner(); } catch (e) { toast(e.message, 'error'); }
          } }, 'Encerrar') : null));
    }));

    return shell(topbar(), el('main', { class: 'page', id: 'main' },
      pageHead('Pagamento', 'Gere keys para vender, acompanhe as assinaturas dos servidores e configure preços, venda e key grátis.'),
      el('section', { class: 'set-card' }, el('div', { class: 'set-desc' }, el('h2', {}, 'Gerar keys'), el('p', {}, 'Escolha o plano e a quantidade. "Plano personalizado" e "Servidor adicional" usam o campo de dias.')), el('div', { class: 'set-body wide' }, gen, out)),
      el('section', { class: 'set-card' }, el('div', { class: 'set-desc' }, el('h2', {}, 'Keys'), el('p', {}, 'Todas as keys geradas. Keys não usadas podem ser canceladas.')), el('div', { class: 'set-body wide' }, keysTable())),
      el('section', { class: 'set-card' }, el('div', { class: 'set-desc' }, el('h2', {}, 'Assinantes'), el('p', {}, 'Contas com assinatura. Cada uma cobre os servidores em que a pessoa é dona ou administradora.')), el('div', { class: 'set-body wide' }, subscribersList())),
      el('section', { class: 'set-card' }, el('div', { class: 'set-desc' }, el('h2', {}, 'Vendas da loja'), el('p', {}, o.storeEnabled ? 'Pedidos feitos na loja (Mercado Pago).' : 'A loja ainda não tem o Mercado Pago configurado (MP_ACCESS_TOKEN no Render).')), el('div', { class: 'set-body wide' }, ordersTable())),
      el('section', { class: 'set-card' }, el('div', { class: 'set-desc' }, el('h2', {}, 'Servidores'), el('p', {}, 'Todos os servidores em que o bot está, com a situação da assinatura.')), el('div', { class: 'set-body wide' }, guildRows)),
      el('section', { class: 'set-card' }, el('div', { class: 'set-desc' }, el('h2', {}, 'Venda e key grátis'), el('p', {}, 'Preços, convite do servidor de vendas e a key grátis de 24h, como os clientes veem.')), el('div', { class: 'set-body wide' }, settingsForm))),
      footer());
  }

  function subscribersList() {
    const subs = S.owner.subscribers || [];
    if (!subs.length) return el('div', { class: 'empty' }, 'Nenhuma conta assinante ainda.');
    return el('ul', { class: 'sess-list' }, subs.map((sub) => {
      const daysIn = el('input', { type: 'number', min: '1', max: '3650', value: '30', 'aria-label': 'Dias', class: 'days-in' });
      return el('li', { class: 'sess' },
        el('span', { class: 'guild-ico', 'aria-hidden': 'true' }, (sub.username || '?').slice(0, 2).toUpperCase()),
        el('div', {},
          el('div', { class: 'sess-top' }, el('strong', {}, sub.username ? `@${sub.username}` : sub.userId),
            el('span', { class: `sig ${sub.active ? 'ok' : 'alert'}` }, sub.active ? `${sub.label} · até ${new Date(sub.expiresAt).toLocaleDateString('pt-BR')}` : 'Expirada'),
            sub.active ? el('span', { class: 'pill-s idle' }, `${sub.used} de ${sub.slots} vagas`) : null),
          el('div', { class: 'sess-meta' }, el('span', { class: 'mono' }, sub.userId))),
        el('div', { class: 'row-actions' }, daysIn,
          el('button', { class: 'btn ghost small', type: 'button', onclick: async () => {
            try { await api('POST', `/api/owner/users/${sub.userId}/grant`, { days: Number(daysIn.value) }); toast(`+${daysIn.value} dia(s) para a conta.`); await openOwner(); } catch (e) { toast(e.message, 'error'); }
          } }, 'Dar dias'),
          sub.active ? el('button', { class: 'btn danger small', type: 'button', onclick: async () => {
            if (!(await confirmBox({ title: 'Encerrar assinatura da conta?', text: 'A proteção para em **todos os servidores** dessa conta.', ok: 'Encerrar' }))) return;
            try { await api('POST', `/api/owner/users/${sub.userId}/cancel`); toast('Assinatura encerrada.'); await openOwner(); } catch (e) { toast(e.message, 'error'); }
          } }, 'Encerrar') : null));
    }));
  }

  function ordersTable() {
    const list = S.owner.orders || [];
    if (!list.length) return el('div', { class: 'empty' }, 'Nenhuma venda ainda.');
    const st = { approved: 'pago', pending: 'aguardando', failed: 'recusado', review: 'revisar valor' };
    return el('div', { class: 'table-wrap' }, el('table', {},
      el('thead', {}, el('tr', {}, ['Data', 'Cliente', 'Plano', 'Valor', 'Situação', 'Key'].map((t) => el('th', {}, t)))),
      el('tbody', {}, list.map((o) => el('tr', {},
        el('td', {}, new Date(o.createdAt).toLocaleString('pt-BR')),
        el('td', {}, o.username ? `@${o.username}` : ''),
        el('td', {}, o.planName),
        el('td', {}, `R$ ${Number(o.amount).toFixed(2).replace('.', ',')}`),
        el('td', {}, el('span', { class: `sig ${o.status === 'approved' ? 'ok' : o.status === 'pending' ? 'attention' : 'alert'}` }, st[o.status] || o.status)),
        el('td', { class: 'mono' }, o.keyCode || '—'))))));
  }

  function keysTable() {
    const keys = S.owner.keys;
    const statusOf = (k) => (k.revoked ? 'cancelada' : k.redeemedAt ? `usada em ${k.redeemedGuildName || k.redeemedGuild}` : 'disponível');
    return el('div', { class: 'table-wrap', id: 'owner-keys' },
      keys.length
        ? el('table', {},
            el('thead', {}, el('tr', {}, ['Key', 'Plano', 'Situação', 'Criada', 'Anotação', ''].map((t) => el('th', {}, t)))),
            el('tbody', {}, keys.map((k) => el('tr', {},
              el('td', { class: 'mono' }, k.code),
              el('td', {}, `${PLAN_LABEL[k.plan] || k.plan} · ${k.days}d`),
              el('td', {}, statusOf(k)),
              el('td', {}, new Date(k.createdAt).toLocaleDateString('pt-BR')),
              el('td', {}, k.note || ''),
              el('td', {}, !k.redeemedAt && !k.revoked ? el('button', { class: 'btn danger small', type: 'button', onclick: async () => {
                try { await api('DELETE', `/api/owner/keys/${encodeURIComponent(k.code)}`); toast('Key cancelada.'); await openOwner(); } catch (e) { toast(e.message, 'error'); }
              } }, 'Cancelar') : null)))))
        : el('div', { class: 'empty' }, 'Nenhuma key gerada ainda.'));
  }

  // ---------------------------------------------------------------- configuração
  function unitFor(key) {
    if (/Sec$/.test(key)) return 's';
    if (/Min$/.test(key)) return 'min';
    if (/Hours$/.test(key)) return 'h';
    if (/Days$/.test(key)) return 'dias';
    return '';
  }
  const valueOf = (key) => (key in S.dirty ? S.dirty[key] : S.data.config[key]);

  function setDirty(key, value) {
    if (value === S.data.config[key]) delete S.dirty[key];
    else S.dirty[key] = value;
    document.querySelectorAll(`[data-key="${key}"]`).forEach((r) => r.classList.toggle('dirty', key in S.dirty));
    document.getElementById('savebar').replaceWith(saveBar());
  }

  function control(spec) {
    const d = S.data;
    const v = valueOf(spec.key);
    const id = `cfg-${spec.key}`;
    if (spec.type === 'bool') {
      return el('label', { class: 'toggle' },
        el('input', { type: 'checkbox', id, checked: Boolean(v), onchange: (e) => setDirty(spec.key, e.target.checked) }), el('span', {}));
    }
    if (spec.type === 'int') {
      return [el('input', { type: 'number', id, min: spec.min, max: spec.max, step: '1', value: v,
        oninput: (e) => { const n = Number(e.target.value); if (Number.isInteger(n) && n >= spec.min && n <= spec.max) setDirty(spec.key, n); } }),
      el('span', { class: 'unit' }, unitFor(spec.key))];
    }
    const select = (opts) => el('select', { id, onchange: (e) => setDirty(spec.key, e.target.value || null) }, opts);
    if (spec.type === 'choice') return select(spec.choices.map((c) => el('option', { value: c.value, selected: c.value === v }, c.name)));
    if (spec.type === 'channel') return select([el('option', { value: '' }, 'Nenhum (DM ao dono)'), ...d.channels.map((c) => el('option', { value: c.id, selected: c.id === v }, `#${c.name}${c.parent ? ` · ${c.parent}` : ''}`))]);
    if (spec.type === 'role') return select([el('option', { value: '' }, 'Nenhum'), ...d.roles.map((r) => el('option', { value: r.id, selected: r.id === v }, `@${r.name}`))]);
    return el('span', {}, String(v));
  }

  function viewConfig() {
    const d = S.data;
    const cards = Object.entries(d.spec).map(([id, group]) =>
      el('section', { class: 'set-card', id: `grp-${id}` },
        el('div', { class: 'set-desc' }, el('h2', {}, group.title), el('p', {}, GROUP_INTRO[id] || group.description)),
        el('div', { class: 'set-body wide' },
          group.options.map((spec) =>
            el('div', { class: `cfg-row${spec.key in S.dirty ? ' dirty' : ''}`, 'data-key': spec.key },
              el('div', {}, el('label', { for: `cfg-${spec.key}`, class: 'cfg-label' }, spec.label), el('div', { class: 'hint' }, spec.help)),
              el('div', { class: 'cfg-ctl' }, control(spec)))))));
    return [pageHead('Configuração', 'Ajuste como o bot detecta e responde a ataques. As mudanças valem na hora em que você salva.'),
      cards, trustedCard()];
  }

  function trustedCard() {
    const d = S.data;
    const input = el('input', { id: 'trust-id', inputmode: 'numeric', placeholder: 'ID do usuário ou bot', 'aria-label': 'ID do usuário ou bot' });
    return el('section', { class: 'set-card', id: 'grp-trusted' },
      el('div', { class: 'set-desc' }, el('h2', {}, 'Confiáveis'),
        el('p', {}, 'Ignorados pelo anti-raid: podem mexer em canais, cargos e permissões sem disparar alarmes. Use só para admins e bots de confiança. O dono é sempre confiável.')),
      el('div', { class: 'set-body wide' },
        el('form', { class: 'trusted-form', onsubmit: async (e) => {
          e.preventDefault();
          try { await api('POST', `/api/guilds/${S.guildId}/trusted`, { userId: input.value.trim() }); toast('Adicionado aos confiáveis.'); await refresh(); }
          catch (err) { toast(err.message, 'error'); }
        } }, input, el('button', { class: 'btn', type: 'submit' }, 'Adicionar')),
        el('div', { class: 'hint' }, 'Para copiar um ID: Discord → Configurações → Avançado → Modo desenvolvedor. Depois clique com o botão direito na pessoa → Copiar ID do usuário.'),
        d.trusted.length
          ? el('ul', { class: 'trust-list' }, d.trusted.map((u) =>
              el('li', {},
                u.avatarUrl ? el('img', { class: 'avatar', src: u.avatarUrl, alt: '' }) : el('span', { class: 'avatar' }, '?'),
                el('div', { class: 'grow' }, el('b', {}, u.globalName || u.username || 'Usuário desconhecido', u.bot ? ' · bot' : ''), el('small', {}, u.username ? `@${u.username} · ${u.id}` : u.id)),
                el('button', { class: 'btn danger small', type: 'button', onclick: async () => {
                  try { await api('DELETE', `/api/guilds/${S.guildId}/trusted/${u.id}`); toast('Removido dos confiáveis.'); await refresh(); }
                  catch (e) { toast(e.message, 'error'); }
                } }, 'Remover'))))
          : el('p', { class: 'hint mt-16' }, 'Ninguém na lista ainda.')));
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
      d.backups.length
        ? el('ul', { class: 'sess-list' }, d.backups.map((b) => {
            const c = b.counts || {};
            return el('li', { class: `sess${b.auto ? '' : ' is-current'}` },
              boxIcon(),
              el('div', {},
                el('div', { class: 'sess-top' }, el('strong', {}, b.name),
                  b.id === d.recommendedBackupId ? el('span', { class: 'pill-s active' }, '⭐ recomendado') : null,
                  b.safety ? el('span', { class: 'pill-s idle' }, 'antes de restaurar') : d.lastAttackAt && b.createdAt > d.lastAttackAt ? el('span', { class: 'sig attention' }, 'depois do ataque') : null,
                  el('span', { class: `pill-s ${b.auto ? 'idle' : 'current'}` }, b.auto ? 'automático' : 'manual')),
                el('div', { class: 'sess-meta' },
                  el('span', {}, `${fmtDate(b.createdAt)} (${ago(b.createdAt)})`),
                  el('span', {}, `${c.categories ?? '?'} categorias · ${c.text ?? '?'} texto · ${c.voice ?? '?'} voz · ${c.roles ?? '?'} cargos`),
                  el('span', { class: 'mono' }, b.id))),
              el('div', { class: 'row-actions' },
                el('button', { class: 'btn ghost small', type: 'button', disabled: d.restoring, onclick: () => restoreFlow(b) }, 'Restaurar'),
                el('button', { class: 'btn danger small', type: 'button', onclick: async () => {
                  if (!(await confirmBox({ title: 'Apagar backup?', text: `O backup **${b.name}** (\`${b.id}\`) será apagado para sempre.`, ok: 'Apagar' }))) return;
                  try { await api('DELETE', `/api/guilds/${S.guildId}/backups/${b.id}`); toast('Backup apagado.'); await refresh(); } catch (e) { toast(e.message, 'error'); }
                } }, 'Apagar')));
          }))
        : el('div', { class: 'empty mt-16' }, 'Nenhum backup ainda. Crie o primeiro acima. Sem backup não dá para recriar o servidor depois de um ataque.'),
    ];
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
  function incidentItem(i) {
    return el('details', { class: `inc ${i.severity}` },
      el('summary', {},
        el('div', { class: 'inc-title' }, i.label, el('span', { class: `sig ${i.severity}` }, SEV[i.severity] || i.severity)),
        el('div', { class: 'inc-when', title: fmtDate(i.at) }, ago(i.at)),
        el('div', { class: 'inc-sum' }, rich(i.summary))),
      el('div', { class: 'inc-body' },
        i.meaning ? el('div', { class: 'recs' }, el('h4', {}, 'O que isso significa'), el('div', { class: 'muted' }, i.meaning)) : null,
        i.executor ? el('div', {}, el('h4', {}, 'Responsável'), el('div', {}, i.executor)) : null,
        i.details.length ? el('div', {}, el('h4', {}, 'O que foi detectado'), el('ul', {}, i.details.map((x) => el('li', {}, rich(x))))) : null,
        i.actions.length ? el('div', {}, el('h4', {}, 'O que o bot fez'), el('ul', {}, i.actions.map((x) => el('li', {}, rich(x))))) : null,
        el('div', { class: 'inc-foot' }, `${fmtDate(i.at)} · incidente ${i.id}`)));
  }

  function viewIncidents() {
    const d = S.data;
    const STAFF = ['lockdown', 'unlock', 'backup_restore'];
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
            label, el('span', { class: 'chip-n' }, d.incidents.filter(fn).length))))),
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
    const m = location.hash.match(/^#\/g\/(\d+)(?:\/(\w+))?/);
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
    if (location.hash.startsWith('#/assinatura')) return openAccount();
    if ((location.hash.startsWith('#/pagamento') || location.hash.startsWith('#/dono')) && S.me.isOwner) { S.ownerView = true; return openOwner(); }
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
      if (!S.me) mount(viewGate());
      return;
    }
    window.addEventListener('hashchange', route);
    route();
  }

  boot();
})();
