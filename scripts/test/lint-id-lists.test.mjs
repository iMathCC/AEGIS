import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ESLint } from 'eslint';

const RULES = ['no-restricted-imports', 'no-restricted-syntax'];

async function violations(code, filePath) {
  const [result] = await new ESLint().lintText(code, { filePath });
  return result.messages.filter((message) => RULES.includes(message.ruleId)).length;
}

const API = 'apps/api/src/modules/tasks/service.ts';
const DB = 'packages/db/src/repositories/tasks.ts';

test('o lint recusa listas com um parâmetro por item', async () => {
  for (const file of [API, DB]) {
    assert.equal(await violations("import { inArray } from 'drizzle-orm';\n", file), 1);
    assert.equal(await violations("import { notInArray as x } from 'drizzle-orm';\n", file), 1);
    assert.equal(await violations('sql`SELECT 1 WHERE id IN (${list})`;\n', file), 1);
    assert.equal(await violations('sql`SELECT 1 WHERE id in ${ids}`;\n', file), 1);
  }
});

test('o lint aceita o helper, listas fixas e subconsultas', async () => {
  const allowed = [
    'sql`SELECT 1 WHERE ${inList(column, ids)}`;',
    "sql`SELECT 1 WHERE status IN ('todo', 'blocked') AND id = ${id}`;",
    'sql`SELECT 1 WHERE id IN (SELECT id FROM tasks WHERE project_id = ${id})`;',
  ].join('\n');
  assert.equal(await violations(allowed, API), 0);
});
