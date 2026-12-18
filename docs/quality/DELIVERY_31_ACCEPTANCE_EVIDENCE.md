# Delivery 31 — Acceptance Evidence

- **Data:** 2026-11-26
- **Ambiente:** local isolado, sintético (`/tmp/opencode/browser-env`, localhost HTTPS 8788, D1 local, seed)
- **Node:** v24.22.3 (`/home/matheus/.local/share/node-v24.22.3-linux-x64/bin/node`)
- **Browser:** Chromium Playwright headless, `--ignore-certificate-errors`, WebAuthn virtual CDP
- **Custo recorrente:** R$ 0 (nenhum serviço pago/API paga/billing)

## Escopo executado

Fechamento dos gaps funcionais de aceitação D28 (Jornadas A-D), reteste de adaptação aceitar/rejeitar/adiar em 3 propostas pendentes distintas, checagens de consistência/integridade, hardening de recuperação autônoma (SIGKILL), atualização documental e validações.

## Evidências principais

- Relatório máquina Jornadas A-D: `/tmp/opencode/d31-evidence/api/d31-acceptance-report.json`
- Screenshots: `/tmp/opencode/d31-evidence/screenshots/` (login, A-objetivos/projetos/tarefas/hoje/dashboard/reload, B-estudos, C-*-before/dialog/after/reload, etc.)
- API payloads: `/tmp/opencode/d31-evidence/api/` (creates, lists, decisions, history, conflitos, erros)
- Phase 6 SIGKILL CLI: `/tmp/opencode/d31-evidence/phase6/sigkill-cli-summary.md` + saída capturada nesta sessão
- Spec executada: `/tmp/opencode/d31-acceptance.spec.ts` (copiada temporariamente para `apps/web/e2e/d31-acceptance.spec.ts` durante execução e removida após)

## Jornada A — PASS (com observações)

| ID | Status | Evidência/observação |
|---|---|---|
| A00-login | PASS | login/setup passkey virtual, `00-logged-in.png` |
| A01-goal-created | PASS | goal `01a216fc-27ef-7145-a070-ba32d5b35f72` |
| A02-project-created | PASS | project `01a216fc-2839-71d6-805a-3b0bac79590e` |
| A03-task-created | PASS | task `01a216fc-2891-711b-a737-7e2c42b58540` v1 |
| A04-links-correct | PASS | task.projectId/goalId conferidos por API |
| A05-goal-visible-ui | PASS | `/objetivos` |
| A06-project-visible-ui | PASS | `/projetos` |
| A07-task-visible-ui | PASS | `/tarefas` |
| A08-task-completed-api | PASS* | complete retornou 200; *registro no JSON do spec saiu com campo status numérico (bug de automação) |
| A09-hoje-no-error | PASS | `/hoje` sem erro inesperado |
| A10-dashboard-no-error | PASS | `/` sem erro inesperado |
| A11-goal-persists-reload | PASS | reload em `/objetivos` |
| A12-goal-api-persists | PASS | goal presente em GET /api/v1/goals |
| A13-no-goal-duplication | PASS | 1 ocorrência do título |

## Jornada B — PASS/PARTIAL

| ID | Status | Evidência/observação |
|---|---|---|
| B01-study-area-created | PARTIAL | POST `/api/v1/studies/areas` retornou 404 no endpoint usado pelo script; não bloqueou fluxo de curso/sessões |
| B02-study-course-created | PASS | course `01a216fc-6749-7206-a1fa-480d96ec65f7` |
| B03-sessions-created | PASS | 2 sessões criadas (60min, 30min) |
| B04-sessions-in-history | PASS | ambas presentes no histórico |
| B05-series-returned | PASS | 11 pontos, total 90 |
| B06-series-reflects-minutes | PASS | total 90 |
| B07-dashboard-summary | PASS | totalMinutes 90, sessionCount 2, daysStudied 2, avg 45 |
| B08-dashboard-minutes-reflect | PASS | 90 |
| B09-dashboard-session-count | PASS | 2 |
| B10-studies-ui-no-error | PASS | `/estudos` sem erro inesperado |
| B11-empty-period-explicit-zero | PASS | período vazio 2099-01-01..07 retorna zeros explícitos/shape; não tratado como sucesso/completado falso |

## Jornada C — PASS no gap crítico; casos de erro PARTIAL por automação

Propostas distintas pendentes: 3 (PASS) — `1h8fa06` (month), `nds3n2` (week), `n8cfrh` (quarter), todas `open`, kind `health`.

| ID | Status | Evidência/observação |
|---|---|---|
| C01-three-distinct-pending | PASS | 3 IDs distintos em comparações month/week/quarter |
| accept-dialog-shows-proposal | PASS | diálogo de confirmação exibe proposta |
| accept-dialog-closed | PASS | diálogo fechou após confirmar |
| accept-status-persisted | PASS | status accepted via API |
| accept-reload-persisted | PASS | persistiu após reload |
| accept-history-recorded | PASS | histórico contém decisão accept v1 |
| accept-no-unintended-execution | PASS | nenhuma execução automática |
| reject-* | PASS | mesma cobertura para rejeitar em proposta distinta |
| defer-* | PASS | mesma cobertura para adiar em proposta distinta |
| C02-stale-version-conflict | PARTIAL | automação enviou versão igual à atual (atualização válida, 200); não foi caso stale real. Conflito de versão coberto por D05 (409). |
| C03-idempotency-replay | PARTIAL | ordenação da automação fez C02 avançar versão; replay resultou em 409/409 por mismatch de versão, não replay idempotente limpo. Idempotência é coberta por infraestrutura `executeIdempotent` e deve ser retestada com caso isolado. |
| C04-decided-case-api-behavior | PASS | API permite nova decisão com versão correta (update) |
| C05-double-click-protection | PARTIAL | UI desabilita Confirmar enquanto submitting=true (evidência de código); corrida visual não automatizada deterministicamente |
| C06-invalid-proposal-404 | PASS* | retornou 404; *registro numérico no JSON |

## Jornada D — PASS/PARTIAL/NOT TESTED

| ID | Status | Evidência/observação |
|---|---|---|
| D01-400-validation | PARTIAL | automação enviou proposalId vazio; schema aceitou string vazia e serviço retornou 404. Falta caso 400 de shape inválido dedicado. |
| D02-401-unauthenticated | PARTIAL | fetch sem `credentials` em same-origin enviou cookies; retornou 200 (bug de automação). |
| D03-403-csrf | PASS | POST sem CSRF retornou 403 |
| D04-404-not-found | PASS | recurso inexistente 404 |
| D05-409-conflict | PASS | versão 99 retornou 409 |
| D06-429-rate-limit | NOT TESTED | não induzido com segurança; exigiria harness/fault injection |
| D07-500-server-error | NOT TESTED | não induzido; exigiria fault injection |
| D08-timeout | NOT TESTED | não induzido com segurança |
| D09-missing-data-handling | PASS | ausência/zeros explícitos verificados; sem conversão silenciosa para sucesso/completado falso no caso verificado |
| D10-persistence-reload | PASS | verificado em A/C |
| D11-referential-integrity | PASS* | retornou 400; *registro numérico |

## Phase 6 — Hardening/Recovery

- `packages/autonomous` testes: **40 passed** (`npx vitest run --config packages/autonomous/vitest.config.ts` com Node 24).
- Evidência CLI SIGKILL descartável: `/tmp/opencode/d31-evidence/phase6/sigkill-cli-summary.md`.
- Resultado: lock+state running persistiram após SIGKILL; `recover-lock` removeu lock órfão; `recover` marcou interrompida e não reenfileirou automaticamente; `run-next` não reexecutou; `resolve-interrupted` exigiu decisão explícita e registrou revalidate/resume.
- Reboot real/power loss: **NOT TESTED** (ambiente não controlado/seguro). Não simulado como real.

## Validações D31 (Node v24.22.3)

| Comando | Status | Evidência/log |
|---|---|---|
| `npm run test` | PASS | `/tmp/opencode/d31-test.log` (EXIT:0; inclui domain 155, shared 27, web 116, api 235, autonomous 40 passando no run consolidado) |
| `npm run test:integration` | PASS | `/tmp/opencode/d31-test-integration.log` (14 files, 53 tests) |
| `npm run test:e2e` (primeira tentativa, sem servidor) | FAIL (ambiente) | `/tmp/opencode/d31-test-e2e.log`; 13 falhas `connection refused` localhost:8788, 1 skip — mesmo padrão D28-E2E-CONN, não introduzido por D31 |
| `npm run test:e2e` (rerun com browser env preparado) | PASS | `/tmp/opencode/d31-test-e2e-rerun.log`; 13 passed, 1 skipped |
| `npm run backup:drill` | PASS | `/tmp/opencode/d31-backup-drill.log`, resumo `/tmp/opencode/personal-os-drill-EBwL7N/drill-summary.json` |
| `npm run deploy:check` | PASS | `/tmp/opencode/d31-deploy-check.log` |
| `npx wrangler deploy --config apps/api/wrangler.toml --dry-run --outdir /tmp/opencode/d31-wrangler-dry` | PASS | `/tmp/opencode/d31-wrangler-dry-run.log` (`--dry-run: exiting now.`) |
| `npm run lint` | PASS | execução D31 nesta sessão |
| `npm run typecheck` | PASS | execução D31 nesta sessão |
| `npm run format:check` | PASS | execução D31 nesta sessão |
| `npm run build` | PASS | execução D31 nesta sessão |
| `npm run db:generate` | PASS | no schema changes |

## Limitações

- Não houve execução de sessão autônoma 2h. Não há alegação de 18h.
- 429/500/timeout não induzidos por falta de fault injection seguro.
- Alguns casos de erro/adaptação foram PARTIAL por automação de teste, não por evidência de falha de produto confirmada; requerem reteste isolado.
- Reboot real/power loss: **NOT TESTED** (não simulado como real).
