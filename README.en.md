# AEGIS

[Português](README.md) | **English**

AEGIS is a personal web app that brings tasks, goals, finances, studies, workouts and reading together in one place. It runs in production on Cloudflare at zero cost, uses passkeys for login, and works on phones as a PWA.

![AEGIS demo: passkey login, adding a task on the Hoje (Today) screen, recording a lunch of R$ 25.90 in Finanças (Finances), the monthly summary and budget updating and, after the amount is corrected to R$ 120.00, the warning "Orçamento estourado" (over budget)](docs/assets/demo.gif)

The demo uses fictional data and a virtual test passkey. The [production instance](https://personal-os.imathscc.workers.dev) is for personal use: there is no public sign-up, so you can only see the login screen.

## Five technical decisions

The linked decision records (ADRs) are in Portuguese.

1. **Login without passwords.** Passkeys (WebAuthn) use single-use challenges. Recovery codes are stored as hashes, and sessions can be revoked. [ADR-0003](docs/decisions/0003-autenticacao.md)
2. **Layered CSRF protection.** Every request that changes data needs an allowed origin, `Content-Type: application/json` and a signed token tied to the session. [`csrf.ts`](apps/api/src/middleware/csrf.ts)
3. **An audit log that cannot be rewritten.** Database triggers block `UPDATE` and `DELETE` on `audit_log`. [ADR-0007](docs/decisions/0007-auditoria-e-historico.md)
4. **Safe simultaneous edits.** When two versioned edits start from the same version, the one that loses the race gets a `409` and none of it is saved. [`idempotency.ts`](apps/api/src/modules/operations/idempotency.ts)
5. **Deterministic calculations.** No official number depends on an LLM ([ADR-0009](docs/decisions/0009-ia-desacoplada.md)). Missing data is shown as missing, not as zero ([`intelligence.ts`](packages/domain/src/intelligence.ts)).

## How to run

You need Node.js 24 and npm 11.

```bash
npm ci
cp apps/api/wrangler.local.example.toml apps/api/wrangler.local.toml
npm run build              # the local API needs apps/web/dist
npm run db:migrate:local
npm run db:seed:local
npm run dev
```

- Web: <http://localhost:5173>
- API: <http://127.0.0.1:8787/api/v1/health>

To create an account and log in with a passkey locally, use the [isolated HTTPS environment](docs/DEVELOPMENT.md#login-local-com-passkey) (guide in Portuguese).

## Limitations

- One user per installation, by design. [ADR-0004](docs/decisions/0004-single-tenant.md)
- No offline mode: the PWA caches only the interface. The daily reflection is a draft saved only in the browser.
- It has not had an independent penetration test or a screen reader test.
- In mobile Lighthouse (measured locally), the Revisão (Review) screen scores around 80, between 77 and 81.
- Some API services have more than 1,400 lines and need to be split.

## Use of AI

This project has been built with heavy help from AI agents since the start, including OpenCode and Claude. Some commits list Claude as a co-author. Commits before December 21, 2026 do not have this mark, although AI was used then too. The instructions given to the agents are in [CLAUDE.md](CLAUDE.md) and [AGENTS.md](AGENTS.md).

I defined the product's goal and constraints, such as zero cost and a single user, and approved the technical decisions. The agents wrote much of the code and documentation within those limits.

## License

[MIT](LICENSE)
