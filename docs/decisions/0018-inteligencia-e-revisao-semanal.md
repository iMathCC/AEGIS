# ADR-0018 — Inteligência determinística e revisão semanal (Entrega 15)

- **Status:** Aceito no escopo local da Entrega 15; decisão da entrega, não aprovação de ADRs/decisões pendentes; sem deploy
- **Data:** 2026-11-22
- **Relacionados:** [ADR-0005](0005-identidade-tempo-dinheiro.md), [ADR-0007](0007-auditoria-e-historico.md), [ADR-0008](0008-agregacoes-e-limites-d1.md), [ADR-0009](0009-ia-desacoplada.md), [ADR-0010](0010-backup-e-exportacao.md), [ADR-0017](0017-camada-de-execucao.md), `PRODUCT_SPEC`, `API_CONTRACTS`, `ARCHITECTURE`, `DATA_MODEL`, `ROADMAP`, `SECURITY`

## Contexto

As entregas anteriores produziram fatos reais em Estudos, Objetivos, Projetos, Tarefas e Execução, mas ainda não havia uma camada que respondesse, de forma rastreável, o que aconteceu, o que avançou, o que ficou pendente e o que pode ser feito a seguir. Um motor que gravasse números derivados criaria drift; um motor que inventasse valores para áreas sem fonte transformaria ausência de informação em dado falso.

A camada precisava operar sem IA externa, filas, cron, assinaturas ou créditos, preservando as invariantes já adotadas: sessão, CSRF, Zod `.strict()`, DTO allowlist, `Idempotency-Key`, `If-Match`, auditoria atômica, no máximo 8 consultas por requisição e tempo local explícito.

## Decisão (escopo local da Entrega 15)

1. **Observação, métrica, tendência, alerta, recomendação, projeção e cobertura são conceitos distintos.** O motor puro em `packages/domain/src/intelligence.ts` recebe somente fatos fornecidos pelo chamador e devolve resultados com `algorithmVersion`. Uma única observação nunca é tendência; lacunas permanecem `null`; variação percentual com base zero ou ausente é `null`; área sem fonte conectada é listada em `unconnectedAreas`, nunca como zero. Nenhuma função lê relógio do sistema, fuso do servidor ou infraestrutura.

2. **Projeções e recomendações não são persistidas.** São calculadas sob demanda e devolvidas com método, premissas, limitações e `status = insufficient_data` quando o histórico é curto. Somente `weekly_reviews` vira dado salvo, porque a reflexão humana e o snapshot da semana precisam ser recuperáveis no futuro. Nenhuma recomendação é executada automaticamente; IA externa continua desabilitada.

3. **Revisão semanal com semana local e snapshot congelado.** `POST /reviews` aceita `weekStart` (normalizado para segunda-feira) e `timezone` IANA explícita; calcula período atual e anterior em `local_date`, grava o snapshot JSON e as reflexões opcionais no mesmo `db.batch()` da auditoria. `PATCH /reviews/saved/:id` altera apenas reflexões, exige `If-Match`/`version` e incrementa `version`; o snapshot original permanece idêntico. Histórico é paginado por cursor e não permite `OFFSET`.

4. **Linha do tempo usa fatos técnicos reais.** `GET /timeline` lê `audit_log` com allowlist de `entity_type`, filtros de área/tipo/período, cursor `event:<auditId>` e DTOs que nunca expõem `before_json`/`after_json`. Eventos de revisão incluem `weekly_review` sem trazer texto pessoal.

5. **Orçamento e honestidade de dados.** `GET /dashboard` executa cinco consultas de domínio (sessões, objetivos, projetos, tarefas, marcos) mais duas de contexto do middleware; `GET /reviews` executa seis mais duas, no limite de oito. `series` contém pontos semanais calculados sob demanda e nunca é persistida. Leituras truncadas são sinalizadas; ausência de registro nunca é apresentada como inatividade do usuário.

6. **Migração aditiva e backup.** `0006_weekly_reviews.sql` cria apenas a tabela de revisões com FK para `sources`, checks de formato/ordem de semana, JSON válido, tamanho de snapshot/reflexões e `version > 0`, além de índices para a FK e as consultas por semana. Nenhuma migração aplicada foi editada. A allowlist de exportação/restauração passa de 21 para 22 tabelas; snapshots de auditoria excluem reflexões pessoais.

## Alternativas consideradas

| Alternativa | Motivo da não adoção nesta entrega |
| --- | --- |
| Persistir tendências, alertas, recomendações e projeções | Criaria estado derivado sujeito a drift e exigiria invalidação sem ganho; o cálculo é determinístico e barato |
| Gravar pontos de série em tabela própria | Duplicaria fatos e aumentaria o schema sem necessidade; `series` é calculada sob demanda |
| Usar uma observação como tendência ou zero para dado ausente | Produziria conclusão falsa; mínimos de 3 pontos (tendência) e 4 pontos (projeção) são explícitos |
| Calcular percentual com denominador zero/missing | Matematicamente indefinido; o DTO devolve `null` e o texto explica |
| Recalcular snapshot em toda edição da revisão | Violaria a promessa de histórico congelado; apenas reflexões mudam |
| Trazer `before_json`/`after_json` cru para a timeline | Exporia texto livre e detalhes técnicos sem allowlist; a DTO expõe campos curtos e seguros |
| Adicionar rate limit de aplicação às rotas novas | O helper custa 2 consultas e estouraria o orçamento de 8; ressalva residual segue como nas entregas 13/14 |
| IA externa para explicar números | Viola determinismo, privacidade e custo R$ 0; a regra é explicável e versionada |

## Consequências

**Positivas:** fatos viram um relato legível com proveniência e algoritmos versionados; ausência de dados é explícita; revisões antigas podem ser recuperadas sem perder o contexto original; backup e migração locais foram verificados.

**Negativas/riscos:** a janela de inteligência depende das cinco consultas de domínio não crescerem; não há tempo de execução real de tarefas (apenas `estimate_minutes`), nem fontes de finanças, saúde, treino ou leitura — essas áreas aparecem como não conectadas; CPU p95 em produção segue sem medição; o rate limit de aplicação permanece residual; o precache do ECharts continua como pendência humana.

**Não aprovado por esta decisão:** ADR-0005, ADR-0008, D-11, D-13 e D-14 continuam pendentes de decisão humana separada. Nada aqui autoriza deploy, migração remota, domínio, billing, segredos ou publicação de versão.

## Critérios de revisão

- Consultas do dashboard/revisão ultrapassando 8 no total ou truncamento frequente.
- Necessidade de persistir projeções/recomendações com política de invalidação e retenção aprovada.
- Inclusão de novas fontes de dados: recalcular cobertura, limitações e mínimos de histórico.
- Mudança na política de reflexões em auditoria ou no formato do snapshot congelado.
- Decisão global de rate limit para módulos autenticados sem estourar o orçamento.
- Autorização para publicar: aplicar `0006` em workflow separado com backup preventivo conforme `docs/operations/deploy.md`.
