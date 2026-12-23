# Auditoria de segurança do código — 2026-12-23

Escopo: superfícies adicionadas desde a auditoria anterior (finanças e orçamentos, registros pessoais, carreira, leitura, Hoje) e revisão transversal da API e do frontend. Custo: R$ 0 (leitura de código, buscas e testes).

## Verificado sem achados

- **Injeção de SQL:** consultas usam o template `sql` parametrizado. As duas interpolações brutas (`identifier()` em `life/service.ts` e o guard de `rate_limits`) são validadas por regex ou são constantes.
- **XSS:** nenhum `dangerouslySetInnerHTML`, `innerHTML`, `eval`, `new Function` ou `document.write` no frontend; CSP restritiva (`script-src 'self'`).
- **Autorização:** todos os módulos de dados passam por `authRequired`; somente health e auth têm rotas públicas, com limites próprios.
- **Cookies:** sessão com prefixo `__Host-`, `HttpOnly`, `Secure`, `SameSite=Lax`.
- **Segredos:** nenhum padrão de segredo em arquivos rastreados ou histórico; configuração de produção fora do Git.
- **CI:** permissões mínimas, ações fixadas por SHA, sem `pull_request_target`.
- **Erros e logs:** mensagens do D1 nunca são registradas nem devolvidas.
- **CORS:** inexistente (mesma origem).

## Achados e correções

1. **Exportação sem reautenticação recente (médio).** Uma sessão roubada ou deixada aberta bastava para baixar todos os dados pessoais. Agora `/api/v1/export/*` exige passkey reconfirmada nos últimos 10 minutos (403 caso contrário); a tela de exportação pede a confirmação e repete a operação. Teste de API cobre sessão antiga e sem reautenticação.
2. **Link de oportunidade (baixo, defesa em profundidade).** O servidor já aceita só http(s); a tela agora também só gera `href` para http(s).

## Pendências conhecidas

- 4 vulnerabilidades moderadas de build no `npm audit` (`glob`/`minimatch`); o conserto exige `--force`.
- Sem teste de invasão independente; validação física (QR híbrido, leitor de tela) pendente.
- Exportações novas (CSV) devem neutralizar injeção de fórmulas.
