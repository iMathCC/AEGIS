# Auditoria de segurança — ciclo 2 (2026-12-22)

Três revisões independentes somente leitura (auth/sessão/CSRF; API de dados e autorização; front-end/PWA/CSP), CodeQL (security-extended) e `npm audit`. Cada achado foi conferido no código antes de corrigir.

## Corrigido
| Gravidade | Achado | Correção |
|---|---|---|
| Média | `SETUP_TOKEN` ausente fazia o bootstrap falhar aberto (`'' == undefined`) em instalação nova | `isSetupTokenUsable`: sem segredo (ou < 16 caracteres) o setup responde 403; teste |
| Baixa | Cookie malformado (`%zz`) derrubava toda requisição (500) | `parseCookies` ignora só o cookie inválido; teste |
| Baixa | `bodyLimit` lia o corpo inteiro antes de medir (chunked sem Content-Length) | leitura em stream com contador e cancelamento em 16 KB; teste 413 |
| Baixa | Manifest de export fazia 44 consultas num único batch (limite gratuito do D1: 50) | lotes de 25; teste |
| Baixa | `LIKE` sem escape em busca de tarefas/projetos (`%` e `_` viravam curingas) | `escapeLike` + `ESCAPE`; teste |
| Baixa | Reflexões do dia ficavam no `localStorage` após logout/401 | limpeza em `clearPrivateCaches`; teste |
| Baixa | `safeInternalHref` aceitava caracteres de controle | recusa; teste |
| Info | Permissions-Policy curta | adicionados payment, usb, serial, bluetooth, sensores |
| Alta (CodeQL, só testes) | E2E desligava a validação de certificado | health check usa o certificado local como CA |
| Dependências | 8 moderadas | 4 restam (build da PWA); override do esbuild do `drizzle-kit` aplicado |

## Regressão evitada
O override de `minimatch` (PR #42, ainda não implantado) quebrou em silêncio o glob do workbox: o service worker deixou de precarregar HTML/JS/CSS e o app não abria offline. Os E2E de PWA detectaram; o override foi removido e o CI ganhou `npm run verify:pwa` (falha se o precache estiver incompleto).

## Aceito / não alterado (justificativa)
- **Contador de passkey em anomalia** só audita (passkeys sincronizadas usam contador 0): decisão de produto; fica registrado.
- **Remoção concorrente de passkeys** (TOCTOU): exige duas reautenticações simultâneas e o usuário mantém códigos de recuperação.
- **Rate limit** de janela fixa e por hash de IP: mitigado pela entropia (128 bits) de códigos e tokens.
- **HSTS `includeSubDomains`** em `workers.dev`: o subdomínio já é HTTPS-only.
- **CSP `style-src-attr 'unsafe-inline'`**: estilos inline não executam script.
- **CodeQL `insecure-temporary-file` / `file-access-to-http`**: scripts de desenvolvimento local, fora do produto.
- **npm audit (4 moderadas)**: `glob`/`minimatch` dentro de `workbox-build`, só no build; não há versão corrigida compatível com `overrides`.
- Colunas do `users` e `audit_log` aparecem no export (acesso exige sessão): revisar o arquivo antes de guardar.

## Não verificado
Fluxo WebAuthn no cliente linha a linha, acessibilidade ampla e `scripts/lib/d1-ops.mjs` (backup/restauração).
