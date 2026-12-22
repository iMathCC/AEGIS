# Entrega 2 — Fase 9b: logotipo AEGIS e clareza de acesso

## Objetivo
(1) Trocar o logotipo pelo do AEGIS. (2) Verificar e documentar que o app funciona sem o computador do proprietário, com custo zero, e tornar a falha de inicialização compreensível.

## Escopo
- **Logotipo:** escudo (égide) contendo círculo e quadrado (geometria renascentista), em traço único. Componente `AegisMark` (usa `currentColor`, vale nos dois temas) no menu lateral, gaveta e tela de login. Ícones `favicon.svg`, `icon.svg`, `icon-192.png`, `icon-512.png`, `maskable-512.png` gerados por `scripts/generate-icons.mjs` (Chromium do Playwright; sem serviço externo).
- **Decisão de segurança (#17, login Google):** fechado e branch preservada. Motivos no comentário do PR: sem envio de e-mail gratuito e sustentável (Cloudflare Email Routing não é SMTP), mais superfície de ataque num sistema de usuário único que já tem passkeys + recuperação, fluxo QR/híbrido não validado fisicamente e migration 0015 conflitante.
- **Acesso:** verificação de que produção responde da internet (IPs e `server: cloudflare`), documento `docs/operations/ACESSO_E_DISPONIBILIDADE.md`, e a tela "Não foi possível iniciar" agora diz se é falta de internet, endereço não oficial ou servidor sem resposta.

## Arquivos alterados
`apps/web/src/components/brand/AegisMark.tsx`, `src/app/{AppShell,AuthScreen,App}.tsx`, `src/lib/connection.ts`, `public/{favicon,icon}.svg`, `public/{icon-192,icon-512,maskable-512}.png`, `scripts/generate-icons.mjs`, `test/connection.test.ts`, README e docs.

## Testes
Lint, typecheck e formatação ok; testes unitários (inclui `connection.test.ts`). E2E Chromium rodado em seguida (ver PR). Ícones conferidos visualmente (512 e maskable).

## Limitações
- Fluxo de passkey entre aparelhos (QR/Bluetooth) segue **não validado fisicamente**; o caminho garantido é o código de recuperação.
- Sem modo offline de dados (decisão de privacidade, documentada).
- Valores de cota gratuita são os conhecidos; confirmar no painel.

## Estado de produção
Não implantado até autorização de deploy.
