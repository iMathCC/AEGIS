# Entrega 2 — Fase 7: navegação enxuta para o uso diário

## Objetivo
Reduzir o ruído do menu (mais de 30 itens no grupo "Núcleo") para que a rotina diária fique à frente e o restante seja encontrado sem competir por atenção.

## Escopo
- Seção fixa **Dia a dia**: Cockpit, Tarefas, Semana, Revisão diária, Revisão semanal, Observações, Objetivos, Projetos, Execução.
- Seções recolhíveis **Análise e estratégia** (demais itens do núcleo) e **Áreas da vida**; **Sistema** permanece fixa.
- Uma seção recolhida abre sozinha quando a rota atual está dentro dela.
- Fora de escopo: identidade visual (aguarda alinhamento com o proprietário), rotas, dados, API e migrations — nada disso mudou.

## Arquivos alterados
- `apps/web/src/lib/navigation.ts` (`DAILY_NAVIGATION_KEYS`, `navigationSections()`).
- `apps/web/src/app/AppShell.tsx` (renderização por seção com `<details>`).
- `apps/web/test/navigation.test.ts`.

## Decisões técnicas
- Dados de navegação existentes preservados; a reorganização é uma função pura testável, sem duplicar nem perder itens.
- `<details>/<summary>` nativo: teclado e leitor de tela sem JavaScript extra.
- A lista diária é uma escolha de produto reversível, concentrada em uma constante.

## Testes
- Web: 120 passaram; API: 272 passaram; lint e typecheck sem erros.
- E2E Chromium: **18 passaram, 0 falhas** (cockpit, plano semanal, revisão, observações, shell/PWA/acessibilidade/responsividade).
- Não executados: Firefox (limitação conhecida do ambiente de autenticação); validação física em celular da nova navegação.

## Limitações e riscos
- Os itens de análise ficam a um toque a mais de distância. Se o uso real mostrar que algum merece destaque, basta incluí-lo em `DAILY_NAVIGATION_KEYS`.
- Nenhum item foi removido; as rotas continuam acessíveis por URL.

## Estado de produção
Não implantado. Existe só no repositório até autorização de deploy.

## Branch e PR
`feat/d2-phase-7-daily-navigation` (PR para `main`).
