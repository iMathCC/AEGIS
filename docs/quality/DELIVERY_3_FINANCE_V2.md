# Entrega 3 — Finanças v2 (uso diário) e conclusão da área

## Objetivo
Transformar finanças de um formulário genérico (ID da conta copiado à mão, valor em centavos) em algo usável em segundos no celular, e fechar as lacunas que impediam confiar nos números.

## Fase A — experiência (publicada: PR #60, deploy `cc505338`)
Lançamento rápido, primeiro uso (conta + 11 categorias padrão), visão do mês (receitas, despesas, resultado, taxa de poupança, comparação com o mês anterior, despesas por categoria, saldo estimado por conta), parser monetário estrito, aba "Dados avançados" preservada.

## Fase B — conclusão (esta entrega)
1. **Bug de integridade corrigido (pré-existente):** os resumos de finanças, saúde, treino, leitura e tempo não filtravam `status = 'active'`. Toda registro **corrigido** era contado duas vezes (o original substituído mais a correção). Agora só registros ativos entram. Teto de leitura dos resumos subiu de 200 para 5.000 (um mês comum não é mais truncado). Testes de regressão para finanças e treino.
2. **Excluir lançamento:** `DELETE /life/<domínio>/:id` arquiva (reversível, auditado, versionado, idempotente); a linha e o histórico permanecem. Conta com lançamentos ou patrimônio ativos não pode ser arquivada.
3. **Corrigir lançamento na própria tela** (valor, descrição, categoria), usando o mecanismo de correção com histórico.
4. **Orçamento mensal por categoria** (`finance-budget-v1`): limite em vigor herdado dos meses seguintes, 0 encerra; níveis ok / atenção (≥ 80%) / estourado; projeção linear só após 20% do mês; barra de progresso acessível (`progressbar`); mês encerrado não é editável. Nova tabela `finance_budgets` (**migration 0016, aditiva**), rota `/api/v1/finance-budgets`, incluída em exportação, backup lógico e rate limit central.
5. Cliente HTTP passa a enviar sempre `Content-Type: application/json` (o servidor o exige em toda mutação), com `{}` nos DELETE.

## Decisões
- Cálculos oficiais na API e determinísticos; o cliente só formata.
- Orçamento fora do modelo de proveniência de `life`: é planejamento, não observação.
- Servidor não foi afrouxado: a exigência de JSON em mutações continua.
- Transferências seguem fora do saldo estimado (o registro não guarda o sentido); a tela avisa.

## Testes
- Domínio: `finance-budget.test.ts` (8). Web: `finance-money.test.ts` (31), `api-client.test.ts` (+2). API: `finance-budgets.test.ts` (7), `finance-budgets-migration.test.ts` (3), `life-archive.test.ts` (7, incluindo as 2 regressões). Suíte API completa: 54 arquivos, 320 testes. E2E completo local: 21/21, com `finance.spec.ts` cobrindo primeiro uso, lançamento, orçamento, correção que estoura o limite, exclusão com confirmação e persistência após recarregar.
- `rehearse-migration-upgrade`: 35/35 com a 0016. `backup:drill`: concluído (restauração e checksum de ida e volta iguais).

## Não executado / limitações
- Sem validação em celular real.
- Contas fixas/recorrentes e metas de reserva não foram feitas.
- Saldo estimado carrega todos os lançamentos (até 20 páginas de 200).

## Estado de produção
- Fase A em produção. **A Fase B depende da migration 0016 em produção, que exige autorização específica do proprietário** (backup `--pre-migration` e depois aplicação). Enquanto não aplicada, não publicar o código desta fase: o export e a rota de orçamentos referenciam a tabela nova.
