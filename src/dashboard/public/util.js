'use strict';

/* VANTIS · Utilitário no Hub: cargos, filas e torneios. Usa as ferramentas do app.js (window.VHub). */
(() => {
  const { el, api, toast, confirmBox, openDialog, pageHead, icon, fmtDate, ago, S } = window.VHub;
  let U = null; // dados do servidor aberto
  let gid = null;
  let sel = { panel: null, queue: null, section: 'geral', tab: 'config' };
  let draft = null; // edição ainda não salva
  let host = null;

  const base = () => `/api/guilds/${gid}/util`;
  const clone = (x) => JSON.parse(JSON.stringify(x));
  const dirty = (on) => { if (on) S.dirty.__util = 1; else delete S.dirty.__util; };
  async function call(method, path, body, msg) {
    try {
      const r = await api(method, `${base()}${path}`, body);
      if (r.queues) U = r;
      if (msg) toast(msg);
      return r;
    } catch (e) { toast(e.message, 'error'); return null; }
  }
  const btn = (label, onclick, cls = 'btn small') => el('button', { class: cls, type: 'button', onclick: async (e) => { const b = e.currentTarget; b.disabled = true; try { await onclick(e); } finally { b.disabled = false; } } }, label);
  const field = (label, control, help) => el('div', { class: 'u-field' }, el('label', {}, label), control, help ? el('small', {}, help) : null);

  /** Tela do Hub: 'roles' ou 'queues'. */
  function open(kind, guildId) {
    if (gid !== guildId) { U = null; gid = guildId; sel = { panel: null, queue: null, section: 'geral', tab: 'config' }; }
    draft = null; dirty(false);
    host = el('div', { class: 'u-host' }, el('p', { class: 'hint' }, 'Carregando…'));
    const paint = kind === 'roles' ? paintRoles : paintQueues;
    (async () => {
      const here = host;
      const r = await call('GET', '');
      if (here !== host) return;
      if (r) paint(); else here.replaceChildren(el('div', { class: 'empty' }, 'Não deu para carregar.'));
    })();
    return host;
  }
  const show = (...nodes) => host.replaceChildren(...nodes.flat(Infinity).filter(Boolean));
  async function leaveOk() {
    if (!S.dirty.__util) { draft = null; return true; }
    const ok = await confirmBox({ title: 'Descartar alterações?', text: 'Você tem alterações **não salvas**.', ok: 'Descartar' });
    if (ok) { draft = null; dirty(false); }
    return ok;
  }

  // ------------------------------------------------------------------ controles
  const roleName = (id) => U.roles.find((r) => r.id === id)?.name || 'cargo removido';
  const safeRoles = () => U.roles.filter((r) => !r.problem);
  function select(value, options, onchange, empty) {
    return el('select', { onchange: (e) => onchange(e.target.value || null) }, empty !== undefined ? el('option', { value: '' }, empty) : null, options.map(([v, n]) => el('option', { value: v, selected: v === value }, n)));
  }
  function pickList(values, options, onchange) {
    const chosen = new Set(values);
    return el('div', { class: 'pick-list', role: 'group' }, options.length ? options.map(([v, n]) => el('button', { class: `pick${chosen.has(v) ? ' on' : ''}`, type: 'button', 'aria-pressed': String(chosen.has(v)), onclick: (e) => {
      if (chosen.has(v)) chosen.delete(v); else chosen.add(v);
      e.currentTarget.classList.toggle('on'); e.currentTarget.setAttribute('aria-pressed', String(chosen.has(v)));
      onchange([...chosen]);
    } }, n)) : el('span', { class: 'hint' }, 'Nada para escolher.'));
  }
  const toggle = (value, onchange, label) => el('label', { class: 'toggle' }, el('input', { type: 'checkbox', checked: Boolean(value), 'aria-label': label, onchange: (e) => onchange(e.target.checked) }), el('span', {}));
  const input = (value, onchange, attrs = {}) => el('input', { value: value ?? '', oninput: (e) => onchange(e.target.value), ...attrs });
  const area = (value, onchange, attrs = {}) => { const t = el('textarea', { rows: '3', oninput: (e) => onchange(e.target.value), ...attrs }); t.value = value ?? ''; return t; };
  const number = (value, onchange, min, max, label) => input(value, (v) => { if (v !== '' && Number.isInteger(Number(v))) onchange(Number(v)); }, { type: 'number', min, max, step: '1', 'aria-label': label });
  const colorPick = (value, onchange, label) => {
    const text = input(value, (v) => { if (/^#[0-9a-f]{6}$/i.test(v)) { pick.value = v; onchange(v); } }, { maxlength: '7', 'aria-label': `${label} em texto` });
    const pick = input(value, (v) => { text.value = v; onchange(v); }, { type: 'color', 'aria-label': label });
    return el('div', { class: 'u-color' }, pick, text);
  };

  function control(spec, v, set) {
    const lines = (t) => t.split('\n').map((x) => x.trim()).filter(Boolean);
    switch (spec.type) {
      case 'bool': return toggle(v, set, spec.label);
      case 'int': return number(v, set, spec.min, spec.max, spec.label);
      case 'choice': return select(v, spec.choices.map((c) => [c.value, c.name]), set);
      case 'multi': return pickList(v, spec.choices.map((c) => [c.value, c.name]), set);
      case 'text': return spec.max > 80 ? area(v, set, { maxlength: String(spec.max), 'aria-label': spec.label }) : input(v, set, { maxlength: String(spec.max), 'aria-label': spec.label });
      case 'color': return colorPick(v, set, spec.label);
      case 'url': return input(v, set, { type: 'url', placeholder: 'https://…', 'aria-label': spec.label });
      case 'emoji': return input(v, set, { maxlength: '60', placeholder: 'Ex.: 🎮', 'aria-label': spec.label });
      case 'list': case 'bets': case 'shares': return area((v || []).join('\n'), (t) => set(lines(t)), { rows: '5', 'aria-label': spec.label });
      case 'role': return select(v, U.roles.map((r) => [r.id, `@${r.name}`]), set, 'Nenhum');
      case 'roles': return pickList(v, U.roles.map((r) => [r.id, `@${r.name}`]), set);
      case 'channel': return select(v, U.channels.map((c) => [c.id, `#${c.name}`]), set, 'Nenhum');
      case 'voice': return select(v, U.voices.map((c) => [c.id, c.name]), set, 'Criar um por partida');
      case 'category': return select(v, U.categories.map((c) => [c.id, c.name]), set, 'Sem categoria');
      case 'ranks': case 'tops': return rankEditor(spec, v || [], set);
      default: return el('span', {}, String(v));
    }
  }
  function rankEditor(spec, value, set) {
    const list = clone(value);
    const box = el('div', { class: 'u-rows' });
    const paint = () => {
      box.replaceChildren(...list.map((r, i) => el('div', { class: 'u-row' },
        select(r.roleId, safeRoles().map((x) => [x.id, `@${x.name}`]), (v) => { r.roleId = v; set(clone(list)); }, 'Cargo'),
        spec.type === 'ranks'
          ? [number(r.min, (v) => { r.min = v; set(clone(list)); }, -100000, 100000, 'MMR inicial'), el('span', {}, 'até'), number(r.max, (v) => { r.max = v; set(clone(list)); }, -100000, 100000, 'MMR final')]
          : [el('span', {}, 'top'), number(r.top, (v) => { r.top = v; set(clone(list)); }, 1, 100, 'Posição')],
        btn('Tirar', () => { list.splice(i, 1); set(clone(list)); paint(); }, 'btn ghost small'))),
      btn('Adicionar cargo', () => { const last = list.at(-1); list.push(spec.type === 'ranks' ? { roleId: null, min: last ? last.max : 0, max: (last ? last.max : 0) + 200 } : { roleId: null, top: 1 }); set(clone(list)); paint(); }, 'btn ghost small'));
    };
    paint();
    return box;
  }
  function depOk(dep, cfg) {
    if (!dep) return true;
    const v = cfg[dep.key];
    if (dep.gt !== undefined) return Number(v) > dep.gt;
    if (dep.is) return dep.is.includes(v);
    return Array.isArray(v) ? v.length > 0 : Boolean(v);
  }

  // ------------------------------------------------------------------ prévia parecida com o Discord
  const vars = (t, map) => String(t || '').replace(/\{(\w+)\}/g, (m, k) => (k in map ? map[k] : m));
  function preview({ content, title, description, color, image, thumbnail, footer, buttons = [], menu = null, reactions = [] }) {
    const side = el('i', { class: 'dc-side' });
    side.style.background = color;
    const ok = (u) => /^https:\/\//.test(u || '');
    const img = (src, cls) => el('span', { class: `dc-img ${cls}` }, ok(src) ? 'imagem' : '');
    const rich = (t) => String(t || '').split(/(\*\*[^*]+\*\*)/).map((x) => (x.startsWith('**') ? el('strong', {}, x.slice(2, -2)) : x));
    return el('div', { class: 'dc', 'aria-label': 'Prévia' }, el('p', { class: 'dc-tag' }, 'Prévia'),
      content ? el('p', { class: 'dc-text' }, rich(content)) : null,
      el('div', { class: 'dc-embed' }, side, el('div', { class: 'dc-in' },
        title ? el('b', {}, title) : null, description ? el('p', { class: 'dc-text' }, rich(description)) : null,
        ok(image) ? img(image, 'big') : null, footer ? el('small', {}, footer) : null), ok(thumbnail) ? img(thumbnail, 'thumb') : null),
      buttons.length ? el('div', { class: 'dc-btns' }, buttons.map((b) => el('span', { class: `dc-btn ${b.style}` }, [b.emoji && !b.emoji.startsWith('<') ? b.emoji : '', b.label].filter(Boolean).join(' ')))) : null,
      menu ? el('div', { class: 'dc-menu' }, menu) : null,
      reactions.length ? el('div', { class: 'dc-btns' }, reactions.map((r) => el('span', { class: 'dc-react' }, r.startsWith('<') ? '🔹' : r, ' 1'))) : null);
  }

  // ================================================================== cargos
  const MODES = [['buttons', 'Botões'], ['select', 'Menu'], ['reactions', 'Reações']];
  const BEH = [['toggle', 'Pega e larga'], ['unique', 'Só um por vez'], ['add', 'Só pega'], ['remove', 'Só larga']];
  const STYLES = [['Secondary', 'Cinza'], ['Primary', 'Azul'], ['Success', 'Verde'], ['Danger', 'Vermelho']];

  function paintRoles() {
    if (draft) return paintPanel();
    show(pageHead('Cargos', 'Painéis para os membros pegarem cargos por botão, menu ou reação.'),
      el('div', { class: 'u-top' }, btn('Novo painel', () => { draft = { ...clone(U.panelDefault), options: [] }; sel.panel = null; dirty(true); paintPanel(); }, 'btn')),
      U.panels.length ? el('div', { class: 'u-cards' }, U.panels.map((p) => el('article', { class: 'u-card' },
        el('h3', {}, p.name),
        el('p', { class: 'hint' }, `${MODES.find(([v]) => v === p.mode)[1]} · ${p.options.length} cargo(s) · ${p.messageId ? 'publicado' : 'não publicado'}`),
        el('div', { class: 'row-actions' },
          btn('Editar', () => { sel.panel = p.id; draft = clone(p); paintPanel(); }, 'btn ghost small'),
          btn(p.messageId ? 'Atualizar mensagem' : 'Publicar', async () => { if (await call('POST', `/panels/${p.id}/publish`, {}, 'Painel publicado.')) paintRoles(); }),
          btn('Apagar', async () => { if (await confirmBox({ title: 'Apagar painel?', text: `O painel **${p.name}** e a mensagem dele serão apagados. Os cargos já dados continuam com as pessoas.`, ok: 'Apagar' })) { if (await call('DELETE', `/panels/${p.id}`, null, 'Painel apagado.')) paintRoles(); } }, 'btn danger small')))))
        : el('div', { class: 'empty mt-16' }, 'Nenhum painel ainda.'));
  }

  function paintPanel() {
    const p = draft;
    const prev = el('div', { class: 'u-preview' });
    const drawPreview = () => {
      const list = p.options.map((o) => `${o.emoji && !o.emoji.startsWith('<') ? `${o.emoji} ` : ''}@${roleName(o.roleId)}${o.description ? ` · ${o.description}` : ''}`).join('\n');
      const m = { lista: list, servidor: S.data?.guild?.name || 'servidor' };
      prev.replaceChildren(preview({ content: vars(p.content, m), title: vars(p.title, m), description: vars(p.description, m), color: p.color, image: p.image, thumbnail: p.thumbnail, footer: vars(p.footer, m),
        buttons: p.mode === 'buttons' ? p.options.map((o) => ({ style: o.style || 'Secondary', emoji: o.emoji, label: o.label || roleName(o.roleId) })) : [],
        menu: p.mode === 'select' ? p.placeholder || 'Escolha…' : null, reactions: p.mode === 'reactions' ? p.options.map((o) => o.emoji).filter(Boolean) : [] }));
    };
    const set = (k) => (v) => { p[k] = v; dirty(true); drawPreview(); };
    const setAndRepaint = (k) => (v) => { p[k] = v; dirty(true); const y = window.scrollY; paintPanel(); window.scrollTo(0, y); };
    const rows = el('div', { class: 'u-rows' });
    const drawRows = () => rows.replaceChildren(...p.options.map((o, i) => el('div', { class: 'u-opt' },
      el('div', { class: 'u-row' },
        select(o.roleId, safeRoles().map((r) => [r.id, `@${r.name}`]), (v) => { o.roleId = v; dirty(true); drawPreview(); }, 'Escolha o cargo'),
        input(o.emoji, (v) => { o.emoji = v; dirty(true); drawPreview(); }, { placeholder: 'Emoji', maxlength: '60', 'aria-label': 'Emoji', class: 'u-emoji' }),
        p.mode !== 'reactions' ? input(o.label, (v) => { o.label = v; dirty(true); drawPreview(); }, { placeholder: 'Texto (padrão: nome do cargo)', maxlength: '80', 'aria-label': 'Texto' }) : null,
        p.mode === 'buttons' ? select(o.style || 'Secondary', STYLES, (v) => { o.style = v; dirty(true); drawPreview(); }) : null),
      el('div', { class: 'u-row' },
        input(o.description, (v) => { o.description = v; dirty(true); drawPreview(); }, { placeholder: 'Descrição (opcional)', maxlength: '100', 'aria-label': 'Descrição' }),
        btn('↑', () => { if (i) { [p.options[i - 1], p.options[i]] = [p.options[i], p.options[i - 1]]; dirty(true); drawRows(); drawPreview(); } }, 'btn ghost small'),
        btn('↓', () => { if (i + 1 < p.options.length) { [p.options[i + 1], p.options[i]] = [p.options[i], p.options[i + 1]]; dirty(true); drawRows(); drawPreview(); } }, 'btn ghost small'),
        btn('Tirar', () => { p.options.splice(i, 1); dirty(true); drawRows(); drawPreview(); }, 'btn danger small')))),
      btn('Adicionar cargo', () => { p.options.push({ roleId: null, emoji: '', label: '', description: '', style: 'Secondary' }); dirty(true); drawRows(); drawPreview(); }, 'btn ghost small'));
    drawRows(); drawPreview();
    const save = async (publish) => {
      const r = sel.panel ? await call('PATCH', `/panels/${sel.panel}`, p, publish ? null : 'Painel salvo.') : await call('POST', '/panels', p, publish ? null : 'Painel criado.');
      if (!r) return;
      sel.panel = sel.panel || r.saved;
      dirty(false);
      if (publish && !(await call('POST', `/panels/${sel.panel}/publish`, {}, 'Painel publicado.'))) { draft = clone(U.panels.find((x) => x.id === sel.panel)); return; }
      draft = null;
      paintRoles();
    };
    const blocked = U.roles.filter((r) => r.problem).length;
    show(pageHead(sel.panel ? 'Editar painel' : 'Novo painel', 'Os membros só recebem cargos desta lista.'),
      el('div', { class: 'u-top' }, btn('← Voltar', async () => { if (S.dirty.__util && !(await leaveOk())) return; draft = null; dirty(false); paintRoles(); }, 'btn ghost small'), btn('Salvar', () => save(false), 'btn ghost small'), btn('Salvar e publicar', () => save(true))),
      el('div', { class: 'u-edit' },
        el('div', { class: 'u-form' },
          el('section', { class: 'u-sec' }, el('h2', {}, 'Básico'),
            field('Nome do painel', input(p.name, set('name'), { maxlength: '60' }), 'Só aparece aqui.'),
            field('Canal', select(p.channelId, U.channels.map((c) => [c.id, `#${c.name}`]), set('channelId'), 'Escolha')),
            field('Formato', select(p.mode, MODES, setAndRepaint('mode'))),
            field('Como funciona', select(p.behavior, BEH, set('behavior')))),
          el('section', { class: 'u-sec' }, el('h2', {}, 'Cargos'), blocked ? el('p', { class: 'hint' }, `${blocked} cargo(s) não aparecem: têm permissões de equipe ou estão acima do VANTIS.`) : null, rows),
          el('section', { class: 'u-sec' }, el('h2', {}, 'Aparência'),
            field('Texto acima', area(p.content, set('content'), { maxlength: '1500' }), 'Opcional.'),
            field('Título', input(p.title, set('title'), { maxlength: '200' })),
            field('Texto', area(p.description, set('description'), { maxlength: '3000', rows: '5' }), 'Use {lista} e {servidor}.'),
            field('Cor', colorPick(p.color, set('color'), 'Cor')),
            field('Imagem grande', input(p.image, set('image'), { type: 'url', placeholder: 'https://…' })),
            field('Imagem pequena', input(p.thumbnail, set('thumbnail'), { type: 'url', placeholder: 'https://…' })),
            field('Rodapé', input(p.footer, set('footer'), { maxlength: '200' })),
            p.mode === 'select' ? field('Texto do menu', input(p.placeholder, set('placeholder'), { maxlength: '100' })) : null),
          el('section', { class: 'u-sec' }, el('h2', {}, 'Regras'),
            field('Máximo de cargos por pessoa', number(p.max, set('max'), 0, 25, 'Máximo'), '0: sem limite.'),
            field('Tirar o cargo depois de (minutos)', number(p.tempMinutes, set('tempMinutes'), 0, 525600, 'Prazo'), '0: não tira.'),
            field('Precisa ter um destes cargos', pickList(p.requiredRoleIds, U.roles.map((r) => [r.id, `@${r.name}`]), set('requiredRoleIds'))),
            field('Não pode ter estes cargos', pickList(p.blockedRoleIds, U.roles.map((r) => [r.id, `@${r.name}`]), set('blockedRoleIds')))),
          el('section', { class: 'u-sec' }, el('h2', {}, 'Mensagens'),
            p.mode === 'reactions' ? field('Avisar por DM', toggle(p.dm, set('dm'), 'Avisar por DM'), 'Com reações, o Discord não permite resposta no canal.') : null,
            field('Ao receber', input(p.txtAdd, set('txtAdd'), { maxlength: '300' }), 'Use {cargo}.'),
            field('Ao perder', input(p.txtRemove, set('txtRemove'), { maxlength: '300' }), 'Use {cargo}.'),
            field('Sem permissão', input(p.txtDenied, set('txtDenied'), { maxlength: '300' })),
            field('Passou do limite', input(p.txtMax, set('txtMax'), { maxlength: '300' }), 'Use {max}.'))),
        prev));
  }

  // ================================================================== filas
  const PHASE = { setup: 'preparando', ready: 'confirmando', teams: 'votando times', draft: 'capitães escolhendo', choose: 'escolhendo times', reshuffle: 'refazer times?', bans: 'banindo mapas', map: 'votando mapa', bet: 'decidindo aposta', play: 'jogando', mvp: 'votando MVP' };
  function paintQueues() {
    if (sel.queue && U.queues.some((q) => q.id === sel.queue)) return paintQueue();
    sel.queue = null;
    const name = input('', () => {}, { placeholder: 'Nome da fila', maxlength: '60', 'aria-label': 'Nome da fila' });
    let channelId = null;
    let copyFrom = null;
    const ch = select(null, U.channels.map((c) => [c.id, `#${c.name}`]), (v) => { channelId = v; }, 'Canal');
    const per = input('5', () => {}, { type: 'number', min: 1, max: 25, 'aria-label': 'Jogadores por time' });
    const teams = input('2', () => {}, { type: 'number', min: 2, max: 8, 'aria-label': 'Times' });
    const copy = select(null, U.queues.map((q) => [q.id, `Copiar de ${q.cfg.name}`]), (v) => { copyFrom = v; }, 'Configuração padrão');
    show(pageHead('Filas', 'Junta jogadores, monta os times, acompanha a partida e guarda o ranking.'),
      el('form', { class: 'u-new', onsubmit: async (e) => {
        e.preventDefault();
        const r = await call('POST', '/queues', { name: name.value, channelId, teamSize: Number(per.value), numTeams: Number(teams.value), copyFrom }, 'Fila criada.');
        if (r) { sel.queue = r.saved; sel.tab = 'config'; paintQueues(); }
      } }, name, ch, el('label', {}, 'Por time', per), el('label', {}, 'Times', teams), U.queues.length ? copy : null, el('button', { class: 'btn', type: 'submit' }, 'Criar fila')),
      U.queues.length ? el('div', { class: 'u-cards' }, U.queues.map((q) => {
        const live = U.matches.filter((m) => m.queueId === q.id).length;
        return el('article', { class: 'u-card' }, el('h3', {}, q.cfg.name),
          el('p', { class: 'hint' }, `${q.players.length}/${q.size} na fila · ${live} partida(s)${q.cfg.tourOn ? ' · torneio' : ''}${q.cfg.locked ? ' · fechada' : ''}`),
          el('div', { class: 'row-actions' }, btn('Abrir', () => { sel.queue = q.id; sel.tab = 'config'; paintQueues(); })));
      })) : el('div', { class: 'empty mt-16' }, 'Nenhuma fila ainda.'),
      U.bans.length ? el('section', { class: 'u-sec' }, el('h2', {}, 'Proibidos de jogar'), el('ul', { class: 'trust-list' }, U.bans.map((b) => el('li', {}, el('div', { class: 'grow' }, el('b', {}, b.name), el('small', {}, `${b.until ? `até ${fmtDate(b.until)}` : 'sem prazo'} · ${b.reason}`)), btn('Liberar', async () => { if (await call('DELETE', `/bans/${b.id}`, null, 'Liberado.')) paintQueues(); }, 'btn ghost small'))))) : null);
  }

  function paintQueue() {
    const q = U.queues.find((x) => x.id === sel.queue);
    const tabs = [['config', 'Configuração'], ['live', 'Ao vivo'], ['tours', 'Torneios'], ['history', 'Histórico'], ['players', 'Jogadores']];
    const body = el('div', {});
    show(pageHead(q.cfg.name, `Canal #${U.channels.find((c) => c.id === q.channelId)?.name || 'apagado'} · ${q.size} jogadores para começar`),
      el('div', { class: 'u-top' }, btn('← Filas', async () => { if (await leaveOk()) { sel.queue = null; paintQueues(); } }, 'btn ghost small'),
        btn('Mandar mensagem de novo', () => call('POST', `/queues/${q.id}/action`, { action: 'show' }, 'Mensagem enviada.'), 'btn ghost small'),
        btn('Apagar fila', async () => { if (await confirmBox({ title: 'Apagar fila?', text: `A fila **${q.cfg.name}** será apagada. As estatísticas continuam guardadas.`, ok: 'Apagar' })) { if (await call('DELETE', `/queues/${q.id}`, null, 'Fila apagada.')) { draft = null; dirty(false); sel.queue = null; paintQueues(); } } }, 'btn danger small')),
      el('div', { class: 'chips' }, tabs.map(([id, n]) => el('button', { class: 'chip', type: 'button', 'aria-selected': String(sel.tab === id), onclick: async () => { if (await leaveOk()) { sel.tab = id; if (id !== 'config') await call('GET', ''); paintQueue(); } } }, n))), body);
    ({ config: tabConfig, live: tabLive, tours: tabTours, history: tabHistory, players: tabPlayers })[sel.tab](q, body);
  }

  function tabConfig(q, body) {
    draft ??= {};
    const cfg = () => ({ ...q.cfg, ...draft });
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    const prev = el('div', { class: 'u-preview' });
    const bar = el('div', { class: 'u-save', hidden: true });
    const drawPreview = () => {
      const c = cfg();
      const total = c.teamSize * (c.tourOn ? c.tourTeams : c.numTeams);
      const m = { fila: c.name, atual: 1, total, faltam: total - 1, times: c.numTeams };
      prev.replaceChildren(preview({ title: vars(c.title, m), description: `${vars(c.description, m)}${c.showPlayers ? `\n\n@Jogador${c.showMmr ? ' (1000)' : ''}` : ''}`, color: c.color, image: c.image, thumbnail: c.thumbnail, footer: vars(c.footer, m), buttons: [{ style: c.joinStyle, label: c.joinLabel, emoji: c.joinEmoji }, { style: c.leaveStyle, label: c.leaveLabel, emoji: c.leaveEmoji }] }));
    };
    const drawBar = () => { const n = Object.keys(draft || {}).length; bar.hidden = !n; dirty(n > 0); bar.firstChild.textContent = `${n} alteração(ões) não salva(s)`; };
    bar.append(el('span', {}), btn('Descartar', () => { draft = {}; dirty(false); paintQueue(); }, 'btn ghost small'), btn('Salvar', async () => {
      const r = await call('PATCH', `/queues/${q.id}`, draft, 'Fila salva.');
      if (r) { draft = {}; dirty(false); const y = window.scrollY; paintQueue(); window.scrollTo(0, y); }
    }));
    const rows = new Map();
    const deps = () => { for (const [spec, row] of rows) row.classList.toggle('locked', !depOk(spec.dependsOn, cfg())); };
    const group = U.spec[sel.section] || U.spec.geral;
    const form = el('div', { class: 'u-form' }, el('section', { class: 'u-sec' }, el('h2', {}, group.title), el('p', { class: 'hint' }, group.description), group.options.map((spec) => {
      const row = field(spec.label, control(spec, cfg()[spec.key], (v) => {
        if (same(v, q.cfg[spec.key])) delete draft[spec.key]; else draft[spec.key] = v;
        drawBar(); drawPreview(); deps();
      }), spec.help);
      if (spec.type === 'bool') row.classList.add('inline');
      rows.set(spec, row);
      return row;
    })));
    body.replaceChildren(el('div', { class: 'u-config' },
      el('nav', { class: 'u-nav', 'aria-label': 'Partes da configuração' }, Object.entries(U.spec).map(([id, g]) => el('button', { type: 'button', class: sel.section === id ? 'on' : '', onclick: () => { sel.section = id; paintQueue(); } }, g.title))),
      form, prev), bar);
    drawPreview(); drawBar(); deps();
  }

  function winnerButtons(teams, onpick, tie = true) {
    return el('div', { class: 'row-actions' }, teams.map((t, i) => btn(`Venceu: ${t.name}`, () => onpick(i), 'btn ghost small')), tie ? btn('Empate', () => onpick('tie'), 'btn ghost small') : null, btn('Cancelar', () => onpick('cancel'), 'btn danger small'));
  }
  function tabLive(q, body) {
    const list = U.matches.filter((m) => m.queueId === q.id);
    body.replaceChildren(
      el('section', { class: 'u-sec' }, el('h2', {}, `Na fila (${q.players.length}/${q.size})`),
        q.players.length ? el('ul', { class: 'trust-list' }, q.players.map((p) => el('li', {}, el('div', { class: 'grow' }, el('b', {}, p.name), el('small', {}, `entrou ${ago(p.at)}`)), btn('Tirar', async () => { if (await call('POST', `/queues/${q.id}/action`, { action: 'kick', userId: p.id }, 'Jogador retirado.')) paintQueue(); }, 'btn ghost small')))) : el('p', { class: 'hint' }, 'Ninguém na fila.'),
        el('div', { class: 'row-actions' }, btn('Atualizar', async () => { await call('GET', ''); paintQueue(); }, 'btn ghost small'), btn('Começar assim mesmo', async () => { if (await call('POST', `/queues/${q.id}/action`, { action: 'start' }, 'Começou.')) paintQueue(); }, 'btn ghost small'), btn('Esvaziar', async () => { if (await call('POST', `/queues/${q.id}/action`, { action: 'clear' }, 'Fila esvaziada.')) paintQueue(); }, 'btn danger small'))),
      el('section', { class: 'u-sec' }, el('h2', {}, 'Partidas em andamento'),
        list.length ? list.map((m) => el('article', { class: 'u-card' }, el('h3', {}, `Partida ${m.n}${m.tour ? ` · ${m.tour}` : ''}`), el('p', { class: 'hint' }, `${PHASE[m.phase] || m.phase} · começou ${ago(m.createdAt)}${m.score ? ` · ${m.score.join(' - ')}` : ''}`),
          el('p', {}, m.teams ? m.teams.map((t) => `${t.name}: ${t.players.join(', ') || '—'}`).join('  |  ') : m.players.join(', ')),
          winnerButtons(m.teams || [], async (w) => { if (await confirmBox({ title: 'Encerrar partida?', text: 'O resultado vale na hora.', ok: 'Encerrar' })) { if (await call('POST', `/matches/${m.n}`, { winner: w }, 'Partida encerrada.')) paintQueue(); } }, Boolean(m.teams) && !m.tour))) : el('p', { class: 'hint' }, 'Nenhuma.')));
  }
  function tabHistory(q, body) {
    const list = U.history.filter((h) => h.queueId === q.id);
    body.replaceChildren(el('section', { class: 'u-sec' }, el('h2', {}, 'Últimas partidas'), list.length ? list.map((h) => el('details', { class: 'u-card' },
      el('summary', {}, el('b', {}, `Partida ${h.n}`), ' ', h.winner === 'tie' ? 'empate' : h.winner === 'cancel' ? 'cancelada' : `venceu ${h.teams[h.winner]?.name}`, h.score ? ` (${h.score.join(' - ')})` : '', el('small', { class: 'hint' }, `  ${ago(h.endedAt)}${h.corrected ? ' · corrigida' : ''}`)),
      el('div', { class: 'u-teams' }, h.teams.map((t) => el('div', {}, el('b', {}, t.name), t.players.map((p) => el('p', {}, `${p.name} ${p.mmr >= 0 ? '+' : ''}${p.mmr}${p.pts ? ` (${p.pts > 0 ? '+' : ''}${p.pts} pts)` : ''}`))))),
      winnerButtons(h.teams, async (w) => {
        let recalc = false;
        const box = el('label', { class: 'u-check' }, el('input', { type: 'checkbox', onchange: (e) => { recalc = e.target.checked; } }), ' Refazer também as partidas seguintes');
        const go = el('button', { class: 'btn', type: 'button' }, 'Corrigir');
        const no = el('button', { class: 'btn ghost', type: 'button', onclick: () => close() }, 'Cancelar');
        const close = openDialog({ title: `Corrigir a partida ${h.n}?`, body: [el('p', {}, 'O MMR, os pontos e os cargos mudam na hora.'), box], actions: [no, go] });
        go.addEventListener('click', async () => { go.disabled = true; const r = await call('POST', `/matches/${h.n}`, { winner: w, recalc }, 'Resultado corrigido.'); close(); if (r) paintQueue(); });
      }))) : el('p', { class: 'hint' }, 'Nenhuma partida ainda.')));
  }
  function tabTours(q, body) {
    const list = U.tournaments.filter((t) => t.queueId === q.id);
    const act = async (t, data, msg) => { if (await call('POST', `/tournaments/${t.id}`, data, msg)) paintQueue(); };
    body.replaceChildren(!q.cfg.tourOn ? el('div', { class: 'signal-card attention' }, el('h2', {}, 'Esta fila não é de torneio'), el('p', {}, 'Ligue em Configuração → Torneio automático. O torneio nasce sozinho quando a fila enche.')) : el('p', { class: 'hint mt-16' }, `O próximo torneio começa com ${q.size} jogadores. Agora: ${q.players.length}.`),
      ...list.map((t) => el('section', { class: 'u-sec' }, el('h2', {}, t.name),
        el('p', { class: 'hint' }, `${t.format} · ${t.teams.length} times${t.bestOf > 1 ? ` · melhor de ${t.bestOf}` : ''} · ${t.status === 'running' ? 'em andamento' : t.status === 'done' ? `campeão: ${t.champion}` : 'cancelado'}${t.pot ? ` · ${t.pot} pontos arrecadados` : ''}`),
        t.status === 'running' ? el('div', { class: 'row-actions' }, t.manual ? btn('Começar jogos prontos', () => act(t, { action: 'next' }, 'Jogos começaram.')) : null, btn('Cancelar torneio', async () => { if (await confirmBox({ title: 'Cancelar torneio?', text: 'As inscrições são devolvidas. Não dá para desfazer.', ok: 'Cancelar torneio' })) await act(t, { action: 'cancel' }, 'Torneio cancelado.'); }, 'btn danger small')) : null,
        el('div', { class: 'u-bracket' }, t.rounds.map((r) => el('div', { class: 'u-round' }, el('h3', {}, r.name), r.games.map((m) => el('div', { class: 'u-game' },
          [m.a, m.b].map((n, i) => el('button', { type: 'button', class: m.winner === i ? 'won' : '', disabled: !m.open || t.status !== 'running', title: m.open ? 'Marcar como vencedor' : '', onclick: async () => { if (await confirmBox({ title: 'Registrar vencedor?', text: `**${n}** venceu este jogo?`, ok: 'Registrar', danger: false })) await act(t, { action: 'report', node: m.id, team: i }, 'Resultado registrado.'); } }, el('span', {}, n), m.score ? el('b', {}, String(m.score[i])) : null))))))))),
      list.length ? '' : el('div', { class: 'empty mt-16' }, 'Nenhum torneio ainda.'));
  }
  async function tabPlayers(q, body) {
    body.replaceChildren(el('p', { class: 'hint' }, 'Carregando…'));
    const r = await call('GET', `/queues/${q.id}/players`);
    if (!r) return;
    const F = [['mmr', 'MMR'], ['pts', 'Pontos'], ['wins', 'Vitórias'], ['losses', 'Derrotas'], ['ties', 'Empates']];
    const edit = (p) => {
      const vals = Object.fromEntries(F.map(([k]) => [k, p[k]]));
      const go = el('button', { class: 'btn', type: 'button' }, 'Salvar');
      const zero = el('button', { class: 'btn danger', type: 'button' }, 'Zerar');
      const no = el('button', { class: 'btn ghost', type: 'button', onclick: () => close() }, 'Cancelar');
      const close = openDialog({ title: p.name, body: F.map(([k, n]) => field(n, number(p[k], (v) => { vals[k] = v; }, -1000000, 1000000, n))), actions: [no, zero, go] });
      const send = async (data, msg) => { const x = await call('POST', `/queues/${q.id}/players`, { userId: p.id, ...data }, msg); close(); if (x) tabPlayers(q, body); };
      go.addEventListener('click', () => send({ values: vals }, 'Jogador salvo.'));
      zero.addEventListener('click', () => send({ reset: true }, 'Jogador zerado.'));
    };
    const confirm = input('', () => {}, { placeholder: `Digite ${q.cfg.name} para confirmar`, 'aria-label': 'Confirmar' });
    const wipe = async (mmrOnly) => { if (await call('POST', `/queues/${q.id}/reset`, { confirm: confirm.value, mmrOnly }, 'Pronto.')) tabPlayers(q, body); };
    body.replaceChildren(el('section', { class: 'u-sec' }, el('h2', {}, 'Ranking'), r.players.length ? el('div', { class: 'o-table' }, el('table', {}, el('thead', {}, el('tr', {}, ['#', 'Jogador', ...F.map(([, n]) => n), ''].map((t) => el('th', {}, t)))),
      el('tbody', {}, r.players.map((p, i) => el('tr', {}, el('td', {}, String(i + 1)), el('td', {}, p.name), F.map(([k]) => el('td', { class: 'num' }, String(p[k]))), el('td', {}, btn('Editar', () => edit(p), 'btn ghost small'))))))) : el('p', { class: 'hint' }, 'Ninguém jogou ainda.')),
    el('section', { class: 'u-sec' }, el('h2', {}, 'Zerar a fila'), el('p', { class: 'hint' }, 'Não dá para desfazer.'), confirm, el('div', { class: 'row-actions mt-16' }, btn('Zerar só o MMR', () => wipe(true), 'btn ghost small'), btn('Zerar tudo', () => wipe(false), 'btn danger small'))));
  }

  window.VUtil = { open, icon };
})();
