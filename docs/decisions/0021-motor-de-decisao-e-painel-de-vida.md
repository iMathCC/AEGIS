# ADR-0021 — Motor de decisão e painel de vida (Entrega 18)

- **Data:** 22/11/2026
- **Status:** Aceito no escopo local da Entrega 18; decisão da entrega, não aprovação de decisões pendentes; sem deploy

## Contexto

As entregas anteriores produzem fatos e sinais em módulos separados: Objetivos, Execução, Planejamento, Dados Pessoais, Inteligência e Revisão. Falta uma camada que una esses sinais em **alertas, recomendações, próxima ação e revisão de desempenho** com explicação verificável (fontes, período, cálculo, confiança e limitações), sem afirmar causalidade e sem executar decisões automaticamente. A Entrega 18 deve ser útil mesmo com dados parciais e não pode introduzir custo recorrente.

## Decisão (escopo local da Entrega 18)

1. **Um único motor puro.** `packages/domain/src/decision.ts` concentra `decisionPeriods`, `assessDataSufficiency`, `analyzeCrossDomain`, `detectDecisionAlerts`, `buildDecisionRecommendations`, `buildNextBestAction`, `comparePeriodMetric` e `buildPerformanceReview`. Reusa `chooseNextAction`, `stableHash`, `daysSinceInstant` e os auxiliares de data de Estudos; não existe segundo motor na API ou na web.
2. **Períodos comparáveis.** Semanas, meses, trimestres e janelas explícitas usam janelas determinísticas de igual duração; quando a janela anterior não é equivalente, a comparação é `insufficient_data` em vez de estimada. Nenhum dado é extrapolado para preencher lacunas.
3. **Evidência antes de conclusão.** Todo alerta, recomendação, análise entre domínios, próxima ação e revisão expõe `explanation` com dado identificado, fontes, cálculo, ausências, período, algoritmo, confiança, limitações e o que **não** se pode concluir. Correlação de Pearson é permitida apenas nos pares do catálogo explicitamente marcados como compatíveis; nos demais a relação é descritiva, com `causality: 'not_claimed'`.
4. **Persistência mínima e aditiva.** A migração `0009_decision_alert_states.sql` cria **uma** tabela para `acknowledged`/`dismissed` de alertas derivados, com `version` otimista, `rule_version`, proveniência, checks e FKs indexadas. Alertas, recomendações e revisões continuam determinísticos e calculados sob demanda; nenhum número oficial é gravado ou decidido automaticamente. Nenhuma migração aplicada foi reescrita.
5. **API única.** `/api/v1/intelligence/{life-dashboard,cross-domain,catalog,alerts,recommendations,next-actions,performance-review}` e `POST /api/v1/intelligence/alerts/:id/{acknowledge,dismiss}` exigem sessão e CSRF, usam Zod `.strict()`, DTOs allowlist, `Idempotency-Key`, `If-Match` com `version`, auditoria atômica em `db.batch()`, paginação por cursor (`limit` ≤ 200) e isolamento por titular. Texto livre, valores financeiros e dados de saúde não entram em logs nem em snapshots de auditoria.
6. **UI integrada e honesta.** Rotas `/inteligencia/vida`, `/inteligencia/alertas`, `/inteligencia/decisoes` e `/inteligencia/revisoes` consomem o mesmo cliente HTTP tipado; campos `null` aparecem como "dados insuficientes", prioridade sugerida nunca altera a declarada automaticamente e nenhum indicador fictício é exibido. Sem ECharts novo.
7. **Nenhuma dependência ou serviço novo.** Não há IA externa, plano pago, segredo, fila, microsserviço, banco adicional nem aumento de custo recorrente.

## Alternativas consideradas

- Motor de decisão na API ou em hooks React: duplicaria regras e impediria testes determinísticos do domínio.
- Persistir alertas, recomendações e revisões calculadas: criaria estado derivado conflitante e exigiria invalidação sem necessidade; apenas a decisão humana (ack/dismiss) precisa sobreviver ao tempo.
- Correlacionar todos os pares entre domínios: geraria números sem unidade comparável e sugeriria causalidade onde só há descrição.
- Novo módulo `decision` separado da API: quebraria a regra de monólito modular e multiplicaria contratos sem ganho.

## Consequências

- Positivas: explicação auditável de ponta a ponta, alertas acionáveis sem mudar dados de domínio, painel útil com dados parciais e custo recorrente R$ 0.
- Negativas: uma tabela e duas rotas de mutação adicionais; cada nova regra de alerta exige teste de domínio e de contrato; a filtragem de alertas depende do período calculado.
- Ressalvas: nenhuma recomendação é executada; a ausência de registro não prova ausência de atividade; CPU p95 em produção, precache do ECharts e rate limit de aplicação permanecem pendências humanas; ADR-0005, ADR-0008 e D-11/D-13/D-14 **permanecem não aprovados**.

## Fora do escopo

Deploy, migração remota, escrita em D1 remoto, Cloudflare, DNS, segredos, billing, promoção/rollback de Worker, IA externa, decisões automáticas e aprovação das decisões humanas pendentes.
