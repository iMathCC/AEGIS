#!/usr/bin/env node
/**
 * Ensaio local de upgrade de migrations: parte do esquema de produção documentado
 * (0000–0003), popula dados SINTÉTICOS representativos, aplica 0004–última e prova
 * que dados e proteções sobrevivem. Inclui um cenário de falha no meio da 0014 para
 * confirmar o rollback do arquivo inteiro. Somente local (Miniflare em diretório
 * temporário); nenhum recurso remoto é acessado.
 *
 * Uso: node scripts/rehearse-migration-upgrade.mjs [--out relatorio.json] [--keep]
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { EXPECTED_TRIGGERS } from './lib/d1-ops.mjs';

const ROOT = resolve(import.meta.dirname, '..');
const WRANGLER = resolve(ROOT, 'node_modules/wrangler/bin/wrangler.js');
const MIGRATIONS = resolve(ROOT, 'apps/api/migrations');
const SEED = resolve(ROOT, 'packages/db/src/seed.sql');
const BASELINE = ['0000', '0001', '0002', '0003'];

const args = process.argv.slice(2);
const outIndex = args.indexOf('--out');
const outPath = outIndex >= 0 ? resolve(args[outIndex + 1]) : null;
const keep = args.includes('--keep');

const checks = [];
function check(name, ok, detail = '') {
  checks.push({ name, ok: Boolean(ok), detail });
  console.log(`${ok ? 'OK  ' : 'FALHA'} ${name}${detail ? ` — ${detail}` : ''}`);
}

const sqlFiles = readdirSync(MIGRATIONS)
  .filter((f) => f.endsWith('.sql'))
  .sort();

function newEnv(label) {
  const dir = mkdtempSync(join(tmpdir(), `pos-rehearsal-${label}-`));
  mkdirSync(join(dir, 'migrations'));
  const base = readFileSync(resolve(ROOT, 'apps/api/wrangler.local.example.toml'), 'utf8');
  writeFileSync(join(dir, 'wrangler.toml'), base.replace(/directory = "[^"]+"/, 'directory = "."'));
  return dir;
}
function link(dir, files) {
  // Cópia (não link simbólico): o Wrangler ignora migrations que são links.
  for (const f of files) copyFileSync(join(MIGRATIONS, f), join(dir, 'migrations', f));
}
function wrangler(dir, wargs) {
  const r = spawnSync(
    process.execPath,
    [WRANGLER, ...wargs, '--local', '--config', join(dir, 'wrangler.toml')],
    { cwd: dir, encoding: 'utf8' },
  );
  return { status: r.status ?? 1, out: `${r.stdout ?? ''}${r.stderr ?? ''}` };
}
function openDb(dir) {
  const d = join(dir, '.wrangler/state/v3/d1/miniflare-D1DatabaseObject');
  const f = readdirSync(d).find((x) => x.endsWith('.sqlite') && x !== 'metadata.sqlite');
  return new DatabaseSync(join(d, f));
}
const sha = (v) => createHash('sha256').update(JSON.stringify(v)).digest('hex');

const ACTIONS_OLD = [
  'create',
  'update',
  'delete',
  'restore',
  'login',
  'logout',
  'export',
  'import',
  'purge',
  'setup',
  'recovery',
  'passkey_add',
  'session_revoke',
];
const H = (c) => c.repeat(64);

function seedSynthetic(db) {
  db.exec(readFileSync(SEED, 'utf8'));
  db.exec(
    `INSERT INTO users (id, display_name, timezone, setup_completed_at) VALUES ('u1','Usuário Sintético','America/Sao_Paulo','2026-11-20T10:00:00.000Z')`,
  );
  db.exec(
    `INSERT INTO passkeys (id, user_id, public_key, counter, transports_json, name) VALUES ('pk1','u1','chave-publica-sintetica',3,'["internal"]','Passkey principal')`,
  );
  for (let i = 0; i < 10; i += 1) {
    db.exec(
      `INSERT INTO recovery_codes (id, user_id, code_hash, used_at) VALUES ('rc${i}','u1','${String(i).repeat(64)}', ${i < 2 ? "'2026-11-21T10:00:00.000Z'" : 'NULL'})`,
    );
  }
  db.exec(
    `INSERT INTO recovery_tokens (id, user_id, token_hash, expires_at) VALUES ('rt1','u1','${H('a')}','2099-01-01T00:00:00.000Z')`,
  );
  for (const [i, revoked] of [
    [1, null],
    [2, null],
    [3, '2026-11-25T10:00:00.000Z'],
  ]) {
    db.exec(
      `INSERT INTO sessions (id, user_id, token_hash, expires_at, revoked_at, ip_hash) VALUES ('s${i}','u1','${H(String(i))}','2099-01-01T00:00:00.000Z', ${revoked === null ? 'NULL' : `'${revoked}'`}, '${H('b')}')`,
    );
  }
  db.exec(
    `INSERT INTO auth_challenges (id, type, purpose, challenge, user_id, expires_at) VALUES ('c1','authentication','login','desafio-1',NULL,'2099-01-01T00:00:00.000Z')`,
  );
  db.exec(
    `INSERT INTO auth_challenges (id, type, purpose, challenge, user_id, expires_at, consumed_at) VALUES ('c2','registration','setup','desafio-2','u1','2099-01-01T00:00:00.000Z','2026-11-20T10:01:00.000Z')`,
  );
  ACTIONS_OLD.forEach((action, i) => {
    db.exec(
      `INSERT INTO audit_log (entity_type, entity_id, action, actor_type, actor_id, before_json, after_json, request_id, ip_hash, created_at) VALUES ('entidade','e${i}','${action}','user','u1', ${i % 2 === 0 ? '\'{"a":1}\'' : 'NULL'}, '{"b":${i}}', 'req_${i}', '${H('c')}', '2026-11-2${i % 9}T10:00:00.000Z')`,
    );
  });
  db.exec(
    `INSERT INTO audit_log (entity_type, entity_id, action, actor_type) VALUES ('sistema','s','setup','system')`,
  );
  const area = db.prepare('SELECT id FROM areas LIMIT 1').get().id;
  db.exec(
    `INSERT INTO courses (id, area_id, title, status, source_id) VALUES ('co1','${area}','Curso sintético','active','src_manual')`,
  );
  for (let i = 1; i <= 3; i += 1) {
    db.exec(
      `INSERT INTO study_sessions (id, course_id, topic, started_at, local_date, timezone, duration_minutes, source_id) VALUES ('ss${i}','co1','Tópico ${i}','2026-11-2${i}T12:00:00.000Z','2026-11-2${i}','America/Sao_Paulo',${30 * i},'src_manual')`,
    );
  }
}

const SNAP = {
  users: 'SELECT * FROM users ORDER BY id',
  passkeys: 'SELECT * FROM passkeys ORDER BY id',
  recovery_codes: 'SELECT * FROM recovery_codes ORDER BY id',
  recovery_tokens: 'SELECT * FROM recovery_tokens ORDER BY id',
  sessions:
    'SELECT id,user_id,token_hash,created_at,last_seen_at,expires_at,revoked_at,user_agent_hash,ip_hash FROM sessions ORDER BY id',
  auth_challenges: 'SELECT * FROM auth_challenges ORDER BY id',
  audit_log: 'SELECT * FROM audit_log ORDER BY id',
  courses: 'SELECT * FROM courses ORDER BY id',
  study_sessions: 'SELECT * FROM study_sessions ORDER BY id',
  areas: 'SELECT * FROM areas ORDER BY id',
  sources: 'SELECT * FROM sources ORDER BY id',
  metrics: 'SELECT * FROM metrics ORDER BY id',
};
function snapshot(db) {
  const out = {};
  for (const [t, q] of Object.entries(SNAP)) {
    const rows = db.prepare(q).all();
    out[t] = { count: rows.length, hash: sha(rows) };
  }
  return out;
}
const triggers = (db) =>
  db
    .prepare("SELECT name FROM sqlite_master WHERE type='trigger' ORDER BY name")
    .all()
    .map((r) => r.name);
const tables = (db) =>
  db
    .prepare(
      "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' ORDER BY name",
    )
    .all()
    .map((r) => r.name);

const dirs = [];
try {
  /* ---- Cenário 1: upgrade completo 0003 -> última ------------------------------ */
  const dir = newEnv('upgrade');
  dirs.push(dir);
  const baselineFiles = sqlFiles.filter((f) => BASELINE.includes(f.slice(0, 4)));
  link(dir, baselineFiles);
  let r = wrangler(dir, ['d1', 'migrations', 'apply', 'DB', '--force']);
  check(
    'baseline 0000–0003 aplicado',
    r.status === 0 &&
      !/No migrations to apply/i.test(r.out) &&
      r.out.includes('0003_core_studies.sql'),
  );

  let db = openDb(dir);
  seedSynthetic(db);
  const before = snapshot(db);
  const triggersBefore = triggers(db);
  db.close();

  link(dir, sqlFiles);
  r = wrangler(dir, ['d1', 'migrations', 'apply', 'DB', '--force']);
  check(
    `migrations 0004–${sqlFiles.at(-1).slice(0, 4)} aplicadas`,
    r.status === 0,
    r.status === 0 ? '' : r.out.slice(-400),
  );

  db = openDb(dir);
  const after = snapshot(db);
  for (const t of Object.keys(SNAP)) {
    check(
      `dados preservados: ${t}`,
      before[t].count === after[t].count && before[t].hash === after[t].hash,
      `${before[t].count} → ${after[t].count} linhas`,
    );
  }
  const applied = db.prepare('SELECT count(*) c FROM d1_migrations').get().c;
  check(
    'todas as migrations registradas',
    applied === sqlFiles.length,
    `${applied}/${sqlFiles.length}`,
  );
  const trigAfter = triggers(db);
  const missing = EXPECTED_TRIGGERS.filter((t) => !trigAfter.includes(t));
  check(
    'triggers esperados presentes',
    missing.length === 0,
    missing.length ? `faltam: ${missing.join(',')}` : `${EXPECTED_TRIGGERS.length} esperados`,
  );
  check(
    'triggers anteriores preservados',
    triggersBefore.every((t) => trigAfter.includes(t)),
  );
  check('PRAGMA quick_check', db.prepare('PRAGMA quick_check').all()[0].quick_check === 'ok');
  check(
    'PRAGMA foreign_key_check vazio',
    db.prepare('PRAGMA foreign_key_check').all().length === 0,
  );
  check(
    'tabelas novas criadas',
    [
      'weekly_plans',
      'weekly_plan_items',
      'personal_observations',
      'recovery_code_rotations',
      'finance_budgets',
      'personal_records',
      'habits',
      'habit_rules',
      'habit_logs',
      'period_targets',
      'month_reviews',
      'habit_evidence',
      'connector_grants',
      'connector_tokens',
    ].every((t) => tables(db).includes(t)),
  );
  check(
    'coluna nova sessions.last_reauthenticated_at nula nas sessões antigas',
    db.prepare('SELECT count(*) c FROM sessions WHERE last_reauthenticated_at IS NOT NULL').get()
      .c === 0,
  );

  check(
    'coluna nova sessions.user_agent_summary nula nas sessões antigas',
    db.prepare('SELECT count(*) c FROM sessions WHERE user_agent_summary IS NOT NULL').get().c ===
      0,
  );

  db.exec('PRAGMA foreign_keys=ON');
  const rejects = (sql) => {
    try {
      db.exec(sql);
      return false;
    } catch {
      return true;
    }
  };
  check(
    'audit_log segue append-only (UPDATE bloqueado)',
    rejects("UPDATE audit_log SET entity_id='x' WHERE id=1"),
  );
  check(
    'audit_log segue append-only (DELETE bloqueado)',
    rejects('DELETE FROM audit_log WHERE id=1'),
  );
  check(
    'audit_log segue append-only (REPLACE bloqueado)',
    rejects(
      "INSERT OR REPLACE INTO audit_log (id, entity_type, entity_id, action, actor_type) VALUES (1,'x','y','create','user')",
    ),
  );
  check(
    'novas ações de auditoria aceitas',
    !rejects(
      "INSERT INTO audit_log (entity_type, entity_id, action, actor_type) VALUES ('passkey','p','passkey_rename','user')",
    ),
  );
  check(
    'ação inválida continua rejeitada',
    rejects(
      "INSERT INTO audit_log (entity_type, entity_id, action, actor_type) VALUES ('x','y','acao_inexistente','user')",
    ),
  );
  check(
    'novo propósito de challenge (reauth) aceito',
    !rejects(
      "INSERT INTO auth_challenges (id, type, purpose, challenge, user_id, expires_at) VALUES ('c3','authentication','reauth','d3','u1','2099-01-01T00:00:00.000Z')",
    ),
  );
  db.close();

  r = wrangler(dir, ['d1', 'migrations', 'apply', 'DB', '--force']);
  check(
    'reaplicar é idempotente (nada pendente)',
    r.status === 0 && /No migrations to apply/i.test(r.out),
  );

  /* ---- Cenário 2: falha no meio da 0014 -> rollback do arquivo inteiro --------- */
  const dir2 = newEnv('falha');
  dirs.push(dir2);
  link(
    dir2,
    sqlFiles.filter((f) => f.slice(0, 4) <= '0013'),
  );
  r = wrangler(dir2, ['d1', 'migrations', 'apply', 'DB', '--force']);
  check(
    'cenário falha: esquema 0013 aplicado',
    r.status === 0 && r.out.includes('0013_overrated_nebula.sql'),
  );
  let db2 = openDb(dir2);
  seedSynthetic(db2);
  // Sabotagem controlada: ocupa o nome que a 0014 cria DEPOIS de reconstruir auth_challenges.
  db2.exec('CREATE TABLE `__new_audit_log` (x integer)');
  const before2 = snapshot(db2);
  const tablesBefore2 = tables(db2);
  db2.close();
  link(dir2, sqlFiles);
  r = wrangler(dir2, ['d1', 'migrations', 'apply', 'DB', '--force']);
  check('0014 falha como esperado com colisão forçada', r.status !== 0);
  db2 = openDb(dir2);
  const after2 = snapshot(db2);
  check(
    'rollback: dados idênticos após a falha',
    Object.keys(SNAP).every((t) => before2[t].hash === after2[t].hash),
  );
  check(
    'rollback: 0014 não foi registrada',
    db2.prepare("SELECT count(*) c FROM d1_migrations WHERE name LIKE '0014%'").get().c === 0,
  );
  check(
    'rollback: nenhuma tabela da 0014 sobrou',
    !tables(db2).includes('recovery_code_rotations'),
  );
  check(
    'rollback: auth_challenges e audit_log originais intactos',
    tables(db2).includes('audit_log') &&
      tables(db2).includes('auth_challenges') &&
      JSON.stringify(tables(db2).sort()) === JSON.stringify(tablesBefore2.sort()),
  );
  check(
    'rollback: triggers de auditoria seguem ativos',
    ['audit_log_no_update', 'audit_log_no_delete', 'audit_log_no_replace'].every((t) =>
      triggers(db2).includes(t),
    ),
  );
  db2.close();
} finally {
  const failed = checks.filter((c) => !c.ok);
  const report = {
    executedAt: new Date().toISOString(),
    node: process.version,
    migrations: sqlFiles,
    summary: { total: checks.length, ok: checks.length - failed.length, failed: failed.length },
    checks,
  };
  if (outPath !== null) writeFileSync(outPath, `${JSON.stringify(report, null, 2)}\n`);
  if (!keep) for (const d of dirs) rmSync(d, { recursive: true, force: true });
  console.log(`\nResumo: ${report.summary.ok}/${report.summary.total} verificações OK`);
  process.exitCode = failed.length === 0 ? 0 : 1;
}
