# Entrega 3 — Pipeline de carreira, revisão espaçada e meta de leitura

## Objetivo

Acompanhar oportunidades de carreira, revisar notas de leitura em intervalos crescentes e medir uma meta semanal de leitura, sem custo (D1 gratuito, sem serviços externos).

## Escopo

- Migration aditiva `0017_remarkable_the_initiative.sql`: tabela `personal_records` (tipo, chave, JSON validado, status, versão). Tipos: `opportunity`, `reading_review`, `reading_goal`.
- API `/api/v1/personal-records` (GET por tipo, PUT e DELETE idempotentes por `tipo/chave`; DELETE é arquivamento lógico). Dados validados por Zod estrito; auditoria sem o conteúdo; incluída na exportação e no backup.
- Web: seção Oportunidades em Carreira (alertas de atraso, próximo passo e candidatura parada), fila "Revisar hoje" e meta semanal na Estante.
- Algoritmos determinísticos: `reading-review-v1` (intervalos 1, 3, 7, 14, 30, 60 e 120 dias), meta semanal (segunda a hoje).

## Testes

- API: `personal-records.test.ts` (6) e `personal-records-migration.test.ts`; suíte completa da API.
- Web: `personal-records-logic.test.ts` (6); suíte web completa 315 aprovados.

## Limitações

- Corrigir uma nota de leitura cria um novo id, então o estado de revisão da versão antiga deixa de valer e a nota volta à fila como nova.
- Sem E2E de navegador específico para estas telas; validação física pendente.
- Sem lembretes ativos (notificações): o aviso aparece ao abrir a tela.

## Produção

Requer migration remota, autorizada pelo proprietário em 2026-12-22 ("sim, pode criar e aplicar a migration"), com backup prévio.
