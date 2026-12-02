'use strict';

/* Loja do VANTIS SECURITY: planos, compra pelo Mercado Pago e retorno do pagamento. */
(() => {
  const main = document.getElementById('main');
  const params = new URLSearchParams(location.search);

  function el(tag, attrs = {}, ...kids) {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v === false || v == null) continue;
      if (k === 'class') n.className = v;
      else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
      else n.setAttribute(k, v === true ? '' : v);
    }
    for (const c of kids.flat(Infinity)) if (c != null && c !== false) n.append(c instanceof Node ? c : document.createTextNode(String(c)));
    return n;
  }
  const fmtDate = (ms) => new Date(ms).toLocaleString('pt-BR', { dateStyle: 'long', timeStyle: 'short' });
  const money = (n) => `R$ ${Number(n).toFixed(2).replace('.', ',')}`;

  function toast(text, kind = 'success') {
    const t = el('div', { class: `toast ${kind}`, role: kind === 'error' ? 'alert' : 'status' }, el('span', {}, text));
    document.getElementById('toasts').append(t);
    setTimeout(() => t.remove(), 6000);
  }

  async function api(method, path, body) {
    const res = await fetch(path, {
      method,
      credentials: 'same-origin',
      headers: { 'X-Requested-With': 'vantis-dashboard', ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(data.error || `Erro ${res.status}`), { status: res.status });
    return data;
  }

  const FEATURES = [
    ['Anti-raid e anti-nuke', 'Detecta entradas em massa, exclusão de canais e cargos, spam e bots intrusos, e reage sozinho.'],
    ['Modo de emergência', 'Tranca o servidor em segundos e destranca exatamente como estava.'],
    ['Backup e restauração', 'Salva a estrutura sozinho e restaura depois de um ataque, sem ninguém precisar agir.'],
    ['Filtro de golpes', 'Apaga links falsos de Nitro, Discord e Steam antes que alguém clique.'],
  ];

  let blockedUntil = 0; // depois de um reembolso, a conta fica 2 semanas sem comprar
  const blockedText = () => `Você pediu reembolso há pouco tempo. Novas compras ficam liberadas em ${fmtDate(blockedUntil)}.`;

  async function render() {
    let info;
    let me = null;
    try {
      info = await api('GET', '/api/store/plans');
      if (info.loggedIn) me = await api('GET', '/api/store/me').catch(() => null);
    } catch (e) {
      main.replaceChildren(el('div', { class: 'empty' }, 'Não foi possível carregar os planos. Tente de novo em instantes.'));
      return;
    }
    renderUser(me);

    blockedUntil = me?.blockedUntil || 0;
    const orderId = params.get('pedido');
    const nodes = [];
    if (orderId && me) nodes.push(await orderPanel(orderId, me));

    nodes.push(
      el('section', { class: 'hero store-hero state-ok' },
        el('div', { class: 'hero-grad', 'aria-hidden': 'true' }),
        el('div', { class: 'hero-inner' },
          el('div', { class: 'hero-copy' },
            el('p', { class: 'hero-hello' }, 'VANTIS SECURITY'),
            el('h1', { class: 'hero-title' }, 'Proteção para os seus servidores do Discord'),
            el('p', { class: 'hero-lead' }, el('span', { class: 'hero-next' }, 'Cada plano protege até 3 servidores do Discord em que você é Owner do Servidor ou administrador. Precisa de mais? Adicione servidores pagando menos por cada um.'))))),
    );

    if (blockedUntil) nodes.push(el('div', { class: 'signal-card attention' }, el('h2', {}, 'Compras bloqueadas por enquanto'), el('p', {}, blockedText())));
    if (me?.account?.active) {
      nodes.push(el('div', { class: 'signal-card' },
        el('h2', {}, me.account.owner ? 'Você é dono do bot' : `Seu plano está ativo · ${me.account.label}`),
        el('p', {}, me.account.owner ? 'Seus servidores já funcionam sem plano.' : `Válido até ${fmtDate(me.account.expiresAt)}. ${(me.account.servers || []).length} de ${me.account.slots} vagas de servidor em uso. Comprar outro plano soma o tempo ao que ainda resta.`)));
    }

    // Um bloco por produto (o Mod e o combo só aparecem depois do lançamento)
    const hasMod = info.plans.some((p) => p.product === 'mod');
    const PRODUCTS = [
      ['security', 'VANTIS Security', 'Anti-raid, anti-nuke, backups e restauração automática.'],
      ['mod', 'VANTIS Mod', 'Moderação completa: comandos, automod, anti-NSFW e anti-gore com IA, logs e verificação.'],
      ['combo', 'Combo Security + Mod', 'Os dois juntos, por menos do que comprar separado.'],
    ].filter(([id]) => info.plans.some((p) => p.product === id && !p.extra));
    for (const [id, title, text] of PRODUCTS) {
      if (hasMod) nodes.push(el('div', { class: 'section-head product-head', id: `produto-${id}` }, el('div', {}, el('h2', {}, title), el('p', {}, text))));
      nodes.push(el('section', { class: `plans-sheet${id === 'mod' ? ' is-mod' : id === 'combo' ? ' is-combo' : ''}`, 'aria-label': `Planos ${title}` },
        info.plans.filter((p) => p.product === id && !p.extra).map((p) => planColumn(p, info, me))));
    }

    nodes.push(el('p', { class: 'store-terms' },
      info.enabled ? 'Pagamento pelo Mercado Pago: Pix, cartão ou boleto, sem precisar ter conta lá. ' : '',
      'Ao comprar, você concorda com os ',
      el('a', { href: '/termos' }, 'Termos de uso'), '. Você pode desistir em até 7 dias da compra.'));

    nodes.push(extraSection(info, me));

    nodes.push(el('section', { class: 'features' }, FEATURES.map(([t, d]) => el('div', { class: 'feature' }, el('h3', {}, t), el('p', {}, d)))));

    if (me?.orders?.length) nodes.push(ordersSection(me.orders));
    main.replaceChildren(...nodes);
  }

  function renderUser(me) {
    const box = document.getElementById('store-user');
    if (!me) {
      box.replaceChildren(el('a', { class: 'btn ghost small', href: '/login?next=/loja&trocar=1' }, 'Entrar com Discord'));
      return;
    }
    const out = el('button', { class: 'btn ghost small', type: 'button', title: 'Sair e entrar com outra conta do Discord' }, 'Trocar de conta');
    out.addEventListener('click', async () => {
      out.disabled = true;
      await fetch('/logout', { method: 'POST', headers: { 'X-Requested-With': 'vantis-dashboard' } }).catch(() => {});
      location.href = '/login?next=/loja&trocar=1';
    });
    // Foto do Discord; se o link falhar, usa o avatar padrão.
    const avatar = el('img', { class: 'store-avatar', src: me.user.avatarUrl || '', alt: '', 'aria-hidden': 'true' });
    const fallback = `https://cdn.discordapp.com/embed/avatars/${Number((BigInt(me.user.id) >> 22n) % 6n)}.png`;
    if (!me.user.avatarUrl) avatar.src = fallback;
    avatar.addEventListener('error', () => { if (avatar.src !== fallback) avatar.src = fallback; }, { once: true });
    box.replaceChildren(
      el('span', { class: 'store-user-id' }, avatar,
        el('span', { class: 'store-user-name' }, el('small', {}, 'Conectado como'), `@${me.user.username}`)),
      out);
  }

  function planColumn(p, info, me) {
    const perMonth = p.amount ? money(p.amount / (p.days / 30)) : null;
    const best = p.period === 'annual';
    const btn = el('button', { class: best ? 'btn' : 'btn ghost', type: 'button', disabled: Boolean(blockedUntil) }, 'Comprar');
    btn.addEventListener('click', async () => {
      if (!me) { location.href = '/login?next=/loja&trocar=1'; return; }
      if (!info.enabled) { toast('O pagamento online está indisponível no momento. Tente de novo mais tarde.', 'error'); return; }
      btn.disabled = true; btn.textContent = 'Abrindo pagamento…';
      try {
        const r = await api('POST', '/api/store/checkout', { plan: p.id });
        location.href = r.checkoutUrl;
      } catch (e) {
        toast(e.message, 'error');
        btn.disabled = false; btn.textContent = 'Comprar';
      }
    });
    return el('div', { class: `plan${best ? ' plan-best' : ''}` },
      el('h2', {}, p.product === 'security' ? p.name : p.name.replace(/^(Mod|Security \+ Mod) /, '')),
      el('p', { class: 'plan-days' }, p.product === 'combo' ? `${p.days} dias · Security e Mod, 3 servidores cada` : `${p.days} dias · até 3 servidores`),
      el('p', { class: 'plan-price' }, p.label),
      p.period !== 'monthly' && perMonth ? el('p', { class: 'plan-sub' }, `equivale a ${perMonth} por mês`) : el('p', { class: 'plan-sub' }, 'renove quando quiser'),
      btn,
      !info.enabled ? el('p', { class: 'plan-note' }, 'Pagamento online indisponível no momento.') : null);
  }

  /** Servidor adicional: +1 vaga na assinatura, pelo período escolhido. */
  function extraSection(info, me) {
    const extras = info.plans.filter((p) => p.extra);
    const multi = extras.some((p) => p.product === 'mod');
    const sel = el('select', { id: 'extra-period', 'aria-label': 'Período' }, extras.map((p) => el('option', { value: p.id }, `${multi ? (p.product === 'mod' ? 'Mod · ' : 'Security · ') : ''}${p.days} dias · ${p.label}`)));
    const btn = el('button', { class: 'btn', type: 'button', disabled: Boolean(blockedUntil) }, 'Adicionar servidor');
    const accOf = (id) => ((extras.find((p) => p.id === id)?.product === 'mod') ? me?.modAccount : me?.account);
    const paid = (acc) => Boolean(acc?.active && !acc.owner && acc.plan !== 'free');
    const hasPlanFor = (id) => paid(accOf(id));
    const hasPlan = paid(me?.account);
    btn.addEventListener('click', async () => {
      if (!me) { location.href = '/login?next=/loja&trocar=1'; return; }
      if (!hasPlanFor(sel.value)) { toast(accOf(sel.value)?.plan === 'free' && accOf(sel.value)?.active
        ? 'A key grátis acaba em 24h, e a vaga pararia junto. Compre um plano desse produto primeiro.'
        : 'Compre um plano desse produto primeiro: o servidor adicional aumenta as vagas do plano.', 'error'); return; }
      if (!info.enabled) { toast('O pagamento online está indisponível no momento. Tente de novo mais tarde.', 'error'); return; }
      btn.disabled = true; btn.textContent = 'Abrindo pagamento…';
      try {
        const r = await api('POST', '/api/store/checkout', { plan: sel.value });
        location.href = r.checkoutUrl;
      } catch (e) { toast(e.message, 'error'); btn.disabled = false; btn.textContent = 'Adicionar servidor'; }
    });
    return el('section', { class: 'extra-sheet', id: 'adicional' },
      el('div', {},
        el('h2', {}, 'Servidor adicional'),
        el('p', {}, hasPlan
          ? `Seu plano protege ${me.account.baseSlots} servidores${me.account.slots > me.account.baseSlots ? ` e você já tem ${me.account.slots - me.account.baseSlots} adicional(is)` : ''}. Cada adicional libera mais uma vaga pelo período escolhido.`
          : 'Libera mais uma vaga de servidor na sua assinatura, pelo período escolhido. Precisa de um plano pago ativo; a key grátis não conta.')),
      el('div', { class: 'extra-buy' }, sel, btn));
  }

  async function orderPanel(orderId, me) {
    const box = el('div', { class: 'signal-card attention order-box' }, el('h2', {}, 'Confirmando seu pagamento…'), el('p', {}, 'Isso leva alguns segundos.'));
    const pid = params.get('payment_id') || params.get('collection_id');
    let tries = 0;
    const check = async () => {
      tries++;
      let order;
      try {
        order = (await api('GET', `/api/store/orders/${encodeURIComponent(orderId)}${pid ? `?payment_id=${encodeURIComponent(pid)}` : ''}`)).order;
      } catch (e) {
        box.replaceChildren(el('h2', {}, 'Pedido não encontrado'), el('p', {}, 'Confira se entrou com a mesma conta do Discord usada na compra.'));
        box.className = 'signal-card alert order-box';
        return;
      }
      if (order.status === 'approved') {
        box.className = 'signal-card order-box';
        box.replaceChildren(
          el('h2', {}, `Pagamento aprovado · Plano ${order.planName}`),
          el('p', {}, order.activated ? 'O plano já está ativo na sua conta e protege sozinho até 3 servidores em que você é Owner do Servidor ou administrador. Sua key fica no Hub (seu perfil → Assinatura) e também foi enviada por DM.' : 'Ative a key abaixo no Hub: seu perfil → Assinatura.'),
          el('div', { class: 'key-box' }, order.keyCode),
          el('a', { class: 'btn', href: '/#/assinatura' }, 'Ver minha assinatura'));
        return;
      }
      if (order.status === 'failed') {
        box.className = 'signal-card alert order-box';
        box.replaceChildren(el('h2', {}, 'Pagamento não aprovado'), el('p', {}, 'Nada foi cobrado de novo. Você pode tentar outra forma de pagamento escolhendo o plano abaixo.'));
        return;
      }
      if (order.status === 'refunded') {
        box.className = 'signal-card order-box';
        box.replaceChildren(el('h2', {}, 'Pagamento estornado'), el('p', {}, 'O valor foi devolvido e o acesso desta compra foi encerrado. Outras compras continuam valendo.'));
        return;
      }
      if (order.status === 'review') {
        box.replaceChildren(el('h2', {}, 'Pagamento em análise'), el('p', {}, 'Recebemos um pagamento com valor diferente do pedido. Nossa equipe vai conferir.'));
        return;
      }
      if (tries < 40) setTimeout(check, 3000);
      else box.replaceChildren(el('h2', {}, 'Aguardando o pagamento'), el('p', {}, 'Pix e boleto podem levar alguns minutos. Quando cair, a key chega por DM e aparece em "Suas compras" nesta página.'));
    };
    check();
    return box;
  }

  /** Botão de reembolso, com uma segunda confirmação antes de devolver. */
  function refundBox(o) {
    if (o.refundPending) return el('span', { class: 'sig attention' }, 'reembolso em andamento');
    if (!o.refundable) return el('span', {});
    const box = el('div', { class: 'refund-box' });
    const start = () => box.replaceChildren(el('button', { class: 'btn ghost small', type: 'button', onclick: ask }, 'Pedir reembolso'));
    const ask = () => {
      const yes = el('button', { class: 'btn danger small', type: 'button' }, `Devolver ${money(o.amount)}`);
      const no = el('button', { class: 'btn ghost small', type: 'button', onclick: start }, 'Voltar');
      yes.addEventListener('click', async () => {
        yes.disabled = true; no.disabled = true; yes.textContent = 'Devolvendo…';
        try {
          const r = await api('POST', `/api/store/orders/${encodeURIComponent(o.id)}/refund`, {});
          toast(r.order.status === 'refunded' ? 'Reembolso confirmado. O acesso desta compra foi encerrado.' : 'Reembolso pedido. Avisaremos por DM quando o Mercado Pago confirmar.');
          render();
        } catch (e) { toast(e.message, 'error'); start(); }
      });
      box.replaceChildren(
        el('p', {}, `Você recebe ${money(o.amount)} de volta, e o acesso desta compra acaba. Depois, você fica 2 semanas sem poder comprar nenhum plano.`),
        el('div', { class: 'refund-actions' }, no, yes));
      no.focus();
    };
    start();
    return box;
  }

  function ordersSection(orders) {
    const st = { approved: 'pago', pending: 'aguardando pagamento', failed: 'não aprovado', review: 'em análise', refunded: 'estornado' };
    return el('section', { class: 'section' },
      el('div', { class: 'section-head' }, el('div', {}, el('h2', {}, 'Suas compras'), el('p', {}, 'As keys das compras aprovadas ficam aqui.'))),
      el('ul', { class: 'sess-list' }, orders.map((o) => el('li', { class: 'sess' },
        el('span', { class: 'guild-ico', 'aria-hidden': 'true' }, o.planName.slice(0, 1)),
        el('div', {},
          el('div', { class: 'sess-top' }, el('strong', {}, `Plano ${o.planName}`), el('span', { class: `sig ${o.status === 'approved' ? 'ok' : o.status === 'pending' ? 'attention' : 'alert'}` }, st[o.status] || o.status)),
          el('div', { class: 'sess-meta' }, el('span', {}, fmtDate(o.createdAt)), el('span', {}, money(o.amount)), o.keyCode ? el('span', { class: 'mono' }, o.keyCode) : null)),
        refundBox(o)))));
  }

  render();
})();
