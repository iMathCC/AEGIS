# ADR-0016 — Objetivos e Estratégia de Vida (Entrega 13)

- **Status:** Aceito no escopo local da Entrega 13; decisão da entrega, não aprovação de ADRs/decisões pendentes; sem deploy
- **Data:** 2026-11-21
- **Relacionados:** [ADR-0005](0005-identidade-tempo-dinheiro.md), [ADR-0008](0008-agregacoes-e-limites-d1.md), [ADR-0013](0013-modelo-central-estudos.md), [ADR-0015](0015-delivery-12-nucleo-e-estudos.md), `DATA_MODEL`, `API_CONTRACTS`, `ROADMAP`, `SECURITY`

## Contexto

A Entrega 13 completa localmente o módulo de Objetivos e Estratégia de Vida e o integra a Estudos e ao dashboard. A tabela `goals` já existia na migração `0003` e era usada apenas por Estudos como meta de minutos; marcos não tinham representação persistida, não havia rotas `/api/v1/goals` e a navegação ainda marcava Objetivos como disponível sem uma página real.

O objetivo é fechar o ciclo registrar → medir → analisar → decidir com fatos reais, mantendo separados: (1) fatos registrados, (2) métricas calculadas e (3) recomendações determinísticas. Não há IA externa, ação automática, dado fictício ou serviço pago. Decisões estratégicas permanecem pendentes de aprovação humana: ADR-0005 (identidade, tempo e dinheiro), ADR-0008 (agregações materializadas), D-11 (indicadores do dashboard), D-13 (retenção de auditoria) e D-14 (`@tanstack/react-query`/`react-hook-form`).

## Decisão (escopo local da Entrega 13)

1. **Reuso do modelo, sem tabela paralela.** `goals` passa a representar objetivos de todas as áreas. Os marcos vivem em `goal_milestones`, criada pela migração aditiva `0004_goals_milestones.sql` com `ON DELETE CASCADE`, checks de status, índice por objetivo/prazo/origem e `version` para concorrência. Nenhuma migração aplicada foi editada; `0004` foi testada em banco vazio e como upgrade de `0003`, sem violações de FK.

2. **Contratos primeiro.** `packages/shared` expõe schemas Zod prefixados (`lifeGoalDtoSchema`, `goalDetailSchema`, `goalDashboardDataSchema`, requisições e queries). `goalListQuerySchema` e `goalDashboardQuerySchema` são `.strict()`; listagem usa `sort=priority|target|progress|updated`, `q`, `area`, `status`, `cursor`, `limit` ≤ 200 e `includeArchived`. API e web consomem os mesmos tipos.

3. **Domínio puro e determinístico.** `scoreGoalAttention`, `buildGoalOverview`, `buildMilestoneTimeline`, `countPendingMilestones` e `summarizeStudySignal` ficam em `packages/domain`, sem Hono/Drizzle/Cloudflare/React/`node:*`. A priorização é versionada como `GOAL_PRIORITIZATION_ALGORITHM = 'goal-attention-v1'`, com motivos explicáveis (`OVERDUE`, `DUE_TODAY`, `DUE_SOON`, `HIGH_PRIORITY`, `STALE`, `LOW_PROGRESS_NEAR_DEADLINE`, `PENDING_MILESTONES`). O progresso existente permanece em `GOAL_PROGRESS_ALGORITHM = 'goal-minutes-progress-v1'`. Nenhum resultado de priorização é gravado como recomendação executável.

4. **API como única porta de acesso.** Rotas em `/api/v1/goals` para áreas, dashboard, listagem, detalhe, criação, edição, transições (`complete`/`reopen`/`archive`), progresso manual e marcos. Toda rota exige sessão e CSRF; entrada validada por Zod e saída por DTO allowlist. Criação usa `Idempotency-Key` e título único por área retorna `409`. `PATCH`, transições, progresso e atualização de marco exigem `If-Match` com a versão atual; ausência retorna `400` e divergência, `409`.

5. **Auditoria e proveniência.** Objetivos e marcos usam `src_manual`; mutação e `audit_log` entram no mesmo `db.batch()`. Texto livre (título, descrição, critério de sucesso e título do marco) fica fora dos snapshots de auditoria. Transições usam `action: 'update'` porque `'restore'` não pertence ao enum real de `audit_log`. Leitura parcial é sinalizada por `truncated`, sem `COUNT(*)` extra. Orçamento: no máximo 8 consultas por requisição.

6. **Integração com Estudos sem causalidade inventada.** O módulo lê `goal_metrics` + `metric_observations` reais via `study_minutes`, sem duplicar observações nem criar fatos sintéticos. Objetivo sem vínculo retorna `linked: false`, `minutes: 0`, `sessionCount: 0`, `lastActivityDate: null`, `targetMinutes: null` e `progress.percent: null`. Ausência de progresso é `null`, nunca zero; `null` em estatísticas significa ausência de dados. `POST /studies/goals` continua criando metas na área de Estudos.

7. **Frontend honesto e acessível.** `/objetivos` passa a ter visão geral, formulário de criação/edição, filtros, busca, paginação, marcos, progresso e gráficos lazy com imports seletivos (mesmo padrão de Estudos). Estados de loading/erro/vazio são explícitos; nenhum dado de exemplo aparece como real. O dashboard consome `GET /goals/dashboard` de forma degradável: falha de Objetivos resulta em sinal `null`, sem derrubar o restante. Nenhuma biblioteca nova foi adicionada.

8. **Sem publicação.** Nenhuma migração foi aplicada em produção, nenhum deploy/push/commit foi executado, nenhum segredo ou dado real foi alterado e nenhum recurso Cloudflare pago foi criado. Custos recorrentes permanecem R$ 0 na configuração Free. Resultados e números de testes em [ROADMAP §9.5](../ROADMAP.md).

## Alternativas consideradas

| Alternativa | Motivo da não adoção nesta entrega |
| --- | --- |
| Criar tabela paralela a `goals` para objetivos de vida | Duplicaria fatos e quebraria a integração com Estudos; `goals` já tem área, prazo, prioridade e proveniência |
| Persistir pontuação de atenção | É cálculo sob demanda e explicável; gravá-la criaria dado derivado sujeito a drift sem necessidade |
| Deduzir progresso de minutos de estudo para qualquer objetivo | Só existe sinal real quando há vínculo com `study_minutes`; inferir causalidade inventaria dado |
| Usar `0%` quando não há observações | Ausência não é zero; `null` evita número enganoso e preserva a distinção no contrato |
| Permitir mutação sem `If-Match` como em Estudos | A edição de objetivo tema marcos e histórico; a versão explícita evita sobrescrever alteração concorrente |
| Incluir título/descrição no snapshot de auditoria | Política de segurança desta entrega mantém texto livre fora do histórico |
| Adotar `react-query`/`react-hook-form` | D-14 não foi aprovado; o hook local existente atende ao módulo sem nova dependência |
| Aplicar `0004` em produção | Exige autorização explícita, backup e workflow separado; plano em `operations/deploy.md` |

## Consequências

**Positivas:** Objetivos deixa de ser um link sem página; marcos têm persistência, versão e histórico; priorização é reproduzível e explicável; Estudos e Objetivos leem a mesma origem de minutos; nenhum custo, segredo ou serviço externo novo.

**Negativas/riscos:** hierarquia valida apenas auto-paternidade e existência do pai — ciclos com mais de um nível e divergência de área entre pai e filho ainda não são verificados; não há restauração de objetivo arquivado, CRUD de projetos/tarefas nem progresso derivado dessas entidades; `/goals/*` não tem rate limit de aplicação (residual pré-existente, como `/studies/*`); CPU p95 em produção segue sem medição; o chunk do ECharts e o precache do service worker mantêm a ressalva já documentada na Entrega 12.1.

**Não aprovado por esta decisão:** ADR-0005, ADR-0008, D-11, D-13 e D-14 continuam pendentes de decisão humana separada. Não autorizam deploy, migração remota, domínio, billing, segredos, precache do ECharts nem medição de CPU em produção por consequência desta entrega.

## Critérios de revisão

- Aprovação humana de ADR-0005/ADR-0008 ou de D-11/D-13/D-14.
- Necessidade de validar ciclos de hierarquia com mais de um nível ou área divergente.
- Necessidade de restauração, projetos/tarefas vinculados ou progresso derivado deles.
- Consultas de dashboard atingindo o teto de observações ou ultrapassando 8 queries.
- Mudança de retenção de auditoria, inclusão de texto livre em snapshot ou relaxamento de CSP/headers.
- Bundle de gráficos acima de 300 KB gzip, cpu p95 acima do orçamento ou decisão de alterar o precache do service worker.
- Autorização para publicar: nesse caso, aplicar `0004` em workflow separado com backup preventivo conforme `docs/operations/deploy.md`.
