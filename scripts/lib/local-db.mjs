import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { EXPECTED_TRIGGERS } from './d1-ops.mjs';

const quote = (name) => `"${String(name).replaceAll('"', '""')}"`;

/** Arquivo SQLite do D1 local de um ambiente isolado do Wrangler. */
export function localDatabaseFile(envDir) {
  const dir = join(envDir, '.wrangler/state/v3/d1/miniflare-D1DatabaseObject');
  if (!existsSync(dir)) throw new Error(`Estado D1 local não encontrado em ${dir}.`);
  const file = readdirSync(dir).find(
    (name) => name.endsWith('.sqlite') && name !== 'metadata.sqlite',
  );
  if (file === undefined) throw new Error('Arquivo SQLite do D1 local não encontrado.');
  return join(dir, file);
}

/** Falha se faltar algum gatilho de proteção: sem eles o E2E não testa o banco de verdade. */
export function assertTriggers(db) {
  const present = new Set(
    db
      .prepare("SELECT name FROM sqlite_master WHERE type='trigger'")
      .all()
      .map((row) => row.name),
  );
  const missing = EXPECTED_TRIGGERS.filter((name) => !present.has(name));
  if (missing.length > 0) {
    throw new Error(
      `Gatilhos ausentes no banco local: ${missing.join(', ')}. Recrie o ambiente com \`npm run test:e2e:env -- --reset\`.`,
    );
  }
}

/**
 * Esvazia o banco local de teste e reaplica o seed. Os gatilhos append-only impedem o DELETE,
 * por isso saem durante a limpeza e voltam, com o SQL original, antes do seed.
 */
export function wipeAndSeed(db, seedSql) {
  assertTriggers(db);
  db.exec('PRAGMA foreign_keys=OFF');
  const triggers = db
    .prepare(
      "SELECT name, sql FROM sqlite_master WHERE type='trigger' AND name NOT LIKE 'sqlite_%'",
    )
    .all();
  for (const { name } of triggers) db.exec(`DROP TRIGGER ${quote(name)}`);
  const tables = db
    .prepare(
      "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' AND name != 'd1_migrations'",
    )
    .all();
  for (const { name } of tables) db.exec(`DELETE FROM ${quote(name)}`);
  for (const { sql } of triggers) db.exec(sql);
  db.exec(seedSql);
  db.exec('PRAGMA foreign_keys=ON');
  assertTriggers(db);
}
