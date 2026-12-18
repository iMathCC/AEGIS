# ADR-0019 — Estratégia e Planejamento Pessoal (Entrega 16)

- **Status:** Aceito no escopo local da Entrega 16; decisão da entrega, não aprovação de ADRs/decisões pendentes; sem deploy
- **Data:** 2026-11-22
- **Relacionados:** [ADR-0005](0005-identidade-tempo-dinheiro.md), [ADR-0008](0008-agregacoes-e-limites-d1.md), [ADR-0016](0016-objetivos-e-estrategia-de-vida.md), [ADR-0017](0017-camada-de-execucao.md), [ADR-0018](0018-inteligencia-e-revisao-semanal.md)

## Contexto

As entregas anteriores registram fatos (Estudos, Objetivos, Projetos, Tarefas) e sinais determinísticos de Inteligência, mas não fecham o caminho entre visão de vida, áreas estratégicas, metas, capacidade, priorização, escolhas e revisão trimestral. A Entrega 16 precisa permitir planejar sem inventar dados: não existe tempo de execução real de tarefas (apenas `estimate_minutes`), não há fontes de finanças/saúde/treino/leitura e nenhuma IA externa pode ser habilitada por padrão.

O projeto declara `node >=24 <25` em `package.json` e `24` em `.nvmrc`; o CI usa `setup-node` com `node-version-file: .nvmrc`. A validação foi executada com Node 24.22.3. Uma tentativa inicial com Node 18 falhou antes de qualquer teste (`styleText` ausente em `node:util`, exigido por Vitest 4/Vite 8/ESLint 10); a causa era o runtime errado, não o código. Nenhuma dependência foi removida ou substituída por isso.

## Decisão (escopo local da Entrega 16)

1. **Modelo aditivo reaproveitado.** A migração `0007_strategic_planning.sql` cria nove tabelas — `life_vision_versions`, `strategic_area_profiles`, `strategic_goals`, `planning_cycles`, `planning_cycle_objectives`, `planning_cycle_reviews`, `capacity_profiles`, `capacity_unavailability` e `planning_scenarios`. Áreas e metas **reais** são reaproveitadas por tabelas de extensão; nenhuma entidade é duplicada. Nenhuma migração aplicada foi reescrita.
2. **Visão versionada.** Cada edição cria uma nova versão com `superseded_by`; a versão anterior é preservada e a transição atômica usa `draft → superseded → active` dentro do mesmo `db.batch()` para respeitar a FK self-reference e o índice único de visão ativa.
3. **Capacidade configurada ≠ observada.** `capacity_profiles` é singleton ativo com `weekly_minutes`, reserva, distribuição por área, indisponibilidades e `preferences_json`. Preferências são texto livre persistido e **não** entram no cálculo. Compromissos usam apenas `estimate_minutes`; tarefas concluídas/canceladas/bloqueadas são ignoradas, cobertura parcial é explícita e capacidade zerada gera aviso em vez de falsa precisão.
4. **Priorização explicável e não executiva.** O motor puro `packages/domain/src/planning.ts` versiona `planning-cycle-v1`, `capacity-allocation-v1`, `strategic-prioritization-v1`, `tradeoff-analysis-v1`, `scenario-simulation-v1` e `quarterly-review-v1`. Prioridade declarada pelo usuário nunca é sobrescrita: `suggestedPriority` é apenas sugestão, com fórmula, pesos, normalização, motivos e limitações documentados.
5. **Cenários isolados.** `simulateScenario` clona o estado lógico, aplica hipóteses explícitas e ignora alvos inexistentes com aviso. `compareScenarios` devolve deltas entre base e cenário. Nenhuma Meta/Projeto/Tarefa/observação real é alterada e nenhuma tarefa é executada. Cenários salvos são hipóteses, não previsões.
6. **Revisão trimestral congelada.** Disponível somente para ciclos concluídos; reflexões pessoais são opcionais. `snapshot_json` é congelado no salvamento; atualizações posteriores mudam reflexões e versão, nunca recalculam o passado silenciosamente.
7. **Inteligência real.** Sinais de alertas, recomendações, cobertura e fontes com dados vêm de `getIntelligenceIntegration`, o mesmo motor da Entrega 15 — não de contagens aproximadas de `audit_log`. Nenhuma recomendação é materializada ou executada.
8. **Superfície.** `/api/v1/planning/*` com sessão, CSRF, Zod `.strict()`, DTO allowlist, `Idempotency-Key`, `If-Match`, auditoria atômica, paginação por cursor e no máximo 8 consultas. UI funcional em `/estrategia`, `/planejamento`, `/ciclos`, `/capacidade` e `/cenarios`, com dados reais, estados vazio/erro/carregando, foco visível e responsividade.

## Alternativas consideradas

| Alternativa | Por que não foi adotada |
| --- | --- |
| Criar tabelas `visions`, `areas_v2`, `goals_v2` | Duplicaria entidades reais e quebraria proveniência; extensões preservam FKs e histórico existentes. |
| Materializar priorizações/projeções em tabela | Não há evidência para `confidence`, exigiria invalidação e poderia sugerir precisão inexistente. |
| Reescrever `0006` para acomodar o novo módulo | Migração aplicada é imutável; `0007` é estritamente aditiva. |
| Permitir que simulação altere tarefas | Viola o princípio de hipótese: cenário não executa trabalho nem modifica fatos. |
| Downgrade de Vitest/ESLint para Node 18 | O projeto já declara Node 24 e o CI usa `.nvmrc`; trocar ferramentas mascararia erro de ambiente. |

## Consequências

- Positivas: visão, capacidade e escolhas passam a ter rastro, versionamento e explicação; simulação não contamina dados reais; auditoria e backup cobrem as nove tabelas novas (allowlist de 31 tabelas).
- Negativas: nove tabelas e um módulo adicional aumentam a superfície de manutenção; não há tempo executado real, então cobertura de estimativas é parcial por construção.
- Riscos: orçamento de 8 consultas nas rotas de composição; ausência de fontes externas mantém áreas desconectadas. Nenhum risco de custo recorrente — permanece R$ 0.

## Critérios de revisão

- Surge fonte real de tempo executado, finanças, saúde, treino ou leitura: reavaliar capacidade observada e limite de confiança.
- Alguém pedir execução automática de recomendação ou persistência de projeção: decisão humana separada e novo ADR.
- Mudança de engine Node, migração destrutiva ou necessidade de serviço pago: parar e pedir aprovação.
