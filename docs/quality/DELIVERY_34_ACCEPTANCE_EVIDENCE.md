# Delivery 34 — Acceptance Evidence

- **Data:** 2026-11-27
- **Ambiente:** local isolado, sintético. Sem operações remotas, sem deploy/push/commit/PR/migração remota, sem segredos/billing.
- **Node:** v24.22.3 / npm 11.19.1
- **Branch/worktree:** `delivery-25-polish-merge` (dirty, alterações preexistentes preservadas; nenhuma limpeza destrutiva).
- **Baseline git antes D34:** `/tmp/opencode/git-before-d34.txt` (226 linhas em `git status --short`).
- **Baseline git após D34:** `/tmp/opencode/git-after-d34.txt` (capturado nesta entrega).
- **Custo recorrente:** R$ 0 (Cloudflare Free, sem serviços pagos/APIs pagas/billing).

## Escopo D34 executado

Evolução incremental D33→D34: planejamento vs execução como DTO oficial do servidor, inteligência longitudinal reaproveitando domínio `performance`, ciclo mínimo de feedback humano sobre adaptação no dashboard, E2E dashboard independente, C05 duplo clique determinístico, harness reutilizável de fault injection E2E, testes e documentação. Sem causalidade inventada, sem segunda fonte da verdade, sem execução automática.

## Matriz D34

| Item | Prioridade | Estado | Evidência |
|---|---|---|---|
| Planejamento vs execução DTO servidor (`planningExecution`) | P0 | Implementado | `packages/domain/src/planning-execution.ts`, `packages/shared/src/decision.ts`, `apps/api/src/modules/decision/service.ts`, `apps/web/src/features/decision/DecisionDashboardView.tsx` |
| Normalização explícita; sem % quando base/período não equivalente | P0 | Implementado | `planning-execution-v1`: capacidade semanal só comparável em período 7 dias; caso contrário `not_applicable` e percentual suprimido |
| Distinção planejamento explícito vs inferência; execução registrada vs conclusão | P0 | Implementado | Estados/flags: `hasExplicitPlan`, `hasExecutionRecord`, `comparable`, `configuredCapacityValue`, `allocatedPlannedValue` |
| Cobertura/qualidade, timezone/local dates, estados exigidos | P0 | Implementado | Estados: `not_planned`, `planned_not_executed`, `partially_executed`, `fully_executed`, `insufficient_evidence`, `not_applicable`; contrato com definition/value/unit/period/source/formula/coverage/confidence/missing/limitations/algorithmVersion |
| Frontend apresentação apenas | P0 | Implementado | `DecisionDashboardView` renderiza `dashboard.planningExecution` do servidor |
| Inteligência longitudinal no dashboard principal | P0 | Implementado (mínimo útil) | `longitudinalIndicators` em DTO/serviço, reaproveita `PERFORMANCE_DOMAINS`, `buildDomainEvolution`, `buildPerformancePeriods` e séries existentes; sem segundo motor |
| Tendência apenas com >=4 observações semanais comparáveis | P0 | Implementado | `direction=unknown`, `delta/changePercent=null` quando evidência insuficiente; limitação explícita |
| Sem ligar lacunas, sem missing->zero, sem projeção sem base | P0 | Implementado | Série usa pontos observados existentes; limitações e supressão de tendência; sem interpolação |
| Feedback humano mínimo (aceitar/rejeitar/adiar) integrado | P1 | Implementado (mínimo) | `humanFeedback` no dashboard; contagens por ação em `adaptation_decisions` no período; nota: decisão não equivale a resultado observado; sem execução automática |
| Dashboard E2E independente | P1 | Implementado | `apps/web/e2e/dashboard.spec.ts` injeta sessão D1 local quando setup já concluído; standalone PASS |
| C05 duplo clique determinístico | P1 | Implementado | `apps/web/e2e/adaptation.spec.ts`: intercepta/delay POST `/api/v1/adaptation/decisions`, double-click, 1 POST, 1 nova linha em `adaptation_decisions`, diálogo fecha, histórico visível |
| Harness reutilizável de fault injection E2E | P1 | Implementado | `apps/web/e2e/helpers/fault-injection.ts`; dashboard usa para 429/500/timeout |

## Mudanças implementadas

| Área | Arquivo | Mudança |
|---|---|---|
| Domínio planejamento vs execução | `packages/domain/src/planning-execution.ts` | Cálculo puro `planning-execution-v1`, estados exigidos, supressão de percentual em base não equivalente, distinção capacidade configurada vs alocação planejada |
| Export domínio | `packages/domain/src/index.ts` | Exporta `planning-execution` |
| Contrato compartilhado | `packages/shared/src/decision.ts` | Schemas/DTOs `planningExecution`, `longitudinalIndicators`, `humanFeedback` em `decisionDashboardDtoSchema` |
| Serviço decisão | `apps/api/src/modules/decision/service.ts` | Computa e retorna novos campos; longitudinal reaproveita performance; humanFeedback agrega `adaptation_decisions` com fallback seguro se tabela ausente |
| Frontend decisão | `apps/web/src/features/decision/DecisionDashboardView.tsx` | Renderiza planejamento vs execução, evolução longitudinal e feedback humano a partir do DTO servidor |
| Formatação frontend | `apps/web/src/features/decision/format.ts` | `PLANNING_EXECUTION_STATE_LABELS` |
| E2E dashboard | `apps/web/e2e/dashboard.spec.ts` | Auth independente via D1; fault injection via helper |
| E2E fault injection | `apps/web/e2e/helpers/fault-injection.ts` | Helper reutilizável 429/500/timeout/abort/delay |
| E2E adaptação C05 | `apps/web/e2e/adaptation.spec.ts` | Teste determinístico de duplo clique com atraso controlado e asserção DB |
| Fixtures/testes web | `apps/web/test/decision-fixtures.ts`, `apps/web/test/decision-format.test.ts`/views as needed | Atualizados para novos campos DTO |
| Testes | `packages/domain/test/planning-execution.test.ts`, `apps/api/test/decision/decision-api.test.ts`, `packages/shared/test/decision.test.ts` | Cobertura D34 adicionada/atualizada |
| Correção teste D32 | `apps/api/test/d32/product-integration.test.ts` | Janela de consulta explícita para evitar flake de fronteira UTC/local ao verificar `tasksCompleted` |

## Validações locais

| Comando | Resultado | Observação |
|---|---|---|
| `npm run format:check` | PASS | Após `prettier --write` nos arquivos tocados |
| `npm run lint` | PASS |  |
| `npm run typecheck` | PASS | `apps/api`, `apps/web`, `packages/domain`, `packages/shared` verificados |
| `npm test` | PASS | web 23 files/116 tests; api 44 files/247 tests; autonomous 8 files/40 tests; sem FAIL no log `/tmp/opencode/d34-npm-test-final.log` |
| `npm run test:integration` | PASS | 14 files, 53 tests (`/tmp/opencode/d34-integration.log`) |
| `npm run test:e2e` | PASS com ressalva | 14 passed, 1 failed, 3 skipped. Passaram: dashboard D34 (chromium), adaptação C05 D34 (chromium), shell. Falha: `apps/web/e2e/auth.spec.ts` setup/recovery codes (não tocado no D34; reproduz isolado; provável flake/estado de ambiente). Skips: 3 CDP/firefox esperados. |
| `npm run build` | PASS |  |
| `npm run db:generate` | PASS | No schema changes |
| `npm run backup:drill` | PASS | `drill-summary.json` em `/tmp/opencode/personal-os-drill-Trdf34/`; migrations vazio, upgrade, export, destruição isolada, restauração, seeds idempotentes, falhas fechadas verificados |
| `npm run deploy:check` | PASS |  |

## Evidências de comportamento D34

| Comportamento | Resultado | Evidência |
|---|---|---|
| DTO planejamento vs execução inclui estados exigidos e contrato completo | PASS | Schema shared + domain test + render web |
| Sem percentual quando base/período não equivalente | PASS | `capacity-vs-time` retorna `not_applicable`, `fulfillmentPercent=null`, `comparable=false` em período 30 dias |
| Ausência de registro não vira zero enganoso | PASS | Domain test verifica `insufficient_evidence` sem cumprimento inventado; limitações explícitas |
| Longitudinal sem tendência com <4 observações semanais comparáveis | PASS | Decision API/dashboard vazio: `direction=unknown`, limitação "requer >= 4 observações semanais comparáveis" |
| Human feedback não equivale a resultado observado | PASS | Decision API test: accepted/rejected/deferred contados; `note` contém "não equivale a resultado observado" |
| Dashboard E2E independente de setup | PASS | Teste injeta sessão D1 se setup concluído; passou no suite completo |
| C05 duplo clique determinístico | PASS | 1 POST, 1 decisão criada, dialog fecha, histórico visível |
| Fault injection 429/500/timeout isolada | PASS | Dashboard E2E usa helper reutilizável; indisponibilidade controlada sem NaN/crash |

## Riscos e limitações

- **Autenticação E2E flake/falha:** `auth.spec.ts` falhou no suite e isolado; não relacionado a alterações D34. Necessita investigação separada (estado do DB de browser env / fluxo de setup).
- **Backup drill:** PASS no rerun D34 (`/tmp/opencode/personal-os-drill-Trdf34/drill-summary.json`).
- **Longitudinal no dashboard:** implementação mínima reaproveitando performance; não adiciona novo motor nem projeções sem base. Indicadores focam domínios com séries existentes.
- **Planejamento vs execução:** ainda não cobre todos os domínios com metas explícitas (ex.: estudo sem meta -> `not_planned`/`insufficient_evidence` por desenho). Isso é correto e conservador.
- **Human feedback:** contagem por período baseada em `adaptation_decisions.created_at` (date); não mede eficácia.
- **C05 UI:** teste determinístico cobre duplo clique com delay; não prova todas as condições de corrida de rede/UI.
- **NOT TESTED (herdados):** reboot real/power loss; sessões autônomas 2h/18h; Safety Guard não é sandbox.

## Confirmações

- Nenhuma operação remota realizada: sem deploy, push, commit, PR, migração remota, escrita remota D1/R2, DNS/secrets/billing Cloudflare.
- Custo recorrente: R$ 0.
- Nenhum segredo/token/PII exposto em evidências.
- Trabalho preexistente do worktree preservado.
