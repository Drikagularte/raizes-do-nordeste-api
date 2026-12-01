# Raízes do Nordeste — API de pedidos

Projeto acadêmico de back-end para uma rede de lanchonetes. A mesma API atende pedidos dos canais app, web, totem, balcão e retirada. Cada unidade tem seu próprio estoque. Ao criar um pedido, a API reserva os itens, calcula o total e aguarda a confirmação do pagamento. A equipe da unidade pode então registrar o preparo e a entrega.

O projeto usa TypeScript, Node.js, Express 5, Prisma 6 e SQLite. Os pagamentos são simulados localmente. A interface para explorar e testar a API no navegador é o Swagger UI.

## Primeira execução no Windows

Use **Node.js 22.12 ou superior na série 22**, com npm. A série 20 também atende às dependências a partir da versão 20.19. O SQLite funciona em arquivo local, sem um serviço de banco separado.

1. Abra a pasta que contém `package.json` no VS Code e selecione **Terminal → Novo Terminal**. No PowerShell, confirme as versões e crie a configuração local caso ainda precise dela.

   ```powershell
   node --version
   npm --version
   if (!(Test-Path .env)) { Copy-Item .env.example .env }
   ```

2. Abra o `.env` e confira `DATABASE_URL`. O valor de demonstração é `"file:./dev.db"`, que aponta para `prisma/dev.db`. Instale as versões do arquivo de dependências.

   ```powershell
   npm ci
   ```

3. **Em um banco novo ou descartável**, prepare os dados de demonstração. O comando gera o cliente Prisma, aplica as migrações e executa o *seed*. **O seed apaga os registros existentes no banco selecionado antes de inserir os exemplos**, inclusive pedidos, pagamentos e usuários. Se você já preparou o banco e quer continuar de onde parou, vá direto ao passo 4.

   ```powershell
   npm run setup
   ```

4. Inicie a API e deixe esse terminal aberto.

   ```powershell
   npm run dev
   ```

5. Abra o Swagger no navegador. Para verificar também a conexão com o banco, abra **outro terminal** e consulte `/health`. A resposta esperada tem `status` e `banco` iguais a `ok`, além de um `timestamp`. [Swagger UI](http://localhost:3000/docs) · [Saúde da API](http://localhost:3000/health) · [Contrato OpenAPI em execução](http://localhost:3000/openapi.json)

   ```powershell
   Invoke-RestMethod 'http://localhost:3000/health'
   ```

Nas próximas execuções, use `npm run dev`. O servidor recarrega as alterações em desenvolvimento. Para encerrá-lo, pressione **Ctrl+C** no terminal em que ele está rodando. No Linux ou macOS, use `cp -n .env.example .env` no primeiro passo. Os comandos npm são os mesmos.

## Primeiro pedido pelo PowerShell

Execute os três blocos abaixo **no mesmo terminal**, com a API ligada e os dados de demonstração carregados. O exemplo compra uma tapioca no Recife, aprova um pagamento simulado e consulta o pedido pelo ID que a API devolveu.

**1. Consultar o cardápio e entrar como cliente.** A unidade `1` é Recife. Seu cardápio é público. O login devolve o token necessário para criar o pedido.

```powershell
$baseUrl = 'http://localhost:3000'
$cardapio = Invoke-RestMethod "$baseUrl/unidades/1/cardapio"
$cardapio.itens | Select-Object -First 3

$credenciais = @{ email = 'cliente@raizes.com'; senha = 'Senha@123' } | ConvertTo-Json
$sessao = Invoke-RestMethod "$baseUrl/auth/login" -Method Post -ContentType 'application/json' -Body $credenciais
$cabecalhos = @{ Authorization = "Bearer $($sessao.accessToken)" }
```

**2. Criar o pedido.** No cenário inicial, o produto `1` é a tapioca de carne de sol com queijo coalho. Uma unidade custa R$ 24,90. A resposta traz o ID, o total e o status `AGUARDANDO_PAGAMENTO`.

```powershell
$compra = @{
    unidadeId = 1
    canalPedido = 'APP'
    itens = @(@{ produtoId = 1; quantidade = 1 })
} | ConvertTo-Json -Depth 4

$pedido = Invoke-RestMethod "$baseUrl/pedidos" -Method Post -Headers $cabecalhos -ContentType 'application/json' -Body $compra
$pedido | Select-Object id, status, total
```

**3. Confirmar o pagamento e conferir o resultado.** A simulação `APROVADO` leva o pedido para `PAGO`. Cada nova execução do bloco de criação abre outro pedido e consome estoque de demonstração.

```powershell
$cobranca = @{ pedidoId = $pedido.id; simulacao = 'APROVADO' } | ConvertTo-Json
$resultado = Invoke-RestMethod "$baseUrl/pagamentos" -Method Post -Headers $cabecalhos -ContentType 'application/json' -Body $cobranca
$resultado.pagamento | Select-Object pedidoId, status, valor
Invoke-RestMethod "$baseUrl/pedidos/$($pedido.id)" -Headers $cabecalhos | Select-Object id, status, total
```

Para fazer o mesmo no navegador, abra `POST /auth/login` no Swagger, clique em **Try it out**, informe as credenciais e clique em **Execute**. Copie o valor de `accessToken`, abra **Authorize** e cole apenas o token no campo `bearerAuth`. Depois, use `POST /pedidos`, `POST /pagamentos` e `GET /pedidos/{id}` na mesma sequência.

## Contas de demonstração

O seed cria sete usuários com a senha de demonstração **`Senha@123`**. Use contas de perfis diferentes para percorrer as etapas do atendimento. [Dados iniciais do projeto](prisma/seed.ts)

| Perfil | E-mail | O que experimentar |
|---|---|---|
| Cliente | `cliente@raizes.com` | Criar e pagar pedidos. Começa com 500 pontos e consentimento para fidelidade. |
| Cliente | `cliente.semconsentimento@raizes.com` | Verificar as regras de fidelidade sem consentimento. |
| Cozinha | `cozinha.recife@raizes.com` | Avançar um pedido pago do Recife para `EM_PREPARO` e depois `PRONTO`. |
| Atendente | `atendente.recife@raizes.com` | Registrar a entrega de um pedido pronto do Recife. |
| Gerente | `gerente.recife@raizes.com` | Consultar e movimentar o estoque do Recife. |
| Gerente | `gerente.fortaleza@raizes.com` | Verificar o acesso limitado à unidade de Fortaleza. |
| Administrador | `admin@raizes.com` | Administrar o catálogo, os funcionários e consultar a auditoria. |

A mudança de etapa usa `PATCH /pedidos/{id}/status` com um corpo como `{"status":"EM_PREPARO"}`. O pagamento aprovado registra a etapa `PAGO` automaticamente. Para ver quem realizou cada transição, consulte `GET /pedidos/{id}/historico`.

## Testes com Vitest e Postman

| Comando | Quando usar | Resultado |
|---|---|---|
| `npm run typecheck` | Para conferir os tipos do projeto | Verificação estática do TypeScript. |
| `npm test` | Para rodar os testes unitários e de integração HTTP | O Vitest usa Supertest e recria `prisma/test.db` com migrações e seed. Pode ser executado com o servidor desligado. |
| `npm run test:coverage` | Para medir a cobertura da suíte | Resumo no terminal e relatório navegável em `coverage/index.html`. |
| `npm run test:postman` | Com a API ligada e um banco de demonstração preparado | O Newman executa a coleção pela rede, exibe as verificações no terminal e altera os dados da API acessada. |

Para usar o aplicativo Postman, importe os dois arquivos abaixo, selecione o ambiente **Raízes do Nordeste - Local** e execute a coleção inteira na ordem fornecida. Os primeiros logins preenchem os tokens usados nas requisições seguintes. Se você alterou a porta ou o segredo do webhook, ajuste `baseUrl` e `webhookSecret` no ambiente correspondente.

- [Coleção de requisições](postman/raizes-do-nordeste.postman_collection.json)
- [Ambiente local](postman/raizes-do-nordeste.postman_environment.json)

## Compilação e manutenção

Para executar a versão compilada, prepare o `.env` e o banco como na primeira execução. Encerre o servidor de desenvolvimento antes de usar a mesma porta.

```sh
npm run build
npm start
```

O build gera o cliente Prisma e compila o TypeScript em `dist/`. O comando `npm start` inicia `dist/server.js`. Depois de mudar o código-fonte, refaça o build para atualizar essa versão.

| Comando | Efeito no banco configurado em `DATABASE_URL` |
|---|---|
| `npm run db:deploy` | Aplica migrações versionadas pendentes. Use quando precisar atualizar o esquema de um banco existente sem recarregar os dados de exemplo. |
| `npm run db:migrate` | Executa o fluxo de migração de desenvolvimento do Prisma ao editar o esquema. |
| `npm run db:seed` | Apaga os dados atuais e repõe o cenário de demonstração com IDs previsíveis. |
| `npm run db:reset` | Força a recriação do banco, com perda dos dados existentes, e reaplica as migrações. |
| `npm run lgpd:retencao` | Exclui auditorias anteriores ao prazo configurado, refresh tokens expirados e tokens revogados há mais de 30 dias. Exibe as quantidades removidas. |

Com a API ligada, um processo verifica a cada minuto se há reservas de pedidos ou pagamentos pendentes a expirar. A rotina de retenção da tabela acima é executada separadamente. [Rotina de retenção](scripts/aplicar-retencao.ts)

## Configuração local

Os valores abaixo vêm do arquivo de exemplo. Reinicie a API depois de editar o `.env`. As contas e os segredos do exemplo servem à demonstração local. [Modelo de configuração](.env.example)

| Variável | Padrão no exemplo | Uso |
|---|---|---|
| `NODE_ENV` / `PORT` | `development` / `3000` | Ambiente de execução e porta HTTP. |
| `DATABASE_URL` | `file:./dev.db` | Arquivo SQLite, com caminho relativo à pasta do esquema Prisma. |
| `JWT_SECRET` / `PAYMENT_WEBHOOK_SECRET` | Definidos no modelo | Assinatura dos tokens de acesso (mínimo de 32 caracteres) e verificação do webhook (mínimo de 8), respectivamente. |
| `JWT_EXPIRES_IN` / `REFRESH_TOKEN_DAYS` | `3600` / `7` | Validade do token de acesso em segundos e do token de renovação em dias. |
| `BCRYPT_ROUNDS` | `10` | Custo do hash de senha, de 4 a 15. |
| `PAYMENT_TIMEOUT_MS` / `PAYMENT_MAX_RETRIES` | `2000` / `2` | Tempo limite por tentativa e quantidade de novas tentativas em falhas transitórias do gateway. |
| `PEDIDO_EXPIRACAO_MINUTOS` / `PAGAMENTO_PENDENTE_EXPIRACAO_MINUTOS` | `30` / `30` | Prazos para expirar a reserva de pedido e o pagamento pendente. |
| `AUDIT_RETENTION_DAYS` / `LOG_LEVEL` | `365` / `info` | Prazo de retenção dos registros de auditoria e nível de detalhe dos logs. |

## Onde encontrar cada parte

| Local | Conteúdo |
|---|---|
| [src/app.ts](src/app.ts) e [src/server.ts](src/server.ts) | Montagem do Express, registro das rotas, Swagger, inicialização HTTP e rotina de expiração. |
| [src/api](src/api) | Rotas HTTP, validação com Zod, autenticação, documentação e respostas de erro. |
| [src/application](src/application) e [src/domain](src/domain) | Serviços que coordenam os casos de uso e regras de pedidos, estoque, promoções e fidelidade. |
| [src/infrastructure](src/infrastructure) | Acesso ao banco, gateway de pagamento simulado, tokens, senhas e auditoria. |
| [prisma](prisma) | Esquema do banco, migrações versionadas e dados de demonstração. |
| [tests/unit](tests/unit) e [tests/e2e](tests/e2e) | Testes das regras de negócio e dos fluxos completos pela API. |
| [Diagramas](docs/diagramas) e [relatório acadêmico em PDF](4567070_Projeto_Back_End.PDF) | Arquitetura, modelo de dados, sequências de operação e relatório do projeto. |
| [docs/openapi.json](docs/openapi.json) | Cópia do contrato para consulta offline. Com a API ligada, `/openapi.json` reflete as rotas carregadas. |

## Problemas frequentes

| Sintoma | O que conferir |
|---|---|
| O PowerShell informa que a execução de `npm.ps1` foi bloqueada | Use `npm.cmd` no lugar de `npm`, por exemplo `npm.cmd ci` e `npm.cmd run dev`. |
| A inicialização informa “Variáveis de ambiente inválidas” | Confira o `.env` na raiz, a URL do banco e o comprimento mínimo dos dois segredos. |
| O primeiro setup falha com `Schema engine error` no Windows | Se `$env:RUST_LOG` estiver definido como `warn`, remova a variável apenas da sessão atual com `Remove-Item Env:RUST_LOG`. Confira o destino em `DATABASE_URL` antes de repetir o setup no banco de demonstração. |
| O Prisma informa que uma tabela não existe | Confira `DATABASE_URL` e aplique as migrações com `npm run db:deploy`. Para uma primeira instalação descartável com usuários de exemplo, use `npm run setup`. |
| O servidor retorna `EADDRINUSE` | Encerre a instância que já está usando a porta ou altere `PORT` no `.env`. Atualize também a URL usada no navegador, no PowerShell e no Postman. |
| Uma requisição retorna `401` ou `403` | Para `401`, confira as credenciais ou renove o login. Para `403`, confira se o perfil tem permissão para a operação. |
| O Newman informa erro de conexão | Confira se `GET /health` responde na mesma `baseUrl` do ambiente Postman e mantenha a API aberta em outro terminal. |
| `docs:endpoints` ou `openapi:export` falha por arquivo ausente | Os comandos ainda constam no `package.json`, mas seus scripts foram removidos desta cópia. Para consultar o contrato, abra `/docs` ou `/openapi.json` com a API em execução. |
