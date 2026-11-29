'use strict';

/** Página pública de Termos de uso (/termos). Sem reembolso. */
const licensing = require('../licensing');

const UPDATED = '29 de novembro de 2026';

const esc = (t) => String(t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

function termsHtml() {
  const s = licensing.settings();
  const p = s.prices;
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Termos de uso · VANTIS SECURITY</title><link rel="icon" href="/vantis.webp"><link rel="stylesheet" href="/vantis-base.css"><link rel="stylesheet" href="/styles.css"></head>
<body>
<header class="topbar"><a class="brand" href="/"><img class="brand-mark" src="/vantis.webp" alt="">VANTIS<span class="brand-tag">SECURITY</span></a></header>
<main class="page terms">
<article class="article terms-sheet">
<h1>Termos de uso</h1>
<p class="lead">Estas regras valem para quem compra, ativa ou usa uma key do VANTIS SECURITY. Ao comprar ou ativar uma key, você concorda com elas.</p>

<h2>1. O que você compra</h2>
<p>Acesso ao bot VANTIS SECURITY e ao painel em <strong>um servidor do Discord</strong>, pelo período do plano:</p>
<ul>
<li><strong>Mensal</strong>: 30 dias (${esc(p.monthly)})</li>
<li><strong>Semestral</strong>: 180 dias (${esc(p.semiannual)})</li>
<li><strong>Anual</strong>: 365 dias (${esc(p.annual)})</li>
</ul>
<p>O período começa quando a key é ativada. Ativar outra key no mesmo servidor soma o tempo dela ao que ainda resta.</p>

<h2>2. Keys</h2>
<ul>
<li>Cada key ativa um único servidor, uma única vez. Depois de ativada, não pode ser movida para outro servidor.</li>
<li>Guardar a key é responsabilidade de quem comprou. Key perdida, vazada ou usada por outra pessoa não é substituída.</li>
<li>Não é permitido revender keys sem autorização.</li>
</ul>

<h2>3. Pagamento</h2>
<p>A compra é feita no nosso servidor de vendas no Discord, por Pix. A key é entregue depois que o pagamento é confirmado.</p>

<h2>4. Sem reembolso</h2>
<p><strong>Todas as vendas são definitivas. Não fazemos reembolso</strong>, nem troca por dinheiro ou crédito, em nenhuma situação. Isso inclui tempo de assinatura não usado, remoção do bot do servidor, exclusão ou banimento do servidor, desistência da compra e encerramento da assinatura por descumprimento destes termos.</p>

<h2>5. Key grátis de 24h</h2>
<ul>
<li>É pessoal, vale 24h a partir de quando é gerada e é limitada a uma por conta a cada 24h.</li>
<li>Não pode ser usada em servidor que já tem plano pago ativo.</li>
<li>Pode ser alterada ou desativada a qualquer momento. Burlar o link com anúncio leva ao bloqueio da conta.</li>
</ul>

<h2>6. Funcionamento</h2>
<ul>
<li>O bot precisa de permissão de <strong>Administrador</strong> e de ter o cargo no <strong>topo</strong> da lista de cargos. Sem isso, parte da proteção não funciona.</li>
<li>O serviço depende do Discord e da hospedagem. Trabalhamos para mantê-lo sempre no ar, mas não garantimos funcionamento ininterrupto nem que todo ataque será impedido.</li>
<li>Backups guardam a estrutura do servidor (canais, cargos e permissões), não as mensagens.</li>
</ul>

<h2>7. Encerramento</h2>
<p>Podemos encerrar a assinatura, sem reembolso, de quem usar o bot para atacar outros servidores, burlar o sistema de keys ou descumprir estes termos ou as regras do Discord.</p>

<h2>8. Dados</h2>
<p>Enquanto o servidor usa o bot, guardamos as configurações, o histórico de incidentes e os backups da estrutura desse servidor. O bot analisa as mensagens em tempo real para detectar spam e links de golpe, mas não guarda as mensagens: quando algo é bloqueado, registra só o motivo e, no caso de golpe, o endereço do link. Do painel, recebemos apenas o seu nome e avatar do Discord.</p>

<h2>9. Mudanças</h2>
<p>Estes termos podem mudar. A versão nova vale a partir da publicação nesta página.</p>

<p class="terms-updated">Última atualização: ${UPDATED}.</p>
<p><a class="btn ghost" href="/">Voltar ao painel</a></p>
</article>
</main>
</body></html>`;
}

module.exports = { termsHtml };
