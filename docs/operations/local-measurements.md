# Medições locais — Entrega 6 e evoluções até a Entrega 18

Medidas feitas em **21/11/2026** contra o Worker local isolado (`wrangler dev --local`, HTTPS autoassinado em `https://localhost:8788`) durante a suíte Playwright completa. Não são medições de produção.

## 1. Método

- Latência de API e contagem de chamadas D1: spans capturados pelo explorer local do Wrangler (`POST /cdn-cgi/local/explorer/api/local/observability/query` sobre a tabela `spans`), agregados por `trace_id`. Foram amostradas 67 requisições HTTP (54 GET, 13 POST) e 163 spans D1.
- Bundle: saída do `vite build` + `vite-plugin-pwa`.
- CPU p95 **não foi medido**: o explorer local reporta duração de spans, não CPU faturável do Workers. O gate da `ROADMAP.md` §7 continua aberto até medição em ambiente publicado.

## 2. Resultados

| Métrica | Valor local | Budget (`ROADMAP.md` §7) | Situação |
| --- | --- | --- | --- |
| Latência HTTP p50 / p95 / máx | 39 ms / 113 ms / 214 ms | p95 < 500 ms (sem rede) | Dentro |
| Duração de span D1 p50 / p95 / máx | 8 ms / 23 ms / 91 ms | — | Referência |
| Spans D1 por requisição p50 / p95 / máx | 1 / 7 / 8 | ≤ 8 | Dentro (no limite) |
| Bundle inicial (JS) | 428,73 kB bruto / **129,86 kB gzip** | ≤ 250 kB gzip | Dentro |
| CSS | 26,77 kB / 5,48 kB gzip | — | Referência |
| PWA | 14 entradas de precache, 510,88 KiB | — | Somente shell; nenhuma resposta de API |

## 3. Interpretação e limitações

- O p95 HTTP de 113 ms inclui o overhead do servidor de desenvolvimento (`wrangler dev`), não representa latência de Workers em produção.
- O máximo de 8 spans D1 em uma requisição atinge exatamente o orçamento; qualquer endpoint novo deve justificar sua consulta adicional antes de ser adicionado.
- O bundle inicial está bem abaixo do limite, mas crescerá quando gráficos ECharts forem adotados (devem entrar como chunk lazy, conforme `AGENTS.md`).
- Medições de CPU faturável, p95 em produção, uso de cotas e Lighthouse em ambiente publicado ficam pendentes de autorização para deploy.
- Entrega 15: não houve nova medição de latência; o orçamento das rotas de inteligência é demonstrado por construção (5 consultas de domínio + 2 de contexto no dashboard; 6 + 2 na revisão, com teto de 8) e pelo drill/backup locais. O bundle inicial passou para 585,51 kB bruto / 162,01 kB gzip, ainda dentro de 250 kB gzip; o chunk lazy do ECharts permanece em 516,24 kB / 174,78 kB gzip, abaixo de 300 kB gzip. CPU p95 em produção continua sem amostra.
- Entrega 16: também sem nova medição de latência HTTP (a validação foi funcional, não de carga). O orçamento das rotas de planejamento é demonstrado por construção — composições com no máximo 8 consultas, incluindo as 2 de contexto — e coberto por testes de API/migração. `npm run check` (307 testes), `npm run test:integration` (38/38), `npm run backup:drill` (31 tabelas/43 linhas) e `wrangler deploy --dry-run` passaram em 22/11/2026 sob Node 24.22.3. O bundle inicial subiu para **628,97 kB bruto / 170,80 kB gzip** (CSS 31,69 kB / 6,32 kB gzip), ainda dentro de 250 kB gzip; o chunk lazy do ECharts segue em 516,24 kB / 174,78 kB gzip, abaixo de 300 kB gzip. O pacote do Worker no dry-run foi 2403,24 KiB / 415,41 KiB gzip. CPU p95 em produção permanece sem amostra representativa; não foi gerada carga artificial.
- Entrega 17: **não houve nova medição de latência HTTP, de spans D1 nem de CPU p95**; a validação foi funcional, de contrato, migração e build, sob Node 24.22.3. O orçamento de consultas é demonstrado por construção e coberto por testes: as rotas `/life/*` ficam no máximo em 8 consultas, incluindo as 2 de contexto; o painel usa uma consulta com subconsultas escalares porque `UNION ALL` de onze termos estourou o limite do D1 em teste local. `npm run check` passou com **331 testes** (domínio 89, shared 19, web 65, API 158) e `npm run test:integration` com **43/43** (9 arquivos; 5 de migração `0008` e 8 de API `life`). `npm run format:check`, `npm run lint`, `npm run typecheck`, `npm run build`, `npm run backup:drill` (**43 tabelas/56 linhas**, SHA-256 de ida/volta igual), `npm run db:generate` (sem drift), `npm run deploy:check`, `wrangler deploy --dry-run` e `npm audit --audit-level=high` (exit 0; 8 moderados dev-only já classificados) passaram em 22/11/2026. O bundle inicial subiu para **669,51 kB bruto / 179,54 kB gzip** e o CSS para **32,30 kB / 6,38 kB gzip**, ambos dentro dos limites documentados; o chunk lazy do ECharts permanece em **516,24 kB / 174,78 kB gzip**, abaixo de 300 kB gzip. O Worker no dry-run ficou em **2521,46 KiB / 436,20 KiB gzip**. Nenhum deploy, publicação, migração remota ou carga artificial foi executado; CPU p95 em produção segue sem amostra representativa e o rate limit de aplicação permanece residual também em `/life/*`.
- Entrega 18: **não houve nova medição de latência HTTP, de spans D1 nem de CPU p95**; a validação foi funcional, de contrato, migração e build, sob Node 24. O orçamento das rotas de decisão é demonstrado por construção: uma consulta de fatos com subconsultas escalares, uma de séries (com blocos aninhados de no máximo cinco termos, limite observado no D1 local), três de leitura de contexto e uma mutação em lote, somadas às duas consultas de contexto do middleware (no máximo oito). O bundle inicial subiu para **715,49 kB bruto / 187,98 kB gzip**, ainda abaixo de 250 kB gzip; o chunk lazy do ECharts permanece em **516,24 kB / 174,78 kB gzip**, abaixo de 300 kB gzip. `wrangler deploy --dry-run` passou com **2624,64 KiB / 459,27 KiB gzip**. Nenhum deploy ou carga artificial foi executado; CPU p95 em produção segue sem amostra representativa e o rate limit de aplicação permanece residual também nas rotas de decisão.

- Entrega 21: **não houve nova medição de latência HTTP, spans D1 ou CPU p95 em produção**; a validação foi
  funcional, de orçamento instrumentado, migração e build, sob Node 24.22.3. O middleware central de rate limit
  adiciona uma escrita D1 por rota limitada e foi medido junto das composições: `/planning/dashboard` caiu de
  `prepares:20` para `4` (1 `batch` de 1), `/intelligence/dashboard` de `7` para `4` (1 `batch` de 1),
  `/planning/capacity` de `4` para `5` e `/planning/prioritization` de `7` para `8`. Os tetos automatizados são
  5/5/8/5, com zero `exec()` e no máximo um `batch()` por rota; um `UNION ALL` longo foi substituído por subconsultas
  escalares após erro `too many terms in compound SELECT` no D1 local. `npm test` passou com **442 testes**
  (domínio 136, shared 27, web 89, API 190), `test:integration` com **48/48**, E2E **13/1 skip** e script **6/6**.
  Build: `720,42 kB / 189,64 kB gzip`, CSS `33,53 kB / 6,54 kB gzip`, ECharts lazy `516,24/174,78 kB`, precache
  15 entradas/1311,79 KiB; dry-run `2659,11 KiB / 465,39 KiB gzip`. Nenhum deploy, carga artificial ou medição
  remota foi executado; CPU p95 em produção segue sem amostra representativa.

- Entrega 22: **não houve nova medição de latência HTTP em ambiente publicado, de CPU p95 nem de cotas D1**.
  As sondas locais em [`apps/api/test/release/local-probes.test.ts`](../../apps/api/test/release/local-probes.test.ts)
  passaram **6/6** sob Node 24.22.3: oito leituras concorrentes de `/planning/dashboard` e
  `/intelligence/dashboard` mantiveram `200`, no máximo 5 statements por requisição, no máximo 1 `batch()` e zero
  `exec()`; health fez 1 `prepare`, CSRF e 404 fizeram 0 e não consumiram `rate_limits`; 11 requisições concorrentes
  de setup produziram exatamente um `429` sem vazar para a sessão autenticada; D1 indisponível gerou health `503`
  e rota protegida `>= 500` sem vazar a mensagem sintética, com recuperação `200`; a simulação `0003 → 0010`
  preservou dados e índices e impediu operação silenciosa sobre `0003`. O teste emite linhas
  `local_synthetic_probe` com min/max de latência e máximo de statements, **somente no contexto de teste**. Esses
  números não são p95 de produção; ver [`OBSERVABILITY.md`](OBSERVABILITY.md) §4.

## 4. Comandos para reproduzir

```bash
npm run test:e2e:env -- --reset
# iniciar o Worker local em 8788 conforme instrução impressa pelo script
npm run test:e2e
# consultar spans via /cdn-cgi/local/explorer/api/local/observability/query
npm run build
```
