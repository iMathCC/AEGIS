# Delivery 2 / Fase 4 — Google OIDC, aprovação móvel e código temporário por e-mail

- **Data:** 2026-12-20
- **Executor:** agente (OpenCode)
- **Status:** implementação e validação técnica local concluídas; **validação física em dispositivos reais e credenciais externas pendentes**; nenhum deploy, merge, migration remota ou alteração de produção.
- **Branch:** `feat/d2-phase-4-google-mobile-auth`
- **Worktree:** `/home/matheus/Projects/personal-os-worktrees/feat-d2-phase-4-google-mobile-auth-20261220`
- **Base:** `b3ecaa65175f48194e2359db5251d6ff998e5b28` (checkpoint da Fase 2.3)
- **Relacionados:** [ADR-0025](../decisions/0025-autenticacao-google-aprovacao-movel.md), [API_CONTRACTS.md](../API_CONTRACTS.md), [DATA_MODEL.md](../DATA_MODEL.md), [SECURITY.md](../SECURITY.md), [ARCHITECTURE.md](../ARCHITECTURE.md)

## 1. Objetivo e limites

Evoluir a autenticação do Personal OS para permitir:

1. **Google OIDC** como fator de identidade, sem solicitar nem armazenar senha Google.
2. **Computador:** login com Google somente após aprovação explícita em outro dispositivo confiável autenticado, com QR code de curta duração e código de comparação.
3. **Celular:** login com Google seguido de código temporário enviado ao e-mail verificado.
4. **Dispositivos confiáveis** com registro explícito, revogação e uso restrito à aprovação de acessos.
5. **Recuperação existente** preservada, agora revogando também dispositivos confiáveis, aprovações abertas e códigos de e-mail pendentes.

Fora do escopo/restrições preservadas: uma única conta por instalação, nenhuma segunda conta, nenhum vínculo silencioso por e-mail, nenhuma remoção automática de passkeys, nenhuma troca de stack, nenhum serviço pago, nenhum deploy, nenhuma migration remota, nenhuma alteração de D1/R2/Worker/secrets/DNS/domínio/RP_ID/Origin de produção e nenhum merge.

## 2. Auditoria inicial: arquitetura atual x proposta

### 2.1 Estado anterior

- Monólito modular Hono + React/TypeScript + D1 + Drizzle.
- Autenticação por **passkeys WebAuthn** e **códigos de recuperação** de uso único; sessões em D1 com cookie `__Host-pos_session` (90 dias, hash SHA-256), cookie CSRF `pos_csrf`, cookie opaco `pos_vid`, CSRF por origem + token, rate limits por IP/usuário, auditoria atômica em `audit_log` no mesmo `db.batch()` e limite de sessões ativas com guarda SQL.
- Recuperação existente: consome código, revoga sessões e permite cadastrar nova passkey sem remover as existentes.
- Não havia identidade federada, aprovação em segundo dispositivo, código por e-mail nem dispositivos confiáveis.

### 2.2 Arquitetura proposta e implementada

A evolução foi adicionada como submódulo `apps/api/src/modules/auth/identity/` e extensão dos contratos/UI existentes, sem reescrever a autenticação atual:

- **Identidade Google:** OIDC Authorization Code com `state` e `nonce` de 256 bits, PKCE S256, verifier PKCE selado com AES-256-GCM usando `CSRF_SECRET` e validação local do ID token com WebCrypto (RS256 contra o JWKS oficial `https://www.googleapis.com/oauth2/v3/certs`). Não foi adicionada a dependência `jose`.
- **Vínculo:** `mode=link` exige sessão autenticada com reautenticação recente e a mesma sessão no callback; unicidade por `(provider, subject)` e por `(user_id, provider)`. Sem conta existente, o login Google falha com `activation_required`; sem vínculo, `link_required`. Não há criação de segundo usuário.
- **Tickets:** após o callback, emite cookie HttpOnly `__Host-pos_google_ticket` (5 min, uso único, hash SHA-256 no D1). O `complete` consome o ticket e decide entre sessão direta apenas no vínculo/login já autenticado, aprovação móvel, código por e-mail ou falha fechada.
- **Computador:** sem outro dispositivo confiável, o login cria uma solicitação de aprovação de 2 min com token de polling armazenado apenas como hash e código de comparação de 6 dígitos. O QR contém apenas `${origin}/approval/<id>`; a página exige sessão e dispositivo confiável. Aprovar/recusar compartilham guarda atômico; o dispositivo solicitante não pode aprovar a si mesmo; polling é limitado e cria no máximo uma sessão.
- **Celular:** após o Google, envia código CSPRNG de 6 dígitos ao e-mail verificado do Google, armazenado como hash com salt por desafio, TTL de 10 min, uso único, máximo de 5 tentativas e rate limits. Reenvio gira o hash e invalida apenas o código anterior do desafio; código nunca aparece em resposta, URL, log ou `audit_log`.
- **Sem outro dispositivo confiável no computador:** se houver provedor de e-mail configurado, usa código por e-mail (`via=desktop_no_trusted_device`); caso contrário retorna `503`. Sem provedor, login móvel e esse fallback retornam `503`; passkey e recuperação continuam funcionando.
- **Dispositivos confiáveis:** hash SHA-256 de `pos_vid` + `IP_HASH_SALT`, nome, user agent e timestamps; registro exige sessão + reautenticação recente + `confirm: true`; revogação é soft e auditada.
- **Recuperação:** código existente continua funcionando; no mesmo `db.batch()` revoga sessões, todos os dispositivos confiáveis, aprovações móveis abertas e códigos de e-mail pendentes, audita `trusted_device` por dispositivo e `user` com `securityReset: recovery`; passkeys existentes não são removidas.

### 2.3 Banco e migração

Migração aditiva `apps/api/migrations/0015_tidy_sentry.sql` cria seis tabelas com índices e checks:

| Tabela | Finalidade | Retenção/backup |
| --- | --- | --- |
| `auth_identities` | Vínculo Google (`provider`, `subject`, e-mail, `email_verified`) | Indefinida; incluída no backup |
| `trusted_devices` | Dispositivos confiáveis por hash de `pos_vid` | Revogação soft; excluída do backup |
| `oauth_transactions` | Transações OIDC (`state_hash`, `nonce`, verifier selado, PKCE) | 10 min; excluída do backup |
| `login_tickets` | Tickets de login Google (hash, dispositivo, propósito) | 5 min; excluída do backup |
| `mobile_auth_requests` | Solicitações de aprovação móvel e polling | 2 min; excluída do backup |
| `email_login_challenges` | Desafios de código por e-mail (hash, tentativas) | 10 min; excluída do backup |

A conta existente preserva `users.id`, dados de domínio, passkeys, códigos de recuperação válidos, sessões, timezone/configurações e `audit_log`. Sessões antigas não recebem vínculo de dispositivo; para aprovar acessos é necessário registrar um dispositivo confiável com confirmação explícita após autenticação. Nenhuma passkey é removida automaticamente.

## 3. Viabilidade de e-mail com custo recorrente R$ 0

| Opção | Avaliação | Decisão |
| --- | --- | --- |
| Gmail API (OAuth) | Em app em modo Testing, refresh token expira em 7 dias; não serve para operação contínua | Não adotado |
| Brevo Free | 300 e-mails/dia, sem cartão; sujeito à aprovação da conta e a mudanças de política do provedor | Adaptador opcional `brevo` via ambiente/secret |
| Sem provedor | Adaptador padrão `disabled` | Falha fechada; não gera, persiste ou expõe código; `503` explícito |

Não há envio simulado, não há fallback pago e não há cobrança automática. A entrega real depende de credenciais fornecidas pelo usuário; até lá, os fluxos que exigem e-mail permanecem bloqueados com erro explícito.

## 4. Alterações implementadas

### API e domínio

- `apps/api/src/modules/auth/identity/oidc.ts`: OIDC Google, geração de URL, troca de código, validação RS256/JWKS/issuer/audience/exp/nonce/sub/email_verified.
- `apps/api/src/modules/auth/identity/service.ts`: vínculo, tickets, aprovação móvel, código por e-mail, dispositivos, revogação de outras sessões.
- `apps/api/src/modules/auth/identity/email-delivery.ts`: adaptadores `disabled` e `brevo`.
- `apps/api/src/modules/auth/identity/routes.ts`: rotas `/auth/identity/google/*`, `/auth/approvals/*`, `/auth/email/*`, `/auth/devices/*`, `/auth/sessions/revoke-others`.
- `apps/api/src/modules/auth/service.ts`: recuperação revoga dispositivos, aprovações abertas e códigos pendentes no mesmo batch.
- `packages/db/src/schema/identity.ts`, `packages/db/src/repositories/identity.ts`, `packages/shared/src/identity.ts`: schema, repositório e contratos Zod/DTOs.
- `apps/api/src/middleware/rate-limit.ts`, `packages/domain/src/rate-limit.ts`: operações e limites específicos.
- `apps/api/src/env.ts`: variáveis opcionais Google/e-mail; `apps/api/src/modules/auth/security.ts`: selagem AES-GCM, PKCE e utilitários.
- `scripts/lib/d1-ops.mjs`: `auth_identities` na allowlist; novas tabelas efêmeras e `trusted_devices` nas exclusões.

### Frontend

- `apps/web/src/app/AuthScreen.tsx`: login Google, QR de aprovação, polling limitado, código por e-mail, passkey/setup/recuperação; mensagens de erro sem tokens; aviso de recuperação informando invalidação de sessões e dispositivos.
- `apps/web/src/features/auth/MobileApprovalPage.tsx` e rota `/approval/:id`: confirmação do código de comparação, aprovação/recusa e estados reais.
- `apps/web/src/features/settings/SettingsPage.tsx`: vínculo Google, dispositivos confiáveis, aprovações pendentes, encerramento de outras sessões.
- `apps/web/src/lib/api.ts`: cliente tipado para os novos endpoints.

### Dependência adicionada

- **`uqr@0.1.2`** no app web (versão exata). Justificativa: renderizar o QR real localmente sem chamada externa; licença MIT; zero dependências transitivas; tamanho pequeno; usado apenas para a URL curta de aprovação, sem token de sessão. Alternativa considerada: serviço externo de QR (descartada por privacidade/rede) ou implementação manual do encoder (maior superfície de erro).

### Documentação

Atualizados `docs/API_CONTRACTS.md`, `docs/DATA_MODEL.md`, `docs/SECURITY.md`, `docs/ARCHITECTURE.md`, `docs/operations/BACKUP_AND_RECOVERY.md`, `docs/operations/restore-drill.md`, `docs/operations/free-deployment.md` e criado o ADR-0025.

## 5. Testes e validações executados

| Verificação | Resultado |
| --- | --- |
| `npm run format:check` | PASS |
| `npm run lint` | PASS |
| `npm run typecheck` (api, web, db, domain, shared) | PASS |
| `npm run test -w @personal-os/domain` | PASS — 12 arquivos / 159 testes |
| `npm run test -w @personal-os/web` | PASS — 21 arquivos / 110 testes |
| `npm run test -w @personal-os/api` | PASS — 46 arquivos / 285 testes |
| **Total unit/integração** | **PASS — 79 arquivos / 554 testes** |
| `apps/api/test/auth/identity.integration.test.ts` | PASS — 25 testes (OIDC/PKCE/claims, vínculo, aprovação, recusa, expiração/replay/concorrência, e-mail, reenvio, tentativas, limite de envio, fail-closed, dispositivos, recuperação) |
| `apps/api/test/db/identity-migration.test.ts` | PASS — 2 testes (schema/índices/checks e upgrade de 0014 preservando dados/auditoria) |
| `npm run build` | PASS — Vite + PWA (15 entradas em precache; aviso pré-existente de chunk > 500 kB) |
| `npm run backup:drill` | PASS — 47 tabelas, 58 linhas, 12 tabelas excluídas, 13/13 triggers, 0 violações de FK, checksum de ida e volta igual; diretório `/tmp/opencode/personal-os-drill-eJo3IG` |
| `npm audit --omit=dev --audit-level=high` | PASS — 0 vulnerabilidades em dependências de produção |
| `npm audit --audit-level=high` (inclui dev) | 13 vulnerabilidades pré-existentes em `wrangler`/`miniflare`/`vite-plugin-pwa` (não introduzidas por `uqr`; sem correção compatível sem mudança de major) |

O drill de backup usa apenas banco isolado; nenhum dado real foi exportado, restaurado ou apagado. `uqr@0.1.2` não possui dependências transitivas.

## 6. Limitações e pendências

1. **Sem validação física em dispositivos reais nesta fase.** Os testes usam integração local e mocks de OIDC/Brevo; não substituem o fluxo real com Google, Brevo e dispositivos físicos.
2. **Credenciais reais necessárias:** sem `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` e `GOOGLE_REDIRECT_URI`, o login Google retorna `503`. Sem provedor de e-mail configurado, login móvel e fallback de computador retornam `503`; passkey e recuperação continuam funcionando.
3. **Brevo depende de aprovação da conta** e pode mudar política/cotas; o limite gratuito é 300 e-mails/dia, sem cartão.
4. **Gmail API** não foi adotada porque refresh token em Testing expira em 7 dias.
5. **Produção não foi alterada:** nenhum deploy, migration remota, escrita em D1/R2 remoto, alteração de secrets/DNS/domínio/RP_ID/Origin ou merge foi feito.
6. **Resultado de backup/restauração** não foi testado contra dados de produção.
7. A UI usa `pos_vid` como vínculo auxiliar de dispositivo; não é prova isolada de identidade e continua exigindo sessão autenticada e dispositivo confiável.

## 7. Configuração necessária pelo usuário (sem commitar segredos)

No Worker/ambiente autorizado, configure como secrets/variáveis (nunca no Git):

```text
GOOGLE_CLIENT_ID=<client id OAuth>
GOOGLE_CLIENT_SECRET=<client secret OAuth>
GOOGLE_REDIRECT_URI=https://<hostname-publicado>/api/v1/auth/identity/google/callback

EMAIL_PROVIDER=brevo
BREVO_API_KEY=<chave Brevo>
EMAIL_FROM=<remetente verificado>
EMAIL_FROM_NAME=Personal OS
```

No Google Cloud, cadastre o mesmo `GOOGLE_REDIRECT_URI` como redirect URI autorizado. Não altere `RP_ID`/`ORIGIN` de produção para habilitar o fluxo. Toda alteração remota de secrets/configuração exige autorização explícita.

### Roteiro mínimo de validação física (pendente)

1. Configurar credenciais Google e e-mail em ambiente local/isolado (nunca produção nesta fase).
2. No computador: login Google deve terminar em `approval_required`, sem cookie de sessão.
3. No celular confiável (ex.: Samsung Galaxy A17/Android): abrir QR `/approval/:id`, conferir código de 6 dígitos, aprovar; computador recebe sessão uma única vez; recusar/expirar/replay não criam sessão.
4. No celular: login Google deve enviar código por e-mail; validar uso único, tentativa inválida, reenvio e expiração; confirmar que código não aparece em resposta/log/auditoria.
5. Registrar/revogar dispositivo confiável com reautenticação recente; confirmar que revogado não aprova.
6. Executar recuperação: sessões, dispositivos, aprovações abertas e códigos pendentes devem ser invalidados; passkeys existentes preservadas; novo dispositivo confiável exige confirmação.
7. Confirmar que o app em produção permanece intocado.

## 8. Declarações

- Nenhum deploy, publicação ou merge foi realizado.
- Nenhuma migration remota foi executada.
- Nenhum dado/serviço de produção foi alterado.
- Nenhum serviço pago, cartão ou cobrança automática foi habilitado.
- Nenhum segredo real foi adicionado ao repositório, logs ou respostas.
- O checkout principal e o trabalho pré-existente foram preservados.

## 9. Rastreabilidade

- Base obrigatória e merge-base: `b3ecaa65175f48194e2359db5251d6ff998e5b28`.
- Branch isolada: `feat/d2-phase-4-google-mobile-auth`.
- Commit de implementação e relatório: `3567d72f7e00e6c87ae871b1d844965ccdf4b5b8`.
- Verificação remota (`git ls-remote origin refs/heads/feat/d2-phase-4-google-mobile-auth`): `3567d72f7e00e6c87ae871b1d844965ccdf4b5b8`.
- Este registro documental é publicado em commit subsequente na mesma branch, sem force push, merge ou deploy.
