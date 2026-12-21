# Delivery 2 / Fase 6 — Planejamento semanal de prioridades

- **Branch:** `feat/d2-phase-6-weekly-plan` (base: `feat/d2-phase-5-weekly-cycle-export`, PR #18; independente da F4/Google)
- **Objetivo:** fechar o ciclo semanal: planejar (1–5 prioridades) → executar (Cockpit) → revisar (planejado × executado). Custo recorrente R$ 0.
- **Decisão:** ADR-0026. Contratos em `API_CONTRACTS.md` §6.0; dados em `DATA_MODEL.md` §7.1.

## Escopo entregue
- Migração `0015_empty_mercury.sql`: `weekly_plans`, `weekly_plan_items` (aditiva).
- Domínio puro (`packages/domain/src/weekly-plan.ts`): limites 1–5, semana ISO/segunda-feira, estado dos itens, progresso, capacidade (`within|over|unknown`), ranking de candidatas determinístico `weekly-plan-v1`.
- API `GET/PUT /api/v1/weekly-plan`: idempotência, `If-Match`, auditoria atômica, recusa de semana encerrada, tarefa só se aberta (ou já no plano).
- Web: página `/planejamento/semana` (escolher, ordenar, remover, intenção, capacidade, navegar semanas, somente leitura em semana encerrada); cartão "Prioridades da semana" no Cockpit; seção equivalente na revisão semanal (sem plano, diz que não há comparação — não inventa).
- Backup lógico e exportação pela UI incluem as duas tabelas.

## Testes (Node 24.24.0)
format, lint, typecheck, build e `backup:drill` (48 tabelas, nenhuma sensível restaurada): OK. Suíte: **83 arquivos / 555 testes, 0 falhas** (domain 164, web 119, api 272). Novos: domínio (5), API do plano (5: candidatas, criar/replay/If-Match/auditoria, limites e validações, progresso com tarefa concluída, 401/query inválida), migração (3: restrições, upgrade 0014→0015, FK/cascade), web (5: rascunho e cartão).

## E2E Playwright (`apps/web/e2e/weekly-plan.spec.ts`, Chromium, ambiente local isolado)
2 testes aprovados: (1) planejar → persistir → executar → revisar: cartão sem plano e sem %, candidatas com motivo, limite de 5 (6ª desabilitada), remover/reordenar/intenção, conferência no D1 (ordem, instantâneo do título, versão 1, auditoria `create`), persistência após recarregar, cartão no Cockpit, conclusão de tarefa pela UI → 1 de 4 e 25% **sem alterar a versão do plano**, mesmo plano na revisão semanal (sem link de edição), reedição após concluir (versão 2, 3 itens), semana anterior somente leitura; (2) conflito de versão por edição concorrente → alerta e nada gravado.
Suíte E2E completa (Chromium + Firefox): **24 aprovados, 0 falhas, 12 ignorados** (Firefox não tem autenticador virtual CDP; os 2 novos testes ficam ignorados lá, como os demais autenticados). Validação automatizada, **não** equivale a validação física.

## Não executado / limitações
- **Teste manual em dispositivo físico não executado.**
- A revisão semanal **exibe** o plano ao lado dos fatos; não grava o plano dentro do snapshot da revisão salva (a comparação é derivada no momento da leitura).
- Sem lembretes/notificações (custo zero e sem serviço externo).
- Sem reaproveitar "plano da semana anterior" nem carregar pendências automaticamente.
- Conflito de numeração: migração `0015` também existe na F4 (Google); o segundo a ser mesclado renumera (nada aplicado em produção) e ajusta `applyCurrentSchema`.

## Produção
Não alterada. Sem deploy, merge ou migration remota.
