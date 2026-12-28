# AEGIS

**Português** | [English](README.en.md)

[![CI](https://github.com/iMathCC/AEGIS/actions/workflows/ci.yml/badge.svg)](https://github.com/iMathCC/AEGIS/actions/workflows/ci.yml)
[![E2E](https://github.com/iMathCC/AEGIS/actions/workflows/e2e.yml/badge.svg)](https://github.com/iMathCC/AEGIS/actions/workflows/e2e.yml)
[![CodeQL](https://github.com/iMathCC/AEGIS/actions/workflows/codeql.yml/badge.svg)](https://github.com/iMathCC/AEGIS/actions/workflows/codeql.yml)

Aplicação web pessoal que reúne tarefas, metas, finanças, estudos, treino e leitura em um só lugar. Roda em produção na Cloudflare, com custo de R$ 0, login por passkey e uso no celular como PWA.

![Demonstração do AEGIS: login com passkey, registro da tarefa "Revisar capítulo 3" no painel Hoje, lançamento de um almoço de R$ 25,90 em Finanças, resumo do mês e orçamento atualizados e, após corrigir o valor para R$ 120,00, o aviso "Orçamento estourado"](docs/assets/demo.gif)

<details>
<summary>Mais telas: finanças, painel do dia e versão para celular</summary>

![Tela de finanças com receitas, despesas e resultado do mês](docs/assets/financas.png)

![Painel Hoje](docs/assets/hoje.png)

<img src="docs/assets/mobile.png" alt="Painel Hoje no celular, tema escuro" width="300">

</details>

As telas usam dados fictícios, e o login do vídeo usa uma passkey virtual de teste. A [instância em produção](https://personal-os.imathscc.workers.dev) é de uso pessoal: não há cadastro público, então só a tela de login é visível.

## Destaques técnicos

- **Autenticação sem senha.** Passkeys (WebAuthn) com desafio de uso único, códigos de recuperação guardados como hash e sessões revogáveis. [ADR-0003](docs/decisions/0003-autenticacao.md)
- **CSRF em camadas.** Toda mutação exige origem permitida, `Content-Type: application/json` e token assinado vinculado à sessão. [`csrf.ts`](apps/api/src/middleware/csrf.ts)
- **Auditoria que não se reescreve.** Triggers no banco bloqueiam `UPDATE` e `DELETE` em `audit_log`. [ADR-0007](docs/decisions/0007-auditoria-e-historico.md)
- **Repetição segura.** Criações nos módulos de dados usam `Idempotency-Key`; a maioria das edições de entidades versionadas usa `If-Match`. [ADR-0013](docs/decisions/0013-modelo-central-estudos.md) e [ADR-0006](docs/decisions/0006-contratos-de-api.md)
- **Edições simultâneas.** Quando duas edições versionadas partem da mesma versão, a que perde a corrida recebe `409` e nada dela é gravado: o lote inteiro é desfeito. [`idempotency.ts`](apps/api/src/modules/operations/idempotency.ts)
- **Cálculos determinísticos.** Nenhum número oficial depende de LLM ([ADR-0009](docs/decisions/0009-ia-desacoplada.md)), e a falta de dado aparece como falta, não como zero ([`intelligence.ts`](packages/domain/src/intelligence.ts)).

## Arquitetura

```mermaid
flowchart LR
    U[Navegador / PWA] -->|mesma origem| W[Cloudflare Worker<br/>Hono]
    W -->|assets| S[SPA React]
    W -->|/api/v1| M[Módulos da API]
    M --> D[packages/domain<br/>regras puras]
    M --> R[packages/db<br/>schema e repositórios]
    R --> B[(Cloudflare D1)]
    M -->|SQL com Drizzle| B
```

| Pasta | Conteúdo |
| --- | --- |
| `apps/api` | API em Hono, migrações SQL e testes |
| `apps/web` | SPA em React, Vite e Tailwind, e testes E2E |
| `packages/domain` | Regras de negócio sem dependência de infraestrutura |
| `packages/db` | Schema Drizzle, cliente e repositórios do D1 |
| `packages/shared` | Contratos Zod usados pela API e pelo frontend |

## Como rodar

Requer Node.js 24 e npm 11.

```bash
npm ci
cp apps/api/wrangler.local.example.toml apps/api/wrangler.local.toml
npm run build              # a API local precisa de apps/web/dist
npm run db:migrate:local
npm run db:seed:local
npm run dev
```

- Web: <http://localhost:5173>
- API: <http://127.0.0.1:8787/api/v1/health>

Para criar uma conta e entrar com passkey localmente, use o [ambiente HTTPS isolado](docs/DEVELOPMENT.md#login-local-com-passkey).

## Testes

O CI roda formatação, lint (com regras do SonarJS), typecheck, testes, build e `npm audit`. Ele reprova se a cobertura ficar abaixo de:

| Parte | Linhas | Desvios |
| --- | --- | --- |
| API e domínio | 90% | 85% |
| Lógica do frontend (arquivos `.ts`) | 80% | sem limite |

As telas são cobertas pelos testes E2E, que rodam em outro workflow, no Chromium com passkey virtual e, nos fluxos que não dependem dela, no Firefox. O axe verifica todas as telas (WCAG A e AA) em 360 e 1280 px, nos temas claro e escuro.

```bash
npm run check       # formatação, lint, typecheck, testes e build
npm run test:coverage
```

## Uso de IA no desenvolvimento

Este projeto foi desenvolvido com assistência intensa de agentes de IA desde o início, incluindo OpenCode e Claude. Parte dos commits registra a coautoria do Claude; os anteriores a 21/12/2026 não têm essa marcação, embora também tenha havido uso de IA. As instruções dadas aos agentes estão em [CLAUDE.md](CLAUDE.md) e [AGENTS.md](AGENTS.md).

Defini o objetivo e as restrições do produto, como custo zero e um único usuário, e aprovei as decisões técnicas. Os agentes escreveram grande parte do código e da documentação dentro desses limites.

## Limitações

- Um usuário por instalação, por decisão de projeto. [ADR-0004](docs/decisions/0004-single-tenant.md)
- Sem modo offline: o cache da PWA guarda só a interface. A reflexão diária é um rascunho salvo apenas no navegador.
- Não passou por teste de invasão independente nem por teste com leitor de tela.
- No Lighthouse móvel (medição local), a tela Revisão oscila em torno de 80, entre 77 e 81: quase tudo que ela consulta já aparece ao abrir.
- Alguns serviços da API têm mais de 1.400 linhas e precisam ser divididos.

## Documentação

[Estado atual](docs/STATUS.md) · [Desenvolvimento](docs/DEVELOPMENT.md) · [Arquitetura](docs/ARCHITECTURE.md) · [Segurança](docs/SECURITY.md) · [Modelo de dados](docs/DATA_MODEL.md) · [API](docs/API_CONTRACTS.md) · [Decisões](docs/decisions/README.md)

## Licença

Distribuído sob a [licença MIT](LICENSE).
