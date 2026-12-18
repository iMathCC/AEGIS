# Delivery 28 — Product Acceptance & Real Browser Testing

- **Data:** 2026-11-25
- **Ambiente:** local isolado, sintético
- **Node:** v24.22.3 (`/home/matheus/.local/share/node-v24.22.3-linux-x64/bin/node`)
- **npm:** 11.19.1
- **Playwright:** 1.65.1
- **Browser principal de aceitação:** Chromium (Playwright, headless, `--ignore-certificate-errors`, WebAuthn virtual via CDP)
- **Base URL:** `https://localhost:8788` (Wrangler dev local, HTTPS autoassinado, ambiente `/tmp/opencode/browser-env`)
- **Custo recorrente:** R$ 0

## Resumo executivo

A aplicação web/API local foi iniciada e exercitada em navegador real (Playwright Chromium) com autenticação virtual WebAuthn em ambiente sintético. Todas as 34 rotas da navegação foram visitadas sem erro 4xx/5xx de navegação e sem texto de erro inesperado. A validação da Delivery 27 foi fechada no ambiente Node 24 para lint/typecheck/format/test/build/db:generate/backup:drill/deploy:check/wrangler dry-run; os testes E2E automatizados do repositório falharam nesta sessão porque o servidor esperado pelo Playwright config não estava ativo no momento da execução inicial (13 falhas por conexão recusada, 1 skip). A aceitação por navegador foi feita com scripts ad-hoc e screenshots.

## Ambiente e inicialização

1. Node 24.22.3 já existente identificado em `/home/matheus/.local/share/node-v24.22.3-linux-x64/bin/node`; usado em todos os comandos.
2. Browser env preparado com `node scripts/prepare-browser-env.mjs --reset` em `/tmp/opencode/browser-env` (D1 local isolado, migrações aplicadas, seed aplicado, certs localhost).
3. Web já compilada (`npm run build` verde). Assets servidos por Wrangler assets (`../web/dist`).
4. Servidor iniciado: `wrangler dev --config /tmp/opencode/browser-env/wrangler.browser.toml --port 8788 --local --local-protocol https --https-key-path ... --https-cert-path ...` com log em `/tmp/opencode/browser-dev.log`.

## Rotas examinadas (inventário navegação)

`/`, `/hoje`, `/objetivos`, `/projetos`, `/tarefas`, `/execucao`, `/inteligencia`, `/inteligencia/vida`, `/inteligencia/alertas`, `/inteligencia/decisoes`, `/inteligencia/revisoes`, `/desempenho`, `/desempenho/domínios`, `/desempenho/execução`, `/desempenho/padrões`, `/desempenho/revisões`, `/adaptacao`, `/revisao`, `/revisao-diaria`, `/estrategia`, `/planejamento`, `/ciclos`, `/capacidade`, `/cenarios`, `/estudos`, `/carreira`, `/financas`, `/saude`, `/treinamento`, `/leitura`, `/tempo`, `/importacoes`, `/integracao`, `/configuracoes`.

## Matriz de aceitação

| Área | Abre | Navegação | Dados | Ações | Visual | Status |
|---|---:|---:|---:|---:|---:|---|
| Autenticação/setup passkey virtual | Sim | Sim | N/A | Sim (setup) | Sim | PASS |
| Visão geral `/` | Sim | Sim | Parcial | Não exaustivo | Sim | PARTIAL |
| Hoje `/hoje` | Sim | Sim | Parcial | Não exaustivo | Sim | PARTIAL |
| Objetivos `/objetivos` | Sim | Sim | Parcial | Tentativa automatizada | Sim | PARTIAL |
| Projetos `/projetos` | Sim | Sim | Parcial | Tentativa automatizada | Sim | PARTIAL |
| Tarefas `/tarefas` | Sim | Sim | Parcial | Tentativa automatizada | Sim | PARTIAL |
| Execução `/execucao` | Sim | Sim | Parcial | Não exaustivo | Sim | PARTIAL |
| Inteligência `/inteligencia` | Sim | Sim | Parcial | Não exaustivo | Sim | PARTIAL |
| Painel de vida `/inteligencia/vida` | Sim | Sim | Parcial | Não exaustivo | Sim | PARTIAL |
| Alertas decisão `/inteligencia/alertas` | Sim | Sim | Parcial | Não exaustivo | Sim | PARTIAL |
| Decisões `/inteligencia/decisoes` | Sim | Sim | Parcial | Não exaustivo | Sim | PARTIAL |
| Revisões desempenho `/inteligencia/revisoes` | Sim | Sim | Parcial | Não exaustivo | Sim | PARTIAL |
| Desempenho `/desempenho*` (5 rotas) | Sim | Sim | Parcial | Não exaustivo | Sim | PARTIAL |
| Adaptação `/adaptacao` | Sim | Sim | Sim (propostas visíveis) | Não exaustivo | Sim | PARTIAL |
| Revisão semanal `/revisao` | Sim | Sim | Parcial | Não exaustivo | Sim | PARTIAL |
| Revisão diária `/revisao-diaria` | Sim | Sim | Parcial | Não exaustivo | Sim | PARTIAL |
| Estratégia/Planejamento/Ciclos/Capacidade/Cenários | Sim | Sim | Parcial | Não exaustivo | Sim | PARTIAL |
| Estudos `/estudos` | Sim | Sim | Parcial | Tentativa automatizada | Sim | PARTIAL |
| Carreira `/carreira` (planejado) | Sim | Sim | N/A | N/A | Sim | PARTIAL |
| Finanças/Saúde/Treinamento/Leitura/Tempo | Sim | Sim | Parcial | Não exaustivo | Sim | PARTIAL |
| Importações `/importacoes` | Sim | Sim | Parcial | Não exaustivo | Sim | PARTIAL |
| Integração `/integracao` | Sim | Sim | Parcial | Não exaustivo | Sim | PARTIAL |
| Configurações `/configuracoes` | Sim | Sim | Parcial | Não exaustivo | Sim | PARTIAL |

## Jornadas executadas

| Jornada | Resultado | Evidência / observação |
|---|---|---|
| Login/setup com passkey virtual | PASS | `d28-screenshots/00-after-login.png`, `j-login.png` |
| Inventário de rotas (34) | PASS | `d28-report.json`, screenshots `route-*.png` |
| Responsividade rápida (390/360/1280) em rotas-chave | PARTIAL | screenshots `mobile-*`, `laptop-*` |
| A - criar objetivo/projeto/tarefa | PARTIAL | scripts não lançaram exceção; persistência do objetivo não confirmada por texto (`persistenceGoals=false`) — requer verificação manual/seletores mais específicos |
| B - estudo/evolução | NOT TESTED completo | apenas visita/primeiro pass; sem jornada completa com validação de série |
| C - inteligência/adaptação/decisão | PARTIAL | `/adaptacao` abriu e reportou presença de propostas; decisão aceita/rejeitada/adiada não executada end-to-end nesta passagem |
| D - persistência/reload | PARTIAL | reload executado; confirmação textual de objetivo criado falhou no script |

## Evidências

- Screenshots: `/tmp/opencode/d28-screenshots/` (primeiro pass e jornadas).
- Relatórios máquina: `/tmp/opencode/d28-report.json`, `/tmp/opencode/d28-report-firstpass.json`, `/tmp/opencode/d28-journeys.json`.
- Logs servidor: `/tmp/opencode/browser-dev.log`.
- Backup drill: `/tmp/opencode/personal-os-drill-29DCcl/drill-summary.json`.

## Problemas encontrados

| Sev | Problema | Evidência | Status |
|---|---|---|---|
| P1 | Suíte E2E do repositório falhou 13/14 (1 skip) por `NS_ERROR_CONNECTION_REFUSED` em `https://localhost:8788` | saída `npm run test:e2e` desta sessão | Aberto (ambiente/execução; servidor não estava ativo no modo esperado pelo config) |
| P2 | Jornada automatizada de criação/persistência de objetivo não confirmou texto após reload | `d28-journeys.json` `persistenceGoals=false` | Aberto (pode ser seletor/formulário/fluxo; precisa investigação) |
| P3 | Console error 401 em carga inicial | `d28-report.json` consoleErrors | Aceitável/esperado em contexto auth; monitorar |

## Correções realizadas nesta sessão

- Corrigidos 15 erros/1 warning ESLint na Delivery 27 (imports não usados, type alias, hook deps, set-state-in-effect, no-useless-assignment).
- Corrigido teste de domínio `adaptation.test.ts` para refletir limitação explícita "Nenhuma ação é executada automaticamente".
- Corrigido teste API `adaptation-api.test.ts` que esperava 409 com versão inválida; ajustado para caso de conflito real (versão à frente do estado atual).

## Limitações

- WebAuthn exercitado via autenticador virtual CDP Chromium; Firefox/fluxo real de dispositivo não coberto.
- Aceitação por navegador foi automatizada por scripts Playwright ad-hoc, não inspeção manual humana completa.
- Não foram executadas todas as jornadas A-D com todas as asserções de negócio solicitadas; algumas marcadas PARTIAL/NOT TESTED.
- E2E do repositório não reexecutado após subir servidor dedicado para Playwright config; precisa rerun controlado.
- Não houve deploy, migração remota, escrita remota, DNS/secrets/billing.

## Estado Git

Árvore de trabalho já estava suja antes desta sessão e permaneceu suja; mudanças pré-existentes preservadas. Esta sessão adicionou/corrigiu arquivos de Delivery 27 e criou este documento de qualidade. Nenhum commit/push/PR realizado.

## Consolidação D31 (2026-11-26)

Evidência executada em ambiente local isolado/sintético (Node v24.22.3, Playwright Chromium headless, WebAuthn virtual CDP, `/tmp/opencode/browser-env`, HTTPS localhost:8788). Detalhes e artefatos: `docs/quality/DELIVERY_31_ACCEPTANCE_EVIDENCE.md` e `/tmp/opencode/d31-evidence/`.

| Item D28 | Status D31 | Evidência |
|---|---|---|
| Jornada A (objetivo/projeto/tarefa/conclusão/reflexo/persistência/reload/sem duplicação) | PASS | `d31-acceptance-report.json` A00-A13; screenshots `A-*.png` |
| Jornada B (estudo/sessões/histórico/séries/dashboard/reflexo/ausência vs zero) | PASS/PARTIAL | B02-B11 PASS; B01 criação área estudo retornou 404 no endpoint usado pelo script (PARTIAL) |
| Jornada C - aceitar/rejeitar/adiar em 3 propostas distintas pendentes | PASS | 3 propostas distintas (`1h8fa06` month accept, `nds3n2` week reject, `n8cfrh` quarter defer), confirmação, persistência, reload, histórico, sem execução automática |
| Jornada C - erros/idempotência/stale/decided/double-click | PARTIAL | stale coberto por D05 409; C02/C03 PARTIAL por ordem/desenho da automação; double-click evidência de código (submitting disable); C06 404 PASS |
| Jornada D - consistência/integridade | PASS/PARTIAL/NOT TESTED | 403/404/409/ausência explícita/persistência/referential integrity PASS; 400/401 PARTIAL por automação; 429/500/timeout NOT TESTED (sem fault injection seguro) |
| Persistência objetivo (P2 D28) | PASS | API create + reload + list + contagem sem duplicação |
| Adaptação diálogo/erro | PASS | diálogo confirma, fecha em sucesso; erros permanecem no diálogo por design existente |

**Limitações D31:** 429/500/timeout não induzidos; alguns casos PARTIAL por automação de teste (não falha de produto confirmada); reboot real/power loss NOT TESTED; sessão autônoma 2h NÃO iniciada; sem alegação 18h. Custo recorrente R$ 0.
