# Prontidão de release — Entrega 22

- **Status:** avaliação local; **publicação não autorizada**.
- **Data:** 2026-11-23.
- **Classificação final:** **BLOQUEADO POR DECISÃO HUMANA E POR EVIDÊNCIA**.
- **Escopo:** preparar dossiês, governança, observabilidade sem custo, plano de migração, sondas locais
  adversarial e documentação. Nenhum deploy, promoção de versão, migração remota, escrita remota, segredo, DNS,
  billing, commit, push, PR, purge ou deleção foi executado.
- **Baseline remoto:** somente o histórico da Entrega 20 (`0000`–`0003` aplicados; `0004`–`0009` pendentes;
  `0010` criada localmente na Entrega 21). O estado remoto **não** foi reconfirmado.

## 1. Resumo executivo

| Área | Situação | Bloqueio |
| --- | --- | --- |
| Código e schema locais | Coerentes; `0010` alinha índices sem reescrever migrações aplicadas | Nenhum para uso local |
| Validação local | Verde nos comandos listados em §6 | Nenhum |
| Migração remota | Plano sequencial e simulação `0003 → 0010` prontos | **Autorização humana** + verificação autorizada do estado atual |
| Publicação do Worker | `deploy:check` e dry-run locais válidos | **Autorização humana** |
| CPU p95 e cotas reais | Sem amostra de produção; local não serve como proxy | **Evidência** (uso real publicado) |
| Decisões ADR-0005/0008, D-11/13/14 | Recomendações técnicas registradas, nenhuma aprovada | **Decisão humana** |
| Retenção/purge | Nenhum job implementado; nenhuma política alterada | **Decisão humana** para qualquer mudança |
| Segurança | Nenhuma dependência paga ou serviço externo; gaps conhecidos em §4 | Correção em PR separado, sem aprovação implícita |

## 2. Checklist ordenado de publicação

| # | Item | Status | Evidência / próxima ação |
| --- | --- | --- | --- |
| 1 | Autorização explícita para commit, push, deploy e migração remota | **Não atendido** | Nenhuma autorização concedida. Comandos remotos não executados |
| 2 | Congelar código e garantir que o artefato revisado é o que será publicado | **Não atendido** | Há trabalho local modificado/não commitado; não foi feito commit |
| 3 | Backup preventivo íntegro | **Parcial (local)** | Drill local cobre 44 tabelas/57 linhas com checksum válido; backup remoto não foi feito |
| 4 | Confirmar estado remoto (`d1_migrations`, `sqlite_master`, deployments) | **Não atendido nesta entrega** | Baseline histórico do Entrega 20; nova leitura autorizada necessária |
| 5 | Aplicar `0004`–`0011` em workflow separado, na ordem | **Proposto e simulado** | Ver [`PRODUCTION_MIGRATION_PLAN.md`](PRODUCTION_MIGRATION_PLAN.md) |
| 6 | Verificar estrutura após cada migration e após `0011` | **Proposto** | 50 tabelas de domínio, 13 triggers, 186 índices distintos no schema final |
| 7 | Validar build, testes, lint, typecheck, format e dry-run | **Atendido localmente** | Ver §6 |
| 8 | Revisar segurança e privacidade | **Atendido localmente; G6 permanece aberto** | Ver §4; G1–G5 corrigidos na Entrega 23 |
| 9 | Observabilidade pronta para acompanhar publicação | **Parcial** | Logs estruturados e painel free disponíveis; sem CPU p95/cotas medidos |
|10 | Decisões pendentes resolvidas | **Não atendido** | Cinco decisões continuam propostas; ver dossiê |
|11 | Smoke pós-publicação e janela de monitoramento | **Não executado** | Somente plano; sem carga artificial |
|12 | Rollback de Worker e recuperação de banco compreendidos | **Documentado** | Rollback de Worker não reverte D1; restauração exige decisão separada |

## 3. Sequência recomendada (somente após autorização)

1. Confirmar decisões de produto que afetam escopo (D-11), retenção (D-13/`operation_results`) e arquitetura
   (ADR-0005/0008/D-14).
2. Fazer commit/push do artefato revisado; registrar commit exato.
3. Gerar backup preventivo remoto com allowlist de 44 tabelas; validar checksum e manifesto.
4. Reler estado remoto somente leitura; confirmar `0000`–`0003`.
5. Aplicar migrações `0004` → `0010` em workflow separado, com verificação após cada arquivo.
6. Publicar o Worker somente após a verificação estrutural final; sem promoção parcial de tráfego.
7. Executar smoke permitido (`/health`, headers, rotas protegidas com conta de teste autorizada) e observar logs
   por `requestId`, taxa de `5xx`, `429` e `DEPENDENCY_UNAVAILABLE`.
8. Medir CPU p95/cotas em **uso real**, sem carga artificial; se a amostra for insuficiente, manter gate aberto.

## 4. Checklist de segurança e gaps conhecidos

- [x] Toda entrada validada com Zod; toda saída por DTO allowlist (coberto por suítes existentes).
- [x] Mutação + `audit_log` no mesmo `db.batch()`; sem transação interativa.
- [x] Sessão/CSRF em rotas autenticadas; `rate_limits` com hash de IP; logs sem PII.
- [x] CSP na SPA e defesa em profundidade na API JSON; nenhuma proteção relaxada.
- [x] Nenhuma dependência paga, IA externa, R2 obrigatório, token ou segredo novo.
- [x] Nenhum purge, deleção, expiração ou alteração de retenção implementada.
- [x] **Gap G1:** `0011_idempotency_no_replace.sql` cobre `INSERT OR REPLACE` em reservas/resultados; repetição
        legítima usa `INSERT ... SELECT ... WHERE NOT EXISTS`.
- [x] **Gap G2:** `sanitizeAuditJson` remove texto livre e limita `title`/strings em todo snapshot gravado por
        `auditStatement`.
- [x] **Gap G3:** `CF-Connecting-IP` é validado como IP literal; sem origem confiável em produção o limitador falha
        fechado com `503 DEPENDENCY_UNAVAILABLE`. Nunca há `ipHash = ''`.
- [x] **Gap G4:** reserva, `claim`, mutação, auditoria e resultado passaram ao mesmo `db.batch()`. Reserva órfã
        legada continua recusada com `409` para evitar duplicação; diagnóstico, motivo da não recuperação automática
        e procedimento manual em [`DATA_GOVERNANCE.md`](DATA_GOVERNANCE.md) §3.2.
- [x] **Gap G5:** `constraint` → `409 CONFLICT`; `unavailable`/`execution` → `503 DEPENDENCY_UNAVAILABLE`; demais →
        `500 INTERNAL_ERROR`. Log `data_store_failure` sem mensagem, SQL ou valores.
- [ ] **Gap G6:** CPU p95/cotas reais e estado remoto atual sem evidência.

G1–G3 e G5 foram corrigidos localmente na Entrega 23 com testes de regressão; G4 recebeu investigação adicional e
documentação operacional na Entrega 24, sem recuperação automática (§3.2 de `DATA_GOVERNANCE.md`). A classificação
final está na §9. G6 depende de autorização para leitura/medição em ambiente publicado.

## 5. Cenários adversariais locais

| ID | Cenário | Resultado | Classificação |
| --- | --- | --- | --- |
| A1 | Oito leituras concorrentes nos dashboards com maior custo | Todas `200`; ≤ 5 statements; ≤ 1 `batch`; zero `exec()` | **Passou localmente** |
| A2 | Health, CSRF e 404 sob limitador central | Health fez 1 `prepare`; CSRF/404 fizeram 0; `rate_limits` inalterado | **Passou localmente** |
| A3 | 11 requisições concorrentes de setup com a mesma origem | Exatamente um `429`; sessão em outra origem continuou `200` | **Passou localmente** |
| A4 | D1 substituído por proxy que falha | Health `503 db=unavailable`; rota protegida `>= 500` sem vazar mensagem sintética; recuperação `200` | **Passou localmente; ver G5** |
| A5 | Interrupção simulada entre `0005` e `0006` na sequência `0003 → 0010` | Dados, reservas, resultados e auditoria preservados; índices finais presentes | **Passou localmente** |
| A6 | Código atual sobre schema `0003` | Falha explícita `>= 500`; nenhum dado alterado | **Passou localmente** |
| A7 | `DELETE` em `operation_results` | Rejeitado pela trigger append-only | **Passou localmente** |
| A8 | Hash de idempotência divergente / replay | `409` para hash diferente; replay byte a byte com `Idempotent-Replayed: true` | **Passou (suítes existentes)** |
| A9 | Purge/expiração automática | Nenhum job, cron ou `DELETE` automático existe | **Não aplicável por decisão** |
| A10 | Worker antigo real sobre schema `0010` | Compatibilidade verificada por DDL/snapshots, sem binário antigo real | **Bloqueado por evidência** |
| A11 | Estado remoto atual | Não consultado nesta entrega | **Bloqueado por autorização/evidência** |
| A12 | CPU p95 e cotas em produção | Sem medição representativa | **Bloqueado por evidência** |

## 6. Validação local

Comandos executados sob **Node 24.22.3** em 2026-11-23. Os números abaixo são o registro consolidado da execução
local; nenhum deles foi obtido em ambiente publicado.

| Comando | Resultado |
| --- | --- |
| `npm run format:check` | verde |
| `npm run lint` | verde |
| `npm run typecheck` | verde |
| `npm test` | **480 testes**: domínio 136, shared 27, web 95, API 222; 40 arquivos na API |
| `npm run test:integration` | **51/51** (13 arquivos) |
| `npm test -w @personal-os/api -- --run test/release/local-probes.test.ts` | **6/6** (Entrega 23; suíte inalterada na Entrega 24) |
| `npm run test:e2e` | **13 passados/1 skip** (ambiente local isolado, Entrega 24) |
| `npm run backup:drill` | **44 tabelas/57 linhas**, **13/13 triggers**, 0 FKs inválidas, 9 etapas, SHA-256 `12c6c66eb31ef5b153286b3e760c4ce77331f9d297d2ddf1e41768a1872aa13f`, checksum de ida e volta igual |
| `npm run db:generate` | `No schema changes, nothing to migrate` |
| `npm run build` | `724,69 kB / 190,28 kB gzip`; CSS `33,30 kB / 6,43 kB gzip`; ECharts lazy `516,24 kB / 174,78 kB gzip`; precache 15 entradas/1315,75 KiB |
| `npm run deploy:check -- /tmp/opencode/deploy-dry-run.toml` | OK (config sintética; secreto real não foi lido) |
| `npx wrangler deploy --dry-run --config /tmp/opencode/deploy-dry-run-abs.toml` | OK; **2692,95 KiB / 467,89 KiB gzip**; `--dry-run` não cria versão nem altera tráfego |
| `npm audit --audit-level=high` | **0 high/critical**; 8 moderados dev-only |

**Correção local de teste:** `apps/api/test/intelligence/intelligence-api.test.ts` tinha expectativas que só
valiam quando "hoje" não era segunda-feira (`window.from = weekStart(today) - 21` e série com exatamente quatro
pontos). Em 2026-11-23, uma segunda-feira, a API devolveu corretamente a janela móvel de 28 dias terminando hoje
(`2026-10-27 → 2026-11-23`) e cinco semanas calendário, com a primeira lacuna `null`. A expectativa foi corrigida
para o contrato de janela móvel e para lacunas `null`, sem alterar código de produção. A suíte focada passou 6/6.

E2E foi reexecutado na Entrega 24 em ambiente local isolado (`/tmp/opencode/browser-env`), com servidor Wrangler
encerrado ao final: **13 passados/1 skip** (o skip é o projeto Firefox da suíte de autenticação com passkey). Nenhum
comando acima publicou, migrou ou escreveu em ambiente remoto. `wrangler deploy --dry-run` não cria versão nem altera
tráfego.

**Atualização da Entrega 23 (execução local em 2026-11-23):** `format:check`, lint e typecheck verdes; `npm test`
com **468 testes** (domínio 136, shared 27, web 89, API 216; 39 arquivos na API); `npm run test:integration`
**51/51** (13 arquivos); testes focais G1–G5 **20/20**; `npm run backup:drill` com **44 tabelas/57 linhas**,
**13/13 triggers**, 0 FKs e checksum de ida e volta igual; `db:generate` sem drift; `npm run build` verde;
`deploy:check` verde com config sintética gerada em `/tmp/opencode/deploy-dry-run.toml` (o arquivo de produção local
preexistente foi preservado); `npm audit --audit-level=high` sem high/critical (8 moderados dev-only). Nenhum
comando publicou ou escreveu em ambiente remoto.

**Atualização da Entrega 24 (execução local em 2026-11-23):** `format:check`, lint, typecheck e build verdes;
`npm test` com **480 testes** (domínio 136, shared 27, web 95, API 222; 40 arquivos na API);
`npm run test:integration` **51/51** (13 arquivos); E2E local isolado **13 passados/1 skip**; `backup:drill`,
`db:generate`, `deploy:check` com config sintética e `npm audit --audit-level=high` reexecutados no fechamento (resultados
na tabela acima). Nenhuma migration, segredo, config de produção, dado remoto ou configuração de infraestrutura foi
alterado. A config preexistente `apps/api/wrangler.production.toml` foi preservada; o servidor local de E2E foi
encerrado ao final.

A entrega funcional priorizada foi: limite de tópico de estudo alinhado ao contrato (192 caracteres, sem truncamento e
com compatibilidade legada), reservas órfãs investigadas sem limpeza e com procedimento manual documentado, dashboard
com cobertura explícita de dados e sem rótulos enganosos, navegação com um único item ativo, link profundo da próxima
ação e continuidade Inteligência → Estratégia → Planejamento, além de correções de contraste, foco e alvos tocáveis.

## 7. Documentos produzidos

- [`DELIVERY_22_DECISION_DOSSIER.md`](../decisions/DELIVERY_22_DECISION_DOSSIER.md) — cinco decisões pendentes com
  13 pontos de evidência cada.
- [`DATA_GOVERNANCE.md`](DATA_GOVERNANCE.md) — classes, ciclo de vida, auditoria, idempotência, replay, backup e
  alternativas A–D.
- [`OBSERVABILITY.md`](OBSERVABILITY.md) — inventário de sinais, matriz operacional, estratégia free e limites.
- [`PRODUCTION_MIGRATION_PLAN.md`](PRODUCTION_MIGRATION_PLAN.md) — matriz por migration, ordem, interrupção e
  recuperação.
- [`RELEASE_READINESS.md`](RELEASE_READINESS.md) — este documento.

## 8. Decisões que ainda precisam de você

| ID | Decisão | Recomendação técnica (não aprovada) |
| --- | --- | --- |
| ADR-0005 | Identidade, tempo e dinheiro | Aceitar com ressalvas documentadas |
| ADR-0008 | Agregações e limites D1 | Diferir condicionalmente com gatilhos mensuráveis |
| D-11 | Indicadores do dashboard v1 | Formalizar 8 sinais já existentes; domínio sensível desabilitado por padrão |
| D-13 | Retenção de auditoria | Manter indefinida até decisão; se aprovada, preferir retenção por classe |
| D-14 | TanStack Query + react-hook-form | Diferir até evidência de bugs/estado; manter hooks locais |
| R1 | `operation_results` | Manter A até decisão; C se houver política de redução |
| R2 | Publicação/migrações remotas | Autorizar somente após checklist §2 e backup válido |
| R3 | Medição de CPU p95/cotas | Permitir observação em uso real; sem carga artificial |

## 9. Classificação final

**G1, G2, G3 e G5: CONCLUÍDAS no escopo local (Entrega 23; reafirmado na Entrega 24).** Cada gap tem teste de
regressão e evidência de execução. **G4: PARCIALMENTE CONCLUÍDA** — o lote é atômico para operações novas, mas reservas
órfãs de versões anteriores seguem em `409` e exigiriam decisão humana para limpeza; a Entrega 24 investigou a
recuperação automática, rejeitou-a com base no modelo de dados e documentou apenas o procedimento manual
(`DATA_GOVERNANCE.md` §3.2). **G6 e demais itens dependentes de ambiente publicado: BLOQUEADOS POR DECISÃO HUMANA OU
POR EVIDÊNCIA.** ADR-0005, ADR-0008, D-11, D-13 e D-14 continuam **não aprovados** e não foram presumidos. Não há
autorização para publicar, aplicar migrações remotas, alterar retenção, aprovar decisões pendentes ou medir produção.
Custo recorrente permanece **R$ 0** no Cloudflare Free; nenhum segredo, dado real ou configuração remota foi alterado.
