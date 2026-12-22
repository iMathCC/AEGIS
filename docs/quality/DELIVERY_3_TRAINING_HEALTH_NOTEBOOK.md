# Entrega 3 — Treino e saúde: registro pelo caderninho

## Objetivo
Tirar o atrito do registro de treino e saúde: o usuário escreve (ou cola) as anotações do caderno físico como estão, o sistema interpreta, mostra para conferência e só salva com confirmação.

## Escopo (somente frontend; sem migration e sem mudança de API)
- `notebook-parser-v1`: interpretador determinístico em pt-BR (sem IA). Entende datas (`22/12`, `22/12/26`, hoje/ontem, dia da semana), treino (corrida, caminhada, ciclismo, natação, musculação etc., distância, duração, esforço, exercícios `4x10 60kg` com volume em kg·repetições) e saúde (peso, sono, água, passos, humor, energia, FC de repouso).
- Tela de revisão: o que foi entendido, avisos (ex.: humor 4/5 convertido para a escala 1–10; exercício sem carga fora do volume), campo de duração quando faltou, e lista "Não entendi" (nada é descartado em silêncio).
- Gravação idempotente com identificador determinístico: importar o mesmo texto de novo não duplica (resposta "já estava registrado").
- Métricas de saúde padrão criadas no primeiro uso; valores guardados como inteiros (peso em gramas, sono em minutos, água em ml) e exibidos em unidade humana ("72,5 kg", "7h30", "2,5 L").
- Resumo de saúde passa a mostrar rótulos e valores legíveis.

## Decisões
- A origem do dado fica registrada na observação ("Caderno: <texto original>"). O registro continua observado e informado pelo usuário; nenhum valor é inferido sem aviso.
- Duração é obrigatória em treino: sem ela a sessão não é salva (nunca inventada).
- Foto: **não implementada nesta entrega**. A camada de OCR (no navegador, gratuita e privada) alimentará este mesmo interpretador. Letra cursiva tem precisão baixa em OCR gratuito; por isso a revisão antes de salvar é obrigatória.

## Testes
Unitários: `notebook-parse` (19), `notebook-save` (5), `health-metrics` (3). E2E `notebook.spec.ts`: interpreta, confere, salva, não duplica, persiste.

## Limitações
Sem foto/OCR ainda; sem validação em celular real; um valor de saúde por métrica e dia (nova importação no mesmo dia é tratada como duplicata; correção passa por "Dados avançados").

## Estado de produção
Ver o plano de release.
