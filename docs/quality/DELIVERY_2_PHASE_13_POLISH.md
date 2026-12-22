# Entrega 2 — Fase 13: acabamento

## Escopo
- **Movimento reduzido:** `prefers-reduced-motion` desliga transições, animações e rolagem suave.
- **Troca de página acessível:** o título da aba passa a "<Página> · AEGIS" e o foco vai ao conteúdo (`#main-content`) a cada navegação (não na primeira carga).
- **Primeira execução guiada:** o guia agora tem 3 passos (meta → tarefa → planejar a semana), no lugar de projeto/atividade.

## Testes
- Unitários web: 185 aprovados (novo: CSS de movimento reduzido).
- Lint, typecheck, build sem erros. E2E Chromium 11/11 (navegação com título, foco e movimento reduzido; cockpit, auth, diário, semanal, tema).

## Limitações
- Sem revisão manual com leitor de tela real nem teste em celular; Firefox não executado.
- Revisão ampla de microcopy não feita: ajustes pontuais apenas.
