'use strict';

/** Página pública de Termos de uso (/termos). Sem reembolso. */
const licensing = require('../licensing');

const UPDATED = '29 de novembro de 2026';

const esc = (t) => String(t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

function termsHtml() {
  const s = licensing.settings();
  const p = s.prices;
  const xp = s.extraPrices?.monthly || '';
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Termos de uso · VANTIS SECURITY</title><link rel="icon" href="/vantis.webp"><link rel="stylesheet" href="/vantis-base.css"><link rel="stylesheet" href="/styles.css"></head>
<body>
<header class="topbar"><a class="brand" href="/"><img class="brand-mark" src="/vantis.webp" alt="">VANTIS<span class="brand-tag">SECURITY</span></a></header>
<main class="page terms">
<article class="article terms-sheet">
<h1>Termos de uso</h1>
<p class="lead">Estas regras valem para quem compra, ativa ou usa uma key do VANTIS SECURITY. Ao comprar ou ativar uma key, você concorda com elas.</p>

<h2>1. O que você compra</h2>
<p>Uma assinatura para a <strong>sua conta do Discord</strong>. Sua conta fica com <strong>uma única key paga</strong>, que libera o bot VANTIS SECURITY e o painel em <strong>até 3 servidores em que você é dono ou administrador</strong>, pelo período do plano:</p>
<ul>
<li><strong>Mensal</strong>: 30 dias (${esc(p.monthly)})</li>
<li><strong>Semestral</strong>: 180 dias (${esc(p.semiannual)})</li>
<li><strong>Anual</strong>: 365 dias (${esc(p.annual)})</li>
</ul>
<p>O período começa quando o plano é ativado na sua conta. Um novo plano soma o tempo dele ao que ainda resta. Se você deixar de ser dono ou administrador de um servidor, ele deixa de ser coberto pela sua assinatura. Servidores em que você é só membro não são cobertos.</p>
<p>Seus servidores ocupam as 3 vagas sozinhos, na ordem em que o bot os encontra; você pode liberar a vaga de um servidor no painel para usar em outro. Para proteger mais de 3, compre <strong>servidores adicionais</strong>: cada um libera mais uma vaga pelo período comprado${xp ? ` (a partir de ${esc(xp)} por 30 dias)` : ''} e só funciona enquanto a conta tiver um plano ativo.</p>

<h2>2. Keys</h2>
<ul>
<li>Cada key ativa uma única vez, na conta de quem ativou. Depois de ativada, não pode ser transferida para outra conta.</li>
<li>A conta tem uma key só: renovar ou ativar outra key de plano soma o tempo na key que você já tem.</li>
<li>Guardar a key é responsabilidade de quem comprou. Key perdida, vazada ou usada por outra pessoa não é substituída.</li>
<li>Não é permitido revender keys sem autorização.</li>
</ul>

<h2>3. Pagamento</h2>
<p>A compra é feita na nossa loja (<a href="/loja">/loja</a>), pelo Mercado Pago, com Pix, cartão ou boleto. O plano é ativado na sua conta assim que o pagamento é confirmado, e a key também é enviada por mensagem no Discord. Compras feitas pelo nosso servidor de vendas no Discord seguem as mesmas regras.</p>

<h2>4. Sem reembolso</h2>
<p><strong>Todas as vendas são definitivas. Não fazemos reembolso</strong>, nem troca por dinheiro ou crédito, em nenhuma situação. Isso inclui tempo de assinatura não usado, cancelamento do plano pelo próprio cliente, remoção do bot de um servidor, perda do cargo de administrador, exclusão ou banimento do servidor, desistência da compra e encerramento da assinatura por descumprimento destes termos.</p>

<h2>5. Key grátis de 24h</h2>
<ul>
<li>É pessoal, vale 24h a partir de quando é gerada e é limitada a uma por conta a cada 24h.</li>
<li>Não pode ser usada em conta que já tem plano pago ativo.</li>
<li>Pode ser alterada ou desativada a qualquer momento. Burlar o link com anúncio leva ao bloqueio da conta.</li>
</ul>

<h2>6. Funcionamento</h2>
<ul>
<li>O bot precisa de permissão de <strong>Administrador</strong> e de ter o cargo no <strong>topo</strong> da lista de cargos. Sem isso, parte da proteção não funciona.</li>
<li>O serviço depende do Discord e da hospedagem. Trabalhamos para mantê-lo sempre no ar, mas não garantimos funcionamento ininterrupto nem que todo ataque será impedido.</li>
<li>Backups guardam a estrutura do servidor (canais, cargos e permissões), não as mensagens.</li>
</ul>

<h2>7. Cancelamento e encerramento</h2>
<p>Você pode cancelar o plano a qualquer momento pelo painel. O cancelamento vale na hora, para todos os seus servidores, e o tempo restante é perdido.</p>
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
