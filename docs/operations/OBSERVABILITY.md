# Observabilidade sem custo recorrente — Entrega 22

- **Status:** inventário local e plano operacional; **não** é medição de produção.
- **Data:** 2026-11-23.
- **Método:** código, configuração versionada e testes locais como evidência primária. Nenhuma consulta
  remota, `wrangler tail`, painel da Cloudflare, token de Analytics, deploy ou carga em produção foi executado
  nesta entrega.
- **Relação com decisões:** a lista de indicadores de produto abaixo é a proposta D-11 registrada em
  [`DELIVERY_22_DECISION_DOSSIER.md`](../decisions/DELIVERY_22_DECISION_DOSSIER.md) §4; **não foi aprovada**.
  Os indicadores operacionais existem no código, mas não inferem CPU p95 nem cotas reais.

## 1. Fontes implementadas

| Fonte | Onde | Campos / comportamento | Limite de uso |
| --- | --- | --- | --- |
| Log de requisição | [`observability.ts`](../../apps/api/src/middleware/observability.ts) e [`app.ts`](../../apps/api/src/app.ts) (`app.use('/api/v1/*', requestLogging)`) | Uma linha JSON por requisição `/api/v1/*`: `level`, `event: api_request`, `requestId`, `method`, `path` sem query, `status`, `durationMs` e `code` quando há erro de domínio/HTTP | `durationMs` é `Date.now()` de parede; não é CPU faturável |
| Eventos de segurança | [`error.ts`](../../apps/api/src/middleware/error.ts) + `securityLogFields` | `auth_failure` ou `dependency_unavailable` com `requestId`, caminho sem query, `status`, `code`; `429` e falhas de autenticação entram nessa classe | Não contém cookies, tokens, corpo, IP bruto ou User-Agent |
| Erro não tratado | [`error.ts`](../../apps/api/src/middleware/error.ts) | `message: unhandled_error`, `requestId`, `errorName`; sem stack, SQL ou dados do usuário | Correlacionar com a linha `api_request` pelo `requestId` |
| Health | `GET /api/v1/health` | Resposta sem autenticação; faz uma sonda explícita no D1 e expõe `db: unavailable` quando falha | Monitoramento externo é decisão futura; nenhum serviço externo foi contratado |
| Configuração Wrangler | [`wrangler.toml`](../../apps/api/wrangler.toml) `[observability]` | `enabled = true`, `head_sampling_rate = 1`, `redact_query_string = true`, `issues`, `logs` com `persist = true`, `invocation_logs = false`, `traces = false` | Modelo de produção com placeholders; a config efetiva é gerada por `deploy:prepare` e validada por `deploy:check`. Não foi lida no remoto nesta entrega |
| Explorer local do Wrangler | [`local-measurements.md`](local-measurements.md) | Spans locais agregados por `trace_id`: latência HTTP e contagem de spans D1 | Válido somente para `wrangler dev --local`; não se aplica ao ambiente publicado |
| Testes de orçamento e sondas locais | [`query-budget.test.ts`](../../apps/api/test/db/query-budget.test.ts), [`rate-limit-central.test.ts`](../../apps/api/test/auth/rate-limit-central.test.ts), [`local-probes.test.ts`](../../apps/api/test/release/local-probes.test.ts) | Contam `prepare`/`batch`/`exec`, concorrência, exceções de limite e recuperação de D1 | Instrumentação somente de teste; não mede cotas do D1 remoto |

> [`ARCHITECTURE.md`](../ARCHITECTURE.md) §11 descreve `rows_read/rows_written` e `job_runs` como parte do
> desenho de observabilidade. **Esses campos/tabelas não existem na implementação atual**: não há cron, filas,
> `job_runs`, `metric_daily` nem agregação materializada (ADR-0008 continua pendente). As contagens de consultas
> vêm de instrumentação local/teste e de spans do explorer local, não do log de produção.

## 2. Matriz de indicadores operacionais

| # | Indicador | Fonte atual | Agregação possível | Uso | Classificação |
| --- | --- | --- | --- | --- | --- |
| O1 | Volume por `method`/`path`/`status`/`code` | `api_request` | Contar linhas por janela; agrupar por rota sem query | Detectar picos de `429`, `401`, `5xx` e erros de negócio | Disponível; sem custo adicional |
| O2 | Distribuição de `durationMs` por rota | `api_request` | p50/p95 **de wall-clock local da requisição** | Comparar mudanças de código em ambiente publicado | Disponível, mas **não é CPU p95** |
| O3 | Falhas de autenticação e dependência | `auth_failure`, `dependency_unavailable` | Contar por `code` e janela | Correlacionar incidentes de sessão/D1 com `requestId` | Disponível |
| O4 | Erros não tratados | `unhandled_error` | Contar por `errorName` | Sinalizar regressão sem expor stack/SQL | Disponível |
| O5 | Disponibilidade do D1 pelo health | `/api/v1/health` | Proporção de respostas `200` vs `503` em sondas | Verificar dependência antes de publicar/rollback | Disponível localmente; monitor externo não adotado |
| O6 | Consumo do limite de requisições | `429` em `api_request`; `rate_limits` apenas em diagnóstico local | Taxa de `429` por janela/rota | Avaliar abuso ou regra mal calibrada | Indireto em produção; a tabela não é lida por rotas de log |
| O7 | Statements por requisição | Testes com proxy `DB` e explorer local | `prepares + batchSize`, `batches`, `execs` | Impedir regressão do teto de ~8 consultas | Somente local/teste; **não há `rows_read/rows_written` em produção** |
| O8 | Estado de migração/schema | Testes `0000 → 0010` e simulação de interrupção |journal Drizzle, contagem de índices/triggers | Planejar aplicação e detectar incompatibilidade código/schema | Somente local nesta entrega; remoto é baseline histórico da Entrega 20 |

### 2.1 O que não deve ser inferido destes indicadores

- `durationMs` inclui espera por I/O e overhead do runtime; não é CPU time nem p95 faturável.
- Nenhum indicador atual informa `rows_read`, `rows_written`, CPU por rota, cota diária do D1 ou volume de
  Workers Logs. A única fonte válida para CPU p95 é o painel **Metrics → CPU Time per execution** da Cloudflare
  (ou GraphQL `workersInvocationsAdaptive`, se houver credencial já autorizada), conforme
  [`deploy.md`](deploy.md) §7.8.
- Amostra sintética, health check ou `wrangler dev` não fecha o gate de CPU p95/cotas. O estado permanece
  **BLOQUEADO POR EVIDÊNCIA** até uso real publicado.
- O log não contém IP bruto; o hash de IP em `rate_limits`/`audit_log` não deve ser correlacionado a pessoas em
  relatórios de observabilidade.

## 3. Estratégia no plano Free (R$ 0)

1. **Painel nativo da Cloudflare:** consultar CPU p50/p95/p99, contagem de requisições e erros em
   **Workers & Pages → `personal-os` → Metrics**. Não criar token, plano pago, Logpush externo nem projeto de
   observabilidade de terceiros.
2. **Workers Logs:** usar logs de console já estruturados e retenção/free documentada em
   [`ARCHITECTURE.md`](../ARCHITECTURE.md) §11. Antes de depender de limites/publicidade, rever
   [Observability pricing](https://developers.cloudflare.com/observability/pricing/) — a própria arquitetura
   registra mudança de preço prevista para dez/2026. Nenhum dado de custo foi verificado remotamente.
3. **`wrangler tail`:** somente em janela curta de depuração, com autorização explícita e sem PII. Comandos que
   leem logs remotos não foram executados nesta entrega.
4. **Alertas:** nenhum serviço externo de monitoramento foi adotado. `GET /api/v1/health` está preparado para
   monitoramento gratuito opcional, mas a decisão permanece pendente.
5. **Preservação da privacidade:** manter `redact_query_string = true`, `invocation_logs = false`, allowlist de
   campos nos logs e proibição de logar corpo, cookies, tokens, e-mail, valores financeiros ou notas.
6. **Sem job de observabilidade:** não há Cron Trigger, `job_runs`, fila, R2 obrigatório nem agregação
   materializada. Qualquer inclusão exigiria decisão separada e verificação de custo.

## 4. Evidência local da Entrega 22

Comando executado sob Node 24.22.3:

```bash
npm test -w apps/api -- --run test/release/local-probes.test.ts --reporter=verbose
```

Resultado: **6 testes passados**. Cenários e asserts:

| Cenário | Resultado observado | Interpretação |
| --- | --- | --- |
| 8 leituras concorrentes de `/planning/dashboard` e `/intelligence/dashboard` | todas `200`; no máximo 5 statements por requisição, no máximo 1 `batch`, zero `exec()`; o teste emite `local_synthetic_probe` com min/max de latência e máximo de statements | Orçamento resiste à concorrência local; latência é sintética e não vira p95 de produção |
| Health, CSRF e rota não registrada | health fez 1 `prepare`; CSRF e 404 fizeram 0; contagem de `rate_limits` inalterada | Isenções do limitador confirmadas; health paga sonda D1 explícita |
| 11 requisições concorrentes de `/auth/setup/options` com mesma origem | exatamente um `429`; as demais retornaram `409` pela configuração já existente; sessão autenticada em outra origem continuou `200` | Limite atômico por origem sem vazamento para o escopo do usuário |
| D1 substituído por proxy que falha | health `503` com `db: unavailable`; rota protegida `500 INTERNAL_ERROR`; mensagem sintética do proxy não apareceu no corpo; recuperação `200` | Fail-closed e mensagem de erro sem detalhe interno. O log de erro não tratado registra apenas `errorName` |
| Interrupção local entre `0005` e `0006` da sequência `0003 → 0010` | contagens de `goals`, reservas, resultados e auditoria preservadas; consulta legada válida; índices finais presentes; `DELETE` em `operation_results` rejeitado | Atualização aditiva e proteção append-only confirmadas localmente |
| Código atual sobre schema `0003` | rota protegida retornou `>= 500` e o dado sintético permaneceu intacto | Falha explícita; não há operação silenciosa sobre schema desatualizado |

Os números acima são **sondas locais**. Não substituem medição de CPU p95, cotas, latência de rede nem volume de
logs em produção; ver [`local-measurements.md`](local-measurements.md) para o histórico de medições locais.

## 5. Roteiro de observação após autorização de publicação

1. Registrar versão ativa do Worker (`deployments list`) e janela UTC observada.
2. Confirmar no painel free: requisições, erros, CPU p50/p95/p99 e separação por `status` quando disponível.
3. Correlacionar picos de `429`/`5xx` com `requestId` dos logs, sem trazer PII para o relatório.
4. Usar `wrangler tail` por janela curta somente se necessário; parar ao terminar a investigação.
5. Registrar agregados e amostra; classificar como insuficiente se vier de health checks, carga artificial ou
   poucos dias. Manter gate aberto até critério de amostra representativa de [`deploy.md`](deploy.md) §7.8.
6. Nenhuma alteração de configuração de observabilidade, token, plano, retenção ou serviço externo sem decisão
   humana explícita.

## 6. Atualização da Entrega 23 — diagnóstico de falhas do D1

- O evento `data_store_failure` registra apenas `requestId`, `path` sem query, `status`, `code`, `category` e
  `errorName` sanitizado. `errorName` segue o formato `[A-Z][A-Z0-9_]{1,39}`; qualquer outro valor vira
  `UnknownError`. Mensagem original, SQL, valores, cookies e tokens nunca são registrados.
- Categorias: `constraint` → `409 CONFLICT`; `unavailable`/`execution` → `503 DEPENDENCY_UNAVAILABLE`; erro sem
  assinatura de D1 permanece `500 INTERNAL_ERROR` com o log genérico existente.
- A sonda de D1 indisponível passou a observar `503 DEPENDENCY_UNAVAILABLE` em rota protegida, sem vazamento da
  mensagem sintética; CPU p95/cotas reais continuam sem medição representativa.
