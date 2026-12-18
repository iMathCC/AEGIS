# Roadmap — Personal OS

- **Versão:** 1.0 (Fase 0)
- **Data:** 2026-11-20
- **Status:** Fase 0 aprovada; Fase 1 em execução (progresso em §9); Entregas 12/12.1/12.2/12.3, 13 (Objetivos e Estratégia de Vida), 14 (Camada de Execução), 15 (Inteligência e Revisão), 16 (Planejamento Estratégico), 17 (Dados Pessoais), 18 (Inteligência e Decisão), 20, 21, 22 e 23 (correções G1–G5) em revisão local, sem deploy

O roadmap é organizado em **entregas verificáveis**, não em datas. Cada fase termina com critérios objetivos e o projeto deve permanecer executável ao final de cada etapa. Nenhuma fase começa sem aprovação da anterior.

---

## 1. Princípios de execução

1. **Vertical slices:** cada fase entrega algo utilizável de ponta a ponta (UI + API + banco + teste).
2. **Sem big bang:** módulos entram quando o núcleo estiver estável.
3. **Definição de pronto:** código + testes + documentação + deploy funcionando + critérios de aceite verificados.
4. **Medir antes de otimizar:** CPU, bundle, queries e uso de cota são medidos desde a Fase 1.
5. **Decisões registradas:** toda escolha relevante vira ADR; mudanças de rumo são explícitas.
6. **Nada de dependência paga:** qualquer necessidade de plano pago é uma decisão humana, não uma surpresa.

---

## 2. Visão das fases

| Fase | Nome | Resultado | Depende de |
| --- | --- | --- | --- |
| 0 | Planejamento | Especificação, arquitetura, modelo, segurança e roadmap aprovados | — |
| 1 | Fundação segura | App implantado, autenticado, com exportação e CI | Fase 0 aprovada |
| 2 | Núcleo operacional | Objetivos, projetos, tarefas, eventos, check-ins e dashboard v1 | Fase 1 |
| 3 | Métricas e análise | Métricas, agregações, gráficos, tendências e correlações | Fase 2 |
| 4 | Módulos de vida | Finanças, estudos, carreira, leitura, treino, bem-estar e hábitos | Fase 3 |
| 5 | Inteligência | Projeções, recomendações determinísticas e IA opcional | Fase 4 |
| 6 | Automação e maturidade | Backups, importação, integrações, offline avançado e hardening | Fase 5 |

---

## 3. Fase 0 — Planejamento (concluída)

### Entregáveis

- [x] Análise de requisitos e ambiguidades (`PRODUCT_SPEC.md`).
- [x] Verificação de compatibilidade da stack com Cloudflare (`ARCHITECTURE.md` §13).
- [x] Identificação de riscos de limites gratuitos (`ARCHITECTURE.md` §18).
- [x] Arquitetura lógica, topologia e monorepo (`ARCHITECTURE.md`).
- [x] Modelo de dados inicial (`DATA_MODEL.md`).
- [x] Contratos iniciais da API (`API_CONTRACTS.md`).
- [x] Requisitos de segurança (`SECURITY.md`).
- [x] Estratégia de testes (este documento §5).
- [x] Fases de desenvolvimento (este documento).
- [x] Decisões pendentes de aprovação (este documento §8).
- [x] ADRs (`docs/decisions/`).
- [x] `AGENTS.md`.

### Critério de conclusão

Especificação coerente, arquitetura documentada, modelo revisado, roadmap verificável e decisões pendentes explícitas. **Não há código de aplicação.**

### Saída

Aprovação humana das decisões da §8. Registro: Fase 0 aprovada e Tarefa 1.1 aprovada (commit `7b9e93c`). Permanecem **não aprovadas** as decisões D-13 (retenção de auditoria) e D-14; não devem ser tratadas como aprovadas.

---

## 4. Fase 1 — Fundação segura

**Objetivo:** colocar no ar um app autenticado, vazio, confiável e recuperável.

### 4.1 Entregáveis

1. **Monorepo npm workspaces** com `apps/web`, `apps/api`, `packages/shared`, `packages/domain`, `packages/db`.
2. **Tooling:** TypeScript estrito, ESLint, Prettier, Vitest, `.nvmrc` (Node 24), scripts raiz (`dev`, `build`, `test`, `typecheck`, `lint`).
3. **Worker + Hono** com:
   - `/api/v1/health`;
   - middleware de request ID, erros, headers de segurança, body limit;
   - D1 binding, Drizzle e migração inicial;
   - assets da SPA e fallback `index.html`.
4. **Autenticação por passkeys:**
   - bootstrap com `SETUP_TOKEN`;
   - login/logout, sessões, códigos de recuperação;
   - rate limit de auth;
   - auditoria de eventos de auth.
5. **Entidades mínimas:** `users`, `sources`, `areas`, `audit_log`, `sessions`, `passkeys`, `recovery_codes`, `auth_challenges`, `rate_limits`, `idempotency_keys`.
6. **Exportação/restauração** em JSON (banco vazio) com dry-run.
7. **Frontend:** shell responsivo, login, setup, página de áreas, tela de exportação, estados de erro/offline, PWA instalável.
8. **CI/CD:** lint + typecheck + testes + build + deploy em `main`; workflow separado de migração com aprovação.
9. **Observabilidade mínima:** logs estruturados, `X-Request-Id`, `job_runs` (estrutura).
10. **Documentação operacional:** como rodar localmente, configurar Cloudflare, aplicar migrações, restaurar backup.

### 4.2 Critérios de aceite (verificáveis)

- [ ] `npm ci && npm run lint && npm run typecheck && npm test && npm run build` passa do zero.
- [ ] `wrangler dev` sobe app + API localmente com D1 local.
- [ ] Deploy em `*.workers.dev` acessível por HTTPS em desktop e celular.
- [ ] Primeiro acesso só funciona com `SETUP_TOKEN`; após setup, endpoint retorna 409/403.
- [ ] Login por passkey funciona em Chrome desktop e Safari/iOS (ou Android).
- [ ] Código de recuperação funciona uma vez e invalida sessões.
- [ ] Sessão revogada deixa de acessar a API imediatamente.
- [ ] CSRF: POST sem `Origin`/token é rejeitado.
- [ ] Rate limit de login retorna 429 após o limite.
- [ ] Export JSON contém `exportVersion`, `schemaVersion`, counts e checksum.
- [ ] Restauração em D1 local limpo reproduz contagens e vínculos.
- [ ] Lighthouse: PWA instalável; acessibilidade ≥ 90 nas telas iniciais.
- [ ] Bundle inicial ≤ 250 KB gzip.
- [ ] CPU p95 das rotas de auth medida e documentada; nenhuma rota > 10 ms em benchmark local.
- [ ] `npm audit` sem high/critical.
- [ ] Nenhum segredo no repositório (`grep` + revisão).
- [ ] Migração aplicada do zero e a partir do schema anterior.
- [ ] README operacional permite um novo ambiente em < 30 min.

### 4.3 Fora da Fase 1

Dashboards, tarefas, métricas, módulos de vida, projeções, recomendações, IA, R2 obrigatório, notificações.

### 4.4 Riscos/gates

- **Gate de CPU:** se passkey verification + middleware exceder 10 ms com frequência, decidir entre otimizar, simplificar sessão ou rever auth (ADR-0003) antes de seguir. Ainda não medido em ambiente publicado (ver §9.2); medições locais são latência, não CPU.
- **Gate de domínio:** se o usuário quiser domínio próprio, decidir **antes** do cadastro de passkeys (RP ID é estável).

---

## 5. Estratégia de testes

### 5.1 Pirâmide

| Nível | Ferramenta | Escopo | Meta |
| --- | --- | --- | --- |
| Unitário de domínio | Vitest | Finanças, agregações, estatística, projeções, regras | ≥ 90% linhas em `packages/domain` |
| Contratos | Vitest + Zod | Schemas de entrada/saída, erros, versionamento | 100% dos schemas com caso válido/inválido |
| Integração de API | `@cloudflare/vitest-pool-workers` + D1 local | Rotas, auth, auditoria, migrações | Fluxos críticos por módulo |
| Componentes | Testing Library | Formulários, estados, acessibilidade básica | Fluxos principais |
| E2E | Playwright | Setup, login, CRUD, export/restore, offline | 5–8 cenários críticos |
| Migração | Script + D1 local | From scratch + upgrade | Toda migração |
| Performance | Script de benchmark + Lighthouse | CPU, bundle, p95 | Budgets da §7 |
| Segurança | Testes negativos | CSRF, authz, rate limit, XSS, SQLi | Casos do SECURITY.md |

### 5.2 Regras

- Relógio injetável (`Clock`) e PRNG semeado para determinismo.
- Fixtures sem PII real; dados sintéticos.
- Testes de regressão para todo bug corrigido.
- Sem testes dependentes de ordem/rede; integração usa D1 local.
- E2E em CI apenas em `main`/manual (custo de minutos); local no dia a dia.
- Cobertura não é meta isolada; regras críticas exigem testes independentemente do percentual.
- Teste de restauração: exportar → apagar banco local → importar → comparar counts/checksums.
- Teste de auditoria: mutação e log atômicos; update concorrente não gera log órfão.

### 5.3 CI (alvo < 5 min)

1. `npm ci`
2. `lint` + `typecheck`
3. `test` (unit + contracts)
4. `test:integration` (D1 local)
5. `build` + bundle budget
6. (main) deploy
7. (manual) migração

---

## 6. Fases 2–6 em detalhe

### Fase 2 — Núcleo operacional

**Entregáveis**

- CRUD de áreas, objetivos, projetos, tarefas e eventos (objetivos parcialmente atendidos na Entrega 13: criação/edição, transições, arquivamento, marcos e progresso; restauração e vínculo a projetos/tarefas seguem pendentes).
- Check-in diário.
- Visões diária/semanal/mensal.
- Dashboard v1 com 6–8 widgets definidos na aprovação.
- Histórico de auditoria visível.
- Busca simples e filtros.
- Testes de regras (status, hierarquia, recorrência básica).

**Aceite**

- Ciclo completo: criar objetivo → projeto → tarefas → concluir → ver progresso.
- Check-in único por dia, editável.
- Dashboard reflete dados em < 2 s (4G simulado).
- Nenhuma rota de dashboard faz varredura completa de tabelas.
- Acessibilidade e mobile validados nos fluxos principais.

### Fase 3 — Métricas e análise

**Entregáveis**

- Definições de métricas + observações + correção.
- Agregações diárias/semanais/mensais (`metric_daily`) + cron.
- Gráficos ECharts (linha, barra, área, heatmap) com lacunas explícitas.
- Tendência, médias móveis, variação, correlação com n e ressalvas.
- Drill-down de indicador.
- Painel de metas vs realizado.
- Seed de métricas a partir de check-ins/bem-estar (sem duplicar fatos).

**Aceite**

- Recalcular período produz resultado idêntico (teste golden).
- Observação supersedida não entra em agregados.
- Cron noturno executa em < 10 s de CPU.
- Gráficos não bloqueiam o bundle inicial (lazy).
- Correlação exibe n e aviso de causalidade.

### Fase 4 — Módulos de vida

Ordem sugerida (uma entrega por módulo, com aceite próprio):

1. **Finanças** (maior valor e maior risco): contas, categorias, transações, transferências, importação CSV, resumo mensal, patrimônio.
2. **Treino:** exercícios, treinos, séries, volume semanal.
3. **Leitura:** livros, sessões, progresso.
4. **Estudos:** cursos, sessões, horas.
5. **Bem-estar e hábitos:** medições, hábitos, logs, taxa de conclusão.
6. **Carreira:** competências, projetos, vínculos.

**Aceite por módulo**

- CRUD + listagem filtrável + export CSV.
- Regras de domínio testadas (ex.: transferência balanceada, páginas coerentes).
- Widget no dashboard da área.
- Nenhum módulo acessa dados de outro diretamente; dashboards compõem via API.
- Migração e índices revisados.

### Fase 5 — Inteligência

**Entregáveis**

- Projeções lineares/compostas/Monte Carlo com metadados e faixas.
- Cenários e comparação.
- Motor de regras de recomendações com evidências.
- Estados de recomendação e feedback.
- Interface opcional de LLM (BYOK), desabilitada por padrão, com redaction e auditoria.
- Testes de reprodutibilidade (mesmo input/seed → mesmo output).

**Aceite**

- Projeção exibe método, premissas, horizonte, incerteza e `inputHash`.
- Mudança de dados marca projeção como `stale`.
- Recomendação sem evidência é rejeitada pelo schema.
- Com IA desligada, todos os testes de aceite passam.
- Nenhuma chamada externa ocorre sem consentimento registrado.

### Fase 6 — Automação e maturidade

**Entregáveis**

- Backup semanal em R2 (opcional) + verificação + rotação.
- Importação de planilhas com mapeamento.
- Integrações com referência externa idempotente (quando houver fonte gratuita).
- Offline avançado (avaliar fila de mutações e resolução de conflitos).
- Painel de uso de cotas.
- Hardening de segurança, revisão de dependências, runbooks.
- Teste de restauração trimestral documentado.

**Aceite**

- Backup restaurável e teste documentado.
- Nenhuma integração quebra o functioning offline do núcleo.
- Uso mensal dentro do free tier por 30 dias consecutivos.
- Runbooks de incidente e restauração revisados.

---

## 7. Orçamentos e critérios de desempenho

| Métrica | Budget | Onde medir |
| --- | --- | --- |
| CPU por requisição (p95) | < 8 ms; nenhuma > 10 ms | benchmark local + logs |
| Queries por requisição | ≤ 8 | revisão + testes |
| p95 API (sem rede) | < 500 ms | testes de integração |
| Bundle inicial | ≤ 250 KB gzip | CI |
| Chunk de gráficos | ≤ 300 KB gzip | CI |
| Dashboard inicial (4G) | < 2 s | Lighthouse |
| Cobertura de domínio | ≥ 90% | CI |
| Tempo de CI | < 5 min | GitHub Actions |
| Escritas D1/dia | < 50% do limite free | painel/logs |
| Armazenamento D1 | < 50% de 500 MB | monitoramento mensal |

---

## 8. Decisões pendentes de aprovação humana

| ID | Decisão | Recomendação | Bloqueia | Consequência se adiada |
| --- | --- | --- | --- | --- |
| D-01 | Autenticação por passkeys + códigos de recuperação | Aprovar | Fase 1 | Sem auth não há app seguro |
| D-02 | Single-tenant (um usuário) | Aprovar | Modelo/API | Multiusuário mudaria schema e auth |
| D-03 | Domínio próprio ou `*.workers.dev` | `workers.dev` inicialmente | Cadastro de passkeys | Trocar depois exige re-registrar passkeys |
| D-04 | Escopo financeiro: manual + CSV, sem Open Finance | Aprovar | Fase 4 | Integração bancária adicionaria custo/complexidade |
| D-05 | Offline somente leitura na v1 | Aprovar | Fase 1/6 | Escrita offline exige sync/conflitos |
| D-06 | Sem e-mail/push de servidor; lembretes in-app | Aprovar | Fases 2/6 | Push/e-mail adicionam dependências e custo |
| D-07 | R2 opcional para backup (pode exigir cartão) | Habilitar só se aceitável; fallback manual | Fase 6 | Sem R2, backup é manual |
| D-08 | IA externa desabilitada por padrão (BYOK) | Aprovar | Fase 5 | IA obrigatória violaria R$ 0 e privacidade |
| D-09 | Horizontes de objetivo (90/365 dias) | Aprovar como padrão configurável | Fase 2 | Ajuste simples depois |
| D-10 | Campos do check-in diário | Aprovar lista da PRODUCT_SPEC §9/Q-05 | Fase 2 | Schema pode mudar com uso |
| D-11 | Indicadores do dashboard v1 | Definir 6–8 na aprovação | Fase 2 | Dashboard genérico demais |
| D-12 | Moeda BRL única, sem câmbio | Aprovar | Fase 4 | Multi-moeda exige taxas e regras |
| D-13 | Retenção de auditoria 12 meses | Aprovar | Fase 1 | Ajuste de job |
| D-14 | Adoção de `@tanstack/react-query` e `react-hook-form` | Aprovar | Fase 2 | Mais código manual, mais bugs |
| D-15 | Node 24 LTS como requisito | Aprovado (alterado pelo usuário) | Fase 1 | Build falha com Vite atual |

> D-15 foi aprovada com alteração: **Node.js 24 LTS** (não 22). Fixado em `.nvmrc`, `engines.node` (`>=24 <25`) e CI.

---

## 9. Progresso da Fase 1 e próxima tarefa

### 9.1 Concluído e aprovado

**Tarefa 1.1 — Bootstrap verificável do monorepo** (commit `7b9e93c`): workspaces, Node 24, TypeScript estrito, Hono + `/api/v1/health`, SPA Vite/React, Vitest, ESLint/Prettier, CI e README operacional.

**Tarefa 1.2 — Entrega 1 (spike WebAuthn/Workers):** compatibilidade de `@simplewebauthn/server@14.1.0` verificada no runtime Workers com 15 testes; relatório em `docs/spikes/001-webauthn-workers.md`. Sem polyfill nem imports `node:*`.

**Tarefa 1.2 — Entrega 2 (fundação de persistência): aprovada.**

1. `packages/db` com schema Drizzle de 12 tabelas, cliente D1, helper UUIDv7 e exports tipados.
2. Migrações versionadas em `apps/api/migrations`: `0000_init.sql`, `0001_audit_append_only.sql`, `0002_audit_no_replace.sql`, com journal do Drizzle Kit. Migrações aplicadas não são editadas; correções viram nova migração.
3. Banco do zero e upgrade validados em D1 local; seeds idempotentes (4 fontes de sistema + 8 áreas).
4. FKs com índice, checks de enums/formatos, auditoria append-only no banco, limite de 10 sessões ativas no estado final e padrão atômico `UPDATE ... AND version=?` + `INSERT ... SELECT ... WHERE changes()=1` no mesmo `db.batch()`.
5. Testes de integração em `apps/api/test/db` com binding descartável `DB_TEST`: 17 testes cobrindo schema, migração em sequência, FKs, unicidade, NOT NULL, índices em consultas críticas, CRUD e seeds.
6. Documentação atualizada: `DATA_MODEL.md`, `ARCHITECTURE.md`, `SECURITY.md` (runbook §14), ADRs 0006/0007 e novo ADR-0012.

### 9.2 Concluído, aguardando revisão

**Tarefa 1.2 — Entrega 3 (fundação de autenticação):**

1. Domínio puro em `packages/domain`: política de sessões/TTL/LRU, contadores WebAuthn, rate limit, segurança e erros tipados — 20 testes unitários.
2. Contratos Zod em `packages/shared/src/auth.ts`, consumidos por API e frontend; nenhuma duplicação de shape.
3. API: `GET /auth/csrf` e endpoints de setup, login, logout, logout-all, recuperação e gerenciamento de sessões em `/api/v1/auth/*`, com cookies `__Host-pos_session` (256 bits, SHA-256 no banco, 90 dias), `pos_csrf` e `pos_vid`.
4. Middlewares: contexto com sessão validada no D1 a cada requisição, allowlist de `Origin`, CSRF assinado (session/anon), `Content-Type` JSON, body limit de 16 KB, rate limits concretos com `Retry-After` e falha fechada, request ID e headers seguros.
5. WebAuthn com `@simplewebauthn/server@14.1.0`: UP/UV obrigatórios, challenge de uso único (10 min), contador crescente/zero aceito e igual/regressivo auditado como anomalia; falhas de verificação retornam `401`, consumo duplo retorna `409`.
6. Recuperação: 10 códigos de 128 bits exibidos uma vez, token de 256 bits por 10 min, uso único, sem criação de sessão; runbook administrativo sem bypass em `docs/operations/admin-recovery.md`.
7. Atomicidade: mutação + auditoria no mesmo `db.batch()`, guards `UNIQUE`/`changes()=1` para challenges, códigos e limite de 10 sessões (LRU). Testes de concorrência cobrem challenge duplo, código duplo e 14 logins simultâneos.
8. Frontend mínimo: setup, login, recuperação, exibição única dos códigos, confirmação, logout, listagem/revogação de sessões; token CSRF em memória, limpeza de caches privados no logout e service worker sem cache de `/api/v1/auth/*`.
9. Testes: domínio + API (80 no total), incluindo integração, segurança, concorrência e E2E em nível de Worker com autenticador virtual (`app.request` + D1 real, sem Playwright). Nenhuma migração nova; nenhuma dependência paga.

**Tarefa 1.2 — Entrega 4 (App Shell e dashboard inicial), em revisão local:**

1. App Shell com sidebar desktop, drawer mobile, header contextual, skip link, foco visível e estados ativo/hover/foco; dez itens de navegação em três grupos (`Núcleo`, `Áreas da vida`, `Sistema`).
2. O bootstrap de sessão foi extraído para `useSession` (`loading | anonymous | authenticated | error`), preservando WebAuthn, cookie HttpOnly, CSRF em memória e a limpeza de caches no logout. `401` é tratado como sessão expirada; falha de rede mostra erro com retry.
3. Roteamento com `react-router` (dependência já prevista no [ADR-0001](decisions/0001-stack-e-monorepo.md)): deep links, botão voltar, `NavLink` ativo e rota `*` para 404. Somente Visão geral e Configurações são módulos disponíveis; os demais renderizam páginas "Em preparação"/"Não configurada".
4. Dashboard com dados reais de `GET /auth/me` e `GET /health`: saudação, data no fuso do usuário, ciclo do produto, cards de áreas com status derivado, e seções de Objetivos, Atividade recente e Atenção/prioridades com estados vazios explicativos. Nenhum alerta, pontuação, recomendação ou gráfico simulado.
5. Gestão de sessões movida para `/configuracoes`, preservando listagem, revogação e logout (nesta/all) da Entrega 3.
6. Design system escuro com tokens Tailwind v4, ícones SVG próprios e componentes de loading/erro/vazio; cores do manifest PWA alinhadas ao tema.
7. 14 testes no frontend (navegação, status, formatação no fuso do usuário e estados de interface) via Vitest + renderização SSR; nenhuma dependência nova de teste. Nenhum endpoint, schema, migration ou secret novo.

**Tarefa 1.2 — Entrega 5 (modelo central e vertical slice de Estudos), em revisão local:**

1. Migração aditiva `0003_core_studies.sql`: `metrics`, `goals`, `goal_metrics`, `courses`, `study_sessions`, `metric_observations` (fonte canônica de fatos escalares, imutável, com correção por `superseded_by`), `events` com relações tipadas, `idempotency_key_reservations` e `operation_results` (ambas append-only). Migrações `0000`–`0002` intactas; `0003` testada do zero e como upgrade.
2. Proveniência: `study_minutes` semeado como `src_calculation`; cada sessão gera uma observação derivada (`study-minutes-v1`) e um evento tipado, gravados com a sessão, a auditoria e o resultado no mesmo `db.batch()`. Correção preserva a original e insere a substituição antes de vincular `superseded_by`.
3. Idempotência recuperável: chave canônica `v1|subject|method|path|clientKey`, reserva permanente antes da mutação, `claim` por PK como guard de concorrência, replay byte a byte de `operation_results` e limites validados antes de qualquer mutação.
4. API: 11 endpoints em `/api/v1/studies` (áreas, cursos, sessões, observações, correção, série e dashboard), com autenticação, CSRF, validação Zod, DTOs allowlist e paginação por cursor.
5. Frontend: página `/estudos` com registro real de cursos e sessões, resumo do período e listagem; o dashboard passou a exibir sessões e indicadores reais de Estudos em vez de empty states. Nenhuma biblioteca de D-14 foi adotada.
6. Decisões locais registradas em [ADR-0013](decisions/0013-modelo-central-estudos.md). **Permanecem não aprovados** ADR-0005, ADR-0008 e D-11/D-13/D-14. Sem Cron, filas, `metric_daily`, serviços pagos, segredos ou novas dependências.
7. Testes **executados**: domínio 34, web 30, API 77 (total 141). Integração de banco: 24 testes, incluindo 7 de schema/migração e 10 da vertical slice de Estudos. `npm run check` verde (format, lint, typecheck, test, build); bundle inicial 129,87 kB gzip, abaixo do limite de 250 kB.

**Fora do escopo das entregas 3, 4 e 5:** CRUD de objetivos/projetos/tarefas, motor de recomendações, export/restauração, R2, Cron Triggers, deploy e E2E browser-driven (Playwright). Finanças seguem fora da vertical slice.

**Tarefa 1.2 — Entrega 6 (preparação operacional, validada localmente em 21/11/2026):**

1. **Deploy configurável sem segredos no Git:** `apps/api/wrangler.toml` virou modelo com placeholders; `scripts/prepare-production-config.mjs` gera `apps/api/wrangler.production.toml` (gitignored, `0600`) a partir de `RP_ID`, `ORIGIN` e `D1_DATABASE_ID`; `check-production-config.mjs` valida placeholders, assets, bindings, `[secrets].required` e observabilidade. `wrangler deploy --dry-run` passou com valores sintéticos. **Nenhum deploy remoto foi executado.**
2. **Worker + assets + D1 local:** config local de exemplo passou a servir assets com o mesmo roteamento de produção (`not_found_handling = single-page-application`, `run_worker_first = ["/api/*"]`). Deep links e fallback SPA verificados em Chromium e Firefox.
3. **Backup/restauração verificável:** allowlist de 15 tabelas, seis tabelas sensíveis excluídas por política, manifest com contagens/migrações/SHA-256, restauração apenas em banco vazio. Drill em `/tmp/opencode/personal-os-drill-eRE495`: migrations em vazio, upgrade `0003` com dados, 15 tabelas/25 linhas exportadas, destruição isolada, restauração com checksum idêntico, 11/11 triggers, 0 FKs, seeds idempotentes. Runbook em `docs/operations/restore-drill.md`.
4. **Auth real em navegador:** E2E com autenticador virtual CDP no Chromium cobriu setup, cookie `__Host-pos_session`, login, criação de curso/sessão, configurações, logout, limpeza de caches privados, login novamente, revogação de uma/todas as sessões, ausência de cookie e recuperação com dispositivo diferente. Passkey no Firefox está **explicitamente ignorado** por não haver autenticador virtual via CDP.
5. **PWA/cache/offline:** service worker sem `runtimeCaching`, `cleanupOutdatedCaches`, limpeza que preserva apenas `workbox-precache-v2-*` e `Cache-Control: no-store, no-cache, must-revalidate` em todas as respostas de API. Offline carrega o shell precarregado e mostra erro de conexão; nenhum dado privado é cacheado.
6. **Segurança/observabilidade:** logs estruturados com request ID, método, caminho sem query, status, duração e código de erro, sem cookies/tokens/IP/UA/corpo; `redact_query_string = true`, `invocation_logs = false`; CSP inalterada (violação benigna da sonda JIT do Zod no Firefox degrada para jitless).
7. **Testes executados**: `npm run check` verde (domínio 34, web 32, API 81 — 147 no total —, lint, typecheck, format e build); `npm run test:integration` 24 testes; E2E 13 passed/1 skipped; `npm run backup:drill` verde; `npm audit --audit-level=high` sem high/critical (8 moderados em `glob`/`minimatch` via `vite-plugin-pwa`).
8. **Medições locais:** HTTP p95 113 ms, p50 39 ms; spans D1 p95 23 ms; máximo 8 spans D1 por requisição (limite ≤ 8); bundle 129,86 kB gzip (limite 250 kB); detalhes e limitações em `docs/operations/local-measurements.md`.
9. **Documentação/decisões:** runbooks `docs/operations/deploy.md`, `restore-drill.md` e `local-measurements.md`; `SECURITY.md`, `API_CONTRACTS.md` e este roadmap atualizados; [ADR-0014](decisions/0014-playwright-e2e.md) registra a justificativa da dependência Playwright (Apache-2.0, dev-only). ADR-0005/0008, D-11/D-13/D-14 seguem **não aprovados**.

**Tarefa 1.2 — Entrega 12 (consolidação do núcleo de dados e evolução do módulo de Estudos), em revisão local:**

1. **Contratos:** `localDate` em `packages/shared` rejeita datas impossíveis (ex.: `2026-02-30`); `listSessions`, `series`, `goals` e `dashboardStudies` usam `.strict()`; `listSessions`, `series` e `dashboardStudies` aceitam `courseId`, `goals` aceita apenas `from`/`to` (metas são por área), e `series` aceita `granularity=week`. Novos schemas `goalDtoSchema`, `createGoalRequestSchema`, `goalProgressSchema`, `courseMinutesSchema`, `periodDeltaSchema` e `dashboardStudiesResponseSchema` estendido (`byCourse`, `comparison`, `goals`, `algorithms`, `period.previousFrom/previousTo`); tipos como `GoalDto`/`StudiesDashboardData` passam a ser consumidos por API e web.
2. **Domínio:** `shiftLocalDate`, `buildCourseBreakdown`, `compareStudyPeriods`, `calculateGoalProgress` e `GOAL_PROGRESS_ALGORITHM = 'goal-minutes-progress-v1'`. Progresso com baseline 0, alvo em minutos, direção `increase`, ponderação por `weight`, `null` quando faltam dados, `achieved` = 100% e `cancelled` sem dados. Variação percentual é `null` quando a base anterior é zero; séries preservam lacunas como `null`.
3. **API:** `GET/POST /studies/goals` (com `Idempotency-Key`, CSRF e auditoria atômica sem texto livre sensível); dashboard ampliado com resumo, série diária, tempo por curso, comparação com o período anterior sem sobreposição, metas com progresso/histórico recortado pela janela e versões de algoritmo; série com `courseId`/semana. O fuso vem de `apiContext` (`userTimezone`), sem acoplamento do serviço de Estudos ao repositório de auth. Nenhuma tabela, migration SQL ou dado de produção foi alterado; metadados do Drizzle corrigidos (`_journal.json` com `0003` e novo `meta/0003_snapshot.json`), com `db:generate` validado sem diff conflitante. Drift pré-existente de `idx_audit_request_entity` mantido.
4. **Frontend:** ECharts 6.1.0 (Apache-2.0, gratuito) com imports seletivos (`echarts/core`, Line/Bar, Grid/Tooltip, CanvasRenderer), wrapper lazy e `animation: false`. Página de Estudos com filtros de 7/30/90 dias e curso, gráficos de evolução/comparação, tempo por curso, metas com barra de progresso e histórico, estados vazios/loading/erro, responsividade e "Carregar mais sessões"; formulário de sessão com observações opcionais e novo formulário de meta. Cliente HTTP unificado com tipos de `@personal-os/shared` e `readPage` lendo `meta.nextCursor/hasMore`.
5. **Orçamento:** o endpoint do painel usa 4 consultas no serviço (métrica, metas, observações, cursos) e até 2 adicionais quando há `courseId` (validar o curso e ler observações das metas sem filtro, já que metas são por área); com as 2 consultas de contexto (sessão e fuso), o total chega a 8, dentro do limite. Build medido: bundle inicial 133,34 kB gzip (CSS 5,68 kB), abaixo do limite de 250 kB; chunk lazy do ECharts 174,78 kB gzip (516,24 kB bruto), abaixo do critério de revisão de 300 kB gzip do ADR-0015, com aviso do Vite por exceder 500 kB não comprimido. CPU p95 em produção segue sem medição (gate da §7).
6. **Testes executados:** domínio 40, shared 3, web 35 e API 88 (14 arquivos; 10 anteriores + 6 novos de Estudos), todos passando — 166 no total. `npm run check` verde (format, lint, typecheck, testes e build); `npm run test:integration` 24 testes; `wrangler deploy --dry-run` verde (upload 1887,13 KiB / 334,29 KiB gzip); `drizzle-kit generate` sem diff conflitante. Migrações `0000`–`0003` aplicadas com sucesso em D1 local isolado tanto do zero quanto como upgrade, com seed idempotente, 21 tabelas e `PRAGMA foreign_key_check` sem violações. **Nenhum deploy, migration remota ou dado de produção foi alterado.**
7. **Decisões:** registro local em [ADR-0015](decisions/0015-delivery-12-nucleo-e-estudos.md). ADR-0005, ADR-0008 e D-11/D-13/D-14 permanecem **não aprovados**; nenhuma dependência paga, segredo ou serviço externo foi adicionado.

**Gate pendente:** CPU p95 em ambiente publicado ainda não medido; latências locais do spike, do health check, dos testes de integração e dos spans do explorer não são CPU de produção. O gate da §7 permanece aberto. Deploy, domínio, credenciais de produção e recursos remotos seguem bloqueados até autorização explícita.

### 9.3 Próximo passo

Verificação local da Entrega 12 concluída (check completo, build, integração, dry-run e migrações do zero/upgrade); verificação da Entrega 13 registrada na §9.5. Aguardar **revisão explícita das Entregas 3, 4, 5, 6, 12 e 13** e autorização humana para publicar: definir `RP_ID`/`ORIGIN`/D1 remoto e segredos, aplicar `0004` em workflow aprovado com backup preventivo e executar `npm run deploy` conforme `docs/operations/deploy.md`. Até lá, nenhuma etapa remota, domínio/DNS, push, segredo de produção ou deleção de dados reais. A aprovação de ADR-0005/ADR-0008 ou de D-11/D-13/D-14 é decisão humana separada.

### 9.4 Entrega 12.1 — revisão final, segurança e preparação para publicação (somente local, não executada)

Revisão das entregas 3, 4, 5, 6 e 12 com foco em segurança, consistência, documentação e preparação de deploy/rollback. Nenhum módulo novo, dependência paga, migração editada ou operação remota.

1. **Fase A — arquitetura/decisões:** entregas revisadas e coerentes com a documentação; divergências encontradas eram documentais (README desatualizado) e foram corrigidas. ADR-0015 mantido como decisão **local**; ADR-0005, ADR-0008, D-11, D-13 e D-14 **permanecem pendentes**, sem aprovação por consequência.
2. **Fase B — vulnerabilidades:** 8 moderadas classificadas individualmente em [SECURITY.md](SECURITY.md) §13.1 como **risco aceitável documentado**; todas dev-only (`npm audit --omit=dev` → 0). `npm audit` puro retorna 1 pelos moderados; `npm audit --audit-level=high` retorna 0; sem `npm audit fix --force`.
3. **Fase C — bundle:** ECharts confirmado como lazy com imports seletivos, cinco módulos registrados e todos usados, sem preload no HTML. Build final: inicial **442,95 kB bruto / 133,45 kB gzip** (CSS 28,84 kB / 5,81 kB gzip); chunk **516,24 kB bruto / 174,78 kB gzip** — dentro dos budgets de 250 kB e 300 kB gzip. Ressalva: precache do SW antecipa ~172 kB gzip; alterá-lo envolve trade-off de offline e depende de decisão humana.
4. **Fase D — limite de observações:** risco real confirmado (o corte de 10.000 linhas descartava as observações mais recentes). Corrigido com `truncated: boolean` em série, metas e dashboard via `LIMIT + 1`, sem `COUNT(*)`, sem migration, sem aumento do teto e sem query extra; aviso “dados parciais” na UI. Teste de regressão com 10.001 observações aprovado.
5. **Fase E — segurança:** sem regressão nas áreas revisadas. Corrigidos `UNIQUE` concorrente → `409` no `executeIdempotent` e a chave idempotente presa após erro no formulário. Título no snapshot de auditoria mantido como risco baixo aceitável (dado interno). Residuais pré-existentes documentados: `/studies` sem rate limit de aplicação, desvios menores de CSP e `findUser` sem filtro no modelo single-tenant.
6. **Fase F — testes executados:** `npm run check` verde — domínio **41**, shared **3**, web **36**, API **89** (**169** no total), lint/typecheck/format/build; `npm run test:integration` **24/24**; `npm run backup:drill` verde (migrations `0000`–`0003` em banco vazio e upgrade com dados, 15 tabelas, 0 violações de FK, 11/11 triggers, restore com checksum idêntico e seeds idempotentes); `npm audit` (8 moderados / 0 high-critical), `npm audit --audit-level=high` exit 0 e `npm audit --omit=dev` 0; dry-run de produção verde (1888,21 KiB / 334,60 KiB gzip). Testes nominais verificados para auth/CSRF/WebAuthn, autorização (401), integridade referencial, idempotência, datas/fuso e Estudos, incluindo o novo teste de truncamento.
7. **Fase G — publicação:** plano completo em [deploy.md](operations/deploy.md) §7 (SHA candidato ainda sem commit, alterações, migrations/backup, sequência, verificações pós-deploy, rollback da versão do Worker e impacto R$ 0). **Plano não executado**: sem deploy, migration remota, segredo, dado real ou push.
8. **Resultado:** pendências relevantes corrigidas ou documentadas; CPU p95 em produção continua sem medição e o gate da §7 permanece aberto. Recomendação: **Pronto com ressalvas** — publicar somente após autorização explícita e com o backup preventivo; não publicar automaticamente.

### 9.5 Entrega 13 — Objetivos e Estratégia de Vida (somente local)

1. **Módulo completo em `/objetivos`:** visão geral com fatos/métricas/recomendações separadas, cadastro e edição, filtros por área/situação/ordem, busca no título, paginação por cursor, marcos com versão própria, progresso ausente exibido como “Sem dados” e gráficos lazy reutilizando o padrão de Estudos. Nenhum dado de exemplo é exibido como real; loading/erro/vazio e foco/teclado/responsividade foram mantidos.
2. **API e contratos:** `/api/v1/goals` expõe áreas, dashboard, listagem, detalhe, criação, edição, transições (`complete`/`reopen`/`archive`), progresso e marcos. Zod `.strict()`, DTO allowlist, sessão+CSRF, `Idempotency-Key` na criação, duplicidade `409`, `If-Match` obrigatório nas mutações (`400`/`409`), auditoria atômica sem texto livre e no máximo 8 queries. A priorização `goal-attention-v1` é determinística, versionada e não executa ações; o progresso continua em `goal-minutes-progress-v1`.
3. **Integração com Estudos e dashboard:** sinais lidos de `study_minutes` real, sem duplicar observações nem afirmar causalidade. Objetivos sem vínculo retornam métricas zeradas e `percent: null`. O dashboard consome `GET /goals/dashboard` de forma degradável: falha do módulo não derruba o restante; `status.ts` passa a considerar o sinal real de Objetivos.
4. **Schema e migração:** `0004_goals_milestones.sql` cria `goal_milestones` com checks, FKs, `ON DELETE CASCADE` e três índices; testada em banco vazio e como upgrade de `0003` preservando objetivos/auditoria. `db:generate` não aponta drift (22 tabelas no schema). Nenhuma migração aplicada foi editada.
5. **Correção de portabilidade identificada na validação:** a allowlist de backup não incluía a tabela nova; `goal_milestones` foi adicionada (16 tabelas) e um marco fictício entrou no fixture do drill. O `npm run backup:drill` repetido passou com 16 tabelas/26 linhas, checksum de ida/volta igual, 11/11 triggers, 0 FKs e nenhuma tabela sensível restaurada.
6. **Testes executados:** `npm run check` verde — domínio **53**, shared **3**, web **42**, API **102** (**200** no total), format/lint/typecheck/build; `npm run test:integration` **28/28** (5 arquivos, incluindo 4 testes de migração `0004`); `npm audit --audit-level=high` exit 0 (8 moderados dev-only já classificados); `wrangler deploy --dry-run` verde (1952,29 KiB / 345,53 KiB gzip). Bundle inicial **480,17 kB bruto / 140,69 kB gzip** e chunk do ECharts **516,24 kB / 174,78 kB gzip**, dentro dos limites de 250 kB e 300 kB gzip.
7. **Documentação/decisões:** `API_CONTRACTS`, `DATA_MODEL`, `ARCHITECTURE`, `PRODUCT_SPEC`, `SECURITY`, runbooks e ADR-0016 atualizados no mesmo escopo. **Permanecem não aprovados** ADR-0005, ADR-0008, D-11, D-13 e D-14; não houve deploy, push, commit, migração remota, segredo, billing ou dado real alterado. Custo recorrente permanece R$ 0 na configuração Free.
8. **Ressalvas:** hierarquia ainda não valida ciclos com mais de um nível nem divergência de área entre pai/filho; não há restauração de objetivo arquivado, projetos/tarefas vinculados ou progresso derivado deles; `/goals/*` segue sem rate limit de aplicação; CPU p95 em produção e precache do ECharts continuam como pendências humanas. **Recomendação local: aprovado com ressalvas** — publicar somente com autorização explícita, backup e migração `0004` em workflow separado.

### 9.6 Entrega 14 — Camada de Execução (somente local)

1. **Objetivo e escopo:** fechar o caminho Objetivo → Projeto → Tarefa → Marco → Resultado com CRUD de projetos/tarefas, vínculo projeto↔objetivo many-to-many por IDs, dependências sem self-loop/ciclos, bloqueio manual distinto do bloqueio derivado, próxima ação determinística e linha do tempo. O progresso de objetivo permanece declarado/derivado de minutos de estudo; nenhum número é inferido de tarefas sem evidência de causalidade. Nenhuma recomendação é executada automaticamente.
2. **Contratos e domínio:** `plan`, `projects`, `tasks` e `execution` em `packages/shared` com Zod `.strict()`, DTOs allowlist, cursor e `limit` ≤ 200. `ProjectMilestoneDto` expõe os quatro estados (`pending|in_progress|completed|cancelled`) e `version`, permitindo `If-Match` também na edição de marcos. O motor puro em `packages/domain/src/execution.ts` versiona `task-progress-v1`, `milestone-progress-v1`, `project-progress-v1`, `project-activity-v1`, `task-blocking-v1`, `next-action-v1` e `execution-risk-v1`; canceladas ficam fora do denominador, sem trabalho elegível o percentual é `null` e conclusão explícita é 100%. Uma única base (tarefas ou marcos) evita dupla contagem. IDs sintéticos de arestas e eventos são UUIDv7-shaped e validados por teste de regressão.
3. **API:** `/api/v1/projects`, `/api/v1/tasks` e `/api/v1/execution` exigem sessão e CSRF; criações usam `Idempotency-Key`, mutações exigem `If-Match`, auditoria e proveniência são atômicas no mesmo `db.batch()` e texto livre fica fora dos snapshots. `GET /execution/dashboard` usa 3 consultas de serviço + 2 de contexto (5 no total); leitura parcial é sinalizada por `truncated`. Não foi adicionado rate limit de aplicação às novas rotas: o helper custa 2 consultas e estouraria o orçamento de 8; a ressalva já existe para `/goals/*` e `/studies/*` e precisa de decisão separada.
4. **Frontend:** `/projetos`, `/tarefas` e `/execucao` com filtros, busca, paginação por cursor, conclusão rápida, edição de marcos, dependências e linha do tempo. Objetivos linkam para `/projetos?goalId=<id>`; o dashboard central consome sinais reais de execução de forma degradável, sem derrubar os demais widgets. Nenhum dado de exemplo aparece como real; foco, teclado, contraste e responsividade foram mantidos.
5. **Schema, migração e backup:** `0005_execution_layer.sql` cria `projects`, `project_goals`, `project_milestones`, `tasks` e `task_dependencies`, todas com checks, FKs indexadas e `deleted_at`. Testada em banco vazio e como upgrade de `0004`, preservando objetivos/auditoria. A allowlist de exportação/restauração passou a 21 tabelas; `npm run backup:drill` cobre `0000`–`0005` com 21 tabelas/32 linhas, checksum de ida/volta igual, 0 violações de FK, 11/11 triggers e nenhuma tabela sensível restaurada. `npm run db:generate` não aponta drift (27 tabelas). Nenhuma migração aplicada foi editada.
6. **Testes executados:** `npm run check` verde — domínio **61**, shared **6**, web **61**, API **126** (**254** no total), além de format/lint/typecheck/build; `npm run test:integration` **32/32** (6 arquivos, incluindo 4 testes de migração); `npm audit --audit-level=high` exit 0 (8 moderados dev-only já classificados; `npm audit --omit=dev` também 0); `wrangler deploy --dry-run` verde (2071,90 KiB / 365,80 KiB gzip). Bundle inicial **542,85 kB bruto / 151,92 kB gzip** e chunk lazy do ECharts **516,24 kB / 174,78 kB gzip**, dentro dos limites de 250 kB e 300 kB gzip; o aviso do Vite por chunk >500 kB bruto permanece como nas entregas anteriores. CPU p95 em produção continua sem medição.
7. **Documentação/decisões:** `PRODUCT_SPEC`, `API_CONTRACTS`, `ARCHITECTURE`, `DATA_MODEL`, `SECURITY`, runbooks e ADR-0017 atualizados no mesmo escopo. **Permanecem não aprovados** ADR-0005, ADR-0008, D-11, D-13 e D-14; não houve deploy, push, commit, migração remota, segredo, billing ou dado real alterado. Custo recorrente permanece **R$ 0** na configuração Free.
8. **Ressalvas:** os repositórios adicionados em `packages/db` não são consumidos diretamente pelos serviços da API — estes usam Drizzle com projeções explícitas para preservar a semântica de cursor; não há restauração de projeto/tarefa excluídos nem histórico de vínculos de marcos; o rate limit residual e o precache do ECharts seguem como pendências humanas. **Recomendação local: aprovado com ressalvas** — publicar somente com autorização explícita, backup pré-migração e migrações `0004`/`0005` em workflow separado.

### 9.7 Entrega 15 — Inteligência determinística e revisão semanal (somente local)

1. **Objetivo e escopo:** transformar os fatos reais de Estudos, Objetivos, Projetos, Tarefas e Execução em observações, métricas, séries, tendências, alertas, recomendações, projeções, cobertura, linha do tempo e revisão semanal. Nenhum número é inferido para área sem fonte, nenhuma recomendação é executada e nenhuma IA externa é habilitada.
2. **Domínio e contratos:** motor puro em `packages/domain/src/intelligence.ts` com algoritmos versionados (`intel-metric-v1`, `intel-trend-v1`, `intel-consistency-v1`, `intel-alert-v1`, `intel-recommendation-v1`, `intel-projection-linear-v1`, `intel-coverage-v1`, `intel-weekly-review-v1`). Mínimos de 3 pontos para tendência e 4 para projeção, `null` para dado ausente e percentual indefinido. `packages/shared` exporta contratos Zod `.strict()` e DTOs allowlist, incluindo `series` semanal calculada sob demanda.
3. **API:** `/api/v1/intelligence/dashboard`, `/timeline`, `/reviews` e `/reviews/saved` exigem sessão e CSRF; entrada Zod e saída allowlist. `POST /reviews` usa `Idempotency-Key`, salva snapshot + auditoria no mesmo `db.batch()` e congela o snapshot; `PATCH /reviews/saved/:id` exige `If-Match`/`version`, muda apenas reflexões e preserva o snapshot original. Timeline lê `audit_log` real com cursor e DTOs sem JSON bruto. Dashboard = 5 consultas de domínio + 2 de contexto; revisão = 6 + 2, dentro do teto de 8.
4. **Frontend:** `/inteligencia` mostra fatos, séries com gráficos ECharts lazy somente quando há pontos observados suficientes, tendências, alertas, cobertura e limitações; `/revisao` permite semanas atual/anterior, salvar, atualizar reflexões com versão, consultar histórico e exibir snapshots congelados. Nenhum dado fictício é apresentado como real; foco, teclado e responsividade foram mantidos.
5. **Schema, migração e backup:** `0006_weekly_reviews.sql` cria apenas `weekly_reviews`, com checks, FK indexada, unicidade por semana e tamanhos limitados; testada em banco vazio e como upgrade de `0005`, preservando auditoria. `db:generate` não aponta drift (28 tabelas). Allowlist de backup ampliada para 22 tabelas; `npm run backup:drill` cobriu `0000`–`0006` com 22 tabelas/33 linhas, checksum de ida/volta igual, 0 violações de FK, 11/11 triggers e nenhuma tabela sensível restaurada.
6. **Testes executados:** `npm run check` verde — domínio **72**, shared **12**, web **65**, API **135** (**284** no total), além de format/lint/typecheck/build; `npm run test:integration` **35/35** (7 arquivos, incluindo a migração `0006`); `npm audit --audit-level=high` exit 0 (8 moderados dev-only já classificados); `npm run deploy:check` e `wrangler deploy --dry-run` verdes (2156,24 KiB / 382,60 KiB gzip). Bundle inicial **585,51 kB bruto / 162,01 kB gzip** e chunk lazy do ECharts **516,24 kB / 174,78 kB gzip**, dentro do limite de 250 kB gzip do inicial e 300 kB gzip do chunk; o aviso do Vite por chunk >500 kB bruto permanece como nas entregas anteriores. CPU p95 em produção continua sem medição.
7. **Documentação/decisões:** `PRODUCT_SPEC`, `API_CONTRACTS`, `ARCHITECTURE`, `DATA_MODEL`, `SECURITY`, runbooks e ADR-0018 atualizados no mesmo escopo. **Permanecem não aprovados** ADR-0005, ADR-0008, D-11, D-13 e D-14; não houve deploy, push, commit, migração remota, segredo, billing ou dado real alterado. Custo recorrente permanece **R$ 0** na configuração Free.
8. **Ressalvas:** não existe tempo de execução real de tarefas (apenas `estimate_minutes`), nem fontes de finanças/saúde/treino/leitura; essas áreas são explicitamente sinalizadas como não conectadas. O rate limit de aplicação permanece residual, o precache do ECharts e a CPU p95 em produção seguem como pendências humanas; o dashboard depende de as cinco consultas de domínio não crescerem. **Recomendação local: aprovado com ressalvas** — publicar somente com autorização explícita, backup pré-migração e `0006` em workflow separado.

### 9.8 Entrega 16 — Estratégia e Planejamento Pessoal (somente local)

1. **Objetivo e escopo:** conectar visão de vida, áreas estratégicas, metas reais, ciclos trimestrais, capacidade, priorização, trade-offs, cenários e revisão final. Nenhum dado fictício é exibido como real, nenhuma recomendação é executada, nenhuma projeção é gravada e nenhuma IA externa é habilitada.
2. **Domínio e contratos:** motor puro em `packages/domain/src/planning.ts` com `planning-cycle-v1`, `capacity-allocation-v1`, `strategic-prioritization-v1`, `tradeoff-analysis-v1`, `scenario-simulation-v1` e `quarterly-review-v1`. Períodos fechados e sobreposições incompatíveis são rejeitados; prioridade declarada nunca é sobrescrita por `suggestedPriority`; cenários clonam o estado lógico e não tocam fatos reais. `packages/shared/src/planning.ts` exporta Zod `.strict()` e DTOs allowlist, incluindo `preferences` (texto livre que não altera o cálculo) e `asOf` explícito na priorização.
3. **API:** `/api/v1/planning/*` com sessão, CSRF, `Idempotency-Key`, `If-Match`, auditoria atômica, paginação por cursor e allowlist de saída. Sinais de Inteligência vêm de `getIntelligenceIntegration`, o mesmo motor da Entrega 15. Revisão só para ciclos concluídos, com `snapshot_json` congelado e reflexões opcionais versionadas. Nenhuma rota grava projeções/recomendações.
4. **Frontend:** `/estrategia`, `/planejamento`, `/ciclos`, `/capacidade` e `/cenarios` consomem apenas a API tipada, com formulários reais, versionamento visível, comparação de cenários e snapshot congelado. Estados de carregamento/erro/vazio, foco visível, alvos ≥ 44 px e responsividade de 360 a 1920 px foram mantidos.
5. **Schema, migração e backup:** `0007_strategic_planning.sql` cria nove tabelas aditivas, reaproveitando `areas` e `goals` por extensão; testada em banco vazio e como upgrade de `0006`, preservando auditoria e dados anteriores. `db:generate` não aponta drift (37 tabelas). Allowlist de exportação/restauração ampliada para **31 tabelas**; `npm run backup:drill` cobriu `0000`–`0007` com 31 tabelas/43 linhas, checksum de ida/volta igual, 11/11 triggers, 0 violações de FK e nenhuma tabela sensível restaurada.
6. **Testes executados:** `npm run check` verde sob Node 24.22.3 (runtime declarado por `engines`/`.nvmrc`) — domínio **81**, shared **16**, web **65**, API **145** (**307** no total), além de format/lint/typecheck/build; `npm run test:integration` **38/38** (8 arquivos); `npm audit --audit-level=high` exit 0 (8 moderados dev-only já classificados); `npm run deploy:check` e `wrangler deploy --dry-run` verdes (2403,24 KiB / 415,41 KiB gzip). Bundle inicial **628,97 kB bruto / 170,80 kB gzip** (CSS 31,69 kB / 6,32 kB), dentro do limite de 250 kB; chunk lazy do ECharts **516,24 kB / 174,78 kB gzip**, dentro do critério de 300 kB. A inicialização com Node 18 falhou por incompatibilidade de runtime (`styleText`); nenhuma dependência foi alterada — a validação usou o Node 24 exigido pelo projeto.
7. **Documentação/decisões:** `PRODUCT_SPEC`, `API_CONTRACTS`, `ARCHITECTURE`, `DATA_MODEL`, `SECURITY`, runbooks e ADR-0019 atualizados no mesmo escopo. **Permanecem não aprovados** ADR-0005, ADR-0008, D-11, D-13 e D-14; não houve deploy, push, commit, migração remota, segredo, billing ou dado real alterado. Custo recorrente permanece **R$ 0** na configuração Free.
8. **Ressalvas:** não existe tempo de execução real (somente `estimate_minutes`), então a cobertura de estimativas é parcial por construção; não há fontes de finanças/saúde/treino/leitura. O rate limit de aplicação permanece residual, o precache do ECharts e a CPU p95 em produção seguem como pendências humanas. **Recomendação local: aprovado com ressalvas** — publicar somente com autorização explícita, backup pré-migração e `0007` em workflow separado.

### 9.9 Entrega 17 — Camada de dados pessoais e integração (somente local)

1. **Objetivo e escopo:** unificar coleta, validação, normalização, persistência, histórico, integração, análise e decisão para finanças, saúde, treino, leitura e tempo. Módulo único `life`, onze domínios modelados mais `life_import_batches`, com adaptadores tipados; nenhum app separado, fila, multiagente, banco adicional ou JSON livre substituindo modelagem.
2. **Domínio e contratos:** motor puro em `packages/domain/src/life.ts` com `LIFE_ALGORITHMS` (`life-import-dedupe-v1`, `finance-summary-v1`, `health-summary-v1`, `training-summary-v1`, `reading-summary-v1`, `time-summary-v1`, `life-integration-v1`). `packages/shared/src/life.ts` expõe Zod `.strict()` e DTOs allowlist; `reading_materials` usa `reading_status` modelado e o DTO expõe `status`. Valores desconhecidos permanecem `null`/`insufficient`, e ausência de registro não é inatividade.
3. **API:** `/api/v1/life/*` com sessão, CSRF, `Idempotency-Key` nas criações (replay `201` com `Idempotent-Replayed: true`), `If-Match` nas correções (`1`, `"1"`, `W/"1"`), auditoria atômica, paginação por cursor e limite ≤ 200. Preview de CSV/JSON não grava; a confirmação exige `confirm: true`, respeita 12.000 bytes/200 linhas, rejeita fórmulas de planilha e sinaliza duplicatas para revisão humana, sem deletar nada. Cursor inválido retorna `400`; ausência de `If-Match` em correção retorna `409`.
4. **Frontend:** `/financas`, `/saude`, `/treinamento`, `/leitura`, `/tempo`, `/importacoes` e `/integracao` disponíveis, com `/conhecimento` como alias de `/leitura`. O cliente HTTP é o mesmo de sempre; não há chamada direta a D1, Drizzle ou serviço externo, e nenhum dado fictício é exibido como real.
5. **Schema, migração e backup:** `0008_life_data.sql` cria doze tabelas aditivas com proveniência, versionamento, FKs indexadas, checks e índices de consulta, sem reescrever migrações aplicadas. Testada em D1 local isolado a partir de banco vazio e como upgrade de `0007`; `db:generate` não aponta drift. Allowlist ampliada de 31 para **43 tabelas**; `npm run backup:drill` cobriu `0000`–`0008` com 43 tabelas/56 linhas, SHA-256 de ida/volta igual (`bcec85a7037d060b686d7627903ee3e3d7b2b38f2e5393f513dfbe8347685fff`), 11/11 triggers, 0 violações de FK e nenhuma tabela sensível restaurada. O painel usa subconsultas escalares em uma consulta porque `UNION ALL` de onze termos estoura o limite do D1.
6. **Testes executados:** `npm run check` verde sob Node 24.22.3 — domínio **89**, shared **19**, web **65**, API **158** (**331** no total), além de format/lint/typecheck/build; `npm run test:integration` **43/43** (9 arquivos; 5 testes de migração `0008` e 8 de API `life`); `npm audit --audit-level=high` exit 0 (8 moderados dev-only já classificados); `npm run deploy:check` e `wrangler deploy --dry-run` verdes (**2521,46 KiB / 436,20 KiB gzip**), sem publicação. Bundle inicial **669,51 kB bruto / 179,54 kB gzip** (CSS 32,30 kB / 6,38 kB gzip), dentro do limite de 250 kB; chunk lazy do ECharts **516,24 kB / 174,78 kB gzip**, dentro de 300 kB. A inicialização com Node 18 falha por incompatibilidade de runtime (`styleText`); a validação usou o Node 24 exigido pelo projeto.
7. **Documentação/decisões:** `PRODUCT_SPEC`, `API_CONTRACTS`, `ARCHITECTURE`, `DATA_MODEL`, `SECURITY`, runbooks e ADR-0020 atualizados no mesmo escopo. **Permanecem não aprovados** ADR-0005, ADR-0008, D-11, D-13 e D-14; não houve deploy, push, commit, migração remota, segredo, billing, domínio/DNS, promoção/rollback de Worker ou dado real alterado. Custo recorrente permanece **R$ 0** na configuração Free.
8. **Ressalvas:** não há integração bancária/Open Finance, sincronização com dispositivos, escrita offline nem IA externa; importação exige revisão humana e não exclui duplicatas. O rate limit de aplicação permanece residual em `/life/*`, o precache do ECharts e a CPU p95 em produção seguem como pendências humanas. **Recomendação local: aprovada com ressalvas** — publicar somente com autorização explícita, backup pré-migração e `0008` em workflow separado.

### 9.10 Entrega 18 — Inteligência, decisão e revisão integradas (somente local)

1. **Objetivo e escopo:** conectar estratégia, execução, planejamento, dados de vida, inteligência e revisão em um sistema de decisão explainable. Nenhum número oficial é calculado por IA, nenhuma recomendação é executada automaticamente e nenhuma ação de dados é removida.
2. **Domínio e contratos:** motor puro em `packages/domain/src/decision.ts`, com `DECISION_ALGORITHMS`, fórmula e pesos de prioridade versionados, catálogo de pares (`CROSS_DOMAIN_CATALOG`) e janelas equivalentes em `decisionPeriods`. `packages/shared/src/decision.ts` define Zod `.strict()` para queries e DTOs allowlist, incluindo `explanation` com fontes, cálculo, ausências, confiança, algoritmo, limitações e `cannotConclude`.
3. **API:** rotas em `/api/v1/intelligence/*` (`life-dashboard`, `cross-domain`, `catalog`, `alerts`, `recommendations`, `next-actions`, `performance-review`, `alerts/:id/acknowledge`, `alerts/:id/dismiss`), com sessão, CSRF, `Idempotency-Key`, `If-Match`/`version`, auditoria atômica, paginação por cursor, limite ≤ 200, isolamento por titular e allowlist de saída. Correlação só é estimada quando as unidades são compatíveis; nos demais pares a relação é descritiva e `causality: 'not_claimed'`.
4. **Frontend:** `/inteligencia/vida`, `/inteligencia/alertas`, `/inteligencia/decisoes` e `/inteligencia/revisoes` usam o cliente HTTP tipado. Áreas sem evidência aparecem como `insufficient_data`, `null` nunca vira zero, prioridade sugerida não substitui a declarada, e a interface funciona com dados parciais, com foco visível, rótulos e responsividade de 360 a 1920 px. Nenhum módulo ECharts novo.
5. **Schema, migração e backup:** `0009_decision_alert_states.sql` cria apenas a tabela de estado de alertas (ack/dismiss), com `version` otimista, `rule_version`, proveniência, checks, FK indexada e índice de consulta, sem reescrever migrações aplicadas. Testada em D1 local a partir de banco vazio e como upgrade de `0008`; allowlist de backup ampliada de 43 para **44 tabelas**; drill local cobre `0000`–`0009` com estado de alerta fictício, 11/11 triggers, 0 violações de FK e SHA-256 de ida/volta igual.
6. **Testes executados:** sob Node 24: `format:check`, lint, typecheck, `npm test` (**419 testes**: domínio 131, shared 27, web 84, API 177), `npm run test:integration` (**45/45**), `npm run build`, `npm run deploy:check`, `wrangler deploy --dry-run` (**2624,64 KiB / 459,27 KiB gzip**) e `npm audit --audit-level=high` (exit 0; 8 moderados dev-only). `npm run db:generate` sem drift; migração `0009` testada do zero e como upgrade de `0008`; drill local com 44 tabelas/57 linhas e SHA-256 de ida/volta igual.
7. **Documentação/decisões:** `PRODUCT_SPEC`, `API_CONTRACTS`, `ARCHITECTURE`, `DATA_MODEL`, `SECURITY`, runbooks e ADR-0021 atualizados no mesmo escopo. **Permanecem não aprovados** ADR-0005, ADR-0008, D-11, D-13 e D-14; não houve deploy, push, commit, migração remota, segredo, billing, domínio/DNS, promoção/rollback de Worker ou dado real alterado. Custo recorrente permanece **R$ 0** na configuração Free.
8. **Ressalvas:** alertas e recomendações são derivações determinísticas, não diagnósticos; ausência de registro não é ausência de atividade; correlação não estabelece causalidade; o estado de alerta é a única informação persistida. Rate limit de aplicação residual, precache do ECharts e CPU p95 em produção seguem como pendências humanas. **Recomendação local: aprovada com ressalvas** — publicar somente com autorização explícita, backup pré-migração e `0009` em workflow separado.

---

## 10. Definition of Done (todas as fases)

- Código revisado e tipado (sem `any` injustificado).
- Testes relevantes verdes; nenhum teste ignorado silenciosamente.
- Migrações testadas (from scratch + upgrade) e documentadas.
- Auditoria/proveniência implementadas para dados de domínio.
- Segurança revisada (checklist do SECURITY.md).
- Performance dentro dos budgets.
- Documentação atualizada (incluindo ADR, se decisão estrutural).
- Deploy funcionando em produção ou ambiente de prévia.
- Rollback/recuperação possível por backup.
- Critérios de aceite da fase demonstrados, não presumidos.

---

## 11. Entrega 20 — auditoria local e verificação remota somente leitura

1. **Escopo e método:** auditoria local profunda das Entregas 12/12.1/12.2 e 13–19 com código como evidência
   primária, verificação remota somente leitura e correções locais de baixo risco; sem relatórios intermediários.
2. **Git:** `main`, baseline HEAD `25805de3eb693c37e3cfab85a7b4abffac4c128e` com 0/0 contra `origin/main`;
   após as correções locais, 106 untracked/51 modified; após a documentação D20, 109 untracked/57 modified.
   Nenhum commit, push, PR, merge ou alteração remota.
3. **Remoto (Wrangler 4.166.0):** apenas metadados de conta/worker, `deployments`/`versions`, estado de
   migrações D1, linhas de `d1_migrations` e metadados de `sqlite_master`, com `GET`/`HEAD`; nenhuma linha
   pessoal, token, cookie ou segredo lido, `Set-Cookie` redigido. URL
   `https://personal-os.imathscc.workers.dev`; deployment ativo `3c262c3f-b50d-4ee1-bffc-90dfa114cf00`
   (2026-11-21T17:34:45.763Z, origem `Secret Change`). D1 remoto com `0000`–`0003` aplicados em
   2026-11-21 14:42:44/45 e `0004`–`0009` não aplicados; 23/55/11 objetos remotos contra 22/55/11 locais,
   única diferença `_cf_KV`. Sondas: `/` 200 (CSP/HSTS/`no-store`), health 200 (`version 0.1.0`),
   `auth/me` 401, `studies/areas` 401, `auth/csrf` 200; API sem CSP por decisão de camada.
4. **Validação:** `format:check`, lint, `typecheck`, 434 testes (domínio 136, shared 27, web 89, API 182),
   integração 45/45, E2E 13 passados/1 skip, drill 44 tabelas/57 linhas com SHA-256
   `8b88b51f277fcf1bd491e6c04a16ce3a5ba845669d474e4580bb4920ebbf20bb`, 11/11 triggers, 0 FKs, roundtrip
   igual, 6 casos negativos e origem somente leitura; testes focados 6/6; `db:generate` sem drift; build
   `720,42 kB / 189,64 kB gzip` (ECharts lazy `516,24/174,78 kB`; precache 15 entradas/1311,79 KiB);
   `deploy:check` OK; dry-run `2625,45 KiB / 459,38 KiB gzip`; `npm audit --audit-level=high` 0 high/critical
   (8 moderados dev-only).
5. **Correções locais:** P0 média de área em metas com `progressSum`/truncamento; P1 expiração ISO não finita,
   progresso `null` em `GOAL_DUE_SOON_LOW_PROGRESS`, `DecisionAlertInput.today`, atividade com timezone e
   helper D1 atômico de auth apenas em `/auth/*`; `listCycles` em lote e dashboard reaproveitando
   capacidade/áreas; frontend com `?alert=<id>`, `hasNextCursor`, `Idempotency-Key` estável, prompts PWA,
   alvos 44 px e ARIA em Life; backup fail-closed; teste de execução com `local_date` via timezone. Nenhum
   schema alterado nem migration aplicada reescrita.
6. **Ressalvas:** publicação não autorizada; nenhum deploy, promoção, migração remota, escrita remota,
   segredo, DNS ou billing alterado; ADR-0005, ADR-0008, D-11, D-13 e D-14 pendentes; CPU p95 e cotas reais
   não verificados sem carga artificial; rate limit só `/auth/*`; API sem CSP; `operation_results` com retenção
   indefinida; `idx_audit_request_entity` fora do schema Drizzle; índice ausente em
   `life_import_batches.source_id`; CHECK de resposta de idempotência divergente; precache 174,78 kB gzip;
   dashboard de planejamento com 18 consultas (> ~8); `quick_check` explícito no lugar de `integrity_check`.
   Custo recorrente **R$ 0** no Free, sem serviço pago, cartão ou IA externa.

---

## 12. Entrega 21 — fechamento técnico local dos bloqueios da Entrega 20

1. **Escopo:** somente trabalho técnico local, sem relatórios intermediários, deploy, publicação, promoção de versão,
   tráfego, migração remota, escrita remota, segredo, DNS, billing, dependência paga, IA externa ou novo módulo.
   Decisões humanas pendentes não foram aprovadas por delegação.
2. **D1 e orçamento:** o painel de planejamento e o dashboard de Inteligência passaram a usar uma instrução SQL com
   colunas escalares JSON, reaproveitando o mesmo dataset. A medição instrumentada foi `/planning/dashboard`
   `prepares:20 → 4` (1 `batch` de 1), `/intelligence/dashboard` `7 → 4` (1 `batch` de 1), `/planning/capacity`
   `4 → 5` e `/planning/prioritization` `7 → 8` — as duas últimas altas pelo custo intencional da reserva central
   de rate limit. Tetos automáticos: 5/5/8/5, sem `exec()` e com no máximo um `batch()`. Subconsultas escalares
   substituíram `UNION ALL` longo, que falhava com `too many terms in compound SELECT: SQLITE_ERROR`.
3. **Rate limit:** middleware central cobre rotas registradas com escopo de usuário autenticado ou IP; health,
   `/auth/csrf` e caminhos não registrados não consomem cota. A reserva `claimRateLimitSlot()` é atômica e falha
   fechada; o contador de falhas só é gravado quando a regra define `failureLimit`. Cobertura e custo estão em
   `apps/api/test/auth/rate-limit-central.test.ts` e `apps/api/test/db/query-budget.test.ts`.
4. **CSP/headers:** API JSON recebe `default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none';
   object-src 'none'` como defesa em profundidade, coerente com a CSP da SPA em `_headers`, que passou a declarar
   `manifest-src`, `worker-src`, `child-src`, `upgrade-insecure-requests` e fontes de estilo mais estritas. Nenhuma
   proteção existente foi relaxada para satisfazer teste.
5. **Schema e migração:** `0010_index_alignment.sql` alinha `idx_audit_request_entity` e adiciona
   `idx_life_import_batches_source_id` com `CREATE INDEX IF NOT EXISTS`, sem reescrever migrações aplicadas.
   Snapshot/journal foram gerados pelo Drizzle Kit; testes cobrem instalação do zero e upgrade preservando dados;
   `db:generate` não aponta drift. Nada foi aplicado no remoto.
6. **Retenção e backup:** `operation_results` continua append-only, com classes de payload, semântica de replay e
   quatro alternativas humanas documentadas em `DATA_MODEL.md` §9.1; nenhum registro foi apagado ou expirado. O drill
   local teve 44 tabelas/57 linhas, 11/11 triggers, 0 FKs, 6 casos negativos, origem somente leitura e SHA-256
   `7317b0b3fa88ee5c60eb9a7f506c2442a2b3e36d19a3ce9757bcb6977079d7a9`; `quick_check` segue explicitamente
   registrado como fallback autorizado pelo D1 local.
7. **Validação:** `format:check`, lint e typecheck verdes; `npm test` com **442** testes (domínio 136, shared 27,
   web 89, API 190); integração **48/48**; E2E **13 passados/1 skip**; testes de script **6/6**; `db:generate`
   sem drift; build `720,42 kB / 189,64 kB gzip` (ECharts lazy `516,24/174,78 kB`; precache 15 entradas/1311,79 KiB);
   `deploy:check` OK; dry-run `2659,11 KiB / 465,39 KiB gzip`; `npm audit --audit-level=high` com 0 high/critical
   (8 moderados dev-only).
8. **Classificação:** **BLOQUEADO POR DECISÃO HUMANA**. Publicação, aplicação remota das migrações `0004`–`0010`,
   política de retenção, ADR-0005, ADR-0008, D-11, D-13, D-14 e medição de CPU p95/cotas reais continuam dependentes
   de autorização. Nenhum deploy, push, commit, PR, migração remota ou dado real ocorreu; custo recorrente **R$ 0** no
   plano Free.

---

## 13. Entrega 22 — dossiês, governança e prontidão local

1. **Escopo:** somente análise e preparação local, sem relatórios intermediários, deploy, publicação, promoção de
   versão, migração remota, escrita remota, segredo, DNS, billing, dependência paga, IA externa, purge, deleção ou
   aprovação de decisão pendente. Nenhuma consulta remota foi feita; o estado remoto continua sendo o baseline
   histórico da Entrega 20.
2. **Decisões:** [`DELIVERY_22_DECISION_DOSSIER.md`](decisions/DELIVERY_22_DECISION_DOSSIER.md) documenta ADR-0005,
   ADR-0008, D-11, D-13 e D-14 com 13 pontos de evidência cada. Recomendações técnicas: aceitar ADR-0005 com
   ressalvas; diferir ADR-0008 com gatilhos; formalizar 8 sinais já existentes em D-11; manter D-13 indefinida até
   decisão; diferir D-14. **Nenhuma foi aprovada.**
3. **Governança:** [`DATA_GOVERNANCE.md`](operations/DATA_GOVERNANCE.md) registra o estado real de `audit_log`,
   reservas, resultados e replay, a allowlist de 44 tabelas do backup lógico, a distinção do export JSON de 43
   tabelas e as alternativas A–D de `operation_results`. Nenhuma expiração, purge ou mudança de retenção foi
   implementada. Foram documentados gaps que exigem PR/decisão separados: guarda `INSERT OR REPLACE` ausente em
   reservas/resultados, texto livre em snapshots de auditoria e `CF-Connecting-IP` ausente.
4. **Observabilidade:** [`OBSERVABILITY.md`](operations/OBSERVABILITY.md) inventaria os logs estruturados reais
   e a configuração gratuita; `durationMs` é wall-clock, não CPU p95. Não existem `rows_read/rows_written`,
   `job_runs`, cron, agregados ou medição de cotas em produção.
5. **Migração:** [`PRODUCTION_MIGRATION_PLAN.md`](operations/PRODUCTION_MIGRATION_PLAN.md) recomenda aplicar
   `0004`–`0010` **antes** de publicar o Worker atual, com backup preventivo, verificação por etapa e sem rollback
   destrutivo como padrão. A simulação local cobriu interrupção entre `0005` e `0006` e falha explícita do código
   atual sobre `0003`.
6. **Sondas locais:** `apps/api/test/release/local-probes.test.ts` cobre oito leituras concorrentes com orçamento
   de statements, isenção de cota em health/CSRF/404, limite concorrente de setup, D1 indisponível com fail-closed e
   recuperação, interrupção `0003 → 0010` e rejeição de exclusão em `operation_results`. Também revelou que rota
   protegida com D1 indisponível devolve `500 INTERNAL_ERROR` genérico, registrado como gap operacional.
7. **Validação:** `format:check` (após ajuste de estilo no teste corrigido), lint e typecheck verdes; `npm test`
   com **448 testes** (domínio 136, shared 27, web 89, API 196); integração **48/48**; sondas locais **6/6**;
   drill **44 tabelas/57 linhas**, 11/11 triggers, 0 FKs, 6 casos negativos e SHA-256
   `1508c417b5e445640360e8d9e3bd491d397793aa1f3c7d8912c31efb22d5c2fd`; `db:generate` sem drift; build
   `720,42 kB / 189,64 kB gzip` (ECharts lazy `516,24/174,78 kB`; precache 15 entradas/1311,79 KiB);
   `deploy:check` OK; dry-run `2659,11 KiB / 465,39 KiB gzip`; `npm audit --audit-level=high` com 0 high/critical
   (8 moderados dev-only). Expectativa dependente da data em teste de Inteligência foi corrigida para a janela
   móvel de 28 dias e lacunas `null`; código de produção não foi alterado. Detalhes em
   [`RELEASE_READINESS.md`](operations/RELEASE_READINESS.md) §6.
8. **Classificação:** **BLOQUEADO POR DECISÃO HUMANA E POR EVIDÊNCIA**. Publicação, migração remota, retenção,
   decisões pendentes e medição de CPU p95/cotas exigem autorização. Nenhum dado real, segredo, DNS, billing ou
   configuração remota foi alterado; custo recorrente permanece **R$ 0** no plano Free.

---

## 14. Entrega 23 — correções locais dos gaps G1–G5

1. **Escopo:** mudanças locais, pequenas e testáveis; sem commit, push, PR, deploy, migração remota, escrita remota,
   segredo, DNS, billing, dependência paga, IA externa, purge ou deleção. Todo o trabalho anterior permanece
   não-commitado e intacto; nenhuma decisão da Entrega 22 foi aprovada.
2. **G4 (atomicidade):** reserva, `claim`, mutação, auditoria e resultado passaram a gravar no **mesmo**
   `db.batch()`. Replay é lido antes da reserva; reserva órfã de versões anteriores continua recusada com `409` —
   não há estado novo para distingui-la de operação em voo.
3. **G1 (append-only):** a migração aditiva `0011_idempotency_no_replace.sql` cobre `INSERT OR REPLACE` em reservas e
   resultados. Repetições legítimas usam `INSERT ... SELECT ... WHERE NOT EXISTS`, aprovado por teste de SQL real.
4. **G3 (origem):** `CF-Connecting-IP` é validado como IP literal; cabeçalhos de proxy não confiáveis são ignorados.
   Sem origem confiável em produção, rotas com escopo IP falham fechado com `503 DEPENDENCY_UNAVAILABLE`; o fallback
   por `posVid` existe somente quando `DB_TEST` está presente. Nunca há `ipHash = ''`.
5. **G2 (minimização):** `sanitizeAuditJson` centraliza a remoção de texto livre e limita `title`/strings em todo
   snapshot gravado por `auditStatement`; `title` é preservado porque a linha do tempo o consome.
6. **G5 (diagnóstico):** falhas do D1 são classificadas em `constraint` (`409 CONFLICT`), `unavailable`/`execution`
   (`503 DEPENDENCY_UNAVAILABLE`) e demais (`500 INTERNAL_ERROR`), com log `data_store_failure` sem mensagem, SQL,
   valores, cookies ou tokens.
7. **Validação:** `format:check`, lint e typecheck verdes; `npm test` com **468 testes** (domínio 136, shared 27,
   web 89, API 216); integração **51/51**; drill **44 tabelas/57 linhas**, **13/13 triggers**, 0 FKs, checksum de
   ida e volta igual; `db:generate` sem drift; build verde; `deploy:check` com config sintética em `/tmp`;
   `npm audit --audit-level=high` sem high/critical (8 moderados, apenas dev).
8. **Classificação:** G1, G2, G3 e G5 **CONCLUÍDAS** no escopo local; G4 **PARCIALMENTE CONCLUÍDA** — o lote é
   atômico para operações novas, mas reservas órfãs de versões anteriores continuam em `409` e exigiriam decisão
   humana para limpeza. Publicação, aplicação remota de `0004`–`0011`, retenção/purge, decisões pendentes e medição
   de CPU p95/cotas reais seguem **BLOQUEADAS POR DECISÃO HUMANA OU POR EVIDÊNCIA**. Custo recorrente permanece
   **R$ 0** no plano Free.

## 15. Entrega 25 — Daily Command Center & Personal Workflow (somente local)

1. **Escopo:** unir inteligência, estratégia, objetivos, projetos e tarefas em um fluxo operacional com `/hoje` como
   porta de entrada. Nenhuma entidade, tabela, endpoint de API, migration, módulo de servidor, serviço, dependência,
   segredo, IA externa, cartão ou serviço pago foi adicionado. Nada foi commitado, publicado, enviado, migrado
   remotamente, purgeado ou excluído; todo o trabalho das Entregas 22–25 permanece local e não-commitado.
2. **Implementado:** rotas de SPA `/hoje` e `/revisao-diaria` (não são endpoints), itens de navegação `today` e
   `dailyReview` (26 → 28 itens), ícones correspondentes e deep links no E2E. `src/features/today/` recompose
   somente leituras e mutações já existentes: execução, inteligência, decisão, planejamento/capacidade, tarefas e
   estudos. O modelo puro (`model.ts`) deriva indicadores com estados explícitos (carregando, indisponível, vazio,
   pronto), prioriza com origem e versionamento, separa capacidade declarada de compromisso estimado e agrupa a
   revisão diária em fatos, cálculos, recomendações, limitações e rascunho de reflexão. Oito testes unitários novos
   cobrem o modelo.
3. **Limites honestos:** `declaredPriority` e `calculatedScore` são exibidos como campos distintos; tarefa
   bloqueada não é sugerida; nenhuma recomendação é executada automaticamente; `safeInternalHref()` aceita somente
   caminhos internos. `committedMinutes` nunca é tratado como tempo trabalhado e não há agendamento automático. A
   reflexão diária é **rascunho em memória, não persistido**, com CTA explícito para a revisão semanal versionada —
   não há tabela, contrato ou endpoint de reflexão diária. A integração semanal ocorre por CTA e reutilização das
   mesmas APIs, sem recalcular snapshots históricos.
4. **Não implementado (planejado, sem decisão aprovada):** persistência de reflexão diária, agendamento automático,
   execução automática de recomendações, notificações e qualquer nova entidade/endpoint. ADR-0005, ADR-0008, D-11,
   D-13 e D-14 continuam **não aprovados** e não foram presumidos. G4 segue **parcial**; G6 permanece **bloqueado**
   por falta de evidência autorizada; A10/A11/A12 seguem bloqueados por autorização/evidência.
5. **Validação (Node 24.22.3):** `npm run format:check`, `npm run lint`, `npm run typecheck` e `npm run build`
   verdes; `npm test` com **488 testes** (domínio 136, shared 27, web 103, API 222); `npm run test:integration`
   **51/51**; `npm run test:e2e` **13 passados / 1 ignorado** em Chromium e Firefox, incluindo deep links `/hoje` e
   `/revisao-diaria`; `npm run db:generate` sem drift; `npm run backup:drill` com **44 tabelas/57 linhas**, **13/13
   triggers**, 0 FKs, checksum de ida e volta igual (SHA-256
   `1fd18c2358512f8c1c427126edc5ab2c0b0843804d4f82543162fa006398aa1a`); `npm run deploy:check` verde com
   configuração sintética em `/tmp/opencode/deploy-dry-run.toml`; `npm audit --audit-level=high` sem high/critical
   (8 moderados, apenas dev). Observação: o mesmo `deploy:check` falha com o arquivo de caminhos absolutos
   `/tmp/opencode/deploy-dry-run-abs.toml` porque o validador exige literalmente `migrations_dir = "migrations"` e
   `directory = "../web/dist"`; o pipeline real usa o modelo relativo.
6. **Bundle:** build sem alteração de porte: chunk principal **770,49 kB / 200,51 kB gzip**, ECharts lazy
   **516,24 kB / 174,79 kB gzip**, precache PWA **15 entradas / 1360,60 KiB**. A visão diária não adicionou
   biblioteca nem gráfico novo.
7. **Classificação:** fluxo diário **IMPLEMENTADO E VERIFICADO LOCALMENTE**. Publicação, aplicação remota de
   migrations, medição de CPU p95/cotas reais, decisões humanas pendentes e evidências autorizadas seguem
   **BLOQUEADAS**. Custo recorrente permanece **R$ 0** no plano Free. Aplicação executável ao final da etapa.

## 16. Entrega 26 — Personal Performance & Longitudinal Insights (somente local)

1. **Escopo:** análise longitudinal real integrada ao produto. Uma nova leitura compõe janelas correntes e
   anteriores, séries por domínio, comparação, padrões, associações, projeções, execução, evolução de
   objetivos e consolidação mensal/trimestral com snapshot versionado. Nenhuma entidade, tabela, migration,
   módulo de servidor, serviço externo, dependência, segredo, IA paga, cartão ou infraestrutura paga foi
   adicionado. Nada foi commitado, publicado, enviado, migrado remotamente, purgeado ou excluído; todo o
   trabalho das Entregas 22–26 permanece local e não-commitado.
2. **Implementado:** motor puro em `packages/domain/src/performance.ts`, contratos allowlist em
   `packages/shared/src/performance.ts`, `GET /api/v1/intelligence/performance` no módulo `decision`
   (reaproveitando o `compute()` existente, sem nova consulta) e cinco rotas de SPA: `/desempenho`,
   `/desempenho/domínios`, `/desempenho/execução`, `/desempenho/padrões` e `/desempenho/revisões`. A
   navegação passou de 28 para 33 itens; o frontend usa o mesmo cliente HTTP tipado e o hook de requisição
   com `AbortController`, sem TanStack Query e sem cálculo de números no navegador. Revisões mensais/trimestrais
   e snapshots reaproveitam os snapshots versionados já existentes; quando não há snapshot persistido, a
   consolidação é explícitamente marcada `persistedSnapshot: false` — nada é gravado.
3. **Reutilização (nenhum segundo motor):** `buildPerformanceReview`, `comparePeriodMetric`, `analyzeTrend`,
   `analyzeConsistency`, `buildProjection`, `assessDataSufficiency`, `previousPeriod`,
   `analyzeCrossDomain` e `decisionPeriods` continuam sendo as únicas fontes de cálculo. A camada nova apenas
   compõe, rotula e limita saídas. Versões: `performance-period-v1`, `performance-evolution-v1`,
   `performance-pattern-v1`, `performance-association-v1`, `performance-projection-v1`,
   `performance-execution-v1`, `performance-goals-v1` e `performance-snapshot-v1`.
4. **Algoritmos e limites declarados:** janelas parciais de mesma proporção são `comparable: true` mas não
   definitivas; o fim natural do trimestre anterior é usado no cálculo de completude. `buildDomainEvolution`
   marca `status: 'unavailable'` somente quando a suficiência é `insufficient`; dados parciais reais seguem
   `observed`. Padrões exigem 6 observações; tendência exige 3 pontos; projeção exige 4 pontos; associações
   exigem 6 pontos pareados. Cada série é limitada a 200 pontos, `limitations` a 20 itens e cada seção de
   snapshot a 24 itens, em conformidade com a allowlist. `truncated: true` sinaliza recorte. Capacidade
   semanal extrapolada ao período é apresentada como sinal não medido; estimativa nunca é tempo medido,
   correlação nunca é causalidade e simulação nunca é previsão.
5. **Não implementado (planejado, sem decisão aprovada):** persistência de consolidações sob demanda, novas
   tabelas, agendamento, notificações, execução automática de recomendações e qualquer IA externa. ADR-0005,
   ADR-0008, D-11, D-13 e D-14 continuam **não aprovados** e não foram presumidos. G4 segue **parcial**; G6
   permanece **bloqueado** por falta de evidência autorizada; A10/A11/A12 seguem bloqueados por
   autorização/evidência. Nenhum ADR novo foi criado: a mudança é composição local, não estrutural.
6. **Testes e validação (Node 24.22.3):** `npm run format:check`, `npm run lint` e `npm run typecheck` verdes;
   `npm test` com **513 testes** (domínio 147, shared 27, web 114, API 225) em 77 arquivos;
   `npm run test:integration` **51/51**; `npm run test:e2e` **13 passados / 1 ignorado** em Chromium e Firefox,
   incluindo os cinco deep links `/desempenho*`; `npm run db:generate` sem drift; `npm run backup:drill` com
   **44 tabelas/57 linhas**, **13/13 triggers**, 0 FKs, checksum de ida e volta igual (SHA-256
   `9b81ee48207bf394831c29935c02aacf1374df4d83e4f06228dd5ad8cf128924`); `npm run deploy:check` verde com
   configuração sintética em `/tmp/opencode/deploy-dry-run.toml`; `npm audit --audit-level=high` sem
   high/critical (8 moderados, apenas dev). O primeiro E2E encontrou a conta sintética da entrega anterior no
   ambiente isolado; esse estado foi preservado em `.wrangler.pre-entrega26-backup` e a suíte passou em
   ambiente limpo. O `deploy:check` falha com `/tmp/opencode/deploy-dry-run-abs.toml` porque o validador exige
   literalmente `migrations_dir = "migrations"` e `directory = "../web/dist"`; o pipeline real usa o modelo
   relativo.
7. **Bundle e custo:** chunk principal **815,04 kB / 207,96 kB gzip**, ECharts lazy **516,24 kB / 174,78 kB
   gzip**, precache PWA **15 entradas / 1404,58 KiB** — dentro dos budgets (≤250 kB gzip inicial, ≤300 kB gzip
   de gráficos); o aviso do Vite ocorre pelo limite padrão de 500 kB **brutos**. Nenhuma biblioteca nova: as
   cinco páginas reaproveitam o chunk lazy existente. Custo recorrente permanece **R$ 0** no plano Free.
8. **Classificação:** painel longitudinal **IMPLEMENTADO E VERIFICADO LOCALMENTE**. Publicação, aplicação
   remota de migrations, medição de CPU p95/cotas reais, decisões humanas pendentes e evidências autorizadas
   seguem **BLOQUEADAS**. Aplicação executável ao final da etapa.

## 17. Entrega 27 — Personal Adaptation Engine (somente local)

1. **Escopo:** camada de adaptação pessoal local, determinística e explicável. O sistema detecta desvios a partir de sinais existentes, avalia impacto, sugere alternativas, simula cenários e registra decisões explícitas do usuário. Nenhuma ação é executada automaticamente; nenhuma decisão pendente foi aprovada; nenhum deploy, publicação, migração remota, escrita em D1/R2/Workers remoto, DNS/segredo/billing ou operação destrutiva foi executada.
2. **Implementado:** motor puro em `packages/domain/src/adaptation.ts` com `ADAPTATION_ALGORITHMS` versionados; contratos allowlist em `packages/shared/src/adaptation.ts`; persistência aditiva `adaptation_decisions` em `packages/db/src/schema/adaptation.ts` e migração `apps/api/migrations/0012_chilly_praxagora.sql` (journal/snapshot Drizzle atualizados); módulo API `apps/api/src/modules/adaptation/` com rotas `/api/v1/adaptation/{dashboard,proposals,scenarios,history,decisions}`; cliente web tipado, navegação e página `/adaptacao` com confirmação explícita antes de aceitar/rejeitar/adiar. A allowlist de backup/restore e fixtures de drill foram atualizadas para incluir `adaptation_decisions`.
3. **Reutilização (nenhum segundo motor):** a composição reutiliza `compute()` do módulo `decision` e fatos já expostos por decisão/desempenho/planejamento/execução/dados pessoais. Não foi criado segundo motor de inteligência, tendência, projeção, priorização ou cenários. Simulações são heurísticas determinísticas rotuladas como não preditivas.
4. **Persistência e integridade:** apenas decisões humanas são persistidas. `POST /adaptation/decisions` exige `Idempotency-Key`, aceita `If-Match` coerente com `version`, usa Zod `.strict()`, DTO allowlist e grava decisão + `audit_log` no mesmo `db.batch()`. Comparação de resultado é conservadora: sem baseline/follow-up mensurável retorna `insufficient_data`; nenhuma causalidade é inferida.
5. **Testes adicionados/atualizados:** `packages/domain/test/adaptation.test.ts`, `apps/api/test/db/adaptation-migration.test.ts`, `apps/api/test/adaptation/adaptation-api.test.ts`, `apps/web/test/adaptation-views.test.tsx`, atualização de `apps/api/test/db/helpers.ts`, `scripts/backup-drill.mjs`, `scripts/fixtures/drill-data-adaptation.sql` e `apps/web/test/navigation.test.ts`.
6. **Validação executada neste ambiente (Node 18.19.1/npm 9.2.0, incompatível com engines Node 24):** `npm run format:check` **verde**; `npm run typecheck` **verde**. `npm run lint` e `npm run build` falharam por incompatibilidade de runtime (`util.styleText` indisponível no Node 18); os 15 erros/1 warning de ESLint reportados antes da correção foram corrigidos no código, mas o lint completo não pôde ser reexecutado neste runtime. **Pendentes em Node 24:** `npm run lint`, `npm test`, `npm run test:integration`, `npm run test:e2e` (se aplicável), `npm run build`, `npm run db:generate` (drift), migração testada vazio/upgrade no ambiente alvo, `npm run backup:drill`, `npm run deploy:check` e `wrangler deploy --dry-run` com config sintética.
7. **Limitações e bloqueios:** validação completa bloqueada por ambiente Node 18; publicação/remoto continuam bloqueados por política. ADR-0005, ADR-0008, D-11, D-13 e D-14 permanecem **não aprovados**. Custo recorrente permanece **R$ 0**. Aplicação permanece executável localmente conforme validações possíveis neste ambiente.

## 18. Entrega 28 — Product Acceptance & Real Browser Testing (somente local)

1. **Escopo:** aceitar funcionalmente o produto no navegador real, em ambiente local/sintético, sem expandir módulos. Sem deploy/publicação/push/commit/PR/migração remota/escritas remotas/DNS/secrets/billing.
2. **Ambiente validado:** Node v24.22.3, npm 11.19.1, Playwright 1.65.1, Chromium headless com WebAuthn virtual CDP. Servidor local `https://localhost:8788` via Wrangler dev + D1 sintético em `/tmp/opencode/browser-env`.
3. **Validação técnica fechada em Node 24:** `format:check`, `lint`, `typecheck`, `test` (533), `test:integration` (53), `db:generate` sem drift, `build`, `backup:drill`, `deploy:check`, `wrangler deploy --dry-run --config wrangler.production.toml` (apps/api) — todos verdes localmente nesta sessão.
4. **E2E repo:** 13 passed, 1 skipped. Falha anterior `NS_ERROR_CONNECTION_REFUSED` classificada como problema de ambiente/execução (servidor não estava ativo no momento do run), não defeito de aplicação.
5. **Aceitação browser:** 34 rotas inventariadas visitadas sem 4xx/5xx de navegação e sem texto de erro inesperado. Evidências em `/tmp/opencode/d28-screenshots/`, `/tmp/opencode/d28-report.json`, `/tmp/opencode/d28-journeys.json`, `docs/quality/DELIVERY_28_PRODUCT_ACCEPTANCE.md`.
6. **Achados:** `persistenceGoals=false` era erro de automação (formulário não aberto); persistência real confirmada (POST 201 + reload). Adaptação: aceitar/confirmar/persistir/reload/histórico validado; rejeitar/adiar completo em propostas distintas pendente de reteste após correção de UI de erro no diálogo.
7. **Estado:** **PARCIAL**. Produto navegável localmente; faltam jornadas A-D completas com todas as asserções e reteste E2E/jornadas após correções.

## 19. Entrega 29 — Autonomous Development System, Phase 1 (somente local)

1. **Escopo:** fundação local para desenvolvimento autônomo controlado do Personal OS: Project Brain, orquestrador, planner, adapter OpenCode, quality gate, state manager, safety guard, CLI. Sem deploy/push/commit/PR/migração remota/secrets/DNS/billing. Custo recorrente R$ 0.
2. **Implementado:** `docs/autonomous/*`; `packages/autonomous` com CLI, orquestrador, planner, adapter `opencode run --format json --auto`, quality gate, state JSON atômico, safety guard.
3. **OpenCode:** v2.2.6 inspecionado. Modelos free disponíveis (ex.: `opencode/big-pickle`). Adapter usa CLI real, timeout externo, captura sessionID/exit code.
4. **Ciclo real controlado:** comprovado em D29 (D29-DEMO-001, sessão real, exit 0, estado persistido).
5. **Limitações:** sem suporte 18h comprovado; safety guard baseado em padrões (não sandbox completa); missões devem ser pequenas/verificáveis.
6. **Estado:** **CONCLUÍDO (Phase 1)**.

## 20. Entrega 30 — Autonomous Development System, Phase 2 (somente local)

1. **Escopo:** hardening do orquestrador: lock/exclusão mútua, git snapshots antes/depois, relatórios por missão, recuperação de interrupção sem duplicação, Safety Guard reforçado, limites de sessão, CLI ampliada, fechamento de gaps D28 e relatório consolidado. Sem deploy/push/commit/PR/migração remota. Custo recorrente R$ 0.
2. **Implementado:** `lock.ts`, `git-snapshot.ts`, `report.ts`; orchestrator com lock/snapshots/relatórios/limites/SIGINT+SIGTERM; CLI com `report`, `lock`, `recover-lock`, flags de limites e custo exibido como "não informado" quando ausente; docs autonomous atualizados.
3. **Testes autonomous:** 36 passando (lock, snapshots, reports, orchestrator, adapter, state, planner, safety), incluindo concorrência, órfão, recuperação, interrupção subprocesso, escopo inesperado, limites e no-progress/failure.
4. **Comprovado:** lock/exclusão mútua, relatórios, diff git por missão, recuperação de interrupção de processo sem reenvio automático, limites de sessão/falhas/no-progress, bloqueio de ações proibidas/fora de escopo.
5. **Parcial/não comprovado:** reboot real do computador; reteste completo D28 rejeitar/adiar em propostas distintas e jornadas A-D com todas asserções; 18h; sandbox completa.
6. **Estado:** **PARCIAL** — infraestrutura D30 endurecida e testada localmente; aceitação funcional D28 completa e prova de reboot/18h pendentes.
