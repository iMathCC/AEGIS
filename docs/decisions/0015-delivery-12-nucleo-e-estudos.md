# ADR-0015 — Núcleo de dados e evolução de Estudos (Entrega 12)

- **Status:** Aceito no escopo local da Entrega 12; decisão da entrega, não aprovação de ADRs/decisões pendentes; sem deploy
- **Data:** 2026-11-21
- **Relacionados:** [ADR-0005](0005-identidade-tempo-dinheiro.md), [ADR-0008](0008-agregacoes-e-limites-d1.md), [ADR-0013](0013-modelo-central-estudos.md), [ADR-0014](0014-playwright-e2e.md), `DATA_MODEL`, `API_CONTRACTS`, `ROADMAP`

## Contexto

A Entrega 12 consolida o núcleo de dados e evolui o módulo de Estudos sobre o schema já implementado na migração `0003`. O objetivo é expor metas e indicadores derivados sem criar tabelas, sem aplicar migração em produção e sem aprovar decisões estratégicas que continuam pendentes: ADR-0005 (identidade, tempo e dinheiro), ADR-0008 (agregações materializadas), D-11 (indicadores do dashboard), D-13 (retenção de auditoria) e D-14 (`@tanstack/react-query`/`react-hook-form`).

As alterações são locais: contratos em `packages/shared`, regras puras em `packages/domain`, serviços/endpoints em `apps/api`, interface em `apps/web` e metadados do Drizzle. Nenhuma migração SQL aplicada foi editada.

## Decisão (escopo local da Entrega 12)

1. **Contratos primeiro.** `localDate` valida datas de calendário reais (`2026-02-30` é rejeitado). `listSessionsQuerySchema`, `seriesQuerySchema`, `goalsQuerySchema` e `dashboardStudiesQuerySchema` usam `.strict()`; `courseId` existe em sessões, série e dashboard, mas não em metas (que pertencem à área), e `series` aceita `granularity=week`. Novos schemas descrevem metas, progresso, tempo por curso, deltas e a resposta estendida do dashboard; tipos como `GoalDto` e `StudiesDashboardData` são reutilizados por API e frontend. O `comparison` do dashboard expõe apenas os três deltas, sem os resumos completos do domínio.
2. **Metas sem nova tabela.** `goals` e `goal_metrics` (migração `0003`) passam a ser usados por Estudos: `source_id = 'src_manual'`, `progress_mode = 'metrics'`, `goal_metrics.baseline_value = 0`, `target_value = targetMinutes` em minutos, `direction = 'increase'` e `weight = 1`. O progresso é derivado sob demanda por `GOAL_PROGRESS_ALGORITHM = 'goal-minutes-progress-v1'`; não há tabela de progresso nem gravação de resultado calculado. `goal_metrics` não possui coluna de proveniência própria: a origem vem de `goals.source_id`.
3. **Regras do progresso e da comparação.** Progresso é ponderado por `weight`, limitado a 0–100% e `null` quando faltam dados; `status = 'achieved'` resulta em 100% e `cancelled`, em dados indisponíveis. A comparação usa o período imediatamente anterior, de mesma duração e sem sobreposição; `changePercent` é `null` quando a base anterior é zero, sem inventar percentual. Séries mantêm lacunas como `null`.
4. **Fuso no contexto da API.** `apiContext` expõe `userTimezone` a partir da conta autenticada, sanitizado com `assertIanaTimezone` (valor legado inválido cai em UTC); o serviço de Estudos consome esse valor em vez de acessar o repositório de auth. O setup da Entrega 3 ainda aceita texto livre para `timezone` — endurecer essa entrada exigiria alterar autenticação e fica fora desta entrega. `timezone` por registro permanece como na Entrega 5 (ADR-0013) e o fuso do Worker nunca é usado para "hoje".
5. **Endpoints e auditoria.** `GET/POST /studies/goals` e o dashboard ampliado respeitam sessão, CSRF, Zod, DTOs allowlist e idempotência de criação. Meta + vínculo + `audit_log` entram no mesmo `db.batch()`; snapshots não contêm notas, tokens ou texto sensível (o `title`, dado interno, permanece no snapshot, como em cursos/sessões). Título repetido usa o índice único existente e retorna `409`, inclusive na corrida concorrente traduzida de `UNIQUE constraint failed` no `executeIdempotent` (na 12.1); o formulário gera nova `Idempotency-Key` após erro para não prender o retry na reserva append-only. O filtro de curso altera resumo, série e `byCourse`, mas **não** o progresso das metas: quando há filtro, as observações das metas são lidas sem ele. O dashboard executa 4 consultas no serviço e até 2 adicionais com `courseId`, além das 2 de contexto (sessão e fuso), totalizando no máximo 8.
6. **Gráficos sem custo nem bundle inicial.** ECharts 6.1.0 (Apache-2.0, gratuito) entra como dependência do app web com imports seletivos (`echarts/core`, Line/Bar, Grid/Tooltip, CanvasRenderer), wrapper lazy e `animation: false`. Nenhuma biblioteca paga, serviço externo ou segredo foi adicionado. Na 12.1 confirmou-se que os cinco módulos registrados são usados e que não há `modulepreload` do ECharts no HTML; a única antecipação é o precache do service worker (~172 kB gzip), cuja mudança envolve trade-off de offline e depende de decisão humana — mantida como ressalva.
7. **Metadados do Drizzle sem tocar no SQL aplicado.** `_journal.json` passou a registrar `0003` e `meta/0003_snapshot.json` foi criado; `db:generate` foi validado sem diff conflitante. O drift pré-existente (`idx_audit_request_entity` presente no SQL `0003`, ausente no schema Drizzle) foi mantido e não foi tratado como correção nesta entrega.
8. **Sem publicação.** Nenhuma migration foi aplicada em produção, nenhum deploy foi executado e nenhum dado real foi alterado. Verificação local da Entrega 12 concluída: `npm run check` (166 testes), `npm run test:integration` (24), `wrangler deploy --dry-run`, migrações do zero/upgrade com `foreign_key_check` limpo e `db:generate` sem diff. Bundle inicial 133,34 kB gzip; chunk lazy do ECharts 174,78 kB gzip, abaixo do critério de 300 kB gzip. Os resultados finais da revisão 12.1 (incluindo as correções abaixo) estão registrados no relatório de entrega e no ADR-0015, seção “Revisão 12.1”.

10. **Sinalização de truncamento (revisão 12.1).** Séries, metas e dashboard passaram a expor `truncated: boolean`, calculado no serviço com `LIMIT + 1` (`splitTruncatedRows`/`loadSamples`), sem `COUNT(*)`, sem migration e sem alterar o teto de 10.000 linhas processadas. A UI exibe aviso de dados parciais. Motivo: a ordem ascendente (`local_date ASC, id ASC`) descarta justamente as observações **mais recentes** quando o volume excede o limite, distorcendo progresso e comparação. Nenhuma agregação materializada foi introduzida — ADR-0008 continua proposto.

## Revisão 12.1 (somente local)

Revisão final das entregas 3, 4, 5, 6 e 12. Mantém-se o escopo local: **nenhum deploy, migration remota, segredo ou dado de produção foi alterado**. Resultado das fases:

| Fase | Conclusão |
| --- | --- |
| A — arquitetura/ADRs | Entregas 3, 4, 5, 6 e 12 coerentes com a documentação; divergências apenas documentais em README/ROADMAP (corrigidas na 12.1). ADR-0015 mantido como decisão local. ADR-0005, ADR-0008, D-11, D-13 e D-14 **permanecem pendentes**, sem aprovação por consequência. |
| B — vulnerabilidades | 8 moderadas classificadas individualmente como **risco aceitável documentado**: todas dev-only (`npm audit --omit=dev` → 0); correções oferecidas são downgrades major. Sem `npm audit fix --force`. |
| C — bundle | ECharts é lazy com imports seletivos e nenhum módulo registrado sem uso; sem preload no HTML. Ressalva: precache do SW (~172 kB gzip) depende de decisão humana (trade-off offline). |
| D — limite de observações | Risco real confirmado e corrigido com `truncated` via `LIMIT + 1`; teste de regressão com 10.001 observações. |
| E — segurança | Sem regressão nas áreas revisadas. `UNIQUE` concorrente agora retorna `409`; formulário regenera `Idempotency-Key` após erro. Título no snapshot é risco baixo aceitável. |
| F — regressão | Bateria completa executada; números no relatório de entrega. |
| G — publicação | Plano de deploy/rollback preparado em `docs/operations/deploy.md`, **não executado**. |

## Alternativas consideradas

| Alternativa | Motivo da não adoção nesta entrega |
| --- | --- |
| Nova tabela para progresso de metas | `goal_metrics` + observações já representam o alvo e o histórico; evita duplicação derivada e nova migration |
| Gravar percentual calculado | Resultado derivado pode mudar com correções; manter `null` quando faltam dados evita número enganoso |
| Percentual `0` quando a base anterior é zero | Base ausente ou zerada não define variação; `null` é explícito no contrato |
| Importar ECharts inteiro ou biblioteca paga de gráficos | Aumentaria o bundle inicial; imports seletivos + lazy atendem ao orçamento sem custo |
| Buscar `users.timezone` dentro do módulo de Estudos | Acoplaria o módulo ao repositório de auth; o contexto comum da API já traz o fuso sanitizado |
| Editar SQL `0003` ou o schema Drizzle para remover o drift | Migração aplicada é imutável; corrigir o drift exige decisão e nova migração, fora desta entrega |

## Consequências

**Positivas:** metas e indicadores passam a ser rastreáveis até observações reais; contratos compartilhados reduzem divergência API/web; gráficos não entram no bundle inicial; nenhum custo, segredo ou serviço externo novo.

**Negativas/riscos:** cálculo sob demanda de séries e metas depende do limite de 10.000 observações e do orçamento de queries; desde a 12.1 o truncamento é sinalizado ao cliente, mas análises ainda são parciais acima do teto (sem agregados aprovados); `users.timezone` aceito como texto livre no setup da Entrega 3 é sanitizado para UTC no contexto da API; o chunk do ECharts (516,24 kB bruto) dispara aviso do Vite embora seja lazy e esteja em 174,78 kB gzip, e o precache do SW antecipa ~172 kB gzip; CPU p95 em produção segue sem medição; o drift do Drizzle permanece documentado.

**Não aprovado por esta decisão:** ADR-0005, ADR-0008, D-11, D-13 e D-14 continuam pendentes de decisão humana separada.

## Critérios de revisão

- Aprovação humana de ADR-0005/ADR-0008 ou de D-11/D-13/D-14.
- Consultas de dashboard atingindo 10.000 observações ou ultrapassando 8 queries.
- Necessidade de agregados materializados, cron ou retenção de auditoria.
- Bundle de gráficos acima de 300 KB gzip ou CPU acima do orçamento.
- Mudança de fuso da conta com impacto em relatórios históricos.
- Decisão futura de corrigir o drift do `idx_audit_request_entity` com nova migração.
