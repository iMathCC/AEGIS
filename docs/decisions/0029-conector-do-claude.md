# ADR-0029 — Conector do Claude (MCP), desligado por padrão

- **Status:** Aceito (2026-12-30), a pedido do proprietário
- **Data:** 2026-12-30
- **Relacionados:** ADR-0003, ADR-0007, ADR-0009, ADR-0027, ADR-0028

## Contexto

Digitar cada registro no app é o que faz o acompanhamento ser abandonado. O proprietário já conversa com o Claude por voz, texto e foto, e quer registrar por ali. O ADR-0009 proibia IA gravando dados na v1; este ADR revê esse ponto, só para este conector e só com autorização explícita.

## Decisão

- O AEGIS expõe um servidor **MCP** próprio. Quem interpreta a voz ou a foto é o Claude, na conta do proprietário; o AEGIS **não chama IA alguma** e continua funcionando sem ela.
- **Desligado por padrão:** sem `CONNECTOR_ENABLED = "true"`, todas as rotas respondem `404`.
- **OAuth 2.1** com PKCE S256. Cliente único e público, com um só endereço de retorno (`https://claude.ai/api/mcp/auth_callback`), comparado por igualdade. O registro dinâmico não grava nada.
- **Autorizar exige passkey recente.** Dá para autorizar só consulta.
- **Tokens:** só o SHA-256 é gravado. Código vale 2 min, acesso 1 h, renovação 60 dias com rotação. Reusar um código ou uma renovação antiga revoga a autorização; 60 s de tolerância cobrem repetição do cliente.
- **Revogação** em Configurações, imediata. Sair de todos os dispositivos e recuperar a conta também revogam.
- **Ferramentas em lista fechada:** consultar dia, mês e opções; responder hábito; registrar estudo, treino, leitura e resultado; criar tarefa; criar e editar matéria, livro e hábito (revisão de 2026-12-30, abaixo). **Finanças, saúde e carreira não são expostas; nada apaga, exporta ou altera a conta.**
- **Reuso dos serviços do app:** as mesmas validações, transações e auditoria. `audit_log.request_id` começa com `mcp_` quando a origem é o conector.
- **Repetição segura:** a chave de idempotência deriva da ferramenta, dos argumentos e do dia.

## Alternativas consideradas

| Alternativa | Por que não |
| --- | --- |
| Chamar a API do Claude pelo Worker | Custo por uso; viola R$ 0 |
| Token fixo colado no Claude | Não expira, não roda e não é revogável por autorização |
| SDK do MCP e biblioteca de OAuth | Dependências, KV e estado de sessão para um servidor de uma requisição e uma resposta |
| Aceitar qualquer cliente MCP | Mais endereços de retorno para vazar um código, sem uso hoje |

## Consequências

**Positivas:** registro por conversa; nenhuma dependência nova; revogação imediata.

**Negativas/riscos:**

- O que é consultado passa pelos servidores da Anthropic. A tela de consentimento diz isso.
- O Claude pode entender errado. As ferramentas pedem confirmação antes de gravar, mas isso é instrução ao modelo, não garantia técnica; o limite técnico é a lista fechada, sem exclusão, com auditoria.
- Texto de terceiro em uma foto pode tentar dar ordens ao Claude. O pior caso é um registro falso, corrigível no app, ou a leitura de hábitos, tarefas e livros.
- O proprietário precisa de um plano do Claude que aceite conectores personalizados; o AEGIS não depende disso.

**Custo:** R$ 0.

## Critérios de revisão

- Finanças: só depois de 30 dias de uso real, em ADR próprio.
- Mudança no endereço de retorno do Claude ou no transporte do MCP.

## Revisão de 2026-12-30: cadastros pelo conector

A pedido do proprietário, depois de ligar o conector: sem cadastrar matérias e livros, sessões de matéria nova e leituras fora da estante ficavam sem registro.

- **Ferramentas novas:** `criar_materia`, `editar_materia`, `adicionar_livro`, `editar_livro`, `criar_habito` e `editar_habito`. Continuam sem exclusão: matérias são arquivadas (`status = 'dropped'`, reversível), hábitos são encerrados (`end_date`) e livros seguem a correção com id novo das áreas da vida.
- **Nomes únicos** sem acento nem maiúscula, para matérias, livros e hábitos (a regra de hábitos vale também no app).
- **Página atual:** a posição do livro é `reading_materials.pages_before` (migration 0022, páginas lidas fora do AEGIS) mais as sessões. `adicionar_livro` grava só `pages_before`: nenhuma sessão, nada no ritmo nem na meta semanal. Em `editar_livro`, o avanço também muda só a posição, salvo com `contar_como_leitura: true`, que grava uma sessão de hoje com a diferença. A página só avança; voltar exige corrigir no app.
- **Hábito vinculado a uma matéria:** passa a ser marcado pelos minutos estudados nela (mínimo informado, o que o hábito já usava ou 20). Matéria e vínculo são gravados no mesmo lote: se um falhar, nenhum fica.
- **Id novo do livro corrigido:** as sessões e notas ativas são reapontadas no mesmo lote da correção; nenhuma outra tabela guarda o id do livro (metas de livros contam por `finished_on`, as estatísticas leem as linhas ativas e o app não guarda cache de dados).
- `listar_opcoes` devolve também os livros concluídos (`concluido`) e as matérias arquivadas, em lista separada.
- Uma migration aditiva (0022: `pages_before`, inteiro, padrão 0). O código só pode ser publicado depois dela.
