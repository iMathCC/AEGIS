# Desenvolvimento

Guia para rodar, testar e publicar o AEGIS. A visão geral do projeto está no [README](../README.md).

## Primeira execução

Requer Node.js 24 (versão em `.nvmrc`) e npm 11.

```bash
nvm use
npm ci
cp apps/api/wrangler.local.example.toml apps/api/wrangler.local.toml
npm run build
npm run db:migrate:local
npm run db:seed:local
npm run dev
```

O `build` vem antes do `dev` porque o Worker local serve `apps/web/dist` e não inicia sem essa pasta. O Vite encaminha `/api` para `127.0.0.1:8787`.

`wrangler.local.toml` não é versionado e contém apenas valores fictícios. O D1 é local (Miniflare); nenhum banco remoto é acessado.

## Login local com passkey

O `npm run dev` não serve para testar login, porque o `RP_ID` do modelo local (`personal-os.test`) não corresponde a `localhost`. Use o ambiente HTTPS isolado:

```bash
npm run build
npm run test:e2e:env -- --reset
```

O script prepara o ambiente e imprime o comando que inicia o servidor. Rode esse comando em outro terminal e siga estes passos em um navegador Chromium:

1. Abra `https://localhost:8788`. O certificado é autoassinado: no aviso de segurança, abra as opções avançadas e prossiga para `localhost`.
2. Escolha **Primeiro acesso** e use o token `browser-setup-token`.
3. Se o aviso de instalação do app cobrir o botão **Continuar**, clique em **Agora não**.
4. Encerre a sessão e use **Entrar com passkey** para testar o login.

O `--reset` apaga a conta e os dados desse ambiente; pare o servidor antes de usá-lo. O certificado vale 2 dias e não é renovado pelo `--reset`: depois disso, apague `localhost.key` e `localhost.crt` em `/tmp/opencode/browser-env` e prepare o ambiente de novo.

## Comandos

| Comando | O que faz |
| --- | --- |
| `npm run dev` | API (`:8787`) e web (`:5173`) juntas |
| `npm run check` | Formatação, lint, typecheck, testes e build |
| `npm test` | Testes de domínio, web e API |
| `npm run test:integration` | Só os testes de banco (`apps/api/test/db`) |
| `npm run test:e2e` | Playwright contra o ambiente isolado |
| `npm run db:generate` | Gera migração a partir do schema Drizzle |
| `npm run db:migrate:local` | Aplica migrações no D1 local |
| `npm run db:seed:local` | Aplica os seeds; pode ser repetido |
| `npm run verify:pwa` | Confere o precache da PWA |
| `npm run backup:drill` | Testa backup e restauração em banco isolado |

A lista completa está no `package.json`.

## Banco de dados

- O schema em `packages/db/src/schema` é a fonte de verdade; as migrações ficam em `apps/api/migrations`.
- Migração aplicada não se edita: crie outra.
- Os testes usam o binding descartável `DB_TEST` e não apagam o banco `DB`.

## Testes E2E

Rode a partir da raiz, um processo por vez. O fluxo de passkey usa um autenticador virtual que só existe no Chromium; no Firefox esses testes são ignorados. Detalhes no [ADR-0014](decisions/0014-playwright-e2e.md).

## Deploy

A publicação é manual, a partir da `main`, com configuração gerada por `npm run deploy:prepare` e validada por `npm run deploy:check`. Veja a [rotina de operação](operations/OPERACAO_DIARIA.md) e o [histórico de versões](operations/PRODUCTION_RELEASE_PLAN_D2.md).
