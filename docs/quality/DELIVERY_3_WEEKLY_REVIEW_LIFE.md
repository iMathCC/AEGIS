# Entrega 3 — Revisão semanal integrada às áreas da vida

## Objetivo
A revisão semanal já cobria tarefas, metas, prioridades e reflexões, mas ignorava finanças, treino e saúde. Esta entrega traz as três áreas para a mesma revisão, sem prometer causalidade.

## Escopo (somente frontend; sem migration e sem mudança de API)
- Bloco "Áreas da vida na semana" na página `/revisao` (`life-week-v1`):
  - **Finanças:** resultado, receitas e despesas da semana, variação das despesas contra a semana anterior (só quando as duas semanas têm lançamentos) e aviso de orçamentos do mês que pedem atenção.
  - **Treino:** sessões e minutos da semana contra a anterior.
  - **Saúde:** dias com registro (de 7) e métricas acompanhadas.
- Cada fonte falha de forma independente ("Indisponível agora"); ausência de registro é dita como "sem registro", nunca como zero real.
- Calculado na hora; o snapshot salvo da revisão continua imutável.

## Testes
`life-week.test.ts` (5) para as regras; E2E `life-week.spec.ts` (semana vazia, depois com treino e saúde registrados pelo caderninho). Lint, typecheck, build e verify:pwa verdes.

## Limitações
- O orçamento mostrado é o do mês da semana revisada, no estado atual (não é um retrato histórico).
- Sem validação em celular real.
