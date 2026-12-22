# Auditoria de segurança — 2026-12-22

- **Alvo:** commit `cc94f21` da `main` (+ correções deste PR). Código local, instância local de teste e verificações **somente leitura** em produção.
- **Custo:** R$ 0. Todas as ferramentas são gratuitas e rodaram **localmente** (nenhum código enviado a serviço externo; Semgrep com métricas desligadas; SonarQube Community em contêiner local descartável).
- **Fora de escopo / não feito:** teste autenticado ativo em produção, engenharia social, teste de carga, revisão manual de todas as ~1.400 linhas de `auth/service.ts` (revisados os pontos críticos, abaixo).

## 1. Ferramentas e resultado

| Ferramenta | Cobertura | Resultado |
| --- | --- | --- |
| `npm audit` (lockfile) | todas as dependências | **Produção: 0 vulnerabilidades.** Total: 8 moderadas, só em ferramentas de desenvolvimento/build (`drizzle-kit`→`esbuild`, `vite-plugin-pwa`→`workbox-build`→`glob/minimatch`). 0 altas/críticas |
| Trivy (`fs`: vulnerabilidades, segredos, configuração) | repositório | 0 achados |
| Gitleaks (histórico completo, 75 commits) | segredos | 8 achados, **todos falsos positivos** (chaves de idempotência fixas em testes). Nenhum segredo real |
| Semgrep (typescript, javascript, owasp-top-ten, security-audit) | 331 arquivos | 1 achado, em código de teste E2E (aceitar certificado autoassinado local) — sem risco |
| SonarQube Community (60 mil linhas) | qualidade e segurança | Hotspots: 0. "Vulnerabilidades": 7 (todas baixo risco, §3). "Bugs": 17 (triados, §3) |
| OWASP ZAP baseline (varredura passiva da SPA local) | 68 verificações | **63 passaram, 0 falhas**, 5 avisos informativos (§4) |
| Varredura própria da API (127 rotas) | autenticação e CSRF | Sem sessão: 58 GET → 401; 67 mutações → 403 (CSRF) e, com token CSRF anônimo válido, **47 mutações protegidas → 401**; 15 rotas `/auth` protegidas → 401. Nenhuma rota protegida responde sem login |
| Testes ofensivos básicos (local) | CSRF/origem/corpo/limites | Origem falsa, ausente ou `null`: 403. `text/plain` e formulário: 403. Sem/adulterado CSRF: 403. Corpo de 20 KB: 413. Token de setup errado: 403 (sem vazar detalhe). `TRACE`: 405. Limitador: o 31º `login/options` é negado |
| Produção (somente leitura) | 55 GET anônimos | 54 → 401; `/health` → 200 (público, esperado). Cabeçalhos: HSTS, CSP, nosniff, COOP/CORP |

## 2. O que está bem (verificado no código)

- **SQL:** consultas via Drizzle/`sql` parametrizado. As 3 interpolações de identificador são seguras: exportação valida o nome contra lista fixa; `life` valida com regex `^[a-z][a-z0-9_]*$`; `assertRowChangedStatement` é constante.
- **XSS:** nenhum `dangerouslySetInnerHTML`, `innerHTML`, `eval`, `new Function`. CSP restritiva (`script-src 'self'`, sem `unsafe-inline` em scripts, `frame-ancestors 'none'`, `object-src 'none'`).
- **Sessão:** cookie `__Host-pos_session` com `HttpOnly; Secure; SameSite=Lax; Path=/`; token aleatório 256 bits, só o hash fica no banco.
- **CSRF:** Origem explícita + JSON obrigatório + token HMAC vinculado à sessão (ou ao nonce anônimo) + comparação em tempo constante.
- **IP:** apenas `CF-Connecting-IP` válido é aceito; `X-Forwarded-For` e similares são ignorados; sem origem confiável o limitador **falha fechado** (503).
- **Segredos:** códigos de recuperação e tokens têm 128 bits e são guardados como SHA-256; token de setup comparado em tempo constante; segredos só como secrets do Worker (nenhum no repositório).
- **Corpo:** limite de 16 KB medido sobre o corpo real, não só `Content-Length`.

## 3. Achados e tratamento

| # | Severidade | Achado | Ação |
| --- | --- | --- | --- |
| **S1** | **Média (disponibilidade na cota gratuita)** | Toda requisição **anônima** a rota protegida gravava um contador no D1 (`rate_limits`) antes de responder 401. Uma inundação anônima poderia esgotar as 100 mil escritas diárias do plano gratuito e travar até o login do dono | **Corrigido:** sem sessão, rotas fora de `/auth` respondem 401 antes do limitador (sem escrita). Chaves **já negadas** na janela passam a ser recusadas pela memória do isolate (sem nova escrita). Testes novos. Limitação: a memória é por isolate; as requisições em si ainda contam na cota de 100 mil requisições/dia do Worker (sem WAF configurável em `workers.dev`) |
| S2 | Baixa | Fallback `Math.random` para a chave de idempotência (só sem `crypto.randomUUID`) | **Corrigido:** usa `crypto.getRandomValues` |
| S3 | Baixa | Cookies `pos_csrf` e `pos_vid` sem prefixo `__Host-` (defesa contra *cookie tossing*). Mitigado: `workers.dev` é sufixo público, e o token CSRF é assinado e vinculado à sessão | **Recomendado, não aplicado:** renomear desloga/invalida o token CSRF em uso; fazer junto de um deploy planejado, com atualização do cliente |
| S4 | Baixa | `/tmp/opencode/...` fixo no ambiente E2E (diretório previsível em `/tmp` compartilhado) | **Aceito** (máquina de uso único, só desenvolvimento). Pode migrar para `~/.local/share` como o ambiente físico |
| S5 | Info | `PATH` herdado em scripts de desenvolvimento que chamam `openssl`/`certutil` | **Aceito** (scripts locais, não executam em produção) |
| S6 | Info | Sonar "bugs" `S2871` (`sort()` sem comparador em strings): **intencional**, para ordem por ponto de código e hashes determinísticos; `localeCompare` os tornaria dependentes de idioma. `S6959` (`reduce` sem inicial) já está protegido por checagem de lista vazia | Falsos positivos; **mantidos** |
| S7 | Info | Código redundante: condição sempre verdadeira em `adaptation/service.ts:347` e ramos idênticos em `decision/service.ts:1071` | **Não alterado** (mudar pode alterar saída de algoritmo versionado); registrado para revisão |
| S8 | Info | 8 avisos moderados do `npm audit` em ferramentas de build; a correção sugerida é **rebaixar** `drizzle-kit`/`vite-plugin-pwa` | **Não aplicado**; sem caminho de exploração em produção (0 em `--omit=dev`) |

## 4. Avisos informativos do ZAP

`Cache-control` e conteúdo não armazenável (proposital: `no-store` evita guardar dado privado), comentários suspeitos (texto de biblioteca empacotada), "Modern Web Application" (informativo) e `Cross-Origin-Embedder-Policy` ausente (opcional; COOP e CORP já estão ativos). Nenhum exige correção.

## 5. Riscos residuais

- **Cota gratuita:** um flood volumétrico ainda consome requisições do Worker (100 mil/dia). Sem plano pago nem WAF próprio isso não é totalmente evitável; o sistema falha de forma segura (sem acesso indevido) e o dono pode usar o backup/exportação.
- **Sem MFA além da passkey:** a recuperação por códigos é o ponto sensível; estão protegidos por limite, hash e re-autenticação.
- **Autenticação do ZAP:** a varredura ativa autenticada não foi feita.
- **Validação física do login em produção** feita pelo proprietário após o deploy, mas não repetida nesta auditoria.

## 6. Verificações executadas depois das correções

Testes de autenticação da API: 62 passam (2 novos: rota anônima sem escrita; chave negada sem nova escrita). Ver o PR para a suíte completa e o CI.

## 7. Estado de produção

As correções S1 e S2 **não estão em produção** até o próximo deploy (exige autorização específica).
