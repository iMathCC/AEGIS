# ADR-0025 — Google OIDC, aprovação móvel e código temporário por e-mail

- **Status:** Implementado na branch da Fase 4; pendente de revisão/aprovação antes de merge e deploy
- **Data:** 2026-12-20
- **Relacionados:** ADR-0003, ADR-0004, ADR-0012, SECURITY.md, DATA_MODEL.md, API_CONTRACTS.md

## Contexto

A autenticação existente (passkeys + códigos de recuperação) é forte, mas o uso em dois dispositivos (computador e celular) e a recuperação ainda dependem de configuração WebAuthn por dispositivo. A Fase 4 evolui a autenticação para Google como fator de identidade, aprovação explícita em celular confiável para login em computador e código temporário por e-mail para login em celular, preservando a conta, passkeys, códigos de recuperação, sessões, CSRF, rate limits e auditoria. O custo recorrente deve permanecer R$ 0 no Cloudflare Free.

## Decisão

1. **Google como identidade, não como sessão.** O fluxo é OIDC Authorization Code com `state` e `nonce` de 256 bits, PKCE S256 e validação local do ID token (RS256 via JWKS oficial do Google, issuer, audience, expiração, `iat`, `nonce`, `sub` estável e `email_verified`). O Personal OS não solicita nem armazena senha Google. Sem credenciais configuradas, o fluxo falha fechado (`503`); passkey/recuperação continuam disponíveis.
2. **Sem vínculo silencioso.** `link` exige sessão autenticada com reautenticação recente e a mesma sessão no callback. O vínculo é único por `(provider, subject)` e por usuário. Login por Google só ocorre se já existir conta e vínculo; caso contrário retorna `link_required` ou `activation_required`, sem criar segundo usuário.
3. **Aprovação móvel para computador.** Login em computador não cria sessão direto: emite solicitação de curta duração (2 min), token de polling apenas como hash e código de comparação de 6 dígitos. Outro dispositivo confiável autenticado aprova ou recusa; aprovar/recusar compartilham guard atômico. O dispositivo solicitante não pode aprovar a si mesmo. Polling é limitado, expira e cria no máximo uma sessão.
4. **QR sem credenciais permanentes.** O QR contém apenas a URL `/approval/:id` da solicitação efêmera; a página exige sessão e dispositivo confiável. A renderização usa `uqr` (MIT, zero dependências, pequeno) no bundle web.
5. **Código por e-mail no celular.** Login móvel envia código CSPRNG de 6 dígitos ao e-mail verificado do Google, armazenado como hash com salt por desafio, TTL de 10 min, uso único, máximo de 5 tentativas e rate limits. Reenvio invalida apenas o código anterior daquele desafio, sem afetar outras sessões/dispositivos. Código nunca aparece em resposta, log, URL ou auditoria.
6. **Dispositivos confiáveis vinculados ao dispositivo.** `trusted_devices` guarda SHA-256 de `pos_vid` + `IP_HASH_SALT`, nome, user agent e timestamps. Registro exige sessão + reautenticação recente + confirmação explícita. Este ADR estende o ADR-0012: `pos_vid` continua não sendo prova de identidade, mas seu hash, combinado a uma sessão ativa autenticada, autoriza aprovar acessos de outro dispositivo; revogação é soft e auditada.
7. **Recuperação mais abrangente.** A recuperação existente (código de recuperação + nova passkey, sem remover as existentes) passa a revogar também todos os dispositivos confiáveis, aprovações móveis abertas e códigos de e-mail pendentes no mesmo `db.batch()`, registrando `securityReset: recovery`. A UI informa a ação e o usuário deve reconfirmar qualquer novo dispositivo confiável.
8. **Provedor de e-mail gratuito e falha fechada.** Adaptador padrão `disabled` (não gera/persiste/expoe código). O adaptador opcional `brevo` usa o plano gratuito (300 e-mails/dia, sem cartão, sujeito a aprovação do provedor) via variáveis de ambiente/secret. Falha de envio remove o desafio e retorna `503`; não há envio simulado nem fallback inseguro.
9. **Migração aditiva.** `0015_tidy_sentry.sql` cria seis tabelas (`auth_identities`, `trusted_devices`, `oauth_transactions`, `login_tickets`, `mobile_auth_requests`, `email_login_challenges`) com índices e checks, sem alterar dados existentes. A conta existente preserva `users.id`, passkeys, códigos de recuperação, sessões, timezone, configurações e `audit_log`.

## Alternativas consideradas

| Alternativa | Motivo de não adotar |
| --- | --- |
| Login Google direto criando sessão no computador | Qualquer posse temporária da conta Google bastaria; a aprovação em segundo dispositivo agrega posse física/confiança explícita |
| Senha própria/PBKDF2 no Worker | CPU acima do orçamento free e superfície de senha; passkeys e OIDC evitam armazenar senha |
| OAuth implicit/híbrido ou validação de token no frontend | Token não validado no servidor permitiria forjar identidade; Authorization Code + PKCE com validação local é mais robusto |
| `jose` para JWT/JWKS | WebCrypto nativo cobre RS256/JWKS sem nova dependência; menos superfície de supply chain |
| Gmail API como provedor de e-mail | Refresh token de app em Testing expira em 7 dias, não serve para operação contínua |
| Simular envio ou logar código | Violaria requisito de operação real e segurança; sem provedor o fluxo fica bloqueado com erro explícito |
| Reutilizar cookie `pos_vid` como autenticação | Seria fator único roubável; é apenas vínculo auxiliar de dispositivo sob sessão autenticada |

## Consequências

**Positivas:** login entre dispositivos sem senha compartilhada, aprovação explícita e auditável, recuperação revoga confiança antiga, custo recorrente R$ 0 mantido, conta existente preservada.

**Negativas/limitações:** funcionalidade Google e código por e-mail dependem de credenciais configuradas pelo usuário (`GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET`/`GOOGLE_REDIRECT_URI`; `EMAIL_PROVIDER=brevo`/`BREVO_API_KEY`/`EMAIL_FROM`); sem provedor de e-mail, login móvel e fallback sem dispositivo confiável retornam `503`. Brevo está sujeito a aprovação da conta e mudanças de política do provedor. Validação física em dispositivos reais (computador + celular) é gate pendente. Novas tabelas efêmeras ficam fora do backup lógico; `auth_identities` entra no backup e dispositivos confiáveis são reconstruídos por confirmação.

## Critérios de revisão

- Mudança de provedor de e-mail (outro provedor gratuito) exige revisão do adaptador e limites de custo.
- Mudança de escopos Google (ex.: `drive`) exige nova avaliação de privacidade.
- Uso de `pos_vid` para algo além de aprovação em dispositivo confiável exige novo ADR.
