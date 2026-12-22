# AEGIS — nome oficial, repaginação e organização do produto

- **Data:** 2026-12-21
- **Status:** planejamento aprovado em princípio pelo proprietário (nome AEGIS, repaginação ampla, mais intuitivo e orgânico). Execução em PRs pequenos; **nada de produção muda sem autorização específica**.
- **Restrição permanente:** custo recorrente **R$ 0**. Nenhuma fase abaixo adiciona serviço pago, fonte externa em tempo de execução ou dependência com cobrança.

## 1. O que muda com o nome AEGIS (e o que não pode mudar)

"AEGIS" passa a ser o nome do produto em tudo que o usuário e os colaboradores veem. Alguns identificadores técnicos, porém, são **amarrados à produção** e renomeá-los quebraria acesso ou dados. A tabela separa o que é seguro do que exige decisão.

| Item | Ação | Motivo |
| --- | --- | --- |
| Textos da interface, título da aba, `manifest` (`name`/`short_name`), ícones, tela de login, e-mails/relatórios | **Renomear** | Só aparência |
| README, `docs/`, ADRs novos, relatórios `DELIVERY_*` futuros | **Renomear** (histórico antigo mantém o nome da época, com nota) | Documentação |
| Repositório GitHub `iMathCC/Personal-OS` → `iMathCC/AEGIS` | **Renomear** (autorizado pelo proprietário) | GitHub redireciona URLs, clones e PRs antigos; atualizar `git remote` local |
| `RP_NAME` (nome mostrado no pedido de passkey) | **Renomear na próxima publicação**, com autorização de deploy | Só texto exibido; **não** é o `RP_ID` |
| Pacotes internos `@personal-os/*` → `@aegis/*` | **Renomear num PR mecânico próprio** (258 ocorrências, 155 arquivos), coberto por CI e E2E | Sem efeito no usuário; reduz confusão. Pode ficar por último |
| Nome do Worker (`personal-os`) e a URL `personal-os.imathscc.workers.dev` | **Manter** | A URL é o `RP_ID`/`ORIGIN` das passkeys. Mudar exige recadastrar passkeys (proibido sem autorização) |
| Nome do banco D1 (`personal-os`) e IDs | **Manter** | Renomear exige recriar o banco; risco de dados sem ganho |
| Cookies (`__Host-pos_session`, `pos_csrf`, `pos_vid`), chaves de `localStorage` | **Manter** | Mudar desloga a sessão ativa; invisível ao usuário |
| Identificador do formato de exportação (`personal-os-export`) | **Aceitar os dois**; novas exportações usam `aegis-export` | Compatibilidade de backups antigos |
| Domínio próprio `aegis.…` | **Não adotar** | Domínio próprio é custo recorrente (viola R$ 0). Pode-se criar outro Worker, mas isso muda o `RP_ID` |

**Consequência honesta:** a URL pública continuará `personal-os.imathscc.workers.dev` enquanto o produto se chama AEGIS. Para o usuário isso é invisível (o app instalado usa o nome do manifest), mas a barra de endereço mostrará o nome antigo. Mudar isso é uma decisão separada, de risco alto, e não faz parte deste plano.

## 2. Princípios de produto para a repaginação

1. **Uma pergunta por tela.** Cada área responde a uma das cinco perguntas do produto (onde estou, como cheguei, para onde vou, o que precisa de atenção, o que faço agora).
2. **Menos destinos, mais conexões.** O menu mostra poucos lugares; o resto se alcança *a partir do contexto* (de uma tarefa, para o projeto e a meta dela).
3. **Orgânico = encadeado.** Meta → projeto → tarefa → prioridade da semana → prioridade do dia → registro → revisão. Cada elo é um link visível nos dois sentidos, com a mesma linguagem visual.
4. **Capturar em um gesto.** De qualquer tela, em ≤ 2 toques/teclas.
5. **Determinístico e explicável.** Alertas e sugestões vêm de regras visíveis; nada de IA obrigatória.
6. **Dois temas, uma identidade.** Claro "Mármore e verde profundo" e escuro "Gabinete" (bronze), mesmos tokens (já em desenvolvimento).

## 3. Arquitetura de informação proposta

Hoje: ~30 itens no núcleo. Proposta: **cinco destinos primários** e um "Mais".

| Destino | Conteúdo | Pergunta que responde |
| --- | --- | --- |
| **Hoje** (cockpit) | Próxima ação, prioridades do dia, atenção, progresso da semana, captura | O que devo fazer agora? |
| **Semana** | Plano semanal, capacidade, calendário simples, progresso | Para onde estou indo? |
| **Planejar** | Objetivos, projetos, tarefas (visão em árvore: meta → projeto → tarefa) | O que estou construindo? |
| **Revisar** | Revisão diária, semanal, histórico, observações, padrões | Como cheguei aqui? |
| **Vida** | Áreas (estudos hoje; finanças, saúde, treino, carreira, leitura nas entregas seguintes) | Como estou em cada área? |
| **Mais** | Inteligência, estratégia, ciclos, cenários, capacidade, adaptação, desempenho, configurações | Análise avançada e sistema |

- **Celular:** barra inferior com Hoje · Semana · **＋ Capturar** (botão central) · Revisar · Mais. O menu lateral em gaveta deixa de ser o caminho principal.
- **Computador:** barra lateral enxuta (mesmos cinco destinos) + **paleta de comandos** (Ctrl/Cmd+K) para ir a qualquer lugar e executar ações ("nova tarefa", "planejar semana"). Sem dependência externa: componente próprio.
- **Rotas atuais permanecem** (links e favoritos não quebram); só mudam o agrupamento e o destaque.

## 4. Cockpit v2 — "Hoje"

Estrutura (uma coluna no celular; duas no computador):

1. **Agora** — *uma* próxima ação sugerida (regra determinística: prioridade planejada da semana → vencimento → prioridade declarada → esforço cabível na capacidade), com botões *Começar*, *Concluir*, *Adiar*, e o "porquê" visível.
2. **Prioridades do dia** — até 3, com origem (chips: projeto · meta · prioridade da semana) e progresso.
3. **Atenção** — itens que exigem ação (atrasos, semana sem plano, revisão pendente, sobrecarga de capacidade, tarefas sem projeto). Cada item tem um botão de resolução direta.
4. **Semana em um olhar** — 5 prioridades, % concluído, capacidade usada vs. disponível.
5. **Ritmo** — registros e revisões recentes (sem afirmar causalidade).
6. **Capturar** — campo único fixo; vira tarefa/observação/nota por regra explícita, editável antes de salvar.

Estados vazios com próximo passo claro (nunca uma tela em branco). Primeira execução: guia de 3 passos (definir uma meta, criar uma tarefa, planejar a semana).

## 5. Integração orgânica entre áreas

- **Chips de origem** em toda tarefa/registro: *Meta · Projeto · Semana · Estudo*; clicáveis.
- **Visão em árvore** em Planejar: meta → projetos → tarefas, com progresso agregado e arrastar/mover para (reparentar).
- **Painel de contexto** (lateral no computador; folha inferior no celular) ao abrir qualquer item: relacionados, histórico e ações.
- **Linha do tempo única** (Revisar): tarefas concluídas, estudos, observações e revisões em ordem cronológica, filtrável por meta/projeto/área.
- **Contrato de ligação** (backend): relações já existem (`project_goals`, tarefas↔projeto, `weekly_plan_items`). A repaginação **consome** o que existe; novas tabelas só com ADR e migration testada em vazio e em upgrade.

## 6. Identidade AEGIS

- **Conceito:** égide = escudo protetor. Marca simples: escudo de linhas finas contendo o motivo círculo-e-quadrado (geometria renascentista, já nas pranchas), em SVG.
- **Wordmark:** "AEGIS" em caixa alta com serifa (Fraunces no claro; Cormorant Garamond no escuro, já instaladas e autohospedadas).
- **Ativos:** favicon, ícones PWA (192/512/maskable), tela de login, cabeçalho. Gerados como SVG/PNG no repositório — sem serviço externo.
- **Decisões do proprietário (pendentes):** direção do logotipo (escudo + geometria *vs.* apenas tipográfico) e se haverá um subtítulo (por exemplo, "sistema operacional pessoal").

## 7. Fases e critérios de aceite

Cada fase = 1 PR pequeno, com testes, E2E (Chromium), relatório `DELIVERY_*`, verificação de contraste (AA) nos dois temas e checkpoint publicado. Nenhum merge sem sua autorização; nenhum deploy sem autorização específica.

| Fase | Entrega | Aceite |
| --- | --- | --- |
| **8a** *(em andamento)* | Temas claro/escuro (tokens, fontes autohospedadas, escolha em Configurações, gráficos acompanham) | Contraste AA em todos os pares; escolha persiste; sem flash; CSP intacta |
| **9** | **Rename AEGIS**: textos, manifest, ícones, docs, README; repositório GitHub; (depois) `@aegis/*` | Zero ocorrência de "Personal OS" na UI e nos docs vivos; CI verde; links antigos do GitHub redirecionam; produção inalterada |
| **10** | **Navegação v2**: cinco destinos, barra inferior no celular, paleta de comandos | E2E de navegação por teclado e toque; rotas antigas continuam; tempo para chegar a qualquer tela ≤ 2 ações |
| **11** | **Cockpit v2** ("Agora", "Atenção", semana em um olhar, captura unificada) | Regras do "Agora" e "Atenção" com testes de domínio; estados vazios; E2E do ciclo diário atualizado |
| **12** | **Integração**: chips de origem, árvore meta→projeto→tarefa, painel de contexto, linha do tempo | Navegação nos dois sentidos testada; sem novas tabelas, ou com ADR + migration testada |
| **13** | **Polimento**: microcopy, primeira execução guiada, acessibilidade, animação com `prefers-reduced-motion` | Revisão manual de leitor de tela e teclado; sem regressão de desempenho (medida local) |

Ordem recomendada: 8a → 9 → 10 → 11 → 12 → 13. A Fase 9 (nome) vem cedo para que tudo que for escrito depois já saia como AEGIS.

## 8. Riscos e mitigação

- **Rename amplo gera conflitos** com PRs abertos → fazer o rename logo após o merge do que estiver aberto; PR mecânico separado para `@aegis/*`.
- **Repaginação grande esconde regressões** → fases pequenas, E2E a cada PR, deploy só após validação sua no ambiente local.
- **Confusão URL antiga × nome novo** → documentado; sem custo para mudar depois (decisão separada).
- **Ambiente E2E** → o ambiente `/tmp/opencode/browser-env` usa *links* para uma worktree; descobri que apontavam para uma worktree antiga e corrigi. Ajustar `prepare-browser-env` para sempre refazer os links é parte da Fase 8a/9 (ver relatório).
