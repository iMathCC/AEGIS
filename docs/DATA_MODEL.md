# Modelo de Dados — Personal OS

- **Versão:** 1.0 (Fase 0)
- **Data:** 2026-11-20
- **Status:** Aprovado; fundação implementada na Entrega 2, fluxos de autenticação na Entrega 3 e modelo central/Estudos na Entrega 5 da Tarefa 1.2 (aguardando revisão). Ajustes locais da Entrega 5 em [ADR-0013](decisions/0013-modelo-central-estudos.md), da Entrega 12 em [ADR-0015](decisions/0015-delivery-12-nucleo-e-estudos.md), de Objetivos/marcos na Entrega 13 em [ADR-0016](decisions/0016-objetivos-e-estrategia-de-vida.md), de Execução na Entrega 14 em [ADR-0017](decisions/0017-camada-de-execucao.md) e de Inteligência/Revisão na Entrega 15 em [ADR-0018](decisions/0018-inteligencia-e-revisao-semanal.md), de Estratégia/Planejamento na Entrega 16 em [ADR-0019](decisions/0019-planejamento-estrategico-e-cenarios.md) e de Dados pessoais/Integração na Entrega 17 em [ADR-0020](decisions/0020-dados-pessoais-e-integracao.md) e de Decisão/Painel de vida na Entrega 18 em [ADR-0021](decisions/0021-motor-de-decisao-e-painel-de-vida.md)
- **Banco:** Cloudflare D1 (SQLite 3)
- **ORM:** Drizzle ORM

Este documento define entidades, relacionamentos, chaves, índices, restrições, campos temporais, proveniência e auditoria. A implementação deve seguir este documento; divergências exigem atualização prévia e, quando estruturais, um ADR. O alinhamento de índices da Entrega 21 está registrado em `0010_index_alignment.sql`; nenhuma migração já aplicada foi reescrita.

**Entrega 26 (somente local):** o painel longitudinal não altera este modelo — nenhuma tabela, coluna, índice, FK ou migration foi adicionada. Séries, indicadores, padrões, associações e simulações são calculados sob demanda a partir das entidades existentes; consolidações mensais/trimestrais reaproveitam snapshots versionados já modelados e, na ausência de snapshot persistido, são devolvidas como consolidação sob demanda sem gravação.

---

## 1. Convenções

### 1.1 Identificadores

- `id TEXT PRIMARY KEY` com **UUIDv7** (RFC 9562), gerado na aplicação. Ordenável por tempo, reduz fragmentação de índice e evita dependência de extensão.
- Chaves naturais (`key`, `isbn13`, `external_ref`) são `UNIQUE` quando fizer sentido, mas nunca substituem a PK.
- Tabelas de junção usam chave composta.

### 1.2 Nomes

- Banco: `snake_case`, plural (`metric_observations`).
- API: `camelCase` (`metricObservations`), mapeado na borda.
- Enums: `TEXT` + `CHECK (col IN (...))`. SQLite não tem enum nativo; lookup tables só quando o conjunto for editável pelo usuário (ex.: `areas`).

### 1.3 Colunas comuns

Salvo indicação contrária, entidades de domínio incluem:

| Coluna | Tipo | Regra |
| --- | --- | --- |
| `id` | `TEXT` | PK, UUIDv7 |
| `created_at` | `TEXT` | UTC ISO-8601 com ms, imutável |
| `updated_at` | `TEXT` | UTC ISO-8601 com ms, atualizado em toda escrita |
| `deleted_at` | `TEXT NULL` | Soft delete; `NULL` = ativo |
| `version` | `INTEGER` | `NOT NULL DEFAULT 1`; concorrência otimista |
| `source_id` | `TEXT` | FK `sources(id)`, `NOT NULL`; proveniência |
| `metadata_json` | `TEXT NULL` | JSON validado, limite 16 KB |

As doze tabelas da camada de dados pessoais (Entrega 17, §3.20) não usam `metadata_json`: cada domínio tem colunas tipadas e repete um conjunto explícito de proveniência (`source_id`, `external_id`, `origin_kind`, `confidence`, `algorithm_version`, `status`, `superseded_by`, `corrects_id`, `version`, IDs de operação e timestamps). Isso evita que JSON livre substitua modelagem.

Tabelas de fatos/observações (`transactions`, `metric_observations`, `study_sessions`, `reading_sessions`, `workouts`, `wellbeing_records`, `habit_logs`) não têm sobrescrita silenciosa: toda correção é auditada. Em `metric_observations` e `transactions`, o valor anterior é preservado explicitamente (`superseded_by`/`void` + novo registro).

### 1.4 Tempo

- Instantes: `TEXT` UTC ISO-8601 com milissegundos (`2026-11-20T18:30:00.000Z`).
- Dias: `local_date TEXT` no formato `YYYY-MM-DD`, calculado no fuso do usuário (`users.timezone`).
- **Ajuste da Entrega 5 (ADR-0013):** `timezone` IANA passa a ser capturado por registro nas entidades de fato implementadas (`study_sessions`, `metric_observations`, `events`), preservando o fuso vigente no momento do fato. A mudança de fuso da conta não reescreve `local_date` históricos. A regra original ("`timezone` nunca é armazenado por registro na v1") fica revogada apenas para essas entidades; as demais continuam sem o campo.
- **Ajuste da Entrega 12:** o schema `localDate` em `packages/shared` rejeita datas de calendário impossíveis (ex.: `2026-02-30`). O fuso da conta passa a ser lido do contexto comum da API (`apiContext` → `userTimezone`), sem que o módulo de Estudos consulte o repositório de autenticação para determinar "hoje" ou interpretar filtros.
- Campos de data sem hora (`target_date`, `started_on`) usam `YYYY-MM-DD`.
- Defaults SQL: `strftime('%Y-%m-%dT%H:%M:%fZ','now')`. Não usar `CURRENT_TIMESTAMP` (formato sem ms e com espaço).

### 1.5 Dinheiro

- `INTEGER` em **centavos** (`amount_cents`, `opening_balance_cents`, `weight_g` em gramas).
- `currency TEXT` com ISO-4217 (`BRL`).
- Nunca `REAL` para saldo. Percentuais e estatísticas podem usar `REAL`, sempre derivados.

### 1.6 Proveniência

`source_id` é obrigatório em toda entidade de fato. Fontes de sistema são semeadas com IDs fixos:

| ID | Kind | Uso |
| --- | --- | --- |
| `src_manual` | `manual` | Entrada do usuário |
| `src_import` | `import` | CSV/JSON importado |
| `src_calculation` | `calculation` | Derivado por algoritmo determinístico |
| `src_inference` | `inference` | Inferência/estimativa (exige `confidence`) |
| `src_integration_*` | `integration` | Criada sob demanda por integração |

Os quatro IDs fixos acima são a exceção documentada à regra de UUIDv7: são chaves de sistema estáveis, semeadas por `packages/db/src/seed.sql`. Todas as demais entidades de domínio usam UUIDv7.

Campos complementares:

- `source_ref TEXT NULL`: identificador na origem (ex.: ID externo).
- `dedupe_key TEXT NULL UNIQUE`: chave idempotente para importações/integrações. Ex.: `bank:acct:2026-11-20:hash`.
- `confidence REAL NULL CHECK (confidence BETWEEN 0 AND 1)`: obrigatório quando `source.kind = 'inference'`.
- `algorithm_version TEXT NULL`: obrigatório quando `source.kind = 'calculation'`.
- Em Estudos (Entrega 12), cursos, sessões e metas usam `src_manual`; a observação derivada `study_minutes` usa `src_calculation` com `algorithm_version = 'study-minutes-v1'`. O progresso de metas é calculado sob demanda e exposto como `algorithmVersion = 'goal-minutes-progress-v1'`; `goal_metrics` não tem coluna própria de proveniência — a origem vem de `goals.source_id`.
- Na Entrega 13, objetivos e marcos criados pelo usuário usam `src_manual`. A priorização é calculada sob demanda com `GOAL_PRIORITIZATION_ALGORITHM = 'goal-attention-v1'` e exposta como `algorithmVersion`; nenhum resultado calculado é persistido em nova coluna. Texto livre (título, descrição, critério de sucesso e título do marco) fica fora dos snapshots de auditoria.
- **Ajuste da Entrega 17:** nas tabelas `life_*`, de finanças, saúde, treino, leitura e tempo, a proveniência é mais explícita: `origin_kind` distingue `observed`, `estimated`, `derived`, `imported` e `corrected`; `confidence` é **`INTEGER` de 0 a 100** (a convenção `REAL` 0..1 acima permanece nas tabelas anteriores); `external_id` tem índice único parcial quando preenchido; `algorithm_version` acompanha cálculos versionados em `LIFE_ALGORITHMS`. O padrão de `source_id` é `src_manual` nos registros manuais e `src_import` no lote de importação. Correção nunca sobrescreve a linha: cria nova versão com `corrects_id`, marca a anterior como `superseded` e audita ambas no mesmo `db.batch()` ([ADR-0020](decisions/0020-dados-pessoais-e-integracao.md)).

### 1.7 Auditoria e exclusão

- `audit_log` é append-only e registra mutações de entidades.
- Soft delete é o padrão para entidades visíveis. Purge físico só após 30 dias e com exportação/confirmação.
- Dados de fatos nunca são sobrescritos silenciosamente: correção cria novo registro e marca o anterior com `superseded_by`.
- Na Entrega 17, a correção de qualquer um dos onze domínios modelados segue o mesmo princípio com `corrects_id` + `status = 'superseded'` + `version` incrementada; a versão anterior continua no histórico e aparece em `/life/<dominio>/history`. Nenhuma duplicata de importação é apagada automaticamente.
- Tabelas de infraestrutura (`sessions`, `auth_challenges`, `rate_limits`, `idempotency_keys`) podem ser apagadas fisicamente por rotina de manutenção.

### 1.8 Integridade referencial

- FKs habilitadas. Ações:
  - `ON DELETE RESTRICT` para entidades de domínio (protege histórico).
  - `ON DELETE CASCADE` apenas em tabelas de junção/filhas (`projection_points`, `workout_sets`, `career_project_skills`, `habit_logs`).
  - `ON DELETE SET NULL` para vínculos opcionais (`project_id`, `goal_id` em eventos/tarefas).
- Regras entre tabelas que SQLite não expressa (ex.: moeda da transação = moeda da conta, hierarquia de objetivos sem ciclo) são validadas no serviço e cobertas por testes.

---

## 2. Visão geral

### 2.1 Núcleo

```mermaid
erDiagram
    AREAS ||--o{ GOALS : "area_id"
    AREAS ||--o{ EVENTS : "area_id"
    AREAS ||--o{ METRICS : "area_id"
    AREAS ||--o{ RECOMMENDATIONS : "area_id"

    GOALS ||--o{ GOALS : "parent_goal_id"
    GOALS ||--o{ EVENTS : "goal_id"
    GOALS ||--o{ GOAL_METRICS : "goal_id"
    GOALS ||--o{ GOAL_MILESTONES : "goal_id"
    SOURCES ||--o{ GOAL_MILESTONES : "source_id"
    GOALS ||--o{ PROJECTIONS : "goal_id"
    GOALS ||--o{ RECOMMENDATIONS : "goal_id"

    GOALS }o--o{ PROJECTS : "project_goals"
    SOURCES ||--o{ PROJECTS : "source_id"
    PROJECTS ||--o{ PROJECT_MILESTONES : "project_id"
    SOURCES ||--o{ PROJECT_MILESTONES : "source_id"
    PROJECTS ||--o{ TASKS : "project_id"
    PROJECT_MILESTONES ||--o{ TASKS : "milestone_id"
    GOALS ||--o{ TASKS : "goal_id"
    SOURCES ||--o{ TASKS : "source_id"
    TASKS ||--o{ TASK_DEPENDENCIES : "task_id"
    TASKS ||--o{ TASK_DEPENDENCIES : "depends_on_task_id"
    PROJECTS ||--o{ EVENTS : "project_id"
    PROJECTS ||--o{ RECOMMENDATIONS : "project_id"

    METRICS ||--o{ METRIC_OBSERVATIONS : "metric_id"
    METRICS ||--o{ METRIC_DAILY : "metric_id"
    METRICS ||--o{ GOAL_METRICS : "metric_id"
    METRICS ||--o{ PROJECTIONS : "metric_id"

    PROJECTIONS ||--o{ PROJECTION_POINTS : "projection_id"

    SOURCES ||--o{ METRIC_OBSERVATIONS : "source_id"
    DAILY_CHECKINS }o--|| SOURCES : "source_id"
```

### 2.2 Módulos especializados

```mermaid
erDiagram
    ACCOUNTS ||--o{ TRANSACTIONS : "account_id"
    TRANSACTION_CATEGORIES ||--o{ TRANSACTIONS : "category_id"

    COURSES ||--o{ STUDY_SESSIONS : "course_id"

    CAREER_PROJECTS ||--o{ CAREER_PROJECT_SKILLS : "career_project_id"
    CAREER_SKILLS ||--o{ CAREER_PROJECT_SKILLS : "skill_id"

    BOOKS ||--o{ READING_SESSIONS : "book_id"

    WORKOUTS ||--o{ WORKOUT_SETS : "workout_id"
    EXERCISES ||--o{ WORKOUT_SETS : "exercise_id"

    AREAS ||--o{ HABITS : "area_id"
    HABITS ||--o{ HABIT_LOGS : "habit_id"
```

O diagrama acima é o rascunho original das Fases 0/1. A Entrega 17 implementou uma base modelada e aditiva para dados pessoais com nomes próprios (`finance_*`, `health_*`, `training_*`, `reading_*`, `time_entries` e `life_import_batches`); ela não conclui os módulos de Carreira/Hábitos nem substitui as tabelas planejadas abaixo. A relação efetiva está em §2.3 e §3.20.

### 2.3 Camada de dados pessoais (Entrega 17)

```mermaid
erDiagram
    SOURCES ||--o{ LIFE_IMPORT_BATCHES : "source_id"
    SOURCES ||--o{ FINANCE_ACCOUNTS : "source_id"
    SOURCES ||--o{ HEALTH_OBSERVATIONS : "source_id"
    LIFE_IMPORT_BATCHES ||--o{ FINANCE_TRANSACTIONS : "import_batch_id"
    LIFE_IMPORT_BATCHES ||--o{ FINANCE_BALANCE_ITEMS : "import_batch_id"
    LIFE_IMPORT_BATCHES ||--o{ TIME_ENTRIES : "import_batch_id"
    FINANCE_ACCOUNTS ||--o{ FINANCE_TRANSACTIONS : "account_id"
    FINANCE_ACCOUNTS ||--o{ FINANCE_BALANCE_ITEMS : "account_id"
    FINANCE_CATEGORIES ||--o{ FINANCE_TRANSACTIONS : "category_id"
    HEALTH_METRICS ||--o{ HEALTH_OBSERVATIONS : "metric_id"
    READING_MATERIALS ||--o{ READING_SESSIONS : "material_id"
    READING_MATERIALS ||--o{ READING_NOTES : "material_id"
```

Os vínculos opcionais com `goals`, `courses`, `tasks`, `projects` e `areas` são colunas indexadas validadas na API; não são FKs rígidas para preservar o isolamento entre módulos.

### 2.4 Estado de alertas de decisão (Entrega 18)

```mermaid
erDiagram
    SOURCES ||--o{ INTELLIGENCE_ALERT_STATES : "source_id"
```

A tabela guarda somente a decisão humana sobre alertas derivados. O identificador `alert_id` é um hash determinístico da regra, entidade e período; alertas, recomendações e revisões não são persistidos. A FK de `source_id` é indexada, `alert_id` é único e `area` tem índice para filtros.

---

## 3. Entidades centrais

### 3.1 `users`

Linha única (single-tenant) com preferências.

| Coluna | Tipo | Restrições | Notas |
| --- | --- | --- | --- |
| `id` | TEXT | PK | UUIDv7 |
| `display_name` | TEXT | NOT NULL | |
| `email` | TEXT | NULL | Opcional; não usado para login |
| `timezone` | TEXT | NOT NULL, default `America/Sao_Paulo` | IANA |
| `locale` | TEXT | NOT NULL, default `pt-BR` | |
| `currency` | TEXT | NOT NULL, default `BRL` | ISO-4217 |
| `week_start` | INTEGER | NOT NULL, default 1, CHECK 0..6 | 1 = segunda |
| `horizon_short_days` | INTEGER | NOT NULL, default 90 | |
| `horizon_medium_days` | INTEGER | NOT NULL, default 365 | |
| `setup_completed_at` | TEXT | NULL | |
| `created_at` / `updated_at` | TEXT | NOT NULL | |

Índices: PK apenas. Restrição de aplicação: exatamente uma linha.

### 3.2 `app_settings`

| Coluna | Tipo | Restrições |
| --- | --- | --- |
| `key` | TEXT | PK |
| `value_json` | TEXT | NOT NULL |
| `updated_at` | TEXT | NOT NULL |

Uso: flags de funcionalidade, preferências não relacionais, versão de schema exportado. Não usar como depósito de dados de domínio.

### 3.3 `sources`

| Coluna | Tipo | Restrições | Notas |
| --- | --- | --- | --- |
| `id` | TEXT | PK | IDs de sistema fixos |
| `kind` | TEXT | NOT NULL, CHECK (`manual`,`import`,`integration`,`inference`,`calculation`) | |
| `name` | TEXT | NOT NULL | |
| `description` | TEXT | NULL | |
| `is_system` | INTEGER | NOT NULL default 0, CHECK 0/1 | Impede exclusão |
| `config_json` | TEXT | NULL | Nunca armazenar segredos |
| `created_at` | TEXT | NOT NULL | |

Índices: `UNIQUE(name)`; `idx_sources_kind(kind)`.

### 3.4 `areas`

| Coluna | Tipo | Restrições | Notas |
| --- | --- | --- | --- |
| `id` | TEXT | PK | |
| `key` | TEXT | NOT NULL, UNIQUE | `finance`, `studies`, `career`, `reading`, `training`, `health`, `activities`, `life` |
| `name` | TEXT | NOT NULL | |
| `description` | TEXT | NULL | |
| `color` | TEXT | NULL | Token de tema, não hex livre (evita XSS/estilo arbitrário) |
| `icon` | TEXT | NULL | Nome de ícone da allowlist |
| `sort_order` | INTEGER | NOT NULL default 0 | |
| `is_active` | INTEGER | NOT NULL default 1 | |
| + comuns | | | |

Índices: `UNIQUE(key)`; `idx_areas_active(sort_order) WHERE deleted_at IS NULL`.

Seeds: 8 áreas obrigatórias na primeira migração. O usuário pode renomear/corar, mas não excluir áreas com dados.

### 3.5 `goals`

| Coluna | Tipo | Restrições | Notas |
| --- | --- | --- | --- |
| `area_id` | TEXT | NOT NULL, FK areas | |
| `parent_goal_id` | TEXT | NULL, FK goals | Hierarquia; sem ciclos |
| `title` | TEXT | NOT NULL, 1..200 | |
| `description` | TEXT | NULL | |
| `horizon` | TEXT | NOT NULL, CHECK (`short`,`medium`,`long`) | Limites em `users` |
| `status` | TEXT | NOT NULL, CHECK (`draft`,`active`,`paused`,`achieved`,`cancelled`) | |
| `priority` | INTEGER | NOT NULL default 3, CHECK 1..5 | 1 = maior |
| `start_date` | TEXT | NULL | `YYYY-MM-DD` |
| `target_date` | TEXT | NULL | `>= start_date` |
| `success_criteria` | TEXT | NULL | Critério qualitativo/quantitativo |
| `progress_mode` | TEXT | NOT NULL default `manual`, CHECK (`manual`,`metrics`,`tasks`,`hybrid`) | |
| `manual_progress` | REAL | NULL, CHECK 0..100 | |
| `achieved_at` | TEXT | NULL | |
| `archived_at` | TEXT | NULL | |
| + comuns | | | |

Índices:
- `idx_goals_area_status(area_id, status)`
- `idx_goals_parent(parent_goal_id)`
- `idx_goals_target(target_date) WHERE deleted_at IS NULL`
- `UNIQUE(area_id, title) WHERE deleted_at IS NULL` (evita duplicidade acidental; ajustável)

Regras: `target_date >= start_date`; ciclo de `parent_goal_id` proibido; `horizon` coerente com datas (aviso, não bloqueio).

**Uso em Estudos (Entrega 12):** `POST /studies/goals` cria a meta na área de Estudos com `progress_mode = 'metrics'` e `source_id = 'src_manual'`; o contrato exige `startDate` e `targetDate`. O alvo numérico fica em `goal_metrics.target_value` (minutos), sem coluna nova em `goals`.

**Uso em Objetivos (Entrega 13):** a mesma tabela passa a representar objetivos de todas as áreas. O módulo cria com `areaId`/`areaKey`, `status = 'draft'|'active'`, `progress_mode` informado e `version = 1`; edições e transições usam `version` como guarda (`If-Match`). Arquivamento preenche `archived_at` sem apagar histórico. A unicidade `(area_id, title) WHERE deleted_at IS NULL` é tratada como `409`. A validação atual cobre auto-paternidade e existência do pai; ciclos com mais de um nível **ainda não são verificados** e por isso não devem ser afirmados como garantia.

### 3.6 `goal_metrics`

| Coluna | Tipo | Restrições |
| --- | --- | --- |
| `goal_id` | TEXT | FK goals, ON DELETE CASCADE |
| `metric_id` | TEXT | FK metrics |
| `baseline_value` | REAL | NULL |
| `target_value` | REAL | NOT NULL |
| `target_date` | TEXT | NULL |
| `direction` | TEXT | NOT NULL, CHECK (`increase`,`decrease`,`maintain`) |
| `weight` | REAL | NOT NULL default 1, CHECK > 0 |
| `created_at` | TEXT | NOT NULL |

PK (`goal_id`, `metric_id`). Índice: `idx_goal_metrics_metric(metric_id)`.

**Uso em Estudos (Entrega 12):** cada meta de estudo vincula a métrica `study_minutes` com `baseline_value = 0`, `target_value = targetMinutes`, `direction = 'increase'` e `weight = 1`. O progresso é **derivado** da soma de observações ativas no período da meta (`GOAL_PROGRESS_ALGORITHM = 'goal-minutes-progress-v1'`), ponderado por `weight`, limitado a 0–100% e `null` quando faltam dados; não há tabela de progresso nem persistência de novo cálculo.

### 3.6.1 `goal_milestones` (Entrega 13)

| Coluna | Tipo | Restrições | Notas |
| --- | --- | --- | --- |
| `id` | TEXT | PK, UUIDv7 | |
| `goal_id` | TEXT | NOT NULL, FK `goals(id)` `ON DELETE CASCADE` | Filho do objetivo |
| `title` | TEXT | NOT NULL, 1..200 | Fora do snapshot de auditoria |
| `description` | TEXT | NULL | Fora do snapshot de auditoria |
| `due_date` | TEXT | NULL, `YYYY-MM-DD` | |
| `status` | TEXT | NOT NULL, CHECK (`pending`,`in_progress`,`completed`,`cancelled`) | |
| `completed_at` | TEXT | NULL | Obrigatório se `status='completed'`; nulo nos demais |
| `source_id` | TEXT | NOT NULL, FK `sources(id)` `ON DELETE RESTRICT` | `src_manual` na criação pelo usuário |
| `version` | INTEGER | NOT NULL default 1 | `If-Match` na atualização |
| `created_at` / `updated_at` | TEXT | NOT NULL | UTC ISO-8601 com ms |

Índices: `idx_goal_milestones_goal(goal_id)`, `idx_goal_milestones_due(due_date)`, `idx_goal_milestones_source(source_id)`. A tabela foi criada pela migração aditiva `0004_goals_milestones.sql`, testada em banco vazio e como upgrade de `0003`, sem editar migração aplicada. Marcos são filhos e seguem `ON DELETE CASCADE`; a remoção de objetivo é uma operação interna de teste, não endpoint público.

### 3.7 `projects` (Entrega 14)

| Coluna | Tipo | Restrições | Notas |
| --- | --- | --- | --- |
| `id` | TEXT | PK, UUIDv7 | |
| `title` | TEXT | NOT NULL, 1..180 | |
| `description` | TEXT | NULL, ≤ 2.000 | |
| `status` | TEXT | NOT NULL, CHECK (`planned`,`active`,`paused`,`completed`,`cancelled`,`archived`), default `planned` | Forma canônica da Entrega 14 |
| `priority` | TEXT | NOT NULL, CHECK (`low`,`medium`,`high`,`critical`), default `medium` | Substitui a proposta antiga de inteiro 1–5 |
| `start_date` | TEXT | NULL, `YYYY-MM-DD` | |
| `target_date` | TEXT | NULL, `YYYY-MM-DD` | `>= start_date` quando ambos existem |
| `completed_at` | TEXT | NULL, UTC ISO ms | |
| `source_id` | TEXT | NOT NULL, FK `sources(id)`, default `src_manual` | Proveniência |
| `version` | INTEGER | NOT NULL, > 0, default 1 | `If-Match` |
| `created_operation_id`, `updated_operation_id` | TEXT | NULL | Rastreio da operação |
| `deleted_at`, `created_at`, `updated_at` | TEXT | UTC ISO ms | Soft delete |

Índices: `idx_projects_status_updated(status, updated_at)`, `idx_projects_priority(priority)`, `idx_projects_target_date(target_date)`, `idx_projects_source(source_id)`.

**Divergência documentada:** o rascunho anterior previa `area_id`, `goal_id` único, `status = done` e prioridade inteira. A implementação usa status textual conforme o pedido da entrega, prioridade textual e vínculo many-to-many em `project_goals`; `area_id` não foi adicionado nesta migração para não duplicar a área do objetivo.

#### 3.7.1 `project_goals`

| Coluna | Tipo | Restrições | Notas |
| --- | --- | --- | --- |
| `project_id` | TEXT | PK composta, FK `projects(id)` ON DELETE CASCADE | |
| `goal_id` | TEXT | PK composta, FK `goals(id)` ON DELETE CASCADE | Nenhum dado do objetivo é copiado |
| `created_at` | TEXT | UTC ISO ms | |

Índices: `idx_project_goals_goal(goal_id)` e `idx_project_goals_project(project_id)`.

#### 3.7.2 `project_milestones`

| Coluna | Tipo | Restrições | Notas |
| --- | --- | --- | --- |
| `id` | TEXT | PK, UUIDv7 | |
| `project_id` | TEXT | NOT NULL, FK `projects(id)` ON DELETE CASCADE | |
| `title` | TEXT | NOT NULL, 1..180 | |
| `due_date` | TEXT | NULL, `YYYY-MM-DD` | |
| `status` | TEXT | NOT NULL, CHECK (`pending`,`in_progress`,`completed`,`cancelled`), default `pending` | |
| `position` | INTEGER | NOT NULL, ≥ 0, default 0 | Ordem explícita |
| `completed_at` | TEXT | NULL, UTC ISO ms | Obrigatório se e somente se `status = completed` |
| `source_id`, `version`, `created_operation_id`, `updated_operation_id`, `deleted_at`, `created_at`, `updated_at` | | Como em `projects` | Proveniência/concorrência |

Índices: `idx_project_milestones_project_position(project_id, position)`, `idx_project_milestones_due(due_date)`, `idx_project_milestones_source(source_id)`. Entidade distinta de `goal_milestones`.

### 3.8 `tasks` (Entrega 14)

| Coluna | Tipo | Restrições | Notas |
| --- | --- | --- | --- |
| `id` | TEXT | PK, UUIDv7 | |
| `title` | TEXT | NOT NULL, 1..180 | |
| `description` | TEXT | NULL, ≤ 2.000 | Nome canônico; não é `notes` |
| `project_id` | TEXT | NULL, FK `projects(id)` ON DELETE SET NULL | Tarefa avulsa permitida |
| `milestone_id` | TEXT | NULL, FK `project_milestones(id)` ON DELETE SET NULL | Exige projeto quando informado |
| `goal_id` | TEXT | NULL, FK `goals(id)` ON DELETE SET NULL | Vínculo direto opcional |
| `status` | TEXT | NOT NULL, CHECK (`todo`,`in_progress`,`blocked`,`completed`,`cancelled`), default `todo` | `blocked` é manual; bloqueio derivado não é gravado |
| `priority` | TEXT | NOT NULL, CHECK (`low`,`medium`,`high`,`critical`), default `medium` | |
| `due_date` | TEXT | NULL, `YYYY-MM-DD` | Data local, não `due_at` UTC |
| `estimate_minutes` | INTEGER | NULL, 0..100.000 | Tempo real/recorrência adiados |
| `completed_at` | TEXT | NULL, UTC ISO ms | Obrigatório se e somente se `status = completed` |
| `source_id`, `version`, `created_operation_id`, `updated_operation_id`, `deleted_at`, `created_at`, `updated_at` | | Como em `projects` | Proveniência/concorrência |

Índices: `idx_tasks_project_status(project_id, status)`, `idx_tasks_goal(goal_id)`, `idx_tasks_milestone(milestone_id)`, `idx_tasks_due(due_date)`, `idx_tasks_status_priority(status, priority)`, `idx_tasks_updated(updated_at)`, `idx_tasks_source(source_id)`.

#### 3.8.1 `task_dependencies`

| Coluna | Tipo | Restrições | Notas |
| --- | --- | --- | --- |
| `task_id` | TEXT | PK composta, FK `tasks(id)` ON DELETE CASCADE | Tarefa dependente |
| `depends_on_task_id` | TEXT | PK composta, FK `tasks(id)` ON DELETE CASCADE | Pré-requisito |
| `created_at` | TEXT | UTC ISO ms | |

CHECK `task_id <> depends_on_task_id`. Índices: `idx_task_dependencies_task(task_id)` e `idx_task_dependencies_depends_on(depends_on_task_id)`. Self-loops, referências inválidas e ciclos são rejeitados no domínio antes da gravação; cancelar o pré-requisito não apaga a aresta, mas libera o dependente no cálculo.

**Regras derivadas (não persistidas):** canceladas não entram no denominador de progresso; sem tarefas/marcos elegíveis o progresso é `null`; conclusão explícita do projeto é 100%; tarefa manualmente `blocked` não é executável; pré-requisito cancelado ou concluído não bloqueia; ausência de status por truncamento é tratada como bloqueio.

### 3.9 `events`

Registro de acontecimentos (diário), distinto do log técnico.

| Coluna | Tipo | Restrições | Notas |
| --- | --- | --- | --- |
| `area_id` | TEXT | NULL, FK areas | |
| `project_id` | TEXT | NULL, FK projects, ON DELETE SET NULL | Previsto no modelo; ainda sem coluna (não há tabela `projects`) |
| `goal_id` | TEXT | NULL, FK goals, ON DELETE SET NULL | Implementado na Entrega 5 |
| `course_id` | TEXT | NULL, FK courses, ON DELETE SET NULL | Adicionado na Entrega 5 |
| `study_session_id` | TEXT | NULL, FK study_sessions, ON DELETE SET NULL | Adicionado na Entrega 5 |
| `title` | TEXT | NOT NULL, 1..200 | |
| `description` | TEXT | NULL | Markdown sanitizado na renderização |
| `event_type` | TEXT | NOT NULL default `note` | Allowlist configurável |
| `occurred_at` | TEXT | NOT NULL | UTC |
| `local_date` | TEXT | NOT NULL | Para agrupamento |
| `timezone` | TEXT | NOT NULL | IANA, capturado por registro (ADR-0013) |
| `duration_minutes` | INTEGER | NULL, CHECK >= 0 | |
| `payload_json` | TEXT | NULL | Dados específicos do tipo |
| + comuns | | | |

Relações são **tipadas** (`area_id`, `goal_id`, `course_id`, `study_session_id`); é proibido o par polimórfico `from_type`/`from_id`, que não pode ser representado por FK no SQLite.

**Limite aplicado (Entrega 24):** o CHECK `events_title_length` conta até 200 pontos de código em `title`. Para eventos derivados de estudo, o serviço compõe `Estudo: ${topic}`; o contrato limita `topic` a 192 caracteres para reservar os 8 do prefixo. A validação ocorre antes da mutação, sem truncamento e sem migration: o CHECK de `study_sessions.topic` permanece em 1..200 para preservar registros legados.

Índices implementados: `idx_events_date(local_date)`, `idx_events_area_date(area_id, local_date)`, `idx_events_goal(goal_id)`, `idx_events_course(course_id)`, `idx_events_session(study_session_id)`, `idx_events_source(source_id)`. `idx_events_project` será criado junto com a tabela `projects`.

### 3.10 `metrics`

| Coluna | Tipo | Restrições | Notas |
| --- | --- | --- | --- |
| `area_id` | TEXT | NULL, FK areas | |
| `key` | TEXT | NOT NULL, UNIQUE | Slug estável (`sleep_hours`) |
| `name` | TEXT | NOT NULL | |
| `description` | TEXT | NULL | |
| `unit` | TEXT | NOT NULL | `h`, `kg`, `BRL`, `count`, `score` |
| `value_type` | TEXT | NOT NULL, CHECK (`number`,`integer`,`duration`,`currency`,`boolean`,`rating`) | |
| `aggregation` | TEXT | NOT NULL, CHECK (`sum`,`avg`,`last`,`min`,`max`,`count`) | |
| `direction` | TEXT | NOT NULL, CHECK (`higher_better`,`lower_better`,`neutral`) | |
| `cadence` | TEXT | NOT NULL, CHECK (`daily`,`weekly`,`monthly`,`ad_hoc`) | |
| `target_value` | REAL | NULL | |
| `precision` | INTEGER | NOT NULL default 2, CHECK 0..6 | |
| `is_active` | INTEGER | NOT NULL default 1 | |
| + comuns | | | |

Índices: `UNIQUE(key)`, `idx_metrics_area(area_id)`.

### 3.11 `metric_observations`

| Coluna | Tipo | Restrições | Notas |
| --- | --- | --- | --- |
| `metric_id` | TEXT | NOT NULL, FK metrics | |
| `observed_at` | TEXT | NOT NULL | UTC |
| `local_date` | TEXT | NOT NULL | |
| `timezone` | TEXT | NOT NULL | IANA, capturado por registro (ADR-0013) |
| `value_num` | REAL | NULL | |
| `value_text` | TEXT | NULL | Para categorias/booleano |
| `sample_marker` | TEXT | NULL | Marcador estável da origem da amostra |
| `dimension_json` | TEXT | NULL | Ex.: `{ "source": "manual" }`; não usar para séries paralelas |
| `source_id` | TEXT | NOT NULL, FK sources | |
| `source_ref` | TEXT | NULL | |
| `dedupe_key` | TEXT | NULL, UNIQUE | Idempotência |
| `confidence` | REAL | NULL, CHECK 0..1 | Obrigatório se `src_inference` |
| `algorithm_version` | TEXT | NULL | Obrigatório se `src_calculation` |
| `superseded_by` | TEXT | NULL, FK metric_observations | Correção |
| `course_id` | TEXT | NULL, FK courses, ON DELETE SET NULL | Adicionado na Entrega 5 |
| `study_session_id` | TEXT | NULL, FK study_sessions, ON DELETE SET NULL | Adicionado na Entrega 5 |
| `created_operation_id` | TEXT | NULL | Operação idempotente que criou a observação |
| `created_at` | TEXT | NOT NULL | |

Índices implementados:
- `idx_obs_metric_time(metric_id, observed_at)`
- `idx_obs_metric_date(metric_id, local_date)`
- `idx_obs_source(source_id)`
- `idx_obs_superseded(superseded_by)`
- `idx_obs_session(study_session_id)`
- `idx_obs_course(course_id)`
- `idx_obs_active_metric_date(metric_id, local_date) WHERE superseded_by IS NULL`
- `metric_observations_dedupe_unique` (parcial, `dedupe_key IS NOT NULL`)

Regras: exatamente um de `value_num`/`value_text`; `superseded_by` não pode apontar para si; observação supersedida não entra em novos cálculos; valores, métrica, instante, data e origem são **imutáveis** por trigger. Correção insere a substituição antes de vincular `superseded_by` (a FK é imediata); um segundo vínculo é abortado por trigger e o `batch` desfaz a inserção órfã. `note` foi substituído por `sample_marker` na implementação, para manter texto livre fora de consultas e auditorias.

### 3.11a `personal_observations` (D37)

Observações pessoais transversais, registradas pelo usuário. Não substitui `metric_observations` nem tabelas de domínio; pode referenciar entidades existentes por IDs opcionais.

| Coluna | Tipo | Restrições | Notas |
| --- | --- | --- | --- |
| `id` | TEXT | PK UUIDv7 | |
| `area_id` | TEXT | NULL, FK areas ON DELETE SET NULL | |
| `kind` | TEXT | NOT NULL CHECK | `intention`, `planning`, `executed`, `observed_result`, `confirmed_result`, `inference` |
| `title` | TEXT | NOT NULL 1..200 | |
| `content` | TEXT | NULL <=5000 | |
| `observed_at` | TEXT | NOT NULL | UTC ISO-8601 |
| `local_date` | TEXT | NOT NULL | Derivada de observed_at+timezone |
| `timezone` | TEXT | NOT NULL | IANA |
| `value_num` | REAL | NULL | |
| `value_text` | TEXT | NULL <=500 | |
| `unit` | TEXT | NULL <=32 | |
| `source_id` | TEXT | NOT NULL default `src_manual`, FK sources | Proveniência |
| `confidence` | REAL | NULL CHECK 0..1 | Obrigatório para `inference` e `src_inference` |
| `algorithm_version` | TEXT | NULL | Obrigatório para `src_calculation` |
| `evidence_json` | TEXT | NULL JSON | Referências de evidência |
| `related_task_id` | TEXT | NULL FK tasks SET NULL | Integração opcional |
| `related_project_id` | TEXT | NULL FK projects SET NULL | |
| `related_goal_id` | TEXT | NULL FK goals SET NULL | |
| `related_study_session_id` | TEXT | NULL FK study_sessions SET NULL | |
| `related_course_id` | TEXT | NULL FK courses SET NULL | |
| `status` | TEXT | NOT NULL CHECK | `active`, `superseded`, `archived` |
| `superseded_by` | TEXT | NULL FK personal_observations | Correção |
| `corrects_id` | TEXT | NULL FK personal_observations | Observação original corrigida |
| `version` | INTEGER | NOT NULL default 1 | |
| `created_operation_id` | TEXT | NULL | Idempotência/auditoria |
| `updated_operation_id` | TEXT | NULL | |
| `delete_operation_id` | TEXT | NULL | |
| `deleted_at` | TEXT | NULL | |
| `created_at` | TEXT | NOT NULL | |
| `updated_at` | TEXT | NOT NULL | |

Índices: `idx_personal_obs_date`, `idx_personal_obs_area_date`, `idx_personal_obs_kind_date`, `idx_personal_obs_status_date`, `idx_personal_obs_source`, `idx_personal_obs_superseded`, `idx_personal_obs_corrects`, `idx_personal_obs_task`, `idx_personal_obs_project`, `idx_personal_obs_goal`, `idx_personal_obs_study_session`.

Regras: sem sobrescrita silenciosa; correção cria nova observação ativa e marca anterior como `superseded`; inferência exige confidence; dias sem observação não são preenchidos com zero em indicadores; `source_id`/`algorithm_version` seguem regras de proveniência.

### 3.12 `metric_daily`

Cache derivado, reconstruível.

| Coluna | Tipo | Restrições |
| --- | --- | --- |
| `metric_id` | TEXT | FK metrics |
| `local_date` | TEXT | |
| `value` | REAL | NOT NULL |
| `sample_count` | INTEGER | NOT NULL |
| `min_value` | REAL | NULL |
| `max_value` | REAL | NULL |
| `algorithm_version` | TEXT | NOT NULL |
| `computed_at` | TEXT | NOT NULL |

PK (`metric_id`, `local_date`). Índice: `idx_metric_daily_date(local_date)`.
Regra: nunca é fonte da verdade; pode ser apagada e recalculada. `aggregation` usada vem de `metrics` no momento do cálculo e é registrada em `algorithm_version` (ex.: `agg-v1:avg`).

### 3.13 `daily_checkins`

| Coluna | Tipo | Restrições | Notas |
| --- | --- | --- | --- |
| `local_date` | TEXT | NOT NULL, UNIQUE | Um por dia |
| `mood` | INTEGER | NULL, CHECK 1..5 | |
| `energy` | INTEGER | NULL, CHECK 1..5 | |
| `stress` | INTEGER | NULL, CHECK 1..5 | 5 = muito estresse |
| `focus` | INTEGER | NULL, CHECK 1..5 | |
| `sleep_hours` | REAL | NULL, CHECK 0..24 | |
| `sleep_quality` | INTEGER | NULL, CHECK 1..5 | |
| `intention` | TEXT | NULL | Intenção do dia |
| `reflection` | TEXT | NULL | Reflexão noturna |
| `wins` | TEXT | NULL | |
| `blockers` | TEXT | NULL | |
| `notes` | TEXT | NULL | |
| + comuns (soft delete permitido) | | | |

Índices: `UNIQUE(local_date) WHERE deleted_at IS NULL`.

**Fronteira com `wellbeing_records`:** check-in é um retrato diário subjetivo e reflexão (um por dia). Medições objetivas ou múltiplas por dia (peso, FC, sono detalhado) vão em `wellbeing_records`. Não duplicar os mesmos dados nas duas tabelas.

### 3.14 `projections`

| Coluna | Tipo | Restrições | Notas |
| --- | --- | --- | --- |
| `metric_id` | TEXT | NULL, FK metrics | Alvo métrico |
| `goal_id` | TEXT | NULL, FK goals | Alvo por objetivo |
| `method` | TEXT | NOT NULL, CHECK (`linear`,`compound`,`monte_carlo`) | |
| `scenario` | TEXT | NOT NULL, default `base` | `conservative`, `base`, `optimistic` |
| `horizon_start` | TEXT | NOT NULL | `YYYY-MM-DD` |
| `horizon_end` | TEXT | NOT NULL | `>= horizon_start` |
| `assumptions_json` | TEXT | NOT NULL | Premissas legíveis + máquina |
| `parameters_json` | TEXT | NOT NULL | Parâmetros do método |
| `input_hash` | TEXT | NOT NULL | SHA-256 canônico dos dados de entrada |
| `algorithm_version` | TEXT | NOT NULL | |
| `status` | TEXT | NOT NULL, CHECK (`ready`,`stale`,`failed`) | |
| `generated_at` | TEXT | NOT NULL | |
| `expires_at` | TEXT | NULL | |
| + comuns | | | |

Índices: `idx_projections_metric(metric_id, generated_at)`, `idx_projections_goal(goal_id)`, `idx_projections_status(status)`.

Regra: pelo menos um de `metric_id`/`goal_id`; `input_hash` muda quando observações de entrada mudam → `status = 'stale'`.

### 3.15 `projection_points`

| Coluna | Tipo | Restrições |
| --- | --- | --- |
| `projection_id` | TEXT | FK projections, ON DELETE CASCADE |
| `date` | TEXT | `YYYY-MM-DD` |
| `value_p10` | REAL | NULL |
| `value_p50` | REAL | NOT NULL |
| `value_p90` | REAL | NULL |

PK (`projection_id`, `date`); CHECK `value_p10 <= value_p50 <= value_p90` quando não nulos.

### 3.16 `recommendations`

| Coluna | Tipo | Restrições | Notas |
| --- | --- | --- | --- |
| `area_id` | TEXT | NULL, FK areas | |
| `goal_id` | TEXT | NULL, FK goals | |
| `project_id` | TEXT | NULL, FK projects | |
| `title` | TEXT | NOT NULL, 1..200 | |
| `body` | TEXT | NOT NULL | Texto renderizado como Markdown sanitizado |
| `rationale` | TEXT | NOT NULL | Explicação determinística |
| `evidence_json` | TEXT | NOT NULL | Referências + valores no momento |
| `provider` | TEXT | NOT NULL, CHECK (`rules`,`llm`) | |
| `provider_model` | TEXT | NULL | Obrigatório se `llm` |
| `prompt_version` | TEXT | NULL | |
| `confidence` | REAL | NULL, CHECK 0..1 | |
| `status` | TEXT | NOT NULL, CHECK (`new`,`accepted`,`dismissed`,`acted`,`expired`) | |
| `expires_at` | TEXT | NULL | |
| `acted_at` | TEXT | NULL | |
| + comuns | | | |

Índices: `idx_recs_status(status, created_at)`, `idx_recs_area(area_id)`, `idx_recs_goal(goal_id)`.

### 3.17 `audit_log`

Append-only; sem soft delete.

| Coluna | Tipo | Restrições | Notas |
| --- | --- | --- | --- |
| `id` | INTEGER | PK AUTOINCREMENT | Ordem monotônica |
| `entity_type` | TEXT | NOT NULL | `task`, `transaction`, `session`... |
| `entity_id` | TEXT | NOT NULL | |
| `action` | TEXT | NOT NULL, CHECK (`create`,`update`,`delete`,`restore`,`login`,`logout`,`export`,`import`,`purge`,`setup`,`recovery`,`passkey_add`,`session_revoke`) | Ações de auth adicionadas na Tarefa 1.2 |
| `actor_type` | TEXT | NOT NULL, CHECK (`user`,`system`,`job`,`integration`) | |
| `actor_id` | TEXT | NULL | ID do usuário/sessão/job |
| `before_json` | TEXT | NULL | Estado relevante antes |
| `after_json` | TEXT | NULL | Estado relevante depois |
| `request_id` | TEXT | NULL | Correlação com logs |
| `ip_hash` | TEXT | NULL | SHA-256 com salt, nunca IP puro |
| `created_at` | TEXT | NOT NULL | |

Índices: `idx_audit_entity(entity_type, entity_id, created_at)`, `idx_audit_created(created_at)` e `idx_audit_request_entity(request_id, entity_type, entity_id, action)` — o último já existia no SQL `0003` e foi alinhado ao schema Drizzle/snapshot pela migração aditiva `0010_index_alignment.sql` (Entrega 21).

**Padrão de escrita atômica:** mutação + auditoria no mesmo `db.batch()`. Para updates, `UPDATE ... WHERE id=? AND version=?` seguido de `INSERT ... SELECT ... WHERE changes()=1`, garantindo que a auditoria só exista se a mutação ocorreu. Esse padrão foi validado em teste de integração: o batch **continua** após uma escrita que afeta zero linhas, portanto a condição `changes()=1` é obrigatória.

**Append-only no banco:** as migrações `0001_audit_append_only.sql` e `0002_audit_no_replace.sql` criam triggers que bloqueiam `UPDATE`, `DELETE` e `INSERT OR REPLACE`. Triggers não capturam ator nem request ID: a aplicação continua obrigada a gravar esses campos no mesmo batch da mutação.

**Conteúdo sensível:** `before_json`/`after_json` podem conter valores financeiros/saúde. Não logar em console; acesso ao audit é autenticado; retenção padrão 12 meses.

### 3.18 `weekly_reviews` (Entrega 15)

Única tabela persistida pela camada de inteligência. Guarda o snapshot da semana no momento do salvamento; atualizações posteriores trocam apenas reflexões e versão.

| Coluna | Tipo | Restrições | Notas |
| --- | --- | --- | --- |
| `id` | TEXT | PK, UUIDv7 | |
| `week_start` | TEXT | NOT NULL, `YYYY-MM-DD`, UNIQUE | Semana canônica (segunda-feira local); `uq_weekly_reviews_week` |
| `week_end` | TEXT | NOT NULL, `YYYY-MM-DD` | `>= week_start` |
| `timezone` | TEXT | NOT NULL, 1..80 | Fuso IANA informado no salvamento |
| `snapshot_json` | TEXT | NOT NULL, `json_valid`, ≤ 200.000 caracteres | Snapshot congelado; nunca recalculado |
| `worked`, `didnt_work`, `learned`, `change`, `focus` | TEXT | NULL, ≤ 2.000 cada | Reflexões manuais opcionais |
| `source_id` | TEXT | NOT NULL, FK `sources(id)`, default `src_manual` | Proveniência |
| `version` | INTEGER | NOT NULL, > 0, default 1 | `If-Match`/concorrência otimista |
| `created_operation_id`, `updated_operation_id` | TEXT | NULL | Rastreio da operação |
| `created_at`, `updated_at` | TEXT | UTC ISO ms | |

Índices: `uq_weekly_reviews_week`, `idx_weekly_reviews_week_start`, `idx_weekly_reviews_updated` e `idx_weekly_reviews_source` (FK). Checks garantem formato e ordem da semana, JSON válido e limitado, tamanho das reflexões e `version > 0`. Auditoria usa `entity_type = 'weekly_review'` e `action = create|update`; os snapshots de auditoria contêm apenas identificadores, semana, fuso e versão — **nenhuma reflexão pessoal**. Tendências, alertas, recomendações, projeções e pontos de série não têm tabela: são calculados sob demanda ([ADR-0018](decisions/0018-inteligencia-e-revisao-semanal.md)). Tabelas previstas no rascunho (`projections`, `projection_points`, `daily_checkins`, `recommendations`) continuam sem implementação e não são fontes desta camada.

### 3.19 Estratégia e planejamento (Entrega 16)

A migração aditiva `0007_strategic_planning.sql` cria nove tabelas. Áreas e metas reais são reaproveitadas por extensão; nenhuma entidade é duplicada. Todas as colunas de texto livre e JSON são validadas por Zod na API, e toda mutação grava `audit_log` no mesmo `db.batch()`.

| Tabela | Conteúdo | Índices / integridade |
| --- | --- | --- |
| `life_vision_versions` | Versões de visão: declaração, princípios, resultados desejados, nota de mudança | PK UUIDv7, `superseded_by` FK self-reference, índice único de visão ativa, índice por `version`, `status` com CHECK |
| `strategic_area_profiles` | Extensão de `areas`: horizonte, contexto e prioridade declarada | FK indexada para `areas` e `sources`, `version > 0` |
| `strategic_goals` | Extensão de `goals`: horizonte, contribuição e alinhamento com a visão | FK indexada para `goals`, `areas` e `sources`, `version > 0` |
| `planning_cycles` | Ciclos: nome, `start_date`/`end_date` (`local_date`), tema, resultados esperados, projetos prioritários, critérios, `status` | Índices por período e status, CHECK de datas e status, `version > 0` |
| `planning_cycle_objectives` | Seleção de metas do ciclo e flag de prioridade | PK composta, FKs indexadas para ciclo e meta |
| `planning_cycle_reviews` | Revisão trimestral com `snapshot_json` congelado e reflexões opcionais | Unicidade por ciclo, FK indexada, CHECK de JSON, tamanho e versão |
| `capacity_profiles` | Perfil ativo singleton: minutos semanais, reserva, distribuição por área, `preferences_json` | Índice único do perfil ativo, FK indexada para fonte, CHECK de limites; preferências não entram no cálculo |
| `capacity_unavailability` | Períodos de indisponibilidade do perfil | FK indexada para perfil, CHECK de ordem das datas |
| `planning_scenarios` | Cenários salvos: hipóteses, resultados da simulação e timestamps | FK indexada para fonte, CHECK de JSON e versão |

Períodos de ciclo são **intervalos fechados**: ciclos que compartilham a data limite são incompatíveis. Transições são explícitas (`planned → active/paused → completed/cancelled`); ciclos concluídos/cancelados não voltam a estado mutável. A criação de revisão exige ciclo `completed`; atualizações posteriores alteram apenas reflexões e `version`, nunca o `snapshot` congelado. Priorização, trade-offs, capacidade calculada, comparação de cenários e limitações não têm tabela: são calculados sob demanda ([ADR-0019](decisions/0019-planejamento-estrategico-e-cenarios.md)). Nenhuma projeção, recomendação ou prioridade sugerida é persistida.

### 3.20 Dados pessoais e integração (Entrega 17)

A migração aditiva `0008_life_data.sql` cria **doze tabelas**. As onze tabelas de domínio repetem a proveniência descrita em §1.6; `life_import_batches` registra apenas metadados do lote e contagens. Em todas elas, `external_id` é opcional com índice único parcial, `source_id` é FK indexada para `sources`, `status`/`superseded_by`/`corrects_id` são indexados, `version > 0` e `superseded_by`/`corrects_id` nunca apontam para a própria linha. Toda mutação grava `audit_log` no mesmo `db.batch()`. Nenhuma migração aplicada foi reescrita.

| Tabela | Colunas específicas | Checks e índices adicionais |
| --- | --- | --- |
| `life_import_batches` | `domain`, `format` (`csv`/`json`), `file_name`, `total`, `imported`, `invalid`, `duplicates`, `report_json` | CHECK de domínio/format/contagens/JSON e nome ≤ 120; índices por `created_at`, `domain` e `source_id` (este último alinhado na migração `0010`, Entrega 21) |
| `finance_accounts` | `name`, `type` (`checking`/`savings`/`cash`/`investment`), `currency`, `initial_balance_cents`, `include_in_patrimony` | Nome 1..200, moeda com 3 caracteres, booleano 0/1; só proveniência comum |
| `finance_categories` | `name`, `kind` (`income`/`expense`) | Nome 1..120, kind fechado; só proveniência comum |
| `finance_transactions` | `account_id` FK, `category_id` FK opcional, `kind`, `amount_cents`, `currency`, `date`, `description`, `notes`, `transfer_pair_id`, `import_batch_id` FK | Valor ≥ 0 em centavos, data `YYYY-MM-DD`, descrição 1..300, notas ≤ 1.000, transferência sem categoria; índices `(account_id,date)`, `(date,kind)`, categoria, par de transferência e lote |
| `finance_balance_items` | `kind` (`asset`/`debt`), `account_id` FK opcional, `name`, `amount_cents`, `currency`, `date`, `import_batch_id` FK | Composição patrimonial informada, não saldo inventado; índices `(date,kind)`, conta e lote |
| `health_metrics` | `key`, `label`, `unit`, `value_kind` (`integer`/`scale`) | Chave única entre registros ativos (`uq_health_metrics_key_active`), tamanhos limitados |
| `health_observations` | `metric_id` FK, `date`, `value` inteiro, `note` | Nota ≤ 1.000; índice `(metric_id,date)`. Não é diagnóstico nem medição clínica validada |
| `training_sessions` | `activity_type`, `date`, `duration_minutes`, `volume`, `distance_meters`, `intensity`, `note` | Duração 1..1.440, intensidade 1..10, volume/distância não negativos, nota ≤ 1.000; índice `(date,activity_type)` |
| `reading_materials` | `title`, `author`, `kind`, `reading_status`, `total_pages`, `goal_id`, `course_id` | Status `planned`/`reading`/`finished`/`paused` na coluna modelada `reading_status` (o DTO expõe `status`); páginas 1..20.000; índices por meta e curso |
| `reading_sessions` | `material_id` FK, `date`, `minutes`, `pages_read`, `note` | Minutos 1..1.440 quando informados, páginas ≥ 0, nota ≤ 1.000; índice `(material_id,date)` |
| `reading_notes` | `material_id` FK, `date`, `kind` (`note`/`learning`), `content` | Conteúdo 1..4.000; índice `(material_id,date)`. Aprendizado é distinto de anotação, mas nenhum texto entra em auditoria |
| `time_entries` | `task_id`, `project_id`, `area_id`, `date`, `start_at`, `end_at`, `duration_minutes`, `note`, `import_batch_id` FK | Intervalo completo ou vazio (`end_at > start_at`), duração 1..1.440, nota ≤ 1.000; índices por data, projeto, tarefa, área, início e lote |

Regras de aplicação: o fluxo é `Coleta → Validação → Normalização → Persistência → Histórico → Integração → Análise → Decisão`; preview e validação ocorrem antes de qualquer escrita. Dedupe usa `external_id` e, na ausência dele, critérios do domínio; duplicatas são sinalizadas para revisão humana, nunca apagadas. Resumos usam `LIFE_ALGORITHMS` (`life-import-dedupe-v1`, `finance-summary-v1`, `health-summary-v1`, `training-summary-v1`, `reading-summary-v1`, `time-summary-v1`, `life-integration-v1`) e expõem valores desconhecidos como `null`/`insufficient`. Patrimônio é `null` quando não há composição informada no período, mesmo que existam contas habilitadas ([ADR-0020](decisions/0020-dados-pessoais-e-integracao.md)).

### 3.21 Estado de alertas de decisão (Entrega 18)

A migração aditiva `0009_decision_alert_states.sql` cria **uma** tabela, sem reescrever migrações aplicadas:

| Tabela | Colunas específicas | Checks e índices adicionais |
| --- | --- | --- |
| `intelligence_alert_states` | `alert_id`, `state` (`acknowledged`/`dismissed`), `rule_version`, `area`, `version > 0`, ids de operação, `source_id` FK | `alert_id` único (1..120), `state` fechado, `area` 1..80, índices por `alert_id`, `area` e `source_id` |

O estado é mutacionado com `version` otimista (`If-Match`) e `Idempotency-Key`; a linha e o `audit_log` entram no mesmo `db.batch()`. Snapshots de auditoria contêm apenas `alertId`, `state`, `version` e `rule_version` — nenhum título, evidência, valor financeiro ou dado de saúde. A remoção de um alerta da listagem é apenas filtro de `state = 'dismissed'`; nenhum dado de domínio é apagado. Períodos, séries, alertas derivados, recomendações, próxima ação e revisões são calculados sob demanda por `packages/domain/src/decision.ts` com algoritmos versionados em `DECISION_ALGORITHMS` ([ADR-0021](decisions/0021-motor-de-decisao-e-painel-de-vida.md)).

### 3.22 Decisões de adaptação pessoal (Entrega 27)

A migração aditiva `0012_chilly_praxagora.sql` cria **uma** tabela, sem reescrever migrações aplicadas:

| Tabela | Colunas específicas | Checks e índices adicionais |
| --- | --- | --- |
| `adaptation_decisions` | `proposal_id`, `action` (`accept`/`reject`/`defer`), `status` (`accepted`/`rejected`/`deferred`), `note`, `proposal_kind`, `proposal_title`, `severity`, `confidence`, `period_from`, `period_to`, `algorithm_version`, `proposal_snapshot_json`, `version > 0`, ids de operação, `source_id` FK | `proposal_id` único (1..120), enums fechados, `note` ≤ 1.000, `proposal_snapshot_json` JSON válido ≤ 50.000 bytes, período `YYYY-MM-DD`, índices por `created_at`, `status` e `source_id` |

Propostas, desvios, impactos, alternativas e simulações são **derivados deterministicamente** por `packages/domain/src/adaptation.ts` e não são persistidos como fatos de domínio; a tabela guarda apenas a decisão explícita do usuário e um snapshot allowlisted para histórico/auditoria. A mutação exige `Idempotency-Key` e `version` otimista (`If-Match`/corpo), registra auditoria no mesmo `db.batch()` e nunca executa ação automaticamente. Snapshots de auditoria não incluem dados sensíveis desnecessários; o snapshot da proposta é limitado e validado por contrato. Comparação de resultado é conservadora: sem baseline/follow-up mensurável, o status é `insufficient_data` e não há inferência causal.

---

## 4. Módulos especializados

As tabelas desta seção são o **rascunho original** das fases seguintes, não uma descrição da implementação da Entrega 17. A base efetivamente criada para finanças, saúde, treino, leitura e tempo está em §3.20, com nomes e contratos próprios; os módulos de Carreira, Hábitos e os campos de check-in permanecem em proposta.

### 4.1 Finanças

#### `accounts`

| Coluna | Tipo | Restrições |
| --- | --- | --- |
| `name` | TEXT | NOT NULL |
| `type` | TEXT | NOT NULL, CHECK (`checking`,`savings`,`credit`,`investment`,`cash`,`other`) |
| `currency` | TEXT | NOT NULL default `BRL` |
| `institution` | TEXT | NULL |
| `opening_balance_cents` | INTEGER | NOT NULL default 0 |
| `opened_at` | TEXT | NULL |
| `archived_at` | TEXT | NULL |
| `notes` | TEXT | NULL |
| + comuns | | |

Índices: `idx_accounts_type(type) WHERE deleted_at IS NULL`.

Saldo **não** é armazenado; é calculado: `opening_balance_cents + SUM(transactions.amount_cents WHERE status='cleared')`, excluindo transferências internas no total patrimonial.

#### `transaction_categories`

| Coluna | Tipo | Restrições |
| --- | --- | --- |
| `name` | TEXT | NOT NULL |
| `kind` | TEXT | NOT NULL, CHECK (`income`,`expense`,`transfer`) |
| `parent_id` | TEXT | NULL, FK transaction_categories |
| `color` | TEXT | NULL |
| `is_system` | INTEGER | NOT NULL default 0 |

Índice: `UNIQUE(name, parent_id) WHERE deleted_at IS NULL`. Seed com categorias básicas.

#### `transactions`

| Coluna | Tipo | Restrições | Notas |
| --- | --- | --- | --- |
| `account_id` | TEXT | NOT NULL, FK accounts | |
| `category_id` | TEXT | NULL, FK transaction_categories | |
| `amount_cents` | INTEGER | NOT NULL, CHECK != 0 | Negativo = saída |
| `currency` | TEXT | NOT NULL | Deve igualar a conta |
| `occurred_at` | TEXT | NOT NULL | UTC |
| `local_date` | TEXT | NOT NULL | |
| `description` | TEXT | NOT NULL, 1..300 | |
| `payee` | TEXT | NULL | |
| `transfer_group_id` | TEXT | NULL | Par de transferência |
| `status` | TEXT | NOT NULL, CHECK (`pending`,`cleared`,`void`) | |
| `external_ref` | TEXT | NULL | |
| `dedupe_key` | TEXT | NULL, UNIQUE | |
| `supersedes_id` | TEXT | NULL, FK transactions | Correção de valor |
| `superseded_by` | TEXT | NULL, FK transactions | Transação que corrigiu |
| `notes` | TEXT | NULL | |
| + comuns | | | |

Índices: `idx_tx_account_date(account_id, occurred_at)`, `idx_tx_date(local_date)`, `idx_tx_category(category_id)`, `idx_tx_transfer(transfer_group_id)`, `idx_tx_status(status)`.

Regras: transferência interna exige exatamente duas pernas com sinais opostos e mesmo `transfer_group_id`; `amount_cents` nunca zero; transação `void` não entra em saldo. Correção de valor: marcar a original como `void`, inserir nova transação com `supersedes_id` e registrar auditoria; correções de descrição/categoria são permitidas com auditoria.

### 4.2 Estudos

#### `courses`

| Coluna | Tipo | Restrições |
| --- | --- | --- |
| `title` | TEXT | NOT NULL |
| `provider` | TEXT | NULL |
| `url` | TEXT | NULL |
| `status` | TEXT | NOT NULL, CHECK (`planned`,`active`,`paused`,`completed`,`dropped`) |
| `start_date` | TEXT | NULL |
| `target_end_date` | TEXT | NULL |
| `completed_at` | TEXT | NULL |
| `planned_minutes` | INTEGER | NULL, CHECK >= 0 |
| `notes` | TEXT | NULL |
| + comuns | | |

#### `study_sessions`

| Coluna | Tipo | Restrições |
| --- | --- | --- |
| `course_id` | TEXT | NULL, FK courses, ON DELETE SET NULL |
| `topic` | TEXT | NOT NULL |
| `started_at` | TEXT | NOT NULL |
| `local_date` | TEXT | NOT NULL |
| `timezone` | TEXT | NOT NULL | IANA, capturado por registro (ADR-0013) |
| `duration_minutes` | INTEGER | NOT NULL, CHECK > 0 |
| `units_completed` | REAL | NULL, CHECK >= 0 |
| `notes` | TEXT | NULL |
| `external_ref` | TEXT | NULL |
| `dedupe_key` | TEXT | NULL, UNIQUE |
| + comuns (imutável) | | |

Índices implementados: `idx_study_date(local_date)`, `idx_study_course(course_id)`, `idx_study_source(source_id)`, `idx_study_active_date(local_date, id) WHERE deleted_at IS NULL` e `study_sessions_dedupe_unique`.

**Regra da Entrega 5:** a duração da sessão é o fato manual. Ao criar a sessão, o serviço deriva uma `metric_observations` em `study_minutes` com `source_id = 'src_calculation'` e `algorithm_version = 'study-minutes-v1'`, além de um `events` com relação tipada à sessão (e ao curso, quando informado). Mutação, auditoria e resultado entram no mesmo `db.batch()`. Exclusão é lógica (`deleted_at` + `delete_operation_id`) e um trigger impede segunda exclusão. A tabela `courses` também passou a ter `created_operation_id`/`updated_operation_id` para rastrear a operação.

**Evolução da Entrega 12:** `goals` e `goal_metrics`, já presentes na migração `0003`, passam a ser usados por Estudos com alvo em minutos e progresso derivado; `study_sessions.notes` continua sendo coluna existente, agora enviada opcionalmente pelo formulário. **Nenhuma tabela, coluna, índice ou migração SQL nova foi criada ou alterada nesta entrega.** O painel agrega séries e observações ativas sob demanda, mantém lacunas como `null` e não inventa variação percentual quando o período anterior tem base zero.

### 4.3 Carreira

#### `career_skills`

| Coluna | Tipo | Restrições |
| --- | --- | --- |
| `name` | TEXT | NOT NULL, UNIQUE WHERE deleted_at IS NULL |
| `category` | TEXT | NULL |
| `proficiency` | INTEGER | NOT NULL, CHECK 1..5 |
| `target_proficiency` | INTEGER | NULL, CHECK 1..5 |
| `last_used_on` | TEXT | NULL |
| `notes` | TEXT | NULL |
| `archived_at` | TEXT | NULL |
| + comuns | | |

#### `career_projects`

| Coluna | Tipo | Restrições |
| --- | --- | --- |
| `title` | TEXT | NOT NULL |
| `organization` | TEXT | NULL |
| `role` | TEXT | NULL |
| `start_date` | TEXT | NULL |
| `end_date` | TEXT | NULL |
| `status` | TEXT | NOT NULL, CHECK (`planned`,`active`,`completed`,`paused`) |
| `summary` | TEXT | NULL |
| `outcomes` | TEXT | NULL |
| `url` | TEXT | NULL |
| + comuns | | |

#### `career_project_skills`

`career_project_id` (FK, CASCADE), `skill_id` (FK), `weight` REAL default 1, PK composta.

### 4.4 Leituras

#### `books`

| Coluna | Tipo | Restrições |
| --- | --- | --- |
| `title` | TEXT | NOT NULL |
| `subtitle` | TEXT | NULL |
| `authors_json` | TEXT | NOT NULL | Lista de strings |
| `isbn13` | TEXT | NULL, UNIQUE WHERE deleted_at IS NULL |
| `publisher` | TEXT | NULL |
| `published_year` | INTEGER | NULL |
| `pages` | INTEGER | NULL, CHECK > 0 |
| `format` | TEXT | NOT NULL, CHECK (`physical`,`ebook`,`audio`) |
| `status` | TEXT | NOT NULL, CHECK (`want`,`reading`,`paused`,`finished`,`abandoned`) |
| `started_on` | TEXT | NULL |
| `finished_on` | TEXT | NULL |
| `rating` | INTEGER | NULL, CHECK 1..5 |
| `notes` | TEXT | NULL |
| `cover_url` | TEXT | NULL | URL https validada |
| + comuns | | |

#### `reading_sessions`

| Coluna | Tipo | Restrições |
| --- | --- | --- |
| `book_id` | TEXT | NOT NULL, FK books |
| `started_at` | TEXT | NOT NULL |
| `local_date` | TEXT | NOT NULL |
| `minutes` | INTEGER | NULL, CHECK >= 0 |
| `pages_read` | INTEGER | NULL, CHECK >= 0 |
| `start_page` | INTEGER | NULL, CHECK >= 0 |
| `end_page` | INTEGER | NULL, CHECK >= 0 |
| `notes` | TEXT | NULL |
| `external_ref` | TEXT | NULL |
| `dedupe_key` | TEXT | NULL, UNIQUE |
| + comuns (imutável) | | |

CHECK `end_page >= start_page` quando ambos presentes. Regra de aplicação: `pages` do livro limita `end_page`.

### 4.5 Treino

#### `exercises`

| Coluna | Tipo | Restrições |
| --- | --- | --- |
| `name` | TEXT | NOT NULL, UNIQUE WHERE deleted_at IS NULL |
| `muscle_group` | TEXT | NULL |
| `equipment` | TEXT | NULL |
| `instructions` | TEXT | NULL |
| `video_url` | TEXT | NULL |
| `is_compound` | INTEGER | NOT NULL default 0 |
| `is_active` | INTEGER | NOT NULL default 1 |

#### `workouts`

| Coluna | Tipo | Restrições |
| --- | --- | --- |
| `local_date` | TEXT | NOT NULL |
| `started_at` | TEXT | NULL |
| `type` | TEXT | NOT NULL, CHECK (`strength`,`cardio`,`mobility`,`sport`,`other`) |
| `duration_minutes` | INTEGER | NULL, CHECK >= 0 |
| `intensity` | INTEGER | NULL, CHECK 1..10 |
| `notes` | TEXT | NULL |
| `external_ref` | TEXT | NULL |
| `dedupe_key` | TEXT | NULL, UNIQUE |
| + comuns (imutável) | | |

#### `workout_sets`

| Coluna | Tipo | Restrições |
| --- | --- | --- |
| `workout_id` | TEXT | FK workouts, CASCADE |
| `exercise_id` | TEXT | FK exercises |
| `set_index` | INTEGER | NOT NULL, CHECK >= 1 |
| `reps` | INTEGER | NULL, CHECK >= 0 |
| `weight_g` | INTEGER | NULL, CHECK >= 0 |
| `duration_seconds` | INTEGER | NULL, CHECK >= 0 |
| `distance_meters` | INTEGER | NULL, CHECK >= 0 |
| `rpe` | REAL | NULL, CHECK 1..10 |
| `is_warmup` | INTEGER | NOT NULL default 0 |

PK (`workout_id`, `exercise_id`, `set_index`). Índice: `idx_sets_exercise(exercise_id)`.

### 4.6 Bem-estar e hábitos

#### `wellbeing_records`

| Coluna | Tipo | Restrições | Notas |
| --- | --- | --- | --- |
| `kind` | TEXT | NOT NULL | `sleep`, `weight`, `resting_hr`, `hrv`, `stress`, `mood`, `water`, `symptom`, `custom` |
| `value_num` | REAL | NULL | |
| `value_text` | TEXT | NULL | |
| `unit` | TEXT | NOT NULL | `h`, `kg`, `bpm`, `ms`, `score`, `ml` |
| `observed_at` | TEXT | NOT NULL | UTC |
| `local_date` | TEXT | NOT NULL | |
| `duration_minutes` | INTEGER | NULL, CHECK >= 0 | |
| `notes` | TEXT | NULL | |
| `external_ref` | TEXT | NULL | |
| `dedupe_key` | TEXT | NULL, UNIQUE | |
| + comuns (imutável) | | | |

Índices: `idx_wellbeing_kind_time(kind, observed_at)`, `idx_wellbeing_date(local_date)`.

Regra: exatamente um de `value_num`/`value_text`; `unit` coerente com `kind` (validado por allowlist).

#### `habits`

| Coluna | Tipo | Restrições |
| --- | --- | --- |
| `name` | TEXT | NOT NULL |
| `description` | TEXT | NULL |
| `area_id` | TEXT | NULL, FK areas |
| `cadence` | TEXT | NOT NULL, CHECK (`daily`,`weekly`,`custom`) |
| `target_per_period` | INTEGER | NOT NULL default 1, CHECK > 0 |
| `unit` | TEXT | NULL |
| `schedule_json` | TEXT | NULL | Dias da semana / RRULE |
| `start_date` | TEXT | NULL |
| `end_date` | TEXT | NULL |
| `is_active` | INTEGER | NOT NULL default 1 |
| `archived_at` | TEXT | NULL |
| + comuns | | |

#### `habit_logs`

| Coluna | Tipo | Restrições |
| --- | --- | --- |
| `habit_id` | TEXT | NOT NULL, FK habits, CASCADE |
| `local_date` | TEXT | NOT NULL |
| `value_num` | REAL | NULL |
| `status` | TEXT | NOT NULL, CHECK (`done`,`partial`,`skipped`,`missed`) |
| `note` | TEXT | NULL |
| `source_id` | TEXT | NOT NULL, FK sources |
| `created_at` | TEXT | NOT NULL |

UNIQUE (`habit_id`, `local_date`). Índice: `idx_habit_logs_date(local_date)`.

---

## 5. Tabelas de infraestrutura

### 5.1 Autenticação

**`passkeys`**

| Coluna | Tipo | Restrições |
| --- | --- | --- |
| `id` | TEXT | PK (credential ID base64url) |
| `user_id` | TEXT | NOT NULL, FK users |
| `public_key` | TEXT | NOT NULL (base64url; não usar BLOB para facilitar export) |
| `counter` | INTEGER | NOT NULL default 0 |
| `transports_json` | TEXT | NULL |
| `name` | TEXT | NOT NULL |
| `created_at` | TEXT | NOT NULL |
| `last_used_at` | TEXT | NULL |

**`sessions`**

| Coluna | Tipo | Restrições |
| --- | --- | --- |
| `id` | TEXT | PK |
| `user_id` | TEXT | NOT NULL, FK users |
| `token_hash` | TEXT | NOT NULL, UNIQUE (SHA-256 do token) |
| `created_at` | TEXT | NOT NULL |
| `last_seen_at` | TEXT | NOT NULL |
| `expires_at` | TEXT | NOT NULL |
| `revoked_at` | TEXT | NULL |
| `user_agent_hash` | TEXT | NULL |
| `ip_hash` | TEXT | NULL |

Índices: `idx_sessions_user(user_id, expires_at)`, `idx_sessions_expiry(expires_at)`.

**`recovery_codes`**

`id` PK (UUIDv7), `user_id` FK, `code_hash` UNIQUE (SHA-256, 64 caracteres), `used_at` NULL, `created_at`. Armazenar apenas hash; exibir uma vez, com confirmação do usuário e sem gravar em storage do navegador ([ADR-0012](decisions/0012-invariantes-operacionais-de-auth.md)).

**`recovery_tokens`**

Token temporário para registro de nova passkey durante recuperação.

| Coluna | Tipo | Restrições |
| --- | --- | --- |
| `id` | TEXT | PK, UUIDv7 |
| `user_id` | TEXT | NOT NULL, FK users (`ON DELETE CASCADE`) |
| `token_hash` | TEXT | NOT NULL, UNIQUE, SHA-256 de 64 caracteres |
| `purpose` | TEXT | NOT NULL DEFAULT `recovery_register_passkey`, CHECK nesse valor |
| `expires_at` | TEXT | NOT NULL, maior que `created_at` |
| `consumed_at` | TEXT | NULL |
| `created_at` | TEXT | NOT NULL |

Índices: `idx_recovery_tokens_hash`, `idx_recovery_tokens_user`, `idx_recovery_tokens_expiry`. Nunca armazenar o token em texto puro.

**`auth_challenges`**

`id` PK (UUIDv7), `type` CHECK(`registration`,`authentication`), `purpose` NULL ou CHECK(`setup`,`login`,`recovery_register_passkey`), `challenge` TEXT, `user_id` NULL FK users (`ON DELETE CASCADE`), `user_handle` TEXT NULL, `expires_at` NOT NULL e maior que `created_at`, `consumed_at` NULL, `created_at`. Índices `idx_auth_challenges_expiry` e `idx_auth_challenges_user`. TTL 5–10 min, uso único por propósito.

**Limite de sessões:** `idx_sessions_lru(user_id, last_seen_at) WHERE revoked_at IS NULL` suporta a revogação da sessão menos recentemente usada. O trigger `sessions_active_limit` aborta uma 11ª sessão ativa como rede de segurança; a revogação auditada é feita pelo serviço no mesmo `db.batch()`.

### 5.2 Operação

**`idempotency_keys`**

`key` TEXT PK, `method` TEXT, `path` TEXT, `request_hash` TEXT, `status_code` INTEGER, `response_json` TEXT, `created_at`, `expires_at`. Colunas aditivas da Entrega 5: `subject`, `op_id`, `state` (default `done`, valor `pending` durante a operação), `attempt`, `error_json`; índices `idx_idempotency_subject(subject, created_at)` e `idx_idempotency_op(op_id)`. TTL 24 h; o espelho em `response_json` é limitado a 8.192 bytes (`bodyOmitted` quando maior). Além de idempotência de API, a PK é usada como guard de uso único (`<purpose>:<id>`) e de limite de sessões (`guard:session-limit:<user_id>`) dentro do mesmo `db.batch()`; a violação de `UNIQUE` aborta a operação e é convertida em `409`. A `response_json` é apenas espelho operacional — a recuperação canônica vem de `operation_results`.

**`idempotency_key_reservations` (Entrega 5, append-only)**

`key` TEXT PK, `operation_id` TEXT (UUIDv7), `request_hash` TEXT (SHA-256), `created_at`. Identidade **permanente** da chave canônica `v1|subject|method|path|clientKey`, gravada antes da mutação. Triggers bloqueiam `UPDATE` e `DELETE`; a limpeza comum não a remove. Sobrevive à expiração/remoção de `idempotency_keys`.

**`operation_results` (Entrega 5, append-only)**

`key` TEXT PK, `operation_id` TEXT, `request_hash` TEXT, `status_code` INTEGER, `body_json` TEXT, `created_at`. Guarda o envelope original byte a byte para replay; `body_json` é JSON válido de até 32.768 bytes. Triggers bloqueiam `UPDATE` e `DELETE`; índice `idx_operation_results_op(operation_id)`. A recuperação confere `request_hash`: mesma chave com conteúdo diferente retorna `409 CONFLICT`.

**`rate_limits`**

`key` TEXT PK (ex.: `login:verify:<ip_hash>`), `window_start` TEXT, `count` INTEGER, `expires_at` TEXT. Upsert atômico; TTL 24 h. Contadores de falhas de autenticação usam a chave derivada `failure:<key>` na mesma tabela (ex.: `failure:login:verify:<ip_hash>`), sem coluna adicional.

**`job_runs`**

`id` PK, `job_name` TEXT, `started_at`, `finished_at`, `status` CHECK(`running`,`success`,`failed`), `details_json`, `error_code` NULL.

**`aggregation_queue`**

`local_date` TEXT NOT NULL, `metric_id` TEXT NOT NULL DEFAULT '' (string vazia = recalcular todas as métricas do dia), `reason` TEXT, `created_at` TEXT NOT NULL. PK (`local_date`, `metric_id`). Usada pelo cron.

---

## 6. Índices e consultas críticas

| Consulta | Índice |
| --- | --- |
| Tarefas por status/prioridade | `idx_tasks_status_priority(status, priority)` |
| Tarefas por prazo local | `idx_tasks_due(due_date)` |
| Tarefas por projeto/situação, objetivo e marco | `idx_tasks_project_status(project_id, status)`, `idx_tasks_goal(goal_id)`, `idx_tasks_milestone(milestone_id)` |
| Eventos por período/área | `events(local_date)`, `events(area_id, local_date)` |
| Série de métrica | `metric_observations(metric_id, observed_at)` |
| Agregado diário | PK `metric_daily(metric_id, local_date)` |
| Transações por conta/período | `transactions(account_id, occurred_at)` |
| Transações por período | `transactions(local_date)` |
| Sessões de estudo/leitura | `idx_study_date(local_date)`, `idx_study_course(course_id)` |
| Metas de Estudos por área/métrica | `idx_goals_area_status(area_id, status)`, `idx_goal_metrics_metric(metric_id)` (índices existentes) |
| Objetivos por área/situação e título | `idx_goals_area_status(area_id, status)`, `UNIQUE(area_id, title) WHERE deleted_at IS NULL` |
| Marcos por objetivo, prazo e origem | `idx_goal_milestones_goal(goal_id)`, `idx_goal_milestones_due(due_date)`, `idx_goal_milestones_source(source_id)` |
| Projetos por situação/prioridade/prazo | `idx_projects_status_updated(status, updated_at)`, `idx_projects_priority(priority)`, `idx_projects_target_date(target_date)` |
| Marcos de projeto por ordem/prazo | `idx_project_milestones_project_position(project_id, position)`, `idx_project_milestones_due(due_date)` |
| Vínculos projeto↔objetivo | PK `project_goals(project_id, goal_id)`, `idx_project_goals_goal(goal_id)` |
| Dependências de tarefa | PK `task_dependencies(task_id, depends_on_task_id)`, `idx_task_dependencies_depends_on(depends_on_task_id)` |
| Sessões ativas paginadas | `idx_study_active_date(local_date, id) WHERE deleted_at IS NULL` |
| Observações válidas por métrica/dia | `idx_obs_active_metric_date(metric_id, local_date) WHERE superseded_by IS NULL` |
| Observações por sessão/curso | `idx_obs_session(study_session_id)`, `idx_obs_course(course_id)` |
| Eventos por curso/sessão | `idx_events_course(course_id)`, `idx_events_session(study_session_id)` |
| Curso por área/status | `idx_courses_area_status(area_id, status) WHERE deleted_at IS NULL` |
| Recuperação idempotente | PK `operation_results(key)`, PK `idempotency_key_reservations(key)` |
| Auditoria por requisição | `idx_audit_request_entity(request_id, entity_type, entity_id, action)` |
| Treinos por período | `workouts(local_date)` |
| Sets por exercício | `workout_sets(exercise_id)` (PK cobre workout) |
| Histórico de entidade | `audit_log(entity_type, entity_id, created_at)` |
| Sessão por token | `sessions(token_hash)` UNIQUE |
| Registros pessoais por período | `idx_finance_transactions_account_date(account_id,date)`, `idx_finance_transactions_date_kind(date,kind)`, `idx_health_observations_metric_date(metric_id,date)`, `idx_training_sessions_date_activity(date,activity_type)`, `idx_reading_sessions_material_date(material_id,date)`, `idx_reading_notes_material_date(material_id,date)`, `idx_time_entries_date(date)` (Entrega 17) |
| Correções, origem e vínculos pessoais | `uq_<dominio>_external(external_id) WHERE external_id IS NOT NULL`, `idx_<dominio>_source`, `idx_<dominio>_status`, `idx_<dominio>_superseded`, `idx_<dominio>_corrects`, além dos índices de `finance_accounts`, `finance_balance_items`, `reading_materials`, `time_entries` e `life_import_batches` listados em §3.20 |
| Estado de alertas por identificador/área (Entrega 18) | `uq_intelligence_alert_states_alert(alert_id)`, `idx_intelligence_alert_states_area(area)`, `idx_intelligence_alert_states_source(source_id)` |
| Decisões de adaptação por proposta/status (Entrega 27) | `uq_adaptation_decisions_proposal(proposal_id)`, `idx_adaptation_decisions_created(created_at)`, `idx_adaptation_decisions_status(status)`, `idx_adaptation_decisions_source(source_id)` |

**Princípios:**

- Toda FK tem índice (SQLite não cria automaticamente).
- Índices parciais `WHERE deleted_at IS NULL` para consultas de entidades ativas.
- Evitar índices em colunas de baixa seletividade sem consulta comprovada; cada índice aumenta escritas.
- Listagens usam paginação por cursor (campo ordenado + `id`), nunca `OFFSET` em tabelas grandes.
- Consultas de dashboard usam `metric_daily`/resumos, não varreduras de observações brutas — **exceto na Entrega 5**, onde séries e dashboard de Estudos leem observações ativas com limite explícito de 10.000 linhas (ADR-0013, sem agregados materializados aprovados). Desde a 12.1 a leitura pede `10.000 + 1` linhas para detectar o corte sem `COUNT(*)` adicional; a linha extra é descartada no serviço e o cliente recebe `truncated: true` em séries, metas e dashboard. O corte é determinístico (`ORDER BY local_date ASC, id ASC`) e privilegia as observações mais antigas — daí a importância do aviso de dados parciais quando o volume é alto.

---

## 7. Migrações e seeds

1. Schema versionado por migrações SQL geradas pelo Drizzle Kit, numeradas e imutáveis após aplicação.
2. **Nunca** editar migração já aplicada; criar nova migração corretiva.
3. Toda migração é testada em D1 local a partir de banco vazio **e** a partir do schema anterior (upgrade).
4. Mudanças destrutivas (`DROP`, `ALTER` que perde dados) exigem backup verificado e aprovação humana; preferir expand/contract.
5. Seeds idempotentes em `packages/db/src/seed.sql` (`ON CONFLICT ... DO NOTHING`):
   - fontes de sistema (`src_manual`, `src_import`, `src_calculation`, `src_inference`);
   - 8 áreas com IDs UUIDv7 fixos;
   - a métrica idempotente `study_minutes` (Entrega 5, `src_calculation`, unidade `min`, agregação `sum`);
   - nenhum objetivo, categoria financeira ou dado fictício.
6. Migrações: `0000_init.sql` (12 tabelas), `0001_audit_append_only.sql` (triggers de auditoria e limite de sessões), `0002_audit_no_replace.sql` (bloqueio de `INSERT OR REPLACE`) e `0003_core_studies.sql` (Entrega 5: modelo central, Estudos, relações tipadas, reserva/resultado idempotente e guardas de transição). `0003` é aditiva e foi testada do zero e como upgrade; as anteriores não foram alteradas.
   - **Entrega 12:** nenhuma migração SQL foi criada, aplicada em produção ou editada. Apenas metadados do Drizzle foram ajustados: `_journal.json` passou a registrar `0003` e `meta/0003_snapshot.json` foi criado; `db:generate` foi validado sem diff conflitante. Permanece o drift pré-existente: `idx_audit_request_entity` existe no SQL `0003` mas não no schema Drizzle e não foi alterado nesta entrega.
   - **Entrega 13:** `0004_goals_milestones.sql` cria `goal_milestones` com checks, FKs e índices; `_journal.json` registra a entrada `0004` e `meta/0004_snapshot.json` foi gerado. A migração foi testada em D1 local isolado a partir de banco vazio **e** como upgrade de `0003`, preservando objetivos/auditoria, com `PRAGMA foreign_key_check` limpo. Nenhuma migração aplicada foi editada e nada foi aplicado em produção.
   - **Entrega 14:** `0005_execution_layer.sql` cria `projects`, `project_goals`, `project_milestones`, `tasks` e `task_dependencies` com checks, FKs indexadas e soft delete. Testada em D1 local isolado a partir de banco vazio **e** como upgrade de `0004`, preservando objetivos, marcos de objetivo e auditoria. Nenhuma migração aplicada foi editada e nada foi aplicado em produção.
   - **Entrega 15:** `0006_weekly_reviews.sql` cria somente `weekly_reviews`, com checks, FK indexada, unicidade por semana e índices de consulta. Testada em D1 local isolado a partir de banco vazio **e** como upgrade de `0005`, preservando auditoria e dados anteriores; `db:generate` não aponta drift (28 tabelas). `_journal.json` registra `0006` e `meta/0006_snapshot.json` foi gerado por Drizzle, com o nome do arquivo ajustado para `0006_weekly_reviews.sql` sem editar migrações aplicadas. Nada foi aplicado em produção.
    - **Entrega 16:** `0007_strategic_planning.sql` cria as nove tabelas de estratégia/planejamento com checks, FKs indexadas, unicidades e índices de consulta. Testada em D1 local isolado a partir de banco vazio **e** como upgrade de `0006`, preservando auditoria e dados anteriores; `db:generate` não aponta drift (37 tabelas). `_journal.json` registra `0007` e `meta/0007_snapshot.json` foi gerado por Drizzle; nenhuma migração aplicada foi reescrita. Nada foi aplicado em produção.
    - **Entrega 17:** `0008_life_data.sql` cria as doze tabelas de dados pessoais/lote de importação com checks, FKs indexadas, índices parciais de `external_id`, proveniência e versionamento. Testada em D1 local isolado a partir de banco vazio **e** como upgrade de `0007`, preservando auditoria e dados anteriores; `db:generate` não aponta drift. `_journal.json` registra `0008` e o snapshot do Drizzle foi gerado; nenhuma migração aplicada foi reescrita. A migração está **preparada, não aplicada remotamente**.
    - **Entrega 18:** `0009_decision_alert_states.sql` cria somente `intelligence_alert_states`, com `alert_id` único, `state` fechado, `version > 0`, FK de `source_id` indexada e índice por `area`. Testada em D1 local isolado a partir de banco vazio **e** como upgrade de `0008`, preservando auditoria e dados anteriores; `db:generate` não aponta drift (50 tabelas no schema Drizzle). `_journal.json` registra `0009` e `meta/0009_snapshot.json` foi gerado; nenhuma migração aplicada foi reescrita. A migração está **preparada, não aplicada remotamente**.
    - **Entrega 21:** `0010_index_alignment.sql` é aditiva e usa `CREATE INDEX IF NOT EXISTS`: `idx_audit_request_entity` já estava no SQL aplicado `0003` (mas faltava no schema Drizzle/snapshot) e `idx_life_import_batches_source_id` faltava no schema, no snapshot e no SQL `0008`. O `IF NOT EXISTS` é necessário para a mesma migração funcionar em bancos com estados parciais sem reescrever `0003`/`0008`. Snapshot e journal foram gerados pelo Drizzle Kit, a migração foi testada em banco vazio e como upgrade de `0009` com dados preservados, e `db:generate` passou sem drift. Nada foi aplicado remotamente.
    - **Entrega 23:** `0011_idempotency_no_replace.sql` adiciona triggers append-only que bloqueiam `INSERT OR REPLACE` em `idempotency_key_reservations` e `operation_results`, preservando as garantias de reserva/resultado idempotente sem reescrever migrações aplicadas. Migração aditiva, registrada no journal/snapshot do Drizzle.
    - **Entrega 27:** `0012_chilly_praxagora.sql` cria somente `adaptation_decisions`, com checks de enum/tamanho/JSON/período, FK de `source_id` indexada, unicidade por `proposal_id` e índices por `created_at`, `status` e `source_id`. A migração é aditiva e imutável; foi preparada com journal/snapshot do Drizzle e testes locais de migração vazio/upgrade, mas **não foi aplicada remotamente**.
7. D1 local: `npm run db:migrate:local` e `npm run db:seed:local` (binding `DB` de `apps/api/wrangler.local.toml`). Testes usam o binding descartável `DB_TEST`, sem `migrations_dir`.
8. Produção: workflow separado com aprovação, backup/export antes de migrações destrutivas.

---

## 8. Campos de check-in (proposta a validar)

Conforme Q-05 da [PRODUCT_SPEC](PRODUCT_SPEC.md), o check-in diário terá:

- `mood` 1–5, `energy` 1–5, `stress` 1–5, `focus` 1–5;
- `sleep_hours` 0–24, `sleep_quality` 1–5;
- `intention` (texto curto), `reflection`, `wins`, `blockers`, `notes`.

Todos opcionais exceto `local_date`, para permitir registro rápido. A UI móvel deve expor no máximo 3 campos por padrão e o restante em “mais detalhes”. Validar após 2 semanas de uso real.

---

## 9. Retenção e ciclo de vida

| Dado | Retenção | Observação |
| --- | --- | --- |
| Entidades de domínio | Indefinida até exclusão | Soft delete por 30 dias |
| `audit_log` | 12 meses (configurável) — **target não implementado** | Purge mensal planejado; nunca contém tokens. D-13 pendente; ver `operations/DATA_GOVERNANCE.md` |
| `sessions` | Expiração + 30 dias | Revogação imediata |
| `auth_challenges` | 10 minutos | Purge no job de manutenção |
| `idempotency_keys` | 24 horas (TTL do espelho, não retenção) | Limpeza comum permitida, mas nenhum job implementado |
| `idempotency_key_reservations` | Indefinida na Entrega 5 | Append-only; política de retenção própria a decidir |
| `operation_results` | Indefinida na Entrega 5; **sem expiração implementada na Entrega 21** | Append-only; necessária para replay exato; política de retenção ainda exige decisão humana (§9.1) |
| `rate_limits` | 24 horas | |
| `metric_observations` supersedidas | Mantidas | Histórico de correções |
| Registros pessoais supersedidos (Entrega 17) | Mantidos | Correção cria nova versão com `corrects_id`; a antiga aparece no histórico e não é apagada por dedupe/importação |
| Estado de alertas de decisão (Entrega 18) | Indefinida até exclusão do usuário | Apenas `acknowledged`/`dismissed`; alertas e revisões derivadas não são gravados |
| Projeções/recomendações antigas | 12 meses após `expires_at` (regra futura) | Tabelas ainda não implementadas; nas Entregas 15 e 18 projeções/recomendações são calculadas sob demanda e não gravadas |
| Backups R2 | 8 semanas | Rotação automática |
| Logs do provedor | 3 dias (free) | Fora do controle do app |

Purge físico de soft-deleted: job mensal, somente após 30 dias, com registro em `audit_log` (`action = purge`). Dados financeiros/saúde exigem confirmação explícita do usuário para purge antecipado. A retenção de 12 meses de `audit_log` (D-13) **não foi implementada** na Entrega 5 e segue pendente de aprovação também na Entrega 12. A Entrega 21 não ativou nenhum purge automático: toda expiração/deleção depende de política humana aprovada e de exportação verificada.

**Estado real na Entrega 22:** nenhum job, cron, fila, `DELETE` automático ou leitura de `expires_at` para limpeza existe. O valor `purge` aparece no enum de ações, mas nenhum produtor de produção o grava. Inventário detalhado, incluindo `audit_log`, reservas, resultados e o backup lógico de 44 tabelas, em [`operations/DATA_GOVERNANCE.md`](operations/DATA_GOVERNANCE.md).

**Atualização da Entrega 23:** a migração aditiva `0011_idempotency_no_replace.sql` estende a proteção append-only a `INSERT OR REPLACE` em `idempotency_key_reservations` e `operation_results` (total de 13 triggers verificadas no drill). Reserva, `claim`, mutação, auditoria e resultado são gravados no mesmo `db.batch()`. Nenhuma política de retenção, expiração ou purge foi alterada.

### 9.1 `operation_results`: classes de payload, replay e alternativas pendentes

`body_json` é o envelope original devolvido por `executeIdempotent`, com no máximo 32.768 bytes, e é gravado no mesmo lote da mutação. Triggers bloqueiam `UPDATE` e `DELETE`; `idempotency_key_reservations` guarda a identidade permanente da chave e `idempotency_keys` é apenas o espelho operacional de 24 h. O replay exige a mesma chave canônica e o mesmo `request_hash`; conteúdo diferente para a mesma chave retorna `409 CONFLICT` em vez de devolver o corpo antigo.

Classes de payload produzidas hoje (todas tratadas como **sensíveis por padrão**, mesmo quando o conteúdo é pequeno):

| Classe | Conteúdo | Risco principal |
| --- | --- | --- |
| Mutação de entidade | DTOs de criação/edição de objetivos, projetos, tarefas, planejamento, execução e dados pessoais | Podem incluir título, descrição, notas, valores financeiros ou medições de saúde no corpo devolvido |
| Resultado derivado | DTOs de cenários, revisões, priorizações e análises versionadas | Podem revelar padrões de comportamento e inferências a partir de dados sensíveis |
| Confirmação operacional | Envelopes pequenos de estado/versão e IDs de operação | Baixo volume, mas ainda identificáveis por `subject` e tempo |

Não entram nessa tabela credenciais de passkey, códigos de recuperação, sessões, challenges ou limites de requisição: esses fluxos não usam `executeIdempotent` e suas tabelas continuam fora da allowlist de backup. A política atual preserva o corpo integral para manter replay byte a byte; isso aumenta o armazenamento e a exposição potencial em backup/export.

Alternativas documentadas **sem escolha ou implementação automática**:

1. **Manter integralmente** — fidelidade máxima de replay e de detecção de conflito; custo de armazenamento crescente e maior superfície sensível.
2. **Manter apenas `request_hash` após uma janela** — reduz exposição e espaço, mas quebra o replay completo; exigiria contrato novo e aviso ao cliente.
3. **Retenção por classe** — resultados derivados com janela curta e mutações de domínio com janela longa; exige classificação confiável no gravador e aprovação de produto/segurança.
4. **Exportação antes de expirar** — job explícito, auditado e somente com política aprovada; nunca deve ser ativado por padrão.

Qualquer mudança de retenção depende de decisão humana (inclusive D-13 para auditoria), exportação prévia e migração testada; a Entrega 21 apenas documenta as opções e não apaga nem expira nenhum registro.

---

## 10. Exportação e restauração (contrato de dados)

- Export JSON com:
  - `exportVersion`, `schemaVersion`, `generatedAt`, `timezone`, `counts`, `checksum`;
  - todas as tabelas de domínio + configurações + fontes, incluindo `projects`, `project_goals`, `project_milestones`, `tasks` e `task_dependencies` desde a Entrega 14, `weekly_reviews` desde a Entrega 15, as nove tabelas de planejamento desde a Entrega 16 e as doze tabelas de dados pessoais (`life_import_batches`, `finance_accounts`, `finance_categories`, `finance_transactions`, `finance_balance_items`, `health_metrics`, `health_observations`, `training_sessions`, `reading_materials`, `reading_sessions`, `reading_notes` e `time_entries`) desde a Entrega 17 — **43 tabelas** (sem segredos, sessões, tokens, challenges, rate limits);
  - IDs preservados.
- CSV por módulo com cabeçalho e colunas de proveniência.
- Importação:
  1. validação estrutural (Zod) e de integridade referencial;
  2. dry-run com contagens e erros por linha;
  3. aplicação atômica por lote;
  4. restauração completa apenas em banco vazio na v1 (merge fica para depois).
- Checksum SHA-256 do arquivo canônico; documentar no README do export.
- Escopo distinto: o **backup lógico D1** usa allowlist de 44 tabelas e inclui `audit_log`, reservas de
  idempotência e `operation_results`; o **export JSON do usuário** cobre 43 tabelas de domínio/configuração e não
  inclui auditoria, idempotência, sessões, tokens, challenges ou rate limits. Ver
  [`operations/DATA_GOVERNANCE.md`](operations/DATA_GOVERNANCE.md) §5.

---

## 11. Regras de integridade cobertas por testes

- Hierarquia de objetivos: auto-paternidade rejeitada e pai inexistente rejeitado; ciclos com mais de um nível e área do pai divergente **ainda não são validados** (Entrega 13).
- Projeto com `goal_id` de área diferente: permitido, mas sinalizado.
- Tarefa `completed` sempre com `completed_at`; `completed_at` nulo nos demais status (Entrega 14 substitui o rascunho `done`).
- Projetos/tarefas: status e prioridade textuais, datas locais válidas e `version > 0`; conclusão de projeto resulta em progresso 100%.
- Dependências: self-loop, referência inexistente e ciclo rejeitados antes da escrita; dependência cancelada não bloqueia.
- Progresso sem tarefas/marcos elegíveis é `null`; canceladas não entram no denominador; tarefas e marcos não são contados duas vezes (uma única base por projeto).
- Transferência com exatamente duas pernas opostas e mesmo grupo.
- Saldo derivado nunca usa transações `void`/`pending` (conforme política definida: pendentes não entram no saldo exibido).
- Observação supersedida não entra em agregação.
- `metric_daily` recalculado é idempotente.
- Correção de observação preserva a original, cria a substituição antes de vincular `superseded_by` e aborta uma segunda correção concorrente (Entrega 5).
- Chave idempotente produz uma única mutação sob concorrência e recupera o envelope original após limpeza da chave operacional (Entrega 5).
- `audit_log`, reservas e resultados são append-only; limpeza comum não os remove (Entrega 5).
- `workout_sets` sem duplicata de `set_index` por exercício.
- `reading_sessions.end_page >= start_page`.
- `habit_logs` únicos por hábito/dia.
- Check-in único por dia.
- Datas `local_date` coerentes com `occurred_at` + timezone (tolerância documentada).
- Auditoria criada na mesma operação atômica da mutação.
- Datas de calendário impossíveis rejeitadas e parâmetros de consulta desconhecidos recusados (Entrega 12).
- Progresso de meta derivado de `goal_metrics` + observações ativas, com `null` para dados insuficientes e `algorithm_version` exposto (Entrega 12).
- Comparação de períodos sem percentual quando a base anterior é zero; séries mantêm lacunas como `null` (Entrega 12).
- Inteligência: uma observação não é tendência (mínimo 3 pontos), projeção exige 4 pontos, percentual com base zero é `null`, dado ausente nunca é zero e área sem fonte aparece em `unconnectedAreas` (Entrega 15).
- Revisão semanal: unicidade por `week_start`, snapshot JSON válido e congelado, reflexões limitadas, `version > 0`, auditoria sem texto pessoal e histórico por cursor (Entrega 15).
- Planejamento: versões de visão preservadas com `superseded_by`, criação atômica `draft → superseded → active` respeitando FK e unicidade; períodos de ciclo fechados e sobreposições incompatíveis rejeitadas; transições explícitas; capacidade configurada separada de estimativas, com cobertura parcial e avisos; prioridade declarada preservada; simulação sem mutar fatos reais; revisão só para ciclo concluído com snapshot congelado (Entrega 16).
- Dados pessoais (Entrega 17): origem/distinção `observed`/`estimated`/`derived`/`imported`/`corrected` preservada; dedupe por `external_id` ou critério do domínio sem exclusão; limites de 12.000 bytes/200 linhas e `confirm: true`; conteúdo que parece fórmula rejeitado; correção cria nova versão, marca a anterior `superseded` e audita ambas atomicamente; `If-Match` ausente em correção retorna `409`; cursor malformado retorna `400`; `reading_status` modelado e DTO `status`; patrimônio `null` sem composição informada; painel conta as doze tabelas com subconsultas escalares por limite do D1; export/restauração cobre 43 tabelas e nenhuma credencial.
- Auditoria de criação de meta sem texto livre e proveniência explícita (`src_manual` na meta, `src_calculation` nas observações derivadas).
- `goal_milestones`: status válido, versão inicial 1, consistência `completed_at`/`status`, FK de objetivo e origem, e `ON DELETE CASCADE` ao remover objetivo (Entrega 13).
- Objetivos: criação idempotente com título único por área, `If-Match`/versão em edição e transições, auditoria atômica sem título/descrição/critério de sucesso nos snapshots, listagem por cursor, `truncated`, priorização `goal-attention-v1` e leitura de `study_minutes` sem duplicar observações (Entrega 13).
