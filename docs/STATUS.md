# AEGIS — estado atual (2026-12-30)

Documento vivo: é a fonte de verdade do "onde estamos". O registro de cada entrega fica na descrição do PR correspondente.

## Fase atual: 1.0.1, estável (2026-12-27)
A auditoria de segurança, integridade de dados, cálculos e qualidade foi concluída, e o projeto está estável. Dos 40 achados, 39 foram corrigidos; os itens baixos que sobraram foram corrigidos ou aceitos com motivo (PRs #163 a #165 e #167, com revisão por um agente que não escreveu o código). Novas funcionalidades só com pedido do proprietário. As candidatas estão em "Ideias futuras".

## Publicado em 2026-12-30
- **Tracker diário de hábitos** com nota e projeção do mês (#171, ADR-0027).
- **Metas do período, marcação automática e visão do ano** (#172, ADR-0028).
- **Conector do Claude: ligado em produção** com autorização do proprietário (#173, ADR-0029). A conexão real com o claude.ai ainda não foi testada. Para desligar: `CONNECTOR_ENABLED = "false"` na configuração de produção e novo deploy.
- Correções da auditoria de dezembro (#174).

## No repositório, ainda não publicado (2026-12-30)
- **Cadastros pelo conector:** criar e editar matéria, livro e hábito, sem exclusão (revisão do ADR-0029).
- Publicar exige a migration 0022 (`reading_materials.pages_before`, aditiva), com autorização específica do proprietário. O código lê a coluna: não publicar antes dela.

## Produção (verificado por smoke test; sem escrita de dados)
- URL: `https://personal-os.imathscc.workers.dev` (Worker `personal-os`; a URL é o `RP_ID` das passkeys e não muda).
- Versão: 1.0.1, `ac3aea53-d465-4a56-a96d-dd3819fefac2` (commit `181a665`). Histórico e rollback de cada versão: `docs/operations/PRODUCTION_RELEASE_PLAN_D2.md` §6.
- Banco: migrations 0000–0021 aplicadas em produção. Nenhuma pendente.
- Custo recorrente: **R$ 0** (somente plano gratuito da Cloudflare; GitHub gratuito, repositório público).

## O que o produto faz hoje
- **Hoje** (cockpit): próxima ação ("Agora"), prioridades, **Atenção** (atrasos, semana sem plano, capacidade, bloqueios, projetos parados), **Semana em um olhar**, captura rápida, observações, revisão diária, guia de primeira execução (meta → tarefa → semana).
- **Semana**: plano semanal de 1–5 prioridades com capacidade e acompanhamento.
- **Planejar**: metas, projetos, tarefas, execução, planejamento e o **Mapa meta → projeto → tarefa** (com chips de origem nas tarefas).
- **Revisar** e **Vida**: revisões (inclui a **revisão semanal integrada** com finanças, treino e saúde) e as áreas de vida:
  - **Finanças**: contas, categorias, lançamentos, orçamento mensal por categoria, saldos.
  - **Treino e saúde**: importação do caderninho por texto (peso, sono, água, treino) e pelo formato `AEGIS-TREINO` gerado por IA externa a partir da foto; painéis de tendência.
  - **Leitura**: estante com progresso e ritmo, notas, revisão espaçada e meta semanal.
  - **Carreira**: conquistas com texto para currículo e pipeline de oportunidades.
  - **Estudos** e tempo.
- **Hábitos e metas**: mínimos do dia no Hoje, revisão do mês (`/revisao/mes`) com nota, metas e provas de resultado, e revisão do ano (`/revisao/ano`).
- **Hoje** também mostra pendências das áreas da vida (orçamento estourado, próximo passo de carreira vencido, notas para revisar, lembrete de backup).
- Navegação em cinco destinos, paleta de comandos (Ctrl/Cmd+K), barra inferior no celular, temas claro/escuro, movimento reduzido, exportação de dados, PWA com shell offline e **sem cache de dados privados**.
- Exportação em JSON e CSV (exige passkey recente). Autenticação por passkeys com códigos de recuperação, sessões revogáveis e auditoria append-only.

## Qualidade e segurança (CI obrigatório na `main`)
- CI: format, lint (com 37 regras do SonarJS), typecheck, testes (unitários + API) com cobertura mínima, build, **precache da PWA (`verify:pwa`)** e `npm audit --audit-level=high`. CodeQL (security-extended) e Dependabot semanal ativos e gratuitos.
- Cobertura medida em todos os arquivos; o CI reprova abaixo do limite. API 96,7% das linhas e 86,5% dos desvios (limites 90 e 85); domínio 94,8% e 87,0% (90 e 85); lógica do frontend, isto é, os arquivos `.ts` de `apps/web/src`, 94,9% das linhas (80).
- E2E no Chromium (passkey virtual) e, nos fluxos que não dependem dela, no Firefox. O axe (WCAG A e AA) cobre todas as telas em 360 e 1280 px, claro e escuro, e o mesmo teste reprova rolagem horizontal e salto de layout acima de 0,1. Workflow `E2E`, check obrigatório da `main`.
- Desempenho no celular (Lighthouse local, 360 px): telas carregadas sob demanda, nenhum arquivo inicial acima de 261 kB. Mediana de 5 na mesma máquina: Hoje passou de 81 para 85 ao adiar as consultas do que fica longe da primeira tela. Revisão oscila em torno de 80 (77 a 81).
- Auditorias: `docs/quality/SECURITY_AUDIT_20261222.md`, `..._CYCLE2.md` e `SECURITY_AUDIT_20261223.md`. Verificação externa da produção a cada 6 h (workflow `Verificação de saúde da produção`). `npm audit`: 0 vulnerabilidades (30/12/2026; `glob` do `workbox-build` fixado em `~15.0.9` por override no `package.json`). CodeQL: 0 alertas abertos (5 descartados, scripts de desenvolvimento).

## Pendências conhecidas
- **Desempenho da Revisão, limite aceito:** a nota oscila em torno da meta de 80, que não mudou. Adiar o histórico não trouxe ganho e foi desfeito; o restante já aparece ao abrir, e reduzir exige juntar consultas em um endpoint.
- **Tabelas técnicas, aceito:** desafios, idempotência e limites não têm limpeza automática; com um usuário, o crescimento é pequeno perto do limite gratuito.
- **Caderninho:** número que pode ser data ou repetições (`8-10 agachamentos`, `8/10`) deixa os registros desmarcados até a confirmação, inclusive os das linhas seguintes. Por isso um cabeçalho como `10/12` também pede confirmação; com o ano (`10/12/26`), não.
- **Caderninho, peso:** só entra marcado como peso corporal quando a linha inteira é de saúde; carga de exercício é recusada ou pede confirmação. Limite conhecido: exercício em uma linha e `peso 60kg` na linha seguinte ainda é lido como peso corporal.
- **Validação física** (2026-12-23, relato do proprietário, execução manual do roteiro em computador e celular reais): acesso por passkey no computador e no celular, reautenticação, barra inferior, login por QR, uso diário (Hoje e revisão), finanças, treino e saúde pelo caderninho, leitura, carreira, exportação CSV/JSON e persistência após sair e entrar foram reportados como corretos. Não houve captura de evidências (prints, vídeo) nem medições; o leitor de tela (TalkBack) não consta como testado.
- Sem modo offline com dados (hoje nenhuma resposta da API é guardada no aparelho; a exceção é a reflexão diária, um rascunho no `localStorage` do navegador, apagado ao sair ou quando a sessão expira).
- Decisões de produto registradas como aceitas: contador de passkey em anomalia só audita; Google/QR/e-mail de login descartados (PR #17 fechado).

## Ideias futuras (sem compromisso)
- Integração com um vault Obsidian do AEGIS (restante da Entrega 3).
- Tendências, projeções e recomendações explicáveis (Entrega 4, não iniciada).
- Histórico de carga por exercício.
- Captura unificada: um campo que vira tarefa, observação ou nota.
- Painel de contexto e linha do tempo (exigem endpoint novo).
- Modo offline com dados (depende de decisão de privacidade).
- Prefixo `__Host-` nos cookies `pos_csrf`/`pos_vid`; renomear pacotes `@personal-os/*` para `@aegis/*`.

## Autorizações vigentes (proprietário)
Commits, merge e deploy neste projeto sem pedido prévio. Continuam exigindo autorização específica: migrations remotas, escrita/alteração de dados de produção, secrets, DNS/domínio, `RP_ID`/Origin. Custo sempre R$ 0.
