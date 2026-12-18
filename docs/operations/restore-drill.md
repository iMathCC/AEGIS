# Runbook — backup e restauração verificável de D1

A estratégia geral está em [ADR-0010](../decisions/0010-backup-e-exportacao.md) e em `SECURITY.md` §9. Este runbook registra o mecanismo implementado na Entrega 6 e o drill executado.

## 1. Política de dados

O backup lógico usa uma **allowlist** de **44 tabelas** de domínio/auditoria, incluindo `goal_milestones` desde a Entrega 13, `projects`, `project_goals`, `project_milestones`, `tasks` e `task_dependencies` desde a Entrega 14, `weekly_reviews` desde a Entrega 15, as nove tabelas de planejamento desde a Entrega 16 (`life_vision_versions`, `strategic_area_profiles`, `strategic_goals`, `planning_cycles`, `planning_cycle_objectives`, `planning_cycle_reviews`, `capacity_profiles`, `capacity_unavailability` e `planning_scenarios`) e as doze tabelas de dados pessoais desde a Entrega 17 (`life_import_batches`, `finance_accounts`, `finance_categories`, `finance_transactions`, `finance_balance_items`, `health_metrics`, `health_observations`, `training_sessions`, `reading_materials`, `reading_sessions`, `reading_notes` e `time_entries`) e `intelligence_alert_states` desde a Entrega 18. Por política, **não** são exportadas: `auth_challenges`, `idempotency_keys`, `rate_limits`, `recovery_codes`, `recovery_tokens` e `sessions`. Restaurar um backup, portanto, não reconstrói sessões nem credenciais de recuperação: o acesso é feito depois com passkey/código vigente.

O diretório de backup contém:

- `data.sql` — dados das tabelas da allowlist;
- `schema.sql` — schema completo (sem dados);
- `manifest.json` — `backupVersion`, timestamp, contagens por tabela, migrações aplicadas e SHA-256 dos arquivos.

## 2. Comandos

```bash
# Backup local (padrão). Saída em backups/d1-<timestamp>/
npm run backup:d1 -- --out backups/meu-backup

# Backup remoto exige autorização explícita e ID real já configurado:
npm run backup:d1 -- --mode remote --allow-remote \
  --config apps/api/wrangler.production.toml --out backups/remoto

# Restauração: SOMENTE em banco vazio; valida checksum e allowlist antes de qualquer escrita
npm run restore:d1 -- --from backups/meu-backup

# Drill completo em ambiente isolado (sem tocar em dados reais)
npm run backup:drill
```

`--mode remote` e `--allow-remote` são guardas separadas: nenhuma operação remota acontece por acidente. A restauração aborta se o banco de destino tiver qualquer tabela de domínio com dados.

## 3. Verificação

A restauração é considerada válida apenas quando:

1. o SHA-256 de `data.sql` confere com o manifest;
2. a lista de tabelas do manifest confere com a allowlist;
3. as contagens por tabela conferem com o manifest;
4. não há violações de foreign key;
5. os 11 triggers esperados estão presentes;
6. nenhuma das tabelas sensíveis excluídas foi restaurada;
7. seeds reaplicados são idempotentes (sem duplicatas).

O resultado é gravado em `restore-verification.json` dentro do diretório do drill/backup.

## 4. Drill Executado na Entrega 6

- Ambiente: `/tmp/opencode/personal-os-drill-eRE495` (isolado, descartável).
- Etapas: migrations `0000`–`0002` em banco vazio → upgrade `0003` com dados e seeds idempotentes → export de 15 tabelas/25 linhas → destruição do banco isolado → reaplicação das migrations → restauração → verificação → reexecução dos seeds.
- SHA-256 de `data.sql`: `b7aa285ae0a8a61a49ffbb64e44328cd84f7e7f5dd1d5b7ffed32a36eb092dc6`.
- Resultado: 15 tabelas restauradas, 0 violações de FK, 11/11 triggers, nenhuma tabela sensível restaurada, checksum de ida e volta igual, `audit_log` = 1, `passkeys` = 1.
- Evidências: `manifest.json`, `restore-verification.json` e `drill-summary.json` no diretório do drill.

O drill usa apenas bancos isolados. Nenhum dado real foi exportado, apagado ou restaurado. Repetir trimestralmente e após qualquer mudança de schema.

## 5. Drill da Entrega 13 (migração `0004`)

- Ambiente: `/tmp/opencode/personal-os-drill-UdOdJg` (isolado, descartável).
- Etapas: `0000`–`0002` em banco vazio → upgrade `0003` + `0004` + `0005` com dados e seeds idempotentes → export de **21 tabelas/32 linhas** (inclui 1 marco de objetivo e 1 projeto com marco, 2 tarefas e 1 dependência fictícias) → destruição do banco isolado → reaplicação das 6 migrações → restauração → verificação → reexecução dos seeds.
- SHA-256 de `data.sql`: `744e4e92a3365d2f5af1b7dfa0bf75f41b904ef38882da1413ec53d5566cf5c8`.
- Resultado: 21 tabelas restauradas, 0 violações de FK, 11/11 triggers, nenhuma tabela sensível restaurada, checksum de ida e volta igual, `audit_log` = 1, `passkeys` = 1, marco de objetivo e camada de execução restaurados.
- Evidências: `manifest.json`, `restore-verification.json` e `drill-summary.json` no diretório do drill.
- **Compatibilidade:** backups com 15 tabelas feitos antes da Entrega 13 não passam na validação de allowlist do script atual; restaurá-los exige a versão anterior do script ou um banco sem `0004`. Nenhum backup remoto foi criado.

## 6. Drill da Entrega 15 (migração `0006`)

- Ambiente: `/tmp/opencode/personal-os-drill-kIyZR1` (isolado, descartável).
- Etapas: `0000`–`0002` em banco vazio → upgrade `0003`/`0004`/`0005`/`0006` com dados e seeds idempotentes → export de **22 tabelas/33 linhas** (inclui revisão semanal fictícia com reflexão e snapshot) → destruição do banco isolado → reaplicação das 7 migrações → restauração → verificação → reexecução dos seeds.
- SHA-256 de `data.sql`: `5aa7f58211b4dc8a95a49f3f2587dc96d3ea4468e3e5c52ff638fe8b9dd2e79b`.
- Resultado: 22 tabelas restauradas, 0 violações de FK, 11/11 triggers, nenhuma tabela sensível restaurada, checksum de ida e volta igual, `audit_log` = 1, `passkeys` = 1.
- Evidências: `manifest.json`, `restore-verification.json` e `drill-summary.json` no diretório do drill.
- **Compatibilidade:** backups com 21 tabelas feitos antes da Entrega 15 não passam na validação de allowlist do script atual. Nenhum backup remoto foi criado.

## 7. Drill da Entrega 16 (migração `0007`)

- Ambiente: `/tmp/opencode/personal-os-drill-b0qhs9` (isolado, descartável).
- Etapas: `0000`–`0002` em banco vazio → upgrade `0003`/`0004`/`0005`/`0006`/`0007` com dados e seeds idempotentes → export de **31 tabelas/43 linhas** (inclui visão versionada, ciclos, capacidade e cenários fictícios do drill) → destruição do banco isolado → reaplicação das oito migrações → restauração → verificação → reexecução dos seeds.
- SHA-256 de `data.sql`: `60c7cb744becec882737daee928751385ace35c896a89f7ff528400ff5f898d0`.
- Resultado: 31 tabelas restauradas, 0 violações de FK, 11/11 triggers, nenhuma tabela sensível restaurada, checksum de ida e volta igual, `audit_log` = 1, `passkeys` = 1.
- Evidências: `manifest.json`, `restore-verification.json` e `drill-summary.json` no diretório do drill.
- **Compatibilidade:** backups com 22 tabelas feitos antes da Entrega 16 não passam na validação de allowlist do script atual; restaurá-los exige a versão anterior do script. Nenhum backup remoto foi criado nesta entrega.

## 8. Drill da Entrega 17 (migração `0008`)

- Ambiente: `/tmp/opencode/personal-os-drill-HTFc6F` (isolado, descartável).
- Etapas: `0000`–`0002` em banco vazio → upgrade `0003` a `0007` com dados e seeds idempotentes → aplicação aditiva de `0008_life_data.sql` → fixture **fictícia** de doze tabelas de dados pessoais/lote de importação → export de **43 tabelas/56 linhas** → destruição do banco isolado → reaplicação das nove migrações → restauração → verificação → reexecução dos seeds.
- SHA-256 de `data.sql`: `bcec85a7037d060b686d7627903ee3e3d7b2b38f2e5393f513dfbe8347685fff`.
- Resultado: 43 tabelas restauradas com contagens idênticas, 0 violações de FK antes e depois, 11/11 triggers, nenhuma das seis tabelas sensíveis restaurada, checksum de ida e volta igual, `audit_log` = 1, `passkeys` = 1. O manifest lista `0000` a `0008`.
- Evidências: `drill-summary.json`, `restore-verification.json` e `backup/manifest.json` no diretório do drill. `manifestChecksumValid`, `targetEmptyBeforeRestore`, `roundtripChecksumMatches` e `countMismatches = []` foram confirmados; `excludedTablesAfterRestore` zerou todas as tabelas de sessão/token/challenge/rate limit.
- **Compatibilidade:** backups com 31 tabelas feitos antes da Entrega 17 não passam na validação de allowlist do script atual; restaurá-los exige a versão anterior do script. A migração `0008` foi **preparada, não aplicada remotamente**. Nenhum backup remoto, dado real, segredo, DNS, billing ou deploy foi executado; custo recorrente permanece **R$ 0** no plano Free.

## 9. Drill da Entrega 18 (migração `0009`)

- Ambiente: `/tmp/opencode/personal-os-drill-B1GdJg` (isolado, descartável).
- Etapas: `0000`–`0002` em banco vazio → upgrade `0003` a `0008` com dados e seeds idempotentes → aplicação aditiva de `0009_decision_alert_states.sql` → fixture **fictícia** de estado de alerta → export de **44 tabelas/57 linhas** → destruição do banco isolado → reaplicação das dez migrações → restauração → verificação → reexecução dos seeds.
- SHA-256 de `data.sql`: `ea42cd7a5ca1c6aea59c3f654010661aff27c7065da184297f6416c0783b5966`.
- Resultado: 44 tabelas restauradas com contagens idênticas, incluindo `intelligence_alert_states`; 0 violações de FK antes e depois, 11/11 triggers, nenhuma das seis tabelas sensíveis restaurada e checksum de ida e volta igual. O manifest lista `0000` a `0009`.
- Evidências: `drill-summary.json`, `restore-verification.json` e `backup/manifest.json` no diretório do drill.
- **Compatibilidade:** backups com 43 tabelas feitos antes da Entrega 18 não passam na validação de allowlist do script atual; restaurá-los exige a versão anterior do script. A migração `0009` foi **preparada, não aplicada remotamente**. Nenhum backup remoto, dado real, segredo, DNS, billing ou deploy foi executado; custo recorrente permanece **R$ 0** no plano Free.

## 10. Drill da Entrega 19 (sequência completa `0000`–`0009`)

- Ambiente: `/tmp/opencode/personal-os-drill-5NxKp8` (isolado, descartável).
- Etapas: `0000`–`0002` em banco vazio → upgrade `0003` a `0009` com dados e seeds idempotentes → export de **44 tabelas/57 linhas** → destruição do banco isolado → reaplicação das dez migrações → restauração → verificação → reexecução dos seeds.
- SHA-256 de `data.sql`: `a56a0f349802e1c9e4bc7bfedfd18a2425ee880ca4bb649121a2ffd0d131c587`.
- Resultado: 44 tabelas restauradas com contagens idênticas, incluindo `intelligence_alert_states`; 0 violações de FK antes e depois, 11/11 triggers, nenhuma das seis tabelas sensíveis restaurada e checksum de ida e volta igual.
- Evidências: `drill-summary.json`, `restore-verification.json` e `backup/manifest.json` no diretório do drill. `manifestChecksumValid`, `targetEmptyBeforeRestore`, `roundtripChecksumMatches` e `countMismatches = []` foram confirmados; `excludedTablesAfterRestore` zerou todas as tabelas de sessão/token/challenge/rate limit.
- **Compatibilidade:** o backup atual exige as 44 tabelas da allowlist vigente; backups anteriores à Entrega 18 exigem a versão anterior do script. Todas as migrações são aditivas e ordenadas, mas não idempotentes: a segurança contra reaplicação depende de `d1_migrations`. Nenhuma migração remota, dado real, segredo, DNS, billing, deploy ou rollback foi executado; custo recorrente permanece **R$ 0** no plano Free.

---

## 11. Drill da Entrega 20 — auditoria local e verificação remota somente leitura

- Ambiente: `/tmp/opencode/personal-os-drill-nBHcuv` (isolado, descartável). Origem do backup tratada como
  **somente leitura**; nenhum dado real exportado, apagado ou restaurado.
- Escopo: **44 tabelas/57 linhas**, com 11/11 triggers, 0 violações de FK e checksum de ida/volta igual.
- SHA-256 de `data.sql`: `8b88b51f277fcf1bd491e6c04a16ce3a5ba845669d474e4580bb4920ebbf20bb`.
- Casos negativos: **6** cenários executados pelo ferramental de backup; testes focados de script **6/6**.
- Resumo: `/tmp/opencode/personal-os-drill-nBHcuv/drill-summary.json`.
- Mudanças no ferramental (código/testes, sem migration reescrita): validação **fail-closed** de allowlist,
  contagens, checksum de schema, migrações e pré-checagem das tabelas excluídas; casos negativos incorporados
  ao drill.
- `PRAGMA integrity_check` não é autorizado pelo D1 local; o fallback `quick_check` é registrado
  **explicitamente** no manifesto/relatório, sem tratar a substituição como equivalência silenciosa.
- Limites: nenhum backup remoto, restore remoto, migração remota, segredo, DNS, billing, promoção/rollback ou
  dado real na Entrega 20. A verificação remota foi somente leitura (metadados, `d1_migrations`,
  `sqlite_master`; `GET`/`HEAD`; `Set-Cookie` redigido). Custo recorrente **R$ 0** no plano Free.
- Os registros anteriores (Entregas 6, 13, 15, 16, 17, 18 e 19) permanecem válidos como evidência histórica;
  o drill desta entrega não os substitui.

---

## 12. Drill da Entrega 21 (migração `0010`)

- Ambiente: `/tmp/opencode/personal-os-drill-dsddvq` (isolado, descartável). Origem do backup tratada como
  **somente leitura**; nenhum dado real exportado, apagado ou restaurado.
- Escopo: migrations `0000`–`0010` em banco vazio e upgrades sequenciais com dados/ seeds idempotentes,
  **44 tabelas/57 linhas**, 11/11 triggers, 0 violações de FK e checksum de ida/volta igual.
- SHA-256 de `data.sql`: `7317b0b3fa88ee5c60eb9a7f506c2442a2b3e36d19a3ce9757bcb6977079d7a9`.
- Casos negativos: **6** (checksum de `data.sql`, checksum de `schema.sql`, drift de tabelas, tabela desconhecida,
  divergência de migrations sem autorização e linha em tabela excluída no destino).
- `PRAGMA integrity_check` continua não autorizado pelo D1 local; o fallback `quick_check` aparece explicitamente
  em `integrityCheckStrategy`/`integrityCheckNote` do resumo, sem equivalência silenciosa.
- Evidências: `/tmp/opencode/personal-os-drill-dsddvq/drill-summary.json`, `restore-verification.json`,
  `restore-verification-allow-mismatch.json` e `backup/manifest.json`.
- **Compatibilidade:** `0010_index_alignment.sql` usa `CREATE INDEX IF NOT EXISTS` para funcionar em bancos onde
  `idx_audit_request_entity` já existe desde `0003`. Ainda assim, backups anteriores à Entrega 18 exigem versão
  anterior do script por causa da allowlist de 44 tabelas. Nenhuma migração remota, deploy, dado real, segredo,
  DNS ou billing foi executado; custo recorrente **R$ 0** no plano Free.

---

## 13. Drill da Entrega 22 (verificação local final)

- Ambiente: isolado e descartável; origem tratada como **somente leitura**. Nenhum backup remoto, restore remoto,
  migração remota, dado real, segredo, DNS ou billing foi executado.
- Escopo: migrations `0000`–`0010`, allowlist de **44 tabelas**, 11/11 triggers, verificação de FKs, checksum de
  `data.sql`/`schema.sql` e casos negativos do ferramental.
- Resultado: 44 tabelas/57 linhas exportadas e restauradas, 11/11 triggers, 0 violações de FK, nenhuma tabela
  sensível restaurada, checksum de ida/volta igual e 6 casos negativos. SHA-256 de `data.sql`:
  `1508c417b5e445640360e8d9e3bd491d397793aa1f3c7d8912c31efb22d5c2fd`.
- Evidências: `/tmp/opencode/personal-os-drill-oWi62l/drill-summary.json`, `restore-verification.json`,
  `restore-verification-allow-mismatch.json` e `backup/manifest.json`. Detalhes em
  [`RELEASE_READINESS.md`](RELEASE_READINESS.md) §6.
- A simulação complementar `0003 → 0010` com interrupção entre `0005` e `0006` está em
  [`PRODUCTION_MIGRATION_PLAN.md`](PRODUCTION_MIGRATION_PLAN.md) §5; ela cobre a janela de migração, não substitui
  o drill de ponta a ponta.
- `PRAGMA integrity_check` continua não autorizado pelo D1 local; o fallback `quick_check` segue registrado
  explicitamente, sem equivalência silenciosa.

---

## 14. Drill da Entrega 23 (verificação local final)

- Ambiente: isolado e descartável; origem tratada como **somente leitura**. Nenhum backup remoto, restore remoto,
  migração remota, dado real, segredo, DNS ou billing foi executado.
- Escopo: migrations `0000`–`0011`, allowlist de **44 tabelas**, **13/13 triggers**, verificação de FKs, checksum de
  `data.sql`/`schema.sql` e casos negativos do ferramental.
- Resultado: 44 tabelas/57 linhas exportadas e restauradas, 13/13 triggers, 0 violações de FK, nenhuma tabela
  sensível restaurada, checksum de ida/volta igual e 6 casos negativos. SHA-256 de `data.sql`:
  `68218a9221e01e7e3b8d6dfd0a6424e82d3e037a15820972bacc730f59237b8b`.
- Evidências: `/tmp/opencode/personal-os-drill-FUJIii/drill-summary.json`, `restore-verification.json`,
  `restore-verification-allow-mismatch.json` e `backup/manifest.json`. Detalhes em
  [`RELEASE_READINESS.md`](RELEASE_READINESS.md) §6.
