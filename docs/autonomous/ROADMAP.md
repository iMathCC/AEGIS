# Roadmap — Autonomous Development

## Phase 1 (D29) — Fundação local controlada
- [x] Project Brain criado.
- [x] Orchestrator/Planner/Adapter/QualityGate/State/Safety/CLI implementados.
- [x] Testes unitários autonomous.
- [x] Ciclo real controlado com OpenCode demonstrado.
- [x] Validações finais e relatório D29.

## Phase 2 (D30/D31) — Robustez operacional
- [x] Lockfile/exclusão mútua com recuperação explícita.
- [x] Checkpoints e recuperação de interrupção sem auto-reenvio.
- [x] Relatórios por missão em JSON.
- [x] Git snapshot antes/depois e detecção de alteração inesperada/fora de escopo.
- [x] Limites de sessão/falhas/no-progress/intervalo.
- [x] Resolução explícita de missão interrompida com revalidação (`resolve-interrupted`) - D31.
- [x] SIGKILL recovery comprovado em repo descartável CLI - D31.
- [ ] Retomada comprovada após reboot real/power loss do computador.
- [~] Jornadas D28 A-D comprovadas com evidência consolidada D31; gap crítico adaptação fechado, alguns casos PARTIAL/NOT TESTED por automação/fault injection.

## Delivery 34 — Planejamento vs execução oficial + longitudinal mínimo (concluído, local)
- [x] DTO `planningExecution` no servidor (`planning-execution-v1`) com estados exigidos, contrato completo, normalização e supressão de % em base/período não equivalente.
- [x] Frontend de decisão consome DTO do servidor (apresentação).
- [x] `longitudinalIndicators` no dashboard principal reaproveitando domínio `performance`; tendência suprimida com <4 observações semanais comparáveis; sem gap-fill/zero/projeção sem base.
- [x] Feedback humano mínimo agregado (`humanFeedback`: accept/reject/defer) com nota "decisão != resultado observado"; sem execução automática.
- [x] Dashboard E2E independente (sessão D1 injetada quando setup concluído).
- [x] C05 duplo clique determinístico com delay/intercept; 1 POST, 1 decisão.
- [x] Helper reutilizável de fault injection E2E (429/500/timeout).
- [x] Validações: format/lint/typecheck/test/integration/build/db:generate/backup:drill/deploy:check PASS; e2e 14 passed/1 failed (`auth.spec.ts`, não relacionado)/3 skipped.

## Delivery 33 — Inteligência operacional e longitudinal (concluído)
- [x] E2E visual do dashboard integrado (standalone, env limpo): visão integrada, cobertura, período/fuso, recomendações/alertas, 360px, resiliência 429/500/timeout local.
- [x] Correção bug real: `fetchHealth` compatível com resposta raw `/health`.
- [x] Planejamento vs execução evoluído em D34 para DTO oficial do servidor.
- [x] Inteligência longitudinal mínima entregue em D34 reaproveitando performance.
- [~] Priorização contextual/feedback: recomendações explicáveis mantidas; feedback humano mínimo agregado em D34; feedback completo/eficácia não expandido.
- [x] Retestes D31 C02/C03/D01/D02 PASS (API isolada); C05 servidor sem duplicação PASS; C05 E2E determinístico PASS em D34.
- [x] Fault injection 429/500/timeout local controlada; helper reutilizável em D34.
- [x] Validações locais completas e evidência fechada (D33) / ressalvas D34 registradas.

## Delivery 32 — Integração de produto (concluída)
- [x] Dashboard principal integra visão cross-domain (`/intelligence/life-dashboard`) com estados claros e metadados de período/fonte.
- [x] Planejamento vs execução exposto na visão integrada com limitações explícitas.
- [x] Recomendações/alertas/próxima ação com evidência, confiança, fontes e controle humano.
- [x] Teste integrado API D32 cobrindo relações, reflexão, ausência de dados, cross-domain sem causalidade e idempotência.
- [x] Validações locais completas verdes e documentação/evidência D32.
- [~] Cobertura E2E visual específica para novas seções integradas (D33 criou; falta independência de setup no suite compartilhado).
- [ ] Aprofundar comparação planejado vs realizado com DTO/serviço de período equivalente.

## Phase 3 — Sessões longas (18h)
- [ ] Watchdog/cooldowns/janela de operação.
- [ ] Recuperação após queda de energia/reboot comprovada.
- [ ] Métricas de confiabilidade.
- [ ] Prova controlada antes de alegar suporte 18h.