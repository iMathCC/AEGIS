# ADR-0022 — Motor de adaptação pessoal (Entrega 27)

- **Data:** 25/11/2026
- **Status:** Aceito no escopo local da Entrega 27; decisão da entrega, não aprovação de decisões pendentes; sem deploy

## Contexto

O Personal OS já possui decisão, desempenho longitudinal, planejamento, execução e dados pessoais com sinais determinísticos e explicáveis. Falta uma camada que transforme desvios observados em **propostas de adaptação**: detectar desalinhamentos, avaliar impacto, sugerir alternativas, simular cenários e registrar a decisão explícita do usuário, sem executar mudanças automaticamente e sem inventar dados. A entrega precisa ser local, gratuita, auditável e integrada ao sistema existente.

## Decisão (escopo local da Entrega 27)

1. **Motor puro e determinístico.** `packages/domain/src/adaptation.ts` concentra detecção de desvios, avaliação de impacto, restrições, alternativas, simulações determinísticas, propostas e comparação conservadora de resultado. Algoritmos versionados em `ADAPTATION_ALGORITHMS`. O domínio não importa Hono, Drizzle, Cloudflare, React ou `node:*`.
2. **Reutilização, não duplicação.** A composição em `apps/api/src/modules/adaptation/service.ts` reutiliza sinais existentes do módulo `decision` (`compute`) e fatos de execução/planejamento/dados pessoais já calculados; não cria segundo motor de inteligência, tendência, projeção, priorização ou cenários. Simulações são heurísticas explícitas e rotuladas como não preditivas.
3. **Persistência mínima e aditiva.** A migração `0012_chilly_praxagora.sql` cria apenas `adaptation_decisions`, com `proposal_id` único, enums fechados, `version > 0`, `source_id` FK indexada, snapshot JSON allowlisted/limitado e índices de consulta. Propostas/simulações permanecem derivadas sob demanda; nenhuma migração aplicada foi reescrita.
4. **Decisão humana explícita.** `POST /api/v1/adaptation/decisions` exige `Idempotency-Key`, aceita `If-Match` coerente com `version`, valida corpo Zod `.strict()` e grava decisão + `audit_log` no mesmo `db.batch()`. A API não executa nenhuma ação estratégica automaticamente. A UI exige confirmação explícita antes de registrar aceitar/rejeitar/adiar.
5. **Honestidade e limites.** Ausência de registro não é tratada como zero. Sem baseline/follow-up mensurável, a comparação de resultado retorna `insufficient_data`. Resultados são observacionais, sem inferência causal. Limitações, confiança, evidências e algoritmos são expostos nos DTOs allowlist.
6. **Segurança e custo.** Rotas `/api/v1/adaptation/*` exigem sessão e CSRF, usam DTO allowlist e `Cache-Control: no-store`. Nenhuma dependência nova, segredo, billing, DNS, Worker extra, fila, IA externa ou serviço pago. Custo recorrente permanece R$ 0.

## Alternativas consideradas

- Persistir propostas/simulações como entidades de domínio: criaria estado derivado conflitante e duplicaria lógica já determinística.
- Executar adaptações automaticamente após aceite: violaria o requisito de decisão humana explícita e aumentaria risco operacional.
- Criar motor separado fora dos sinais existentes: duplicaria inteligência e aumentaria inconsistência.
- Usar IA externa para gerar propostas: violaria custo zero, privacidade/local-first e explicabilidade determinística.

## Consequências

- Positivas: camada de adaptação integrada, explicável e auditável; decisões humanas registradas; nenhuma ação automática; sem custo recorrente.
- Negativas: uma tabela e rotas adicionais; comparações de resultado podem ficar `insufficient_data` até haver baseline/follow-up persistido; heurísticas de simulação são deliberadamente conservadoras.
- Ressalvas: validação completa em Node 24 (testes completos, build, lint, db:generate, backup:drill, deploy:check, wrangler dry-run) está pendente neste ambiente Node 18; nenhuma operação remota foi executada.

## Fora do escopo

Execução automática de recomendações, deploy/publicação, migração remota, escrita em D1/R2/Workers remotos, Cloudflare/DNS/segredos/billing, IA externa paga, e aprovação das decisões humanas pendentes (ADR-0005, ADR-0008, D-11, D-13, D-14).
