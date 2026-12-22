# Entrega 2 — Fase 9: nome oficial AEGIS

## Objetivo
Adotar **AEGIS** como nome oficial do produto (decisão do proprietário), sem tocar em identificadores de produção que dependem de URL, passkeys ou dados.

## Escopo (feito)
- Interface: título da aba, cabeçalho/menu, tela de login, aviso de instalação do PWA, página 404; `manifest` (`name`/`short_name`); `aria-label` dos ícones SVG.
- `RP_NAME` nos modelos de configuração (`wrangler.toml`, `wrangler.local.example.toml`) e nome de exibição enviado ao autenticador; ambiente de validação física.
- Formato e nome do arquivo de exportação: `aegis-export` (antes `personal-os-export`). Não existe importador do formato antigo, então nada quebra.
- Documentação viva: README (inclui nota "anteriormente Personal OS" e status atualizado), AGENTS.md, PRODUCT_SPEC, ARCHITECTURE, SECURITY, DATA_MODEL, API_CONTRACTS, ROADMAP e runbooks de operação; `package.json` (descrição).
- Documentos históricos (`DELIVERY_*`, ADRs antigos) **mantêm** o nome da época.

## Não alterado de propósito
Worker `personal-os`, URL `personal-os.imathscc.workers.dev` (é o `RP_ID`/`ORIGIN` das passkeys), nome do banco D1, cookies de sessão/CSRF, chaves de `localStorage`, nomes de CA locais dos scripts de validação física (o nome é a chave para encontrar e remover a CA já confiável), pacotes internos `@personal-os/*` (PR mecânico próprio, depois).

## Testes
- Lint, typecheck e formatação ok. Unitários: web 164, API 274 e demais pacotes passam.
- E2E Chromium (código desta branch, com ambiente corrigido): 13/13 — `shell` (manifest `AEGIS`, headers, PWA offline, acessibilidade), `auth`, `cockpit-daily-flow`, `theme`.
- Não executados: Firefox; verificação visual em celular; `RP_NAME` de produção.

## Estado de produção
**Não implantado.** O `RP_NAME` de produção vem de `apps/api/wrangler.production.toml` (fora do Git) e só muda com o próximo deploy autorizado; é apenas o texto exibido no pedido de passkey, não o `RP_ID`.

## Pendências desta fase
Renomear o repositório GitHub (autorizado pelo proprietário), `@aegis/*` (PR mecânico), logotipo (decisão do proprietário).

## Branch e PR
`feat/d2-phase-9-aegis-rename`.
