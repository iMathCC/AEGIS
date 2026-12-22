# Entrega 2 — Fase 12: integração entre áreas

## Objetivo
Mostrar como metas, projetos e tarefas se ligam, usando só os vínculos que já existem (sem tabelas, endpoints ou migrations).

## Escopo
- **Mapa meta → projeto → tarefa** (`/planejar/mapa`, aberto pela página Planejar): árvore com contagem de concluídas (canceladas ignoradas), links para cada tarefa e atalho "Criar projeto" em metas vazias. Projetos sem meta e tarefas sem projeto nem meta aparecem em grupos próprios, nunca escondidos. Estado vazio com próximo passo; aviso quando alguma lista passa de 200 itens (mapa parcial).
- **Chips de origem** (`OriginChips`) na lista de Tarefas: Projeto e Meta, cada um levando ao seu lugar; "Sem projeto nem meta" quando não há vínculo.
- Lógica pura e testada em `features/map/tree.ts`.

## Arquivos
`features/map/{tree.ts,use-map.ts,MapPage.tsx}`, `components/OriginChips.tsx`, `features/tasks/TasksPage.tsx`, `features/hubs/HubPage.tsx`, `lib/navigation.ts` (campo `extras`), `app/routes.tsx`, `test/life-map.test.ts`, `e2e/navigation.spec.ts`.

## Testes
- Unitários web: 184 aprovados (5 novos da árvore).
- Lint, typecheck e build sem erros.
- E2E Chromium: navegação (inclui o Mapa vazio), auth, cockpit (5), fluxo diário = 8/8.

## Não executado / limitações
- Não testei o Mapa com dados reais no navegador (E2E cobre só o estado vazio); a árvore é coberta por testes unitários.
- Chip de meta mostra "Meta: vinculada" na lista de Tarefas, pois a tarefa traz só o id da meta; o título aparece no Mapa.
- Fora desta fase: painel de contexto e linha do tempo (sem leitura única barata hoje; exigiriam endpoint novo). Chips não foram levados ao Cockpit nem à Semana, pelo mesmo motivo (os DTOs não trazem projeto).
- Sem validação em celular real; Firefox e rodada completa não executados.

## Produção
Nada implantado. Requer "sim" explícito.
