# ADR-0027 — Tracker diário de hábitos e nota do mês

- **Status:** Aceito (2026-12-30), a pedido do proprietário
- **Data:** 2026-12-30
- **Relacionados:** ADR-0005, ADR-0009, ADR-0013, FR-026

## Contexto

O proprietário acompanha hábitos diários em um caderno, com nota mensal pelas faltas. O AEGIS tinha os registros por área (estudo, leitura, treino), mas não respondia "cumpri o mínimo hoje?" nem "como o mês deve fechar?". A FR-026 previa hábitos e não estava implementada.

## Decisão

- Três tabelas aditivas (migration 0019): `habits`, `habit_rules` (peso e folgas fixas por mês de vigência) e `habit_logs` (uma resposta por hábito e dia). Hábitos são configuráveis: nenhum nome pessoal fica no código, porque o repositório é público.
- **Estados do dia:** feito, falta, folga justificada, folga fixa, hoje, pendente, por vir. Dia sem resposta fica pendente por 2 dias e depois conta como falta. A resposta pode ser corrigida até o dia 5 do mês seguinte; depois disso, a API recusa.
- **Folga:** a fixa e a justificada saem da conta. A justificada é limitada a 2 por mês, somando os hábitos. Um dia de folga fixa cumprido conta a favor.
- **Nota (`habit-month-v1`):** por hábito, `10 × cumpridos ÷ exigidos já respondidos`; no mês, a média ponderada pelo peso (1 a 5).
- **Faixa provável:** mantém o ritmo de cada hábito nos dias restantes, com um desvio-padrão, supondo dias independentes. Só aparece com 7 dias respondidos em cada hábito. É estimativa.
- Peso e folgas alterados valem do mês atual em diante: meses anteriores não são reescritos.

## Alternativas consideradas

| Alternativa | Por que não |
| --- | --- |
| Nota `10 − faltas ÷ 10` (a do caderno) | Abandonar um hábito o mês inteiro ainda dava cerca de 7, e a escala dependia do número de hábitos |
| Sequência de dias (streak) | Uma falha zera tudo e não informa o mês |
| Marcar automaticamente a partir de estudo e treino | Adiado: exige definir o vínculo e o mínimo por área |
| JSON em `personal_records` | Limite de tamanho, sem unicidade por dia nem consulta por período |

## Consequências

**Positivas:** um toque por hábito no Hoje; nota reproduzível e explicada na tela; histórico preservado.

**Negativas/riscos:** depende da sinceridade de quem responde; a independência entre dias é uma simplificação; os mínimos iniciais são palpites, a rever depois de um mês de uso. O código só pode ser publicado depois da migration 0019 aplicada.

**Custo:** R$ 0.

## Critérios de revisão

- Fim do primeiro mês de uso: mínimos, pesos e limite de folgas.
- Registro por cliente externo (conector), que exige ADR próprio.
