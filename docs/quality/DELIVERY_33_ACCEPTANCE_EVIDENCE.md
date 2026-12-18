# Delivery 33 — Acceptance Evidence

- **Data:** 2026-11-26
- **Ambiente:** local isolado, sintético. Sem operações remotas, sem deploy/push/commit/PR/migração remota, sem segredos/billing.
- **Node:** v24.22.3 / npm 11.19.1
- **Branch/worktree:** `delivery-25-polish-merge` (dirty, alterações preexistentes preservadas).
- **Baseline git antes D33:** `/tmp/opencode/git-before-d33.txt` (224 linhas em `git status --short`).
- **Baseline git após D33:** `/tmp/opencode/git-after-d33.txt` (226 linhas).
- **Custo recorrente:** R$ 0 (Cloudflare Free, sem serviços pagos/APIs pagas/billing).

## Escopo D33 executado

Evolução da integração D32 em direção a inteligência operacional/longitudinal: aceitação visual E2E do dashboard, correções reais encontradas na investigação, enriquecimento de planejamento vs execução, retestes D31 isolados, fault injection controlada local (429/500/timeout), testes e documentação. Sem funcionalidades fictícias, sem segunda fonte da verdade, sem causalidade afirmada sem evidência.

## Matriz de capacidade (Fase Zero)

| Capacidade | Estado | Arquivo/serviço | Risco | Ação D33 |
|---|---|---|---|---|
| Dashboard integrado (lifeDashboard) | Existente D32 | `apps/web/src/features/dashboard/*`, `apps/web/src/lib/api.ts`, `apps/api/src/modules/decision/service.ts` | Regressão UI/API | E2E visual + correção de bug real |
| Planejamento vs execução no dashboard | Parcial D32 | `DecisionDashboardView.tsx` | Métrica enganosa | Enriquecimento com capacidade/estudo/caveats, sem cálculo oficial no cliente |
| Inteligência longitudinal/performance | Existente | `packages/domain/src/performance.ts`, `/intelligence/performance`, `/desempenho` | Duplicação | Reuso; sem segundo motor |
| Recomendações/alertas/próxima ação | Existente | decision service + DTOs | Automação indevida | Mantido explicável; sem execução automática |
| D31 C02/C03/C05/D01/D02 | PARTIAL D31 | adaptação/validação | Falso positivo | Retestes API isolados |
| Fault injection 429/500/timeout | NOT TESTED D31 | web/api | Crash/duplicação | E2E com interceptação local |

## Mudanças implementadas

| Área | Arquivo | Mudança | Risco |
|---|---|---|---|
| Bug real - health parse | `apps/web/src/lib/api.ts` | `fetchHealth` lia endpoint `/health` (resposta raw, não envelope) via `read()` e extraía `.data` undefined; parse Zod falhava e derrubava dashboard para estado de erro. Corrigido para fetch direto com parse do schema. | Baixo; comportamento alinhado ao contrato real do endpoint |
| Responsividade defensiva | `apps/web/src/app/AppShell.tsx` | `overflow-x-hidden` no container raiz para evitar scroll horizontal em 360px (overflow 58px observado durante E2E). | Baixo; mitigação defensiva |
| E2E dashboard D33 | `apps/web/e2e/dashboard.spec.ts` | Novo teste E2E Chromium: setup, visão integrada, cobertura, período/fuso, seções de decisão, planejamento vs execução, recomendações/alertas, ausência de NaN/undefined, responsividade 360px, resiliência 429/500/timeout sem derrubar resumos. | Baixo; teste local |
| Planejamento vs execução | `apps/web/src/features/decision/DecisionDashboardView.tsx` | Seção enriquecida com cartões de capacidade declarada vs tempo registrado e estudo registrado; percentuais suprimidos quando base não é equivalente; caveats explícitos. Usa apenas fatos do servidor. | Baixo; apresentação de fatos existentes |
| Retestes D31 API | `apps/api/test/d33/retakes.test.ts` | C02 stale-version 409, C03 idempotency replay sem duplicação, C05 concorrência/servidor sem dupla aplicação, D01 shape inválido 400, D02 sem credenciais 401. | Baixo; testes isolados |

## Evidências por fase

### Fase 1 — Aceitação operacional do dashboard

| Verificação | Resultado | Evidência |
|---|---|---|
| E2E visual dashboard integrado (Chromium) | PASS (standalone com env limpo) | `apps/web/e2e/dashboard.spec.ts`; log `/tmp/opencode/d33-dashboard-fi.log` - 1 passed |
| Cobertura de dados / painel integrado disponível-indisponível | PASS | Asserções no E2E |
| Período/fuso/metadados visíveis | PASS | E2E verifica `Período:` e seção integrada |
| Recomendações/alertas/próxima ação/evidências renderizam | PASS | Headings verificados no E2E |
| Falha de fonte integrada não derruba módulos | PASS | 500 interceptado; "Visão integrada indisponível" + "Áreas do sistema" visíveis |
| 429/500/timeout controlados | PASS | Interceptação local no E2E; sem crash/NaN/duplicação visual |
| Responsividade 360px | PASS | `scrollWidth - innerWidth <= 1` após correção defensiva |
| Full E2E suite | PENDENTE (validar no final) | Será executado em `npm run test:e2e` |

**Bug real encontrado e corrigido:** `fetchHealth` em `apps/web/src/lib/api.ts` tratava `/health` como envelope (`{data,meta}`), mas o endpoint retorna JSON raw. Isso fazia `healthResponseSchema.parse({})` falhar no browser, derrubando o dashboard em estado de erro mesmo com APIs 200. Sintoma reproduzido no E2E antes da correção. Correção: fetch direto + parse do schema. Evidência: debug com respostas 200 no servidor e falha de parse no browser; após correção, dashboard E2E passou.

### Fase 2 — Planejamento vs execução

| Verificação | Resultado | Evidência |
|---|---|---|
| Comparações com fatos existentes do servidor | PASS | `DecisionDashboardView.tsx` usa `dashboard.facts` (servidor) |
| Capacidade declarada vs tempo registrado | PASS (apresentação cuidadosa) | Cartão adicionado; sem percentual por base/período não equivalente; caveat explícito |
| Estudo registrado sem meta explícita | PASS | Cartão mostra `INSUFFICIENT_DATA` para planejamento |
| Revisões semanais sem meta explícita | PASS | Mantido; planejamento não inferido |
| Sem invenção de metas/plano | PASS | Nenhum denominador inventado; percentuais suprimidos quando base inadequada |
| Cálculos oficiais no servidor | PARTIAL | Comparações existentes vêm do servidor; cartões novos são apresentação de fatos do servidor, sem novo cálculo de negócio no cliente além de supressão de percentual inadequado. Evolução futura: mover agregações planejado-vs-executado para DTO dedicado no servidor. |

### Fase 3 — Inteligência longitudinal

| Verificação | Resultado | Evidência |
|---|---|---|
| Infraestrutura longitudinal existente | PASS | `packages/domain/src/performance.ts`, performance dashboard/service/DTOs já presentes |
| Tendências/comparações determinísticas | PASS (existente) | `comparePeriodMetric`, `buildPerformanceDashboard`, comparações em decision dashboard |
| Limites/cobertura/incerteza expostos | PASS | `limitations`, `coverage`, `confidence`, `INSUFFICIENT_DATA` presentes |
| Evolução concreta nova D33 | PARTIAL | Reuso e validação do existente; sem nova projeção/indicador de domínio adicional por limitação de tempo e risco de duplicação de fonte de verdade. Base existente é sólida. |

### Fase 4 — Inteligência e priorização

| Verificação | Resultado | Evidência |
|---|---|---|
| Próxima melhor ação/recomendações explicáveis | PASS (existente D32) | `DecisionDashboardView` exibe razão, impacto, esforço, confiança, evidência |
| Sem execução automática | PASS | Nenhuma ação automática adicionada |
| Feedback aceito/rejeitado/adiado | PARTIAL | Infraestrutura de adaptação/decisão existe; D33 não criou novo mecanismo pesado; reteste de decisão coberto |

### Fase 5 — Retestes D31 e fault injection

| Identificador | Resultado | Evidência |
|---|---|---|
| C02 stale-version conflict | PASS | `apps/api/test/d33/retakes.test.ts` - versão stale após avanço retorna 409 CONFLICT |
| C03 idempotency replay | PASS | Mesmo key+payload replay 201, `Idempotent-Replayed: true`, sem duplicar auditoria |
| C05 double-click protection | PARTIAL | Servidor: requisições concorrentes mesma versão geram 1 sucesso e 1 conflito/400, sem duplicar decisão. UI: código desabilita submit durante submitting (evidência D31); corrida visual não automatizada deterministicamente. |
| D01 400 validation | PASS | Shapes inválidos (campo faltante, tipo errado, enum inválido) retornam 400 VALIDATION_ERROR |
| D02 401 unauthenticated | PASS | Cliente sem credenciais recebe 401 UNAUTHENTICATED |
| 429 | PASS (UI/E2E controlado) | Dashboard E2E intercepta 429; painel integrado indisponível, áreas restantes visíveis, sem NaN/crash |
| 500 | PASS (UI/E2E controlado) | Dashboard E2E intercepta 500; resiliência verificada |
| Timeout | PASS (UI/E2E controlado) | Dashboard E2E aborta por timeout; indisponível sem execução automática indevida |
| Reboot real | NOT TESTED | Proibido nesta missão |
| Power loss | NOT TESTED | Proibido nesta missão |

## Validações locais

| Comando | Resultado | Log |
|---|---|---|
| `npm run format:check` | PASS | `/tmp/opencode/d33-format.log` |
| `npm run lint` | PASS | `/tmp/opencode/d33-lint.log` |
| `npm run typecheck` | PASS | `/tmp/opencode/d33-typecheck.log` |
| `npm test` | PASS | `/tmp/opencode/d33-npmtest.log` |
| `npm run test:integration` | PASS (14 files, 53 tests) | `/tmp/opencode/d33-integration.log` |
| `npm run test:e2e` | PASS (13 passed, 3 skipped) | `/tmp/opencode/d33-e2e-final.log` |
| `npm run build` | PASS | `/tmp/opencode/d33-build.log` |
| `npm run db:generate` | PASS (no schema changes) | `/tmp/opencode/d33-dbgenerate.log` |
| `npm run backup:drill` | PASS | `/tmp/opencode/d33-backupdrill.log` |
| `npm run deploy:check` | PASS | `/tmp/opencode/d33-deploycheck.log` |

Observação E2E: `dashboard.spec.ts` passou standalone (`/tmp/opencode/d33-dashboard-fi.log`, 1 passed) e no suite completo ficou skip em Chromium por setup já concluído pelo `auth.spec.ts`; skip em Firefox por CDP. Isso confirma a necessidade de fixture de sessão/DB isolada.

## Arquivos criados/modificados nesta entrega

Criados:
- `apps/web/e2e/dashboard.spec.ts`
- `apps/api/test/d33/retakes.test.ts`
- `docs/quality/DELIVERY_33_ACCEPTANCE_EVIDENCE.md`

Modificados:
- `apps/web/src/lib/api.ts` (correção fetchHealth raw response)
- `apps/web/src/app/AppShell.tsx` (overflow-x-hidden defensivo)
- `apps/web/src/features/decision/DecisionDashboardView.tsx` (planejamento vs execução enriquecido)
- `docs/autonomous/CURRENT_STATE.md` (atualização D33)
- `docs/autonomous/KNOWN_ISSUES.md` (atualização D33)
- `docs/autonomous/PROJECT_BRAIN.md` (atualização D33)
- `docs/autonomous/ROADMAP.md` (atualização D33)

## Limitações e itens não concluídos

- Dashboard E2E depende de DB limpa/setup; no suite sequencial compartilhado pode ser skip se setup já concluído. Executado standalone com PASS.
- Planejamento vs execução: comparação capacidade semanal vs tempo do período não calcula percentual por base não equivalente; evolução futura deve normalizar por período no servidor.
- Inteligência longitudinal: infraestrutura existe, mas D33 não adicionou novo indicador/projeção de domínio por limite de tempo/risco; próxima entrega pode expor evolução por domínio no dashboard principal com DTO dedicado.
- C05 UI double-click corrida visual não automatizada deterministicamente; proteção de servidor coberta.
- Reboot real/power loss não testados.
- 2h/18h sessões autônomas não comprovadas.
- Safety Guard não é sandbox.
- Validações locais completas PASS; E2E dashboard skip no suite compartilhado por dependência de setup (standalone PASS).

## Confirmações

- Nenhuma operação remota realizada: sem deploy, push, commit, PR, migração remota, escrita remota D1/R2, DNS/secrets/billing Cloudflare.
- Custo recorrente: R$ 0.
- Nenhum segredo/token/PII exposto em evidências.
- Trabalho preexistente do worktree preservado.
