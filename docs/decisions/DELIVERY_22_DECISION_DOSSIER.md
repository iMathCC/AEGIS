# Dossiê de decisões — Entrega 22

- **Status do documento:** proposta técnica; **nenhuma decisão aqui é aprovação**.
- **Data:** 2026-11-23
- **Escopo:** ADR-0005, ADR-0008, D-11, D-13 e D-14 (registradas como pendentes em
  [`ROADMAP.md`](../ROADMAP.md) §8 e no [índice de ADRs](README.md)).
- **Método:** código e testes como evidência primária; documentação das Entregas 20 e 21 como
  evidência histórica. Nenhuma consulta remota foi feita nesta entrega.

> As decisões locais das Entregas 5–21 (ADRs 0013–0021) **não** aprovaram estas cinco decisões.
> Os ADRs 0013–0021 dizem explicitamente o contrário; por exemplo
> [`0013-modelo-central-estudos.md`](0013-modelo-central-estudos.md) §Contexto e item 12.

## 1. Mapa de decisões pendentes

| Decisão | Estado atual (código + docs) | Evidência disponível | Dependências | Risco de não decidir | Opções possíveis |
| --- | --- | --- | --- | --- | --- |
| ADR-0005 — identidade, tempo e dinheiro | Regras já implementadas no código; ADR consta como **Proposto** | [`ids.ts`](../../packages/db/src/ids.ts) (UUIDv7), [`studies.ts`](../../packages/domain/src/studies.ts) (`localDateFor`), [`core.ts`](../../packages/db/src/schema/core.ts) (`currency`, `timezone`), [`life.ts`](../../packages/db/src/schema/life.ts) (`amountCents`), [`0005`](0005-identidade-tempo-dinheiro.md) | D-12 (moeda única), política de mudança de fuso | Regras estáveis no código sem ratificação; divergência futura entre texto e implementação | Aceitar; aceitar com ressalvas; revisar para ULID/epoch/decimal; rejeitar e migrar |
| ADR-0008 — agregações materializadas e limites D1 | **Não implementado**: sem `metric_daily`, `aggregation_queue`, cron ou `job_runs`; leitura sob demanda com limites e `truncated` | `grep` em `apps/api`/`packages` sem objetos agregados; [`0013`](0013-modelo-central-estudos.md) item 10; [`query-budget.test.ts`](../../apps/api/test/db/query-budget.test.ts); [`local-measurements.md`](../operations/local-measurements.md) | Volume real de dados (inexistente em produção até publicação), D-11 | Crescimento silencioso de leitura; decisão tomada por acidente quando o limite estourar | Manter sob demanda com gatilhos; aprovar agregados agora; abordagem híbrida; banco externo (incompatível com R$ 0) |
| D-11 — 6–8 indicadores do dashboard v1 | Dashboard já mostra sinais reais, mas conjunto não foi formalizado; liberdade de produto permanece | [`DashboardPage.tsx`](../../apps/web/src/features/dashboard/DashboardPage.tsx), [`status.ts`](../../apps/web/src/features/dashboard/status.ts), `PRODUCT_SPEC` Q-15, `ROADMAP` §8 | ADR-0008 (orçamento de consultas), políticas de privacidade para finanças/saúde | widgets improváveis de serem auditáveis; escopo aberto e consultas adicionais | Formalizar 6–8 sinais já existentes; definir novos com orçamento; manter aberto |
| D-13 — retenção de auditoria 12 meses | `audit_log` é append-only no banco; **nenhum purge** implementado; documento diz 12 meses, mas isso não é decisão aprovada | [`0001`](../../apps/api/migrations/0001_audit_append_only.sql), [`0002`](../../apps/api/migrations/0002_audit_no_replace.sql), [`0007`](0007-auditoria-e-historico.md), [`DATA_MODEL`](../DATA_MODEL.md) §9 | Política de exportação/backup, aprovação explícita, migração testada | Texto livre em `before/after` retido indefinidamente; risco de privacidade e crescimento | Indefinida; 12 meses com export; retenção por classe; redaction em vez de delete |
| D-14 — `@tanstack/react-query` + `react-hook-form` | **Não adotadas**; `apps/web/package.json` não contém as dependências; hooks locais e validação Zod | [`apps/web/package.json`](../../apps/web/package.json), [`use-dashboard.ts`](../../apps/web/src/features/dashboard/use-dashboard.ts), ADRs 0016/0019 | Orçamento de bundle, bugs reais de estado/formulário, CI | Código manual cresce sem gatilho objetivo; ou dependências adicionadas sem evidência | Adotar ambas; adotar apenas formulários; manter hooks locais com melhorias pontuais |

### 1.1 Evidência histórica vs observação atual

- **Evidência histórica (Entrega 20, somente leitura):** remoto com `0000`–`0003` aplicados,
  `0004`–`0009` pendentes, deployment ativo em `2026-11-21T17:34:45.763Z`. Ver
  [`ROADMAP.md`](../ROADMAP.md) §11, item 3.
- **Evidência histórica (Entrega 21):** `0010` criada e testada localmente, sem aplicação remota;
  ver [`ROADMAP.md`](../ROADMAP.md) §12 e [`deploy.md`](../operations/deploy.md) §10.
- **Observação atual (Entrega 22):** somente ambiente local; nenhuma consulta remota, nenhuma
  escrita remota e nenhuma alteração de deploy/segredo/billing. O estado remoto **não** foi
  reconfirmado e continua sendo o baseline histórico acima.

## 2. ADR-0005 — Identidade, tempo e dinheiro

1. **Problema original.** SQLite/D1 não tem UUID, data com fuso nem decimal nativos. IDs precisam
   sobreviver a exportação; agrupamentos diários precisam do fuso do usuário; dinheiro precisa ser
   determinístico.
2. **Estado atual no código.** `packages/db/src/ids.ts` gera `uuid` v7; `users.timezone` e
   `users.currency` em `packages/db/src/schema/core.ts`; `local_date` **e** `timezone` por registro
   em `metric_observations`, `study_sessions` e `events` (ADR-0013, item 5);
   `Intl.DateTimeFormat` em `localDateFor`; `amountCents`, `initialBalanceCents` e
   `currency` como `INTEGER`/`TEXT` em `packages/db/src/schema/life.ts`. Não há movimento de
   câmbio nem uso de `REAL` para saldo. `manual_progress` usa `REAL`, mas é percentual — não dinheiro.
3. **Já implementado.** UUIDv7, preservação de IDs em export/restauração, ISO UTC com ms,
   `local_date` no fuso da conta ou do registro, centavos inteiros, BRL como padrão, transferências
   com `transfer_group_id`.
4. **Pendente.** Ratificação do ADR; política explícita para mudança de fuso sobre fatos históricos;
   decisão D-12 (moeda única); revisão do critério de UUIDv7 se a lib `uuid` mudar de comportamento.
5. **Alternativas viáveis.** (a) aceitar a implementação atual; (b) aceitar com ressalvas e rever
   apenas `timezone`/multi-moeda; (c) trocar UUIDv7 por ULID; (d) epoch inteiro para tempo;
   (e) `REAL` ou `TEXT` decimal para dinheiro.
6. **Prós/contras.** (a) zero migração e contrato já testado; (b) preserva estabilidade e registra
   exceções; (c) ULID é ordenável, mas troca a forma do ID sem ganho funcional e exigiria migração
   de todos os IDs; (d) epoch é compacto, mas ilegível em export/SQL; (e) `REAL` introduz erro de
   ponto flutuante e `TEXT` decimal exige parsing/ordenação próprios.
7. **Segurança.** IDs aleatórios ordenáveis não expõem segredos, mas UUIDv7 revela ordem temporal
   aproximada — aceitável em sistema single-tenant, inaceitável como identificador público secreto.
8. **Privacidade.** `local_date` e `timezone` por registro revelam padrão de rotina; já fazem parte
   de dados pessoais exportáveis e devem constar na classificação (`DATA_GOVERNANCE.md`).
9. **Performance/D1.** UUIDv7 melhora localidade de índice; ISO `TEXT` ocupa mais espaço que epoch;
   centavos `INTEGER` permitem `SUM` exato sem conversão.
10. **Custo.** Nenhum serviço ou dependência paga; `uuid` já está no repositório.
11. **Manutenção.** Regras concentradas em domínio e schema; risco principal é divergência
   documental se uma exceção (como `timezone` por registro) não for registrada no ADR.
12. **Recomendação técnica.** Aceitar **com ressalvas documentadas**: confirmar UUIDv7/ISO/centavos
   como padrão, registrar `timezone` por registro como exceção deliberada de longo prazo e manter
   D-12 separado. Não reabrir a decisão por preferência de biblioteca.
13. **O que precisa ser decidido por você.** Aprovar, rejeitar ou alterar o ADR-0005; confirmar que
   `timezone` histórico não será reescrito; decidir D-12 antes de qualquer multi-moeda.

## 3. ADR-0008 — Agregações materializadas e limites do D1

1. **Problema original.** Dashboards que varrem anos de observações podem estourar cota de linhas
   lidas, CPU e o limite de ~8 statements por requisição.
2. **Estado atual no código.** Não existem `metric_daily`, `aggregation_queue`, `job_runs`,
   Cron Trigger ou fila. Séries, metas, planejamento, inteligência e vida são calculados sob demanda
   com limites explícitos e sinalizam `truncated` quando cortam dados. Os dashboards com maior
   custo foram reescritos na Entrega 21 para uma única instrução SQL com subconsultas escalares.
3. **Já implementado.** Leitura limitada, `algorithm_version` em cálculos, índices nas consultas
   críticas, tetos automatizados no teste `query-budget.test.ts`
   (`/planning/dashboard` ≤ 5, `/planning/capacity` ≤ 5, `/planning/prioritization` ≤ 8,
   `/intelligence/dashboard` ≤ 5), e medição local de 20 → 4 statements no painel de planejamento.
4. **Pendente.** Decisão sobre materializar ou não agregados; gatilhos mensuráveis de revisão;
   política de consistência (até 24 h de atraso) se aprovado; migração e testes correspondentes.
5. **Alternativas viáveis.** (a) manter cálculo sob demanda com gatilhos de revisão; (b) aprovar
   `metric_daily` + `aggregation_queue` + cron noturno; (c) híbrido: agregar apenas domínios que
   atingirem limite; (d) banco analítico externo.
6. **Prós/contras.** (a) menor complexidade, dados sempre coerentes com fatos, zero escrita extra;
   contra: leitura cresce com volume. (b) cota previsível; contra: duas tabelas novas, cron,
   invalidação, divergência temporal, mais escritas. (c) limita complexidade, mas exige
   classificação por domínio e instrumentação confiável. (d) quebra R$ 0 e privacidade por padrão.
7. **Segurança.** Agregados amplificam superfície de dados derivados e exigem auditoria de
   `algorithm_version`; atualmente todas as derivações são determinísticas e versionadas.
8. **Privacidade.** Agregados por dia podem revelar rotina com mais precisão do que o total
   sob demanda; devem ser classificados como dados derivados pessoais.
9. **Performance/D1.** A implementação atual já reduziu consultas; agregados só trariam ganho se o
   volume real de observações causar `truncated` recorrente ou estouro de cota — fato ainda sem
   evidência (não há produção publicada nesta entrega).
10. **Custo.** Agregados aumentariam escritas D1 e cron (ambos no free, mas com limites próprios);
   sob demanda não adiciona escrita. Banco externo exigiria pagamento.
11. **Manutenção.** A opção (a) mantém um único caminho de cálculo; (b) exige dois caminhos
   (recalculo e leitura) e testes de divergência.
12. **Recomendação técnica.** **Não aprovar a implementação agora**; manter sob demanda e registrar
   gatilhos: (i) `truncated: true` recorrente em painel real, (ii) qualquer rota excedendo o teto de
   statements, (iii) crescimento de linhas lidas que ameace a cota free. Reavaliar com evidência.
13. **O que precisa ser decidido por você.** Ratificar a postura condicional ou determinar que os
   agregados devem ser implementados antes da publicação; se aprovados, definir a janela de
   atualização aceitável e a política de divergência.

## 4. D-11 — Indicadores do dashboard v1

1. **Problema original.** `PRODUCT_SPEC` Q-15 pede 6–8 widgets e o `ROADMAP` marca a decisão como
   pendente; sem lista fixa, o dashboard cresce por conveniência e perde rastreabilidade.
2. **Estado atual no código.** A visão geral calcula estado das áreas a partir de health, contas,
   sessões, sessões de estudo, objetivos e sinais de execução; mostra atenção/priorização de
   objetivos, atividade de estudos de 30 dias e sinais de execução. Cada módulo tem dashboard
   próprio (`/studies`, `/goals`, `/execution`, `/intelligence`, `/planning`, `/life`).
3. **Já implementado.** Sinais reais com `null` explícito quando não há dados, origem e
   `algorithm_version` exibidos, falha isolada por módulo, e nenhum indicador inventado
   (`release-smoke.test.ts` verifica estados vazios).
4. **Pendente.** Lista formal de 6–8 indicadores, limiares, período de referência e regra de
   atualização; decisão sobre exibir finanças/saúde na visão geral.
5. **Alternativas viáveis.** (a) formalizar apenas sinais já calculados; (b) criar novos indicadores
   com consultas adicionais; (c) manter dashboard genérico até uso real.
6. **Prós/contras.** (a) custo zero adicional e contrato estável; contra: pode não cobrir todas as
   áreas. (b) cobre mais áreas; contra: risco de quebrar orçamento de consultas e de exibir dados
   sensíveis sem consentimento explícito. (c) evita decisão prematura; contra: informação menos útil.
7. **Segurança.** Indicadores agregados reduzem exposição de registros brutos, mas ainda são DTOs
   autenticados e não devem entrar em logs.
8. **Privacidade.** Finanças, saúde e treinos são sensíveis por padrão; exigi-los no dashboard
   central é escolha de produto, não consequência técnica.
9. **Performance/D1.** Cada widget novo deve reaproveitar o dataset existente ou provar orçamento;
   o teto atual é ≤ 8 statements e, nas rotas medidas, ≤ 5.
10. **Custo.** Nenhum custo direto; risco indireto é cota de leitura se cada widget fizer sua query.
11. **Manutenção.** Lista formal permite versionar o contrato e testar regressões.
12. **Recomendação técnica.** Propor 8 indicadores **a partir de sinais já existentes**, com
   `algorithm_version = 'dashboard-indicators-v1'`: (1) saúde do sistema e frescor dos dados;
   (2) objetivos ativos/em atenção; (3) minutos de estudo em 30 dias; (4) projetos ativos;
   (5) tarefas atrasadas/bloqueadas; (6) cobertura de dados por área (quantas áreas têm fatos);
   (7) alertas pendentes de decisão; (8) um indicador de domínio pessoal escolhido pelo usuário
   (finanças, saúde ou leitura), **desabilitado por padrão**. Nenhum deles exige nova consulta se
   reaproveitados os dashboards atuais; o item 8 depende de consentimento explícito.
13. **O que precisa ser decidido por você.** Aprovar a lista, os limiares e qual domínio sensível
   (se algum) aparece na visão geral; revisar a recomendação se quiser menos de 8 indicadores.

## 5. D-13 — Retenção de auditoria de 12 meses

1. **Problema original.** `audit_log` guarda histórico de mutações com `before/after`; retenção
   indefinida aumenta exposição de dados pessoais e volume, enquanto apagar registros destrói
   rastreabilidade.
2. **Estado atual no código.** Triggers de `0001` e `0002` tornam a tabela append-only no banco;
   `0003` adiciona o índice por `request_id/entity_type/entity_id/action`. Não há job, purge,
   `expires_at` ou política aplicada. `DATA_MODEL` §9 descreve 12 meses como retenção planejada e
   `[ADR-0007](0007-auditoria-e-historico.md)` registra a intenção, mas ambos os documentos deixam
   claro que D-13 segue pendente.
3. **Já implementado.** Allowlist de campos, sem tokens/cookies/IP puro; auditoria atômica com a
   mutação no mesmo `db.batch()`; índice para consultas por entidade/request; testes de concorrência
   e de append-only.
4. **Pendente.** Definir prazo, escopo (todas as ações ou classes), destino dos registros antigos
   (exportação/arquivo), autorização de purge e migração/testes correspondentes.
5. **Alternativas viáveis.** (a) manter indefinida; (b) 12 meses com exportação antes do purge;
   (c) retenção por classe de ação; (d) manter metadados e reduzir/remover `before/after` após
   janela.
6. **Prós/contras.** (a) rastreabilidade máxima, zero risco de perda; contra: PII e volume
   crescentes. (b) limita exposição; contra: exige export verificada, job e tratamento de falha;
   perde historicidade antiga. (c) equilibra valor e risco; contra: exige classificação confiável
   e mais testes. (d) preserva "quem/quando/o quê" sem conteúdo sensível; contra: degrada a
   capacidade de auditoria detalhada e não é exclusão segura sem comprovação.
7. **Segurança.** Purge é operação destrutiva; deve exigir autorização explícita, export prévio e
   registro do próprio purge (que também será auditado).
8. **Privacidade.** `before/after` pode conter títulos, descrições e valores; 12 months não é
   anonimização — apenas redução de janela de exposição.
9. **Performance/D1.** Purge por `created_at` exige índice (já existe `idx_audit_created`) e execução
   em lotes; não pode entrar no caminho da requisição.
10. **Custo.** Job periódico e escritas de limpeza são compatíveis com o free, mas não foram
    autorizados; exportação pode crescer sem limite definido.
11. **Manutenção.** Política por classe é mais estável no tempo do que um prazo único, desde que
    as classes sejam imutáveis e auditadas.
12. **Recomendação técnica.** Manter **indefinida até decisão humana**; se aprovada, preferir
    retenção por classe com metadados preservados e `before/after` reduzidos após a janela, com
    exportação verificada antes de qualquer remoção. Não implementar purge nesta entrega.
13. **O que precisa ser decidido por você.** Aprovar ou rejeitar 12 meses; escolher entre purge
    completo, retenção por classe ou redaction; autorizar explicitamente qualquer exclusão futura.

## 6. D-14 — `@tanstack/react-query` e `react-hook-form`

1. **Problema original.** Hooks e formulários manuais crescem com o número de módulos; as libs
   prometem cache, invalidação e validação consistentes.
2. **Estado atual no código.** `apps/web/package.json` não declara as duas dependências.
   `use-dashboard`, `use-studies`, `use-planning` etc. implementam estado local com `useState`/
   `useEffect`; `lib/api.ts` centraliza chamadas; esquemas Zod vivem em `packages/shared`.
3. **Já implementado.** Camada de API tipada, contratos compartilhados, estados explícitos de
   carregamento/erro e testes de frontend.
4. **Pendente.** Decisão de adoção; se aprovada, migração incremental e orçamento de bundle.
5. **Alternativas viáveis.** (a) manter hooks/forms locais; (b) adotar ambas; (c) adotar apenas
   `react-hook-form`; (d) melhorar o wrapper `lib/api` sem novas dependências.
6. **Prós/contras.** (a) zero dependência e bundle estável; contra: mais código manual. (b) cache e
   invalidação prontos; contra: duas libs, mais complexidade, bundle e curva de migração. (c)
   resolve formulários, mas não cache; (d) resolve parte do problema com custo zero.
7. **Segurança.** Nenhuma das libs lida com segredos; tokens não podem ir para `localStorage`
   independentemente da escolha.
8. **Privacidade.** Cache de cliente pode reter dados pessoais por mais tempo que o esperado;
   strategy de invalidação precisaria ser definida se D-14 for aprovado.
9. **Performance/D1.** As libs não mudam consultas D1, mas podem duplicar requisições se mal
   configuradas; orçamento de bundle do SPA é monitorado no build.
10. **Custo.** Dependências open-source e sem serviço pago; custo é de manutenção e bundle.
11. **Manutenção.** Hoje há um padrão único de hooks; adoção parcial criaria dois padrões.
12. **Recomendação técnica.** Manter a opção (a) com a melhoria pontual (d) até que exista evidência
    de bugs repetidos de estado/formulário ou necessidade real de invalidação de cache. Não adotar
    "para parecer moderno" nem para eliminar uma pendência documental.
13. **O que precisa ser decidido por você.** Aprovar a postura de adoção condicional ou determinar
    adoção imediata; nesse caso, escolher escopo (ambas, apenas formulários) e orçamento de bundle.

## 7. Matriz final de status (sem aprovações fictícias)

| Decisão | Status | Classificação |
| --- | --- | --- |
| ADR-0005 | Regras implementadas; recomendação de aceitação com ressalvas | **Proposto, aguardando aprovação** |
| ADR-0008 | Não implementado; recomendação de postura condicional | **Proposto, aguardando aprovação** |
| D-11 | Sinais reais existentes; lista formal proposta, não adotada | **Proposto, aguardando aprovação** |
| D-13 | Append-only implementado; purge não implementado | **Proposto, aguardando aprovação** |
| D-14 | Não adotado; recomendação de diferimento | **Proposto, aguardando aprovação** |
| Estado remoto (`0000`–`0003`) | Não reconfirmado nesta entrega | **Bloqueado por evidência** (exige verificação autorizada) |
| Política de retenção de `operation_results` | Alternativas documentadas; nenhuma implementada | **Proposto, aguardando aprovação** |
| CPU p95 e cotas reais | Sem amostra de produção | **Bloqueado por evidência** |
| Publicação e migração remota | Sem autorização | **Bloqueado por autorização** |
| Playwright em CI remoto | Não aprovado (ADR-0014) | **Bloqueado por autorização** |
| Event sourcing / microsserviços / IA paga | Fora de escopo aprovado | **Não aplicável** |

## 8. Documentos relacionados da Entrega 22

- [`operations/DATA_GOVERNANCE.md`](../operations/DATA_GOVERNANCE.md) — estado real de `audit_log`, reservas,
  resultados, replay, backup e alternativas de retenção.
- [`operations/OBSERVABILITY.md`](../operations/OBSERVABILITY.md) — sinais implementados, limites do log e
  estratégia no plano Free.
- [`operations/PRODUCTION_MIGRATION_PLAN.md`](../operations/PRODUCTION_MIGRATION_PLAN.md) — ordem de aplicação
  `0004`–`0010` e recuperação sem rollback destrutivo.
- [`operations/RELEASE_READINESS.md`](../operations/RELEASE_READINESS.md) — checklist, cenários adversariais e
  classificação final.

Nenhum desses documentos converte recomendação em aprovação.
