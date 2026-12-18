# Governança de dados — Entrega 22

- **Status:** dossier local de evidências; **nenhuma política aqui é aprovada ou executada**.
- **Data:** 2026-11-23.
- **Método:** código, schema, migrações, scripts e testes como evidência primária; documentação das Entregas 20/21
  como baseline histórico. Nenhuma consulta remota, deleção, purge, exportação remota, restore remoto ou mudança de
  retenção foi executada.
- **Decisões relacionadas:** D-13, a política de `operation_results` e ADR-0007 permanecem pendentes; ver
  [`DELIVERY_22_DECISION_DOSSIER.md`](../decisions/DELIVERY_22_DECISION_DOSSIER.md) §§5 e 7.
- **Referência normativa:** [`DATA_MODEL.md`](../DATA_MODEL.md) §9/§9.1 descreve o estado desejado e as opções;
  este documento registra o que **realmente existe** no código e as divergências.

## 1. Classes de dados e ciclo de vida real

| Classe | Tabelas / origem | Estado implementado | Documentação/target | Classificação de privacidade |
| --- | --- | --- | --- | --- |
| Entidades de domínio | Metas, projetos, tarefas, estudos, planejamento, vida, decisão, inteligência, `seed` | Append/update versionado com `source_id`, `origin_kind`, `confidence`, `algorithm_version` quando aplicável; histórico preservado por `superseded_by`/`corrects_id` | Indefinida até exclusão; soft delete planejado | Pessoal por padrão; finanças/saúde/leitura são sensíveis |
| Fatos e observações | `metric_observations`, `study_sessions`, `events`, tabelas `/life/*` | Registros mantidos; correção cria nova versão; dedupe/importação não apaga o antigo | Histórico preservado | Pessoal/sensível conforme domínio |
| Derivações | Dashboards, revisões, cenários, priorizações, alertas e análises | Calculadas sob demanda; `algorithm_version` nos cálculos; não há `metric_daily`, `aggregation_queue`, cron ou `job_runs` | ADR-0008 pendente; nada foi materializado | Dados derivados pessoais; podem revelar comportamento |
| Auditoria | `audit_log` | Append-only por triggers; mutação + auditoria no mesmo `db.batch()`; índices por entidade/request/criado | `DATA_MODEL` diz 12 meses e purge mensal, **não implementado**; D-13 pendente | Pode conter texto livre e metadados pessoais |
| Idempotência operacional | `idempotency_keys` | Espelho com `expires_at` de 24 h; outros influxos (auth guards) também escrevem nela | Limpeza comum permitida, mas **nenhum job existe** | Identificável por sujeito/tempo; não faz parte do backup lógico |
| Reserva de chave | `idempotency_key_reservations` | `INSERT ... ON CONFLICT DO NOTHING`; UPDATE/DELETE bloqueados; sem `no_replace` | Indefinida na Entrega 5; política própria a decidir | Chave canônica + hash; não é segredo, mas é identificável |
| Resultado de operação | `operation_results` | Corpo integral do envelope (≤ 32.768 bytes) gravado no mesmo lote; UPDATE/DELETE bloqueados; sem `no_replace`; replay lê esta tabela | Indefinida; quatro alternativas em §9.1; nenhuma escolhida | Sensível por padrão; ver §4 |
| Segurança/sessão | `sessions`, `auth_challenges`, `recovery_codes`, `recovery_tokens`, `rate_limits` | Criadas e consumidas pelo fluxo de auth; `rate_limits` com hash de IP; fora do backup lógico | Expiração documentada; `cleanupExpiredRateLimits` existe, mas não é chamado | Secreto/operacional; nunca em logs ou exports |
| Logs de aplicação | console estruturado, Workers Logs | `api_request`, `auth_failure`, `dependency_unavailable`, `unhandled_error`; sem query, corpo, cookies, IP bruto ou UA | 3 dias no free; ver [`OBSERVABILITY.md`](OBSERVABILITY.md) | Não usar como auditoria |
| Backups lógicos | `scripts/backup-d1.mjs`, `scripts/restore-d1.mjs` | Allowlist de **45 tabelas** de backup (52 entradas totais cobertas); exclui sessões, tokens, challenges, recovery, `rate_limits` e `idempotency_keys`; inclui auditoria, reservas, resultados e decisões de adaptação | `DATA_MODEL` §10 descreve export JSON de 43 tabelas de domínio/config; não menciona o escopo separado do backup D1 | Backup completo deve ser tratado como sensível |

> **Não há expiração, purge ou exclusão automática implementada.** `AUDIT_ACTIONS` contém `purge`, mas nenhum
> produtor em produção grava essa ação. Não foi adicionado cron, fila ou job de limpeza. A política de 12 meses de
> `audit_log` e a limpeza de `idempotency_keys` permanecem texto normativo/target, não comportamento do sistema.

## 2. `audit_log`

### 2.1 O que existe

- Definição em [`operations.ts`](../../packages/db/src/schema/operations.ts) e DDL em
  [`0000_init.sql`](../../apps/api/migrations/0000_init.sql); colunas de ação/ator com `CHECK`, `before_json`/
  `after_json` com `json_valid`, `ip_hash` nulo ou hash de 64 caracteres. Chave primária é inteira autoincremental
  (tabela técnica de auditoria, não entidade de domínio exportável).
- Índices por entidade, `created_at` e `request_id`; [`0010_index_alignment.sql`](../../apps/api/migrations/0010_index_alignment.sql)
  alinha `idx_audit_request_entity` ao schema Drizzle.
- [`0001_audit_append_only.sql`](../../apps/api/migrations/0001_audit_append_only.sql) bloqueia `UPDATE` e
  `DELETE`. [`0002_audit_no_replace.sql`](../../apps/api/migrations/0002_audit_no_replace.sql) bloqueia
  `INSERT OR REPLACE` no D1, comportamento que o comentário de `0001` assume mas não garantiu.
- `auditStatement` em [`auth.ts`](../../packages/db/src/repositories/auth.ts) grava allowlist de campos e só
  grava quando `changes() = 1`. Chamadas em goals, projects, tasks, studies, planning, life, decision,
  intelligence e no wrapper de auth; a mutação e a auditoria compartilham o mesmo `db.batch()`.
- Leitores: histórico por entidade em goals/projects, timeline de execução e timeline de inteligência. Esses
  leitores interpretam `after_json`; nem todos os snapshots possuem título, então o fallback genérico é esperado.

### 2.2 O que está documentado mas não é verdade no código atual

- [`DATA_MODEL.md`](../DATA_MODEL.md) §9 diz “purge mensal” e [`SECURITY.md`](../SECURITY.md) repete a
  ressalva de que nada foi implementado; a segunda afirmação é a correta para a Entrega 22.
- [`SECURITY.md`](../SECURITY.md) §13.6 e [`ADR-0016`](../decisions/0016-objetivos-e-estrategia-de-vida.md)
  afirmam que texto livre fica fora dos snapshots. Na prática:
  - planejamento passa `dto.description` e `{ name: ... }` para o helper genérico de auditoria;
  - estudos gravam `topic` em sessões e `title` em cursos/objetivos.
  Isso não viola a regra de nunca logar texto — logs e auditoria são canais distintos — mas **contradiz a
  documentação de allowlist** e aumenta a superfície de PII no backup.
- A tabela `rate_limits` contém hash de IP; a correlação com `audit_log` deve usar `request_id`, nunca revelar a
  chave bruta em relatórios ([`admin-recovery.md`](admin-recovery.md)).

## 3. Idempotência e replay

Fluxo implementado em [`idempotency.ts`](../../apps/api/src/modules/operations/idempotency.ts) e nos
repositórios de studies/auth:

1. Chave canônica `v1|subject|METHOD|path|clientKey`, validada como NFC, 1–200 bytes, sem caracteres de controle.
2. `request_hash` é SHA-256 de `METHOD\npath\nrawQuery\nrawBody`; `requestId` não entra no hash.
3. A reserva, o `claim` do espelho operacional, a mutação, o `audit_log`, o `operation_results` e a conclusão do
   espelho são gravados em um **único** `db.batch()` (Entrega 23); replay e validação ocorrem antes do lote.
4. Falha em qualquer statement do lote desfaz a reserva e permite repetir a mesma chave com segurança.
5. Replay exige mesma chave e mesmo hash; retorna o corpo original byte a byte e o cabeçalho
   `Idempotent-Replayed: true`. Hash diferente retorna `409 CONFLICT`.
6. O espelho `idempotency_keys` tem TTL de 24 h, mas **TTL não é política de retenção**: depois da limpeza, o replay
   continua disponível via `operation_results`.
7. Limites: corpo de requisição até 16 KiB; resultado integral até 32.768 bytes; espelho operacional usa versão
   reduzida (`bodyOmitted`), mas o motor não a consome para o replay.

### 3.1 Riscos observados

| Risco | Evidência | Impacto | Status |
| --- | --- | --- | --- |
| Reserva órfã pode prender uma chave | versões anteriores à Entrega 23 confirmavam a reserva fora do lote; sem `operation_results`, o retry vê `operationId` alheio e retorna `409` perpétuo | A chave antiga continua presa; gerar nova chave é a saída segura | Investigado na Entrega 24; recuperação automática **rejeitada** por não distinguir operação em voo (§3.2) |
| `idempotency_keys` é usado como sentinela de unicidade em auth | `guardStatement`/`sessionLimit*Statement` em `auth.ts` | Não é replay; limpeza automática precisaria distinguir sentenças | Nenhum job existe; risco teórico até decisão |
| Append-only incompleto em reservas/resultados | `0003` bloqueia UPDATE/DELETE, mas não `INSERT OR REPLACE` como `0002` faz para auditoria | Substituição poderia quebrar integridade do replay | Documentado; não explorado em produção |
| Ausência de `CF-Connecting-IP` | `trustedClientIp` retorna `null`, o contexto converte para `''`, e rotas usam `?? null`; CHECK exige NULL ou 64 chars | Mutação auditada pode falhar com erro de constraint quando o header não existe | Não coberto por teste; requer correção em PR separado |
| `findIdempotencyState`, `listProjectAuditRows`, `assertOriginalSize`/`ENVELOPE_MAX_BYTES` e `bodyOmitted` | reportados no inventário, sem chamada efetiva | Código morto confunde revisão de segurança | Não removido nesta entrega |

### 3.2 Reservas órfãs: diagnóstico e procedimento manual (Entrega 24)

**Origem.** Antes da Entrega 23, `idempotency_key_reservations` podia ser confirmada antes do lote que gravava a
mutação e `operation_results`. Se esse lote falhava, restava uma reserva sem resultado. Desde a Entrega 23, reserva e
resultado são atômicos; **nenhuma reserva órfã nova deve ser criada**. Reservas antigas podem existir em instalações
atualizadas.

**Estados possíveis de uma chave canônica:**

| Reserva | `operation_results` | Interpretação | Comportamento atual |
| --- | --- | --- | --- |
| ausente | ausente | chave nova | executa e grava tudo no mesmo lote |
| presente | presente, mesmo `request_hash` | operação concluída | replay byte a byte, `Idempotent-Replayed: true` |
| presente | presente, hash diferente | reutilização indevida | `409 CONFLICT`, resultado original preservado |
| presente | ausente | órfã legada **ou** operação em voo | `409 CONFLICT` com "em andamento" |

**Por que não há recuperação automática.** O modelo não persiste um estado que distinga "lote abortado" de "operação
em andamento". A ausência do espelho `idempotency_keys` não é prova: ele tem TTL de 24 h e é apenas operacional. A
idade da reserva também não é prova — um Worker suspenso, uma requisição lenta ou um cliente com retry longo podem
deixar uma operação legítima sem resultado por qualquer intervalo. Apagar a reserva permitiria uma segunda mutação
com a mesma chave; reaproveitar o `operation_id` exigiria inventar um `operation_results` que nunca existiu; e os
triggers bloqueiam `UPDATE`, `DELETE` e `INSERT OR REPLACE` em reservas e resultados. Portanto **a recuperação
automática foi investigada e não foi implementada**, e nenhuma limpeza foi executada.

**Procedimento manual seguro** (somente com autorização explícita da pessoa responsável; não executado nesta entrega):

1. Pré-condições: backup lógico recente e verificado, nenhuma requisição em voo conhecida para a chave e autorização
   registrada para a intervenção. Não use idade como critério de decisão.
2. Reconstrua a chave canônica (`v1|subject|METHOD|path|clientKey`) e o `request_hash`
   (`SHA-256(METHOD\npath\nquery\nrawBody)`). Consultas somente leitura:

   ```sql
   SELECT key, operation_id, request_hash, created_at
     FROM idempotency_key_reservations WHERE key = ?;
   SELECT key, operation_id, request_hash, status_code, created_at
     FROM operation_results WHERE key = ? OR operation_id = ?;
   SELECT id, entity_type, entity_id, action, request_id, created_at
     FROM audit_log WHERE request_id = ? ORDER BY id;
   ```

3. Procurar efeitos de domínio com o `operation_id` da reserva em `created_operation_id`,
   `updated_operation_id` e `delete_operation_id` das tabelas de domínio, e conferir os `entity_id` da auditoria.
4. Decisão:
   - se existir `operation_results` com o mesmo hash, **não intervenha**: use o replay;
   - se existirem efeitos ou auditoria daquele `operation_id`/`request_id`, **não repita** a mutação — o resultado
     precisa ser reconciliado com decisão humana, nunca recriado automaticamente;
   - se não houver efeito nem resultado, a saída segura é o cliente gerar uma **nova** `Idempotency-Key` e repetir a
     operação, preservando a reserva antiga como histórico;
   - remover a reserva exigiria autorização explícita, janela operacional controlada e mudança de DDL (a trigger
     append-only bloqueia `DELETE`/`REPLACE`). Esta entrega não executa nem recomenda essa remoção por padrão.
5. Consequências registradas: nenhum `operation_results`, `audit_log` ou dado de domínio é apagado; a chave antiga
   permanece em `409`; o replay de chaves concluídas continua byte a byte; nenhum cron, job ou purge é criado.

**Evidência local:** [`idempotency-integrity.test.ts`](../../apps/api/test/operations/idempotency-integrity.test.ts)
cobre falha de lote sem resíduo, hash divergente, atomicidade e rejeição de reserva legada — inclusive com
`created_at` antigo, provando que a idade não altera a decisão.

## 4. `operation_results`: classes, alternativas e recomendação

Corpo integral, imutável por trigger, incluso no backup lógico. Classes já produzidas:

| Classe | Exemplo | Risco |
| --- | --- | --- |
| Mutação de entidade | DTOs de objetivos, planejamento, vida etc. | Títulos, descrições, notas, finanças ou saúde no envelope devolvido |
| Resultado derivado | cenários, revisões, priorizações, análises | Padrões de comportamento/inferências a partir de dados sensíveis |
| Confirmação operacional | estado/versão e ID da operação | Pequeno, mas identificável por sujeito e tempo |

Alternativas — **nenhuma escolhida, nenhuma implementada**:

| Alternativa | Benefício | Custo / quebra | Recomendação técnica |
| --- | --- | --- | --- |
| **A. Manter corpo integral** | Replay byte a byte e detecção de conflito intactos; zero mudança de contrato | Crescimento ilimitado de PII no banco e no backup | Manter **até decisão humana**, sem expiração automática |
| **B. Manter só `request_hash` após janela** | Reduz exposição e espaço | Quebra replay exato; exige contrato novo e aviso ao cliente | Não adotar sem consentimento/versão de contrato |
| **C. Retenção por classe** | Janelas curtas para derivados, longas para mutações | Exige classificação confiável no gravador e aprovação de produto/segurança | Melhor opção **se** houver decisão de reduzir retenção |
| **D. Exportar antes de expirar** | Preserva portabilidade com janela curta no banco | Exige job auditado, export verificado e autorização explícita; nunca habilitar por padrão | Somente após política aprovada; não confundir com backup rotineiro |

## 5. Backup, exportação e restauração

- `scripts/lib/d1-ops.mjs` define allowlist de **45 tabelas** de backup para backup lógico D1: domínio, auditoria, reservas,
  resultados e decisões de adaptação. São excluídas `auth_challenges`, `idempotency_keys`, `rate_limits`,
  `recovery_codes`, `recovery_tokens` e `sessions`.
- [`backup-d1.mjs`](../../scripts/backup-d1.mjs) produz manifesto com checksum/schema/migrações/pré-checagem das
  tabelas excluídas; [`restore-d1.mjs`](../../scripts/restore-d1.mjs) valida checksum, allowlist exata, destino
  vazio (incluindo tabelas excluídas), FKs/integridade, triggers esperados, migrações/fingerprint, executa `data.sql`
  e confirma checksum de ida/volta, contagens, trigger count, ausência de tabelas excluídas e estabilidade do schema.
- O export JSON do usuário cobre **43 tabelas** de domínio/configuração e não inclui auditoria, idempotência,
  sessões, tokens, challenges ou rate limits. Portanto **backup lógico ≠ export do usuário**: o primeiro contém
  histórico operacional sensível e deve ser tratado como tal.
- Esperam-se 13 triggers no backup a partir da Entrega 23: 3 de `audit_log` (UPDATE, DELETE, REPLACE), 3 de reservas
  (UPDATE/DELETE/REPLACE), 3 de resultados (UPDATE/DELETE/REPLACE), 1 de limite de sessões ativas e 3 de
  imutabilidade/histórico de observações e sessões de estudo. Antes da `0011` eram 11, sem guardas REPLACE para
  reservas/resultados.
- Nenhum backup, restore ou export remoto foi executado nesta entrega; o drill local da Entrega 21 e a simulação
  local da Entrega 22 permanecem como evidência histórica/sintética.

## 6. Registro de divergências a corrigir em documentação

| # | Divergência | Ação documental recomendada | Status |
| --- | --- | --- | --- |
| 1 | `DATA_MODEL` §9 afirma purge mensal e 12 meses como se fosse retenção ativa | Marcar claramente como **target não implementado**; D-13 pendente | Corrigido nesta entrega com cross-reference em §9 |
| 2 | `DATA_MODEL` §10 não distingue backup D1 (44 tabelas) de export JSON (43 tabelas) | Adicionar nota de escopo; ver §5 acima | Corrigido nesta entrega com cross-reference em §10 |
| 3 | `SECURITY` §6.5 diz “contagem de linhas D1” nos logs | Substituir por “sem contagem de linhas D1”; `durationMs` é wall-clock | Corrigido nesta entrega |
| 4 | Allowlist citada como 22/31 tabelas em `SECURITY` §§13.5/13.6 é histórica | Manter como histórico, com nota de que a atual é 44 | Corrigido nesta entrega com nota geral |
| 5 | Texto livre em auditoria contradiz `SECURITY` §13.6 e ADR-0016 | Decidir se a allowlist muda ou se o código deixa de gravar `description`/`name`/`topic`/`title`; **não alterado** | Pendente; registrado em §2.2 e §3.1 |

## 7. Evidência de testes

- Replay byte-for-byte, `409` em hash divergente, concorrência, replay após limpeza do espelho, rejeição de
  `DELETE` em resultado e ausência de mutação/auditoria em falha de FK:
  [`studies.test.ts`](../../apps/api/test/studies/studies.test.ts).
- Proteção UPDATE/DELETE de reservas/resultados e schema/índices: [`core-schema.test.ts`](../../apps/api/test/db/core-schema.test.ts).
- `audit_log` UPDATE/DELETE/`INSERT OR REPLACE` e semântica condicional do lote: [`integrity.test.ts`](../../apps/api/test/db/integrity.test.ts).
- Checks de PK/enum/IP hash: [`crud.test.ts`](../../apps/api/test/db/crud.test.ts).
- Chave canônica, validação, limite de tamanho e espelho: [`studies.test.ts`](../../packages/domain/test/studies.test.ts).
- Allowlist/fingerprint/diff de migração: [`d1-ops.test.mjs`](../../scripts/test/d1-ops.test.mjs).
- Cabeçalho `Idempotent-Replayed` nas suítes de goals, projects, tasks, life, planning, decision, intelligence e
  studies.
- [`local-probes.test.ts`](../../apps/api/test/release/local-probes.test.ts) cobre a interrupção `0003 → 0010` com
  preservação de reserva/resultado/auditoria e rejeição de `DELETE` em `operation_results`.

## 8. Pendências humanas

1. **D-13:** aprovar, rejeitar ou alterar a retenção de 12 meses; escolher purge completo, retenção por classe ou
   redaction; autorizar explicitamente qualquer exclusão futura.
2. **`operation_results`:** escolher A, B, C ou D; qualquer mudança exige contrato/export/migração testados.
3. **Auditoria com texto livre:** decidir se a documentação muda para refletir o código ou se os snapshots passam a
   excluir `description`, `name`, `topic` e `title`.
4. **Reservas/resultados:** decidir se recebem guarda `INSERT OR REPLACE` equivalente à de `audit_log`.
5. **Ausência de `CF-Connecting-IP` e chaves órfãs:** autorizar correções e testes de regressão em PR separado.

Nenhuma dessas pendências foi resolvida por consequência nesta entrega. Não há purge implementado, nenhuma política
de retenção foi alterada e nenhum dado foi apagado.
