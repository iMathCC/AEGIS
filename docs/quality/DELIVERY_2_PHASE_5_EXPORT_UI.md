# Delivery 2 / Fase 5 — Exportação de dados pela interface

- **Branch:** `feat/d2-phase-5-weekly-cycle-export` (base `b3ecaa6`, ponta da F3; **independente da F4/Google**)
- **Objetivo:** o proprietário confiar na persistência: exportar todos os seus dados em um clique, sem scripts.
- **Fora de escopo (pendente):** ciclo semanal (ver abaixo), restauração pela UI, CSV.

## Achado: o ciclo semanal já existe em grande parte
`/revisao` (revisão semanal salva), `/planejamento` (priorização + capacidade da semana), `/ciclos`, `/capacidade` e `/cenarios` já existem e estão "disponíveis". O que **não** existe é um fluxo guiado "planejar a semana" (escolher foco/tarefas da semana e fechá-la na revisão). Isso é decisão de produto; proposta na seção 5 do handover, aguardando validação do proprietário.

## Implementação
- API: `GET /api/v1/export/manifest` e `GET /api/v1/export/tables/:name?after&limit` (`apps/api/src/modules/export/`), páginas por `rowid`, lista fixa de 43 tabelas; prefixo no rate limit.
- Web: seção "Exportar meus dados" em Configurações; o arquivo JSON é montado no navegador, com progresso, e **falha inteira** (sem arquivo parcial) se qualquer página falhar ou faltarem linhas.
- Exclusões: `passkeys`, sessões, códigos/tokens de recuperação, challenges, rate limits, idempotência. Teste de deriva obriga classificar tabelas novas.
- Decisão: paginação em vez de streaming (limite de CPU do Worker gratuito); documentado em `API_CONTRACTS.md` §6.1.

## Testes (Node 24.24.0)
format, lint, typecheck e build: OK. Suíte completa: domain, web e api sem falhas (contagens no PR). Novos: `apps/api/test/export/export.test.ts` (6: deriva, 401, manifesto sem tabelas sensíveis, paginação, tabelas/parâmetros inválidos, sem segredos em `users`) e `apps/web/test/export-data.test.ts` (4).

## Não executado / limitações
- E2E Playwright e teste manual do download no navegador **não executados**; o download real (Blob) não tem teste automatizado.
- Exportação não é snapshot atômico entre tabelas (pode haver linhas novas entre páginas).
- Arquivo em JSON em memória: adequado ao porte pessoal; sem teste de volume grande.
- Restauração a partir do JSON não existe; backup/restore operacional segue por scripts.
- Sem reautenticação recente para exportar (a sessão autenticada basta).

## Produção
Não alterada. Sem deploy, merge ou migration.
