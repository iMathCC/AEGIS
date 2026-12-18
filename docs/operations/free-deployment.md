# Publicação gratuita no `workers.dev` (R$ 0)

Este runbook cobre a publicação do Personal OS **somente com recursos gratuitos da Cloudflare**, no endereço
`https://<worker-name>.<account-subdomain>.workers.dev`. A decisão de custo recorrente R$ 0 é permanente: se um
recurso necessário deixar de caber no plano gratuito, **pare e peça autorização** — nunca faça fallback automático
para um plano pago.

Estado atual: a conta Cloudflare foi autenticada via OAuth, o subdomínio `imathscc` está ativo e o Worker
`personal-os` foi publicado em `https://personal-os.imathscc.workers.dev` (Delivery 8, versão
`62f512ad-8778-4622-a787-979b3d5499be`). O D1 `personal-os` existe com as migrations `0000`–`0003` aplicadas; a migração aditiva `0004` da Entrega 13 foi validada localmente e ainda não foi aplicada em produção. O parágrafo anterior é o registro histórico da publicação: as mudanças das Entregas 13 a 17, inclusive `0004`–`0008`, permanecem preparadas localmente, **sem aplicação remota**. O Worker publicado continua na versão da Entrega 10.
Os três segredos estão configurados **somente no Worker remoto**; valores não são registrados aqui nem no Git.
O plano Free foi confirmado pelo usuário no Dashboard. A configuração efetiva
`apps/api/wrangler.production.toml` (gitignored) contém o UUID real do D1 e `RP_ID`/`ORIGIN` do hostname publicado.
O estado detalhado da Entrega 9 — incluindo hardening local ainda não publicado — está na §15.

## 1. Arquitetura de publicação gratuita

```
Navegador / PWA  --HTTPS-->  workers.dev (rota gratuita do Worker "personal-os")
                              ├── assets estáticos (apps/web/dist): SPA + shell da PWA
                              └── /api/* no mesmo Worker: Hono + D1 (binding "DB")
```

- **Um único Worker** (`name = "personal-os"`, `workers_dev = true`) serve frontend e API. Não há microsserviços,
  filas, segundo Worker, domínio próprio, DNS, certificado próprio, R2, KV, Durable Objects nem provedores externos.
- `apps/api/wrangler.toml` é o **modelo** com placeholders. `npm run deploy:prepare` gera a config efetiva
  (modo `0600`, gitignored) e `npm run deploy:check` valida placeholders, bindings, assets e observabilidade.
- Assets: `directory = "../web/dist"`, `not_found_handling = "single-page-application"` e
  `run_worker_first = ["/api/*"]`. A API passa primeiro pelo Worker; deep links caem no `index.html`.
- Segurança: CSP e headers rígidos permanecem; respostas de API usam `Cache-Control: no-store, no-cache,
  must-revalidate`; a PWA precacheia somente o shell. Cookie de sessão `__Host-pos_session` com `Secure`, `HttpOnly`
  e `SameSite` apropriado; toda mutação exige sessão + CSRF.
- **WebAuthn neste endereço:** `workers.dev` consta na Public Suffix List. Portanto, o domínio registrável é o
  hostname completo de três rótulos. Use `RP_ID = personal-os.<subdominio>.workers.dev` (hostname completo, sem
  esquema, porta ou caminho) e `ORIGIN = https://personal-os.<subdominio>.workers.dev` (exato, HTTPS, sem `/` final,
  query ou fragmento). Não use apenas `<subdominio>.workers.dev` como RP ID.
- A validação é rigorosa e não foi flexibilizada: `expectedRPID` vem de `RP_ID`, `expectedOrigin` da lista exata
  derivada de `ORIGIN`, com `requireUserPresence` e `requireUserVerification`. Credenciais ficam vinculadas ao RP ID:
  **decida o hostname definitivo antes do primeiro cadastro de passkey**. Trocá-lo depois exige re-registro.

## 2. Como autenticar o Wrangler

No terminal do usuário (nunca cole credenciais no chat nem as grave no repositório):

```bash
npx wrangler login
npx wrangler whoami
```

`login` abre o navegador para autorizar o CLI; `whoami` confirma a conta ativa. Para automação sem navegador, use
variáveis de ambiente injetadas pelo shell/CI (fora do Git):

```bash
export CLOUDFLARE_API_TOKEN='<token-com-permisso-minima>'
export CLOUDFLARE_ACCOUNT_ID='<account-id>'
npx wrangler whoami --json     # saída local: contém identificadores da conta
```

Não compartilhe a saída de `whoami --json`, tokens ou IDs em relatórios, issues ou commits. Se `whoami` falhar,
interrompa as etapas remotas; nada neste runbook precisa de token para ser lido ou preparado localmente.

## 3. Como verificar o plano Free

Sem alterar nada na conta:

1. Abra o [Cloudflare Dashboard](https://dash.cloudflare.com/) → página inicial da conta.
2. Confira o selo de plano da conta: deve ser **Free**, sem assinatura de Workers Paid nem outros planos pagos.
3. Em **Billing / Plan**, confirme que não há método de pagamento, renovação paga nem upgrade pendente.
4. Não clique em botões de upgrade, não adicione cartão e não habilite Billing.

Se a conta não estiver no Free, **pare**: a publicação com R$ 0 não é possível naquele estado. Não faça downgrade,
compra ou alteração de cobrança sem autorização explícita.

## 4. Como habilitar e conferir `workers.dev`

1. Dashboard → **Workers & Pages** → ao lado de **Your subdomain**, confira o subdomínio da conta (`Change` apenas
   se for necessário e autorizado). Anote o valor localmente; não publique identificadores da conta.
2. O nome do Worker vem de `name = "personal-os"` no `wrangler.toml`. A rota resultante será
   `https://personal-os.<subdominio>.workers.dev`. O nome precisa ter no máximo 63 caracteres, usar apenas letras,
   números e hífens, e não começar/terminar com hífen. Se o nome estiver ocupado, escolha outro antes de gerar a
   config e ajuste `name` no modelo — o `database_name` do D1 permanece `personal-os`.
3. Confira a disponibilidade sem criar nada: o próprio `npx wrangler deploy --dry-run` valida o bundle e os bindings;
   a disponibilidade real do nome e do subdomínio só é confirmada no deploy autorizado.
4. Após o deploy (autorizado), teste `curl -i https://personal-os.<subdominio>.workers.dev/api/v1/health` com um
   User-Agent descritivo. O `workers.dev` aplica Browser Integrity Check gerenciado pela Cloudflare, que não pode
   ser desligado pelo projeto; clients automatizados com User-Agent genérico podem receber `1010` antes do Worker.
5. Atenção: desativar a rota apenas no Dashboard e manter `workers_dev = true` no arquivo faz a rota voltar no
   próximo deploy (ver §14).

## 5. Como preparar as variáveis de produção

RP_ID e ORIGIN são públicos, mas **estruturantes**: devem ser os definitivos antes do primeiro cadastro de passkey.
O `D1_DATABASE_ID` vem da criação autorizada do banco (§7).

```bash
export RP_ID=personal-os.<subdominio>.workers.dev
export ORIGIN=https://personal-os.<subdominio>.workers.dev
export D1_DATABASE_ID=<uuid-retornado-por-wrangler-d1-create>

npm run deploy:prepare
npm run deploy:check
npx wrangler deploy --config apps/api/wrangler.production.toml --dry-run
```

`deploy:prepare` rejeita placeholders, RP_ID local, ORIGIN HTTP, host diferente do RP_ID, caminhos/query/fragmento e
UUID inválido. O arquivo gerado é gitignored; nunca comite `wrangler.production.toml`, `.dev.vars` ou `.env*`.

Valores **sintéticos** usados nesta preparação (somente para validação, jamais para passkeys reais):
`RP_ID=personal-os.example.workers.dev`, `ORIGIN=https://personal-os.example.workers.dev` e
`D1_DATABASE_ID=3f5d8c2a-7b19-4c33-9f0e-2a6b8d4e1c70`. `deploy:check` e `--dry-run` passaram com eles.

## 6. Como configurar os secrets com `wrangler secret put`

Os três segredos obrigatórios declarados em `[secrets].required` devem existir no Worker remoto antes de tráfego
real. Gere cada valor localmente e cole quando o comando pedir (não use valores de exemplo em produção):

```bash
openssl rand -base64 32    # executar 3 vezes: um valor para cada secreto

npx wrangler secret put SETUP_TOKEN --config apps/api/wrangler.production.toml
npx wrangler secret put CSRF_SECRET --config apps/api/wrangler.production.toml
npx wrangler secret put IP_HASH_SALT --config apps/api/wrangler.production.toml
```

- Nunca defina esses nomes em `[vars]`; `deploy:check` falha se encontrá-los no arquivo.
- `SETUP_TOKEN` é de bootstrap: após criar o usuário, rotacione-o e registre a data em local seguro.
- Criar ou modificar secrets na Cloudflare exige autorização explícita; esta tarefa não executou nenhum desses
  comandos contra a conta remota.

## 7. Como criar D1 somente após autorização

A aplicação usa **um** banco D1 chamado `personal-os`. Com autorização explícita:

```bash
npx wrangler d1 create personal-os
```

O comando retorna o `database_id`; use-o em `D1_DATABASE_ID` (§5) e gere novamente a config. Não crie bancos
adicionais, réplicas, backups remotos em R2 nem recursos pagos. O ID real não deve aparecer em documentação, commits ou
relatórios. Nesta preparação nenhum banco remoto foi criado.

## 8. Como executar migrations

Localmente, as migrations `0000`–`0004` já foram validadas do zero e em upgrade (drills das Entregas 6 e 13). A
aplicação em banco vazio usa esta ordem: `0000` → `0001` → `0002` → `0003` → `0004`.

Somente com autorização e após a criação do D1 remoto, em workflow separado e aprovado:

```bash
npx wrangler d1 migrations apply DB --remote --config apps/api/wrangler.production.toml

# Conferência somente leitura (ainda exige conta autenticada):
npx wrangler d1 execute DB --remote --config apps/api/wrangler.production.toml \
  --command "SELECT name FROM d1_migrations ORDER BY name;"
```

Nunca edite uma migration já aplicada; correções viram uma nova migration. Nunca use `DB_TEST` em produção. Nesta
preparação nenhuma migration remota foi aplicada.

## 9. Como realizar o deploy

Pré-condições locais (todas executáveis sem recursos remotos):

```bash
npm ci
npm run check
npm run test:integration
npm run backup:drill
npm audit --audit-level=high
npm run deploy:check
```

Com a conta autenticada, os segredos definidos, o D1 criado e as migrations aplicadas — e **após autorização
explícita para publicar**:

```bash
npm run deploy
```

`npm run deploy` roda `deploy:check` + `build` + `wrangler deploy --config apps/api/wrangler.production.toml`. Não
configure `routes`, `custom_domains`, `zone_id` nem DNS: a rota `workers.dev` já vem de `workers_dev = true`. O
`--dry-run` desta preparação confirmou os bindings `DB`, `ASSETS`, `APP_VERSION`, `RP_ID`, `RP_NAME` e `ORIGIN` e
leu 14 arquivos de assets. Nenhum deploy público foi executado aqui.

## 10. Como validar login, passkeys, sessões, recuperação e PWA

Validação em produção (somente após o deploy autorizado):

1. **Health e headers:** `curl -i https://personal-os.<subdominio>.workers.dev/api/v1/health` → 200, envelope
   `{ data, meta }`, `Cache-Control: no-store, no-cache, must-revalidate` e CSP sem relaxamento. Confirme que a
   URL é exatamente o `ORIGIN` configurado.
2. **Setup:** use `SETUP_TOKEN` uma vez pela interface; em seguida rotacione o token. Não registre passkeys com a
   config sintética destes testes.
3. **Passkeys:** registre em dispositivo real; confirme nas opções de `navigator.credentials.create` que `rp.id`
   é o hostname completo e que a origem da requisição é exata. Teste login no mesmo dispositivo e, se aplicável,
   em outro com sincronização de passkeys; verifique falha de origem/RP ID diferente (não deve autenticar).
4. **Sessões e CSRF:** confirme `__Host-pos_session` com `Secure`/`HttpOnly`/`SameSite`, expiração e limite de
   sessões ativas; toda mutação com Origin ausente/diferente ou CSRF inválido deve ser rejeitada.
5. **Recuperação:** gere códigos de recuperação, armazene-os fora do repositório e teste o fluxo. Eles **não** entram
   no backup lógico (§13).
6. **PWA:** instale o app, abra deep links, ative offline e recarregue — o shell abre, mas nenhuma resposta de API
   é servida do cache; não há escrita offline. Confira foco/teclado e 360–1920 px.
7. **Auditoria:** mutações devem aparecer no `audit_log` com proveniência (`source_id`, `confidence` quando aplicável,
   `algorithm_version` em cálculos).

## 11. Como monitorar limites gratuitos

| Recurso | Limite Free relevante | Comportamento ao exceder | Onde conferir |
| --- | --- | --- | --- |
| Workers | 100.000 requisições/dia (reset 00:00 UTC); 10 ms CPU/invocação; 50 subrequests/requisição | Erro `1027` (dia), `1102` (CPU) ou falha de subrequest. **Não gera cobrança** | Dashboard → Worker → Metrics/Errors; `npx wrangler tail` |
| Assets estáticos | Requisições gratuitas e ilimitadas; 20.000 arquivos/versão; 25 MiB por arquivo | Deploy falha se exceder contagem/tamanho; tráfego não cobra | Dashboard → Worker → Assets |
| D1 | 5 M linhas lidas/dia; 100.000 linhas escritas/dia; 500 MB por banco; 5 GB por conta; 10 bancos; 50 queries/invocação | API D1 retorna erro; reset 00:00 UTC; **upgrade não é automático** | Dashboard → D1 → `personal-os` → Metrics > Row Metrics |
| Workers Logs (até 01/12/2026) | 200.000 eventos/dia; 3 dias de retenção | Eventos excedentes deixam de ser registrados | Dashboard → Worker → Logs |
| Observability Free (desde 01/12/2026) | 0,5 GB/dia de ingestão; 7 dias de retenção; storage adicional sem cobrança | Ingestão para até o limite e retoma às 00:00 UTC; não há compra de ingestão extra no Free | Dashboard → Observability |
| Billing | Nenhum plano pago contratado | Qualquer tentativa de upgrade exige decisão humana | Dashboard → Billing / Plan |

O consumo real em produção ainda não foi medido; as medições locais da Entrega 6 estão em
[local-measurements.md](local-measurements.md). Ao usar `wrangler tail`, filtre e nunca registre cookies, tokens,
notas, valores financeiros ou dados de saúde.

## 12. Como evitar cobranças

Classificação de todos os serviços e recursos auditados:

| Recurso | Uso no Personal OS | Classe | Limite/condição que protege o R$ 0 |
| --- | --- | --- | --- |
| Workers | 1 Worker, API + roteamento | Gratuito dentro das cotas | 100 k req/dia, 10 ms CPU; excesso = erro, nunca fatura |
| Workers Static Assets | Frontend, PWA, `_headers` | Gratuito com limites | Requisições ilimitadas; 20 k arquivos/versão; 25 MiB/arquivo |
| D1 | 1 banco `personal-os`, migrations 0000–0004 validadas localmente (0004 pendente em produção) | Gratuito dentro das cotas | 5 M leituras e 100 k escritas/dia, 500 MB/banco, 5 GB/conta, 10 bancos |
| Workers Logs / Observability | Logs estruturados, `invocation_logs = false`, traces desligados | Gratuito com limites ou condições | 200 k eventos/3 dias até 01/12/2026; 0,5 GB/7 dias depois; sem upgrade pago |
| Workers KV | **Não usado** | Gratuito com limites | Não criar namespace; inclusion no Free não autoriza uso descuidado |
| R2 | **Não usado** (backups ficam em arquivos locais) | Gratuito com limites, mas evitado | Não criar bucket; backup remoto só com autorização |
| Durable Objects, Queues, Vectorize, Containers, Logpush, Hyperdrive, Pages Functions | **Não usados** | Pago ou potencialmente cobrável | Nunca habilitar; nenhum binding no config |
| Domínio, DNS, certificado próprio, Custom Domain | **Não usados** | Pago (domínio) / potencialmente cobrável | `workers_dev = true`; não comprar domínio nem configurar DNS |
| Workers Paid / Billing | **Não contratado** | Pago | Não habilitar Billing, cartão, upgrade ou spending automático |
| IA externa / APIs de terceiros | **Não usadas** | Potencialmente cobrável | Nenhuma chave, nenhum provedor; app funciona sem IA |
| Build e deploy local (`npm`, `wrangler`) | Usado | Gratuito | Nenhum CI pago contratado; `deploy` usa apenas Wrangler gratuito |

Regras operacionais:

- Manter a conta no plano **Free** e sem método de pagamento; não aceitar upgrades sugeridos pelo Dashboard.
- Não criar recursos fora da tabela acima; todo novo binding/dependência passa por justificativa e ADR.
- Exceder cota no Free produz **erro na aplicação**, nunca cobrança automática. Não existe fallback para plano pago.
- Configurar um *Workers spending limit* seria uma proteção adicional, mas é alteração remota da conta: somente com
  autorização e sem habilitar Billing.
- O sistema não envia dados para IA externa nem executa recomendações automáticas.

## 13. Como fazer backup e restore

Procedimento completo e evidências do drill em [restore-drill.md](restore-drill.md) e [ADR-0010](../decisions/0010-backup-e-exportacao.md).

```bash
npm run backup:drill                                  # isolado, sem dados reais
npm run backup:d1 -- --out backups/meu-backup         # backup lógico local
npm run backup:d1 -- --mode remote --allow-remote \
  --config apps/api/wrangler.production.toml --out backups/remoto   # exige autorização
npm run restore:d1 -- --from backups/meu-backup       # somente em banco vazio
```

- Allowlist de 22 tabelas de domínio/auditoria (inclui `goal_milestones` desde a Entrega 13, as cinco tabelas de execução desde a Entrega 14 e `weekly_reviews` desde a Entrega 15); `schema.sql` + `manifest.json` com SHA-256 e contagens.
- **Não** entram no backup: `sessions`, `recovery_codes`, `recovery_tokens`, `auth_challenges`, `idempotency_keys`
  e `rate_limits`. O usuário guarda os códigos de recuperação separadamente.
- D1 Free oferece Time Travel de 7 dias como complemento; usar restore remoto é operação potencialmente destrutiva e
  exige autorização, exportação prévia e confirmação.
- Repetir o drill trimestralmente e após qualquer mudança de schema. Nenhum backup remoto foi criado nesta tarefa.

## 14. Como desativar a publicação

Somente com autorização explícita e **depois** de exportar/backup confirmado:

1. Dashboard → **Workers & Pages** → Worker `personal-os` → **Settings** → **Domains & Routes** → `workers.dev` →
   **Disable**. Isso remove a URL pública, mas mantém version/preview URLs e o banco.
2. Para que a desativação sobreviva a um novo deploy, ajuste o modelo `apps/api/wrangler.toml` para
   `workers_dev = false`, rode `npm run deploy:prepare` e `npm run deploy:check`. Se o Dashboard estiver desativado
   e o arquivo continuar `workers_dev = true`, o próximo deploy reativa a rota.
3. Para encerrar de fato (destrutivo, irreversível sem backup):
   `npx wrangler delete personal-os --config apps/api/wrangler.production.toml`.
4. Para remover o banco (destrutivo; exige confirmação e export): `npx wrangler d1 delete personal-os`.
5. Rotacione `SETUP_TOKEN` e quaisquer segredos que tenham circulado; confirme que a conta permanece no Free e sem
   cobrança. A remoção do Worker remove também seus secrets.
6. Nenhuma dessas operações foi executada nesta preparação.

## 15. Estado da Entrega 9 — hardening local (sem deploy)

Esta seção registra o que foi preparado na Entrega 9 e **publicado na Entrega 10**. Até a Delivery 9 as mudanças
eram locais e a versão em produção era `62f512ad-8778-4622-a787-979b3d5499be`; o estado atual está na §16.

### 15.1 Política HSTS

- Valor adotado: `Strict-Transport-Security: max-age=15552000; includeSubDomains` (180 dias, acima do mínimo de
  seis meses da [SECURITY.md](../SECURITY.md)). **Sem `preload`** — a inclusão na lista do navegador é difícil de
  reverter e exigiria decisão separada.
- `includeSubDomains` é seguro aqui porque o hostname é dedicado (`personal-os.imathscc.workers.dev`) e não há
  outros subdomínios sob ele cuja política seria alterada. Não há domínio customizado na conta para este Worker.
- **Antes:** `/api/v1/health` e demais rotas da API já emitiam HSTS (o middleware `secureHeaders()` do Hono 4.13
  usa exatamente esse valor por padrão), mas o HTML e os assets servidos pelo Static Assets **não** emitiam — as
  regras em `apps/web/public/_headers` não continham a diretiva. A resposta HTML em produção confirmou a ausência.
- **Depois (publicado na Entrega 10):** `Strict-Transport-Security` consta em `apps/web/public/_headers` (aplicável a
  HTML e assets) e o Worker aplica o middleware `hsts` globalmente, cobrindo também `notFound` e erros que não
  passam pelos middlewares restritos a `/api/v1/*`. Nenhum header existente (CSP, `X-Content-Type-Options`,
  `Referrer-Policy`, `Cache-Control`, etc.) foi removido. Conferido em produção em `/`, health, 401, 403, 404 e
  asset estático.
- Evidência: `apps/api/test/security-headers.test.ts` cobre health, erro 403 e rota inexistente;
  `scripts/check-production-config.mjs` falha se `apps/web/dist/_headers` não contiver a diretiva.

### 15.2 Política de Preview URLs

- `preview_urls = false` foi adicionado ao modelo `apps/api/wrangler.toml` e está presente na config efetiva
  gerada. A versão instalada do Wrangler (4.166.0) suporta a propriedade.
- O objetivo é reduzir a superfície pública: URLs de preview temporárias de branches não são necessárias para
  uso pessoal. `workers_dev = true`, a URL principal, `RP_ID` e `ORIGIN` permanecem inalterados; nenhum domínio
  customizado foi criado e o roteamento de assets não mudou.
- **Efeito remoto aplicado na Entrega 10:** o deploy com `preview_urls = false` não emitiu o aviso que apareceu na
  Delivery 8 (“Because your 'workers.dev' route is enabled and your 'preview_urls' setting is not in your
  wrangler.production.toml, Preview URLs will be enabled for this deployment by default”). `workers_dev = true` e
  a URL principal seguem intactos.

### 15.3 Diagnóstico de CPU

- Amostra da Delivery 8: p50 ≈ 6,2 ms, p99 ≈ 16,1 ms em **15 requisições**, zero erros `1102`. O painel usa
  GraphQL em µs; os valores convertidos para ms são estimativas amostradas, não medição de billing nem prova de
  violação do limite de 10 ms/invocação.
- Revisão de código (sem carga em produção): os trabalhos síncrono/criptográfico relevantes são `crypto.randomUUID`
  por request, SHA-256 do IP em toda requisição, SHA-256 do token de sessão quando há cookie, HMAC-SHA-256 de CSRF
  em mutações, `JSON.parse`/Zod no corpo e verificação ECDSA P-256 **apenas** em `setup/verify`, `login/verify` e
  `recovery/register/verify`. Não há `SELECT *` em produção; as consultas usam colunas explícitas e índices.
- Inicialização estática (Hono, Zod, `@simplewebauthn/server`, dialect do Drizzle) é paga no cold start. É uma
  explicação plausível para um p99 alto em amostra pequena, **não uma causa comprovada**.
- Com 15 amostras, p99 equivale praticamente ao máximo: um único cold start explica 16,1 ms. O único instrumento
  do app mede latência de parede (`durationMs`), não CPU por rota, e não há medição de CPU p95 publicada.
  Amostragem adaptativa do painel não é verificável daqui.
- **Conclusão:** não há evidência suficiente para otimizar. Nenhuma mudança de performance foi feita; o gate de CPU
  do roadmap permanece aberto. Observações documentadas para medição futura: a validação de sessão roda em rotas
  públicas quando há cookie e `/auth/me` pode emitir 9 instruções SQL se o refresh de `last_seen` disparar
  (não se sabe se `batch()` conta como um span no explorer local).

### 15.4 Estado da validação da autenticação em produção

Executado contra `https://personal-os.imathscc.workers.dev` **sem registrar passkey e sem conhecer `SETUP_TOKEN`**:

| Verificação | Resultado |
| --- | --- |
| `GET /` (HTML publicado) | 200; HSTS ausente antes da correção (ver §15.1) |
| `GET /api/v1/health` | 200; HSTS presente |
| `GET /api/v1/auth/csrf` | 200; emite `pos_vid` e `pos_csrf`, nenhum cookie de sessão |
| `POST /auth/setup/options` com `X-Setup-Token` inválido | 403 `FORBIDDEN` — token não vazou, nenhuma challenge criada |
| `POST /auth/login/options` | 200; `rpId = personal-os.imathscc.workers.dev`, `userVerification = required`, 0 credenciais (conta ainda não existe) |
| `GET /auth/me` sem sessão | 401 `UNAUTHENTICATED` |
| `POST /auth/recovery/verify` com código inválido | 400 `VALIDATION_ERROR`; nenhuma sessão criada |
| Cookie `__Host-pos_session` | **não** emitido em nenhum probe |

O hostname publicado é compatível com WebAuthn (RP ID completo de três rótulos, conforme §1). **Não foi possível
validar o registro real sem criar credencial** — isso exige autorização explícita e o valor de `SETUP_TOKEN`.
Localmente, a jornada completa foi executada com autenticador virtual: Chromium 7/7 testes (incluindo setup, login,
estudos, logout, revogação e recuperação) e Firefox 6/6 + 1 skip (o autenticador virtual via CDP só existe no
Chromium). O teste E2E depende de `npm run test:e2e:env -- --reset` + servidor local ativo em
`https://localhost:8788`; sem o servidor, os testes falham com `ECONNREFUSED`.

### 15.5 Limitações conhecidas de produção

- A versão publicada **não contém** HSTS em HTML/assets nem `preview_urls = false` (§15.1, §15.2).
- Não há passkey registrada nem conta criada em produção; o fluxo real de primeiro acesso segue pendente.
- O valor de `SETUP_TOKEN` não foi preservado localmente após o bootstrap; ele existe apenas no Worker remoto.
  Para o primeiro acesso será necessário recuperá-lo de forma segura ou rotacioná-lo (rotação é mudança de segredo
  e exige autorização).
- A API de billing retorna `403 / erro 10000`, então método de pagamento/cobrança automática não é verificável
  por API; o plano Free foi confirmado pelo usuário no Dashboard.
- Divergências documentais corrigidas nesta entrega: `requestOrigin()` usa `Referer` como fallback apenas na
  comparação de origem (o token CSRF continua obrigatório) e o rate limit por usuário ainda não cobre `/studies/*`
  (ver [SECURITY.md](../SECURITY.md) §2.4 e §2.5).
- `recoveryVerify` revoga sessões no D1 mas não emite `clearSessionCookie`; o frontend trata o 401 resultante e
  limpa caches/CSRF. `loginOptions` com zero credenciais e mensagens distintas em `loginVerify` são oráculos
  limitados, mitigados pelo rate limit por IP.

### 15.6 Procedimento de deploy seguro (somente após autorização)

1. Confirmar que as mudanças locais foram revisadas e que os testes estão verdes (`npm run check`, integração D1,
   `npm run deploy:check`, dry-run, E2E local) e registrar o HEAD exato.
2. Fazer backup lógico local do D1 (`npm run backup:d1`) e conferir o manifesto/_SHA-256_. Nenhum restore é feito.
3. Gerar a config efetiva com `npm run deploy:prepare` (RP_ID/ORIGIN/UUID já conhecidos) e validar com
   `npm run deploy:check`. Conferir que `preview_urls = false` e `workers_dev = true` estão presentes.
4. `npx wrangler deploy --config apps/api/wrangler.production.toml --dry-run` como última checagem local.
5. **Somente com autorização explícita:** `npm run deploy`. Não criar recursos, não alterar migrations, não tocar
   em segredos, não fazer push.
6. Após publicar: verificar HTML e API com `curl -D`, confirmar HSTS em ambos, checar o aviso de Preview URLs no
   output, validar `/api/v1/health` e `/auth/csrf`, e registrar a nova versão retornada pelo Wrangler.
7. **Não** registrar passkey real sem autorização separada e sem o `SETUP_TOKEN` disponível de forma segura.

### 15.7 Rastreabilidade Git ↔ versão publicada

| Item | Valor |
| --- | --- |
| HEAD local (antes desta entrega) | `414d8fe46cf0557ecb892759bf2740c051d85690` |
| `origin/main` real (`git ls-remote`) | `19c0571467bba93af3adff5a82a141cefdec3f1f` |
| Divergência | `9 0` — nove commits apenas locais, **nenhum** commit exclusivo remoto |
| Merge-base | `19c0571467bba93af3adff5a82a141cefdec3f1f` |
| Versão publicada (Delivery 8) | `62f512ad-8778-4622-a787-979b3d5499be` |
| Código publicado | corresponde ao estado local ao final da Delivery 8; os nove commits locais incluem aquele estado |
| Push / merge / rebase / reset | **não executados** |

A divergência não foi resolvida automaticamente. Os nove commits exclusivos locais são, do mais antigo ao mais
recente: `1bf09d5` (schema e migration 0003), `26c8ba2` (regras de studies), `995438a` (módulo studies na API),
`d3ada1a` (página de estudos), `1fac1e6` (documentação das entregas 5–6), `080301b` (no-store e observabilidade),
`fa5e82b` (config de deploy guardada, drill de backup e E2E), `cc86bce` (runbooks e ADR-0014) e `414d8fe`
(runbook de publicação gratuita). O tracking local `origin/main` aponta para o merge-base, mas o remoto real
também está nesse commit — ou seja, o repositório remoto está 9 commits **atrás** do local, sem divergência de
histórico. A decisão de como sincronizar fica com o usuário.

## 16. Entrega 10 — sincronização, deploy e preparação do primeiro acesso

### 16.1 Git

- HEAD local e `origin/main` após o push: `5de3839a7bdcb4b0bd9521ddb597815606eb0c49` (árvore limpa, divergência `0 0`).
- Foram sincronizados os nove commits da Entrega 9 (`1bf09d5` … `414d8fe`) **mais** o commit `5de3839`, que
  versionou o hardening HSTS/Preview URLs e a documentação da Entrega 9 — necessário para publicar essas mudanças
  e deixar a árvore limpa. Push normal (`git push origin main`), sem force, sem merge/rebase/reset.
- Verificação de secrets: nenhum valor real no histórico; somente placeholders `REPLACE_WITH_*` e valores dummy
  explícitos de teste (`browser-setup-token`, `browser-csrf-secret-not-for-production`,
  `browser-ip-salt-not-for-production`). `apps/api/wrangler.production.toml` permanece ignorado (`.gitignore:21`).

### 16.2 Backup e deploy

- Backup remoto preventivo: `/tmp/opencode/personal-os-backup-predeploy-d10-20261121T172045Z`, 15 tabelas da
  allowlist, 14 linhas, 6 tabelas sensíveis excluídas, migrations `0000`–`0003` registradas. SHA-256 de `data.sql`
  `cc3619960953b81993f1171d1a160e6b086e2f6c9f140b5647555a1c66a6b768` conferido. Nenhum restore executado.
- Versão publicada antes: `62f512ad-8778-4622-a787-979b3d5499be`. Versão do deploy do hardening:
  `49b1c882-2672-472e-9128-e2f7037aecec`. A rotação de `SETUP_TOKEN` gerou a versão de secret
  `57e0298d-a370-49c0-8f82-8ff7c1ac2f93`, que é a versão ativa atual.
- Não houve criação de Worker ou D1, alteração de migrations, substituição de `CSRF_SECRET`/`IP_HASH_SALT`,
  contratação, cartão, cobrança ou push force.

### 16.3 Validação pós-deploy

- HSTS `max-age=15552000; includeSubDomains` presente em `/`, `/api/v1/health`, `/auth/me` (401), erro 403, erro
  404 e asset `/assets/*`; CSP e demais headers mantidos; `Cache-Control: no-store` na API inclusive em erros.
- `/estudos` e `/configuracoes` carregam via fallback SPA; `/sw.js`, manifesto e ícones respondem 200; o SW não
  guarda respostas de API (apenas precache do shell; `/api/` está no denylist).
- CSRF obrigatório: mutação sem token → 403. Origem hostil (`https://evil.example.com`) com token válido → 403.
- `health` reporta `db: ok`. D1 remoto: `No migrations to apply!`.
- `setup/options` sem token e com token inválido → 403; `login/options` com `rpId =
  personal-os.imathscc.workers.dev` e 0 credenciais; nenhum cookie `__Host-pos_session` emitido.
- Consultas somente leitura no D1 remoto confirmam **0 usuários e 0 passkeys**. Nenhum dado pessoal foi inserido.

### 16.4 Novo `SETUP_TOKEN`

Gerado com `openssl rand -hex 32` (256 bits) e enviado diretamente por stdin a
`wrangler secret put SETUP_TOKEN --name personal-os`. O valor não foi exibido, gravado em arquivo, passado como
argumento de processo nem registrado em log — o log de saída contém apenas a confirmação de upload. Os três secrets
presentes no Worker, conferidos **por nome**: `CSRF_SECRET`, `IP_HASH_SALT`, `SETUP_TOKEN`. O valor do novo token
deve ser lido pelo próprio usuário no Dashboard do Worker ou com `wrangler secret get` em terminal local seguro.

### 16.5 Estado do primeiro acesso

O ambiente está preparado, mas **o setup não foi concluído**: não há usuário, passkey, sessão pessoal nem dado
pessoal em produção. O primeiro registro de passkey exige autorização separada.

### 16.6 Limitações restantes

- A API de billing retorna `403 / erro 10000`; plano Free confirmado pelo usuário no Dashboard, mas método de
  pagamento/cobrança automática não é verificável por API.
- A desativação de Preview URLs foi confirmada por evidência de deploy (ausência do aviso) e config publicada; a conferência
  visual no Dashboard não foi feita nesta entrega.
- `/studies/*` ainda não tem rate limit de aplicação por usuário (documentado em [SECURITY.md](../SECURITY.md));
  não foi alterado nesta entrega.
- CPU p95 em ambiente publicado segue sem medição conclusiva; nenhuma otimização foi aplicada.

## 17. Entrega 16 — planejamento estratégico no plano Free (somente local)

- Nenhuma mudança de plano, billing, domínio, DNS, Worker, D1 remoto, segredo ou versão publicada. O Worker em
  produção continua na versão da Entrega 10; as Entregas 12–16 permanecem no working tree, **sem commit/push/deploy**.
- O módulo `/planejamento` reaproveita o mesmo Worker, D1 e assets. `0007_strategic_planning.sql` cria nove
  tabelas aditivas somente em bancos locais/de teste; nenhuma migração remota foi aplicada e nenhuma migração
  aplicada foi editada. `npx wrangler deploy --config apps/api/wrangler.production.toml --dry-run` validou
  2403,24 KiB / 415,41 KiB gzip e encerrou sem publicar.
- Não há novo recurso Cloudflare, fila, Cron, R2, token, API paga ou IA externa obrigatória. Os cálculos são
  determinísticos e locais em `packages/domain`; cenários não executam tarefas nem alteram fatos reais.
  Custo recorrente: **R$ 0** no plano Free.
- Validação local sob Node 24.22.3 (runtime exigido por `engines`/`.nvmrc`): `npm run check` (307 testes),
  `npm run test:integration` (38/38), `npm run backup:drill` (31 tabelas/43 linhas, checksum igual),
  `npm audit --audit-level=high` (exit 0; 8 moderados dev-only), `npm run deploy:check` e dry-run do Wrangler.
- Ressalvas operacionais inalteradas: CPU p95 em produção sem amostra suficiente, rate limit de aplicação
  ausente nas rotas novas (o helper estouraria o teto de 8 consultas) e trade-off do precache do ECharts.
  ADR-0019 é aceito apenas no escopo local da Entrega 16; ADR-0005/0008 e D-11/D-13/D-14 seguem não aprovados.

## 18. Entrega 17 — dados pessoais e integração no plano Free (somente local)

- Nenhuma mudança de plano, billing, domínio, DNS, Worker, D1 remoto, segredo, versão publicada, promoção ou
  rollback. As Entregas 12–17 permanecem no working tree, **sem commit/push/deploy**; a versão em produção
  continua sendo a da Entrega 10. A classificação local é **aprovada com ressalvas**, não uma autorização de
  publicação.
- Os módulos `/financas`, `/saude`, `/treinamento`, `/leitura` (alias `/conhecimento`), `/tempo`,
  `/importacoes` e `/integracao` reaproveitam o mesmo Worker, D1 e assets. `0008_life_data.sql` cria doze
  tabelas aditivas somente em bancos locais/de teste; nenhuma migração remota foi aplicada e nenhuma migração
  aplicada foi reescrita. `npx wrangler deploy --config apps/api/wrangler.production.toml --dry-run` validou
  **2521,46 KiB / 436,20 KiB gzip** e encerrou sem publicar.
- Não há novo recurso Cloudflare, fila, Cron, R2, KV, token, API paga, assinatura, serviço externo
  obrigatório ou IA externa habilitada. Importação é manual/CSV/JSON, com preview antes de gravar e revisão
  humana de duplicatas; nunca são pedidos senha bancária, token, cookie ou credencial de terceiro. Custo
  recorrente: **R$ 0** no plano Free.
- A allowlist de backup passou de 31 para **43 tabelas**. O drill isolado (`/tmp/opencode/personal-os-drill-HTFc6F`)
  cobriu `0000`–`0008` com **43 tabelas/56 linhas**, SHA-256 de ida/volta igual
  (`bcec85a7037d060b686d7627903ee3e3d7b2b38f2e5393f513dfbe8347685fff`), 0 violações de FK, 11/11 triggers e
  nenhuma tabela sensível restaurada. Nenhum dado real foi usado: a fixture é fictícia e identificada como tal.
- Validação local sob Node 24.22.3: `npm run check` (**331 testes**: domínio 89, shared 19, web 65, API 158),
  `npm run test:integration` (**43/43**), `npm run backup:drill`, `npm run format:check`, `npm run lint`,
  `npm run typecheck`, `npm run build`, `npm run db:generate` (sem drift), `npm run deploy:check`,
  `npm audit --audit-level=high` (exit 0; 8 moderados dev-only já classificados) e dry-run do Wrangler.
  Bundle inicial **669,51 kB bruto / 179,54 kB gzip** (CSS 32,30 kB / 6,38 kB gzip); chunk lazy do ECharts
  **516,24 kB / 174,78 kB gzip**.
- Ressalvas operacionais: CPU p95 em produção sem amostra suficiente, rate limit de aplicação residual também
  em `/life/*` e trade-off do precache do ECharts. ADR-0020 é aceito **somente no escopo local da Entrega 17**;
  ADR-0005/0008 e D-11/D-13/D-14 seguem não aprovados. Nenhuma destas decisões foi aprovada por consequência.

## 19. Entrega 18 — decisão e painel de vida no plano Free (somente local)

- Nenhuma mudança de plano, billing, domínio, DNS, Worker, D1 remoto, segredo, versão publicada, promoção ou
  rollback. As Entregas 12–18 permanecem no working tree, **sem commit/push/deploy**; a versão em produção
  continua sendo a da Entrega 10. A classificação local é **aprovada com ressalvas**, não uma autorização de
  publicação.
- As páginas `/inteligencia/{vida,alertas,decisoes,revisoes}` e as rotas `/api/v1/intelligence/*` da camada
  de decisão reaproveitam o mesmo Worker, D1 e assets. `0009_decision_alert_states.sql` cria uma tabela
  aditiva somente em bancos locais/de teste; nenhuma migração remota foi aplicada e nenhuma migração aplicada
  foi reescrita.
- Não há novo recurso Cloudflare, fila, Cron, R2, KV, token, API paga, assinatura, serviço externo obrigatório
  ou IA externa habilitada. Nenhum número oficial é calculado por IA e nenhuma recomendação é executada
  automaticamente. Custo recorrente: **R$ 0** no plano Free.
- A allowlist de backup passou de 43 para **44 tabelas**, incluindo `intelligence_alert_states`. O drill local
  cobre `0000`–`0009` com apenas estado de alerta fictício, sem dado real, checksum de ida/volta igual,
  0 violações de FK e nenhuma tabela sensível restaurada.
- Validação local: `format:check`, lint, typecheck, 419 testes (domínio 131, shared 27, web 84, API 177), integração 45/45, build, `deploy:check`, `wrangler deploy --dry-run` (2624,64 KiB / 459,27 KiB gzip) e `npm audit --audit-level=high` (0 high/critical; 8 moderados dev-only). Nenhuma operação remota foi executada.
- Ressalvas operacionais: CPU p95 em produção sem amostra suficiente, rate limit de aplicação residual também
  nas rotas de decisão e trade-off do precache do ECharts. ADR-0021 é aceito **somente no escopo local da
  Entrega 18**; ADR-0005/0008 e D-11/D-13/D-14 seguem não aprovados. Nenhuma destas decisões foi aprovada por
  consequência.

## 20. Entrega 19 — preparação de publicação integrada (somente local)

- Nenhuma mudança de plano, billing, domínio, DNS, Worker, D1 remoto, segredo, versão publicada, promoção ou
  rollback. As Entregas 12–18 permanecem no working tree, sem commit/push/deploy; a versão em produção
  documentada continua sendo a da Entrega 10. O estado remoto real, incluindo `d1_migrations`, segue
  **não verificado**.
- O runbook canônico de publicação foi consolidado em `deploy.md` §8, com separação explícita entre
  preparação local, operações remotas somente leitura, escrita remota, publicação e rollback. Worker/assets e
  D1 são tratados como componentes independentes: rollback de código não reverte migrations nem dados.
- Validação local: `format:check`, lint, typecheck, domínio 131/131, shared 27/27, web 84/84, API 180/180
  (inclui smoke integrado das rotas de leitura das Entregas 12–18), integração 45/45, E2E 13 passados/1
  ignorado, build, `db:generate` sem drift, `deploy:check`, `wrangler deploy --dry-run` e
  `npm audit --audit-level=high` (0 high/critical; 8 moderados dev-only).
- Bundle: `715,49 kB / 187,98 kB gzip`; ECharts lazy `516,24 kB / 174,78 kB gzip`; dry-run
  `2624,64 KiB / 459,27 KiB gzip`. Sem nova dependência, serviço pago, API externa obrigatória, Cron, fila,
  R2 ou IA habilitada. Custo recorrente: **R$ 0** no plano Free.
- Backup/restore: drill isolado `/tmp/opencode/personal-os-drill-5NxKp8` cobriu `0000`–`0009` com 44
  tabelas/57 linhas, 0 FK inválidas, 11/11 triggers, checksum de ida/volta igual, nenhuma tabela sensível
  restaurada e SHA-256 `a56a0f349802e1c9e4bc7bfedfd18a2425ee880ca4bb649121a2ffd0d131c587`.
- Ressalvas: CPU p95 sem amostra de produção, rate limit de aplicação ausente nas áreas 12–18 (o helper D1
  custa 2 consultas e estouraria o teto de 8), precache do ECharts, CSP de API não emitida pelo Hono e
  `idx_audit_request_entity` presente apenas na migration `0003`. ADR-0005/0008 e D-11/D-13/D-14 seguem não
  aprovados. Classificação local: **pronto com ressalvas para autorização de publicação**, sem autorização
  implícita.

## Referências

- [Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/) e
  [Workers limits](https://developers.cloudflare.com/workers/platform/limits/)
- [D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/) e
  [D1 limits](https://developers.cloudflare.com/d1/platform/limits/)
- [Observability pricing](https://developers.cloudflare.com/observability/pricing/)
- [workers.dev](https://developers.cloudflare.com/workers/configuration/routing/workers-dev/)
- [Public Suffix List](https://publicsuffix.org/list/public_suffix_list.dat) (`workers.dev`)
- [ADR-0011 — Domínio e workers.dev](../decisions/0011-dominio-e-workers-dev.md)
- [Runbook de deploy](deploy.md), [backup/restauração](restore-drill.md) e
  [medições locais](local-measurements.md)

---

## 21. Entrega 20 — auditoria local e verificação remota somente leitura

### 21.1 Leitura remota (Wrangler 4.166.0)

- URL: `https://personal-os.imathscc.workers.dev`. Deployment ativo/mais recente observado:
  `3c262c3f-b50d-4ee1-bffc-90dfa114cf00`, criado em `2026-11-21T17:34:45.763Z`, origem `Secret Change`.
  É evidência daquela leitura, não uma publicação da Entrega 20.
- Escopo: metadados de conta/worker, `deployments`/`versions`, estado de migrações D1, linhas de
  `d1_migrations` e metadados de `sqlite_master`; somente `GET`/`HEAD`. Nenhuma linha pessoal, token, cookie ou
  segredo lido; `Set-Cookie` e cookies redigidos.
- D1 remoto: `0000_init.sql`, `0001_audit_append_only.sql`, `0002_audit_no_replace.sql` e
  `0003_core_studies.sql` aplicados em 2026-11-21 14:42:44/45; `0004`–`0009` não aplicados.
- Schema remoto vs. local fresco `0000`–`0003`: 23 tabelas/55 índices/11 triggers contra 22/55/11; única
  diferença de SQL de objeto é `_cf_KV`.
- Sondas: `GET /` 200 com CSP/HSTS/`no-store`; `GET /api/v1/health` 200, `version 0.1.0`;
  `GET /api/v1/auth/me` 401; `GET /api/v1/studies/areas` 401; `GET /api/v1/auth/csrf` 200; protegidas e
  estáticas conforme esperado. API tem HSTS/`no-store`/`nosniff`, sem CSP (CSP mantida nos assets, deliberada).

### 21.2 Limites de mudança e custo

- **Publicação NÃO autorizada.** Nenhum deploy, promoção de versão, aplicação de migração, escrita remota,
  segredo, DNS ou billing alterado. Git: `main`, baseline `25805de3eb693c37e3cfab85a7b4abffac4c128e` (0/0
  contra `origin/main`), depois 106 untracked/51 modified e, ao final da documentação D20, 109 untracked/57
  modified; sem commit/push/PR/merge.
- Custo recorrente permanece **R$ 0** no Cloudflare Free; nenhum serviço pago, cartão ou IA externa.
- Ressalvas: CPU p95 e cotas reais de produção não verificados (sem carga artificial); rate limit apenas em
  `/auth/*`; API JSON sem CSP; `operation_results` com retenção indefinida do corpo; `idx_audit_request_entity`
  ausente do schema Drizzle; índice faltante em `life_import_batches.source_id`; CHECK de tamanho da resposta
  de idempotência divergente; precache do ECharts 174,78 kB gzip; dashboard de planejamento com 18 consultas;
  `quick_check` como fallback explícito de `integrity_check` no drill. ADR-0005, ADR-0008, D-11, D-13 e D-14
  seguem pendentes.
- Validação local verde: 434 testes (136/27/89/182), integração 45/45, E2E 13 passados/1 skip, drill 44/57
  com SHA-256 `8b88b51f277fcf1bd491e6c04a16ce3a5ba845669d474e4580bb4920ebbf20bb`, build
  `720,42 kB / 189,64 kB gzip` (ECharts lazy `516,24/174,78 kB`, precache 15 entradas/1311,79 KiB),
  dry-run `2625,45 KiB / 459,38 KiB gzip`, `deploy:check` OK, `npm audit --audit-level=high` 0 high/critical
  (8 moderados dev-only).

---

## 22. Entrega 22 — sem mudança no plano Free

- Nenhum serviço pago, cartão, token de Analytics, Logpush externo, R2 obrigatório, IA externa ou nova dependência
  foi adicionado. Configuração, bindings e limites do plano Free permanecem os mesmos; custo recorrente **R$ 0**.
- Observabilidade usa apenas logs estruturados já existentes, `[observability]` do Wrangler e o painel gratuito;
  ver [`OBSERVABILITY.md`](OBSERVABILITY.md). CPU p95 e cotas reais seguem sem amostra de produção.
- Publicação e migrações remotas continuam sem autorização; checklist e classificação em
  [`RELEASE_READINESS.md`](RELEASE_READINESS.md). Nenhuma consulta remota, deploy, promoção, segredo, DNS ou
  billing foi alterado nesta entrega.

---

## 23. Entrega 23 — custo inalterado

- Nenhuma dependência paga, serviço externo, IA, job, cron, R2 obrigatório ou mudança de plano foi introduzida.
  As correções G1–G5 são locais e usam apenas D1, Workers e ferramentas já existentes; custo recorrente **R$ 0**.
- A migração `0011` adiciona duas triggers e não altera cotas ou limites do Free; observabilidade continua nos logs
  estruturados já existentes, sem token de Analytics ou Logpush pago.
