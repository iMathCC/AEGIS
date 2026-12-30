/**
 * Exportação pela interface (Entrega 2). Lista explícita: tabelas novas precisam
 * ser classificadas aqui (teste de deriva em `test/export/export.test.ts`).
 *
 * Segue a política do backup lógico (`scripts/lib/d1-ops.mjs`) com duas
 * diferenças: `passkeys` (material de credencial) e as tabelas técnicas de
 * idempotência não saem pela UI. Para restauração completa use `backup:d1`.
 */
export const EXPORT_TABLES = Object.freeze([
  'app_settings',
  'sources',
  'areas',
  'users',
  'metrics',
  'goals',
  'goal_metrics',
  'goal_milestones',
  'projects',
  'project_goals',
  'project_milestones',
  'tasks',
  'task_dependencies',
  'courses',
  'study_sessions',
  'metric_observations',
  'events',
  'audit_log',
  'weekly_reviews',
  'life_vision_versions',
  'strategic_area_profiles',
  'strategic_goals',
  'planning_cycles',
  'planning_cycle_objectives',
  'capacity_profiles',
  'capacity_unavailability',
  'planning_scenarios',
  'planning_cycle_reviews',
  'life_import_batches',
  'finance_accounts',
  'finance_categories',
  'finance_transactions',
  'finance_balance_items',
  'health_metrics',
  'health_observations',
  'training_sessions',
  'reading_materials',
  'reading_sessions',
  'reading_notes',
  'time_entries',
  'intelligence_alert_states',
  'adaptation_decisions',
  'personal_observations',
  'weekly_plans',
  'weekly_plan_items',
  'finance_budgets',
  'personal_records',
  'habits',
  'habit_rules',
  'habit_logs',
  'period_targets',
  'month_reviews',
  'habit_evidence',
] as const);

/** Nunca exportadas: segredos, hashes de sessão/recuperação, credenciais e controle técnico. */
export const EXPORT_EXCLUDED_TABLES = Object.freeze([
  'passkeys',
  'operation_results',
  'idempotency_key_reservations',
  'auth_challenges',
  'idempotency_keys',
  'rate_limits',
  'recovery_code_rotations',
  'recovery_codes',
  'recovery_tokens',
  'connector_grants',
  'connector_tokens',
  'sessions',
  'd1_migrations',
] as const);

export type ExportTable = (typeof EXPORT_TABLES)[number];

const EXPORT_SET: ReadonlySet<string> = new Set(EXPORT_TABLES);

export function isExportTable(name: string): name is ExportTable {
  return EXPORT_SET.has(name);
}
