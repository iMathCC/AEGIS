# Runbook — configuração e deploy do Worker

Este runbook cobre a preparação local/isolada e o que **deve** acontecer no deploy. Nenhum deploy público, domínio, DNS ou recurso Cloudflare remoto foi executado na Entrega 6: essas ações exigem autorização humana explícita. **Estado da Entrega 18:** todas as mudanças — incluindo as migrações aditivas `0008_life_data.sql` e `0009_decision_alert_states.sql` — permanecem locais, sem commit, push, aplicação remota, promoção/rollback de Worker, alteração de segredo/plano/DNS ou dado real. A classificação local é **aprovada com ressalvas**, sem implicar publicação nem aprovação de decisões pendentes.

Para publicação no endereço gratuito, use [free-deployment.md](free-deployment.md): ele detalha plano Free, `workers.dev`, RP ID completo, limites, classificação de custos, secrets, validação e desativação.

## 1. Pré-requisitos

- Node 24 (`engines.node >=24 <25`) e npm 11; `.nvmrc` fixado.
- `npm ci`.
- Verificações locais verdes:

```bash
npm run check
npm run test:integration
npm run build
npm run test:e2e:env -- --reset   # ambiente isolado em /tmp/opencode/browser-env
npm run test:e2e                  # Chromium + Firefox
```

O teste E2E usa HTTPS local autoassinado em `https://localhost:8788` com `RP_ID = localhost`. Isso é uma simulação de dispositivo local — não enfraquece WebAuthn em produção e não altera `RP_ID`/`ORIGIN` reais.

`npm run test:e2e:env -- --reset` **apenas prepara** o ambiente (config, certificado, D1 isolado e seed). É preciso
iniciar o servidor antes de `npm run test:e2e`, usando o comando impresso pelo próprio script:

```bash
cd /tmp/opencode/browser-env && node /home/matheus/Projects/personal-OS/node_modules/wrangler/bin/wrangler.js dev \
  --config /tmp/opencode/browser-env/wrangler.browser.toml --port 8788 --local --local-protocol https \
  --https-key-path /tmp/opencode/browser-env/localhost.key \
  --https-cert-path /tmp/opencode/browser-env/localhost.crt
```

Se o servidor não estiver ativo, os testes falham com `ECONNREFUSED ::1:8788` / `ERR_CONNECTION_REFUSED`. Além
disso, o teste de autenticação cria a conta no D1 local e **não** a remove: para repeti-lo é necessário
`npm run test:e2e:env -- --reset` com o servidor parado. Sem reset, o setup responde `409 CONFLICT`.

## 2. Modelo de configuração

`apps/api/wrangler.toml` é apenas um **modelo** com placeholders (`REPLACE_WITH_RP_ID`, `REPLACE_WITH_ORIGIN`, `REPLACE_WITH_D1_DATABASE_ID`). O Wrangler **não** interpola `${VAR}` nesse arquivo, então a config efetiva é gerada com valores públicos vindos do ambiente:

```bash
export RP_ID=os.example.com
export ORIGIN=https://os.example.com
export D1_DATABASE_ID=<id-do-banco-criado-no-cloudflare>
npm run deploy:prepare   # gera apps/api/wrangler.production.toml (modo 0600, gitignored)
npm run deploy:check     # valida placeholders, assets, bindings e observabilidade
npx wrangler deploy --config apps/api/wrangler.production.toml --dry-run
```

`--dry-run` valida o bundle e os bindings **sem** criar ou publicar nada. Na Entrega 6 foi executado com valores sintéticos (`RP_ID=os.example.com`, `ORIGIN=https://os.example.com`, `D1_DATABASE_ID=3f5d8c2a-7b19-4c33-9f0e-2a6b8d4e1c70`) e passou.

### Segredos

`[secrets].required` declara `SETUP_TOKEN`, `CSRF_SECRET` e `IP_HASH_SALT`. Os valores **nunca** entram no arquivo de config nem no Git; em produção devem ser definidos no Worker com:

```bash
npx wrangler secret put SETUP_TOKEN --config apps/api/wrangler.production.toml
npx wrangler secret put CSRF_SECRET --config apps/api/wrangler.production.toml
npx wrangler secret put IP_HASH_SALT --config apps/api/wrangler.production.toml
```

`RP_ID` e `ORIGIN` são públicos e estáveis: devem ser decididos **antes** do primeiro cadastro de passkey. Trocá-los depois exige re-registro das credenciais.

### Assets e roteamento

```toml
[assets]
directory = "../web/dist"
binding = "ASSETS"
not_found_handling = "single-page-application"
run_worker_first = ["/api/*"]
```

O mesmo roteamento é usado pela config local de exemplo (`apps/api/wrangler.local.example.toml`), de modo que deep links e fallback SPA sejam idênticos em dev e produção.

## 3. Observabilidade

- `enabled = true`, `head_sampling_rate = 1`, `redact_query_string = true`.
- `logs.invocation_logs = false` (evita registro automático de request/response); `traces.enabled = false`.
- Logs da aplicação são estruturados: `requestId`, `method`, `path` **sem query string**, `status`, `durationMs` e `code` quando há erro.
- Nunca logar cookies, tokens, IP, User-Agent, corpo, notas, valores financeiros ou dados de saúde. Falhas de autenticação geram `auth_failure` e falhas de dependência `dependency_unavailable`, ambos sem PII.

## 4. Ordem de publicação (somente após autorização)

1. Aprovar `RP_ID`, `ORIGIN`, domínio e criação do banco D1.
2. Definir os três segredos no Worker remoto.
3. Aplicar migrações em workflow separado, com aprovação (nunca editar migração já aplicada).
4. `npm run deploy` (que roda `deploy:check` + `build` + `wrangler deploy` com a config gerada).
5. Verificar em produção: `/api/v1/health`, setup com `SETUP_TOKEN`, passkey em dois dispositivos reais, headers, CSP, recuperação, revogação, export e restauração.
6. Rotacionar `SETUP_TOKEN` após o bootstrap e registrar a data.

## 5. Estado da Entrega 6

| Verificação | Resultado |
| --- | --- |
| `npm run deploy:prepare` com valores sintéticos | OK |
| `npm run deploy:check` | OK |
| `wrangler deploy --dry-run` | OK, bindings corretos |
| `wrangler deploy` / D1 remoto / domínio / DNS | **Não executado** (bloqueado) |

## 6. Estado da Entrega 9 e publicação das mudanças de hardening

A versão publicada na Delivery 8 (`62f512ad-8778-4622-a787-979b3d5499be`) permanece em produção. A Entrega 9
preparou localmente, **sem publicar**:

- `Strict-Transport-Security: max-age=15552000; includeSubDomains` (sem `preload`) em HTML/assets via
  `apps/web/public/_headers` e em todas as respostas do Worker, inclusive 404/erros, via middleware `hsts`.
- `preview_urls = false` no modelo `apps/api/wrangler.toml` e na config efetiva gerada, preservando
  `workers_dev = true`, a URL principal, `RP_ID` e `ORIGIN`.
- Testes de regressão HSTS e validação do `_headers` no `deploy:check`.

Validações locais da Entrega 9: `npm run check` (34 domínio + 32 web + 82 API), integração D1 (24/24),
`deploy:check` (OK), `wrangler deploy --dry-run` (1868,70 KiB / 330,41 KiB gzip), E2E Chromium 7/7 e Firefox 6/6
+ 1 skip. Detalhes, limitações e rastreabilidade Git ↔ versão publicada em
[free-deployment.md](free-deployment.md) §15.

### Publicação somente após autorização explícita

1. Parar o servidor E2E local e confirmar HEAD/working tree revisados.
2. `npm run check && npm run test:integration && npm run build`.
3. `npm run deploy:prepare` com `RP_ID=personal-os.imathscc.workers.dev`,
   `ORIGIN=https://personal-os.imathscc.workers.dev` e o UUID real do D1 (já registrado no ambiente local);
   `npm run deploy:check` deve aprovar `preview_urls = false` e o HSTS no build.
4. `npx wrangler deploy --config apps/api/wrangler.production.toml --dry-run`.
5. Opcional e recomendado: `npm run backup:d1 -- --out backups/<data>` (local, sem dados remotos).
6. **Com autorização:** `npm run deploy`. Não recriar Worker/D1, não alterar migrations, não tocar segredos,
   não fazer push.
7. Pós-deploy: `curl -sSI` em `/` e `/api/v1/health` confirmando HSTS em ambos; conferir no output do Wrangler
   que o aviso de Preview URLs desapareceu; registrar a nova versão publicada neste runbook.
8. O registro real de passkey e o primeiro acesso continuam exigindo autorização separada e o `SETUP_TOKEN`,
   que não foi preservado localmente.

### Resultado da Entrega 10

O procedimento acima foi executado com autorização explícita. HEAD sincronizado:
`5de3839a7bdcb4b0bd9521ddb597815606eb0c49` (push normal, sem force). Backup remoto preventivo em
`/tmp/opencode/personal-os-backup-predeploy-d10-20261121T172045Z`. Versão do deploy do hardening:
`49b1c882-2672-472e-9128-e2f7037aecec`; versão ativa após a rotação de `SETUP_TOKEN`:
`57e0298d-a370-49c0-8f82-8ff7c1ac2f93`. O deploy não emitiu o aviso de Preview URLs da Delivery 8.
Novo `SETUP_TOKEN` de 256 bits configurado por stdin, sem exibição nem registro do valor; os outros dois secrets
foram preservados. HSTS confirmado em produção em `/`, health, 401, 403, 404 e assets. D1 com 0 usuários e
0 passkeys — o primeiro acesso segue aguardando autorização separada. Detalhes em
[free-deployment.md](free-deployment.md) §16.

---

## 7. Plano de publicação e rollback da Entrega 12.1 — PREPARADO, NÃO EXECUTADO

> Este runbook é um plano. Nenhuma etapa abaixo foi realizada: sem commit de publicação, push, deploy,
> migration remota, alteração de segredo ou dado de produção. A execução depende de autorização explícita.

### 7.1 Commit e versão candidata

- HEAD de partida: `25805de3eb693c37e3cfab85a7b4abffac4c128e`. As mudanças 12/12.1 estão no working tree,
  **ainda sem commit**; nenhum SHA de publicação existe.
- Com autorização: fechar em commits Conventional Commits coerentes (um para o núcleo/Estudos, um para a
  revisão 12.1, um para Objetivos/Entrega 13, um para documentação), rodar `npm run check` + `npm run test:integration` no estado final,
  registrar o SHA resultante aqui e publicar **exatamente esse SHA**. Não fazer push sem autorização separada.
- **Identificação da versão ativa (obrigatória antes de publicar ou reverter):**

  ```bash
  npx wrangler deployments list --config apps/api/wrangler.production.toml
  ```

  A linha `Version(s):  (100%) <ID>` indica a versão que serve todo o tráfego naquele momento. Para o
  histórico completo de versões, usar `npx wrangler versions list --config apps/api/wrangler.production.toml`.
  Registrar apenas ID, horário e origem do deployment; não registrar metadados de autor.
- **Registro histórico (não valor permanente):** na Entrega 12.2 a versão ativa observada foi
  `3c262c3f-b50d-4ee1-bffc-90dfa114cf00`. Esse ID é apenas evidência daquela leitura: **nunca** usá-lo como
  comando fixo nem presumir que continua ativo. A versão ativa deve ser consultada novamente na operação.

### 7.2 Alterações incluídas

- Entrega 12: contratos `localDate`/strict, metas e progresso, comparação de períodos, tempo por curso,
  filtros, gráficos ECharts lazy, auditoria e idempotência; metadados Drizzle `_journal.json`/`0003_snapshot.json`.
- Entrega 12.1: `truncated` em série/goals/dashboard com `LIMIT + 1` (sem query extra, sem migration),
  aviso de dados parciais na UI, `UNIQUE` concorrente → `409`, regeneração de `Idempotency-Key` no erro do
  formulário, documentação de ADRs, segurança, bundle e runbooks.
- Entrega 13: módulo de Objetivos em `/objetivos`, rotas `/api/v1/goals` com `If-Match` obrigatório e auditoria sem texto livre, priorização determinística `goal-attention-v1`, integração somente leitura com `study_minutes`, dashboard degradável e migração aditiva `0004_goals_milestones.sql`.
- Entrega 14: módulos `/projetos`, `/tarefas` e `/execucao`, rotas `/api/v1/projects`, `/api/v1/tasks` e `/api/v1/execution`, motor determinístico de progresso/bloqueio/próxima ação, vínculos projeto↔objetivo e migração aditiva `0005_execution_layer.sql`. Progresso de objetivo não é alterado por tarefas.
- Entrega 15: módulos `/inteligencia` e `/revisao`, rotas `/api/v1/intelligence/dashboard`, `/timeline`, `/reviews` e `/reviews/saved`, motor determinístico de inteligência, revisões com snapshot congelado e migração aditiva `0006_weekly_reviews.sql`. Projeções/recomendações não são gravadas nem executadas.
- Entrega 16: módulo `/planejamento` com rotas `/api/v1/planning/*`, páginas `/estrategia`, `/planejamento`, `/ciclos`, `/capacidade` e `/cenarios`, motor determinístico de estratégia/capacidade/priorização/cenários/revisão e migração aditiva `0007_strategic_planning.sql` (nove tabelas). Visão versionada, prioridade declarada preservada, simulação isolada e nenhuma sugestão/projeção gravada ou executada.
- Entrega 17: módulo `life` com rotas `/api/v1/life/*`, páginas `/financas`, `/saude`, `/treinamento`, `/leitura` (alias `/conhecimento`), `/tempo`, `/importacoes` e `/integracao`, motor determinístico em `packages/domain/src/life.ts`, adaptadores tipados e migração aditiva `0008_life_data.sql` (doze tabelas). Coleta → validação → normalização → persistência → histórico → integração → análise → decisão; preview antes de gravar, correção versionada, sem credenciais de terceiros, IA externa, deleção automática ou custo adicional.
- Entrega 18: módulo de composição `decision` com rotas `/api/v1/intelligence/{life-dashboard,cross-domain,catalog,alerts,recommendations,next-actions,performance-review}` e `POST /alerts/:id/{acknowledge,dismiss}`, páginas `/inteligencia/{vida,alertas,decisoes,revisoes}`, motor determinístico em `packages/domain/src/decision.ts`, contratos Zod `.strict()` em `packages/shared/src/decision.ts` e migração aditiva `0009_decision_alert_states.sql` (uma tabela de estado de alerta). Comparações usam janelas equivalentes, nenhuma recomendação é executada e toda conclusão explica fontes, cálculo, confiança e limitações.
- Fora do escopo: nenhuma dependência paga, nenhuma migração SQL editada e nenhuma operação remota.

### 7.3 Migrations, backup e restore drill

**Fluxo local de migração (`0004` + `0005`).** `0000`–`0003` já estão registradas em produção conforme o
backup da Entrega 10; `0004_goals_milestones.sql` (Entrega 13) cria `goal_milestones` e
`0005_execution_layer.sql` (Entrega 14) cria `projects`, `project_goals`, `project_milestones`, `tasks` e
`task_dependencies`. Ambas são aditivas e foram testadas em D1 local isolado a partir de banco vazio **e**
como upgrade da migração anterior (`0003` → `0004` → `0005`), preservando objetivos, marcos de objetivo e
auditoria, com `PRAGMA foreign_key_check` limpo. **Nenhuma migração aplicada foi editada**; `0004` e `0005`
não foram aplicadas em produção. Antes de qualquer ação remota, confirmar o estado com
`npx wrangler d1 migrations list DB --config apps/api/wrangler.production.toml` (**somente leitura, após
autorização**). Não reapply.

**Ordem obrigatória antes de publicar:**

1. **Restore drill local:** `npm run backup:drill` em ambiente isolado, sem dados reais. O drill registrado
   em [restore-drill.md](restore-drill.md) §5 cobre `0000`–`0005`, exporta **21 tabelas** e verifica
   checksum, contagens, foreign keys, triggers, seeds idempotentes e a restauração da camada de execução.
   Repetir após qualquer mudança de schema.
2. **Backup pré-migração:** com autorização, exportar o estado atual do D1 via Time Travel/export antes de
   aplicar `0004`/`0005`. O `backup:d1` não serve a esta etapa: a allowlist atual exige as tabelas novas.
   Registrar caminho e hash do export em local restrito.
3. **Aplicação das migrações:** somente em workflow separado e aprovado, sem editar SQL aplicado e sem
   reapply.
4. **Exportação preventiva pós-migração e pré-deploy:** o script usa allowlist de **21 tabelas** —
   `app_settings`, `sources`, `areas`, `users`, `metrics`, `goals`, `goal_metrics`, `goal_milestones`,
   `projects`, `project_goals`, `project_milestones`, `tasks`, `task_dependencies`, `courses`,
   `study_sessions`, `metric_observations`, `events`, `audit_log`, `operation_results`,
   `idempotency_key_reservations` e `passkeys`. As cinco tabelas novas de execução entram nessa lista;
   continuam fora `auth_challenges`, `idempotency_keys`, `rate_limits`, `recovery_codes`,
   `recovery_tokens` e `sessions`. O backup grava `data.sql`, `schema.sql`, `manifest.json` e SHA-256;
   conferir o hash e as contagens antes de seguir. Backups de 15 tabelas (Entrega 12) e de 16 tabelas
   (Entrega 13) não passam na validação atual do script. Backup local equivalente pode ser feito sem
   autorização remota, para ensaio. Nenhum backup remoto foi criado na Entrega 14.

   **Entrega 15:** a allowlist passou para **22 tabelas**, com `weekly_reviews` acrescentada à lista
   acima; backups de 21 tabelas exigem a versão anterior do script. O drill isolado com `0006`
   exportou 22 tabelas/33 linhas, com 0 FKs inválidas, 11/11 triggers e checksum de ida/volta igual.

   **Entrega 16:** a allowlist passou para **31 tabelas**, com as nove tabelas de planejamento
   (`life_vision_versions`, `strategic_area_profiles`, `strategic_goals`, `planning_cycles`,
   `planning_cycle_objectives`, `planning_cycle_reviews`, `capacity_profiles`,
   `capacity_unavailability` e `planning_scenarios`). Backups de 22 tabelas exigem a versão anterior
   do script. O drill isolado com `0007` exportou 31 tabelas/43 linhas, com 0 FKs inválidas, 11/11
   triggers e checksum de ida/volta igual; ver [restore-drill.md](restore-drill.md) §7.

   **Entrega 17:** a allowlist atual é de **43 tabelas**, com as doze tabelas de dados pessoais
   (`life_import_batches`, `finance_accounts`, `finance_categories`, `finance_transactions`,
   `finance_balance_items`, `health_metrics`, `health_observations`, `training_sessions`,
   `reading_materials`, `reading_sessions`, `reading_notes` e `time_entries`). Backups de 31 tabelas
   exigem a versão anterior do script. O drill isolado com `0008` exportou 43 tabelas/56 linhas, com
   0 FKs inválidas, 11/11 triggers e SHA-256 de ida/volta igual
   (`bcec85a7037d060b686d7627903ee3e3d7b2b38f2e5393f513dfbe8347685fff`); ver
   [restore-drill.md](restore-drill.md) §8.

   **Entrega 18:** a allowlist passou para **44 tabelas**, acrescentando `intelligence_alert_states`. O
   drill isolado cobre `0000`–`0009` com apenas estado de alerta fictício; ver
   [restore-drill.md](restore-drill.md) §9.

Comando da exportação preventiva (somente após autorização; o sufixo `<UTC>` é gerado na operação, não é um
caminho executado):

```bash
npm run backup:d1 -- --mode remote --allow-remote --config apps/api/wrangler.production.toml --out /tmp/opencode/personal-os-backup-predeploy-d14-<UTC>
```

### 7.4 Sequência de publicação (somente após autorização)

> **Estado da Entrega 14:** nada abaixo foi executado. A liberação/applicação remota de `0004`/`0005` e o
> deploy dependem de autorização explícita; nesta entrega não houve commit de publicação, push, deploy,
> migração remota, segredo criado/alterado, dado real alterado ou operação destrutiva. Não há mudança de
> custo: o custo recorrente permanece **R$ 0** no plano Free, sem novo segredo e sem operação remota
> autorizada.

> **Atualização da Entrega 15:** o estado acima permanece válido. Além de `0004`/`0005`, a migração
> aditiva `0006_weekly_reviews.sql` também está **preparada, não aplicada remotamente**. Antes de
> publicar, confirmar as sete migrações com `npx wrangler d1 migrations list DB --config
> apps/api/wrangler.production.toml` (somente leitura, após autorização), repetir o drill com a
> allowlist de **22 tabelas** (§7.3 e `restore-drill.md` §6) e fazer backup preventivo com a versão
> atual do script. `npm run deploy:check` e `wrangler deploy --dry-run` passaram localmente
> (2156,24 KiB / 382,60 KiB gzip), sem deploy ou alteração de versão.

> **Atualização da Entrega 16:** o estado acima permanece válido. Além de `0004`/`0005`/`0006`, a
> migração aditiva `0007_strategic_planning.sql` (nove tabelas) também está **preparada, não aplicada
> remotamente**. Antes de publicar, confirmar as oito migrações com `npx wrangler d1 migrations list DB
> --config apps/api/wrangler.production.toml` (somente leitura, após autorização), repetir o drill com a
> allowlist de **31 tabelas** (§7.3 e `restore-drill.md` §7) e fazer backup preventivo com a versão atual
> do script. `npm run check` (307 testes), `npm run test:integration` (38/38), `npm run backup:drill`,
> `npm audit --audit-level=high`, `npm run deploy:check` e `wrangler deploy --dry-run` passaram localmente
> (2403,24 KiB / 415,41 KiB gzip), sem deploy, push, remoção de segredo ou alteração de versão. Custo
> recorrente permanece **R$ 0** no plano Free.

> **Atualização da Entrega 17:** o estado acima permanece válido. Além de `0004` a `0007`, a migração
> aditiva `0008_life_data.sql` (doze tabelas de dados pessoais) também está **preparada, não aplicada
> remotamente**. Antes de publicar, confirmar as nove migrações com `npx wrangler d1 migrations list DB
> --config apps/api/wrangler.production.toml` (somente leitura, após autorização), repetir o drill com a
> allowlist de **43 tabelas** (§7.3 e `restore-drill.md` §8) e fazer backup preventivo com a versão atual
> do script. `npm run check` (331 testes), `npm run test:integration` (43/43), `npm run backup:drill`,
> `npm audit --audit-level=high`, `npm run deploy:check` e `wrangler deploy --dry-run` passaram localmente
> (2521,46 KiB / 436,20 KiB gzip), sem deploy, push, remoção de segredo ou alteração de versão. Custo
> recorrente permanece **R$ 0** no plano Free.

> **Atualização da Entrega 18:** o estado acima permanece válido. Além de `0004` a `0008`, a migração
> aditiva `0009_decision_alert_states.sql` (uma tabela de estado de alerta) também está **preparada, não
> aplicada remotamente**. Antes de publicar, confirmar as dez migrações com `npx wrangler d1 migrations list DB
> --config apps/api/wrangler.production.toml` (somente leitura, após autorização), repetir o drill com a
> allowlist de **44 tabelas** (§7.3 e `restore-drill.md` §9) e fazer backup preventivo com a versão atual
> do script. Validação local: `format:check`, lint, typecheck, 8 suítes de domínio (131 testes), 6 de contratos (27), 16 de web (84), suítes de API e integração, build, `deploy:check`, `wrangler deploy --dry-run` (**2624,64 KiB / 459,27 KiB gzip**) e `npm audit --audit-level=high` (0 high/critical). Nenhuma recomendação é executada automaticamente e
> nenhuma decisão pendente foi aprovada; custo recorrente permanece **R$ 0** no plano Free.

1. Confirmar árvore limpa no SHA candidato e diff revisado sem segredos/PII/artifacts.
2. `npm run check && npm run test:integration && npm audit --audit-level=high && npm run build`.
3. `npm run backup:drill` local, com `0000`–`0009` e as 44 tabelas validadas em ambiente isolado (§7.3).
4. `npm run deploy:prepare` com `RP_ID=personal-os.imathscc.workers.dev`,
   `ORIGIN=https://personal-os.imathscc.workers.dev` e o UUID real do D1; `npm run deploy:check`.
5. `npx wrangler deploy --dry-run --config apps/api/wrangler.production.toml` (conferir assets/bindings).
6. **Com autorização:** backup pré-migração via Time Travel/export do D1 (§7.3, item 2) e registro do
   caminho/hash neste runbook.
7. **Com autorização, em workflow separado (§7.3, item 3):** aplicar `0004`, `0005`, `0006`, `0007`,
   `0008` e `0009`, confirmando antes o estado com `migrations list`. Não reapply nem editar SQL aplicado.
8. **Com autorização:** exportação preventiva pós-migração com a allowlist de 44 tabelas (§7.3, item 4) e
   registro do caminho/hash neste runbook.
9. `npm run deploy` (que roda `deploy:check` + `build` + `wrangler deploy`). **Não** recriar Worker/D1 e
   **não** tocar secrets; as migrations já foram aplicadas na etapa 7, em separado.
10. Registrar a nova versão retornada pelo Wrangler e o horário; manter a versão anterior identificada para rollback.

### 7.5 Verificações pós-deploy

- `curl -sSI https://personal-os.imathscc.workers.dev/` e `/api/v1/health`: 200, HSTS, CSP e `no-store`.
- `GET /api/v1/health` com envelope esperado; rotas protegidas retornando 401 sem sessão.
- Smoke de `/estudos` em navegador real: filtros, gráficos lazy, metas, aviso de `truncated` (usar volume
  local de teste, nunca dado fictício em produção); console sem erros.
- Smoke de `/objetivos` em navegador real: filtros, formulário, marcos, progresso ausente exibido como
  “Sem dados”, priorização com motivos, aviso de `truncated` e gráficos lazy; console sem erros. Nenhum
  dado de exemplo deve ser criado em produção sem autorização separada.
- Smoke das cinco rotas de planejamento em navegador real: `/estrategia`, `/planejamento`, `/ciclos`,
  `/capacidade` e `/cenarios`, com dados reais digitados pelo próprio usuário — nunca valores de exemplo em
  produção. Conferir que visão anterior é preservada, prioridade declarada não muda, cenário não altera
  metas/tarefas e que os sinais exibidos vêm da Inteligência; console sem erros.
- Smoke das rotas de dados pessoais em navegador real: `/financas`, `/saude`, `/treinamento`, `/leitura`
  (alias `/conhecimento`), `/tempo`, `/importacoes` e `/integracao`, com dados reais digitados pelo próprio
  usuário — nunca fixture de drill em produção. Conferir preview antes de confirmar importação, ausência de
  valores inventados (patrimônio `null` sem composição), histórico de correção e que nenhuma credencial de
  terceiro é solicitada; console sem erros.
- Conferir no output do Wrangler que Preview URLs continuam desativadas e que nenhum segredo foi reescrito.
- Observabilidade: `npx wrangler tail` por janela curta, sem PII nos logs; acompanhar CPU conforme §7.8.
  O gate de CPU segue pendente até existir amostra representativa de uso real.
- Não criar usuário, passkey ou sessão real em produção sem autorização separada.

### 7.6 Rollback — somente com autorização explícita

> Promover uma versão é uma operação real de produção. Exige autorização explícita e registro prévio da
> versão ativa. Qualquer tentativa de validação usa `--dry-run` e não altera a versão servida.

Comandos validados no Wrangler **4.166.0** (Entrega 12.2): `wrangler versions list`,
`wrangler deployments list`, `wrangler versions deploy --version-id <ID> --dry-run` e
`wrangler versions deploy '<ID>@100' --dry-run`. Eles são a base deste procedimento; não há comando
alternativo “conforme a versão instalada” a escolher no momento da execução.

1. **Identificar a versão ativa no momento da operação:**

   ```bash
   npx wrangler deployments list --config apps/api/wrangler.production.toml
   ```

   Registrar a linha `Version(s):  (100%) <ID>` e seu horário. Usar
   `npx wrangler versions list --config apps/api/wrangler.production.toml` para ver o histórico completo.
   Não usar o ID histórico da Entrega 12.2 como alvo sem confirmá-lo novamente.

2. **Identificar a versão anterior estável:** a última versão que servia 100% do tráfego imediatamente
   antes da publicação problemática, confirmada em `deployments list` e presente em `versions list`.
   Se a versão anterior for resultado de `Secret Change`, ela contém o mesmo código da versão imediatamente
   anterior; registrar essa origem antes de decidir.

3. **Validar sem alterar produção:**

   ```bash
   npx wrangler versions deploy --version-id <ID> --dry-run --config apps/api/wrangler.production.toml
   npx wrangler versions deploy '<ID>@100' --dry-run --config apps/api/wrangler.production.toml
   ```

   O segundo comando confirma explicitamente `100% of traffic`. Com `--dry-run`, o Wrangler exibe o plano e
   encerra sem criar deployment. Conferir ao final que `deployments list` ainda aponta a versão original.

4. **Promover (somente após autorização explícita):**

   ```bash
   npx wrangler versions deploy '<ID>@100' --config apps/api/wrangler.production.toml
   ```

   O sufixo `@100` é obrigatório: sem ele o Wrangler solicita interativamente a porcentagem de tráfego,
   deixando a operação ambígua. `wrangler rollback` não é utilizado neste runbook; no Wrangler 4.166.0 ele
   recebe `version-id` (não `deployment-id`) e não acrescenta segurança ao procedimento acima. Não usar
   `--force`.

5. **Conferir o resultado após a promoção:** executar novamente
   `npx wrangler deployments list --config apps/api/wrangler.production.toml`; a linha
   `Version(s):  (100%) <ID>` deve ser exatamente o ID promovido. Registrar data/hora e o novo deployment
   exibido em `versions list`.

6. **Verificar saúde da aplicação após o rollback:** repetir integralmente §7.5 — `/api/v1/health`, headers
   HSTS/CSP/`no-store`, resposta `401` em rota protegida, smoke de `/estudos` com volume local de teste e
   `npx wrangler tail` por janela curta sem PII. Se qualquer verificação falhar, parar e reportar.

7. **Worker ≠ D1:** rollback de Worker/assets **não** reverte banco, schema, dados, segredos, sessões ou
   passkeys. **Não restaurar D1 automaticamente durante rollback de código.** A restauração remota
   (`npm run restore:d1 -- --mode remote --allow-remote --from <backup> --config ...`) só pode ser
   considerada em decisão separada, com autorização explícita, backup íntegro e exportação prévia do estado
   atual. Na Entrega 18 nenhuma mutação remota foi aplicada; se `0008`/`0009` forem aplicadas em publicação
   futura, essa aplicação acontece em workflow de migração separado (§7.3) e não é revertida por rollback de
   Worker.

8. Nunca deletar Worker, D1, R2, segredos ou dados do usuário como parte do rollback.

### 7.7 Riscos conhecidos e impacto no plano Free

- Riscos: CPU p95 com amostra insuficiente na Entrega 12.2 (87 requisições em 7 dias); dashboard no limite
  de 8 queries (também nas composições de `/planning/*` e `/life/*`); precache do SW com ~172 kB gzip do
  ECharts; 8 moderadas dev-only documentadas; rate limit de aplicação residual agora também em
  `/planning/*`, `/life/*` e nas rotas de decisão; D-11/D-13/D-14 e ADR-0005/0008 pendentes. ADR-0019,
  ADR-0020 e ADR-0021 são decisões locais das Entregas 16, 17 e 18; nenhuma é aprovação externa.
- Impacto Free: mesmo Worker, mesmo D1, mesmos bindings, nenhum Cron, fila, R2, domínio novo, IA paga ou
  serviço externo obrigatório; custo recorrente permanece **R$ 0**. O precache e o chunk lazy não alteram
  o limite de requisições do Worker além do tráfego normal de assets.
- Critério de decisão: ver §7.9. Resumo: bloqueios operacionais devem estar resolvidos; decisões de produto
  pendentes não são aprovadas por consequência.

### 7.8 Monitoramento de CPU p95 — plano gratuito

**Fonte primária (sem token novo):** painel da Cloudflare → **Workers & Pages** → `personal-os` →
**Metrics** → gráfico **CPU Time per execution**, com quantis p50/p95/p99 e retenção de até 3 meses.
Fonte alternativa, com credencial já existente e autorização separada: GraphQL Analytics
`workersInvocationsAdaptive`, filtrando por `scriptName: "personal-os"` e lendo
`quantiles { cpuTimeP50 cpuTimeP95 cpuTimeP99 }` e `sum { requests errors }`. Não criar token de Analytics
nem instalar observabilidade paga sem autorização explícita.

**O que registrar, sem expor dados:**

- janela observada em UTC (início/fim) e período de retenção da fonte;
- `p50`, `p95` e `p99` quando disponíveis (unidade: microssegundos por invocação);
- tamanho da amostra: soma de `requests`, número de linhas/minuto e contagem de `errors`;
- versão ativa do Worker no momento da medição (obtida por `deployments list`);
- separação por `status` quando a fonte permitir. `workersInvocationsAdaptive` **não** expõe caminho da
  requisição: não separar por endpoint nessa fonte e não inferir rotas a partir de tempo;
- agregados apenas. Nunca registrar cookies, tokens, corpo de requisição, IP, e-mail ou metadados de autor.

**CPU time ≠ latência HTTP:** CPU time mede o tempo de execução de JavaScript na invocação; o p95 HTTP mede
tempo até a resposta, incluindo rede e espera por I/O. O p95 local de 113 ms registrado na Entrega 6 é
wall-clock e não pode substituir CPU p95. Wall time e duration também não são CPU time.

**Amostra representativa — critérios:**

1. vir de **utilização real** do fluxo publicado, não apenas health checks ou sondas;
2. cobrir mais de um dia e incluir os horários de maior uso, com pelo menos uma janela estável e uma de pico;
3. incluir os fluxos relevantes (autenticação, dashboard/Estudos, assets) ou registrar explicitamente qual
   fluxo ficou de fora;
4. ser grande o suficiente para estabilizar os quantis: **não existe número universal garantido**. Comparar
   p95 em janelas independentes; se os valores oscilarem bastante, ampliar a janela antes de concluir;
5. se a amostra for pequena, sintética ou de fonte indireta, classificá-la como **insuficiente** e manter o
   gate em aberto. Aceitação documentada de risco só com decisão humana explícita.

**Estado atual:** a Entrega 12.2 obteve 87 requisições em 7 dias (p50 ≈ 6,51 ms; p95/p99 ≈ 9,83 ms
aproximados por agregação de quantis por minuto). A amostra é pequena e majoritariamente manual:
**não é suficiente** para aprovar o gate. **Não gerar carga artificial significativa em produção** para
fechar essa lacuna; aguardar uso real.

### 7.9 Checklist de publicação

**Bloqueios operacionais — todos devem estar satisfeitos antes de publicar:**

- [ ] **Autorização explícita** para commit, push e deploy (decisões separadas, se aplicável).
- [ ] **Backup preventivo íntegro:** exportação com allowlist, SHA-256 recalculado, manifesto conferido e
      caminho registrado em local restrito (§7.3).
- [ ] **Procedimento de rollback claro e revisado:** §7.6, com versão anterior identificada e sem ambiguidade
      de comando ou percentual de tráfego.
- [ ] **Verificação da versão ativa** no momento da operação (§7.1 e §7.6), sem usar IDs históricos como
      valores fixos.
- [ ] **Testes e dry-run aprovados:** `npm run check` (422 testes: domínio 131, shared 27, web 84, API 180),
      `npm run test:integration` (45/45), E2E local (13 passados/1 ignorado), `npm audit --audit-level=high`,
      `npm run backup:drill` (44 tabelas/57 linhas), `npm run deploy:check` e
      `wrangler deploy --dry-run` (2624,64 KiB / 459,27 KiB gzip).
- [ ] **Migrações confirmadas e separadas do deploy:** `migrations list` com `0000`–`0009`; aplicação de
      `0004`–`0009` somente em workflow de migração com aprovação, nunca no mesmo passo do deploy.
- [ ] **Monitoramento de CPU com evidência suficiente** (§7.8) **ou** aceitação explícita e documentada do
      risco. Enquanto a amostra for insuficiente, o gate permanece pendente.

**Decisões de produto ainda pendentes — não aprovadas por esta checklist:**

- ADR-0005 (identidade, tempo e dinheiro).
- ADR-0008 (agregações materializadas e limites do D1).
- D-11 (lista formal de 6–8 indicadores do dashboard).
- D-13 (retenção de auditoria de 12 meses).
- D-14 (`@tanstack/react-query` e `react-hook-form`).
- Trade-off do precache do service worker com o chunk do ECharts (disponibilidade offline vs. ~172 kB gzip
  antecipados).

Essas decisões **não são automaticamente aprovadas** pela publicação e **não são bloqueios técnicos** salvo
se houver dependência direta demonstrada com a mudança a publicar; nesse caso, registrar ADR/decisão
explícita antes de seguir.

---

## 8. Entrega 19 — runbook consolidado de prontidão e publicação controlada

> Estado desta entrega: **preparação local concluída; nada aqui foi executado contra produção**. A versão
> remota, o estado real de `d1_migrations`, secrets, DNS, billing, plano, assets publicados e versão ativa do
> Worker continuam **não verificados**. A documentação registra produção na Entrega 10 com `0000`–`0003`
> aplicadas, mas isso é evidência histórica, não leitura remota.

### 8.1 Matriz de publicação das Entregas 12–18

| Área | Entregas | Schema e rotas | Dependências e ordem | Evidência local |
| --- | --- | --- | --- | --- |
| Estudos | 12–12.2 | `0003_core_studies.sql`; `/api/v1/studies/*` | Base para indicadores de Objetivos e Inteligência; `0003` altera `idempotency_keys` de forma aditiva | API, UI, testes de schema/upgrade, smoke integrado |
| Objetivos | 13 | `0004_goals_milestones.sql`; `/api/v1/goals/*` | Requer `goals` (`0003`) e `sources` (`0000`); publicar depois de 12 | Rotas, If-Match/Idempotency, smoke integrado |
| Projetos e tarefas | 14 | `0005_execution_layer.sql`; `/api/v1/projects`, `/tasks`, `/execution` | Vincula `goals` (`0003`) e `sources`; alimenta Inteligência e decisor | API, motores determinísticos, smoke integrado |
| Inteligência | 15 | `0006_weekly_reviews.sql`; `/api/v1/intelligence/dashboard`, `/timeline`, `/reviews` | Consome sinais de 12–14; necessária antes de composições de 16 e 18 | API, snapshot congelado, smoke integrado |
| Estratégia | 16 | `0007_strategic_planning.sql`; `/api/v1/planning/*` | Requer `areas`, `goals` e `sources`; usa Inteligência sem gravar sugestões | API, motores determinísticos, smoke integrado |
| Dados da vida | 17 | `0008_life_data.sql`; `/api/v1/life/*` | Requer `sources`; independente de 16, mas publicada depois na sequência adotada | API, importação com preview, smoke integrado |
| Decisão | 18 | `0009_decision_alert_states.sql`; `/api/v1/intelligence/*` (composição) | Depende de 12–17 para fontes e alertas; última migration da cadeia | API, estado versionado, smoke integrado |

Todas as rotas novas usam o mesmo par de middlewares `authRequired` + `originAndCsrf` das rotas antigas.
Nenhuma delivery alterou cookies, passkeys, recovery codes ou revogação; `0004`–`0009` criam apenas tabelas
de domínio. A ordem recomendada é a ordem numérica das migrations: não publicar código que dependa de uma
tabela antes da migration correspondente estar registrada.

### 8.2 Classificação das operações

| Classe | O que inclui | Situação na Entrega 19 |
| --- | --- | --- |
| Preparação local | build, testes, lint, typecheck, db generate, dry-run, drill local, edição de docs | **Executado** |
| Remota somente leitura | `wrangler deployments list`, `versions list`, `d1 migrations list`, `tail`, leitura de config publicada | **Não executado**; exige autorização |
| Remota com escrita de dados | backup pré-migração, aplicação de migrations, restauração, mutação de D1 | **Não executado**; exige autorização e workflow separado |
| Publicação de nova versão | `wrangler deploy`, promoção de versão, assets | **Não executado**; exige autorização |
| Rollback | promoção da versão anterior, eventual restauração de D1 em decisão separada | **Não executado**; exige autorização |

### 8.3 Sequência futura, somente após autorização explícita

1. **Pré-requisitos:** registrar HEAD candidato, autorização separada para commit/push/deploy, variáveis
   públicas validadas (`RP_ID`, `ORIGIN`, D1 UUID), segredos já existentes e não alterados, plano Free e
   `preview_urls = false`.
2. **Verificações locais:** repetir `format:check`, lint, typecheck, `npm test`, `test:integration`, E2E local,
   `db:generate` sem drift, build, `deploy:check`, `wrangler deploy --dry-run`, `npm audit --audit-level=high` e
   `backup:drill`. Não publicar se qualquer comando falhar.
3. **Confirmação remota somente leitura:** identificar versão ativa com `deployments list`, histograma com
   `versions list`, estado das migrações com `d1 migrations list DB --config
   apps/api/wrangler.production.toml` e conferir headers publicados. **Não presumir** que produção está em
   `0008`, `0003` ou qualquer versão.
4. **Backup e validação:** exportar D1 pré-migração por meio aprovado, recalcular SHA-256, validar manifesto
   e registrar caminho/hash em local restrito. O backup lógico com allowlist de 44 tabelas é usado após as
   migrations; antes delas, o estado só pode ser preservado por export integral compatível com o schema
   vigente.
5. **Migrations:** em workflow separado do deploy, aplicar no máximo `0004` → `0005` → `0006` → `0007` →
   `0008` → `0009`, apenas o que `migrations list` mostrar como pendente. Não reapply, não editar SQL
   aplicado e não usar transação interativa. Pré-condição: backup íntegro; pós-condição: `migrations list`
   com as dez migrações, 50 tabelas e 11 triggers no banco de destino.
6. **Publicação:** executar `npm run deploy` somente depois das migrations; confirmar que Preview URLs seguem
   desativadas, que assets incluem `index.html`, `_headers`, `sw.js` e `manifest.webmanifest` e que nenhum
   segredo foi reescrito.
7. **Smoke e verificação de dados:** `GET /api/v1/health`, rotas protegidas retornando `401`, CSP/HSTS/
   `no-store` em assets, E2E de shell e navegação, leituras das quarenta e duas rotas do smoke integrado com
   sessão real, ausência de `NaN`/dados fictícios e auditoria sem segredos. Conferir `passkeys`, `sessions`
   e `audit_log` por contagem agregada, sem expor valores.
8. **Critérios de sucesso:** health `200`, migrações registradas, nenhuma rota nova com `5xx`, auth/CSRF
   preservados, dados existentes intactos, CPU observada sem regressão, logs sem PII e custo ainda R$ 0.
9. **Critérios de interrupção:** qualquer migração parcial, divergência de schema, queda de autenticação,
   vazamento de dados entre sessões, `5xx` sustentado, perda de integridade referencial, segredo exposto ou
   sinal de cobrança. Interromper antes de promover nova versão se o problema for de banco; promover a
   versão anterior somente se o problema for de código.
10. **Rollback:** identificar a versão ativa no momento, validar com `--dry-run` e promover explicitamente a
    versão anterior com `@100`. **Rollback de Worker/assets não reverte D1**: migrations, dados, segredos,
    passkeys e sessões permanecem como estão. Restauração remota de D1 é decisão separada, com backup íntegro
    e exportação prévia do estado atual; nunca excluir Worker, D1, segredos ou dados do usuário.

### 8.4 Evidências locais da Entrega 19

- Git antes e depois: `main`, HEAD `25805de3eb693c37e3cfab85a7b4abffac4c128e`, `0 0` contra `origin/main`,
  nenhum commit/push/PR. Diferenças locais preservadas; nenhuma migration SQL aplicada foi editada.
- Testes: domínio 131/131, shared 27/27, web 84/84, API 180/180 (inclui smoke integrado), integração
  45/45, E2E 13 passados e 1 ignorado (passkey no Firefox, por limitação do CDP).
- Validação: `format:check`, lint, typecheck, build, `db:generate` sem drift, `deploy:check`,
  `wrangler deploy --dry-run`, `npm audit --audit-level=high` (0 high/critical; 8 moderados dev-only).
- Bundle: `715,49 kB / 187,98 kB gzip`; ECharts lazy `516,24 kB / 174,78 kB gzip`; dry-run
  `2624,64 KiB / 459,27 KiB gzip`; precache 15 entradas/`1300,99 KiB`.
- Backup/restore: `/tmp/opencode/personal-os-drill-5NxKp8`, `0000`–`0009`, 44 tabelas/57 linhas,
  SHA-256 `a56a0f349802e1c9e4bc7bfedfd18a2425ee880ca4bb649121a2ffd0d131c587`, 11/11 triggers, 0 FK
  inválidas, checksum de ida/volta igual, seis tabelas sensíveis excluídas.

### 8.5 Limitações que não podem ser resolvidas automaticamente

- Estado remoto de schema/versão/segredos/headers: **não verificado**; exige operação somente leitura autorizada.
- CPU p95 em produção: sem amostra representativa; não gerar carga artificial.
- Rate limit de aplicação nas áreas novas: não implementado; o helper D1 custa 2 consultas e estouraria o
  orçamento de 8 em rotas compositas. Decisão posterior, sem serviço pago.
- ECharts precache: ~174,78 kB gzip antecipados no service worker; mudar a estratégia exige decisão humana.
- `idx_audit_request_entity` existe em `0003_core_studies.sql:381`, mas não no schema Drizzle; `db:generate`
  não acusa drift. Não reescrever migration aplicada; tratar como ressalva de auditoria.
- ADR-0005, ADR-0008, D-11, D-13 e D-14 seguem pendentes; publicação não implica aprovação.
- CSP em `/api/v1/*`: o Hono `secureHeaders` não emite CSP porque `contentSecurityPolicy` não foi
  configurado; a CSP vigente está em `apps/web/public/_headers`. Não relaxar nem adicionar header apenas
  para satisfazer teste sem decisão de segurança.

---

## 9. Entrega 20 — auditoria local e verificação remota somente leitura

> Esta seção registra evidências e ressalvas. Não autoriza publicação, não aplica migração, não altera
> versão remota e não aprova decisão pendente. Os planos e registros das seções anteriores permanecem inalterados.

### 9.1 Escopo e método

- Auditoria local profunda das Entregas 12/12.1/12.2 e 13–19, com **código como evidência primária**
  (contratos, motores, handlers, migrações, testes e scripts), complementado pela documentação — não o contrário.
- Verificação remota **somente leitura**; correções locais de baixo risco em código, testes e ferramental.
- **Sem relatórios intermediários**: o registro abaixo é o único resultado consolidado da entrega.

### 9.2 Git — linha de base e estado final

- Baseline: branch `main`, HEAD `25805de3eb693c37e3cfab85a7b4abffac4c128e`, **0/0** contra `origin/main`.
- Após as correções locais: **106 untracked/51 modified**; após a documentação D20: **109 untracked/57 modified**.
- **Nenhum** commit, push, PR, merge ou alteração remota no Git. Os números acima descrevem apenas o working tree.

### 9.3 Verificação remota somente leitura (Wrangler 4.166.0)

- Escopo da leitura: metadados de conta/worker, `deployments`/`versions`, estado de migrações D1, linhas de
  `d1_migrations` e metadados de `sqlite_master` — apenas metadados. Somente `GET`/`HEAD`.
- **Nenhuma** linha pessoal, token, cookie ou segredo foi lido; `Set-Cookie` foi redigido e cookies redigidos
  em todas as evidências.
- URL de produção observada: `https://personal-os.imathscc.workers.dev`.
- Deployment ativo/mais recente: `3c262c3f-b50d-4ee1-bffc-90dfa114cf00`, criado em
  `2026-11-21T17:34:45.763Z`, origem `Secret Change`. É evidência histórica daquela leitura, não alvo de
  comando nem ação da Entrega 20.
- D1 remoto: `0000_init.sql`, `0001_audit_append_only.sql`, `0002_audit_no_replace.sql` e
  `0003_core_studies.sql` aplicados em 2026-11-21 14:42:44/45; `0004`–`0009` **não aplicados**.
- Schema remoto vs. local fresco `0000`–`0003`: **23 tabelas/55 índices/11 triggers** remotos contra
  **22/55/11** locais; única diferença de SQL de objeto é `_cf_KV`.
- Sondas HTTP: `GET /` → 200 com CSP/HSTS/`no-store`; `GET /api/v1/health` → 200, `version 0.1.0`;
  `GET /api/v1/auth/me` → 401; `GET /api/v1/studies/areas` → 401; `GET /api/v1/auth/csrf` → 200;
  rotas protegidas e estáticas responderam conforme esperado.
- Respostas da API têm HSTS/`no-store`/`nosniff`, mas **não têm CSP**; a CSP permanece na camada de assets
  (`apps/web/public/_headers`). Separação deliberada de camadas: não adicionar header apenas para satisfazer
  teste.

### 9.4 Validação final (todas verdes)

- `format:check`, lint, `typecheck`.
- `npm test`: **434 testes** (domínio 136, shared 27, web 89, API 182).
- `test:integration`: **45/45**. E2E: **13 passados + 1 skip** (passkey no Firefox).
- Drill de backup: **44 tabelas/57 linhas**, SHA-256
  `8b88b51f277fcf1bd491e6c04a16ce3a5ba845669d474e4580bb4920ebbf20bb`, 11/11 triggers, 0 violações de FK,
  checksum de ida/volta igual, 6 casos negativos, origem somente leitura, resumo em
  `/tmp/opencode/personal-os-drill-nBHcuv/drill-summary.json`.
- Testes focados de script: **6/6**; `db:generate` sem drift.
- Build: `index` **720,42 kB / 189,64 kB gzip**; ECharts lazy **516,24 kB / 174,78 kB gzip**;
  precache **15 entradas / 1311,79 KiB**.
- `deploy:check` OK; `wrangler deploy --dry-run` **2625,45 KiB / 459,38 KiB gzip**;
  `npm audit --audit-level=high`: **0 high/critical** (8 moderados dev-only).

### 9.5 Correções locais (somente código, testes e ferramental)

- **P0:** média por área em metas usa `progressSum` e flags de truncamento.
- **P1:** expiração ISO inválida/não finita rejeitada; progresso `null` deixou de ser tratado como zero em
  `GOAL_DUE_SOON_LOW_PROGRESS`; alertas de decisão usam data local via novo `DecisionAlertInput.today`;
  atividade de execução usa timezone; corrida de rate limit de auth substituída por helper D1 atômico de
  claim/falha (**apenas em `/auth/*`**).
- **Planejamento:** `listCycles` carrega objetivos/revisões em lote e o dashboard reutiliza capacidade/áreas —
  ainda assim o dashboard mediu **18 consultas D1**, acima do orçamento documentado de ~8.
- **Frontend:** foco/resolução de alerta via `?alert=<id>` e recarga após mutação; guarda de paginação
  `hasNextCursor` em Life; `Idempotency-Key` estável reaproveitada no commit de importação; prompts explícitos
  de atualização/instalação da PWA; alvos de 44 px; ARIA nas abas de Life.
- **Backup:** ferramental fail-closed para allowlist, contagens, checksum de schema, migrações e pré-checagem
  de tabelas excluídas, com casos negativos no drill.
- **Testes:** teste de API de execução deriva `local_date` via timezone, não por `slice` de UTC.
- Nenhum schema foi alterado e nenhuma migration aplicada foi reescrita.

### 9.6 Ressalvas registradas

- **Publicação NÃO autorizada**; nenhum deploy, promoção, aplicação de migração, escrita remota, segredo, DNS
  ou billing foi alterado na Entrega 20.
- Decisões humanas pendentes: **ADR-0005, ADR-0008, D-11, D-13 e D-14** — nenhuma aprovada por consequência.
- CPU p95 e cotas reais de produção **não verificados**; nenhuma carga artificial foi gerada.
- Rate limiting de aplicação permanece **apenas em `/auth/*`**.
- API JSON sem CSP (mantido na camada de assets, deliberado); `operation_results` com retenção indefinida do
  corpo completo; `idx_audit_request_entity` existe no SQL aplicado `0003` mas falta no schema/snapshot
  Drizzle; índice ausente em `life_import_batches.source_id`; divergência de CHECK no tamanho da resposta de
  idempotência.
- Precache do ECharts com **174,78 kB gzip**; dashboard de planejamento com **18 consultas** (> ~8);
  `PRAGMA integrity_check` não autorizado pelo D1 local, usando `quick_check` como fallback registrado
  explicitamente no manifesto/relatório do drill.
- Custo recorrente permanece **R$ 0** no Cloudflare Free; nenhum serviço pago, cartão ou IA externa.

---

## 10. Entrega 21 — preparação local sem publicação

Esta seção substitui as ressalvas técnicas da Entrega 20 para uso local; **não** altera o estado remoto observado na
auditoria somente leitura daquela entrega (`0000`–`0003` aplicados, `0004`–`0009` pendentes). A Entrega 21 não fez
nova verificação remota.

### 10.1 Validação final

- `format:check`, lint e typecheck verdes.
- `npm test`: **442 testes** (domínio 136, shared 27, web 89, API 190); `test:integration`: **48/48**;
  E2E: **13 passados + 1 skip**; testes de script: **6/6**.
- `db:generate` sem drift; build `720,42 kB / 189,64 kB gzip`; ECharts lazy `516,24 kB / 174,78 kB gzip`;
  precache 15 entradas/1311,79 KiB.
- `deploy:check` OK; `wrangler deploy --dry-run` **2659,11 KiB / 465,39 KiB gzip**;
  `npm audit --audit-level=high`: **0 high/critical** (8 moderados dev-only).
- Drill local: 44 tabelas/57 linhas, 11/11 triggers, 0 FKs, 6 casos negativos, SHA-256
  `7317b0b3fa88ee5c60eb9a7f506c2442a2b3e36d19a3ce9757bcb6977079d7a9`, resumo em
  `/tmp/opencode/personal-os-drill-dsddvq/drill-summary.json`.

### 10.2 Mudanças que afetam a prontidão

- Rate limit central cobre todas as rotas registradas, com uma escrita D1 por requisição limitada; health, CSRF e
  404 não consomem cota. O painel de planejamento caiu de 20 para 4 statements medidos e os demais dashboards
  ficaram dentro de tetos automatizados.
- API JSON passou a emitir CSP restritiva; a CSP da SPA foi complementada com `manifest-src`, `worker-src`,
  `child-src` e `upgrade-insecure-requests`.
- `0010_index_alignment.sql` está pronta para o mesmo fluxo de migração aprovado das anteriores. Ela **não** foi
  aplicada remotamente e não substitui a obrigatoriedade de backup e aprovação.

### 10.3 Pendências que impedem publicação

- Publicação e aplicação remota de `0004`–`0010` exigem autorização explícita; nenhuma promoção de versão,
  mudança de tráfego, segredo, DNS ou billing foi executada.
- ADR-0005, ADR-0008, D-11, D-13 e D-14 seguem pendentes, assim como a política de retenção de
  `operation_results` e a medição de CPU p95/cotas reais em produção.

---

## 11. Entrega 22 — preparação final sem publicação

Esta seção registra apenas trabalho local. O estado remoto não foi reconfirmado; o baseline da Entrega 20 continua
sendo a única evidência histórica autorizada (`0000`–`0003` aplicados, `0004`–`0010` pendentes).

- **Ordem de aplicação:** migrações `0004`–`0010` **antes** da publicação do Worker atual. Não há mudanças
  contract em `0004`–`0010`, mas o código atual não opera silenciosamente sobre `0003`. Plano completo em
  [`PRODUCTION_MIGRATION_PLAN.md`](PRODUCTION_MIGRATION_PLAN.md).
- **Backup:** backup preventivo obrigatório, com allowlist de 44 tabelas e verificação de checksum/manifesto antes
  de qualquer migração remota. Restore de Worker não reverte D1; restauração de banco é decisão separada.
- **Observação pós-publicação:** usar o painel free para CPU p50/p95/p99 e agregados de requisições/erros; logs
  estruturados por `requestId` para correlação. Não criar token de Analytics, Logpush pago, serviço externo ou
  carga artificial. Inventário em [`OBSERVABILITY.md`](OBSERVABILITY.md).
- **Checklist e classificação:** [`RELEASE_READINESS.md`](RELEASE_READINESS.md). Publicação permanece
  **bloqueada por decisão humana e por evidência**; custo recorrente **R$ 0** no plano Free.
- **Validação local:** `format:check`, lint e typecheck verdes; 448 testes (136/27/89/196), integração 48/48,
  sondas locais 6/6, drill 44 tabelas/57 linhas com 11/11 triggers e 6 casos negativos, `db:generate` sem drift,
  build `720,42 kB / 189,64 kB gzip`, `deploy:check` OK, dry-run `2659,11 KiB / 465,39 KiB gzip` e
  `npm audit --audit-level=high` com 0 high/critical (8 moderados dev-only). Detalhes em
  [`RELEASE_READINESS.md`](RELEASE_READINESS.md) §6.

---

## 12. Entrega 23 — atualização do plano sem publicação

- A migração aditiva `0011_idempotency_no_replace.sql` entra na sequência após `0010`; o estado final passa a ter
  **13 triggers**. Nenhuma migração anterior foi reescrita e o plano remoto segue exigindo autorização explícita.
- Gaps G1–G5 foram corrigidos apenas no código local, com testes de regressão; não houve deploy, promoção de tráfego,
  segredo, DNS, billing, escrita remota ou medição de produção.
- Validação local da Entrega 23: 468 testes, integração 51/51, drill 44 tabelas/57 linhas com 13/13 triggers,
  `db:generate` sem drift, build verde, `deploy:check` com config sintética e `npm audit --audit-level=high` sem
  high/critical. Registro em [`RELEASE_READINESS.md`](RELEASE_READINESS.md) §6.
