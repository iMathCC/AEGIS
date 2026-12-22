# Entrega 2 — Fase 11: Cockpit v2

## Objetivo
Fazer a tela "Hoje" responder "o que preciso fazer agora e o que exige atenção", sem criar endpoints, tabelas ou dados novos.

## Escopo
- **Agora:** a próxima ação recomendada já existia (Iniciar, Concluir, Adiar, "porquê"); só foi renomeada.
- **Atenção (novo):** regras determinísticas em `features/today/attention.ts`: tarefas atrasadas, semana sem plano (urgente de segunda a quarta), plano acima da capacidade, prioridades da semana bloqueadas, tarefas bloqueadas, projetos parados. Cada item tem o botão que o resolve. Sem leitura disponível, nada é afirmado; sem pendências, mostra "Nada pede atenção".
- **Semana em um olhar (novo):** barras de progresso das prioridades e de capacidade usada × disponível, com aviso de tarefas sem estimativa.
- Uma única leitura do plano semanal na página, compartilhada entre Atenção e Semana.

## Arquivos
`features/today/{attention.ts,AttentionCard.tsx,TodayPage.tsx}`, `features/weekly-plan/WeekGlance.tsx`, testes `test/attention.test.ts`, `test/cockpit-views.test.tsx` e E2E atualizados.

## Testes
- Unitários web: 179 aprovados (7 novos de regras de atenção).
- Lint, typecheck e build sem erros.
- E2E Chromium: cockpit (5), fluxo diário, semanal (2) e navegação = 9/9. O E2E do cockpit confere o item "Semana sem plano" com atalho.

## Não executado / limitações
- Rodada completa dos E2E e Firefox não executados; sem validação física em celular.
- A captura unificada (um campo que vira tarefa/observação/nota) **não** foi feita nesta fase: a captura atual (tarefa + observação) continua. Fica como próxima etapa, pois exige decisão de produto sobre as regras de classificação.
- "Ritmo" (registros recentes) já existe como histórico do dia; sem mudanças.
- Revisão diária pendente ainda não entra em "Atenção" (não há leitura barata dessa condição).

## Produção
Nada implantado. Requer "sim" explícito.
