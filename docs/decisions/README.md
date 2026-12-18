# Registros de Decisão de Arquitetura (ADRs)

Cada ADR registra uma decisão estrutural, o contexto, as alternativas e as consequências. Decisões aprovadas só mudam com um novo ADR que as substitua.

## Índice

| ADR | Título | Status |
| --- | --- | --- |
| [0001](0001-stack-e-monorepo.md) | Stack inicial e monorepo | Aceito |
| [0002](0002-topologia-de-deploy.md) | Worker único servindo SPA e API | Aceito |
| [0003](0003-autenticacao.md) | Autenticação por passkeys | Aceito |
| [0004](0004-single-tenant.md) | Sistema single-tenant | Aceito |
| [0005](0005-identidade-tempo-dinheiro.md) | Identidade, tempo e dinheiro | Proposto |
| [0006](0006-contratos-de-api.md) | Contratos REST versionados | Aceito com ajustes |
| [0007](0007-auditoria-e-historico.md) | Auditoria append-only sem event sourcing | Aceito com ajustes |
| [0008](0008-agregacoes-e-limites-d1.md) | Agregações materializadas e limites do D1 | Proposto |
| [0009](0009-ia-desacoplada.md) | IA desacoplada, opcional e com proveniência | Aceito |
| [0010](0010-backup-e-exportacao.md) | Exportação aberta e backups | Aceito |
| [0011](0011-dominio-e-workers-dev.md) | Domínio e `workers.dev` | Aceito |
| [0012](0012-invariantes-operacionais-de-auth.md) | Invariantes operacionais de autenticação e auditoria | Aceito com ajustes |
| [0013](0013-modelo-central-estudos.md) | Modelo central, Estudos e idempotência recuperável (Entrega 5) | Aceito no escopo local da Entrega 5 |
| [0014](0014-playwright-e2e.md) | Playwright para testes de navegador (Entrega 6) | Aceito no escopo local da Entrega 6 |
| [0015](0015-delivery-12-nucleo-e-estudos.md) | Núcleo de dados e evolução de Estudos (Entrega 12) | Aceito no escopo local da Entrega 12; sem deploy |
| [0016](0016-objetivos-e-estrategia-de-vida.md) | Objetivos e Estratégia de Vida (Entrega 13) | Aceito no escopo local da Entrega 13; sem deploy |
| [0017](0017-camada-de-execucao.md) | Camada de execução: projetos, tarefas e sinais determinísticos (Entrega 14) | Aceito no escopo local da Entrega 14; sem deploy |
| [0018](0018-inteligencia-e-revisao-semanal.md) | Inteligência determinística e revisão semanal (Entrega 15) | Aceito no escopo local da Entrega 15; sem deploy |
| [0019](0019-planejamento-estrategico-e-cenarios.md) | Estratégia e Planejamento Pessoal (Entrega 16) | Aceito no escopo local da Entrega 16; sem deploy |
| [0020](0020-dados-pessoais-e-integracao.md) | Camada de dados pessoais e integração (Entrega 17) | Aceito no escopo local da Entrega 17; sem deploy |
| [0021](0021-motor-de-decisao-e-painel-de-vida.md) | Motor de decisão e painel de vida (Entrega 18) | Aceito no escopo local da Entrega 18; sem deploy |
| [0022](0022-motor-de-adaptacao-pessoal.md) | Motor de adaptação pessoal (Entrega 27) | Aceito no escopo local da Entrega 27; sem deploy |
| [0023](0023-reflexao-diaria-local-e-sincronizacao.md) | Reflexão diária local e proposta de sincronização | Proposto (rascunho local na D36) |
| [0024](0024-observacoes-pessoais-e-evidencias.md) | Observações pessoais, fatos, inferências e evidências (D37) | Aceito no escopo local da D37; sem deploy |

> [Dossiê de decisões da Entrega 22](DELIVERY_22_DECISION_DOSSIER.md) reúne ADR-0005, ADR-0008, D-11, D-13 e D-14
> com evidências e recomendações técnicas. **Nenhuma recomendação é aprovação**: os cinco itens continuam
> `Proposto` até decisão humana explícita. A Entrega 23 corrigiu gaps operacionais locais (G1–G5), mas não aprovou
> nenhuma dessas decisões nem autorizou publicação, migração remota ou mudança de retenção.

## Status possíveis

- **Proposto:** aguarda aprovação humana.
- **Aceito:** aprovado e em vigor.
- **Aceito com ajustes:** aprovado com modificações registradas.
- **Substituído por ADR-XXXX:** não usar mais.
- **Rejeitado:** alternativa descartada.
- **Aceito no escopo local:** decisão limitada a uma entrega, sem aprovar ADRs/decisões estratégicas ainda pendentes.

## Template

```markdown
# ADR-XXXX — Título

- **Status:** Proposto | Aceito | Substituído por ADR-XXXX | Rejeitado
- **Data:** AAAA-MM-DD
- **Relacionados:** links

## Contexto
Qual problema/força motiva a decisão. Inclua restrições e fatos verificáveis.

## Decisão
O que será feito, de forma específica e testável.

## Alternativas consideradas
Tabela com prós/contras e por que foram descartadas.

## Consequências
Positivas, negativas, riscos e custos.

## Critérios de revisão
Sinais de que a decisão precisa ser reavaliada.
```
