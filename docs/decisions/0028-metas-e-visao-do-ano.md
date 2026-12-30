# ADR-0028 — Metas do período, marcação automática e visão do ano

- **Status:** Aceito (2026-12-30), a pedido do proprietário
- **Data:** 2026-12-30
- **Relacionados:** ADR-0009, ADR-0027

## Contexto

O tracker (ADR-0027) responde se o mínimo foi cumprido, mas não se o esforço do mês alcança as metas nem se ele dá resultado. Além disso, registrar um estudo e depois marcar o hábito é digitar a mesma coisa duas vezes.

## Decisão

- **Metas** em `period_targets`: estudo (minutos, geral ou por matéria) e treino (dias por etiqueta) por mês; livros por trimestre. A meta do início do período fica em `original_target`: alterá-la depois não esconde a original. Período encerrado não muda.
- **Estudo geral** soma as matérias sem meta própria no mês, para uma não esconder a outra.
- **Etiquetas de treino** derivadas do texto da atividade (Upper, Lower, Push, Pull, Legs, Full body, Cardio). Legs também conta como Lower. Conta-se o dia, não a sessão.
- **Marcação automática:** um hábito pode ser cumprido por estudo (minutos mínimos) ou treino do dia. É calculada na leitura e nada é gravado; a resposta manual vale mais.
- **Provas de resultado** (`habit_evidence`) e **revisão escrita** (`month_reviews`), cuja mudança reaparece no mês seguinte. O texto não vai para a auditoria.
- **Livros** contam pela nova coluna `reading_materials.finished_on`. Os concluídos antes dela ficam sem data e não entram até a data ser informada.
- **Projeção (`progress-v1`):** linear pelo ritmo do período, a partir do 7º dia; no ano, compara o lido com o que o plano previa para hoje.
- **Telas:** `/revisao/mes` reúne tudo do mês, em andamento ou fechado; `/revisao/ano` mostra esforço e resultado lado a lado. A tela não afirma que um causou o outro.

## Alternativas consideradas

| Alternativa | Por que não |
| --- | --- |
| Usar `goals` e `goal_metrics` | São objetivos com progresso próprio; metas mensais repetidas poluiriam a lista e a hierarquia |
| Gravar a marcação automática como resposta | Corrigir ou apagar o estudo deixaria uma marcação falsa |
| Coluna de etiqueta em `training_sessions` | Exigiria reescrever o histórico e o formato do caderninho; o texto já diz o tipo |

## Consequências

**Positivas:** menos digitação; metas que não mudam em silêncio; o ano mostra onde falta prova.

**Negativas/riscos:** atividade escrita de outro jeito não recebe etiqueta; a projeção linear ignora provas e férias. O código só pode ser publicado depois da migration 0020, porque a leitura passa a consultar `finished_on`.

**Custo:** R$ 0.

## Critérios de revisão

- Um mês de uso: limites de projeção (95%, 110%) e palavras das etiquetas.
