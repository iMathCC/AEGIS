# ADR-0017 — Camada de execução: projetos, tarefas, dependências e sinais determinísticos (Entrega 14)

- **Status:** Aceito no escopo local da Entrega 14; decisão da entrega, não aprovação de ADRs/decisões pendentes; sem deploy
- **Data:** 2026-11-22
- **Relacionados:** [ADR-0005](0005-identidade-tempo-dinheiro.md), [ADR-0007](0007-auditoria-e-historico.md), [ADR-0008](0008-agregacoes-e-limites-d1.md), [ADR-0016](0016-objetivos-e-estrategia-de-vida.md), `DATA_MODEL`, `API_CONTRACTS`, `ROADMAP`, `SECURITY`

## Contexto

A Entrega 13 fechou Objetivos e Estratégia de Vida, mas ainda não havia CRUD de projetos/tarefas, dependências verificáveis, marcos de projeto nem uma visão de execução. O progresso de objetivo permanece declarado ou derivado de minutos de estudo; inferir progresso a partir de tarefas criaria um número novo sem evidência de causalidade. Também não havia próxima ação explicável nem distinção entre bloqueio manual e bloqueio por dependência.

A camada precisa funcionar dentro do plano gratuito, sem filas, cron, IA externa ou serviço pago, preservando sessão, CSRF, idempotência, concorrência otimista, auditoria atômica e DTO allowlist.

## Decisão (escopo local da Entrega 14)

1. **Schema aditivo e fatos separados de projeções.** A migração `0005` cria `projects`, `project_goals`, `project_milestones`, `tasks` e `task_dependencies`. Nenhuma migração aplicada foi editada. Projetos podem existir sem objetivo; o vínculo é many-to-many por IDs, sem duplicar título/prazo de objetivo. Marco de projeto é entidade distinta de `goal_milestones`; uni-los exigiria uma abstração que ainda não foi provada segura. Toda FK tem índice, e `deleted_at` preserva histórico.

2. **Contratos primeiro e status canônico.** `packages/shared` exporta `plan`, `projects`, `tasks` e `execution` com Zod `.strict()`, cursor, limit ≤ 200 e DTOs allowlist. Projetos usam `planned|active|paused|completed|cancelled|archived`, tarefas usam `todo|in_progress|blocked|completed|cancelled`, marcos usam `pending|in_progress|completed|cancelled`, e ambos usam prioridade textual `low|medium|high|critical`. `ProjectMilestoneDto` expõe `version` para permitir `If-Match` também na edição de marcos na UI, sem perder estados intermediários no allowlist. Essa divergência em relação ao rascunho antigo (`done`/`doing`, prioridade inteira) é documentada em `DATA_MODEL`/`API_CONTRACTS`; `goals` mantém seu contrato legado.

3. **Domínio puro e versionado.** Progresso, atividade/paralisação, validação de grafo de dependências, bloqueio derivado, próxima ação e riscos ficam em `packages/domain/src/execution.ts`, com relógio e `today` injetados. Algoritmos: `task-progress-v1`, `milestone-progress-v1`, `project-progress-v1`, `project-activity-v1`, `task-blocking-v1`, `next-action-v1` e `execution-risk-v1`. Canceladas ficam fora do denominador; sem trabalho elegível o progresso é `null`; conclusão explícita é 100%; uma única base (tarefas ou marcos) evita dupla contagem. Pré-requisito cancelado ou concluído não bloqueia o dependente. Nenhum resultado é persistido como recomendação executável.

4. **API como única porta de acesso.** Rotas `/api/v1/projects`, `/api/v1/tasks` e `/api/v1/execution` exigem sessão e CSRF; entrada validada por Zod e saída por DTO allowlist. Criações usam `Idempotency-Key`; todas as mutações exigem `If-Match` e registram mutação + `audit_log` no mesmo `db.batch()` com auditoria condicional (`WHERE changes() = 1`). Texto livre (título, descrição e notas) fica fora dos snapshots de auditoria. `If-Match` ausente retorna `400`; versão divergente, `409`.

5. **Orçamento de consultas.** `GET /execution/dashboard` usa duas consultas de contexto do middleware (sessão e fuso) e três consultas de serviço (projetos, tarefas com dependências e conclusão, marcos). Leitura parcial é sinalizada por `truncated`; não há `COUNT(*)` extra. Não foi adicionado rate limit de aplicação a estas rotas: o helper atual custa 2 consultas e estouraria o orçamento de 8. `/goals/*` e `/studies/*` já têm a mesma ressalva; cobrir todos os módulos com rate limit é decisão separada.

6. **Frontend honesto.** `/projetos`, `/tarefas` e `/execucao` consomem apenas o cliente HTTP tipado, com filtros, paginação por cursor, conclusão rápida, marcos, dependências e linha do tempo. O dashboard central consome sinais reais de execução de forma degradável: falha do módulo não derruba os demais. A próxima ação mostra motivo e score; nada é executado automaticamente. Nenhum dado de exemplo aparece como real.

7. **Backup e migração local.** As cinco tabelas novas entram na allowlist de exportação/restauração. A migração foi testada em banco vazio e como upgrade de `0004`, preservando objetivos, marcos e auditoria. Nenhuma operação remota, deploy, push, commit, segredo, billing ou dado real foi executado. Custo recorrente permanece R$ 0 na configuração Free.

## Alternativas consideradas

| Alternativa | Motivo da não adoção nesta entrega |
| --- | --- |
| Derivar progresso de objetivo a partir de projetos/tarefas | Criaria causalidade não declarada e duplicaria a fonte de verdade de Objetivos |
| Reutilizar `goal_milestones` para marcos de projeto | Mistura entidades de domínio diferentes e exigiria migração de dados sem necessidade comprovada |
| Persistir risco/próxima ação em tabela própria | São cálculos sob demanda; gravá-los criaria drift e exigiria invalidação sem ganho |
| `status = 'done'` e prioridade inteira em projetos/tarefas | O contrato desta entrega usa os valores TEXT especificados; mudança posterior exigiria `/v2` |
| Ignorar canceladas no denominador mas mantê-las como 0% | 0% é dado falso; `null` distingue ausência de trabalho |
| Aplicar rate limit de aplicação nas rotas novas | Custo de 2 consultas por requisição estouraria o limite de 8 no dashboard; decisão global separada |
| Bloquear dependente quando pré-requisito é cancelado | Cancelamento não é conclusão nem trabalho pendente; manteria tarefa presa sem motivo |
| Usar IA externa para escolher a próxima ação | Viola determinismo, privacidade e custo R$ 0; a regra é explicável e versionada |

## Consequências

**Positivas:** execução vira dado estruturado e auditável; progresso ausente é honesto; bloqueios e next action são explicáveis; Projeto e Objetivo ficam ligados sem duplicação; backup cobre as tabelas novas.

**Negativas/riscos:** vínculo projeto↔objetivo não altera o progresso do objetivo por decisão explícita; rate limit de aplicação permanece residual nas rotas de domínio; CPU p95 em produção e o precache do ECharts seguem como pendências humanas; o orçamento do dashboard depende de as três consultas de serviço não crescerem.

**Não aprovado por esta decisão:** ADR-0005, ADR-0008, D-11, D-13 e D-14 continuam pendentes de decisão humana separada. Nada aqui autoriza deploy, migração remota, domínio, billing, segredos ou publicação de versão.

## Critérios de revisão

- Necessidade de progresso de objetivo derivado de tarefas com regra declarada e aprovada.
- Unificação entre `goal_milestones` e `project_milestones` com evidência e plano de migração.
- Consultas do dashboard ultrapassando 8 no total ou teto de leitura sinalizando truncamento frequente.
- Decisão global de rate limit para todos os módulos autenticados sem estourar o orçamento.
- Mudança de status/prioridade do contrato (exige `/v2`) ou inclusão de texto livre em auditoria.
- Autorização para publicar: aplicar `0005` em workflow separado com backup preventivo conforme `docs/operations/deploy.md`.
