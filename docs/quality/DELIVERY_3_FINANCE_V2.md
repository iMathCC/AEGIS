# Entrega 3 — Finanças v2 (uso diário)

## Objetivo
Transformar o módulo de finanças, que tinha API completa mas tela de formulário genérico (ID da conta copiado à mão, valor em centavos), em algo usável em segundos no celular.

## Escopo (somente frontend; sem migration, sem mudança de API)
- **Lançamento rápido:** despesa/receita, valor em reais (`25,90`, `1.234,56`), categoria filtrada pelo tipo, conta, data local, idempotência por tentativa.
- **Primeiro uso:** cria a conta com saldo atual e 11 categorias padrão (`externalId` `default:*`).
- **Visão do mês:** receitas, despesas, resultado e taxa de poupança, comparação com o mês anterior, despesas por categoria, saldo estimado por conta, lançamentos do mês, navegação entre meses.
- **Dados avançados:** a tela anterior (CRUD completo, correções, histórico, patrimônio) foi preservada como aba.
- Parser monetário estrito (`money.ts`): recusa texto ambíguo em vez de adivinhar; teto defensivo; sem ponto flutuante.

## Decisões
- Cálculos oficiais continuam na API (`finance-summary-v1`). O cliente só agrega para exibição: saldo estimado (inicial + receitas − despesas) e distribuição por categoria, ambos determinísticos.
- Transferências não entram no saldo estimado porque o registro não guarda o sentido do movimento; a tela avisa quando existem.
- Orçamento por categoria **não** foi feito: exige tabela nova e, portanto, migration remota, que depende de autorização específica.

## Testes
- Unitários: `finance-money.test.ts` (31). E2E: `finance.spec.ts` (onboarding, valor inválido, despesa, receita, saldo 3.974,10, persistência após recarregar). Lint, typecheck e build verdes.

## Limitações
- O saldo estimado carrega todas as transações (até 20 páginas de 200); suficiente para uso pessoal, a revisar com milhares de lançamentos.
- Edição/exclusão de um lançamento passa por "Dados avançados".
- Não validado fisicamente em celular.

## Estado de produção
Ver `docs/operations/PRODUCTION_RELEASE_PLAN_D2.md`.
