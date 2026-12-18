# Contratos da API — Personal OS

- **Versão:** v1 (Fase 0)
- **Base:** `/api/v1`
- **Formato:** JSON UTF-8
- **Autenticação:** cookie de sessão `__Host-pos_session`
- **Status:** Proposta para aprovação; seção de autenticação (§2) implementada na Entrega 3, Estudos (§4.2) e idempotência recuperável (§1.5) implementadas na Entrega 5 da Tarefa 1.2; extensão de contratos/metas/dashboard da Entrega 12 documentada em [ADR-0015](decisions/0015-delivery-12-nucleo-e-estudos.md), aguardando revisão; Objetivos e Estratégia de Vida (§3.2) implementados localmente na Entrega 13, documentados em [ADR-0016](decisions/0016-objetivos-e-estrategia-de-vida.md), sem deploy; Execução (§3.4.1) na Entrega 14 e Inteligência/Revisão (§3.4.2) na Entrega 15, documentadas em [ADR-0017](decisions/0017-camada-de-execucao.md) e [ADR-0018](decisions/0018-inteligencia-e-revisao-semanal.md), ambas somente locais; Planejamento (Entrega 16, ADR-0019), Dados pessoais (§3.4.4, Entrega 17, ADR-0020), Decisão/Painel de vida (§3.4.5, Entrega 18, ADR-0021) e Adaptação pessoal (§3.4.7, Entrega 27, ADR-0022) também permanecem somente locais

A API é a **única porta de acesso aos dados**. O frontend não acessa D1, R2 ou serviços externos diretamente. Contratos são definidos com Zod em `packages/shared` e reutilizados no cliente e no servidor.

---

## 1. Convenções gerais

### 1.1 Formato de resposta

Sucesso, recurso único:

```json
{
  "data": { "id": "01934f...", "title": "Correr 5 km" },
  "meta": { "requestId": "req_01J..." }
}
```

Sucesso, lista:

```json
{
  "data": [ { "id": "01934f...", "title": "Correr 5 km" } ],
  "meta": {
    "requestId": "req_01J...",
    "nextCursor": "eyJkdWVfYXQiOiJ...",
    "hasMore": true
  }
}
```

Erro:

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Dados inválidos.",
    "details": [
      { "path": "dueAt", "message": "Data inválida." }
    ],
    "requestId": "req_01J..."
  }
}
```

- `data` é sempre objeto ou array; nunca `null` em sucesso.
- `meta.requestId` ecoa `X-Request-Id`.
- Erros nunca incluem stack trace, SQL ou nomes de tabelas.

### 1.2 Códigos de erro estáveis

| HTTP | `code` | Uso |
| --- | --- | --- |
| 400 | `VALIDATION_ERROR` | Corpo/params inválidos |
| 401 | `UNAUTHENTICATED` | Sem sessão válida |
| 403 | `FORBIDDEN` | CSRF/origem inválida, sessão sem permissão |
| 404 | `NOT_FOUND` | Recurso inexistente ou soft-deleted |
| 405 | `METHOD_NOT_ALLOWED` | Verbo não suportado |
| 409 | `CONFLICT` | `version` desatualizada, unicidade, estado inválido |
| 410 | `GONE` | Recurso removido definitivamente |
| 413 | `PAYLOAD_TOO_LARGE` | Corpo acima do limite |
| 422 | `BUSINESS_RULE_VIOLATION` | Regra de domínio (ex.: transferência inválida) |
| 429 | `RATE_LIMITED` | Limite de requisições |
| 500 | `INTERNAL_ERROR` | Falha inesperada |
| 503 | `DEPENDENCY_UNAVAILABLE` | D1/IA indisponível |

### 1.3 Paginação

- Query: `?limit=50&cursor=<opaco>`.
- `limit` padrão 50, máximo 200.
- Cursor é base64url de `[sortValue, id]`, opaco para o cliente; inválido → `VALIDATION_ERROR`.
- Ordenação padrão: `createdAt DESC, id DESC`; endpoints podem declarar outra.
- Sem `OFFSET`.

### 1.4 Filtros e datas

- Datas de calendário: `YYYY-MM-DD` (`from`, `to`, `date`).
- Instantes: ISO-8601 UTC (`occurredAt`, `dueBefore`).
- `from`/`to` são inclusivos, interpretados no fuso do usuário, e `from <= to`; ordem invertida retorna `400 VALIDATION_ERROR`.
- Parâmetros desconhecidos são rejeitados (`VALIDATION_ERROR`) para evitar erros silenciosos.
- Desde a Entrega 12, `localDate` em `packages/shared` valida o calendário real (ex.: `2026-02-30` → `400 VALIDATION_ERROR`). Os schemas de query `listSessions`, `series`, `goals` e `dashboardStudies` usam `.strict()`; `listSessions`, `series` e `dashboardStudies` aceitam `courseId`, `series` aceita `granularity=week` e `goals` aceita apenas `from`/`to` (metas são por área, não por curso). A Entrega 13 acrescenta `goalListQuerySchema` (`area`, `status`, `sort`, `q`, `cursor`, `limit`, `includeArchived`) e `goalDashboardQuerySchema` (`from`, `to`), ambos `.strict()`.

### 1.5 Idempotência (implementada na Entrega 5)

- `POST` de criação aceita `Idempotency-Key` (1–200 bytes UTF-8, sem caracteres de controle); ausência → `400 VALIDATION_ERROR`.
- A chave canônica é `v1|subject|method|path|clientKey`, com codificação injetiva. O `subject` é o usuário autenticado; `path` não contém query. A query entra apenas no hash da requisição (método + caminho + query + corpo), nunca na identidade da chave.
- Mesma chave + mesmo conteúdo → retorna a resposta original (status e corpo byte a byte) com header `Idempotent-Replayed: true`.
- Mesma chave + conteúdo diferente → `409 CONFLICT`.
- A reserva permanente da identidade é gravada **antes** da mutação e sobrevive à limpeza da linha operacional (`idempotency_keys`, TTL 24 h). O resultado canônico fica em `operation_results` (append-only) e é a fonte do replay.
- Concorrência: o `claim` na tabela operacional é um guard de PK no mesmo `db.batch()`; apenas uma mutação vence e os demais recuperam o resultado original.
- Validações de negócio que consultam o banco (desde a Entrega 12, o título único da meta; desde a Entrega 13, o título único por área em `goals`) rodam **depois** da resolução de replay: um replay válido devolve `201` original mesmo que o estado atual já torne a criação inválida. Uma criação nova com título repetido retorna `409`.
- Mutação + `audit_log` + resultado são gravados no mesmo `db.batch()`.
- Limites: corpo original 16.384 bytes; resultado gravado 32.768 bytes; espelho operacional 8.192 bytes; envelope 65.536 bytes. Resultado acima do limite aborta **antes** da mutação com `413`; apenas o espelho acima do limite usa `bodyOmitted`.
- Importações usam `dedupe_key` por linha, além do header.

### 1.6 Concorrência otimista

- Respostas de recurso incluem `version` no corpo. O header `ETag` não é enviado (ver §7); `If-Match` usa o valor numérico da versão.
- `PATCH`/`PUT`/`DELETE` aceitam `If-Match: "<version>"`; ausência = última versão (permitido, mas registrado). Em `DELETE /studies/sessions/:id`, a versão ausente é resolvida no servidor e o `UPDATE` usa `AND version = ?` como guard atômico. **Exceção da Entrega 13:** `PATCH /goals/:id`, transições de ciclo de vida, `/goals/:id/progress` e `PATCH /goals/:id/milestones/:milestoneId` exigem `If-Match` com a versão atual; ausência retorna `400 VALIDATION_ERROR` e versão divergente retorna `409 CONFLICT`.
- Versão divergente → `409 CONFLICT` com `details.currentVersion`.

### 1.7 Segurança de transporte

- HTTPS obrigatório; HSTS.
- Same-origin apenas; sem CORS por padrão. `Origin` é comparado com uma allowlist explícita (`ORIGIN`/`ALLOWED_ORIGINS`), nunca derivado de header confiável.
- Mutações (`POST`/`PUT`/`PATCH`/`DELETE`) exigem `Content-Type: application/json`, `Origin` da allowlist e header `X-CSRF-Token` válido; `GET`/`HEAD`/`OPTIONS` são isentos.
- Cookies: `__Host-pos_session` (HttpOnly, Secure, SameSite=Lax, Path=/, sem `Domain`, 90 dias), `pos_csrf` (não HttpOnly, Secure, SameSite=Lax) e `pos_vid` (opaco, Secure, SameSite=Lax; complementa o subject do CSRF pré-sessão).
- Limites excedidos retornam `429 RATE_LIMITED` com header `Retry-After` (segundos). Se o D1 não responder, rotas de auth falham fechado com `503 DEPENDENCY_UNAVAILABLE`.

### 1.8 Limites

- Corpo JSON: o middleware global limita **toda** mutação `POST/PUT/PATCH/DELETE` em `/api/v1/*` a 16.384 bytes (`413 PAYLOAD_TOO_LARGE`), incluindo `/projects/*`, `/tasks/*` e `/execution/*`. Importações em lotes e limites maiores permanecem proposta de fase posterior, não comportamento vigente.
- Strings: 1–10.000 caracteres conforme campo.
- `metadata_json`: 16 KB.
- Respostas de lista: máximo 200 itens.

---

## 2. Autenticação

Fluxo com passkeys (WebAuthn). Desafios têm ≥ 16 bytes, TTL de 10 minutos e uso único; `up` e `uv` são obrigatórios. Origens e RP ID vêm de configuração, nunca de header. Falhas de verificação WebAuthn retornam `401 UNAUTHENTICATED` (nunca 500); consumo duplo de challenge/código/token retorna `409 CONFLICT`.

### 2.0 Rotas

| Método | Rota | Autenticação | Descrição |
| --- | --- | --- | --- |
| GET | `/auth/csrf` | não | Emite token CSRF anônimo (vinculado ao `pos_vid`) para o pré-login |
| POST | `/auth/setup/options` | `X-Setup-Token` | Inicia bootstrap |
| POST | `/auth/setup/verify` | `X-Setup-Token` | Cria conta, passkey, sessão e códigos |
| POST | `/auth/login/options` | não | Inicia login |
| POST | `/auth/login/verify` | não | Verifica passkey e cria sessão |
| POST | `/auth/logout` | sessão | Revoga a sessão atual |
| POST | `/auth/logout-all` | sessão | Revoga todas as sessões |
| POST | `/auth/recovery/verify` | não | Consome código e emite `recoveryToken` |
| POST | `/auth/recovery/register/options` | `recoveryToken` | Inicia cadastro de nova passkey |
| POST | `/auth/recovery/register/verify` | `recoveryToken` | Cadastra nova passkey e encerra recuperação |
| GET | `/auth/me` | sessão | Usuário e contagens |
| GET | `/auth/sessions` | sessão | Lista de sessões |
| DELETE | `/auth/sessions/:id` | sessão | Revoga sessão específica |

`GET /auth/csrf` responde `{ csrfToken, posVid }` e atualiza o cookie `pos_csrf`. Após setup/login/logout o subject do token muda (`session:<hash>` ↔ `anon:<vid>`); o cliente deve chamar `GET /auth/csrf` novamente antes da próxima mutação. O token fica apenas em memória no frontend — nunca em `localStorage`/`sessionStorage`.

### 2.1 Primeiro acesso (bootstrap)

`POST /auth/setup/options`

- Requer header `X-Setup-Token` igual ao segredo `SETUP_TOKEN` configurado no Worker (comparação em tempo constante).
- Só funciona se `users.setup_completed_at IS NULL`.
- Corpo `{}` (estrito); retorna `{ challengeId, options }` com `PublicKeyCredentialCreationOptions`.

`POST /auth/setup/verify`

```json
{
  "challengeId": "uuid",
  "credential": { "id": "...", "rawId": "...", "response": { "...": "..." }, "type": "public-key" },
  "displayName": "Matheus",
  "timezone": "America/Sao_Paulo",
  "passkeyName": "Passkey do notebook"
}
```

- `passkeyName` é opcional (padrão `Passkey principal`).
- Cria usuário, passkey, sessão e 10 códigos de recuperação de 128 bits (retornados **uma única vez**, armazenados só como SHA-256).
- `201` + `Set-Cookie` de `__Host-pos_session` e `pos_csrf`.

### 2.2 Login

`POST /auth/login/options` com corpo `{}` → `{ challengeId, options }` com `allowCredentials` das passkeys cadastradas.

`POST /auth/login/verify` com `{ challengeId, credential }` → valida assinatura, origem, RP ID, UP/UV e contador; cria sessão (`200` + cookies). Contadores igual ou regressivo são tratados como anomalia auditada, preservando o último valor confiável.

`POST /auth/logout` → revoga a sessão atual, `200 { loggedOut: true }` e apaga o cookie de sessão.

`POST /auth/logout-all` → revoga todas as sessões, `200 { loggedOut: true }` e apaga o cookie de sessão.

### 2.3 Recuperação

`POST /auth/recovery/verify` com `{ code }`:

- Normaliza o código (trim/minúsculas, remove espaços e hífens), consome o hash, revoga todas as sessões e retorna `{ recoveryToken, expiresAt }` (10 min).
- **Não cria sessão**: a resposta não estabelece cookie de sessão.

`POST /auth/recovery/register/options` com `{ recoveryToken }` → `{ challengeId, options }`; `POST /auth/recovery/register/verify` com `{ recoveryToken, challengeId, credential, passkeyName? }` → `{ registered: true }`.

- O token é de uso único, vinculado a `user_id` e `purpose`; o mesmo vale para o challenge.
- Códigos restantes permanecem válidos; o usado é marcado.

### 2.4 Sessão

`GET /auth/me` → `{ user, counts: { passkeys, activeSessions } }`.

`GET /auth/sessions` → array de `{ id, createdAt, lastSeenAt, expiresAt, current, userAgent }`.

`DELETE /auth/sessions/:id` → `200 { revoked: true }`.

### 2.5 Rotação, expiração e limites

- Token de sessão: 32 bytes aleatórios; armazenado apenas como SHA-256.
- Expiração absoluta: 90 dias. Inatividade: 30 dias. Máximo de 10 sessões ativas; excedente revogado por LRU no mesmo batch.
- `last_seen_at` atualizado no máximo 1×/hora para reduzir escritas.
- Sessão validada no D1 em toda requisição protegida; logout/recuperação revogam imediatamente.
- Códigos de recuperação: 128 bits, hash SHA-256, uso único.

### 2.6 Rate limits de auth

| Operação | Limite | Janela |
| --- | --- | --- |
| `POST /auth/login/options` | 30 req | 15 min por IP |
| `POST /auth/login/verify` | 10 req + 5 falhas | 15 min por IP |
| `POST /auth/setup/*` | 10 req + 5 falhas | 15 min por IP |
| `POST /auth/recovery/verify` | 5 req | 5 min por IP |
| `POST /auth/recovery/register/*` | 10 req | 5 min por IP |
| Leituras autenticadas | 600 req | 1 min por usuário |
| Escritas autenticadas | 300 req | 1 min por usuário |

Excedeu → `429 RATE_LIMITED` com `Retry-After`. IP/UA são armazenados como hash com salt; `pos_vid` complementa o subject do CSRF no pré-login.

---

## 3. Recursos centrais

### 3.1 Áreas

| Método | Rota | Descrição |
| --- | --- | --- |
| GET | `/areas` | Lista áreas ativas (inclui inativas com `?includeInactive=true`) |
| POST | `/areas` | Cria área |
| GET | `/areas/:id` | Detalhe |
| PATCH | `/areas/:id` | Atualiza nome/cor/ícone/ordem |
| DELETE | `/areas/:id` | Soft delete se não houver vínculos; senão `409` |

```json
{
  "id": "01934f...",
  "key": "finance",
  "name": "Finanças",
  "description": null,
  "color": "emerald",
  "icon": "wallet",
  "sortOrder": 10,
  "isActive": true,
  "version": 1,
  "createdAt": "2026-11-20T12:00:00.000Z",
  "updatedAt": "2026-11-20T12:00:00.000Z"
}
```

### 3.2 Objetivos e Estratégia de Vida (Entrega 13, somente local)

Base: `/api/v1/goals`. Todas as rotas exigem sessão e origem/CSRF válidos. A resposta segue o envelope `{ data, meta }`; listas incluem `nextCursor`, `hasMore` e `truncated`.

| Método | Rota | Observações |
| --- | --- | --- |
| GET | `/goals/areas` | Áreas disponíveis (`id`, `key`, `name`) |
| GET | `/goals/dashboard` | `from`, `to` opcionais; resumo, prazos, atenção, por área, marcos e sinal de Estudos |
| GET | `/goals` | `area`, `status`, `sort=priority\|target\|progress\|updated`, `q`, `cursor`, `limit` ≤ 200, `includeArchived=true\|false` |
| POST | `/goals` | Cria com `Idempotency-Key`; `areaId` **ou** `areaKey` |
| GET | `/goals/:id` | Detalhe com marcos e histórico de auditoria |
| PATCH | `/goals/:id` | Exige `If-Match`; não aceita `status` (use transições) |
| POST | `/goals/:id/complete` | Exige `If-Match`; transição para `achieved` |
| POST | `/goals/:id/reopen` | Exige `If-Match`; transição para `active` |
| POST | `/goals/:id/archive` | Exige `If-Match`; mantém histórico e oculta da lista padrão |
| POST | `/goals/:id/progress` | Exige `If-Match`; corpo `{ "manualProgress": number }` |
| POST | `/goals/:id/milestones` | Cria marco com `Idempotency-Key` |
| PATCH | `/goals/:id/milestones/:milestoneId` | Exige `If-Match` com a versão do **marco** |

Criação:

```json
{
  "areaKey": "career",
  "parentGoalId": null,
  "title": "Melhorar condicionamento físico",
  "description": "Correr 10 km sem parar",
  "horizon": "medium",
  "status": "active",
  "priority": 2,
  "startDate": "2026-12-01",
  "targetDate": "2027-06-01",
  "successCriteria": "Correr 10 km em < 60 min",
  "progressMode": "manual",
  "manualProgress": null
}
```

`LifeGoalDto` expõe `status` (`draft|active|paused|achieved|cancelled`), `horizon` (`short|medium|long`), `priority` (1–5), `progress` (`percent` anulável, `basis`, `algorithmVersion`, `achieved`, `truncated`), `attention` (`score`, `level`, `reasons`, `algorithmVersion`), `studyLink` (minutos/sessões reais ou `linked: false`), `milestoneCount`, `pendingMilestoneCount`, `sourceId` e `version`. `null` em progresso significa **ausência de dados**, nunca zero.

`GoalDashboardData` contém `summary`, `progress`, `byArea`, `deadlines`, `attention`, `milestones`, `studies`, `algorithms` (`goalProgress`, `attention`, `studyMinutes`) e `truncated`. A priorização usa `GOAL_PRIORITIZATION_ALGORITHM = 'goal-attention-v1'` e o progresso de minutos permanece em `GOAL_PROGRESS_ALGORITHM = 'goal-minutes-progress-v1'`. Os motivos de atenção são determinísticos (`OVERDUE`, `DUE_TODAY`, `DUE_SOON`, `HIGH_PRIORITY`, `STALE`, `LOW_PROGRESS_NEAR_DEADLINE`, `PENDING_MILESTONES`); nenhum resultado é gravado como recomendação executável. `POST /studies/goals` continua criando metas na área de Estudos com `progress_mode='metrics'`; o módulo de Objetivos lê as mesmas observações de `study_minutes`, sem duplicar contagens.

### 3.3 Projetos (Entrega 14, somente local)

| Método | Rota | Descrição |
| --- | --- | --- |
| GET | `/projects` | `status`, `priority`, `goalId`, `search`, `cursor`, `limit` ≤ 200 |
| POST | `/projects` | Cria com `Idempotency-Key`; aceita `goalIds` e `milestones` iniciais |
| GET | `/projects/:id` | Detalhe com `milestones` e `milestoneProgress` |
| PATCH | `/projects/:id` | Exige `If-Match`; altera campos próprios |
| DELETE | `/projects/:id` | Exige `If-Match`; soft delete preservando histórico |
| PUT | `/projects/:id/goals` | Exige `If-Match`; substitui vínculos many-to-many |
| POST | `/projects/:id/milestones` | Exige `Idempotency-Key` e `If-Match` |
| PATCH | `/projects/:id/milestones/:milestoneId` | Exige `If-Match` |

`status` usa `planned|active|paused|completed|cancelled|archived`; `priority` usa `low|medium|high|critical` (TEXT). Esta é a forma canônica da Entrega 14 e substitui a proposta antiga `done`/prioridade inteira neste módulo; `goals` mantém seu contrato legado (prioridade 1–5). `ProjectSummaryDto` expõe `progress` (`percent` anulável, `basis`, `algorithmVersion`, contagens), `goalIds`, `version` e timestamps. `percent: null` com `basis: 'none'` significa **ausência de trabalho elegível**, nunca 0%. `status = 'completed'` resulta em 100% com `basis: 'status'`. `ProjectMilestoneDto` expõe `status` (`pending|in_progress|completed|cancelled`), `version` para `If-Match`/concorrência otimista e `completedAt`; marcos cancelados são excluídos do denominador de `milestoneProgress`. O vínculo com objetivos é somente por ID: nenhum dado do objetivo é duplicado no projeto. Listagem usa cursor `status:createdAt:id`, ordem `created_at DESC, id DESC` e `limit + 1`, sem `COUNT(*)`.

### 3.4 Tarefas (Entrega 14, somente local)

| Método | Rota | Descrição |
| --- | --- | --- |
| GET | `/tasks` | `projectId`, `goalId`, `milestoneId`, `status`, `priority`, `search`, `dueBefore`, `dueAfter`, `cursor`, `limit` ≤ 200 |
| POST | `/tasks` | Cria com `Idempotency-Key` e `dependencyIds` opcionais |
| GET | `/tasks/:id` | Detalhe com dependências e dependentes |
| PATCH | `/tasks/:id` | Exige `If-Match` |
| POST | `/tasks/:id/complete` | Exige `If-Match`; body `{ "version": n }`; conclusão idempotente pela chave |
| PUT | `/tasks/:id/dependencies` | Exige `If-Match`; substitui a lista de pré-requisitos |
| DELETE | `/tasks/:id` | Exige `If-Match`; soft delete |

`status` usa `todo|in_progress|blocked|completed|cancelled` e `priority`, `low|medium|high|critical`. O campo `blocked` é **bloqueio manual declarado**; o bloqueio por dependência é derivado e nunca sobrescreve o status. `TaskDto` expõe `overdue`, `dependencyState` (`none|ready|blocked`), `blockerIds`, `executable` e `reason`, todos calculados com `task-blocking-v1` e relógio/today injetados. `dueDate` é `local_date` (`YYYY-MM-DD`); `completedAt` é UTC ISO-8601 com ms. Dependências não aceitam self-loop, IDs inexistentes ou ciclos; pré-requisito cancelado ou concluído não bloqueia.

```json
{
  "id": "01934f...",
  "title": "Revisar orçamento de novembro",
  "status": "todo",
  "priority": "high",
  "projectId": null,
  "milestoneId": null,
  "goalId": null,
  "dueDate": "2026-11-25",
  "estimateMinutes": 45,
  "completedAt": null,
  "overdue": false,
  "dependencyState": "none",
  "blockerIds": [],
  "executable": true,
  "reason": "Sem dependências pendentes.",
  "version": 1
}
```

### 3.4.1 Execução (Entrega 14, somente local)

| Método | Rota | Descrição |
| --- | --- | --- |
| GET | `/execution/dashboard?date=YYYY-MM-DD&projectId=uuid` | Sinais, próxima ação, riscos, progresso e atividade |
| GET | `/execution/timeline?projectId=&from=&to=&cursor=&limit=` | Eventos de projeto, tarefa, conclusão e marco |

`GET /execution/dashboard` usa `date` padrão igual ao `local_date` da conta; não aceita fuso do servidor. Resposta:

```json
{
  "data": {
    "date": "2026-11-22",
    "timezone": "America/Sao_Paulo",
    "generatedAt": "2026-11-22T12:00:00.000Z",
    "signals": {
      "activeProjects": 2,
      "stalledProjects": 1,
      "overdueTasks": 3,
      "blockedTasks": 1,
      "executableTasks": 8,
      "completedTasksToday": 2,
      "dueToday": 1,
      "overdueMilestones": 0,
      "projectsWithoutTasks": 1
    },
    "nextAction": {
      "taskId": "01934f...",
      "taskTitle": "Revisar orçamento",
      "dueDate": "2026-11-21",
      "score": 95,
      "reasonCodes": ["OVERDUE", "HIGH_PRIORITY", "UNBLOCKED"],
      "explanation": "Próxima ação: tarefa atrasada, prioridade high e dependências liberadas.",
      "algorithmVersion": "next-action-v1"
    },
    "risks": [],
    "projects": [],
    "algorithms": {
      "progress": "project-progress-v1",
      "activity": "project-activity-v1",
      "blocking": "task-blocking-v1",
      "nextAction": "next-action-v1",
      "risk": "execution-risk-v1"
    },
    "truncated": false
  },
  "meta": { "requestId": "req_01J..." }
}
```

`nextAction` é nulo quando não há tarefa executável; `truncated: true` avisa que o teto de leitura foi atingido. O painel faz no máximo 3 consultas de serviço (projetos, tarefas com dependências, marcos), mais as 2 de contexto. Não gravamos progresso, risco ou próxima ação: são projeções determinísticas Calculadas sob demanda. Nenhuma recomendação é executada automaticamente e nenhum progresso de objetivo é inferido de tarefas sem Declaração explícita.

`GET /execution/timeline` usa cursor `event:id` e retorna `{ id, kind, occurredAt, projectId, entityId, title, detail, status }`. `from`/`to` são `local_date` inclusivos.

### 3.4.2 Inteligência e revisão semanal (Entrega 15, somente local)

| Método | Rota | Descrição |
| --- | --- | --- |
| GET | `/intelligence/dashboard?weeks=2..8` | Métricas, `series`, tendências, consistência, alertas, recomendações, projeções, cobertura e estado atual (padrão `weeks=4`) |
| GET | `/intelligence/timeline?area=&kind=&from=&to=&cursor=&limit=` | Eventos reais de `audit_log`, paginados por cursor `event:<auditId>` (padrão `limit=50`, máx. 200) |
| GET | `/intelligence/reviews?weekStart=YYYY-MM-DD` | Revisão calculada sob demanda para a semana local; inclui `saved` quando já existe |
| POST | `/intelligence/reviews` | Salva snapshot congelado + reflexões com `Idempotency-Key`; `201`, replay com `Idempotent-Replayed: true` |
| GET | `/intelligence/reviews/saved?cursor=&limit=` | Histórico paginado por cursor, sem `OFFSET` |
| GET | `/intelligence/reviews/saved/:id` | Recupera uma revisão salva com seu snapshot original |
| PATCH | `/intelligence/reviews/saved/:id` | Atualiza somente reflexões; exige `If-Match`/`version` e retorna `409` em divergência |

`weeks` fora de 2–8, campos desconhecidos, datas impossíveis, áreas/tipos de timeline fora da allowlist e cursors malformados retornam `400 VALIDATION_ERROR`. Todas as rotas exigem sessão e CSRF. `weekStart` é normalizado para a segunda-feira local; `timezone` IANA é obrigatório no `POST`, e a resposta usa `local_date` para `weekStart`/`weekEnd`. O envelope do dashboard é allowlist com 16 chaves, incluindo `series` (pontos semanais `{ date, value, sampleCount }`, com `value: null` para lacunas) e `algorithms` com as versões de `metric`, `trend`, `consistency`, `alert`, `recommendation`, `projection` e `coverage`.

Tendência com menos de 3 pontos observados retorna `status: "insufficient_data"`, `direction: "unknown"` e `changePercent: null`. Projeção com menos de 4 pontos retorna `projectedValue: null`, `confidence: null` e limitação explícita. `coverage.unconnectedAreas` lista áreas sem fonte; nenhum número é atribuído a elas. O DTO de timeline expõe `{ id, kind, area, occurredAt, entityId, title, detail, status, href }`, nunca `before_json`/`after_json`.

Exemplo de revisão calculada:

```json
{
  "data": {
    "status": "computed",
    "weekStart": "2026-11-16",
    "weekEnd": "2026-11-22",
    "timezone": "America/Sao_Paulo",
    "snapshot": {
      "schemaVersion": 1,
      "periods": {
        "current": { "from": "2026-11-16", "to": "2026-11-22" },
        "previous": { "from": "2026-11-09", "to": "2026-11-15" }
      },
      "sections": {
        "happened": [],
        "advanced": [],
        "behind": [],
        "attention": [],
        "next": []
      },
      "limitations": [],
      "algorithmVersion": "intel-weekly-review-v1"
    },
    "saved": null
  },
  "meta": { "requestId": "req_01J..." }
}
```

O `snapshot` completo inclui também `generatedAt`, `metrics`, `trends`, `alerts`, `recommendations` e `coverage`. `POST` aceita `reflections` opcionais (`worked`, `didntWork`, `learned`, `change`, `focus`; até 2.000 caracteres cada). `PATCH` aceita apenas `reflections` e `version`; o snapshot permanece idêntico ao do salvamento. Projeções e recomendações **não** têm rotas de persistência nem execução: são somente leitura e determinísticas.

Orçamento: dashboard = 5 consultas de domínio + 2 de contexto; revisão calculada = 6 + 2; nenhuma consulta extra para `COUNT(*)`, `series` ou histórico de vínculos. Leitura parcial é sinalizada por `truncated`.

### 3.4.3 Estratégia e planejamento (Entrega 16, somente local)

| Método | Rota | Descrição |
| --- | --- | --- |
| GET | `/planning/dashboard` | Painel integrado: visão ativa, áreas/metas disponíveis, ciclos, capacidade, priorização, cenários, revisões e sinais reais de Inteligência |
| GET | `/planning/intelligence` | Sinais reais reutilizados da Entrega 15 (`alerts`, `recommendations`, `sourcesWithData`, `coverage`, `truncated`) e versões de algoritmos |
| GET/POST | `/planning/vision`, `/planning/vision/history` | Visão ativa e histórico paginado; `POST` cria versão com `Idempotency-Key`, `201` |
| PATCH | `/planning/vision/:id` | Cria nova versão, marca a anterior como `superseded`; exige `If-Match`/`version`, `201` |
| GET/POST/PATCH | `/planning/areas`, `/planning/goals` | Extensões de `areas` e `goals` reais; criação idempotente, mutação com `If-Match` |
| GET/POST/PATCH | `/planning/cycles`, `/planning/cycles/:id` | Ciclos com metas, resultados esperados e critérios; `POST /cycles` com `Idempotency-Key` |
| POST | `/planning/cycles/:id/transition` | Transição explícita (`active`, `paused`, `completed`); exige `If-Match` |
| GET/POST | `/planning/capacity/profile` | Perfil ativo singleton; `POST` com `Idempotency-Key`, `If-Match` na atualização |
| GET | `/planning/capacity?weekStart=YYYY-MM-DD` | Capacidade configurada, estimativas, cobertura parcial, reserva e avisos |
| GET | `/planning/prioritization?weekStart=&asOf=&limit=` | Itens priorizados com `declaredPriority`, `suggestedPriority`, motivos, trade-offs, fórmula e limitações |
| GET/POST | `/planning/scenarios` | Listagem paginada e criação de cenário com `Idempotency-Key` |
| POST | `/planning/scenarios/simulate`, `/planning/scenarios/compare` | Simulação e comparação sob demanda; **nenhuma** mutação de fatos reais |
| GET/POST | `/planning/reviews`, `/planning/reviews/:cycleId` | Revisão trimestral: `POST` só para ciclo concluído, snapshot congelado |
| PATCH | `/planning/reviews/:cycleId` | Atualiza somente reflexões; exige `If-Match`, preserva snapshot original |

Todas as rotas exigem sessão e CSRF, usam Zod `.strict()` na entrada e DTO allowlist na saída. Parâmetros desconhecidos em rotas sem query retornam `400 VALIDATION_ERROR`; datas impossíveis, `limit > 200`, referências inexistentes e transições inválidas retornam `400`/`404`/`409` conforme o caso. `weekStart` e `asOf` são `local_date`. `If-Match` aceita `"1"`, `W/"1"` ou `1`.

A resposta de capacidade separa `configuredMinutes`, `contingencyMinutes`, `unavailableMinutes`, `availableMinutes`, `committedMinutes` (soma de `estimate_minutes`), `remainingMinutes`, `overloadMinutes`, `coverage`, contagens de tarefas estimadas/sem estimativa/bloqueadas/concluídas/canceladas e `warnings`. `preferences` é texto livre persistido que **não** altera o cálculo. `coverage` usa apenas tarefas com estimativa; sem nenhuma tarefa elegível não há aviso de cobertura parcial.

A priorização expõe `formula`, `weights` (7 dimensões), normalização, `reasons` e `limitations`. `declaredPriority` é preservado; `suggestedPriority` é somente sugestão. Trade-offs usam códigos estáveis (ex.: `CAPACITY_OVERLOAD`, `AREA_COMPETITION`) e nunca recomendam abandono automático. Cenários devolvem `deltas` explícitos e `ignored` para hipóteses com alvo inexistente; `SCENARIO_LIMITATIONS` acompanha toda comparação.

Revisão trimestral aceita `reflections` opcionais e devolve `snapshot` com `schemaVersion: 1`, ciclo, priorizações, capacidade, trade-offs, IDs de metas concluídas/pendentes/alteradas, sinais de Inteligência e `generatedAt`. Atualizações mudam reflexões e `version`, nunca o `snapshot` congelado.

Orçamento: composições consomem no máximo 8 consultas (incluindo as 2 de contexto). Nenhuma rota grava projeções, recomendações ou sugestões de prioridade, e nenhuma executa tarefas.

### 3.4.4 Dados pessoais e integração (Entrega 17, somente local)

Prefixo: `/api/v1/life`. Todas as rotas exigem sessão e CSRF; entrada Zod `.strict()`, saída DTO allowlist, `Cache-Control: no-store`. Parâmetros de período são `from`/`to` (`YYYY-MM-DD`), `limit` ≤ 200 e `cursor` opaco; rotas sem query rejeitam qualquer parâmetro com `400`.

| Método | Rota | Descrição |
| --- | --- | --- |
| GET | `/life/dashboard?from=&to=` | Contagens reais por domínio, fontes de integração, limitações e versões de algoritmo |
| GET | `/life/integration?from=&to=` | Sobreposição de fontes no período, sem afirmar causalidade |
| GET | `/life/finance/summary?from=&to=` | Receitas, despesas, transferências excluídas, patrimônio possivelmente `null`, cobertura e limitações |
| GET | `/life/health/summary?from=&to=` | Último valor por métrica, data, contagem e ressalvas (não são medições clínicas) |
| GET | `/life/training/summary?from=&to=` | Duração, frequência e consistência observadas |
| GET | `/life/reading/summary?from=&to=` | Minutos, páginas e progresso informado por materiais/sessões |
| GET | `/life/time/summary?from=&to=` | Tempo observado versus estimativa, com lacunas explícitas |
| GET | `/life/imports?limit=&cursor=` | Lotes de importação (somente metadados e contagens) |
| POST | `/life/imports/preview` | Prévia somente leitura de CSV/JSON: linhas válidas, inválidas, duplicadas e problemas |
| POST | `/life/imports` | Confirmação atômica do lote; exige `confirm: true`, `Idempotency-Key` e CSRF; retorna `201` |
| GET/POST | `/life/<dominio>` | Listagem paginada por período e criação idempotente (`201`) dos onze domínios modelados |
| GET | `/life/<dominio>/history?limit=&cursor=` | Histórico paginado, incluindo versões superadas |
| PATCH | `/life/<dominio>/:id` | Correção versionada; exige `Idempotency-Key` e `If-Match`/`version`; retorna `201` com nova ID |

Domínios e caminhos: `finance/accounts`, `finance/categories`, `finance/transactions`, `finance/balance`, `health/metrics`, `health/observations`, `training/sessions`, `reading/materials`, `reading/sessions`, `reading/notes` e `time/entries`. O DTO de leitura expõe `status`, `sourceId`, `externalId`, `originKind`, `confidence`, `algorithmVersion`, `version`, `correctsId` e `supersededBy`; `reading_materials` usa a coluna modelada `reading_status`.

Corpo de importação (ambas as rotas): `{ "domain": "finance_transactions", "format": "csv", "content": "..." }`; a confirmação acrescenta `confirm: true` e `fileName` opcional. Limites: 12.000 bytes de conteúdo e 200 linhas, coerentes com o body limit global de 16 KB. Células que parecem fórmula de planilha são recusadas com problema `unsafe_content`; duplicatas são sinalizadas, nunca apagadas. O preview **não** grava nada; o lote e os registros entram no mesmo `db.batch()` com auditoria sem texto livre.

`If-Match` aceita `1`, `"1"` e `W/"1"`. Replay de `Idempotency-Key` devolve `201` com `Idempotent-Replayed: true`; imagem diferente para a mesma chave retorna `409`. Referências inexistentes retornam `404`, valores inconsistentes `400` e ausência de `If-Match` em correção `409`. Cursor malformado retorna `400 VALIDATION_ERROR`. Orçamento: uma consulta para contagens do painel (subconsultas escalares), oito ou menos consultas por composição, incluindo as duas de contexto.

### 3.4.5 Decisão e painel de vida (Entrega 18, somente local)

Prefixo: `/api/v1/intelligence`. Todas as rotas exigem sessão e CSRF; entrada Zod `.strict()`, saída DTO allowlist, `Cache-Control: no-store`. Parâmetros opcionais de período: `comparison=week|month|quarter`, `from`/`to` (`YYYY-MM-DD`, informados juntos, `to >= from`) e `financeLimitCents` (inteiro não negativo, informado pelo usuário; sem limite assumido quando ausente). Listagens aceitam `limit` (1–200, padrão 50) e `cursor` opaco; chaves desconhecidas retornam `400`.

| Método | Rota | Descrição |
| --- | --- | --- |
| GET | `/intelligence/life-dashboard` | Fatos, indicadores por área, comparações, alertas visíveis, recomendações, próxima ação, resumo entre domínios, algoritmos e limitações |
| GET | `/intelligence/cross-domain` | Análises por par, com `status`, `correlation` (`null` quando insuficiente), `relation`, `causality: 'not_claimed'` e catálogo no `meta` |
| GET | `/intelligence/catalog` | Catálogo de pares e condições de correlação; sem cálculo |
| GET | `/intelligence/alerts` | Filtros `severity`, `area`, `state` e período; paginação por cursor; dispensados ficam ocultos no estado padrão |
| GET | `/intelligence/recommendations` | Recomendações ordenadas por pontuação determinística, com prioridade declarada/sugerida e evidência |
| GET | `/intelligence/next-actions` | Próxima ação executável ou solicitação de coleta de dados |
| GET | `/intelligence/performance-review?kind=weekly\|monthly\|quarterly` | Seções, comparações, limitações e indicação de snapshot persistido |
| GET | `/intelligence/performance` | Painel longitudinal: períodos, domínios, indicadores, padrões, associações, projeções, execução, objetivos, revisão e snapshot (detalhes em §3.4.6) |
| POST | `/intelligence/alerts/:id/acknowledge` | Reconhece alerta; exige `Idempotency-Key`, `If-Match` e `{ "version": n }` |
| POST | `/intelligence/alerts/:id/dismiss` | Dispensa alerta; mesmas exigências das mutações acima |

Toda conclusão carrega `explanation` com `identified`, `dataUsed`, `calculation`, `missing`, `period`, `algorithmVersion`, `confidence`, `cannotConclude`, `limitations` e `sources`. Valores ausentes são `null` ou `status: 'insufficient_data'`; nenhum número é inventado. O DTO de alerta expõe `state` (`open`, `acknowledged`, `dismissed`), `stateVersion`, `ruleVersion`, `evidence` e `href`, sem texto livre de notas, reflexões ou medições de saúde.

`If-Match` aceita `1`, `"1"` e `W/"1"` e deve coincidir com `version` no corpo; versão desatualizada retorna `409`. Replay de `Idempotency-Key` devolve o corpo original com `Idempotent-Replayed: true`. A mutação grava estado e `audit_log` no mesmo `db.batch()`; snapshots de auditoria contêm somente identificador, estado, versão e versão da regra. Orçamento: uma consulta de fatos com subconsultas escalares, uma de séries, três de contexto (objetivos, projetos/tarefas, estado) e a mutação em lote único.

### 3.4.6 Painel longitudinal de desempenho (Entrega 26, somente local)

`GET /api/v1/intelligence/performance` — leitura autenticada, com CSRF e `Cache-Control: no-store`. Consulta Zod `.strict()`:

| Parâmetro | Regra |
| --- | --- |
| `comparison` | `week\|month\|quarter\|custom`, opcional; ausente, usa `month` ou `quarter` conforme `reviewKind` |
| `from`, `to` | `YYYY-MM-DD`, obrigatórios em conjunto, `to >= from`; ausentes, a API aplica a janela natural até `date` |
| `reviewKind` | `monthly\|quarterly`, padrão `monthly`; escolhe a consolidação devolvida |

Chave desconhecida, datas invertidas, data inválida ou `reviewKind` fora do enum retornam `400 VALIDATION_ERROR`. Sem sessão: `401`; sem CSRF: `403`. A rota não grava nada: não há `Idempotency-Key`, `If-Match`, tabela, migration nem auditoria nova. Orçamento: reaproveita integralmente o `compute()` da Entrega 18 — **6 consultas** em `Promise.all` (fatos, séries e contexto), nenhuma consulta adicional.

Resposta `{ "data": ... }` allowlist: `date`, `timezone`, `generatedAt`, `periods` (com `currentCompleteness`, `previousCompleteness` e `comparable`), `domains`, `indicators`, `patterns`, `associations`, `projections`, `execution`, `goals`, `review`, `snapshot`, `limitations`, `truncated` e `algorithms`. Limites do DTO: `points` ≤ 200 por série, `limitations` ≤ 20, `domains` ≤ 16, `indicators` ≤ 24, `patterns` ≤ 16, `associations` ≤ 12, `projections` ≤ 10, `execution` ≤ 4, itens de cada seção do snapshot ≤ 24. Valores ausentes são `null`; nenhum campo é calculado no cliente.

`indicators[].status` é `observed`, `calculated` ou `unavailable` (este último somente quando a suficiência é `insufficient`). `patterns[]` só aparece com amostra mínima de 6 observações. `associations[].causality` e `patterns[].causality` são literalmente `not_claimed`. `projections[].classification` é literalmente `simulation` e inclui `assumptions`. `execution[].estimatedMinutes` e `execution[].measuredMinutes` são campos distintos e podem ser `null`; capacidade extrapolada é sinalizada nas limitações. `snapshot.immutable` é `true` e `persistedSnapshot` distingue snapshot gravado de consolidação sob demanda.

### 3.4.7 Adaptação pessoal (Entrega 27, somente local)

Prefixo: `/api/v1/adaptation`. Todas as rotas exigem sessão e CSRF; entrada Zod `.strict()`, saída DTO allowlist, `Cache-Control: no-store`. O sistema recomenda apenas; **nenhuma ação é executada automaticamente** e toda decisão exige confirmação explícita do usuário via `POST /decisions`.

| Método | Rota | Descrição |
| --- | --- | --- |
| GET | `/adaptation/dashboard` | Desvios, impactos, restrições, propostas, simulações, algoritmos e limitações |
| GET | `/adaptation/proposals` | Propostas de adaptação derivadas deterministicamente |
| GET | `/adaptation/scenarios` | Simulações por alternativa/proposta (derivadas, sem persistência) |
| GET | `/adaptation/history` | Histórico paginado por cursor de decisões e comparação conservadora de resultado |
| POST | `/adaptation/decisions` | Registra decisão explícita (`accept`/`reject`/`defer`) com auditoria atômica |

Parâmetros de consulta em dashboard/propostas/cenários: `comparison=week|month|quarter|custom` (opcional), `from`/`to` (`YYYY-MM-DD`, juntos, `to >= from`). Histórico: `limit` (1–200, padrão 20) e `cursor` opaco. Chaves desconhecidas ou valores inválidos retornam `400 VALIDATION_ERROR`.

`POST /adaptation/decisions` exige `Idempotency-Key`; aceita `If-Match` opcional (`1`, `"1"`, `W/"1"`) que deve coincidir com `version` do corpo. Corpo: `{ proposalId, action, note?, version }`. `version=1` cria registro novo; versões posteriores exigem versão atual e retornam `409 CONFLICT` em conflito otimista. Replay idempotente devolve o corpo original com `Idempotent-Replayed: true`. A mutação grava `adaptation_decisions` e `audit_log` no mesmo `db.batch()`.

Comparação de resultado em `/history` é conservadora: sem baseline/follow-up mensurável, `status` é `insufficient_data`; nenhuma causalidade é inferida. Propostas e simulações são calculadas sob demanda por `packages/domain/src/adaptation.ts` (`ADAPTATION_ALGORITHMS`), reutilizando sinais existentes de decisão/desempenho/planejamento/execução/dados pessoais sem criar segundo motor.

### 3.5 Eventos

`GET/POST /events`, `GET/PATCH/DELETE /events/:id`.

Filtros: `from`, `to`, `areaId`, `projectId`, `eventType`, `q`, `cursor`. `POST` aceita `occurredAt` e calcula `localDate` no servidor.

### 3.6 Check-ins

| Método | Rota | Descrição |
| --- | --- | --- |
| GET | `/checkins/:date` | `YYYY-MM-DD` |
| PUT | `/checkins/:date` | Upsert idempotente |
| GET | `/checkins` | `from`, `to`, `cursor` |
| DELETE | `/checkins/:date` | Soft delete |

`PUT` retorna `200` (existente) ou `201` (criado). Campos parciais são permitidos; `null` limpa o campo.

### 3.7 Métricas

| Método | Rota | Descrição |
| --- | --- | --- |
| GET | `/metrics` | `areaId`, `isActive` |
| POST | `/metrics` | |
| GET | `/metrics/:id` | |
| PATCH | `/metrics/:id` | |
| DELETE | `/metrics/:id` | Só sem observações; senão arquiva |
| GET | `/metrics/:id/observations` | `from`, `to`, `cursor` |
| POST | `/metrics/:id/observations` | Cria 1 |
| POST | `/metrics/observations/bulk` | Até 500 por lote, atômico |
| POST | `/metrics/:id/observations/:obsId/supersede` | Corrige valor |
| GET | `/metrics/:id/series` | `granularity=day\|week\|month`, `from`, `to` |

Série:

```json
{
  "data": {
    "metric": { "id": "01934f...", "key": "sleep_hours", "unit": "h" },
    "granularity": "day",
    "points": [
      { "date": "2026-11-18", "value": 7.5, "sampleCount": 1 },
      { "date": "2026-11-19", "value": null, "sampleCount": 0 }
    ],
    "algorithmVersion": "agg-v1:avg"
  }
}
```

Lacunas são `null` explícito, nunca zero.

### 3.8 Dashboard

`GET /dashboard/summary?from=2026-11-01&to=2026-11-30`

```json
{
  "data": {
    "period": { "from": "2026-11-01", "to": "2026-11-30", "timezone": "America/Sao_Paulo" },
    "scorecards": [
      { "key": "tasks_completed", "label": "Tarefas concluídas", "value": 42, "previous": 35, "unit": "count" },
      { "key": "savings_rate", "label": "Taxa de poupança", "value": 0.18, "previous": 0.12, "unit": "ratio" }
    ],
    "alerts": [
      { "id": "01934f...", "severity": "warning", "title": "Meta sem progresso há 30 dias", "href": "/goals/01934f..." }
    ],
    "charts": [
      { "key": "net_worth", "type": "line", "seriesRef": "/metrics/01934f.../series?granularity=month" }
    ],
    "generatedAt": "2026-11-20T12:00:00.000Z"
  }
}
```

- Endpoint de composição (somente leitura); cada bloco declara a fonte.
- Não calcula em tempo real varreduras pesadas; usa agregados.
- `Cache-Control: no-store, no-cache, must-revalidate` (política da Entrega 6): nenhuma resposta de API é armazenada em cache.

### 3.9 Auditoria

`GET /audit?entityType=task&entityId=...&from=...&to=...&cursor=...`

Retorna apenas metadados e diffs permitidos; valores sensíveis podem ser mascarados conforme configuração.

### 3.10 Observações pessoais (D37)

Registros transversais de fatos pessoais, resultados e inferências. Não substitui `metric_observations` nem tabelas de domínio específicas; pode referenciá-las por IDs opcionais.

| Método | Rota | Descrição |
| --- | --- | --- |
| `GET` | `/api/v1/observations` | Lista observações com filtros e cursor |
| `POST` | `/api/v1/observations` | Cria observação (idempotente por `Idempotency-Key`) |
| `GET` | `/api/v1/observations/summary` | Indicadores de cobertura/contagem por período |
| `GET` | `/api/v1/observations/:id` | Detalhe de uma observação |
| `POST` | `/api/v1/observations/:id/correct` | Corrige criando nova versão e marcando anterior como `superseded` |

**Kinds:** `intention`, `planning`, `executed`, `observed_result`, `confirmed_result`, `inference`. `inference` exige `confidence` entre 0 e 1.

**Regras:**
- Sem sobrescrita silenciosa: correção preserva histórico e auditoria.
- `source_id` manual por padrão; inferência/cálculo exigem proveniência correspondente.
- Summary não preenche dias ausentes com zero; retorna `coverage` e `limitations`.
- Indicadores são evidência descritiva, não causalidade.

---

## 4. Módulos especializados (Fase 4)

Padrão uniforme: `GET/POST /<recurso>`, `GET/PATCH/DELETE /<recurso>/:id`, com filtros por período e paginação por cursor.

| Recurso | Filtros principais | Particularidades |
| --- | --- | --- |
| `/finance/accounts` | `type`, `includeArchived` | Saldo derivado em `GET /:id/balance` |
| `/finance/transactions` | `accountId`, `categoryId`, `from`, `to`, `status`, `q` | `POST /finance/transfers` cria duas pernas |
| `/finance/categories` | `kind` | Seed editável |
| `/finance/summary` | `from`, `to` | Receitas, despesas, saldo, por categoria |
| `/finance/import/csv` | — | `POST` multipart, dry-run + confirmação |
| `/studies/courses` | `status` | |
| `/studies/sessions` | `courseId`, `from`, `to` | Paginação por cursor |
| `/studies/goals` | `from`, `to` | Alvo em minutos via `goal_metrics`; `courseId` não é aceito |
| `/studies/series` | `from`, `to`, `courseId`, `granularity=day\|week` | |
| `/studies/dashboard` | `from`, `to`, `courseId` | Comparação com período anterior e metas |
| `/career/skills` | `category`, `archived` | |
| `/career/projects` | `status` | |
| `/reading/books` | `status`, `q` | |
| `/reading/sessions` | `bookId`, `from`, `to` | |
| `/training/exercises` | `muscleGroup`, `equipment` | |
| `/training/workouts` | `type`, `from`, `to` | Inclui sets no detalhe |
| `/wellbeing/records` | `kind`, `from`, `to` | |
| `/habits` | `active`, `areaId` | |
| `/habits/:id/logs` | `from`, `to` | Upsert por data |

### 4.1 Exemplo: transação

```json
{
  "accountId": "01934f...",
  "categoryId": "01934f...",
  "amountCents": -12590,
  "currency": "BRL",
  "occurredAt": "2026-11-20T15:30:00.000Z",
  "description": "Supermercado",
  "payee": "Mercado X",
  "status": "cleared",
  "notes": null
}
```

Regras: `amountCents != 0`; moeda igual à da conta; `externalRef`/`dedupeKey` para idempotência de importação.

### 4.2 Estudos — vertical slice implementado (Entregas 5 e 12)

Base: `/api/v1/studies`. Todas as rotas exigem sessão e CSRF. Contratos Zod em `packages/shared/src/studies.ts`. O fuso usado em "hoje", filtros e respostas vem de `apiContext` (`userTimezone`), não do fuso do Worker nem de acesso direto ao repositório de auth pelo módulo de Estudos.

| Método | Rota | Descrição |
| --- | --- | --- |
| GET | `/studies/areas` | Área ativa de Estudos (seed) |
| GET | `/studies/courses` | Cursos ativos (≤ 200) |
| POST | `/studies/courses` | Cria curso; exige `Idempotency-Key` |
| GET | `/studies/goals` | `from`, `to`; devolve metas com progresso e série recortada pela janela |
| POST | `/studies/goals` | Cria meta de minutos; exige `Idempotency-Key` |
| POST | `/studies/sessions` | Cria sessão + observação derivada + evento; exige `Idempotency-Key` |
| GET | `/studies/sessions` | Lista por `from`, `to`, `courseId`, `cursor`, `limit` (≤ 200) |
| GET | `/studies/sessions/:id` | Detalhe com observações |
| GET | `/studies/sessions/:id/observations` | Observações da sessão |
| DELETE | `/studies/sessions/:id` | Exclusão lógica; aceita `If-Match` |
| POST | `/studies/observations/:id/supersede` | Corrige valor preservando a original; exige `Idempotency-Key` |
| GET | `/studies/series` | `from`, `to`, `courseId`, `granularity=day\|week` |
| GET | `/studies/dashboard` | `from`, `to`, `courseId` |

Corpo de criação de sessão:

```json
{
  "courseId": null,
  "topic": "Revisão de algoritmos",
  "startedAt": "2026-11-20T23:30:00.000Z",
  "timezone": "America/Sao_Paulo",
  "durationMinutes": 45,
  "unitsCompleted": null,
  "notes": null
}
```

`timezone` é validado como identificador IANA; `local_date` é calculado no servidor a partir dele (nunca do fuso do Worker). A resposta `201` devolve a sessão com `localDate: "2026-11-20"`. A duração gera uma observação em `study_minutes` com `sourceId: "src_calculation"` e `algorithmVersion: "study-minutes-v1"`; `notes` (opcional, Entrega 12) nunca entra no snapshot de auditoria.

**Limite do tópico (Entrega 24):** `topic` aceita de 1 a 192 caracteres no contrato compartilhado, na API e no formulário web. A linha do tempo grava `Estudo: ${topic}` e o CHECK `events_title_length` limita o título a 200, logo os 8 caracteres do prefixo são reservados. O limite é validado antes da mutação (não há truncamento), retorna `400 VALIDATION_ERROR` com orientação e não cria sessão, evento ou reserva. Registros legados com tópico de até 200 caracteres continuam legíveis; nenhuma migration foi necessária.

Metas (Entrega 12) — `POST /studies/goals`:

```json
{
  "title": "Estudar 600 minutos",
  "startDate": "2026-11-01",
  "targetDate": "2026-11-30",
  "targetMinutes": 600,
  "horizon": "medium",
  "status": "active",
  "priority": 3
}
```

`horizon`, `status` e `priority` têm defaults (`medium`, `active`, `3`); `targetMinutes` vai de 1 a 1.000.000 e `targetDate >= startDate`. A criação usa as tabelas existentes `goals`/`goal_metrics` (`area_id` da área de Estudos, `progress_mode = 'metrics'`, `source_id = 'src_manual'`, `baseline_value = 0`, `direction = 'increase'`, `weight = 1`), exige `Idempotency-Key`, CSRF e grava meta + vínculo + `audit_log` no mesmo `db.batch()`. O snapshot de auditoria contém o `title` da meta (classificado como dado interno), sem notas ou texto sensível. Título repetido na área de Estudos retorna `409 CONFLICT` (índice único `goals_area_title_unique`), inclusive em colisão concorrente. `GET /studies/goals?from=...&to=...` devolve `GoalDto[]` com `targetMinutes`, `progress` (`percent`, `basis`, `algorithmVersion`, `achieved`, `truncated`) e `progressSeries`. O schema é estrito e não aceita `courseId`: metas pertencem à área de Estudos, não a um curso.

Correção: `{ "valueNum": 60, "reason": "..." }` (campo `reason` aceito mas não persistido em texto livre). A original permanece com `supersededBy` apontando para a substituição; a substituição usa `src_manual`. Segunda correção da mesma observação → `409`.

Série:

```json
{
  "data": {
    "metricKey": "study_minutes",
    "unit": "min",
    "granularity": "day",
    "points": [
      { "date": "2026-11-18", "value": 45, "sampleCount": 1 },
      { "date": "2026-11-19", "value": null, "sampleCount": 0 }
    ],
    "algorithmVersion": "study-minutes-v1",
    "timezone": "America/Sao_Paulo",
    "truncated": false
  },
  "meta": { "requestId": "req_01J..." }
}
```

Lacunas são `null` explícito, nunca zero. Desde a Entrega 12, `courseId` filtra a série (curso inexistente → `404`) e `granularity=week` agrupa por segunda-feira; semanas sem amostra também retornam `value: null`. Séries e dashboard são calculadas sob demanda sobre observações ativas com limite de 10.000 linhas e ≤ 8 queries; não há agregados materializados nesta entrega (ADR-0008 segue proposto). **Desde a 12.1, `truncated: true` sinaliza explicitamente que o limite foi atingido e havia mais observações**; a detecção usa `LIMIT + 1` na mesma consulta, sem `COUNT(*)` extra e sem aumentar o teto. A UI exibe aviso de “dados parciais” para série, resumo e progresso de metas.

`GET /studies/dashboard?from=2026-11-01&to=2026-11-30` (aceita `courseId`):

```json
{
  "data": {
    "period": {
      "from": "2026-11-01",
      "to": "2026-11-30",
      "previousFrom": "2026-10-02",
      "previousTo": "2026-10-31",
      "timezone": "America/Sao_Paulo"
    },
    "summary": {
      "totalMinutes": 45,
      "sessionCount": 1,
      "daysStudied": 1,
      "averageMinutes": 45
    },
    "series": [{ "date": "2026-11-20", "value": 45, "sampleCount": 1 }],
    "byCourse": [
      { "courseId": "01934f...", "title": "Algoritmos", "minutes": 45, "sessionCount": 1 }
    ],
    "comparison": {
      "totalMinutes": { "current": 45, "previous": 0, "difference": 45, "changePercent": null },
      "sessionCount": { "current": 1, "previous": 0, "difference": 1, "changePercent": null },
      "daysStudied": { "current": 1, "previous": 0, "difference": 1, "changePercent": null }
    },
    "goals": [
      {
        "id": "01934f...",
        "title": "Estudar 600 minutos",
        "horizon": "medium",
        "status": "active",
        "priority": 3,
        "startDate": "2026-11-01",
        "targetDate": "2026-11-30",
        "targetMinutes": 600,
        "progress": {
          "percent": 7.5,
          "basis": "metrics",
          "algorithmVersion": "goal-minutes-progress-v1",
          "achieved": false,
          "truncated": false
        },
        "progressSeries": [{ "date": "2026-11-20", "value": 45, "sampleCount": 1 }],
        "sourceId": "src_manual",
        "version": 1,
        "createdAt": "2026-11-20T12:00:00.000Z"
      }
    ],
    "algorithms": {
      "studyMinutes": "study-minutes-v1",
      "goalProgress": "goal-minutes-progress-v1"
    },
    "generatedAt": "2026-11-21T12:00:00.000Z",
    "truncated": false
  },
  "meta": { "requestId": "req_01J..." }
}
```

`dashboard.truncated` é `true` se qualquer consulta do painel (período/filtro ou observações das metas) atingiu o teto; `goals[].progress.truncated` indica o corte na origem usada por aquela meta. `period.previousFrom`/`previousTo` descrevem o período imediatamente anterior, de mesma duração e sem sobreposição. `comparison` contém apenas `totalMinutes`, `sessionCount` e `daysStudied`; cada delta traz `current`, `previous`, `difference` e `changePercent` (os resumos completos do domínio não são expostos); `changePercent` é `null` quando a base anterior é zero. `byCourse` só inclui cursos com observação no período (sessões sem curso aparecem com `courseId: null` e `title: null`). `goals[].progress` é derivado de `goal_metrics` + observações ativas do período da meta: baseline 0, alvo em minutos, direção `increase`, ponderação por `weight`, limite 0–100% e `percent: null` quando faltam dados; `status = 'achieved'` resulta em 100% e `cancelled`, em dados indisponíveis. `goals[].progressSeries` é recortado pela janela do painel e mantém um ponto por dia; sem observação no dia, o ponto tem `value: null` e `sampleCount: 0` para não mascarar lacunas. Como metas pertencem à área de Estudos e não a um curso, o `courseId` do painel altera apenas resumo, série e `byCourse`: o progresso e o histórico das metas usam todas as observações ativas do período. O endpoint executa 4 consultas no serviço (métrica, metas, observações e cursos), mais 1 para validar `courseId` e 1 para ler as observações das metas sem filtro de curso quando há filtro ativo; somadas às 2 consultas de contexto (sessão e fuso da conta), o total chega a 8, dentro do orçamento. A sinalização de truncamento da 12.1 não acrescenta consultas: a linha extra de `LIMIT + 1` é descartada no serviço antes de qualquer cálculo.

---

## 5. Inteligência

### 5.1 Projeções

`POST /projections`

```json
{
  "metricId": "01934f...",
  "goalId": null,
  "method": "monte_carlo",
  "scenario": "base",
  "horizonStart": "2026-12-01",
  "horizonEnd": "2027-06-01",
  "assumptions": {
    "monthlyContributionCents": 100000,
    "annualReturn": 0.06,
    "volatility": 0.12
  },
  "parameters": { "simulations": 2000, "seed": 42 }
}
```

- `201` retorna `projections` + `points` (p10/p50/p90) + `inputHash` + `algorithmVersion`.
- Limites: horizonte ≤ 10 anos; `simulations` ≤ 5.000; CPU medida (se exceder, processar em job e retornar `202` — decisão futura).
- `GET /projections?metricId=&goalId=`, `GET /projections/:id`, `DELETE /projections/:id`.
- `POST /projections/:id/recompute` gera nova projeção com os dados atuais.

### 5.2 Recomendações

| Método | Rota | Descrição |
| --- | --- | --- |
| GET | `/recommendations` | `status`, `areaId`, `goalId`, `cursor` |
| POST | `/recommendations/generate` | Executa motor de regras; idempotente por dia |
| PATCH | `/recommendations/:id` | `{ "status": "accepted" \| "dismissed" \| "acted" }` |
| GET | `/recommendations/:id` | Inclui evidências |

Nenhum `PATCH` altera dados de negócio; apenas o estado da recomendação.

---

## 6. Exportação, importação e administração

| Método | Rota | Descrição |
| --- | --- | --- |
| GET | `/export?format=json&includeDeleted=false` | Export completo (streaming) |
| GET | `/export?format=csv&module=finance` | Export por módulo |
| POST | `/import/validate` | Dry-run; retorna contagens e erros |
| POST | `/import` | Aplica importação em banco vazio (Fase 1) |
| GET | `/health` | Público; `{ status, version, time }` sem dados sensíveis |
| GET | `/usage` | Uso estimado de D1/Workers no dia (admin) |
| POST | `/admin/recompute` | Recalcula agregados de um período |

Export retorna `Content-Disposition` e checksum no header `X-Content-SHA256`.

---

## 7. Cache e ETags

- Política vigente (Entrega 6): **toda** resposta `/api/v1/*`, autenticada ou não, envia `Cache-Control: no-store, no-cache, must-revalidate`.
- Não há `ETag`/`304` para GETs de API; `version` e `If-Match` continuam sendo usados apenas como controle otimista de mutação.
- Service Worker faz precache somente de assets públicos do shell (`workbox-precache-v2-*`), sem `runtimeCaching` e sem cache de dados de domínio.
- A limpeza no logout remove todos os caches exceto o precache; a tela offline é renderizada a partir dos assets precarregados, sem dados privados.

---

## 8. Versionamento

- Prefixo `/api/v1`; mudanças incompatíveis exigem `/v2`.
- Adições compatíveis (novos campos opcionais, novos endpoints) não mudam a versão.
- Campos nunca são removidos/renomeados sem depreciação documentada.
- Contratos Zod são a fonte de verdade; testes de contrato garantem compatibilidade.
- Cliente e servidor evoluem juntos (monorepo), mas a API permanece estável para exportações/scripts.

---

## 9. Exemplos de erros de domínio

```json
{
  "error": {
    "code": "BUSINESS_RULE_VIOLATION",
    "message": "A transferência deve ter duas pernas com valores opostos.",
    "details": { "rule": "transfer_balanced" },
    "requestId": "req_01J..."
  }
}
```

```json
{
  "error": {
    "code": "CONFLICT",
    "message": "O registro foi alterado por outra sessão.",
    "details": { "currentVersion": 7 },
    "requestId": "req_01J..."
  }
}
```

---

## 9.1 Contratos reutilizados pelo fluxo diário (Entrega 25)

`/hoje` e `/revisao-diaria` não adicionam endpoints: consomem `GET /execution/dashboard`,
`GET /intelligence/dashboard`, `GET /intelligence/alerts`, `GET /intelligence/next-actions`,
`GET /planning/dashboard`, `GET /planning/capacity/profile`, `GET /tasks`, `POST /tasks` e
`POST /studies/sessions`. A captura rápida envia exatamente `CreateTaskBody` e
`CreateStudySessionRequest`; a conclusão usa `POST /tasks/:id/complete` com `version`,
`If-Match` e `Idempotency-Key`. Severidade, `source`/`sources`, `href`, `confidence` e
`algorithmVersion` já presentes nos DTOs são exibidos como evidência; a UI rejeita `href`
que não seja caminho interno. Não existe contrato de reflexão diária persistida — a reflexão da
revisão diária é rascunho local e a persistência versionada continua exclusiva de
`POST/PATCH /intelligence/reviews`. Nenhum snapshot histórico é recalculado.

---

## 10. Itens ainda não definidos (não implementar sem decisão)

- Push notifications e e-mail (fora do escopo v1).
- Webhooks de entrada/saída.
- Integrações bancárias.
- Compartilhamento/multiusuário.
- Upload de arquivos/anexos (R2) — estrutura prevista, endpoints adiados.
- Sincronização offline com fila de mutações.
