-- Dados fictícios: observações, plano semanal, orçamento e registros pessoais.
-- Nenhuma PII real, token, segredo ou dado de produção.

INSERT INTO personal_observations (
  id, kind, title, content, observed_at, local_date, timezone, value_num, unit,
  source_id, evidence_json, related_task_id
) VALUES (
  '01f70000-0000-7000-8000-000000000001',
  'executed',
  'Observação fictícia de teste',
  'Conteúdo fictício',
  '2026-11-02T12:00:00.000Z',
  '2026-11-02',
  'America/Sao_Paulo',
  1.5,
  'h',
  'src_manual',
  '[]',
  '01f00000-0000-7000-8000-000000000102'
);

INSERT INTO weekly_plans (id, week_start, week_end, timezone, intention, source_id)
VALUES (
  '01f70000-0000-7000-8000-000000000010',
  '2026-11-02',
  '2026-11-08',
  'America/Sao_Paulo',
  'Intenção fictícia da semana',
  'src_manual'
);

INSERT INTO weekly_plan_items (plan_id, task_id, position, task_title)
VALUES (
  '01f70000-0000-7000-8000-000000000010',
  '01f00000-0000-7000-8000-000000000103',
  1,
  'Tarefa fictícia do plano'
);

INSERT INTO finance_budgets (id, category_id, effective_from, limit_cents, source_id)
VALUES (
  '01f70000-0000-7000-8000-000000000020',
  '01f40000-0000-7000-8000-000000000011',
  '2026-11',
  100000,
  'src_manual'
);

INSERT INTO personal_records (id, kind, ref_id, data)
VALUES (
  '01f70000-0000-7000-8000-000000000030',
  'reading_goal',
  'weekly',
  '{"pagesPerWeek":50}'
);

INSERT INTO habits (id, name, minimum, position, start_date)
VALUES ('01f70000-0000-7000-8000-000000000040', 'Hábito fictício', '10 minutos', 1, '2026-11-01');

INSERT INTO habit_rules (id, habit_id, effective_from, weight, rest_mask)
VALUES (
  '01f70000-0000-7000-8000-000000000041',
  '01f70000-0000-7000-8000-000000000040',
  '2026-11',
  2,
  1
);

INSERT INTO habit_logs (id, habit_id, local_date, state)
VALUES (
  '01f70000-0000-7000-8000-000000000042',
  '01f70000-0000-7000-8000-000000000040',
  '2026-11-02',
  'done'
);

INSERT INTO period_targets (id, period, kind, ref, target, original_target)
VALUES ('01f70000-0000-7000-8000-000000000050', '2026-11', 'training', 'lower', 8, 8);

INSERT INTO month_reviews (month, worked, change_text)
VALUES ('2026-11', 'Texto fictício', 'Mudança fictícia');

INSERT INTO habit_evidence (id, habit_id, local_date, content)
VALUES (
  '01f70000-0000-7000-8000-000000000051',
  '01f70000-0000-7000-8000-000000000040',
  '2026-11-20',
  'Resultado fictício'
);
