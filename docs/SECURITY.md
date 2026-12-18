# Segurança — Personal OS

- **Versão:** 1.0 (Fase 0)
- **Data:** 2026-11-20
- **Status:** Proposta para aprovação
- **Escopo:** aplicação, API, dados, autenticação, backups, IA e cadeia de suprimentos

O Personal OS armazena dados financeiros e de saúde de um único usuário e é exposto na internet. Segurança não é opcional. Este documento define requisitos mínimos; a implementação deve comprová-los com testes e checklist de PR.

---

## 1. Modelo de ameaças (resumo)

### 1.1 Ativos

| Ativo | Sensibilidade |
| --- | --- |
| Transações e saldos | Alta |
| Registros de saúde, humor, sono, peso | Alta |
| Dados pessoais importados (finanças, saúde, treino, leitura, tempo) e relatórios de importação | Alta |
| Objetivos, notas, reflexões | Média/Alta |
| Credenciais de passkey e códigos de recuperação | Crítica |
| Sessões e tokens | Crítica |
| Backups/exportações | Crítica |
| Chave de IA (BYOK), se usada | Crítica |
| Segredos de deploy (Cloudflare/GitHub) | Crítica |

### 1.2 Atores e superfícies

- Usuário legítimo (desktop/celular, redes não confiáveis).
- Atacante anônimo na internet (varredura, força bruta, abuso de cota).
- Atacante com posse de um dispositivo/sessão.
- Serviço externo opcional de IA.
- Dependência comprometida (npm/action).
- Provedor de nuvem (Cloudflare) — confiança operacional.

### 1.3 Ameaças e mitigações

| Ameaça | Vetor | Mitigação |
| --- | --- | --- |
| Phishing/roubo de senha | Login | Passkeys resistentes a phishing; sem senha reutilizável |
| Força bruta | Endpoints de auth | Rate limit por IP + desafio de uso único + passkeys |
| Sequestro de sessão | XSS, dispositivo perdido | Cookie HttpOnly/Secure/SameSite; CSP; revogação; expiração |
| CSRF | Formulários cross-site | SameSite=Lax + validação de `Origin` + token CSRF |
| XSS | Notas, títulos, Markdown, URLs | Escapar por padrão; sanitizar Markdown; CSP; allowlist de URLs |
| Injeção SQL | Filtros/ordenação | Drizzle parametrizado; nunca concatenar SQL; allowlist de ordenação |
| IDOR | IDs em rotas | Single-tenant + verificação de existência; sem confiar em IDs do cliente |
| Exfiltração via IA | Envio de dados a LLM | Desabilitado por padrão; consentimento; redaction; escopo mínimo |
| Vazamento em logs | Console/erros | Nunca logar tokens, cookies, notas ou valores financeiros |
| Vazamento de backup | R2/arquivo local | Bucket privado, URLs assinadas curtas, retenção, criptografia opcional |
| Abuso de cota/custo | Requisições em massa | Rate limit, body limit, auth obrigatória, monitoramento |
| Supply chain | npm/GitHub Actions | Lockfile, versões fixas, `npm audit`, Actions pinadas por SHA, revisão |
| Compromisso da conta Cloudflare | Painel | 2FA, token de API com escopo mínimo, secrets separados |
| Perda de dados | Falha/erro humano | Backups + Time Travel + teste de restauração |
| Enumeração de usuário | Auth | Single-user; respostas genéricas; sem cadastro público |

### 1.4 Fora do escopo (risco residual documentado)

- **E2EE:** o provedor (Cloudflare) tecnicamente acessa dados em repouso. Mitigação futura: criptografia no cliente para dados ultra-sensíveis (não na v1).
- **Multiusuário/RBAC:** não existe.
- **Certificações (SOC2 etc.):** não aplicável.
- **Proteção contra admin comprometido:** se a conta Cloudflare for comprometida, os dados podem ser acessados. Mitigação: 2FA, tokens escopados, monitoramento de deploy.
- **Ataques de canal lateral no runtime compartilhado:** mitigado pelo modelo de isolates da Cloudflare; fora do controle do app.

---

## 2. Autenticação

### 2.1 Decisão

**Passkeys (WebAuthn) como método primário**, com códigos de recuperação de uso único. Sem senha.

Justificativa:

- Resistente a phishing e credential stuffing.
- Verificação ECDSA (P-256) cabe no orçamento de 10 ms de CPU do free tier, ao contrário de PBKDF2/Argon2 com iterações seguras.
- WebCrypto disponível no Workers; `@simplewebauthn/server` suporta Workers (validar com benchmark na Fase 1).

### 2.2 Requisitos

- RP ID e Origin configurados por ambiente (`RP_ID`, `ORIGIN`), nunca derivados de header.
- Desafio aleatório ≥ 16 bytes, armazenado com TTL de 10 min, uso único.
- Verificar `type`, `challenge`, `origin`, `rpIdHash`, flags (`UP` e `UV` exigidos), assinatura e contador. Exceções do `@simplewebauthn/server` (origin/RP ID/UP/UV/assinatura inválidos) são convertidas para `401 UNAUTHENTICATED`; nunca vazam como 500.
- Contador zero ou crescente é aceito. Contador igual ou regressivo é **anomalia auditada** (`counter_anomaly`), preservando o último valor confiável em vez de rejeitar a autenticação legítima.
- Múltiplas passkeys permitidas (ex.: celular + chave física) para evitar lockout.
- Códigos de recuperação: 10 códigos de 128 bits, exibidos uma vez, armazenados como SHA-256, uso único; usar um invalida todas as sessões e exige nova passkey.
- Bootstrap: `SETUP_TOKEN` secreto e de alta entropia; endpoint desabilitado após `setup_completed_at`.
- Sem cadastro público; segundo usuário não pode ser criado.
- Log de eventos de auth em `audit_log` (sem token/chave).

### 2.3 Sessões

- Token de 256 bits gerado com `crypto.getRandomValues`; armazenado apenas como SHA-256.
- Cookie `__Host-pos_session`: `HttpOnly; Secure; SameSite=Lax; Path=/` (sem `Domain`), `Max-Age` de 90 dias.
- Expiração absoluta 90 dias; inatividade 30 dias; nova sessão em login/setup (recuperação não cria sessão).
- `last_seen_at` atualizado no máximo 1×/hora para reduzir escritas.
- Revogação individual e global; botão “sair de todos os dispositivos”.
- Limite de 10 sessões ativas; excedente revogado por LRU no mesmo `db.batch()` da criação, reforçado por guard SQL condicional.
- Sessão validada no D1 em toda requisição protegida; não é aceita se `revoked_at` ou `expires_at` no passado ou se excedeu inatividade.

### 2.4 CSRF

- `SameSite=Lax` reduz risco, mas não é suficiente para todos os casos.
- Toda mutação exige `Origin` presente e igual a uma allowlist explícita (`ORIGIN`/`ALLOWED_ORIGINS`).
  Quando `Origin` está ausente, `requestOrigin()` usa a origem do `Referer` como **fallback apenas dessa comparação**
  (`apps/api/src/modules/auth/security.ts:62-77`); isso **não** dispensa o token CSRF, que continua obrigatório em
  toda mutação. `Referer` nunca é aceito como substituto do token.
- Token CSRF de 128 bits em cookie `pos_csrf` (não HttpOnly) + header `X-CSRF-Token`; comparação em tempo constante e verificação HMAC com `CSRF_SECRET`. O subject é o hash da sessão (`session:<hash>`) quando autenticado e `anon:<vid>` no pré-login, onde `pos_vid` é um cookie opaco de dispositivo.
- `GET /auth/csrf` emite o token anônimo; após setup/login/logout o subject muda e o cliente renova o token. O frontend guarda o token **apenas em memória** (nunca `localStorage`/`sessionStorage`).
- Requisições `GET/HEAD/OPTIONS` são isentas e não mudam estado.
- Mutações exigem `Content-Type: application/json`; qualquer outro valor é recusado com `403 FORBIDDEN`.

### 2.5 Rate limiting

| Endpoint | Limite | Janela / chave |
| --- | --- | --- |
| `POST /auth/login/options` | 30 req | 15 min por IP (hash) |
| `POST /auth/login/verify` | 10 req + 5 falhas | 15 min por IP (hash) |
| `POST /auth/setup/*` | 10 req + 5 falhas | 15 min por IP (hash) |
| `POST /auth/recovery/verify` | 5 req | 5 min por IP (hash) |
| `POST /auth/recovery/register/*` | 10 req | 5 min por IP (hash) |
| Leituras autenticadas | 600 req | 1 min por usuário |
| Escritas autenticadas | 300 req | 1 min por usuário |

**Estado atual (Entrega 9, atualizado na Entrega 15):** os limites acima estão implementados nas rotas `/auth/*`. As rotas
`/studies/*`, `/goals/*`, `/projects/*`, `/tasks/*`, `/execution/*` e `/intelligence/*` contam apenas com sessão válida, validação Zod e
proteção DDoS de rede da Cloudflare — **não** há limite de aplicação por usuário nelas. As linhas “leituras/escritas
autenticadas” descrevem a política pensada para rotas protegidas em geral, mas ainda não são aplicadas a esses módulos.
O helper custa 2 consultas D1 por requisição e estouraria o orçamento de 8 do dashboard de execução; cobrir todos os
módulos de uma vez é mudança de comportamento que depende de decisão separada.

Implementação em D1 (`rate_limits`), janela fixa com upsert atómico; contadores de falha usam a chave `failure:<prefix>:<id>` na mesma tabela. Respostas excedentes retornam `429` com `Retry-After`. **Falha fechada:** se o D1 não responder em qualquer etapa da verificação/gravação, a rota responde `503 DEPENDENCY_UNAVAILABLE` — inclusive leituras. Cloudflare fornece proteção DDoS de rede, mas não substitui limites de aplicação. Somente `CF-Connecting-IP` é confiável como IP do cliente; IP e UA são salvos como hash com salt (`IP_HASH_SALT`). Exportação/importação e limite global por IP ainda não implementados (Fases posteriores).

---

## 3. Autorização

- Single-tenant: toda requisição autenticada pertence ao único usuário.
- Ainda assim, validar existência e estado (`deleted_at`, `archived_at`) de cada recurso.
- Não confiar em `userId` enviado pelo cliente; não existe na API.
- Operações administrativas (`/usage`, `/admin/recompute`, purge) exigem sessão autenticada + confirmação explícita; não há papel admin separado na v1.
- Jobs internos não expõem HTTP; usam binding D1 diretamente no contexto do Worker.
- IA nunca recebe credenciais nem permissão de escrita.

---

## 4. Proteção contra XSS e conteúdo

- React escapa por padrão; **proibido** `dangerouslySetInnerHTML` sem sanitização.
- Markdown de notas: renderizar com sanitizador allowlist (ex.: `marked` + `DOMPurify` no cliente ou sanitização no servidor). Preferir renderização no cliente com DOMPurify; testar payloads.
- URLs: permitir apenas `https:`, `http:` (com aviso) e `mailto:`; bloquear `javascript:`, `data:` e `file:`.
- Imagens externas (capas de livros): `referrerpolicy="no-referrer"`, `loading="lazy"`, allowlist de domínios ou proxy; não renderizar SVG de terceiros.
- CSP (produção):

```text
default-src 'self';
script-src 'self';
style-src 'self' 'unsafe-inline';   # Radix/shadcn usam estilos inline; revisar
img-src 'self' data: https:;
font-src 'self';
connect-src 'self';
worker-src 'self';
manifest-src 'self';
frame-ancestors 'none';
base-uri 'none';
form-action 'self';
object-src 'none';
upgrade-insecure-requests;
```

- `style-src 'unsafe-inline'` é uma concessão; avaliar nonce/hash se viável. Nunca usar `unsafe-eval`.
- Headers: `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `Permissions-Policy` mínima, `Strict-Transport-Security`, `Cross-Origin-Opener-Policy: same-origin`, `Cross-Origin-Resource-Policy: same-origin`.
- `frame-ancestors 'none'` (sem embed).
- Service worker: apenas same-origin; limpar caches no logout; não cachear respostas com `Cache-Control: no-store`.

---

## 5. Validação e integridade

- Zod em **toda** entrada: body, query, params, headers relevantes.
- Limites de tamanho: corpo 256 KB (import 5 MB), strings, arrays (máx. 500 no bulk), profundidade de JSON.
- Rejeitar propriedades desconhecidas (`strict`) para evitar mass assignment.
- Saída serializada por DTO allowlist; nunca retornar linha crua do banco.
- Ordenação e filtros com allowlist de colunas; nunca interpolar nomes de coluna.
- Drizzle parametriza valores; SQL bruto só com revisão e `sql` template seguro.
- Regras de domínio validadas no serviço (não só no cliente).
- Concorrência otimista via `version`/`If-Match`.
- Idempotência em criação/importação para evitar duplicatas por retry.

### 5.1 Atomicidade em autenticação

- Mutação de auth e sua linha de `audit_log` são sempre enviadas no mesmo `db.batch()`; nunca há gravação sem auditoria.
- Uso único de challenge, código de recuperação e `recoveryToken` é garantido por `INSERT` de guard em `idempotency_keys` (chave primária) + `UPDATE ... WHERE consumed_at IS NULL` com verificação de `changes()`. Violação de `UNIQUE` é traduzida para `409 CONFLICT`, nunca 500.
- O limite de 10 sessões usa guard SQL condicional no mesmo batch da criação; revogações LRU e suas auditorias atômicas acompanham a nova sessão.
- Testes de concorrência cobrem challenge duplo, código duplo e 14 logins simultâneos, verificando no banco o consumo único, a contagem de sessões e a correspondência um-para-um com a auditoria.

---

## 6. Proteção de dados

### 6.1 Classificação

| Classe | Exemplos | Controles |
| --- | --- | --- |
| Crítica | Tokens, chaves, códigos de recuperação | Hash/segredo, nunca exportar, acesso mínimo |
| Sensível | Finanças, saúde, notas | Auth, TLS, logs redigidos, backup privado |
| Interna | Títulos, metas, projetos | Auth |
| Pública | Nome do app, health check | Nenhum dado pessoal |

### 6.2 Em repouso

- D1 e R2 usam criptografia gerenciada pela Cloudflare (AES-256 em repouso, conforme provedor).
- Sem E2EE na v1; risco residual documentado.
- Backups R2: bucket privado, sem acesso público, lifecycle de 8 semanas, URLs assinadas com expiração ≤ 5 min.
- Exportações locais: responsabilidade do usuário; UI avisa que o arquivo contém dados sensíveis.

### 6.3 Em trânsito

- HTTPS obrigatório; HSTS com `max-age` ≥ 6 meses; redirect HTTP→HTTPS.
- Sem conexões HTTP para serviços externos; apenas HTTPS com validação de certificado.
- IA: endpoint HTTPS, timeout, sem envio de headers/cookies.

### 6.4 Minimização e retenção

- Coletar apenas o necessário para as funcionalidades.
- `ip_hash` com salt (não armazenar IP puro) em sessões/auditoria.
- `user_agent` resumido/hash.
- Retenção conforme DATA_MODEL §9; purga mensal **somente após política humana aprovada**. Na Entrega 21 nenhuma expiração ou deleção automática foi implementada, inclusive para `operation_results` (DATA_MODEL §9.1).
- Exportação não inclui tokens, sessões, challenges, rate limits ou segredos.
- Exclusão de conta: procedimento documentado (purge após confirmação + export obrigatório).

### 6.5 Logs

- Estruturados, com request ID, rota, status e duração de parede; **sem contagem de linhas D1**.
- Formato emitido pelo Worker: `api_request` com `requestId`, `method`, `path` (sem query string), `status`, `durationMs` e `code` de erro quando aplicável. Eventos `auth_failure` e `dependency_unavailable` usam os mesmos campos de contexto, sem corpo.
- Cloudflare: `redact_query_string = true` e `invocation_logs = false`; logs de invocação automática não substituem os logs estruturados da aplicação.
- **Nunca** logar: cookies, Authorization, corpos de auth, notas, valores de transações, conteúdo de saúde, chaves de IA, IP puro ou User-Agent.
- Erros internos: logar apenas `level`, `message`, `requestId` e `errorName`; **sem stack trace**, SQL ou corpo da requisição. Resposta ao cliente é sempre `{ error: { code: 'INTERNAL_ERROR', message: 'Erro interno.', requestId } }`.
- Retenção de logs do provedor: 3 dias (free). Não depender deles para auditoria.

---

## 7. Segredos e configuração

- Segredos nunca no repositório: `.dev.vars`, `.env*` no `.gitignore`.
- Produção: `wrangler secret put` (`SETUP_TOKEN`, `CSRF_SECRET`, `IP_HASH_SALT`, `AI_API_KEY` opcional, `R2_*`). `wrangler.local.toml` contém apenas valores dummy para desenvolvimento; nunca segredos reais.
- `apps/api/wrangler.toml` é um modelo com placeholders; o Wrangler não interpola `${VAR}`. `npm run deploy:prepare` gera `apps/api/wrangler.production.toml` (gitignored, modo `0600`) a partir de `RP_ID`, `ORIGIN` e `D1_DATABASE_ID` vindos do ambiente; `npm run deploy:check` valida o resultado antes de qualquer deploy. Detalhes em `docs/operations/deploy.md`.
- CI: GitHub Actions Secrets; token Cloudflare com escopo mínimo (Workers Scripts:Edit, D1:Edit, R2:Edit somente se backup).
- Rotação: setup token após bootstrap; chave de IA ao menor sinal de exposição; token Cloudflare a cada 90 dias ou em incidente.
- Separar credenciais por ambiente; nunca reutilizar token pessoal em CI.
- 2FA obrigatório na conta Cloudflare e GitHub.
- Ações do GitHub pinadas por SHA (não `@main`/`@v1`).
- `npm ci` com lockfile; `npm audit` no CI (falha em high/critical); Dependabot habilitado.
- Revisar dependências novas; justificar no PR (ver AGENTS.md).

---

## 8. Segurança de IA (opcional)

- Desabilitada por padrão; requer consentimento explícito e chave do usuário (BYOK).
- Enviar apenas o recorte necessário: métricas agregadas e textos selecionados; nunca o banco inteiro, transações brutas ou credenciais.
- Redaction de nomes, contas, valores absolutos quando não indispensáveis.
- Não enviar dados de saúde/finanças sem confirmação por chamada ou configuração explícita.
- Timeout (ex.: 20 s), limite de tokens, retry limitado, sem streaming de dados sensíveis para logs.
- Registrar provedor, modelo, versão de prompt e hash do input; não armazenar a resposta bruta se contiver PII desnecessária.
- Respostas do LLM são tratadas como **não confiáveis**: renderizar como texto sanitizado, nunca executar instruções.
- Prompt injection: separar instruções de dados; não permitir que conteúdo do usuário altere ferramentas/permissões; sem tool calling que escreva dados na v1.
- Falha da IA não bloqueia o app; UI mostra estado e permite continuar.

---

## 9. Backups, exportação e continuidade

- D1 Time Travel (7 dias no free) é recuperação operacional, **não** backup do usuário.
- Export completo sob demanda; lembrete mensal na UI se o último export > 30 dias.
- Backup automático semanal para R2 privado (se habilitado) + retenção de 8 semanas.
- Teste de restauração trimestral em ambiente local; registrar resultado em `docs/operations/restore-drill.md`. Drill da Entrega 6 executado em banco isolado: 15 tabelas/25 linhas, checksum ida/volta igual, 11/11 triggers, 0 FKs inválidas, nenhuma tabela sensível restaurada. Na Entrega 13 a allowlist passou a 16 tabelas (inclui `goal_milestones`) e o drill isolado repetido com 16 tabelas/26 linhas manteve checksum igual, 11/11 triggers e 0 FKs.
- Exportação inclui checksum; importação valida antes de aplicar.
- RTO/RPO informais: RPO ≤ 7 dias (backup semanal) ou ≤ 24 h se export diário manual; RTO ≤ 1 h (recriar Worker + importar).
- Plano de saída: exportar JSON/CSV, `wrangler d1 export`, migrar domínio/Worker; sem dependência de formato proprietário.

---

## 10. Segurança do frontend

- Sem chaves/segredos no bundle (apenas `VITE_*` públicos; nenhum segredo).
- `VITE_*` é público por definição; nunca usar para credenciais.
- Dependências de UI revisadas; shadcn copiado e auditável.
- Links externos: `rel="noopener noreferrer"`.
- Downloads de exportação: `Content-Disposition: attachment`, `X-Content-Type-Options: nosniff`.
- Formulários: autocomplete adequado; token CSRF e dados de sessão ficam apenas em memória — **proibido** `localStorage`/`sessionStorage` para credenciais.
- Cache do service worker limpo no logout; **nenhuma** resposta de `/api/v1/*` entra em cache. Todas as respostas de API enviam `Cache-Control: no-store, no-cache, must-revalidate`. A limpeza remove todos os caches exceto os de precache `workbox-precache-v2-*`, que contêm apenas assets públicos do shell. O service worker não usa `runtimeCaching` e remove caches obsoletos (`cleanupOutdatedCaches`).
- Aviso de sessão expirada e redirecionamento seguro (sem open redirect; validar `returnTo` interno).
- Estado autenticado obtido somente por `GET /auth/me`: `401` leva à tela de login com aviso de sessão expirada; falha de rede mostra erro com retry e nunca libera o shell. O shell e o dashboard não leem cookies nem armazenam tokens; nenhum dado de domínio é inferido no cliente.
- Caches do service worker e DTOs de `/api/v1` são tratados como dados privados; os 6 itens de navegação sem módulo implementado (1 `not-configured` e 5 `planned`) não renderizam formulários que possam enviar dados a endpoints inexistentes. `goals` passou a ser disponível na Entrega 13 e consome somente `/api/v1/goals` pelo cliente HTTP tipado.

---

## 11. Segurança de CI/CD

- Branch `main` protegida (PR + CI verde; aprovação em migrations).
- Deploy somente via workflow; sem `wrangler deploy` manual em produção fora de emergência documentada.
- Ambientes GitHub com required reviewers para produção/migrações.
- Migrações destrutivas exigem backup + aprovação explícita.
- Token de API Cloudflare restrito por escopo e conta; não usar token global.
- Logs de CI não imprimem segredos; mascarar variáveis.
- Artifacts de build com retenção curta; não publicar source maps publicamente (ou restringir).
- Proteção contra PRs de forks executando segredos: workflows de deploy apenas em `push` para `main`, nunca `pull_request_target`.

---

## 12. Checklist de segurança por PR

- [ ] Nenhum segredo, token ou dado pessoal no diff.
- [ ] Entrada validada com Zod; saída por DTO.
- [ ] Autorização/sessão verificada no endpoint.
- [ ] Mutação grava auditoria no mesmo batch.
- [ ] Consultas indexadas; sem varredura não intencional.
- [ ] Nenhum `dangerouslySetInnerHTML` sem sanitização.
- [ ] URLs/HTML externos tratados com allowlist.
- [ ] Logs sem PII/segredos.
- [ ] Testes cobrindo regra de negócio e caso de erro.
- [ ] Dependências novas justificadas e auditadas.
- [ ] Headers/CSP não relaxados sem justificativa.
- [ ] Versão (`If-Match`) verificada nas mutações; texto livre fora de snapshots de auditoria.
- [ ] Ausência de dado representada como `null`, nunca como zero ou valor fictício.
- [ ] Migração testada (upgrade + from scratch) e reversível por backup.

## 13. Checklist de lançamento (Fase 1)

- [ ] `SETUP_TOKEN` forte e removido/rotacionado após bootstrap.
- [ ] Passkeys testadas em Chrome, Safari/iOS e Firefox.
- [ ] Recuperação testada (código usado não reutiliza).
- [ ] Cookies com flags corretas em produção.
- [ ] CSP e headers verificados (securityheaders.com ou equivalente).
- [ ] Rate limits ativos e testados.
- [ ] Export/restauração testados.
- [ ] Backup R2 (se habilitado) privado e com lifecycle.
- [ ] 2FA em Cloudflare/GitHub; token escopado.
- [ ] `npm audit` sem high/critical.
- [ ] Logs revisados (sem PII).
- [ ] Teste de sessão revogada e expirada.
- [ ] Documento de resposta a incidentes revisado.

**Estado da Entrega 6 (validação local):** validados localmente setup/CSRF, revogação, expiração e recuperação com passkey real no Chromium; cookies `__Host-pos_session` com `Secure`/`HttpOnly`/`SameSite=Lax`; CSP/headers e `no-store` verificados em Chromium e Firefox; export/restauração verificados em banco isolado; `npm audit --audit-level=high` sem high/critical; logs revisados sem PII. **Pendente de produção:** passkeys em Safari/iOS e dispositivo físico, verificação externa de headers/CSP, R2 e rotação de `SETUP_TOKEN` após bootstrap.

### 13.1 Classificação individual das 8 moderadas (Entrega 12.1)

Baseline idêntico ao HEAD `25805de`: 8 moderados, 0 high/critical. `npm audit --omit=dev` reporta **0 vulnerabilidades**: nenhum pacote abaixo chega ao Worker, ao browser ou aos testes de runtime. `npm audit --audit-level=high` retorna exit 0 hoje; `npm audit` sem filtro retorna 1 por causa dos moderados. Todas as correções oferecidas pelo npm são **downgrades major** (`drizzle-kit@0.18.1`, `vite-plugin-pwa@1.1.0`), proibidos pela política de não atualizar dependências indiscriminadamente. Classificação final: **risco aceitável documentado** para as oito.

| Pacote (versão) | Tipo / caminho | Advisory | Impacto real no Personal OS | Classificação |
| --- | --- | --- | --- | --- |
| `esbuild@0.18.20` | Transitiva: `db → drizzle-kit → esm-loader → core-utils → esbuild` | [GHSA-67mh-4wv8-2f99](https://github.com/advisories/GHSA-67mh-4wv8-2f99) (5.3, PoC público) | Exige o servidor de dev do esbuild com `Access-Control-Allow-Origin: *`; aqui só `transform()` na CLI do drizzle-kit. Vite/Wrangler usam `0.28.2` | Risco aceitável documentado |
| `@esbuild-kit/core-utils@3.3.2` | Transitiva no mesmo caminho (descontinuado) | Herda GHSA-67mh-4wv8-2f99 | Sem versão corrigida própria; transpilação de `drizzle.config.ts`, build-time local | Risco aceitável documentado |
| `@esbuild-kit/esm-loader@2.6.5` | Transitiva no mesmo caminho (descontinuado) | Herda via `core-utils` | Loader de ESM da CLI, build-time local | Risco aceitável documentado |
| `drizzle-kit@0.31.11` | **Direta (dev)** de `@personal-os/db` | Herda via `esm-loader` | Geração de migrações; aplicação usa Wrangler, não drizzle-kit | Risco aceitável documentado |
| `glob@11.1.0` | Transitiva: `web → vite-plugin-pwa → workbox-build → glob` | [GHSA-3g3m-2fjr-6pw4](https://github.com/advisories/GHSA-3g3m-2fjr-6pw4) / CVE-2026-118773 (6.3, PoC) | Exploração exige `AbortSignal`; `workbox-build` chama `globSync` com padrão literal de `vite.config.ts`, sem `signal` | Risco aceitável documentado |
| `minimatch@10.2.6` | Transitiva: `glob → minimatch` | [GHSA-g3hv-75wg-m249](https://github.com/advisories/GHSA-g3hv-75wg-m249) / CVE-2026-118764 (6.9) | Exige padrão de glob controlado pelo atacante; aqui é literal e fixo no build | Risco aceitável documentado |
| `workbox-build@7.4.1` | Transitiva via `vite-plugin-pwa` | Herda advisories de `glob` | Geração de `dist/sw.js`; o código vulnerável não é enviado ao browser | Risco aceitável documentado |
| `vite-plugin-pwa@2.0.0` | **Direta (dev)** de `@personal-os/web` | Herda via `workbox-build` | Plugin de build, `devOptions.enabled: false`; downgrade sugerido exigiria revalidar Vite 8 | Risco aceitável documentado |

0 high/critical **não é segurança absoluta**: a classificação depende da configuração atual. Mudanças em `workbox.globPatterns`, `devOptions` ou no uso da CLI do esbuild reabririam a análise. Se a política mudar para "zero findings", aplicar overrides em worktree descartável (`@esbuild-kit/core-utils.esbuild=0.25.12`, `workbox-build.glob=14.0.2`, `glob.minimatch=11.0.1`) e revalidar `build` + `db:generate` — nunca `npm audit fix --force`.

### 13.2 Achados da revisão de segurança da Entrega 12.1

- **Corrigidos:** colisão `UNIQUE` concorrente em `executeIdempotent` agora retorna `409` (antes, `500` genérico); o formulário de Estudos gera nova `Idempotency-Key` após erro, evitando retry preso na reserva append-only.
- **Risco aceitável:** `title` aparece no `afterJson` da auditoria de metas, como já acontecia com cursos e sessões. `SECURITY.md` classifica título como dado interno; não há texto de notas, tokens ou valores sensíveis.
- **Residuais pré-existentes:** `/studies/*` (e, desde a Entrega 13, `/goals/*`) sem rate limit de aplicação (decisão separada); `base-uri 'self'` e ausência de `upgrade-insecure-requests`/`worker-src`/`manifest-src` na CSP em relação à spec; `findUser(db)` usa `.limit(1)` sem filtro, correto no modelo single-tenant, a revisitar se virar multiusuário. Nenhum foi relaxado nas Entregas 12 ou 13.

### 13.3 Achados da revisão de segurança da Entrega 13 (somente local)

- **Verificados:** rotas `/goals` protegidas por sessão/CSRF com entrada Zod `.strict()` e saída por DTO allowlist; `If-Match` obrigatório em edição, transições, progresso e marco (`400` sem cabeçalho, `409` em divergência); `Idempotency-Key` na criação com `409` para título repetido por área; mutação + `audit_log` no mesmo `db.batch()`.
- **Texto livre fora do histórico:** título, descrição, critério de sucesso e título do marco não entram em `before_json`/`after_json`, política mais restritiva que a de Estudos (onde o título permanece como risco baixo aceitável). Nenhum segredo, token, cookie, PII, valor financeiro ou dado de saúde aparece no diff.
- **Dados calculados:** priorização `goal-attention-v1` é determinística, versionada e explicável; não executa recomendação nem grava resultado. Progresso e estatísticas de Estudos ausentes são `null`, nunca `0`; leituras parciais são sinalizadas por `truncated`. Sinais de estudo vêm de `study_minutes` real, sem causalidade inferida.
- **Residuais sem regressão:** `/goals/*` entra na mesma ressalva de rate limit de aplicação de `/studies/*`; CSP/headers não foram relaxados; o precache do ECharts e a ausência de CPU p95 em produção continuam como pendências humanas da Entrega 12.1, não alteradas por esta entrega. Nenhuma operação remota, deploy ou migração em produção foi executada.

### 13.4 Achados da revisão de segurança da Entrega 14 (somente local)

- **Verificados:** rotas `/projects`, `/tasks` e `/execution` protegidas por sessão e CSRF; entrada Zod `.strict()` e saída por DTO allowlist; `Idempotency-Key` nas criações e `If-Match` obrigatório em todas as mutações (`400` sem cabeçalho, `409` em divergência). Criação com chave repetida e conteúdo diferente retorna `409`.
- **Auditoria e proveniência:** mutação e `audit_log` no mesmo `db.batch()`, com auditoria condicional para não registrar linha quando o guard de versão não atualizou a linha. Título, descrição e notas ficam fora de `before_json`/`after_json`; `source_id` é `src_manual`. Cada cálculo expõe `algorithmVersion`; nenhuma projeção é gravada.
- **Integridade:** dependências rejeitam self-loop, referência inexistente e ciclo antes da escrita; status ausente em leitura truncada é tratado como bloqueio, nunca como dependência liberada. Cancelamento de pré-requisito libera dependente sem apagar o histórico da aresta.
- **Custo e disponibilidade:** dashboard usa no máximo 3 consultas de serviço além das 2 de contexto, com `truncated` explícito e sem `COUNT(*)`. Não foi adicionado rate limit de aplicação às rotas novas: o helper custa 2 consultas e estouraria o teto de 8; `/studies/*` e `/goals/*` permanecem na mesma ressalva. CSP/headers não foram relaxados e nenhuma dependência paga ou serviço externo foi adicionado.
- **Nenhuma operação remota:** sem deploy, migração remota, segredo, billing, DNS, push, dado real ou alteração de versão do Worker. Custo recorrente permanece R$ 0 na configuração Free.

### 13.5 Achados da revisão de segurança da Entrega 15 (somente local)

- **Verificados:** rotas `/intelligence/*` exigem sessão e CSRF; query/body usam Zod `.strict()`, com `weeks` 2–8, `limit` ≤ 200, datas válidas, allowlist de área/tipo e cursor restrito. Saída passa por DTO allowlist: dashboard tem 16 chaves, timeline expõe 9 campos e nunca `before_json`/`after_json`, revisão congela snapshot sem trazer campos internos.
- **Privacidade:** reflexões pessoais (`worked`, `didntWork`, `learned`, `change`, `focus`) ficam fora de `before_json`/`after_json`; teste com marcador exclusivo confirmou ausência no `audit_log`. Nenhum cookie, token, segredo, valor financeiro ou dado de saúde é logado. A UI não renderiza HTML de LLM e não há IA externa habilitada.
- **Integridade da revisão:** `POST /reviews` exige `Idempotency-Key` e grava snapshot + auditoria no mesmo `db.batch()`; replay devolve `Idempotent-Replayed: true`, enquanto uma segunda criação para a mesma semana retorna `409`. `PATCH /reviews/saved/:id` exige `If-Match`/`version`, retorna `409` em versão obsoleta e altera somente reflexões: o snapshot original permanece byte a byte idêntico.
- **Honestidade analítica:** tendência exige 3 pontos observados, projeção exige 4, percentual com base zero/missing é `null`, dado ausente não é zero e ausência de registro não é chamada de inatividade. Áreas sem fonte são listadas como não conectadas. Nenhuma recomendação é executada automaticamente e nenhum número oficial é calculado por IA.
- **Custo e disponibilidade:** dashboard usa 5 consultas de domínio + 2 de contexto; revisão calculada, 6 + 2 (teto de 8). Não foi adicionado rate limit de aplicação: o helper custa 2 consultas e estouraria o orçamento; a ressalva residual de `/studies/*`, `/goals/*`, `/projects/*`, `/tasks/*` e `/execution/*` agora inclui `/intelligence/*`. CSP/headers não foram relaxados e nenhuma dependência foi adicionada.
- **Migração e backup:** `0006_weekly_reviews.sql` é aditiva e foi testada em banco vazio e como upgrade de `0005`. A allowlist passou a 22 tabelas; drill isolado cobriu `0000`–`0006` com 22 tabelas/33 linhas, 0 violações de FK, 11/11 triggers, checksum de ida/volta igual e nenhuma tabela sensível restaurada. Nenhuma operação remota, deploy, segredo, billing, DNS, push ou dado real foi executado; custo recorrente permanece R$ 0 no plano Free.

### 13.6 Achados da revisão de segurança da Entrega 16 (somente local)

- **Verificados:** rotas `/planning/*` exigem sessão e CSRF; entrada Zod `.strict()` (inclusive em rotas de leitura sem query, que rejeitam chaves extras) e saída por DTO allowlist. `Idempotency-Key` nas criações, com replay `201` e `Idempotent-Replayed: true`, e `If-Match` nas mutações (`400` sem cabeçalho, `409` em divergência). Referências inexistentes, datas impossíveis e transições inválidas retornam `400`/`404`/`409`.
- **Auditoria e proveniência:** mutação + `audit_log` no mesmo `db.batch()`, incluindo a criação atômica da nova versão de visão (`INSERT draft → UPDATE superseded → UPDATE active`) para respeitar a FK `superseded_by` e o índice único de visão ativa. `source_id` é `src_manual`. Texto livre de visão, preferências, cenários e reflexões trimestrais fica fora dos snapshots de auditoria; o snapshot da revisão é congelado e atualizações mudam apenas reflexões/versão.
- **Honestidade e isolamento:** prioridade declarada nunca é sobrescrita por `suggestedPriority`; nenhuma sugestão, projeção ou recomendação é gravada ou executada. Cenários clonam o estado lógico e ignoram hipóteses com alvo inexistente com aviso, sem alterar Metas/Projetos/Tarefas/observações reais. Sinais do painel vêm do motor determinístico da Entrega 15. Dado ausente é `null`/`insufficient_data`, nunca zero fictício.
- **Custo e disponibilidade:** composições respeitam o teto de 8 consultas. Não foi adicionado rate limit de aplicação: o helper custa 2 consultas e estouraria o orçamento; a ressalva residual agora inclui `/planning/*`. CSP/headers não foram relaxados; nenhuma dependência paga ou serviço externo foi adicionado, e nenhuma IA externa foi habilitada.
- **Migração e backup:** `0007_strategic_planning.sql` é aditiva e foi testada em banco vazio e como upgrade de `0006`. A allowlist passou a 31 tabelas; drill isolado cobriu `0000`–`0007` com 31 tabelas/43 linhas, checksum de ida/volta igual, 11/11 triggers, 0 violações de FK e nenhuma tabela sensível restaurada. Nenhuma operação remota, deploy, segredo, billing, DNS, push ou dado real foi executado; custo recorrente permanece R$ 0 no plano Free.

### 13.7 Achados da revisão de segurança da Entrega 17 (somente local)

- **Verificados:** rotas `/life/*` exigem sessão e CSRF; query/body usam Zod `.strict()` (rotas sem query rejeitam parâmetros extras com `400`) e saída passa por DTO allowlist. Criações e confirmação de importação exigem `Idempotency-Key`, com replay `201` e `Idempotent-Replayed: true`; correção exige `If-Match`/`version` e retorna `409` sem ele ou em divergência. Cursor malformado retorna `400 VALIDATION_ERROR`, não `500`.
- **Privacidade reforçada:** nunca são solicitados senha bancária, token, cookie ou credencial de terceiro. Descrições, notas, valores financeiros e medições de saúde não entram em `before_json`/`after_json`, logs ou relatórios de importação; a auditoria registra identificadores, contagens e versões. Nenhum dado real foi inserido: o drill usa apenas fixture fictícia identificada como tal.
- **Importação e integridade:** preview é somente leitura e anterior a qualquer escrita; limites de 12.000 bytes e 200 linhas, `confirm: true` explícito e recusa de conteúdo que parece fórmula de planilha (`unsafe_content`). Dedupe por `external_id`/critério do domínio sinaliza duplicatas para revisão humana, sem apagar registros. Correção cria nova versão, marca a anterior `superseded` e grava ambas na auditoria dentro do mesmo `db.batch()`.
- **Honestidade:** `origin_kind` separa observado, estimado, derivado, importado e corrigido; `confidence` é percentual inteiro; valores desconhecidos permanecem `null`/`insufficient`. Patrimônio é `null` sem composição informada, transferências entre contas próprias não viram receita/despesa e ausência de registro não é afirmada como inatividade. Integração explica fontes/sobreposição sem causalidade, recomendação automática ou IA externa.
- **Custo e disponibilidade:** painel usa uma consulta com subconsultas escalares porque `UNION ALL` de onze termos excede o limite do D1; demais composições ficam em no máximo 8 consultas, incluindo as 2 de contexto. Não foi adicionado rate limit de aplicação: o helper custa 2 consultas e estouraria o orçamento; a ressalva residual agora inclui `/life/*`. CSP/headers não foram relaxados; nenhuma dependência paga, serviço externo obrigatório ou segredo novo foi adicionado.
- **Migração e backup:** `0008_life_data.sql` é aditiva e foi testada em banco vazio e como upgrade de `0007`. A allowlist passou de 31 para **43 tabelas**; drill isolado cobriu `0000`–`0008` com 43 tabelas/56 linhas, SHA-256 de ida/volta igual (`bcec85a7…7685fff`), 11/11 triggers, 0 violações de FK e nenhuma tabela sensível restaurada. Nenhuma operação remota, deploy, migração remota, segredo, billing, DNS, push, promoção/rollback de Worker ou dado real foi executado; custo recorrente permanece **R$ 0** no plano Free.

### 13.8 Achados da revisão de segurança da Entrega 18 (somente local)

- **Autenticação e entrada:** todas as rotas `/api/v1/intelligence/*` da camada de decisão exigem sessão e CSRF; queries e bodies usam Zod `.strict()` e saídas passam por DTO allowlist. Chaves desconhecidas, `limit` fora de 1..200, datas impossíveis/invertidas e `kind` ausente em revisão retornam `400`. Identificador de alerta é validado por expressão fechada antes de qualquer SQL.
- **Mutação e integridade:** `acknowledge`/`dismiss` exigem `Idempotency-Key`, `If-Match` e `version` coerentes; divergência retorna `409`, replay devolve `Idempotent-Replayed: true`. Estado e `audit_log` são gravados no mesmo `db.batch()` com `version` otimista, sem transação interativa.
- **Privacidade:** snapshots de auditoria contêm apenas `alertId`, `state`, `version` e `rule_version`. Nenhum título de alerta, evidência, descrição, nota, reflexão, valor financeiro ou dado de saúde entra em logs ou auditoria. A UI não usa `dangerouslySetInnerHTML` e não renderiza HTML vindo de cálculo.
- **Honestidade e isolamento:** ausência de registro permanece `insufficient_data`, nunca zero; correlação só é estimada nos pares compatíveis do catálogo e toda análise de domínio cruzado declara `causality: 'not_claimed'`. Nenhuma recomendação altera prioridade, status ou capacidade automaticamente. Cada requisição usa o banco do titular da sessão; nenhum identificador de outro usuário é aceito em filtro ou parâmetro.
- **Custo e disponibilidade:** composições usam no máximo oito consultas, incluindo as de contexto; nenhuma IA externa, plano pago, segredo, domínio/DNS, recurso Cloudflare ou dependência nova foi adicionado. CSP/headers não foram relaxados. Rate limit de aplicação segue como ressalva residual, junto do precache do ECharts e da CPU p95 sem amostra de produção.
- **Migração e backup:** `0009_decision_alert_states.sql` é aditiva e foi testada em banco vazio e como upgrade de `0008`. A allowlist passou de 43 para **44 tabelas**; o drill local cobre `0000`–`0009` com apenas estado de alerta fictício, checksum de ida/volta igual, 11/11 triggers, 0 violações de FK e nenhuma tabela sensível restaurada. Nenhuma operação remota, deploy, migração remota, segredo, billing, promoção/rollback de Worker ou dado real foi executado; custo recorrente permanece **R$ 0** no plano Free.

### 13.9 Achados da revisão de segurança da Entrega 19 (somente local)

- **Compatibilidade de autenticação:** nenhum arquivo de auth/CSRF/cookies/HSTS foi alterado pelas Entregas 12–18. As rotas novas usam o mesmo `authRequired`, `originAndCsrf`, sessão `__Host-pos_session` com `Secure`/`HttpOnly`/`SameSite=Lax`/`Path=/`, CSRF ligado à sessão e 10 sessões ativas no máximo. Passkeys, recovery codes e revogação não sofreram mudança de schema após `0000`; a única alteração em `idempotency_keys` (`0003`) é aditiva e já usava colunas explícitas.
- **Headers:** HSTS (`max-age=15552000; includeSubDomains`), `no-store`, `nosniff`, `X-Frame-Options`, `Referrer-Policy` e `X-Request-Id` foram verificados nas rotas de API pelo smoke integrado. A CSP está configurada em `apps/web/public/_headers` e verificada nos testes E2E do shell; o `secureHeaders` do Hono em `apps/api/src/app.ts` **não** configura `contentSecurityPolicy`, portanto não emite CSP em `/api/v1/*`. Isso é uma separação de camadas documentada, não uma regressão nem relaxamento: o smoke integrado registra o comportamento para evitar expectativa falsa.
- **Smoke integrado:** `apps/api/test/release/release-smoke.test.ts` exercita todas as rotas de leitura das Entregas 12–18 em uma única sessão sintética, estados vazios sem `NaN`, `401` sem sessão, `403` sem CSRF, validação `.strict()` e os headers acima. Nenhum cookie, token ou código de recuperação real foi usado.
- **Rate limit residual:** não foi adicionado limitador de aplicação a `/studies/*`, `/goals/*`, `/projects/*`, `/tasks/*`, `/execution/*`, `/intelligence/*`, `/planning/*`, `/life/*` ou rotas de decisão. O helper existente faz 2 consultas D1 e estouraria o teto de 8 em composições já próximas do limite; a proposta segura é decidir separadamente um limitador leve, sem infraestrutura paga e sem alterar contratos.
- **Migrações e backup:** as dez migrações estão ordenadas no journal, sem edição retroativa de SQL aplicado, sem `DROP`/`DELETE`/`REPLACE` e sem `IF NOT EXISTS` — a reaplicação é evitada por `d1_migrations`. O drill da Entrega 19 cobriu `0000`–`0009` em banco isolado: 44 tabelas/57 linhas, 0 FK inválidas, 11/11 triggers, checksum de ida/volta igual e nenhuma tabela sensível restaurada. Estado remoto continua **não verificado**; nenhuma operação remota, deploy, migração remota, segredo, billing, DNS, promoção/rollback ou dado real foi executado. Custo recorrente permanece **R$ 0** no plano Free.

### 13.10 Achados da revisão de segurança da Entrega 26 (somente local)

- **Autenticação e entrada:** `GET /api/v1/intelligence/performance` usa o mesmo `authRequired` + `originAndCsrf` das demais rotas de decisão: sem sessão retorna `401`, sem CSRF `403`. A query é Zod `.strict()`; chave desconhecida, datas invertidas/inválidas e `reviewKind` fora do enum retornam `400 VALIDATION_ERROR`. A saída passa por DTO allowlist com limites explícitos (200 pontos por série, 20 limitações, 24 itens por seção de snapshot).
- **Somente leitura:** a rota não grava, não exige `Idempotency-Key`/`If-Match`, não cria `audit_log` e não altera snapshot. Consolidações sem snapshot persistido são devolvidas com `persistedSnapshot: false`; nenhuma versão antiga é recalculada. A composição reaproveita `compute()` com **6 consultas**, dentro do teto de 8.
- **Privacidade:** nenhum cookie, token, segredo, nota, valor financeiro ou dado de saúde é registrado em log. O log estruturado permanece limitado a `api_request`/erros sem corpo, sem query e sem stack. Fixtures de teste são fictícias e não contêm PII. A UI não usa `dangerouslySetInnerHTML` e não renderiza HTML produzido por cálculo.
- **Honestidade:** valores ausentes permanecem `null`; domínio sem amostra mínima é `unavailable`, nunca zero. Tendência, suficiência, comparação, consistência, projeção e explicações vêm dos motores versionados existentes — não há segundo motor, IA externa nem cálculo no navegador. `causality` é `not_claimed` em padrões e associações; `classification` de projeção é `simulation`; estimativa e tempo medido são campos distintos; capacidade extrapolada é sinalizada.
- **Superfície:** nenhuma dependência, autenticação, CSP/header, Worker, DNS, secret, billing ou serviço externo foi alterado. Não há nova tabela, índice, migration nem allowlist de backup. Rate limit de aplicação segue como ressalva residual, assim como CPU p95 sem amostra de produção e o precache do ECharts.
- **Migração e backup:** nenhuma migração foi criada ou aplicada; as dez migrações permanecem imutáveis e a allowlist vigente continua com **44 tabelas**. Nenhuma operação remota, deploy, promoção/rollback, purge, deleção, segredo, billing ou dado real foi executado; custo recorrente permanece **R$ 0** no plano Free.

### 13.11 Achados da revisão de segurança da Entrega 27 (somente local)

- **Autenticação e entrada:** todas as rotas `/api/v1/adaptation/*` exigem sessão e CSRF; queries e body usam Zod `.strict()` e saídas passam por DTO allowlist. `comparison/from/to`, `cursor/limit` e `proposalId/action/note/version` são validados; chaves desconhecidas e valores inválidos retornam `400`.
- **Mutação e integridade:** `POST /adaptation/decisions` exige `Idempotency-Key`; `If-Match` opcional deve coincidir com `version`. Conflito otimista retorna `409`; replay idempotente devolve `Idempotent-Replayed: true`. A decisão e o `audit_log` são gravados no mesmo `db.batch()`, sem transação interativa.
- **Privacidade e auditoria:** snapshots de auditoria contêm apenas metadados mínimos (`proposalId`, `action`, `status`, `version`) e não incluem nota livre, evidências, valores financeiros, dados de saúde ou conteúdo sensível desnecessário. O snapshot persistido da proposta é JSON allowlisted/validado, com tamanho limitado por check de banco.
- **Sem ação automática:** propostas/simulações são recomendações determinísticas. Nenhuma ação é executada automaticamente; a UI exige confirmação explícita antes de registrar decisão. Ausência de dados permanece `insufficient_data`/limitação declarada; comparação de resultado é observacional e não causal.
- **Superfície e custo:** nenhuma dependência nova, segredo, billing, DNS, Worker extra, fila, IA externa ou serviço pago. Rate limiting existente e headers/CSP permanecem sem relaxamento. Custo recorrente permanece **R$ 0**.
- **Migração e backup:** `0012_chilly_praxagora.sql` é aditiva e imutável; cria apenas `adaptation_decisions`. A allowlist de backup/restore e fixtures de drill foram atualizadas para incluir `adaptation_decisions`. Validação completa de drill/deploy em Node 24 permanece pendente neste ambiente; nenhuma operação remota, deploy, migração remota, purge, deleção, segredo, billing ou dado real foi executada.

> As allowlists de 22 e 31 tabelas citadas nas Entregas 15 e 16 são **históricas**. A allowlist vigente de backup tem
> **45 tabelas** (52 entradas totais cobertas, incluindo excluídas e gerenciada); ver [`operations/DATA_GOVERNANCE.md`](operations/DATA_GOVERNANCE.md) §5.

## 14. Resposta a incidentes e operações administrativas

Runbooks operacionais: `docs/operations/admin-recovery.md` (recuperação sem bypass), `docs/operations/deploy.md` (config de produção e publicação), `docs/operations/restore-drill.md` (backup/restauração) e `docs/operations/local-measurements.md` (medições locais e limitações).

### 14.1 Regras obrigatórias

- **Autorização:** nenhuma ação destrutiva (`DROP`, `DELETE` em massa, purge, restauração sob dados atuais) sem aprovação explícita e exportação verificada. Testes destrutivos usam apenas o binding `DB_TEST`.
- **Rastreabilidade:** toda operação administrativa produz linha em `audit_log` com `actor_type`, `actor_id`, `request_id`, `before_json`/`after_json` redigidos (sem tokens, credenciais, IP puro, valores financeiros ou de saúde) e `ip_hash` com salt. Se a ação precisou de SQL direto de emergência, a auditoria manual é registrada no mesmo `requestId` e revisada depois.
- **Preferência:** use um endpoint autenticado (quando existir) em vez de SQL direto. SQL direto é exceção de contenção, não rotina.
- **Segredos:** `SETUP_TOKEN`, chave de IA, token Cloudflare e credenciais ficam fora do repositório e fora de logs.
- **Evidência:** exporte `audit_log` e os logs do Worker antes de qualquer correção que possa alterar estado.

### 14.2 Sequência

1. **Conter:** revogar sessões afetadas ou todas (`/auth/logout-all` ou SQL administrativo autorizado), rotacionar `SETUP_TOKEN`, chave de IA e token Cloudflare.
2. **Preservar:** exportar `audit_log`, contagens de tabelas e logs relevantes; não destruir evidências.
3. **Avaliar:** escopo (acesso? alteração? vazamento?), vetor, primeiro `request_id` suspeito e dados afetados. Consultas úteis (somente leitura):
   - `SELECT id, entity_type, entity_id, action, created_at FROM audit_log WHERE request_id = ? ORDER BY id;`
   - `SELECT id, user_id, created_at, expires_at, revoked_at FROM sessions WHERE user_id = ? ORDER BY last_seen_at;`
4. **Corrigir:** patch, deploy, migração numerada se necessário. Nunca editar migração já aplicada.
5. **Recuperar:** restaurar backup/Time Travel se houver corrupção; validar integridade (FKs, contagens e checksum da exportação) antes de liberar o acesso.
6. **Registrar:** post-mortem sem culpa em `docs/incidents/` (a criar), com linha do tempo, `request_id`s e ações.
7. **Comunicar:** usuário (o próprio), se aplicável; provedores se necessário.

Contatos e acessos de emergência devem ficar fora do repositório (gerenciador de senhas).

---

## 15. Entrega 20 — auditoria local e verificação remota somente leitura

Auditoria profunda das Entregas 12/12.1/12.2 e 13–19 com código como evidência primária, verificação remota
somente leitura e correções locais de baixo risco, sem relatórios intermediários. Nada aqui autoriza
publicação, aplica migração, altera segredo ou aprova decisão pendente.

### 15.1 Auth, rate limit e cookies

- A corrida no rate limit de auth foi substituída por helper D1 atômico de claim/falha; o limite de aplicação
  continua **restrito a `/auth/*`** (as áreas 12–18 seguem sem limitador próprio).
- Expiração ISO inválida ou não finita passou a ser rejeitada.
- Na verificação remota não foram lidos tokens, cookies ou segredos; `Set-Cookie` e cookies foram redigidos;
  apenas `GET`/`HEAD` e metadados.

### 15.2 Headers e superfície pública

- `GET /` → 200 com CSP/HSTS/`no-store`; `GET /api/v1/health` → 200 (`version 0.1.0`);
  `GET /api/v1/auth/me` e `GET /api/v1/studies/areas` → 401; `GET /api/v1/auth/csrf` → 200;
  rotas protegidas e estáticas como esperado.
- Respostas JSON da API têm HSTS/`no-store`/`nosniff`, mas **não CSP**: a CSP vive em
  `apps/web/public/_headers`. É separação de camadas registrada, não relaxamento; não adicionar header só para
  satisfazer teste.

### 15.3 Integridade, auditoria e proveniência

- `operation_results` mantém retenção **indefinida do corpo completo** — ressalva a tratar em decisão futura.
- `idx_audit_request_entity` consta no SQL aplicado `0003_core_studies.sql`, mas não no schema/snapshot
  Drizzle; `db:generate` não aponta drift. Não reescrever migration aplicada.
- Falta índice em `life_import_batches.source_id`; existe divergência de CHECK no tamanho da resposta de
  idempotência. Ambos registrados como ressalvas, sem alteração de schema na Entrega 20.
- Alertas de decisão usam data local por `DecisionAlertInput.today`; atividade de execução usa timezone;
  teste de API de execução deriva `local_date` via timezone em vez de `slice` de UTC.

### 15.4 Backup e drill

- Ferramental fail-closed para allowlist, contagens, checksum de schema, migrações e pré-checagem de tabelas
  excluídas, com casos negativos no drill.
- Drill isolado e de origem somente leitura: 44 tabelas/57 linhas, SHA-256
  `8b88b51f277fcf1bd491e6c04a16ce3a5ba845669d474e4580bb4920ebbf20bb`, 11/11 triggers, 0 violações de FK,
  checksum de ida/volta igual, 6 casos negativos; resumo em
  `/tmp/opencode/personal-os-drill-nBHcuv/drill-summary.json`.
- `PRAGMA integrity_check` não é autorizado pelo D1 local; o fallback `quick_check` fica **explicitamente
  registrado** no manifesto e no relatório — não é equivalência silenciosa.

### 15.5 Validação e limites

- `format:check`, lint, `typecheck`, `npm test` (434: domínio 136, shared 27, web 89, API 182),
  `test:integration` 45/45, E2E 13 passados/1 skip, testes focados de script 6/6, `db:generate` sem drift,
  build, `deploy:check` OK, dry-run 2625,45 KiB/459,38 KiB gzip e `npm audit --audit-level=high` com 0
  high/critical (8 moderados dev-only).
- Git: `main`, baseline `25805de3eb693c37e3cfab85a7b4abffac4c128e` com 0/0 contra `origin/main`;
  após correções, 106 untracked/51 modified; após a documentação D20, 109 untracked/57 modified; sem commit,
  push, PR, merge ou alteração remota.
- CPU p95 e cotas reais de produção seguem não verificados, sem carga artificial. ADR-0005, ADR-0008, D-11,
  D-13 e D-14 permanecem pendentes. Custo recorrente **R$ 0** no Free, sem serviço pago, cartão ou IA externa.

---

## 16. Entrega 21 — fechamento técnico local dos bloqueios da Entrega 20

Trabalho estritamente local: sem deploy, publicação, promoção de versão, tráfego, migração remota, escrita remota,
segredo, DNS ou billing. As conclusões desta seção **não** autorizam publicação nem aprovam decisões pendentes.

### 16.1 Rate limit central e custo D1

- O limitador passou a cobrir todas as rotas registradas em `/api/v1/*`. Health (`/health*`), `/auth/csrf` e
  caminhos não registrados (que devem chegar ao `404`) não consomem cota. Rotas de auth continuam com `loginOptions`,
  `loginVerify`, `setup`, `recoveryVerify` e `recoveryRegister`; as demais usam `authenticatedRead`/`authenticatedWrite`.
- Escopo por usuário autenticado quando há sessão e por hash de IP quando não há. A reserva atômica
  `claimRateLimitSlot()` substituiu leitura+escrição concorrente; o teste com 12 reservas paralelas e limite 3
  concedeu exatamente 3. Em falha do D1 a resposta é fail-closed (`503 DEPENDENCY_UNAVAILABLE`), com `Retry-After`
  no `429`.
- Custo: **uma escrita D1 por rota limitada**. A gravação de falha só ocorre quando a regra tem `failureLimit`
  (auth); `authenticatedRead`/`authenticatedWrite` não gravam `failure:` e, por isso, não pagam uma segunda escrita.
- Cobertura: exceções, escopo de usuário em leitura/escrita, ausência de contadores de falha e concorrência são
  testados em `apps/api/test/auth/rate-limit-central.test.ts`; rotas não registradas permanecem `404` mesmo com o
  banco indisponível.

### 16.2 Orçamento de consultas e honestidade dos dashboards

- `/planning/dashboard` e `/intelligence/dashboard` passaram a carregar o dataset em **uma instrução SQL** com
  colunas escalares JSON. Um `UNION ALL` longo estourava o D1 com `too many terms in compound SELECT`; subconsultas
  escalares resolveram o limite sem materializar projeções.
- Medição instrumentada (prepares + tamanho do batch): `/planning/dashboard` **20 → 4**; `/intelligence/dashboard`
  **7 → 4** (com 1 batch de 1). `/planning/capacity` **4 → 5** e `/planning/prioritization` **7 → 8**, ambos pelo
  custo deliberado da nova reserva de rate limit. Tetos automatizados: 5/5/8/5 respectivamente, com no máximo um
  `batch()` e zero `exec()` por rota.
- O dataset de Inteligência é reaproveitado pelo painel de planejamento; `truncated` continua explícito quando os
  limites de leitura são atingidos. Nenhum número oficial é calculado por IA e nenhuma recomendação é executada.

### 16.3 Headers e CSP

- API JSON recebe CSP de defesa em profundidade: `default-src 'none'; base-uri 'none'; form-action 'none';
  frame-ancestors 'none'; object-src 'none'`. Ela não substitui a CSP da SPA: impede que uma resposta JSON aberta
  diretamente carregue recursos, defina base/formulário ou seja emoldurada.
- `apps/web/public/_headers` foi endurecido com `manifest-src 'self'`, `worker-src 'self'`, `child-src 'self'`,
  `upgrade-insecure-requests`, `style-src 'self'` e `style-src-attr 'unsafe-inline'` para os estilos dinâmicos
  existentes. Não há `dangerouslySetInnerHTML` em conteúdo de LLM na aplicação.
- A coerção entre as duas políticas é verificada em `security-headers.test.ts`, `release-smoke.test.ts` e no E2E do
  shell. HSTS, `no-store`, `nosniff`, `Origin`/CSRF e `X-Request-Id` permanecem inalterados.

### 16.4 Schema, migração e compatibilidade

- `0010_index_alignment.sql` é aditiva e usa `CREATE INDEX IF NOT EXISTS`; alinha `idx_audit_request_entity` ao
  schema Drizzle (o índice já existia no SQL `0003`) e cria `idx_life_import_batches_source_id`. Nenhuma migração
  aplicada foi editada; snapshot/journal foram gerados e revisados.
- Testes cobrem instalação do zero e upgrade de `0009` com auditoria/lote preservados. `db:generate` reporta
  `No schema changes, nothing to migrate`; E2E aplicou `0000`–`0010` em banco local isolado.

### 16.5 Backup, retenção e pendências humanas

- Drill isolado: 44 tabelas/57 linhas, 11/11 triggers, 0 FKs inválidas, 6 casos negativos, origem somente leitura,
  checksum de ida/volta igual e SHA-256 `7317b0b3fa88ee5c60eb9a7f506c2442a2b3e36d19a3ce9757bcb6977079d7a9`.
  `PRAGMA integrity_check` continua sem autorização no D1 local; o fallback `quick_check` está registrado
  explicitamente no manifesto, sem equivalência silenciosa.
- `operation_results` mantém retenção indefinida do corpo completo; classes de payload, replay e quatro alternativas
  humanas estão documentadas em DATA_MODEL §9.1. Nenhum registro foi apagado ou expirado.
- Continuam sem aprovação: ADR-0005, ADR-0008, D-11, D-13, D-14, publicação, aplicação das migrações `0004`–`0010`
  no remoto e medição de CPU p95/cotas reais. Custo recorrente permanece **R$ 0** no plano Free.

---

## 17. Entrega 22 — governança, observabilidade e prontidão

- **Escopo local:** nenhuma consulta remota, deploy, migração remota, escrita remota, segredo, DNS, billing,
  promoção de versão, purge, deleção ou aprovação de decisão pendente. Estado remoto continua sendo apenas o
  baseline histórico da Entrega 20 (`0000`–`0003` aplicados; `0004`–`0010` pendentes).
- **Dados:** inventário completo em [`operations/DATA_GOVERNANCE.md`](operations/DATA_GOVERNANCE.md). `audit_log`,
  reservas e resultados são append-only; `operation_results` contém o envelope integral (≤ 32.768 bytes) e faz
  parte do backup lógico de 44 tabelas. Nenhum job de expiração/purge existe. `AUDIT_ACTIONS` inclui `purge`, mas
  não há produtor em produção.
- **Divergências encontradas:** (i) `idempotency_key_reservations` e `operation_results` não têm guarda
  `INSERT OR REPLACE` como `audit_log`; (ii) auditoria de planejamento grava `description`/`name` e a de estudos
  grava `topic`/`title`, contrariando a afirmação de que texto livre fica fora dos snapshots; (iii) ausência de
  `CF-Connecting-IP` pode gerar `ipHash = ''` e violar o CHECK de 64 caracteres em mutação auditada; (iv) reserva
  órfã pode prender uma chave de idempotência após falha do lote. Todas exigem PR/decisão separados; nada foi
  alterado no código de produção nesta entrega.
- **Logs:** [`operations/OBSERVABILITY.md`](operations/OBSERVABILITY.md) registra os campos reais. Não há
  `rows_read/rows_written`, CPU por rota, cron, `job_runs` ou agregação materializada. `durationMs` é wall-clock;
  o gate de CPU p95/cotas permanece **BLOQUEADO POR EVIDÊNCIA**.
- **Decisões:** [`DELIVERY_22_DECISION_DOSSIER.md`](decisions/DELIVERY_22_DECISION_DOSSIER.md) e a matriz em
  [`RELEASE_READINESS.md`](operations/RELEASE_READINESS.md) mantêm ADR-0005, ADR-0008, D-11, D-13 e D-14 como
  **propostos**. Recomendações técnicas não são aprovação.
- **Custo:** nenhum serviço pago, token de Analytics, Logpush externo, R2 obrigatório, IA paga ou nova dependência
  foi adicionado. Custo recorrente permanece **R$ 0** no plano Free.

---

## 18. Entrega 23 — correções dos gaps G1–G5

- **G4:** reserva, `claim`, mutação, auditoria e resultado passaram a ser gravados no mesmo `db.batch()`; uma falha
  em qualquer statement não confirma a reserva. Reserva órfã de versão anterior permanece recusada com `409` — não
  existe estado novo para distingui-la de operação em voo sem risco de duplicar a mutação. Por isso o item é
  **parcialmente concluído**: o defeito não se reproduz em operações novas, mas chaves já presas exigem decisão
  humana; nenhuma limpeza ou expiração foi executada.
- **G1:** `0011_idempotency_no_replace.sql` adiciona triggers anti-REPLACE em reservas e resultados; nenhuma
  migration histórica foi alterada. Gravações legítimas usam `INSERT ... SELECT ... WHERE NOT EXISTS`.
- **G3:** `CF-Connecting-IP` é validado como IP literal; `X-Forwarded-For`, `Forwarded` e `X-Real-IP` são ignorados.
  Sem origem confiável em produção, o limitador falha fechado com `503 DEPENDENCY_UNAVAILABLE`. `ipHash` nunca é
  string vazia; o fallback por `posVid` depende de `DB_TEST`, ausente em produção.
- **G2:** `sanitizeAuditJson` remove texto livre (descrição, notas, tópico, nome, motivo etc.) e limita strings e
  `title` em todo snapshot gravado por `auditStatement`. `title` permanece disponível para a linha do tempo.
- **G5:** falhas do D1 passam a `409 CONFLICT` (constraint) ou `503 DEPENDENCY_UNAVAILABLE` (indisponibilidade/execução);
  demais falhas continuam `500 INTERNAL_ERROR`. O log `data_store_failure` registra apenas categoria e nome técnico,
  nunca mensagem, SQL, valores, cookies ou tokens.
- **Escopo e custo:** alterações exclusivamente locais; nenhum segredo, credencial, DNS, billing, deploy, migração
  remota, escrita remota, purge ou deleção. Nenhuma dependência paga ou IA externa adicionada; custo recorrente
  permanece **R$ 0** no plano Free. ADR-0005, ADR-0008, D-11, D-13 e D-14 continuam **propostos**.
