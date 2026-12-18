# D49 — Auditoria de Preparação para Produção (Production Readiness Assessment)

- **Data:** 2026-11-28
- **Tipo:** auditoria e preparação local/somente leitura (sem operações remotas)
- **Auditor:** agente OpenCode (modelo Big Pickle, opencode/big-pickle)
- **Escopo solicitado:** D49 conforme prompt do usuário; avaliar prontidão para publicação em Cloudflare Free com custo recorrente R$ 0.

## 1. Resumo executivo

**Classificação recomendada: NOT READY FOR PRODUCTION.**

O repositório contém base técnica substancial (Worker Hono, D1, SPA/PWA, auth com passkey, CSRF, rate limit, auditoria, backup/restore drill, CI, runbooks). Entretanto, a auditoria encontrou bloqueios e lacunas que impedem uma autorização segura de publicação neste momento: **estado Git local não corresponde de forma limpa ao `main` remoto integrado**, a worktree está fortemente suja (381 entradas modificadas/não rastreadas), há divergência de ambiente local (Node 18 vs Node 24 exigido), não existe evidência local verificável de configuração remota de produção completa (secrets/bindings remotos/D1 remoto/migrações remotas), e a documentação operacional está desatualizada em pontos críticos. Não foi realizada nenhuma operação remota.

## 2. Estado Git e versão auditada

| Item | Evidência | Observação |
|---|---|---|
| Branch local | `git status --short --branch` → `## main...origin/main` | Branch local `main` rastreia `origin/main` |
| HEAD local | `git rev-parse HEAD` → `9794b82911e3afd89199cf2aa08ad2b9aa8ae610` | Commit local: `feat(today): improve daily operating experience` |
| `origin/main` (ref local) | `git branch -vv` → `[origin/main]` sem ahead/behind | Ref de rastreamento local aponta para o mesmo commit local |
| `origin/main` remoto (leitura remota) | `git ls-remote --heads origin main` → `644c38eca7ab637a3e9015a22c9f0ef06a555215 refs/heads/main` | **Discrepância crítica**: remoto está à frente do ref local; não foi feito `fetch` |
| Merge commit informado pelo usuário | `644c38eca7ab637a3e9015a22c9f0ef06a555215` | Compatível com `ls-remote`; conteúdo do commit remoto não inspecionado localmente sem fetch |
| Worktree | `git status --short --branch` → 381 linhas; `git diff --stat` → 75 files changed, 7478 insertions(+), 668 deletions(-) + muitos untracked | **Worktree suja**; inclui modificações em código, docs, migrações, testes e muitos arquivos não rastreados |
| Operações Git realizadas | Nenhum commit, push, fetch, merge, rebase, reset, clean, checkout destrutivo | Somente leitura/inspeção |

**Impacto:** a auditoria foi realizada sobre o **estado do filesystem local atual**, que contém alterações locais não commitadas e artefatos não rastreados. Não é possível afirmar que este filesystem representa exatamente o commit `644c38e` integrado no remoto. Achados devem ser interpretados com essa ressalva.

## 3. Arquitetura e componentes

| Componente | Evidência | Estado observado |
|---|---|---|
| Monorepo npm workspaces | `package.json` workspaces `apps/*`, `packages/*` | Presente |
| API Worker | `apps/api/src/app.ts`, `apps/api/src/index.ts`, Hono | Presente |
| Frontend SPA/PWA | `apps/web`, Vite, React, PWA assets | Presente |
| Domínio compartilhado | `packages/domain`, `packages/shared`, `packages/db` | Presente |
| D1 binding | `apps/api/wrangler.toml` `[[d1_databases]] binding="DB" database_name="personal-os" migrations_dir="migrations"` | Presente no template |
| Assets SPA | `wrangler.toml` `[assets] directory="../web/dist" binding="ASSETS" not_found_handling="single-page-application" run_worker_first=["/api/*"]` | Presente |
| R2 | Busca por R2/r2_bucket/R2Bucket em código/config não retornou uso; `.gitignore` ignora estado local miniflare r2 | **Não usado** no código/config auditado |
| Cron Triggers | Não identificado em `wrangler.toml`/código auditado | **Não configurado** |
| CI | `.github/workflows/ci.yml` (format, lint, typecheck, test, build, audit high) | Presente; sem deploy/E2E |

## 4. Matriz Cloudflare Free

> Limites/preços do plano Free **não foram verificados remotamente** nesta auditoria. Itens marcados como “não verificado” exigem confirmação na conta/documentação oficial atual antes da publicação.

| Componente | Configuração atual | Necessidade para produção | Plano gratuito | Situação | Risco/quota | Fallback seguro |
|---|---|---|---|---|---|---|
| Worker | `wrangler.toml` modelo; `wrangler.production.toml` local gitignored presente; `deploy:check` passou localmente | Worker publicado com config real, secrets remotos e assets | Esperado no Free, a confirmar | **PARTIAL** | Exceder limites pode causar erros/indisponibilidade; sem billing automático desejado | Falhar fechado; monitorar 5xx/429/CPU; rollback de Worker |
| D1 | Binding `DB`, 14 arquivos de migração no filesystem local, journal até 0013; migrações remotas não verificadas | Banco D1 criado, migrations aplicadas em ordem, backup antes de migração | Esperado no Free, a confirmar | **FAIL / NOT VERIFIED remoto** | Limites de tamanho/leitura/escrita/CPU por query podem afetar; sem evidência de estado remoto | Backup preventivo, migração em workflow separado, abortar em divergência |
| R2 | Sem binding/uso | Nenhum para v1 atual | N/A se não usado | **NOT APPLICABLE** | Se adicionado no futuro, pode gerar custo/complexidade | Manter fora do escopo |
| Cron Triggers | Ausente | Nenhum obrigatório; sem purge/backup automático | Esperado no Free, a confirmar | **NOT APPLICABLE** | Cron mal usado pode consumir quota | Não habilitar sem necessidade |
| Domínio/DNS | Template usa `workers.dev`; produção local gitignored tem RP_ID/ORIGIN de `personal-os.imathscc.workers.dev` (valores não reproduzidos) | Domínio estável/HTTPS; RP_ID/ORIGIN coerentes antes do primeiro passkey | `workers.dev` geralmente Free; domínio custom depende de conta | **PARTIAL** | Troca de RP_ID/ORIGIN quebra passkeys existentes | Fixar RP_ID/ORIGIN antes do bootstrap |
| Logs/observabilidade | `[observability] enabled=true, redact_query_string=true, invocation_logs=false, traces=false`; logs estruturados no app | Acompanhar 4xx/5xx/429/auth/dependency | Free com limites, a confirmar | **PARTIAL** | Retenção/volume limitado; sem métricas CPU p95 comprovadas | Usar health, logs estruturados, janela curta de tail somente autorizada |
| PWA/static assets | `[assets]` SPA fallback; `apps/web/public/_headers`; service worker/workbox no build | Servir shell PWA por HTTPS, sem cache de API | Incluído no Worker assets, a confirmar | **PARTIAL** | Cache incorreto pode servir shell stale; offline não deve expor dados | `no-store` em API, `navigateFallbackDenylist` para `/api/` |

## 5. Inventário de configuração e secrets (sem valores)

### 5.1 Variáveis/bindings/secrets identificados

| Nome | Tipo | Ambiente | Obrigatória | Finalidade | Como gerar/configurar | Como validar | Rotação | Impacto da ausência |
|---|---|---|---|---|---|---|---|---|
| `DB` | Binding D1 | Worker local/prod | Sim | Banco principal | `wrangler d1 create personal-os`; colocar `database_id` na config gerada | `wrangler d1 migrations list DB ...`, health `/api/v1/health` | N/A (ID) | API degrada/falha; health 503 |
| `DB_TEST` | Binding D1 | **Somente local/teste** | Não em prod (proibido) | Testes destrutivos locais | Apenas `wrangler.local.toml` | `deploy:check` rejeita em prod | N/A | Em prod: risco de misconfiguração; check deve falhar |
| `ASSETS` | Binding assets | Worker | Sim | Servir SPA/PWA | `[assets]` no wrangler | `deploy:check`, build com `dist` | N/A | SPA não servida |
| `APP_VERSION` | Var pública | Worker | Sim (default possível) | Versão no health/observabilidade | `[vars]`/build metadata | `/api/v1/health` | A cada release | Observabilidade degradada |
| `RP_ID` | Var pública | Worker | Sim | Relying Party WebAuthn | Hostname estável; `deploy:prepare` | `config-validation` exige hostname válido, sem localhost em prod | Troca exige re-registro de passkeys | Passkeys falham/bootstrap inviável |
| `RP_NAME` | Var pública | Worker | Sim | Nome RP WebAuthn | `[vars]` | revisão de config | Baixo impacto | UX ruim |
| `ORIGIN` | Var pública/segurança | Worker | Sim | Origin permitida WebAuthn/CSRF | URL https completa; `deploy:prepare` | `config-validation`: https, host == RP_ID, sem path/query | Troca exige coordenação; passkeys afetadas | Login/passkey/CSRF falham |
| `SETUP_TOKEN` | Secret | Worker remoto | Sim | Bootstrap inicial | `wrangler secret put SETUP_TOKEN --config apps/api/wrangler.production.toml` | Setup endpoint autorizado; não logar | Rotacionar após bootstrap | Não cria conta inicial |
| `CSRF_SECRET` | Secret | Worker remoto | Sim | Assinatura CSRF | `wrangler secret put CSRF_SECRET ...` | Fluxos mutantes com CSRF válido | Rotação invalida tokens CSRF; planejar | Mutações falham/inseguras |
| `IP_HASH_SALT` | Secret | Worker remoto | Sim | Hash de IP/UA para rate limit/auditoria | `wrangler secret put IP_HASH_SALT ...` | Rate limit/auditoria sem IP puro | Rotação altera hashes futuros | Rate limit/auditoria degradados |
| `AI_API_KEY` | Secret opcional | Futuro/BYOK | Não | IA opcional | Não configurar por padrão | N/A | Se usado, rotacionar | Sem IA; esperado |

### 5.2 Achados de configuração

- `apps/api/wrangler.toml` é template com placeholders (`REPLACE_WITH_*`) — **correto**.
- `apps/api/wrangler.production.toml` existe localmente, gitignored, modo restrito observado (`-rw-------`), sem placeholders (`grep REPLACE_WITH` = 0). **Não lido por conteúdo sensível; não copiado.**
- `apps/api/wrangler.local.toml` existe localmente e gitignored. Contém valores locais/dummy conforme padrão esperado.
- `npm run deploy:check` passou contra `apps/api/wrangler.production.toml` local: “Config validada... Secrets ainda devem ser conferidos no Worker remoto antes do tráfego real.”
- `scripts/lib/config-validation.mjs` valida placeholders, segredos em `[vars]`, ausência de `DB_TEST`, binding DB, SPA fallback, `run_worker_first`, `_headers`/HSTS, `redact_query_string`. **Ponto positivo.**
- **Não verificado:** secrets realmente configurados no Worker remoto; database_id remoto corresponde ao D1 pretendido; `APP_VERSION`/`ORIGIN`/`RP_ID` ativos no ambiente remoto.

## 6. Banco de dados, migrations e recuperação

### 6.1 Inventário de migrations no filesystem auditado

| Migration | Estado no git local | Observação |
|---|---|---|
| `0000_init.sql`..`0003_core_studies.sql` | Rastreadas (`git ls-files`) | Base histórica |
| `0004_goals_milestones.sql`..`0013_overrated_nebula.sql` | **Não rastreadas** no HEAD local; presentes no filesystem | 10 migrations locais não commitadas no HEAD local; journal modificado |
| `apps/api/migrations/meta/_journal.json` | Modificado | Lista 0000..0013 |

**Risco:** pacote de migração não está limpo/confirmado no HEAD local. Em remoto, estado pode ser diferente (PR #1 mergeado segundo usuário), mas localmente não é auditável como artefato commitado limpo.

### 6.2 Backup/restore

| Item | Evidência | Estado |
|---|---|---|
| Scripts | `scripts/backup-d1.mjs`, `restore-d1.mjs`, `backup-drill.mjs`, `scripts/lib/d1-ops.mjs` | Presentes |
| Allowlist backup | `BACKUP_TABLES` tem 46 tabelas; `EXCLUDED_TABLES` tem 6; `MANAGED_TABLES` inclui `d1_migrations`; 13 triggers esperados | Código mais atual que várias docs antigas |
| Segurança backup | Exclui sessões/tokens/challenges/recovery/rate_limits/idempotency_keys | Positivo |
| Drill | `npm run backup:drill` existe no package.json; não executado nesta auditoria por tempo/ambiente Node 18 | **NOT VERIFIED nesta execução** |
| Restauração remota | Requer flags explícitas (`--allow-remote` conforme checkpoint/scripts anteriores) | Positivo por segurança; operação remota bloqueada |

### 6.3 Procedimento operacional proposto (não executado)

1. **Pré-backup:** confirmar autorização, congelar artefato/commit, identificar versão ativa do Worker, confirmar estado `d1_migrations` remoto (somente leitura autorizada).
2. **Backup:** `npm run backup:d1 -- --mode remote --allow-remote --config apps/api/wrangler.production.toml --out <dir-restrito>`.
3. **Validação backup:** conferir SHA-256, manifest, contagens, FK/integridade, triggers, ausência de tabelas sensíveis.
4. **Migração:** aplicar em workflow separado/aprovado, uma por vez, conferindo marker/objetos após cada arquivo; sem reapply cego.
5. **Smoke tests:** `/api/v1/health`, headers, 401 em rota protegida, login/setup conforme autorizado, rotas críticas.
6. **Verificação integridade:** `PRAGMA foreign_key_check`, contagem de tabelas/triggers/índices esperados, `d1_migrations`.
7. **Abort criteria:** backup inválido, migration marker divergente, FK inválida, trigger ausente, health 503 persistente, 5xx sustentado, schema incompatível.
8. **Recuperação:** rollback de Worker não reverte D1; restore remoto somente com decisão separada, backup íntegro e export prévio do estado atual.

## 7. Segurança

| Área | Evidência | Classificação | Observação |
|---|---|---|---|
| Auth/passkeys | `apps/api/src/modules/auth/*`, `packages/domain/src/auth-state.ts`, SECURITY.md | **PARTIAL** | Implementação parece robusta; não validada em ambiente real/prod nesta auditoria |
| Recovery codes | `recovery_codes`/`recovery_tokens` excluídos de backup; runbook admin-recovery | **PARTIAL** | Fluxo existe; perda total é irrecuperável por design |
| Sessions/cookies | `__Host-pos_session` HttpOnly/Secure/SameSite=Lax; `pos_csrf` separado | **PASS (código)** | Confirmar em produção HTTPS real |
| CSRF/Origin | middleware `originAndCsrf`, `Content-Type: application/json`, `X-CSRF-Token` | **PASS (código)** | Revisar cobertura em todas mutações |
| Rate limiting | `apps/api/src/middleware/rate-limit.ts`, D1 fixed window, fail-closed sem IP confiável | **FAIL (filesystem atual)** | `LIMITED_PATH_PREFIXES` não inclui `/api/v1/adaptation/` e `/api/v1/observations/`; rotas existem em `app.ts`. **Possível regressão ou divergência local vs remoto.** |
| Headers | HSTS, CSP API `default-src 'none'...`, no-store em `/api/v1/*` | **PASS (código)** | deploy check valida HSTS em `_headers` |
| Input validation | Zod no shared/API (padrão do repo) | **PARTIAL** | Não auditado endpoint por endpoint nesta execução |
| Logs/PII | observabilidade redige query; logs estruturados | **PARTIAL** | Necessita revisão contínua; não inspecionei todos os eventos |
| Dependências | `npm audit --audit-level=high` não executado (Node 18/ambiente) | **NOT VERIFIED** | CI historicamente roda audit; executar em Node 24 |
| Single-user isolation | ADR-0004, contexto single-tenant | **PARTIAL** | Reforçado documentalmente; risco residual se virar multiusuário sem ADR |
| Config produção | `wrangler.production.toml` gitignored, sem placeholders | **PARTIAL** | Bom localmente; remoto não verificado |

### Achados de segurança (resumo)

- **D49-SEC-001 (Alta, bloqueia produção):** rate limit central não cobre `adaptation` e `observations` no código auditado localmente. Impacto: abuso/custo de CPU/DoS lógico nessas rotas. Recomendação: incluir prefixos e aceitar raiz sem barra final; adicionar teste de regressão. Requer validação no commit remoto/main antes de produção.
- **D49-SEC-002 (Média):** documentação de segurança/contrato desatualizada em pontos (rate limit, health contract, deploy workflow). Impacto: operação incorreta. Recomendação: atualizar docs.
- **D49-SEC-003 (Média):** estado Git local sujo e divergente do remoto impede afirmar que controles aprovados no PR #1 estão no artefato auditado. Impacto: risco de publicar artefato errado. Recomendação: auditar commit limpo/CI verde.

## 8. Deploy e rollback

### 8.1 Pré-condições para deploy futuro (não executar agora)

- Autorização explícita separada do usuário.
- Artefato limpo: commit em `main` remoto, CI verde, worktree limpa ou release candidate isolada.
- `wrangler.production.toml` gerado a partir de template com valores reais aprovados; sem placeholders.
- Secrets remotos confirmados: `SETUP_TOKEN`, `CSRF_SECRET`, `IP_HASH_SALT`.
- D1 remoto criado/identificado; backup preventivo válido.
- Migrações remotas aplicadas em workflow separado com verificação.
- `deploy:check` e `wrangler deploy --dry-run` verdes com config real.
- Janela de smoke e rollback definida.

### 8.2 Rollback

- **Worker:** `wrangler versions/deployments` para identificar versão ativa e promover versão anterior com `@100%` após `--dry-run` e autorização explícita.
- **D1:** rollback de Worker **não** reverte schema/dados. Migrações aditivas/irreversíveis exigem forward-fix ou restore autorizado.
- **Risco:** código novo incompatível com schema antigo (ou vice-versa) requer ordem migração→deploy conforme compatibilidade. Não assumir rollback simétrico.

## 9. Observabilidade e operação

| Item | Estado | Evidência |
|---|---|---|
| Health endpoint | Implementado | `GET /api/v1/health` retorna `status, db, version, time, ready, checks`; 200/503 |
| Logs estruturados | Parcial | middleware de observabilidade/request logging no app; `redact_query_string=true` |
| Sinais de degradação | Definidos parcialmente | 503 health, 5xx, 429, DEPENDENCY_UNAVAILABLE |
| Nunca logar | Documentado | cookies, tokens, IP bruto, UA bruto, corpo, notas, valores sensíveis |
| Quotas/rate limits | Parcial | rate limit D1; limites Cloudflare não verificados |
| D1 falha | Parcial | health retorna 503; error handling existe |
| Verificação backup | Parcial | drill/script existem; execução recente não verificada nesta auditoria |

## 10. Testes e validações locais

| Validação | Resultado | Evidência/observação |
|---|---|---|
| Node/engine | **BLOCKED** | Sistema: `v18.19.1`, npm `9.2.0`; projeto exige Node `>=24 <25`, npm `>=11`; `.nvmrc` = 24 |
| `npm run deploy:check` (config produção local) | **PASS** | `Config validada: .../apps/api/wrangler.production.toml`; secrets remotos ainda precisam ser conferidos |
| `npm run format:check` | **NOT RUN** | Bloqueado por engine/ambiente e worktree suja; risco de ruído |
| `npm run lint` | **NOT RUN** | Bloqueado por engine/ambiente |
| `npm run typecheck` | **NOT RUN** | Bloqueado por engine/ambiente |
| `npm test` | **NOT RUN** | Bloqueado por engine/ambiente |
| `npm run test:integration` | **NOT RUN** | Bloqueado por engine/ambiente |
| `npm run build` | **NOT RUN** | Bloqueado por engine/ambiente |
| `npm run db:generate` | **NOT RUN** | Bloqueado por engine/ambiente |
| `npm run backup:drill` | **NOT RUN** | Bloqueado por engine/ambiente/tempo; operação local sensível a ambiente |
| `npm audit --audit-level=high` | **NOT RUN** | Bloqueado por engine/ambiente |
| E2E tocando `localhost:8788` | **NOT RUN (proibido)** | Restrição explícita do D49 |
| Inspeção estática/config | **PASS/PARTIAL** | Git, wrangler, scripts, docs, middleware, rotas inspecionados |

## 11. Achados classificados por severidade

| ID | Severidade | Evidência | Impacto | Recomendação | Bloqueia produção? | Exige autorização humana? |
|---|---|---|---|---|---|---|
| D49-GIT-001 | Alta | HEAD local `9794b82`, `origin/main` remoto `644c38e` via `ls-remote`; 381 alterações locais; ref local stale | Não é possível certificar artefato limpo publicado; risco de drift | Limpar/sincronizar worktree em branch/clone limpo; auditar commit `644c38e` exato | **Sim** | Sim, para qualquer ação git remota/destrutiva; não precisa para inspeção local |
| D49-SEC-001 | Alta | `apps/api/src/middleware/rate-limit.ts` `LIMITED_PATH_PREFIXES` não inclui `adaptation`/`observations`; `app.ts` registra essas rotas; domínio não define regras específicas | Rotas sensíveis sem rate limit central; abuso/CPU/quota | Corrigir middleware + testes; confirmar se já corrigido no remoto | **Sim** | Sim para deploy; correção de código pode seguir fluxo normal |
| D49-VAL-001 | Alta | Node `v18.19.1`/npm `9.2.0`; `.nvmrc` 24; engines `>=24 <25` | Validações locais não confiáveis/executáveis neste ambiente | Executar auditoria de testes em Node 24 limpo | **Sim** | Não, se ambiente local |
| D49-CFG-001 | Alta | Sem evidência de secrets remotos/D1 remoto/migrations remotas; `wrangler.production.toml` local existe mas remoto não verificado | Publicação pode falhar ou ser insegura | Checklist de configuração remota autorizado, com verificação somente leitura antes | **Sim** | **Sim** |
| D49-DOC-001 | Média | `docs/autonomous/CURRENT_STATE.md`, `KNOWN_ISSUES.md`, `RELEASE_READINESS.md`, `PRODUCTION_MIGRATION_PLAN.md`, deploy/restore docs desatualizados em relação a D35-D45/D49 | Operação baseada em documentação falsa | Atualizar docs e criar evidência D49 | **Sim** (governança) | Não |
| D49-MIG-001 | Média | Migrations 0004-0013 e journal modificados/untracked no HEAD local; remoto não inspecionado | Pacote de schema não auditável como limpo | Confirmar migrations no commit remoto; rodar drill/upgrade em ambiente limpo | **Sim** | Sim para aplicar remotamente |
| D49-OPS-001 | Média | CI sem workflow de deploy/migração/E2E; SECURITY.md diz deploy via workflow | Processo de release manual aumenta risco | Definir workflow separado com aprovação/ambiente protegido | **Sim** | Sim para configurar GitHub/env |
| D49-OBS-001 | Média | Sem medição de CPU p95/cotas reais; sem monitor externo aprovado | Pode violar limites Free sem detecção | Medir após publicação autorizada; definir alertas mínimos | **Sim** para Go final | Sim |
| D49-DOC-002 | Baixa | `docs/API_CONTRACTS.md` descreve health como `{status,version,time}`; código/shared retornam `ready,checks,db` | Clientes/runbooks podem assumir contrato errado | Atualizar contrato ou documentar compatibilidade | Não | Não |

## 12. Matriz Go/No-Go

| Critério | Evidência exigida | Estado | Bloqueia produção? |
|---|---|---|---|
| Código integrado | HEAD/CI do commit exato em main remoto, worktree limpa | **FAIL** | Sim |
| Configuração Worker | `wrangler.production.toml` real validado, bindings corretos, sem placeholders | **PARTIAL** | Sim |
| Secrets | Inventário e validação remota de `SETUP_TOKEN`, `CSRF_SECRET`, `IP_HASH_SALT` | **NOT VERIFIED** | Sim |
| D1 | Banco remoto identificado, migrations 0000..0013 aplicadas/verificadas, FK/triggers ok | **NOT VERIFIED** | Sim |
| Backup | Backup remoto recente + restore drill em ambiente limpo/Node 24 | **PARTIAL** | Sim |
| Segurança | Testes/revisão; rate limit completo; headers/auth/CSRF; sem high/critical | **FAIL** | Sim |
| Autenticação | Passkey/recovery smoke em ambiente real autorizado | **NOT VERIFIED** | Sim |
| Observabilidade | Health/logs/sinais e plano de monitoramento | **PARTIAL** | Sim |
| Domínio/HTTPS | RP_ID/ORIGIN/domínio final estável, HTTPS | **PARTIAL** | Sim |
| Quotas gratuitas | Verificação de limites Cloudflare Free e comportamento sob quota | **NOT VERIFIED** | Sim |
| Rollback | Runbook testado conceitualmente; versão anterior identificável | **PARTIAL** | Sim |
| Smoke tests | Evidências pós-deploy autorizadas | **NOT VERIFIED** | Sim |

## 13. Pendências que dependem do usuário

1. **Autorização explícita** para qualquer operação remota: deploy, `wrangler secret put/list`, D1 remoto create/migrations/backup/restore, DNS/domínio, Workers/R2/billing.
2. **Decisão de artefato de release:** confirmar se o alvo é `644c38e` remoto e como tratar a worktree local suja.
3. **Credenciais/acesso Cloudflare** com escopo mínimo, fora do chat/repos.
4. **Valores públicos de produção:** `RP_ID`, `ORIGIN`, `D1_DATABASE_ID` (sem expor secrets).
5. **Política de domínio:** manter `workers.dev` ou domínio custom (confirmar custo R$ 0).
6. **Janela de publicação e responsável por smoke/rollback**.

## 14. Estimativa de esforço por etapa futura

| Etapa | Esforço estimado | Pré-condição |
|---|---:|---|
| Higienizar estado git / auditar commit limpo | 0.5–1.5 h | acesso ao repo remoto/clone limpo |
| Corrigir rate limit adaptation/observations + testes | 0.5–1 h | confirmar estado remoto |
| Atualizar docs/runbooks/governança D49 | 1–2 h | nenhuma |
| Rodar validações completas em Node 24 limpo | 0.5–1 h | Node 24 |
| Preparar config/secrets remotos (sem executar segredos no repo) | 0.5–1 h | autorização + Cloudflare |
| Backup remoto + migrations remotas controladas | 1–2 h | autorização explícita |
| Deploy + smoke + observação inicial | 1–2 h | autorização explícita |
| **Total estimado** | **5–10.5 h** | depende de autorizações |

## 15. Decisão recomendada

**NOT READY FOR PRODUCTION.**

Motivos objetivos: estado Git local não auditável como artefato limpo do merge remoto; worktree suja; ambiente local sem Node 24 impede validação completa; rate limit central com lacuna observada no filesystem auditado; secrets/D1 remoto/migrações remotas não verificados; docs operacionais desatualizadas. A prontidão técnica não deve ser confundida com autorização de publicação.

## 16. Próxima etapa mais segura

1. **Sem operação remota:** criar um clone/worktree limpo a partir de `origin/main` (`644c38e`), instalar Node 24, executar `format/lint/typecheck/test/test:integration/build/db:generate/backup:drill/deploy:check/audit` e revalidar o achado D49-SEC-001 no código commitado. 
2. Atualizar docs de governança/runbooks com base nessa evidência limpa. 
3. Somente após isso e com autorização explícita separada: validar configuração remota (somente leitura), secrets, D1, backup, migrations, deploy dry-run e então publicação controlada.

## 17. Confirmação de conformidade

Confirmo explicitamente que **nenhuma operação remota foi realizada** nesta D49: sem deploy/publicação de Workers, sem migrações D1 remotas, sem criação/alteração/exclusão de D1/R2 remotos, sem escrita em D1/R2 remotos, sem alteração de DNS/domínios, sem configuração/alteração de secrets remotos, sem alteração de variáveis/bindings de produção, sem habilitação de billing, sem criação de recursos pagos, sem commits/pushes/merges/PRs, sem force push/reset/clean/descarte, e sem acesso/restart/reset/modificação de `https://localhost:8788`.
