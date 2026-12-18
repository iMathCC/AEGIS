# Especificação de Produto — Personal OS

- **Versão:** 1.0 (Fase 0)
- **Data:** 2026-11-20
- **Status:** Proposta para aprovação
- **Responsável:** Engenharia de software
- **Nota de implementação (Entrega 13, somente local):** Objetivos com horizonte, prazo, prioridade, critério de sucesso, marcos, progresso manual/métrico, arquivamento e priorização determinística passaram a existir em `/objetivos`. Projetos, tarefas, progresso derivado de projetos/tarefas e restauração de objetivos continuam pendentes; ver [ADR-0016](decisions/0016-objetivos-e-estrategia-de-vida.md).
- **Nota de implementação (Entrega 15, somente local):** inteligência determinística e revisão semanal passaram a existir em `/inteligencia` e `/revisao`, sobre fatos reais de Estudos, Objetivos, Projetos, Tarefas e Execução. Projeções e recomendações são cálculos sob demanda, nunca gravados ou executados automaticamente; somente revisões com snapshot congelado e reflexões opcionais são persistidas. Ver [ADR-0018](decisions/0018-inteligencia-e-revisao-semanal.md).
- **Nota de implementação (Entrega 16, somente local):** estratégia e planejamento passaram a existir em `/estrategia`, `/planejamento`, `/ciclos`, `/capacidade` e `/cenarios`, sobre áreas e metas reais. Visão é versionada, capacidade é configurada (não observada), prioridade sugerida nunca substitui a declarada, cenários não alteram fatos e revisões trimestrais congelam snapshot. Ver [ADR-0019](decisions/0019-planejamento-estrategico-e-cenarios.md).
- **Nota de implementação (Entrega 17, somente local):** camada única de dados pessoais em `/financas`, `/saude`, `/treinamento`, `/leitura` (alias `/conhecimento`), `/tempo`, `/importacoes` e `/integracao`. Coleta manual ou por CSV/JSON com preview, validação, dedupe, correção versionada, proveniência e histórico. Nenhuma credencial de terceiro é solicitada e nenhum valor ausente é inventado. Ver [ADR-0020](decisions/0020-dados-pessoais-e-integracao.md).
- **Nota de implementação (Entrega 18, somente local):** painel de vida e motor de decisão em `/inteligencia/vida`, `/inteligencia/alertas`, `/inteligencia/decisoes` e `/inteligencia/revisoes`. Alertas, recomendações e próximas ações são derivações determinísticas com evidência; apenas reconhecer/dispensar alerta é persistido. Nenhuma recomendação é executada e nenhuma relação entre domínios afirma causalidade. Ver [ADR-0021](decisions/0021-motor-de-decisao-e-painel-de-vida.md).
- **Nota de implementação (Entrega 26, somente local):** painel longitudinal em `/desempenho`, `/desempenho/domínios`, `/desempenho/execução`, `/desempenho/padrões` e `/desempenho/revisões`, alimentado por `GET /api/v1/intelligence/performance`. Evolução, comparação, padrões, associações, simulações, execução e consolidações mensais/trimestrais reutilizam os motores já versionados; nenhum número é calculado no navegador e nenhum dado derivado é gravado. Janelas incompletas, ausências, hipóteses e simulações são declaradas como tal: ausência nunca é zero, estimativa nunca é tempo medido, correlação nunca é causalidade e simulação nunca é previsão. Nenhuma decisão pendente foi aprovada por esta entrega.
- **Nota de implementação (Entrega 27, somente local):** motor de adaptação pessoal em `/adaptacao`, com propostas determinísticas, impactos, alternativas, simulações e registro explícito de decisão humana. Reutiliza sinais existentes de decisão/desempenho/planejamento/execução/dados pessoais; nenhuma recomendação é executada automaticamente, ausência não vira zero, simulação não é previsão e comparação de resultado é observacional sem causalidade. Ver [ADR-0022](decisions/0022-motor-de-adaptacao-pessoal.md).

Este documento define **o que** o sistema deve fazer. Decisões de **como** estão em [ARCHITECTURE.md](ARCHITECTURE.md), [DATA_MODEL.md](DATA_MODEL.md) e nos [ADRs](decisions/).

Legenda de status:

- **Confirmado** — derivado diretamente do briefing.
- **Proposto** — interpretação ou detalhe sugerido pela engenharia; requer aprovação.
- **Pendente** — bloqueia ou condiciona a implementação.

---

## 1. Propósito

Centralizar informações de diferentes áreas da vida, relacioná-las a objetivos de curto, médio e longo prazo, acompanhar indicadores, gerar projeções e apoiar decisões.

O produto não é apenas um agregador de registros. O valor central está em:

1. **Fechar o ciclo** entre registrar → medir → analisar → decidir → planejar → registrar.
2. **Preservar a origem** de cada informação (manual, integração, inferência ou cálculo).
3. **Tornar indicadores e projeções reproduzíveis**, com premissas e incerteza explícitas.
4. **Recomendar com evidências**, sem executar ações automaticamente.

## 2. Usuário e contexto

- **Confirmado:** sistema pessoal, de uso individual.
- **Proposto:** uma implantação atende um único usuário (single-tenant). Não há cadastro público, convites, papéis ou compartilhamento na v1.
- **Proposto:** idioma pt-BR, moeda BRL, fuso horário configurável (padrão `America/Sao_Paulo`), semana começando na segunda-feira. Formatos e moeda devem ser configuráveis, mas não haverá conversão cambial na v1.
- **Proposto:** uso principal em desktop para planejamento/análise e em celular para registro rápido (check-in, tarefas, treino, leitura, transações).

## 3. Escopo

### 3.1 Dentro do escopo (v1)

- Dashboard geral e dashboards por área.
- Registro diário de acontecimentos e check-in.
- Planejamento diário, semanal e mensal de atividades.
- Objetivos hierárquicos, projetos e tarefas.
- Métricas, observações, agregações, tendências e correlações.
- Projeções determinísticas com premissas, horizonte e incerteza.
- Recomendações baseadas em regras determinísticas, com evidências.
- Módulos especializados: finanças, estudos, carreira, leituras, treino, saúde/bem-estar e hábitos.
- Exportação/restauração de dados.
- PWA instalável, responsiva, com leitura offline básica.
- Automações internas via cron (agregações, lembretes em app, backup).

### 3.2 Fora do escopo (v1)

- Multiusuário, colaboração, compartilhamento e permissões.
- Aplicativos nativos iOS/Android (a PWA cobre o caso de uso).
- Integrações bancárias automáticas (Open Finance) e conciliação automática.
- Sincronização bidirecional com Google Calendar/Notion etc.
- E-mail transacional, SMS, push notifications do servidor.
- Criptografia ponta a ponta (E2EE).
- Edição colaborativa em tempo real.
- Microsserviços, Kubernetes, filas dedicadas ou arquitetura multiagente.
- Recomendações que executem alterações sem confirmação humana.
- Consultoria financeira, médica ou jurídica; o sistema apresenta dados e cálculos, não prescrições.

## 4. Princípios de produto

1. **Determinístico por padrão.** Cálculos financeiros, estatísticos e projeções usam regras explícitas e versionadas. IA é opcional.
2. **Origem sempre visível.** Todo dado mostra de onde veio e quando foi atualizado.
3. **Sem números mágicos.** Indicadores exibem período, amostra, unidade, fórmula e lacunas.
4. **Incerteza explícita.** Projeções têm premissas, horizonte e faixa de incerteza; nunca um único número apresentado como certeza.
5. **Registro de baixa fricção.** Celular deve permitir registrar em poucos toques.
6. **Dados portáveis.** Exportação completa em formatos abertos a qualquer momento.
7. **Degradação graciosa.** Sem IA externa, o núcleo continua funcionando. Sem rede, a leitura em cache continua.
8. **Privacidade primeiro.** Nenhum dado é enviado a terceiros sem ação e consentimento explícitos.

## 5. Mapa de áreas e módulos

| Área (key) | Objetivo | Entidades principais | Fase |
| --- | --- | --- | --- |
| Finanças (`finance`) | Entender fluxo de caixa, patrimônio e hábitos financeiros | `accounts`, `transactions`, `transaction_categories` | 4 |
| Estudos (`studies`) | Planejar e medir aprendizado formal | `courses`, `study_sessions` | 4 |
| Carreira (`career`) | Desenvolver competências e registrar projetos profissionais | `career_skills`, `career_projects` | 4 |
| Leituras (`reading`) | Acompanhar leitura e retenção de conhecimento | `books`, `reading_sessions` | 4 |
| Treino (`training`) | Registrar treinos, volume e progressão | `workouts`, `exercises`, `workout_sets` | 4 |
| Saúde e bem-estar (`health`) | Acompanhar sono, humor, energia, estresse e hábitos | `wellbeing_records`, `habits`, `habit_logs`, `daily_checkins` | 3–4 |
| Atividades (`activities`) | Planejar e executar tarefas diárias/semanais/mensais | `tasks`, `events` | 2 |
| Vida e estratégia (`life`) | Objetivos, projetos e visão de longo prazo | `goals`, `projects` | 2 |

> As áreas são registros configuráveis, semeadas com essas oito chaves. Módulos especializados pertencem implicitamente à sua área; entidades centrais (`goals`, `projects`, `tasks`, `events`, `metrics`) podem referenciar qualquer área.

## 6. Requisitos funcionais

Prioridade: **M** (must), **S** (should), **C** (could). Fase indica a primeira entrega prevista.

### 6.1 Plataforma e acesso

| ID | Requisito | Prior. | Fase | Critério de aceitação |
| --- | --- | --- | --- | --- |
| FR-001 | Acessar o sistema por navegador em desktop e celular, com layout responsivo | M | 1 | Fluxos críticos utilizáveis em viewport de 360 px e 1280 px; sem scroll horizontal |
| FR-002 | Instalar como PWA com ícone, splash e funcionamento standalone | M | 1 | Lighthouse PWA instalável; app abre sem barra do navegador |
| FR-003 | Autenticar com passkey (WebAuthn), manter sessão segura e permitir logout em todos os dispositivos | M | 1 | Login/cadastro de passkey funcionam em desktop e celular; sessão revogável |
| FR-004 | Recuperar acesso com códigos de recuperação de uso único | M | 1 | Código válido permite redefinir passkey; código usado não funciona novamente |
| FR-005 | Exibir estado offline e permitir leitura de dados recentes em cache | S | 1 | Shell e última visão carregada abrem sem rede; mutações são bloqueadas com aviso |
| FR-006 | Aplicar tema claro/escuro e respeitar preferência do sistema | C | 2 | Alternância persiste entre sessões |

### 6.2 Dashboard e navegação

| ID | Requisito | Prior. | Fase | Critério de aceitação |
| --- | --- | --- | --- | --- |
| FR-010 | Dashboard geral com indicadores-chave, alertas e gráficos | M | 2 | Carrega em < 2 s em conexão 4G simulada; cada cartão informa período e origem |
| FR-011 | Dashboards por área com widgets específicos | M | 4 | Cada área possui ao menos um indicador e uma visualização |
| FR-012 | Navegação por período (dia, semana, mês, ano, intervalo customizado) | M | 2 | Filtro altera todos os widgets compatíveis e é refletido na URL |
| FR-013 | Drill-down de indicador para observações de origem | S | 3 | Clique em ponto do gráfico lista observações que o compõem |
| FR-014 | Comparação entre períodos e metas | S | 3 | Exibe valor atual, período anterior, variação e meta quando existir |
| FR-077 | Centro de operação diário em `/hoje` com data local, ciclo e origem dos dados | M | 6 | Cabeçalho usa o fuso da conta; indicadores distinguem carregando, ausente, vazio e pronto |
| FR-078 | Prioridades e próximas ações com evidência e elegibilidade | M | 6 | Origem de cada item visível; tarefa bloqueada não é sugerida; prioridade declarada não é sobrescrita |
| FR-079 | Execução rápida de tarefa com versão e chave de idempotência | M | 6 | Conclusão usa `If-Match`/`Idempotency-Key` existentes e recarrega indicadores |
| FR-080 | Capacidade declarada separada de compromisso estimado | M | 6 | Nenhum tempo realizado é inventado; ausência de perfil é informada |
| FR-081 | Captura rápida de tarefa e sessão de estudo com contratos existentes | M | 6 | Validação antes da mutação; demais registros redirecionam ao módulo especializado |
| FR-082 | Revisão diária com fatos, cálculos, recomendações e rascunho de reflexão não persistido | M | 6 | Reflexão nunca é preenchida automaticamente nem enviada; CTA para revisão semanal versionada |

### 6.3 Registro e planejamento

| ID | Requisito | Prior. | Fase | Critério de aceitação |
| --- | --- | --- | --- | --- |
| FR-020 | Registrar acontecimentos com data/hora, área, título, descrição e vínculos opcionais | M | 2 | Criação/edição/listagem; origem `manual` registrada |
| FR-021 | Check-in diário único por data com humor, energia, sono, estresse, foco e reflexão | M | 2 | Upsert por data; não permite duplicata; campos propostos validados |
| FR-022 | Criar tarefas com status, prioridade, prazo, agendamento e vínculo a projeto/objetivo | M | 2 | CRUD completo, conclusão idempotente, filtros por status e período |
| FR-023 | Visões de planejamento diário, semanal e mensal | M | 2 | Arrastar/agendar tarefa é persistido; visão semanal mostra carga por dia |
| FR-024 | Registrar tempo estimado e real de tarefas | S | 2 | Soma de tempo real por projeto/área disponível em relatório |
| FR-025 | Criar tarefas recorrentes com regra explícita (RRULE) | C | 3 | Ocorrências geradas de forma determinística e sem duplicatas |
| FR-026 | Registrar hábitos com meta e frequência; marcar cumprimento diário | M | 4 | Log único por hábito/data; sequência e taxa de conclusão calculadas |
| FR-027 | Histórico de alterações visível para entidades editáveis | S | 2 | Tela mostra quem/quando/o que mudou, a partir do `audit_log` |

### 6.4 Objetivos e projetos

| ID | Requisito | Prior. | Fase | Critério de aceitação |
| --- | --- | --- | --- | --- |
| FR-030 | Criar objetivos hierárquicos com horizonte curto/médio/longo, prazo e critério de sucesso | M | 2 | Hierarquia sem ciclos; horizontes configuráveis; status e progresso |
| FR-031 | Vincular objetivos a métricas com linha de base, meta e direção | M | 3 | Progresso calculado de forma reproduzível a partir das observações |
| FR-032 | Criar projetos vinculados a objetivo e/ou área | M | 2 | CRUD; projeto sem objetivo é permitido e sinalizado |
| FR-033 | Calcular progresso de objetivo a partir de projetos/tarefas/métricas | S | 3 | Fórmula documentada e exibida; pesos configuráveis |
| FR-034 | Arquivar objetivos/projetos sem apagar histórico | S | 2 | Arquivamento preserva vínculos e dados; restauração disponível |
| FR-035 | Gerenciar projetos com situação, prioridade, prazo, marcos e vínculos opcionais a objetivos | M | 2 | `planned\|active\|paused\|completed\|cancelled\|archived`; many-to-many sem duplicar dados do objetivo |
| FR-036 | Gerenciar tarefas com situação, prioridade, prazo, estimativa, projeto/marco/objetivo opcionais e conclusão rápida | M | 2 | `todo\|in_progress\|blocked\|completed\|cancelled`; conclusão idempotente e condicionada à versão |
| FR-037 | Declarar dependências entre tarefas sem self-loop, ciclos ou referências inválidas | M | 2 | Validação antes da gravação; cancelamento de pré-requisito libera dependente |
| FR-038 | Calcular progresso, atraso, bloqueio derivado, paralisação e próxima ação determinística | M | 2 | Canceladas fora do denominador; sem trabalho elegível progresso é `null`; explicação e versão do algoritmo |
| FR-039 | Exibir painel de execução, linha do tempo e sinais degradáveis no dashboard central | M | 2 | Falha do módulo não derruba o dashboard; sem recomendação automática nem causalidade inventada |

### 6.5 Métricas e análise

| ID | Requisito | Prior. | Fase | Critério de aceitação |
| --- | --- | --- | --- | --- |
| FR-040 | Definir métricas com unidade, tipo, agregação, direção e cadência | M | 3 | Métrica inválida é rejeitada; mudanças de definição são auditadas |
| FR-041 | Registrar observações com data/hora, valor, origem e idempotência | M | 3 | Reimportar o mesmo dado não duplica observação |
| FR-042 | Corrigir observação sem perder o valor anterior | M | 3 | Valor antigo permanece acessível via `superseded_by` e auditoria |
| FR-043 | Calcular agregações diárias/semanais/mensais de forma reproduzível | M | 3 | Recalcular o mesmo período gera o mesmo resultado; versão do algoritmo registrada |
| FR-044 | Visualizar séries temporais, tendência, médias móveis e variação | M | 3 | Gráficos interativos; períodos sem dados explicitados |
| FR-045 | Calcular correlação entre métricas com tamanho de amostra e ressalvas | S | 3 | Coeficiente, n e aviso de correlação ≠ causalidade |
| FR-046 | Detectar lacunas e valores discrepantes (outliers) | C | 3 | Lacunas listadas; outlier marcado, nunca removido automaticamente |
| FR-047 | Comparar métricas de áreas diferentes em um mesmo painel | S | 3 | Seleção de até 6 séries com eixos normalizados |
| FR-048 | Exibir evolução longitudinal por domínio com janelas, comparabilidade e limitações explícitas | M | 3 | Séries com no máximo 200 pontos, `null` preservado, janela incompleta sinalizada e nenhum cálculo no cliente |
| FR-049 | Consolidar revisões mensais e trimestrais com snapshot imutável e versão de algoritmo | M | 3 | Snapshot persistido ou consolidação sob demanda explicitados; nenhuma versão antiga recalculada |

### 6.6 Projeções e recomendações

| ID | Requisito | Prior. | Fase | Critério de aceitação |
| --- | --- | --- | --- | --- |
| FR-050 | Gerar projeções com método, premissas, horizonte e intervalos de incerteza | M | 5 | Resultado inclui todos os metadados; reprodutível por hash de entrada e versão |
| FR-051 | Simular cenários (conservador, base, otimista) com premissas editáveis | S | 5 | Cenários comparáveis no mesmo gráfico; premissas persistidas |
| FR-052 | Sinalizar projeção desatualizada quando dados de entrada mudarem | S | 5 | `input_hash` diferente marca projeção como stale |
| FR-053 | Gerar recomendações determinísticas com evidências e nível de confiança | M | 5 | Cada recomendação referencia dados que a fundamentam |
| FR-054 | Aceitar, dispensar ou marcar recomendação como executada | M | 5 | Estado persistido; nenhuma ação de negócio é executada automaticamente |
| FR-055 | Usar provedor de IA externo opcional, com consentimento e sem quebrar o núcleo | C | 5 | Com IA desabilitada, todas as funções determinísticas continuam operando |
| FR-056 | Detectar desvios e propor adaptações estratégicas com evidência, confiança e limitações | M | 5 | Propostas determinísticas, explicáveis e versionadas; nenhuma ação automática |
| FR-057 | Simular alternativas de adaptação com premissas e trade-offs explícitos | M | 5 | Simulação rotulada como não preditiva; sem alterar fatos de domínio |
| FR-058 | Registrar decisão humana de adaptação (aceitar/rejeitar/adiar) com auditoria e idempotência | M | 5 | Confirmação explícita, `If-Match`/version, `Idempotency-Key`, auditoria atômica |
| FR-059 | Comparar resultado observado após decisão de adaptação sem inferir causalidade | S | 5 | Sem baseline/follow-up mensurável retorna `insufficient_data`; comparação observacional |

### 6.7 Módulos especializados

| ID | Requisito | Prior. | Fase | Critério de aceitação |
| --- | --- | --- | --- | --- |
| FR-060 | Registrar contas e transações com valores em centavos, categoria e status | M | 4 | Saldo derivado confere com soma das transações; sem float em saldos |
| FR-061 | Importar transações via CSV com pré-visualização e rejeição de duplicatas | M | 4 | Dry-run mostra linhas válidas/inválidas; importação é atômica por lote |
| FR-062 | Registrar cursos e sessões de estudo com duração e tópico | M | 4 | Sessões compõem horas por curso/período |
| FR-063 | Registrar competências e projetos de carreira | M | 4 | Competências vinculáveis a projetos; nível e alvo rastreáveis |
| FR-064 | Registrar livros e sessões de leitura com páginas/minutos | M | 4 | Progresso não excede total de páginas; histórico preservado |
| FR-065 | Registrar treinos, exercícios e séries com carga/repetições | M | 4 | Volume semanal por grupo muscular calculável |
| FR-066 | Registrar medições de bem-estar (sono, peso, FC repouso etc.) | M | 4 | Múltiplos registros por dia; unidade obrigatória |
| FR-067 | Exportar cada módulo em CSV/JSON | M | 4 | Exportação inclui cabeçalhos, tipos e metadados de origem |

### 6.8 Dados, integrações e automação

| ID | Requisito | Prior. | Fase | Critério de aceitação |
| --- | --- | --- | --- | --- |
| FR-070 | Exportar todos os dados em JSON versionado e módulos em CSV | M | 1 | Arquivo contém versão de schema, data, contagens e checksum |
| FR-071 | Restaurar exportação em banco vazio com validação e relatório | M | 1 | Dry-run valida integridade referencial; restauração falha de forma atômica |
| FR-072 | Executar backup automático semanal quando R2 estiver habilitado | S | 6 | Cron gera export, envia ao bucket privado e registra resultado |
| FR-073 | Importar dados históricos de planilhas mapeando colunas | C | 6 | Mapeamento salvo; linhas inválidas reportadas sem perda silenciosa |
| FR-074 | Registrar origem de integrações com referência externa idempotente | S | 6 | Mesma referência externa não gera duplicata |
| FR-075 | Executar agregações noturnas e gerar lembretes em app | S | 3 | Cron executa em < 10 s de CPU total; falhas ficam registradas |
| FR-076 | Exibir uso de limites do plano gratuito (D1/Workers) ao usuário | C | 6 | Painel mostra leitura/escrita diária e armazenamento estimados |

## 7. Requisitos não funcionais

| ID | Categoria | Requisito | Verificação |
| --- | --- | --- | --- |
| NFR-001 | Custo | Operação em R$ 0, sem plano pago ou cartão obrigatório | Checklist de dependências e faturamento |
| NFR-002 | Desempenho | API p95 < 500 ms (excluindo rede) e CPU < 10 ms por requisição no plano free | Testes de carga locais + métricas de CPU |
| NFR-003 | Desempenho | Dashboard inicial p95 < 2 s em 4G; bundle inicial < 250 KB gzip (gráficos sob demanda) | Lighthouse/CI budget |
| NFR-004 | Disponibilidade | Funcionar dentro dos limites gratuitos; falha explícita ao exceder, sem perda silenciosa | Testes de erro + UI de degradação |
| NFR-005 | Portabilidade | Exportação completa e schema SQL padrão; lógica de domínio sem dependência de Cloudflare | Teste de restauração + revisão de imports |
| NFR-006 | Privacidade | Nenhum dado pessoal enviado a terceiros sem consentimento explícito | Revisão de chamadas externas + teste |
| NFR-007 | Segurança | Autenticação obrigatória; sessões revogáveis; CSP; validação em toda entrada | Checklist de SECURITY.md |
| NFR-008 | Acessibilidade | Navegação por teclado, foco visível, contraste AA, rótulos ARIA | axe + testes manuais |
| NFR-009 | Responsividade | 360 px–1920 px, áreas de toque ≥ 44 px | Testes em viewports |
| NFR-010 | Manutenibilidade | TypeScript estrito, módulos com contratos, testes para regras de negócio | CI + cobertura |
| NFR-011 | Observabilidade | Request ID, logs estruturados, erros rastreáveis sem PII | Revisão de logs |
| NFR-012 | Localização | pt-BR na UI; datas ISO e moeda formatada por `Intl` | Testes de formatação |
| NFR-013 | Resiliência | Escritas atômicas; operações idempotentes em endpoints de criação | Testes de concorrência/repetição |
| NFR-014 | Migração | Migrações versionadas, revisadas e reversíveis por backup | Teste de migração do zero e upgrade |

## 8. Regras de negócio determinísticas

### 8.1 Dinheiro

- Valores monetários são **inteiros em centavos** no banco e na API. Nunca `float` para saldo.
- Saldo de conta = `opening_balance_cents` + soma das transações `cleared` (transferências internas não alteram patrimônio total).
- Transferências usam `transfer_group_id` e duas pernas; relatórios de patrimônio excluem o grupo.
- Arredondamento só na apresentação; agregações somam inteiros.
- BRL é a moeda inicial. Campos de moeda existem, mas conversão cambial está fora do escopo.

### 8.2 Tempo

- Persistir instantes em **UTC ISO-8601 com milissegundos** (`2026-11-20T18:30:00.000Z`).
- Persistir também `local_date` (`YYYY-MM-DD`) calculada no fuso do usuário para agrupamentos diários.
- Fuso IANA configurável (`America/Sao_Paulo` padrão). Mudança de fuso não reescreve `local_date` históricos.
- Semana começa na segunda-feira por padrão; configurável.
- "Hoje" é sempre derivado do fuso do usuário, não do servidor.

### 8.3 Métricas

- Uma observação é imutável. Correção = nova observação + `superseded_by` na anterior + auditoria.
- Agregação padrão por métrica: `sum`, `avg`, `last`, `min`, `max` ou `count`.
- Períodos sem dados são **lacunas explícitas**, não zero.
- Cálculos registram `algorithm_version` e período de entrada.
- Correlação exige n ≥ 14 e exibe n, coeficiente e ressalva de causalidade.
- Outliers são sinalizados, nunca removidos automaticamente.

### 8.4 Projeções

- Métodos iniciais: tendência linear, crescimento composto e Monte Carlo com PRNG semeado.
- Toda projeção armazena: método, versão, parâmetros, premissas, horizonte, `input_hash`, data de geração e faixas p10/p50/p90.
- Projeção é marcada `stale` se o hash dos dados de entrada mudar.
- Nenhuma projeção é apresentada como garantia; UI sempre mostra premissas e incerteza.

### 8.5 Recomendações

- Motor de regras determinístico gera candidatos a partir de condições explícitas (ex.: taxa de poupança abaixo da meta por 3 meses; sono médio < 7 h; meta sem progresso há 30 dias).
- Cada recomendação guarda evidências (referências + valores no momento da geração) e confiança.
- Estados: `new`, `accepted`, `dismissed`, `acted`, `expired`. Nenhum estado altera dados de negócio automaticamente.
- IA externa, se habilitada, apenas redige/explica recomendações; não calcula números oficiais nem escreve dados.

### 8.6 Inteligência, revisão e honestidade dos dados (Entrega 15, somente local)

- O painel de inteligência responde **o que aconteceu**, **o que avançou**, **o que ficou pendente**, **o que precisa de atenção** e **quais são os próximos passos**, sempre ligando cada número a uma fonte real e a um algoritmo versionado.
- Observação, métrica, tendência, alerta, recomendação, projeção e cobertura são apresentados separadamente. Uma observação não é tendência; tendência exige pelo menos 3 pontos observados e projeção linear, pelo menos 4.
- Dado ausente é `null` ou `insufficient_data`; nunca zero. Variação percentual com base zero ou ausente não é exibida como número. Ausência de registro não é afirmada como inatividade da pessoa.
- Áreas sem fonte conectada (finanças, saúde, treino, leitura etc.) aparecem em `unconnectedAreas` com limitação explícita; nenhum valor é assumido para elas. Não há tempo de execução real de tarefas — apenas estimativa — e isso é sinalizado na cobertura.
- A revisão semanal usa `local_date` e fuso IANA explícitos, compara a semana atual com a anterior, permite selecionar a semana corrente ou a anterior e salva um snapshot congelado com reflexões manuais opcionais. Atualizar reflexões não recalcula nem apaga o snapshot original; versões e histórico são preservados.
- A linha do tempo usa eventos reais de `audit_log`, filtráveis e paginados, com DTOs curtos. Projeções insuficientes e recomendações são explicativas: nenhuma recomendação é executada automaticamente e nenhuma IA externa é habilitada.

### 8.7 Estratégia e planejamento (Entrega 16, somente local)

- A visão de vida é editável e versionada: declaração, princípios e resultados desejados ficam separados de metas concretas. Cada edição cria uma nova versão, preserva a anterior e registra a nota de mudança; nada é pré-preenchido com valores genéricos.
- Áreas estratégicas e metas reaproveitam `areas` e `goals`. Metas concretas, resultados esperados e critérios de sucesso são distintos da visão e dos princípios.
- Ciclos trimestrais registram nome, período, tema, metas selecionadas, resultados esperados, projetos prioritários e critérios de sucesso. Períodos inválidos ou sobrepostos a ciclos ativos/planejados/pausados são rejeitados; ciclos encerrados não voltam a estado mutável.
- Capacidade é **configurada** pelo usuário (minutos semanais, reserva, distribuição por área, indisponibilidades e preferências textuais). Compromissos usam **estimativas** informadas; não existe tempo executado real. Tarefas concluídas, canceladas e bloqueadas ficam fora do cálculo e a cobertura parcial é exibida.
- Priorização é explicável: fórmula, pesos, normalização, motivos e limitações são públicos. `declaredPriority` permanece intacto; `suggestedPriority` é apenas sugestão e nunca é gravada como prioridade oficial nem dispara ação.
- Trade-offs descrevem disputa de recursos e sobrecarga sem recomendar abandono automático de nada.
- Cenários copiam o estado lógico, aplicam hipóteses explícitas e comparam com a base. Metas, projetos, tarefas e observações reais não mudam e nenhuma tarefa é executada. Cenários salvos são hipóteses, não previsões.
- Revisão trimestral só pode ser criada para ciclo concluído; reflexões pessoais são opcionais. O snapshot é congelado no salvamento: editar reflexões cria versão nova sem recalcular o passado silenciosamente.
- Sinais de Inteligência (alertas, recomendações, cobertura e fontes com dados) vêm do mesmo motor determinístico da Entrega 15. Nenhuma recomendação é executada e nenhuma IA externa é usada.

### 8.8 Camada de dados pessoais e integração (Entrega 17, somente local)

- A cadeia `Coleta → Validação → Normalização → Persistência → Histórico → Integração → Análise → Decisão` é explícita: nada é persistido antes da validação e do preview, e nenhuma decisão é executada automaticamente.
- Os onze domínios modelados são contas/categorias/transações/composição patrimonial, métricas/observações de saúde, sessões de treino, materiais/sessões/notas de leitura e registros de tempo. Cada registro guarda `source_id`, `external_id`, `origin_kind` (observado, estimado, derivado, importado ou corrigido), `confidence` e `algorithm_version`.
- Coleta manual e importação CSV/JSON usam os mesmos contratos. O preview mostra linhas válidas, inválidas e duplicadas antes da confirmação; a confirmação grava lote, registros, proveniência e auditoria no mesmo lote atômico. Limites: 12.000 bytes e 200 linhas por chamada; conteúdos que parecem fórmula de planilha são rejeitados. Nenhuma dedupe apaga registros: ela sinaliza duplicatas para revisão humana.
- Correção cria uma nova versão, marca a anterior como `superseded` e registra ambas as mudanças na auditoria. Histórico e listagens filtram versões superadas por padrão.
- Resumos cobrem fluxo de caixa, patrimônio, cobertura de observações, sono/medidas de saúde, treino, leitura e tempo. Transferências entre contas próprias não entram como receita ou despesa; patrimônio é `null` quando não há composição informada no período; ausência de registro é limitação explícita, não zero.
- Integração mostra quais fontes alimentam cada domínio e onde há sobreposição de período. Ela não afirma causalidade nem produz recomendação executável, e preserva os algoritmos das Entregas 15 e 16.
- Privacidade reforçada: nunca solicitar senha bancária, token, cookie ou credencial de terceiro; snapshots de auditoria, logs e relatórios de importação não contêm descrições, notas, valores financeiros ou medições de saúde. Open Finance, E2EE e envio externo seguem fora do escopo.

### 8.9 Inteligência, decisão e revisão integradas (Entrega 18, somente local)

- O painel de vida reúne fatos observados, indicadores por área, comparações entre janelas equivalentes, alertas, recomendações, próxima ação e resumo entre domínios. Cada item distingue fato, indicador, tendência, hipótese, recomendação e simulação; quando a evidência é fraca, o estado é `insufficient_data`.
- Toda conclusão mostra: dado identificado, fontes, período, observações e cobertura, dados ausentes, confiança, algoritmo versionado, cálculo e limitações. Nenhuma conclusão afirma causa; a ausência de registro não é ausência de atividade.
- Alertas derivados de objetivos parados, esforço sem entrega, atrasos, bloqueios, capacidade, limites financeiros e áreas sem dados podem ser reconhecidos ou dispensados. Somente esse estado (com versão otimista) é gravado; o alerta continua sendo recalculado de forma determinística.
- Recomendações mostram prioridade declarada, prioridade sugerida, impacto esperado, confiança e limitações. A sugestão **nunca** altera automaticamente prioridade, status ou capacidade; a decisão é humana.
- A próxima ação prioriza tarefas executáveis com dependências resolvidas e, na ausência delas ou com dados insuficientes, propõe a coleta da informação que desbloqueia a análise.
- Revisões semanal, mensal e trimestral comparam janelas equivalentes e marcam itens como observados, calculados ou insuficientes, com snapshot persistido apenas quando já existe registro salvo no período.
- A interface é utilizável com dados incompletos: `null` é exibido como "dados insuficientes", nenhum indicador fictício aparece, e filtros de severidade/área/estado/período permitem chegar à evidência sem sair do produto.

## 9. Ambiguidades e decisões de produto

| ID | Pergunta | Impacto | Recomendação | Status |
| --- | --- | --- | --- | --- |
| Q-01 | O sistema é estritamente de um usuário? | Modelo de dados, auth, API | Single-tenant; um usuário por implantação | Proposto |
| Q-02 | Qual método de autenticação? | UX, segurança, CPU no free tier | Passkeys + códigos de recuperação | Proposto |
| Q-03 | Haverá domínio próprio? | Custo, RP ID das passkeys, Cloudflare Access | Começar em `*.workers.dev`; decidir antes do cadastro de passkeys | Pendente |
| Q-04 | Finanças incluem integração bancária? | Custo, segurança, complexidade | Manual + CSV na v1; Open Finance fora do escopo | Proposto |
| Q-05 | Quais campos no check-in diário? | Schema, UX móvel | Lista da seção 8 do DATA_MODEL; validar com uso real | Proposto |
| Q-06 | Notificações/lembretes? | Engajamento, dependências | Somente in-app + notificações locais da PWA; sem e-mail/push servidor | Proposto |
| Q-07 | Offline deve permitir escrita? | Complexidade de sync/conflito | Fase 1: leitura offline, escrita online; reavaliar na Fase 6 | Proposto |
| Q-08 | Quais horizontes de objetivo? | Schema/UX | Curto ≤ 3 meses, médio ≤ 12 meses, longo > 12 meses; configurável | Proposto |
| Q-09 | Há mais de uma moeda em uso? | Relatórios financeiros | BRL apenas; sem câmbio | Proposto |
| Q-10 | IA externa: qual provedor e quem paga? | Privacidade, custo | Nenhum por padrão; BYOK opcional, desabilitado | Pendente |
| Q-11 | Unidades de medida (métrico/imperial)? | Treino/bem-estar | Métrico (kg, cm, km); exibição configurável depois | Proposto |
| Q-12 | Importar dados existentes de planilhas? | Migração inicial | Sim, via CSV mapeado na Fase 6; começar manual | Proposto |
| Q-13 | Retenção de dados e exclusão? | Privacidade, storage | Dados mantidos até exclusão; soft delete 30 dias; auditoria 12 meses | Proposto |
| Q-14 | Backup automático exige R2? | Custo/cartão | R2 opcional; fallback exportação manual mensal | Proposto |
| Q-15 | Quais indicadores no dashboard inicial? | Escopo Fase 2 | Definir 6–8 widgets na aprovação da Fase 1 | Pendente |

## 10. Critérios de sucesso do sistema

Não são metas de resultado pessoal; são critérios de que o **sistema** cumpre o propósito.

1. Um registro feito no celular aparece no desktop em < 5 s após sincronizar.
2. Todo indicador do dashboard é rastreável até suas observações de origem.
3. Uma exportação completa pode ser restaurada em ambiente limpo sem perda de vínculos.
4. O sistema opera 30 dias consecutivos dentro dos limites gratuitos sem intervenção manual.
5. Uma recomendação sempre exibe evidências e pode ser descartada sem efeitos colaterais.
6. Uma projeção pode ser recalculada e produz o mesmo resultado com os mesmos dados e parâmetros.
7. Nenhuma funcionalidade central depende de IA externa.

## 11. Glossário

| Termo | Definição |
| --- | --- |
| Área | Domínio de vida (finanças, estudos etc.) usado para agrupar entidades e dashboards |
| Objetivo | Resultado desejado com horizonte, prazo e critério de sucesso mensurável |
| Ciclo | Período trimestral com tema, metas selecionadas, resultados esperados e critérios de sucesso |
| Capacidade configurada | Minutos semanais informados pelo usuário, com reserva, distribuição e indisponibilidades |
| Capacidade comprometida | Soma de estimativas de tarefas elegíveis; nunca confundida com tempo executado |
| Cenário | Cópia lógica do estado com hipóteses explícitas, usada somente para comparação |
| Projeto | Esforço finito que contribui para um ou mais objetivos |
| Evento | Acontecimento registrado pelo usuário, com data/hora e vínculos opcionais |
| Observação | Valor de uma métrica em um instante, com origem e confiança |
| Indicador | Valor derivado de observações por uma regra de agregação versionada |
| Projeção | Estimativa futura com método, premissas, horizonte e incerteza |
| Recomendação | Sugestão fundamentada em evidências, sujeita a decisão humana |
| Origem | Proveniência: manual, importação, integração, inferência ou cálculo |
| Check-in | Registro diário subjetivo de estado e reflexão |
| Command Center | Página `/hoje` que recompose leituras existentes em um fluxo operacional; não é novo sistema de tarefas nem nova engine |
| Revisão diária | Visão de encerramento do dia; nesta versão a reflexão é rascunho local não persistido, distinto da revisão semanal versionada |
