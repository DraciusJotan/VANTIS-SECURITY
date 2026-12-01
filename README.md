# V A N T I S - SECURITY

Bot de proteção para Discord: **anti-raid**, **backup** e **restauração** da estrutura do servidor.

## O que ele faz

### 1. Anti-raid
| Monitora | Como detecta |
|---|---|
| Entrada de muitos membros | N entradas numa janela de tempo |
| Contas suspeitas entrando juntas | N contas mais novas que X dias numa janela |
| Exclusão anormal de canais/categorias | Por pessoa, via registro de auditoria |
| Criação excessiva de canais | Por pessoa |
| Criação (e exclusão) de cargos em massa | Por pessoa |
| Alterações suspeitas de permissões | Overwrites e cargos; permissão crítica (Administrador, Gerenciar servidor/cargos/webhooks) concedida é **revertida na hora** |
| Mensagens repetitivas e spam | Flood, mensagens idênticas, menções em massa, mesma mensagem de várias contas, spam por webhook |
| Banimentos/expulsões em massa | Por pessoa |
| Criação de webhooks em massa | Por pessoa; os webhooks criados são apagados |
| Renomeação em massa de canais/cargos | Por pessoa; os nomes são restaurados |
| Nome, ícone e configurações do servidor | Mudança feita por quem não é confiável é **desfeita na hora** |
| Limpeza de membros (prune) e exclusão de emojis em massa | Por pessoa |
| Bot novo com permissões perigosas | **Quarentena**: Administrador e outras permissões perigosas são retiradas do cargo dele na entrada (bots de raid já chegam com Administrador) |
| Alguém tentando desarmar o VANTIS | Tirar permissões ou cargos do VANTIS conta como ataque: emergência, punição, tentativa de desfazer e DM ao dono |
| Bot adicionado por quem não é confiável | Expulso na hora (bots de "nuke" entram assim) |
| Links de golpe | Apaga links que imitam Discord, Nitro ou Steam (`dlscord-nitro.gift`, `discrod.com`…) e castiga quem enviou; opcionalmente bloqueia convites de outros servidores |

Quando identifica um ataque:
1. **Ativa o modo de emergência** (se `lockdown_automatico` estiver ligado).
2. **Bloqueia o envio de mensagens**: nega Enviar mensagens/threads/reações ao @everyone em todos os canais.
3. **Impede novas entradas**: pausa os convites, eleva a verificação ao máximo e expulsa quem entrar durante o bloqueio.
4. **Registra o responsável** (pelo registro de auditoria do Discord) no histórico de incidentes.
5. **Alerta os administradores**: no canal de logs, menciona o cargo de alerta e manda DM ao dono.
6. **Aplica a contenção configurada**: remove os cargos, expulsa ou bane o responsável; apaga canais/cargos que ele criou; expulsa/bane quem entrou na onda; castiga spammers e exclui webhooks de spam.

O dono do servidor, o próprio bot e os usuários **confiáveis** são ignorados pelo anti-raid. **Bots nunca são isentos**, mesmo com Administrador: bots de raid costumam entrar assim.

**Restauração automática:** depois de neutralizar um ataque, o bot espera o ataque parar e restaura sozinho o backup recomendado (o último feito antes do ataque). Antes, salva uma foto do estado atual para poder desfazer. Se o atacante continuar no servidor com permissão para causar estrago (por exemplo, com cargo acima do VANTIS), o bot espera ele sair e avisa; depois de 30 minutos, desiste e pede restauração manual. Dá para desligar em **Configuração → Proteção da estrutura**.

**Atacante identificado:** por 30 minutos, tudo o que ele fizer é desfeito na hora (canais/cargos/webhooks criados são apagados, renomeações e mudanças no servidor são revertidas, mensagens são apagadas), e o bot tenta puni-lo de novo.

**Durante o bloqueio:** além de negar o envio ao @everyone, o bot fecha liberações de envio dadas a cargos comuns dentro dos canais, bloqueia os canais criados durante o bloqueio e apaga mensagens de quem não é staff (inclusive bots com Administrador e webhooks, que ignoram permissões).

> **Importante:** o cargo do VANTIS precisa ficar **acima de todos os outros cargos, inclusive os de outros bots**. O Discord não deixa expulsar quem tem cargo acima. O `/security status` avisa quando isso acontece. Com o VANTIS no topo, **só o dono do servidor** consegue mexer nas permissões dele.

### 2. Backup
Salva categorias, canais de texto e de voz, cargos, hierarquia de cargos, permissões e overwrites dos canais. **Mensagens não são incluídas.**
Faz backup automático a cada 24h (configurável) **e 3 minutos depois de qualquer mudança em canais ou cargos**, então o backup sempre tem os canais criados recentemente. Guarda os 10 automáticos mais recentes. Se muitos canais ou cargos sumirem sem um ataque ser detectado, o backup automático pausa e avisa, para não trocar o backup bom por um servidor danificado. Não faz backup automático durante ou até 2h depois de um ataque, para não salvar uma estrutura destruída. Se você fizer um backup manual durante o bloqueio, ele salva as permissões de antes do bloqueio.

### 3. Restauração
`/backup restore` **sem ID** escolhe sozinho o ⭐ último backup bom, feito antes do último ataque (ignora os feitos durante ou depois dele). Ele recria categorias, canais e cargos excluídos, corrige permissões e overwrites, recoloca os canais nas categorias e reorganiza a hierarquia de cargos quando possível.
Antes de mexer em qualquer coisa, mostra **uma prévia e pede confirmação** com botão. Com `remover_extras:True`, também apaga canais e cargos que não existem no backup (por exemplo, os criados pela raid). A prévia lista o que será apagado. Antes de começar, o bot **salva um backup do estado atual**: se o resultado não ficar bom, é só restaurar esse backup.

## Comandos
Todos exigem **Administrador**.

| Comando | Função |
|---|---|
| `/security status` | Status da proteção |
| `/backup create` | Criar backup |
| `/backup list` | Consultar backups |
| `/backup restore` | Restaurar a estrutura (com confirmação) |
| `/backup delete` | Apagar um backup |
| `/security lockdown` | Ativar o bloqueio (opcional: motivo e duração) |
| `/security unlock` | Desativar o bloqueio (volta tudo exatamente como era) |
| `/security logs` | Consultar incidentes (`incidente:<ID>` mostra os detalhes) |
| `/security painel` | Link do painel, onde fica **toda** a configuração |

**Marcar o bot** (`@VANTIS SECURITY`) em qualquer canal responde com um embed que leva ao painel (botão **Abrir painel**). Funciona para qualquer membro, sem pingar ninguém, no máximo uma vez a cada 15 segundos por pessoa.

> O Discord não permite usar `/security` sozinho quando o comando tem subcomandos; por isso o status fica em `/security status`.

---

## Instalação

### Passo 1: criar o bot e pegar o token
1. Abra <https://discord.com/developers/applications> e clique em **New Application**. Use o nome `V A N T I S - SECURITY`.
2. No menu da esquerda, abra **Bot**.
3. Clique em **Reset Token** → **Yes, do it!**. Se a conta tiver 2FA, ela vai pedir o código.
   Copie o token que aparece. **Ele só é mostrado uma vez.** Se perder, é só clicar em Reset Token de novo.
4. Ainda em **Bot**, em **Privileged Gateway Intents**, ative e **salve** (Save Changes):
   - ✅ **SERVER MEMBERS INTENT**
   - ✅ **MESSAGE CONTENT INTENT**

**Problemas comuns com o token**
- *O botão Reset Token pede uma senha ou um código:* é a verificação de 2FA da sua conta Discord.
- *"Token inválido" ao iniciar:* o token foi copiado pela metade ou com espaços, ou foi resetado depois. Gere outro e cole de novo.
- *"Used disallowed intents":* faltou ativar as duas intents do item 4 (e clicar em Save).
- *O token vazou (foi postado em algum lugar)?* Clique em Reset Token imediatamente. O Discord também invalida sozinho tokens que aparecem no GitHub.

### Passo 2: configurar
```powershell
git clone https://github.com/DraciusJotan/VANTIS-SECURITY.git
cd VANTIS-SECURITY
npm install
copy .env.example .env
```
Abra o `.env` e cole o token em `DISCORD_TOKEN=`. **Nunca envie esse arquivo para ninguém nem para o Git** (ele já está no `.gitignore`).

### Passo 3: iniciar
```powershell
npm start
```
No console aparece um **link de convite**. Abra-o, escolha o servidor e autorize.

### Passo 4: deixar o bot no topo
Em **Configurações do servidor → Cargos**, arraste o cargo do bot para **o topo da lista**. O Discord só permite agir sobre quem tem cargo abaixo do cargo do bot, então um atacante com cargo acima dele não pode ser contido.

### Passo 5: ativar e configurar
1. Abra o painel (`/security painel`) e escolha o servidor.
2. Na aba **Assinatura**, ative uma key. Servidores do dono do bot funcionam sem key.
3. Em **Configuração**, escolha o canal de logs e o cargo de alerta (Geral) e adicione os confiáveis: administradores e bots de confiança, como bots de música ou ticket que criam canais. Assim as ações deles não disparam o anti-raid.

Não existem comandos de configuração no Discord: tudo é feito no painel.

---

## Dashboard web
Pelo painel você configura tudo pelo navegador: limites do anti-raid, canal e cargo de alerta, usuários confiáveis, modo de emergência, backups (com prévia antes de restaurar) e histórico de incidentes. O login é feito com a conta do Discord, e cada pessoa só vê os servidores em que é **administrador**. Essa permissão é conferida de novo a cada ação.

O painel roda dentro do próprio bot. Para ligar:
1. No [Developer Portal](https://discord.com/developers/applications), abra o app → **OAuth2**.
2. Em **Client Secret**, clique em **Reset Secret** e copie o valor.
3. Ainda em OAuth2, em **Redirects**, clique em **Add Redirect**, coloque `http://localhost:3000/callback` e salve.
4. No `.env`, adicione:
   ```
   DISCORD_CLIENT_SECRET=o_secret_copiado
   ```
5. Reinicie o bot e abra <http://localhost:3000>. No Discord, `/security dashboard` mostra o link.

Quando o bot estiver hospedado, defina `DASHBOARD_URL` com o endereço público e cadastre `<DASHBOARD_URL>/callback` também em Redirects (veja **Hospedagem**).

---

## Assinatura e keys
A assinatura é da **conta do Discord** de quem compra. Cada conta tem **uma única key paga**, mostrada na aba **Assinatura**. Ela cobre **até 3 servidores em que a pessoa é dona ou administradora**, que entram sozinhos nas vagas (servidores em que ela é só membro não entram). Renovar soma tempo na mesma key. Para mais de 3 servidores, a pessoa compra **servidores adicionais** (preço menor, configurado na aba Pagamento): cada um libera mais uma vaga. Na aba Assinatura dá para liberar a vaga de um servidor e usar em outro. Sem nenhuma cobertura, o bot fica parado no servidor: sem anti-raid, sem backups automáticos e sem painel. Continuam funcionando apenas `/security status`, `/security painel` e o desbloqueio de um servidor trancado.

| Plano | Duração | Como o cliente consegue |
|---|---|---|
| Grátis | 24h | Botão **Pegar key grátis** → link com anúncio → volta com a key. Uma por conta a cada 24h, só para conta sem plano pago |
| Mensal | 30 dias | Loja (`/loja`, Mercado Pago) ou key gerada na aba Pagamento |
| Semestral | 180 dias | idem |
| Anual | 365 dias | idem |

Um plano novo **soma** ao tempo que ainda resta. O assinante recebe DM 3 dias e 1 dia antes de vencer, e quando vence. Ele pode **cancelar** na aba Assinatura: a proteção para na hora em todos os seus servidores, e o tempo restante é perdido. **Não há reembolso**: os [Termos de uso](https://vantis-security.onrender.com/termos) ficam em `/termos` (arquivo `src/dashboard/terms.js`).

### Loja (Mercado Pago)
- **Endereço:** `/loja` (`https://vantis-security.onrender.com/loja`). Fica no mesmo serviço do bot, com visual próprio.
- **Fluxo:** o cliente entra com o Discord, escolhe o plano e paga pelo Mercado Pago (Pix, cartão ou boleto; **não precisa ter conta no Mercado Pago**). Quando o pagamento é aprovado, o plano é ativado na conta dele na hora, e a key é enviada por DM e fica em "Suas compras".
- **Segurança:** o bot nunca confia só no aviso do Mercado Pago. Ele sempre consulta o pagamento direto na API e confere pedido, moeda e valor. Avisos repetidos não geram key em dobro, e pagamento com valor diferente fica em análise.
- **Para ligar:**
  1. Abra uma **conta vendedora** no Mercado Pago (PJ/CNPJ é a mais indicada para sócios).
  2. Em **Suas integrações**, crie uma aplicação **Checkout Pro** com o tipo **API de Orders** e copie o **Access Token de produção**.
  3. No Render, em **Environment**, adicione `MP_ACCESS_TOKEN` com o Access Token.
  4. Na aplicação do Mercado Pago, em **Webhooks**, cadastre `https://vantis-security.onrender.com/webhooks/mercadopago` com o evento **Order (Mercado Pago)**, copie a **assinatura secreta** e adicione no Render como `MP_WEBHOOK_SECRET`.
  5. Confira os preços na aba **Pagamento**: a loja cobra exatamente o valor escrito ali (ex.: `R$ 14,90`).
- **Sem `MP_ACCESS_TOKEN`:** a loja mostra os planos e o botão de compra leva ao Discord de vendas.

**Aba Pagamento** (só para os donos do bot e para quem cuida das vendas):
- ver as vendas da loja e os assinantes (contas), dar dias ou encerrar a assinatura de uma conta;
- gerar keys (plano, quantidade e uma anotação, como "Pix do João");
- ver e cancelar keys não usadas;
- ver todos os servidores, dar dias ou encerrar a assinatura de qualquer um;
- configurar preços, o texto "como comprar" e a key grátis.

Os donos do bot são fixos pelo **ID do Discord** em `src/licensing.js` (`681164190756503582` e `1571715928604020817`; `342857260948652032` está temporariamente fora). O ID nunca muda, ao contrário do nome de usuário. Para incluir mais alguém, adicione IDs em `BOT_OWNER_IDS`, separados por vírgula. Servidores em que um dono do bot é **dono ou administrador** funcionam sem key. Para dar acesso só à aba **Pagamento**, sem liberar servidores, use `PAYMENT_MANAGER_IDS`.

**Key grátis com link de anúncio (work.ink, Linkvertise…):**
1. O link com anúncio é fixo no código (`https://work.ink/3cAn/vantis-key`, em `src/licensing.js`). No work.ink, o **destino** dele precisa ser `https://vantis-security.onrender.com/key/claim`.
2. A aba **Pagamento** só liga/desliga a key grátis e o tempo mínimo; o link não aparece nem pode ser trocado pelo painel.
3. O bot só entrega a key para quem começou pelo botão no painel, está logado com o Discord e ficou o tempo mínimo configurado no anúncio. Ainda assim, alguém determinado consegue pular o anúncio: o limite de uma key por conta a cada 24h é o que segura o abuso.

**Venda pelo Discord:**
1. Na aba **Pagamento**, cole o **convite do servidor de vendas** (um convite que não expira).
2. O cliente sem assinatura vê o botão **Comprar pelo Discord**, no painel e nas mensagens do bot, e cai no servidor de vocês.
3. Lá, vocês atendem, mandam o Pix e, quando o pagamento cair, geram a key na aba Pagamento e entregam ao cliente.

Não tem taxa nem integração com banco.

## Dados
- **No seu PC** (sem `DATABASE_URL`): ficam na pasta `data/`, em JSON. Essa pasta está no `.gitignore`.
- **Na hospedagem** (com `DATABASE_URL`): ficam num banco Postgres, nas tabelas `vs_guild_state` e `vs_backups`, criadas sozinhas na primeira vez.

## Hospedagem grátis (Render + Neon + UptimeRobot)
Tudo aqui é grátis e nenhum dos três pede cartão:
- **Render**: roda o bot e o painel.
- **Neon**: banco Postgres que guarda configurações, incidentes e backups. O disco do Render grátis é apagado a cada reinício.
- **UptimeRobot**: acessa o painel a cada 5 minutos para o Render não colocar o bot para dormir. O Render grátis hiberna depois de 15 minutos sem acesso.

Limites do plano grátis, para você saber:
- O Render dá **750 horas por mês por workspace**, e um mês tem no máximo 744 horas. Ou seja, dá para **um** serviço ligado 24h. Se o site de estudos também estiver no Render grátis, crie um **workspace separado** para o bot (menu da conta → *New Workspace*). Senão as horas acabam antes do fim do mês e o Render suspende os serviços.
- O Render pode reiniciar o serviço de vez em quando. O bot volta sozinho em cerca de 1 minuto, e os dados ficam no Neon.
- A equipe do Render recomenda planos pagos para serviços sempre ligados. O "ping" funciona, mas não é garantido para sempre.

### 1. Banco de dados (Neon)
1. Entre em <https://neon.tech> com o GitHub e clique em **Create project**.
2. Nome: `vantis-security`. Região: **AWS US East 1 (N. Virginia)**, a mesma do Render.
3. Na tela do projeto, clique em **Connect** e copie a **connection string**. Ela começa com `postgresql://` e termina com `?sslmode=require`. Guarde-a.

> Use um banco **novo, só do bot**. Não use o banco do site de estudos.

### 2. Bot e painel (Render)
1. Entre em <https://dashboard.render.com> com o GitHub.
2. Clique em **New → Blueprint**, conecte o repositório `DraciusJotan/VANTIS-SECURITY` e confirme. O Render lê o `render.yaml` e cria o serviço `vantis-security` no plano Free.
3. Ele pede três valores. Preencha e clique em **Apply**:
   | Nome | Valor |
   |---|---|
   | `DISCORD_TOKEN` | token do bot |
   | `DISCORD_CLIENT_SECRET` | client secret do OAuth2 |
   | `DATABASE_URL` | a connection string do Neon |
4. Espere o deploy terminar (alguns minutos). Em **Logs** devem aparecer `Usando Postgres`, `Painel no ar em https://vantis-security….onrender.com` e `Conectado como V A N T I S - SECURITY`.
5. Copie o endereço que aparece no topo da página do serviço (`https://….onrender.com`).

### 3. Login do painel (Discord)
No [Developer Portal](https://discord.com/developers/applications) → seu app → **OAuth2 → Redirects**, adicione `https://SEU-ENDERECO.onrender.com/callback` (o endereço do passo anterior + `/callback`) e salve.

### 4. Manter acordado (UptimeRobot)
1. Entre em <https://uptimerobot.com> e crie uma conta grátis.
2. Clique em **New monitor** e preencha:
   - Tipo: **HTTP(s)**
   - URL: `https://SEU-ENDERECO.onrender.com/health`
   - Intervalo: **5 minutes**
3. Salve. Se o bot cair, o UptimeRobot também te avisa por e-mail.

### 5. Desligue o bot do seu PC
Feche o `npm start` local. Duas cópias com o mesmo token brigam entre si.

Toda vez que você der `git push` na branch `main`, o Render publica a versão nova sozinho.

**Se o login do painel falhar:** o redirect cadastrado no Discord precisa ser **exatamente** o endereço do Render + `/callback`, com `https` e sem barra extra.

## Verificação sem token
```powershell
npm run check
```
Carrega todos os módulos e valida a definição dos comandos.
