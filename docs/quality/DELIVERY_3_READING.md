# Entrega 3 — Leitura (estante) e correções de integridade

## Objetivo
Leitura era um formulário genérico (ID do material copiado à mão). Estudos já tinha cursos, sessões, metas por minutos e painel, então o foco foi Leitura.

## Escopo
**Frontend (`reading-shelf-v1`):** aba "Estante" com cards por material (barra de progresso acessível, páginas lidas de total, sessões, minutos, última leitura), ritmo dos últimos 28 dias e previsão de término (só com 3+ sessões com páginas e total informado), formulário de registro rápido de leitura (páginas e/ou minutos, idempotente), adicionar material, ações Pausar/Concluir/Ler agora/Reabrir, sugestão de concluir quando as páginas fecham o total, anotações (nota ou aprendizado) por material. Páginas sem total = progresso desconhecido (não zero). Páginas acima do total geram aviso.

**API (correções de integridade pré-existentes, achadas pelo E2E):**
1. Corrigir um registro "pai" criava novo id e deixava os filhos apontando para a versão antiga: marcar um livro como concluído "perdia" sessões e notas (idem conta/categoria/métrica de saúde/transferência pareada/orçamento). Agora a correção reaponta, na mesma operação atômica, os filhos **ativos** para a nova versão; versões antigas de filhos permanecem com o pai antigo (histórico preservado).
2. Corrigir métrica de saúde sempre dava 409 (índice único parcial da chave): a versão antiga agora deixa de ser ativa antes de inserir a nova.
3. Corrigir qualquer registro com identificador externo (caderninho, categorias padrão) dava 409: a versão corrigida não herda o identificador; a antiga o mantém, e reimportar o mesmo dado continua sendo detectado como duplicata.

## Testes
`reading-shelf.test.ts` (9), `life-correction-links.test.ts` (5), E2E `reading.spec.ts` (adicionar, registrar, progresso 25%, anotar, completar, concluir, recarregar). Suítes completas na execução final.

## Não feito (decisão pendente)
- **Revisão espaçada de notas** precisa guardar quando cada nota foi revisada: exige tabela nova (migration remota, só com autorização). Sem isso não há como "limpar" uma revisão pendente de forma durável.
- Meta semanal de leitura persistente (mesmo motivo; hoje há ritmo e previsão calculados).
- Sem validação em celular real.
