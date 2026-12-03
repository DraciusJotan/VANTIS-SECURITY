'use strict';

/** Página pública de Termos de uso (/termos). Desistência em até 7 dias da compra. */
const licensing = require('../licensing');

const UPDATED = '2 de dezembro de 2026';

const esc = (t) => String(t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

function termsHtml() {
  const s = licensing.settings();
  const sold = [
    ['VANTIS Security', 'anti-raid, anti-nuke, backups e restauração do servidor', s.prices, s.extraPrices],
    ...(s.modLaunched ? [
      ['VANTIS Mod', 'moderação: comandos, filtros automáticos, análise de imagens e textos por IA, logs e verificação de membros, além do Utilitário: cargos, filas e torneios', s.modPrices, s.modExtraPrices],
      ['Combo', 'Security e Mod juntos, com até 3 servidores em cada um', s.comboPrices, null],
    ] : []),
  ];
  const products = sold.map(([name, what, p, extra]) => `<li><strong>${esc(name)}</strong> (${esc(what)}). Mensal, 30 dias: ${esc(p.monthly)}. Semestral, 180 dias: ${esc(p.semiannual)}. Anual, 365 dias: ${esc(p.annual)}.${extra ? ` Servidor adicional: ${esc(extra.monthly)} por 30 dias, ${esc(extra.semiannual)} por 180 dias ou ${esc(extra.annual)} por 365 dias.` : ''}</li>`).join('\n');
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Termos de uso · VANTIS SECURITY</title><link rel="icon" href="/vantis.webp"><link rel="stylesheet" href="/vantis-base.css"><link rel="stylesheet" href="/styles.css"></head>
<body>
<header class="topbar"><a class="brand" href="/"><img class="brand-mark" src="/vantis.webp" alt="">VANTIS<span class="brand-tag">SECURITY</span></a></header>
<main class="page terms">
<article class="article terms-sheet">
<h1>Termos de uso</h1>
<p class="lead">Estas regras valem para quem compra, ativa ou usa o VANTIS (Security e Mod). Ao comprar ou ativar uma key, você concorda com elas.</p>

<h2>1. O que você compra</h2>
<p>Uma assinatura para a <strong>sua conta do Discord</strong>. Cada produto tem a própria assinatura e protege <strong>até 3 servidores em que você é Owner do Servidor ou administrador</strong>, pelo período do plano:</p>
<ul>
${products}
</ul>
<p>O período começa quando o plano é ativado na sua conta. Um novo plano do mesmo produto soma o tempo dele ao que ainda resta. Se você deixar de ser Owner do Servidor ou administrador de um servidor, ele deixa de ser coberto. Servidores em que você é só membro não são cobertos.</p>
<p>Seus servidores ocupam as 3 vagas sozinhos, na ordem em que o bot os encontra. Você pode liberar uma vaga no painel para usar em outro servidor. O <strong>servidor adicional</strong> libera mais uma vaga pelo período comprado, só pode ser comprado na loja com um plano pago ativo (a key grátis não conta) e só funciona enquanto a conta tiver um plano ativo daquele produto.</p>

<h2>2. Keys</h2>
<ul>
<li>Cada key ativa uma única vez, na conta de quem ativou. Depois de ativada, não pode ser transferida para outra conta.</li>
<li>Renovar ou ativar outra key de plano soma o tempo na assinatura que você já tem.</li>
<li>Guardar a key é responsabilidade de quem comprou. Key perdida, vazada ou usada por outra pessoa não é substituída.</li>
<li>Não é permitido revender keys sem autorização.</li>
</ul>

<h2>3. Pagamento</h2>
<p>A compra é feita na nossa loja (<a href="/loja">/loja</a>), pelo Mercado Pago, com Pix, cartão ou boleto. O plano é ativado na sua conta quando o pagamento é confirmado, e a key também é enviada por mensagem no Discord. Os dados do pagamento ficam com o Mercado Pago: não recebemos o número do seu cartão.</p>

<h2>4. Desistência e reembolso</h2>
<ul>
<li>Você pode <strong>desistir em até 7 dias</strong> da compra, sem explicar o motivo, e receber de volta o valor pago. É o direito de arrependimento do artigo 49 do Código de Defesa do Consumidor.</li>
<li>Para pedir, ${s.refundAuto ? 'use o botão <strong>Pedir reembolso</strong> em "Suas compras", na <a href="/loja">loja</a>, ou ' : ''}entre em contato com a gente e informe a sua conta do Discord e o pedido.</li>
<li>O valor volta pelo Mercado Pago, e o acesso daquela compra é encerrado. Suas outras compras continuam valendo.</li>
<li>Depois de um reembolso, a conta fica <strong>2 semanas sem poder comprar</strong> nenhum plano ou servidor adicional.</li>
<li>Depois dos 7 dias <strong>não há reembolso</strong> por tempo não usado, cancelamento do plano, remoção do bot ou perda do cargo de administrador, <strong>salvo quando a lei exigir</strong>.</li>
</ul>

<h2>5. Key grátis de 24h</h2>
<ul>
<li>É pessoal, vale 24h a partir de quando é ativada, precisa ser ativada em até 24h e é limitada a uma por conta e por produto a cada 24h.</li>
<li>Não pode ser usada em conta que já tem plano pago ativo do mesmo produto.</li>
<li>Pode ser alterada ou desativada a qualquer momento. Burlar o link com anúncio leva ao bloqueio da conta.</li>
</ul>

<h2>6. Funcionamento</h2>
<ul>
<li>O bot precisa de permissão de <strong>Administrador</strong> e de ter o cargo no <strong>topo</strong> da lista de cargos. Sem isso, parte da proteção não funciona.</li>
<li>O serviço depende do Discord e da hospedagem. Trabalhamos para mantê-lo sempre no ar, mas não garantimos funcionamento ininterrupto nem que todo ataque será impedido.</li>
<li>Os filtros automáticos e a análise por IA podem errar: deixar passar algo ou apagar uma mensagem normal.</li>
<li>Os pontos das filas e torneios são <strong>virtuais</strong>: não têm valor em dinheiro, não podem ser comprados, vendidos nem trocados por prêmios em dinheiro.</li>
<li>Backups guardam a estrutura do servidor (canais, cargos e permissões), não as mensagens.</li>
</ul>

<h2>7. Cancelamento e encerramento</h2>
<p>Você pode cancelar o plano a qualquer momento pelo painel. O cancelamento vale na hora, para todos os seus servidores, e o tempo restante é perdido. Se você ainda está nos 7 dias da compra e quer o dinheiro de volta, peça a desistência (item 4).</p>
<p>Podemos encerrar a assinatura de quem usar o bot para atacar outros servidores, burlar o sistema de keys ou descumprir estes termos ou as regras do Discord. Nesse caso não há reembolso, salvo quando a lei exigir.</p>

<h2>8. Dados</h2>
<p>Guardamos só o necessário para o bot funcionar:</p>
<ul>
<li><strong>Do servidor:</strong> as configurações, o histórico de incidentes (com o ID e o nome das pessoas envolvidas) e os backups da estrutura. Eles continuam guardados se o bot for removido, para você poder restaurar.</li>
<li><strong>Do Mod:</strong> as punições (quem recebeu, quem aplicou, o motivo e a data) e o registro de quais filtros agiram. No Utilitário: quem está nas filas, as partidas, o MMR, os pontos e os cargos com prazo.</li>
<li><strong>Da sua conta:</strong> o ID e o nome do Discord, as compras, as keys e as assinaturas. Do painel, recebemos apenas o seu nome e avatar do Discord.</li>
</ul>
<p><strong>Recursos e cópias.</strong> Se o servidor aceitar recursos, guardamos o pedido de revisão e a resposta da equipe. Também fazemos cópias de segurança diárias desses dados e guardamos as 14 mais recentes.</p>
<p><strong>Mensagens.</strong> O bot lê as mensagens em tempo real para detectar spam, golpes e quebras de regra, mas não guarda o texto completo delas no nosso banco de dados. Quando algo é bloqueado, registramos o motivo e, às vezes, um trecho, como o link ou a palavra encontrada. Se a administração do servidor ligar os <strong>logs do Mod</strong>, o bot copia mensagens apagadas, editadas ou bloqueadas para um canal do próprio servidor.</p>
<p><strong>Análise por IA.</strong> Se a administração ligar os filtros de nudez, gore ou texto tóxico do Mod, as <strong>imagens e os textos</strong> enviados pelos membros são mandados para a <strong>OpenAI</strong>, uma empresa dos Estados Unidos, só para serem classificados. Com esses filtros desligados, nada é enviado.</p>
<p><strong>Quem mais recebe dados.</strong> O Mercado Pago (pagamentos), o Discord (login e funcionamento do bot) e as empresas que hospedam o bot e o banco de dados.</p>
<p>Para pedir acesso, correção ou exclusão dos seus dados, entre em contato com a gente.</p>

<h2>9. Mudanças</h2>
<p>Estes termos podem mudar. A versão nova vale a partir da publicação nesta página, sem diminuir direitos de compras já feitas.</p>

<p class="terms-updated">Última atualização: ${UPDATED}.</p>
<p><a class="btn ghost" href="/">Voltar ao painel</a></p>
</article>
</main>
</body></html>`;
}

module.exports = { termsHtml };
