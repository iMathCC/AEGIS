# Plano de migração de produção — Entrega 22

- **Status:** proposta técnica; **nenhuma migração remota foi aplicada nesta entrega**.
- **Baseline histórico (Entrega 20, leitura somente):** D1 remoto com `0000`–`0003` aplicados e
  `0004`–`0009` pendentes. `0010` foi criada na Entrega 21 e também está pendente no remoto.
  O estado remoto **não** foi reconfirmado na Entrega 22.
- **Objetivo:** chegar de `0003` a `0010` com sequência verificável, sem apagar dados e sem janela
  em que uma versão incompatível do Worker opere silenciosamente sobre um schema incompatível.
- **Contexto de release:** checklist e classificação em [`RELEASE_READINESS.md`](RELEASE_READINESS.md); este plano
  cobre especificamente a sequência de schema e a recuperação.

## 1. Matriz migration por migration

Objetos contados a partir dos arquivos SQL e snapshots do Drizzle Kit
(`apps/api/migrations/*.sql`, `apps/api/migrations/meta/*_snapshot.json`, `_journal.json`).
Todas as migrações adicionais são **aditivas**; a única alteração de tabela existente está em `0003`
(já aplicada no baseline e, portanto, fora da janela desta operação).

| Migration | Objetos criados/alterados | Índices / constraints / triggers / FKs | Preservação de dados | Falha parcial e compatibilidade |
| --- | --- | --- | --- | --- |
| `0004_goals_milestones.sql` | Tabela `goal_milestones` | 3 índices; FKs `goal_id → goals` (CASCADE) e `source_id → sources` (RESTRICT); CHECKs de status, título, data, versão e `completed_at` | Nenhuma linha existente é tocada; objetivos e auditoria preservados | Reaplicação falha na primeira DDL; interrupção deixa tabela com subconjunto de índices. Worker antigo funciona fora da rota de marcos; Worker atual depende desta tabela |
| `0005_execution_layer.sql` | `projects`, `project_goals`, `project_milestones`, `tasks`, `task_dependencies` | 18 índices, 11 FKs, CHECKs de status/prioridade/estimativa/datas e `no_self` em dependências | Aditiva; defaults `source_id = 'src_manual'` exigem seed prévio | Ordem interna cria filhos antes de alguns pais; interrupção pode deixar FK apontando para tabela ausente. Rotas de execução exigem esta migration |
| `0006_weekly_reviews.sql` | `weekly_reviews` | Unicidade por `week_start`, 4 índices, FK `source_id`, CHECKs de formato/semana/snapshot JSON/tamanho/timezone/versão | Aditiva; auditoria preservada | Reaplicação falha na criação; interrupção deixa índices faltando. Rotas de revisão exigem esta migration |
| `0007_strategic_planning.sql` | `capacity_profiles`, `capacity_unavailability`, `life_vision_versions`, `planning_cycle_objectives`, `planning_cycle_reviews`, `planning_cycles`, `planning_scenarios`, `strategic_area_profiles`, `strategic_goals` | 15 FKs (inclui self-FK `superseded_by`), 24 índices, uniques parciais por registro ativo, CHECKs de JSON/status/intervalo | Aditiva; versões de visão usam transição `draft → superseded → active` | **Risco de interrupção:** `planning_cycle_objectives` e `planning_cycle_reviews` referenciam `planning_cycles`, criado depois no mesmo arquivo. Só é seguro se o arquivo inteiro completar. Rotas de planejamento exigem esta migration |
| `0008_life_data.sql` | `finance_accounts`, `finance_balance_items`, `finance_categories`, `finance_transactions`, `health_metrics`, `health_observations`, `life_import_batches`, `reading_materials`, `reading_notes`, `reading_sessions`, `time_entries`, `training_sessions` | 78 índices, 21 FKs, uniques parciais por `external_id`, `confidence` 0–100, proveniência e `superseded_by`/`corrects_id` com CHECK `no_self` | Aditiva; sem backfill e sem dados fictícios. `superseded_by`/`corrects_id` são índices, não FKs — decisão existente, não alterada aqui | **Risco de interrupção:** `finance_balance_items`, `finance_transactions` e `time_entries` referenciam `life_import_batches`, criado depois. Defaults dependem de `src_manual`/`src_import` do seed |
| `0009_decision_alert_states.sql` | `intelligence_alert_states` | Unique por `alert_id`, 3 índices, FK `source_id`, CHECKs de estado/tamanho/versão/área | Aditiva; alertas são derivados, apenas o estado declarado pelo usuário é gravado | Interrupção deixa índices faltando; sem FK para alertas porque estes não são persistidos |
| `0010_index_alignment.sql` | Nenhuma tabela/coluna | `CREATE INDEX IF NOT EXISTS` para `idx_audit_request_entity` (já presente no SQL `0003`, ausente do snapshot até `0009`) e `idx_life_import_batches_source_id` (ausente do SQL/snapshot `0008`) | Nenhuma linha tocada; índices não mudam dados | Única SQL-idempotente; `IF NOT EXISTS` compara apenas o nome, não a definição. Compatível com schema `0009` e com estados parciais |
| `0011_idempotency_no_replace.sql` | Nenhuma tabela/coluna | 2 triggers `BEFORE INSERT ... WHEN EXISTS`: bloqueiam `INSERT OR REPLACE` em reservas e resultados | Nenhuma linha tocada; apenas gravações que sobrescrevem chave existente são abortadas | Aditiva; depende de `0003` e funciona em banco vazio ou como upgrade de `0010`. Código atual usa `INSERT ... SELECT ... WHERE NOT EXISTS`, que não dispara as guardas |

### 1.1 Compatibilidade entre schema e código

- O baseline remoto (`0003`) **não** suporta o código atual: as rotas de marcos, execução,
  revisões, planejamento, dados pessoais e estado de alertas consultam tabelas criadas em
  `0004`–`0009`; o código de idempotência usa colunas/tabelas de `0003`. Uma implantação do Worker
  atual sobre `0003` falharia nessas rotas — ver evidência local em
  `apps/api/test/release/local-probes.test.ts` (teste "não permite que o código atual opere
  silenciosamente sobre o schema 0003").
- Uma versão antiga do Worker sobre o schema `0010` é compatível no nível SQL: não houve `DROP`,
  `RENAME`, remoção de coluna ou estreitamento de CHECK. A única exceção é semântica: as guards de
  `0001`/`0002` (auditoria imutável e limite de sessões) e os novos índices podem alterar planos de
  consulta. **Não foi executado um binário antigo do Worker**; a verificação foi por DDL/SQL
  representativo e por comparação de snapshots.
- `0003` é a única migração com `ALTER TABLE ... ADD COLUMN`, com `DEFAULT`/nullable, portanto
  compatível com versões anteriores da aplicação. Ela já está aplicada no baseline histórico.

## 2. Estratégia expand-contract

| Classe | Migrations | Avaliação |
| --- | --- | --- |
| Compatíveis (expand) | `0004`–`0011` | Apenas criação de tabelas/índices/triggers; versão antiga e nova podem coexistir no nível de dados |
| Incompatíveis (contract) | Nenhuma | Não há remoção, renomeação ou mudança destrutiva em `0004`–`0011` |
| Dependência código ↔ schema | Alta para as rotas novas | O código atual exige tabelas de `0004`–`0009`; publicar antes da migração é a janela de risco |
| Ordem recomendada | **Migração primeiro, Worker depois** | Mantém o Worker antigo (compatível) operando sobre um schema que ele ainda entende, e só troca o código quando todas as verificações passarem |

Não é necessário implantação em etapas com compatibilidade dupla de código porque não há mudanças
contract. A janela perigosa é a inversa: publicar o Worker novo com o banco em `0003`.

## 3. Sequência operacional proposta (somente com autorização humana)

1. **Pré-condições:** confirmar autorização de publicação e de migração remota; congelar mudanças de
   código; confirmar que o deploy atual é o baseline esperado; verificar que `main` e o artefato a
   publicar são o mesmo commit revisado.
2. **Backup preventivo:** executar `npm run backup:d1` no modo autorizado, com allowlist atual de
   44 tabelas; jamais incluir sessões, credenciais, códigos, rate limits ou `d1_migrations` no
   conteúdo exportado (esta tabela é usada apenas para verificação).
3. **Verificação do backup:** validar SHA-256 de `data.sql`/`schema.sql`, contagens, lista de
   migrations, integridade referencial e presença dos 13 triggers. Um backup inválido **interrompe**
   a operação.
4. **Verificação do estado do banco:** ler `d1_migrations` e `sqlite_master` (somente leitura) e
   confirmar exatamente `0000`–`0003`. Se houver qualquer migração parcial ou ordem divergente,
   parar e reconciliar antes de continuar.
5. **Aplicação sequencial:** `0004`, `0005`, `0006`, `0007`, `0008`, `0009`, `0010`, `0011` — sem pular e
   sem reexecutar uma já marcada. Cada arquivo precisa ser verificado antes do seguinte.
6. **Verificação estrutural por etapa:** após cada arquivo, conferir a linha correspondente em
   `d1_migrations`, contar tabelas/índices/triggers esperados e executar `PRAGMA foreign_key_check`
   (com fallback explícito para `quick_check` se o D1 recusar `integrity_check`).
7. **Verificação após `0011`:** 50 tabelas de domínio + `d1_migrations`, 13 triggers, 186 índices
   distintos, nenhuma FK inválida; checar explicitamente
   `idx_audit_request_entity`, `idx_life_import_batches_source_id`,
   `idempotency_key_reservations_no_replace` e `operation_results_no_replace`.
8. **Smoke tests:** executar as rotas de leitura do `release-smoke.test.ts` em um ambiente isolado
   com o schema final; em produção, somente sondas permitidas e sem dados pessoais (`/health`,
   autenticação com conta de teste autorizada, se existir).
9. **Publicação do Worker:** somente após todas as verificações. Publicar sem promoção de tráfego
   parcial (não há canários nem rollout configurado); rever `deploy:check` e `deploy:prepare`.
10. **Monitoramento inicial:** observar logs estruturados por `requestId`, taxa de 5xx, 429 e
    `DEPENDENCY_UNAVAILABLE` pela janela acordada com o usuário; sem carga artificial.
11. **Critérios de interrupção:** qualquer migração sem marker, FK inválida, trigger ausente,
    queda de health, 5xx sustentado ou divergência de schema interrompe a sequência. Não tentar
    "pular" a etapa seguinte.
12. **Recuperação:** parar publicação, preservar o estado atual (sem drop/rollback destrutivo),
    restaurar o backup verificado em ambiente isolado para diagnóstico e decidir com o usuário a
    continuação. Reaplicar `0010` é seguro; reaplicar `0004`–`0009` **não** é.

A automação cobre: backup, checksum, contagens, listas de migrations, fingerprints de schema e
testes locais. A decisão de executar cada etapa remota, a escolha da janela e a autorização de
restauração são **humanas**.

## 4. Interrupção e recuperação — o que é e o que não é seguro

- **Seguro:** interromper antes de começar; interromper entre migrations com markers válidos;
  reexecutar `0010` (por `IF NOT EXISTS`); aplicar uma migração faltante na ordem correta após
  diagnóstico.
- **Não seguro sem decisão humana:** reaplicar `0004`–`0009`; dropar tabelas; apagar linhas de
  `d1_migrations`; usar rollback de schema como estratégia padrão; promover versão antiga do Worker
  sobre schema novo sem verificação.
- **Risco de parcial dentro de um arquivo:** o Wrangler aplica o SQL em lote, mas não há
  `BEGIN/COMMIT` explícito no texto da migração. Um arquivo interrompido pode deixar um subconjunto
  de objetos. `0007` e `0008` têm FKs "para frente" dentro do mesmo arquivo e são os mais sensíveis.
  A recuperação deve ser diagnosticada por `sqlite_master`/`PRAGMA table_info`, nunca presumida.

## 5. Simulação local reproduzível (Entrega 22)

Executada em `DB_TEST` descartável, sem dados reais e sem tocar no D1 remoto:

1. `resetDatabase()` → banco vazio;
2. `applyCoreSchema()` → `0000`–`0003`;
3. seed idempotente + inserção sintética de objetivo, reserva de idempotência, resultado e auditoria;
4. verificação de integridade e leitura com SQL "antigo" (`SELECT id, title, version FROM goals`);
5. `applyMilestonesMigration()` + `applyExecutionMigration()` → interrupção simulada em `0005`;
6. nova leitura "antiga" e verificação de que os fatos permanecem;
7. `0006` → `0007` → `0008` → `0009` → `0010` sequencialmente;
8. verificação de contagens preservadas, dos dois índices de `0010` e do trigger append-only de
   `operation_results`;
9. teste complementar: Worker atual sobre schema `0003` falha de forma explícita, sem devolver
   dados parciais.

Comando: `npm run test -w @personal-os/api -- test/release/local-probes.test.ts`
(6 testes aprovados em 2026-11-23). O drill completo de backup/restore está documentado em
[`restore-drill.md`](restore-drill.md) e continua sendo a verificação de ponta a ponta;
esta simulação cobre especificamente a janela `0003 → 0010` e a interrupção entre `0005` e `0006`.

## 6. Matriz de status

| Item | Status |
| --- | --- |
|Compatibilidade SQL de `0004`–`0010` | Resolvido tecnicamente (aditivas) |
|Sequência e verificações por etapa | Resolvido tecnicamente (proposta documentada e simulada) |
|Execução real em produção | **Bloqueado por autorização** |
|Estado remoto atual | **Bloqueado por evidência** (última leitura autorizada foi na Entrega 20) |
|Worker antigo real sobre schema novo | **Bloqueado por evidência** (simulado por DDL/SQL, sem binário antigo) |
|Restauração remota | **Bloqueado por autorização** |
