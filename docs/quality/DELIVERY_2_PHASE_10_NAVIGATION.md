# Entrega 2 — Fase 10: navegação v2

## Objetivo
Reduzir o menu de ~25 itens a cinco destinos que respondem às perguntas do produto, com busca rápida e captura a um toque no celular.

## Escopo
- Destinos: **Hoje** (`/`), **Semana** (`/planejamento/semana`), **Planejar** (`/planejar`), **Revisar** (`/revisar`), **Vida** (`/vida`); mais "Mais" (análise avançada) e Configurações.
- Páginas-índice (`HubPage`) para Planejar, Revisar e Vida. Nenhuma rota existente mudou.
- Menu lateral: itens do destino ativo aparecem logo abaixo dele.
- Barra inferior no celular: Hoje · Semana · ＋ (captura) · Revisar · Mais.
- Paleta de comandos (Ctrl/Cmd+K; botão "Buscar"): busca sem acento, ações (nova tarefa, planejar semana, encerrar o dia).
- Correção: o aviso "Plano da semana salvo." sumia quando o editor remontava após o reload (causa da falha intermitente no E2E semanal); agora vive no componente pai.

## Arquivos principais
`lib/navigation.ts`, `lib/commands.ts`, `lib/capture.ts`, `app/AppShell.tsx`, `app/BottomBar.tsx`, `app/CommandPalette.tsx`, `features/hubs/HubPage.tsx`, `app/routes.tsx`, `features/weekly-plan/WeeklyPlanPage.tsx`.

## Decisões
- "Planejar/Revisar/Vida" não entram na barra inferior (limite de 5 alvos); ficam no menu "Mais" do celular.
- Paleta usa `<dialog>` modal (foco preso e Esc nativos) com padrão ARIA combobox/listbox.
- Destinos usam `Link`, pois `NavLink` sobrescreve `aria-current`.

## Testes
- Unitários web: 172 aprovados (novos: destinos e `commands`).
- Lint, typecheck e build: sem erros.
- E2E Chromium (servidor local isolado, WebAuthn virtual): navegação, auth, cockpit (5), plano semanal (2) = 9/9. Rodada completa anterior: 18/20, com as 2 falhas diagnosticadas e corrigidas acima.

## Não executado / limitações
- Rodada completa final dos 20 E2E não repetida após a correção (rodei os 9 relacionados); Firefox não executado.
- Sem validação física da barra inferior e da paleta em dispositivo real.
- Revisar/Vida/Planejar são índices simples; "Cockpit v2" é a Fase 11.

## Produção
Nada implantado. Requer "sim" explícito para deploy.
