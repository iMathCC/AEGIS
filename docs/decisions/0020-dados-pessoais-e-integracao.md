# ADR-0020 — Camada de dados pessoais e integração (Entrega 17)

- **Data:** 22/11/2026
- **Status:** Aceito no escopo local da Entrega 17; decisão da entrega, não aprovação de decisões pendentes; sem deploy

## Contexto

As entregas anteriores registram fatos de Estudos, Objetivos, Execução e Planejamento, mas não oferecem uma base única para dados pessoais de finanças, saúde, treino, leitura e tempo. A Entrega 17 precisa permitir **coletar, validar, normalizar, persistir, consultar histórico, integrar e analisar** esses dados sem inventar valores, sem credenciais de terceiros e sem custo recorrente.

## Decisão (escopo local da Entrega 17)

1. **Módulo único `life`.** Um único módulo da API cobre os onze domínios modelados mais `life_import_batches`, com adaptadores tipados por domínio (`apps/api/src/modules/life/adapters.ts`). Não há apps separados, filas, multiagente, banco adicional nem campo genérico de JSON livre substituindo modelagem.
2. **Migração aditiva `0008_life_data.sql`.** Doze tabelas com proveniência explícita (`source_id`, `external_id`, `origin_kind`, `confidence`, `algorithm_version`), versionamento (`status`, `superseded_by`, `corrects_id`, `version`), FKs indexadas, checks e peculiaridades por domínio. Nenhuma migração aplicada foi reescrita.
3. **Fluxo explícito.** `Coleta → Validação → Normalização → Persistência → Histórico → Integração → Análise → Decisão`. Coleta manual ou por CSV/JSON com preview antes de qualquer escrita; dedupe por `external_id` e, na ausência dele, por critérios do domínio; correção cria nova versão e marca a anterior como `superseded` na mesma transação em lote, com auditoria atômica.
4. **Limites e segurança.** Importação limitada a 12.000 bytes e 200 linhas por chamada (o body limit global é 16 KB), com confirmação explícita (`confirm: true`), guarda contra injeção de fórmula em planilhas e nenhuma exclusão automática. Nunca são solicitados senha bancária, token, cookie ou credencial de terceiro; snapshots de auditoria e logs não incluem descrições, notas, valores financeiros ou dados de saúde.
5. **Algoritmos novos e versionados.** `LIFE_ALGORITHMS` registra `life-import-dedupe-v1`, `finance-summary-v1`, `health-summary-v1`, `training-summary-v1`, `reading-summary-v1`, `time-summary-v1` e `life-integration-v1`. Os motores existentes de Inteligência e Planejamento não são substituídos.
6. **Honestidade dos dados.** Dado observado, estimado, derivado, importado e corrigido ficam separados. Valor desconhecido permanece `null`/`insufficient`; ausência de registro não é afirmada como ausência de atividade. Patrimônio é `null` quando não há composição informada no período, mesmo que existam contas habilitadas.
7. **Contratos e UI.** `packages/shared/src/life.ts` expõe Zod `.strict()` e DTOs allowlist consumidos pela API e pela web. As rotas `/financas`, `/saude`, `/treinamento`, `/leitura`, `/tempo`, `/importacoes` e `/integracao` ficam disponíveis; `/conhecimento` é alias de `/leitura`. `reading_materials` usa a coluna modelada `reading_status`, enquanto o DTO mantém `status`.
8. **Backup.** A allowlist de exportação/restauração passa de 31 para 43 tabelas; sessões, credenciais e tokens continuam excluídos por política.

## Alternativas consideradas

- Módulos separados por domínio: mais rotas, contratos e superfície de auditoria sem benefício para um sistema single-tenant.
- Tabela genérica de atributos em JSON: perderia checks, FKs, índices e a distinção explícita entre fatos observados, estimados e derivados.
- Reutilizar os algoritmos de Inteligência para finanças/saúde: misturaria séries derivadas de Estudos com medições reais e exigiria reescrever versões já publicadas localmente.

## Consequências

- Positivas: base comum, rastreável e portátil para dados pessoais; importação revisável; histórico preservado; integração explica fontes e limitações sem afirmar causalidade.
- Negativas: doze tabelas novas aumentam a superfície de schema e de testes; cada domínio exige adaptador próprio; o preview de importação precisa de revisão humana antes da confirmação.
- Ressalvas: não há integração bancária, Open Finance, IA externa, sincronização com dispositivos ou escrita offline; nenhuma recomendação é executada; CPU p95 em produção permanece sem medição.

## Fora do escopo

Open Finance, credenciais de terceiros, serviços pagos, multiagente, filas, E2EE, push, deleção automática de dados, decisões humanas pendentes (ADR-0005, ADR-0008, D-11, D-13 e D-14) e qualquer operação remota.
