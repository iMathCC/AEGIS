# Entrega 2 — Fase 8a: temas claro (Mármore) e escuro (Gabinete)

## Objetivo
Oferecer dois temas sobre a mesma estrutura: **claro = "Mármore e verde profundo"** (direção B) e **escuro = "Gabinete de Leonardo"** (direção A), conforme escolha do proprietário.

## Escopo
- Tokens semânticos nos dois temas (`:root` e `:root.dark`), tipografia de títulos por tema (Fraunces no claro, Cormorant Garamond no escuro), fontes **autohospedadas** (`@fontsource`, licença OFL; sem requisição externa; compatível com a CSP `font-src 'self'`).
- Escolha em Configurações > Aparência: Automático (segue o aparelho), Claro, Escuro; preferência guardada só no navegador.
- Sem flash na abertura: `public/theme-init.js` (arquivo externo por causa da CSP) aplica o tema antes da primeira pintura.
- Gráficos (ECharts) leem os tokens e refazem ao trocar de tema.
- `theme-color` e cor de fundo do manifest acompanham.
- Fora de escopo: nome AEGIS, novo cockpit e navegação (fases seguintes, ver `docs/product/`).

## Arquivos alterados
`apps/web/src/index.css`, `src/lib/theme.ts`, `src/features/settings/{AppearanceSection,SettingsPage}.tsx`, `src/components/charts/EChartImpl.tsx`, `public/theme-init.js`, `index.html`, `vite.config.ts`, `package.json` (+ `@fontsource/fraunces`, `@fontsource/cormorant-garamond`), testes `test/theme.test.ts`, `e2e/theme.spec.ts`, `e2e/auth.spec.ts`, `scripts/prepare-browser-env.mjs`.

## Decisões técnicas
- Nenhum componente muda: já usavam tokens. Nenhuma cor fixa fora de `index.css`.
- Contraste **verificado por teste** (20 pares × 2 temas ≥ 4,5:1, WCAG AA), que lê o próprio `index.css`; um token novo sem par ou temas com tokens diferentes quebram o teste.
- Padrão = Automático. Quem abre o app em um aparelho em modo claro passará a ver o tema claro (antes só havia o escuro); a escolha explícita vale daí em diante.
- Ícones do PWA mantêm o fundo escuro atual; `manifest` usa o fundo escuro (tela de abertura).

## Testes
- Unitários: web 164, API 163 (e demais pacotes) passam; lint, typecheck, formatação e `npm audit --audit-level=high` (0 altas/críticas) ok; build ok com `theme-init.js` no precache.
- **E2E Chromium: 19/19 passam** (incluindo o novo `theme.spec.ts`: troca, persistência após recarregar, Automático seguindo `prefers-color-scheme`).
- Não executados: Firefox; verificação visual humana dos dois temas no celular.

## Achado de processo (importante)
O ambiente E2E (`/tmp/opencode/browser-env`) usava *links* que apontavam para uma **worktree antiga**; por isso os E2E rodados para o PR #25 (navegação "Dia a dia") validaram o código antigo, não o novo. Ao corrigir o ambiente, o E2E `auth.spec` falhou: o link "Estudos" agora fica na seção recolhida "Áreas da vida". A navegação funcionava (basta abrir a seção); o teste foi atualizado, e `prepare-browser-env.mjs` agora **refaz** links que apontam para outro checkout. O deploy `f77d0af4` (com a navegação) está em produção e não tem defeito funcional conhecido, mas sua validação E2E anterior não valia — esta fase refaz a validação com o código correto.

## Limitações e riscos
- Contraste foi medido por cálculo, não por leitura humana; cores de estados (alerta/sucesso) mudam entre temas e merecem olhar do proprietário.
- Dois conjuntos de fontes aumentam o *precache* (~12 arquivos `woff2/woff` de alguns dezenas de KiB cada; só o subconjunto latino).

## Estado de produção
Não implantado.

## Branch e PR
`feat/d2-phase-8-themes`.
