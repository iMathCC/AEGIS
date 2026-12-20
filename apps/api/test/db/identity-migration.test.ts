import { beforeEach, describe, expect, it } from 'vitest';
import {
  all,
  applyD55AuthRecoverySchema,
  applyIdentityMigration,
  first,
  indexNames,
  resetDatabase,
  run,
  tableNames,
  USER_ID,
} from './helpers';

const NEW_TABLES = [
  'auth_identities',
  'email_login_challenges',
  'login_tickets',
  'mobile_auth_requests',
  'oauth_transactions',
  'trusted_devices',
];

describe('migração 0015 — identidade Google, aprovação móvel e dispositivos', () => {
  beforeEach(async () => {
    await resetDatabase();
  });

  it('instala as seis tabelas aditivas com índices e restrições', async () => {
    await applyD55AuthRecoverySchema();
    await applyIdentityMigration();

    const tables = await tableNames();
    for (const table of NEW_TABLES) {
      expect(tables).toContain(table);
    }

    expect(await indexNames('auth_identities')).toEqual(
      expect.arrayContaining([
        'idx_auth_identities_provider_subject',
        'idx_auth_identities_user_provider',
        'idx_auth_identities_user',
      ]),
    );
    expect(await indexNames('email_login_challenges')).toEqual(
      expect.arrayContaining([
        'idx_email_login_challenges_user',
        'idx_email_login_challenges_expiry',
      ]),
    );
    expect(await indexNames('login_tickets')).toEqual(
      expect.arrayContaining([
        'idx_login_tickets_hash',
        'idx_login_tickets_user',
        'idx_login_tickets_expiry',
      ]),
    );
    expect(await indexNames('mobile_auth_requests')).toEqual(
      expect.arrayContaining([
        'idx_mobile_auth_requests_user_status',
        'idx_mobile_auth_requests_expiry',
      ]),
    );
    expect(await indexNames('oauth_transactions')).toEqual(
      expect.arrayContaining([
        'idx_oauth_transactions_state',
        'idx_oauth_transactions_expiry',
        'idx_oauth_transactions_link_user',
      ]),
    );
    expect(await indexNames('trusted_devices')).toEqual(
      expect.arrayContaining([
        'idx_trusted_devices_user_hash',
        'idx_trusted_devices_user',
        'idx_trusted_devices_hash',
      ]),
    );

    await run(
      `INSERT INTO audit_log (entity_type, entity_id, action, actor_type)
       VALUES ('migration_probe', 'probe-1', 'create', 'system')`,
    );

    // Constraints de formato e coerência temporal.
    await expect(
      run(
        `INSERT INTO auth_identities (id, user_id, provider, subject, email, email_verified)
         VALUES ('id-bad-provider', ?, 'github', 'sub-1', 'owner@example.com', 1)`,
        USER_ID,
      ),
    ).rejects.toThrow(/CHECK constraint failed/);
    await expect(
      run(
        `INSERT INTO auth_identities (id, user_id, provider, subject, email, email_verified)
         VALUES ('id-bad-verified', ?, 'google', 'sub-1', 'owner@example.com', 2)`,
        USER_ID,
      ),
    ).rejects.toThrow(/CHECK constraint failed/);
    await expect(
      run(
        `INSERT INTO email_login_challenges (id, user_id, email, code_hash, expires_at)
         VALUES ('email-bad-hash', ?, 'owner@example.com', 'curto', '2999-01-01T00:00:00.000Z')`,
        USER_ID,
      ),
    ).rejects.toThrow(/CHECK constraint failed/);
    await expect(
      run(
        `INSERT INTO oauth_transactions
          (id, provider, state_hash, nonce, verifier_sealed, mode, device_type, redirect_uri, expires_at)
         VALUES
          ('oauth-bad-time', 'google', '${'a'.repeat(64)}', 'n', 'v', 'login', 'desktop',
           'https://personal-os.test/callback', '2000-01-01T00:00:00.000Z')`,
      ),
    ).rejects.toThrow(/CHECK constraint failed/);
    await expect(
      run(
        `INSERT INTO mobile_auth_requests
          (id, user_id, secret_hash, user_code, requesting_device_hash, expires_at)
         VALUES ('mobile-bad-code', ?, '${'b'.repeat(64)}', '123', '${'c'.repeat(64)}',
           '2999-01-01T00:00:00.000Z')`,
        USER_ID,
      ),
    ).rejects.toThrow(/CHECK constraint failed/);
  });

  it('preserva conta, passkey, recovery codes, sessões, fuso, configurações e auditoria no upgrade de 0014', async () => {
    await applyD55AuthRecoverySchema();

    await run(
      `INSERT INTO users
        (id, display_name, email, timezone, locale, currency, week_start, setup_completed_at)
       VALUES (?, 'Proprietário', 'owner@example.com', 'America/Sao_Paulo', 'pt-BR', 'BRL', 1,
         '2026-01-10T12:00:00.000Z')`,
      USER_ID,
    );
    await run(
      `INSERT INTO passkeys (id, user_id, public_key, counter, name, last_used_at)
       VALUES ('pk-1', ?, 'cHVibGljLWtleQ', 7, 'Passkey principal', '2026-06-01T10:00:00.000Z')`,
      USER_ID,
    );
    await run(
      `INSERT INTO recovery_codes (id, user_id, code_hash, used_at)
       VALUES ('rc-1', ?, '${'d'.repeat(64)}', NULL)`,
      USER_ID,
    );
    await run(
      `INSERT INTO recovery_codes (id, user_id, code_hash, used_at)
       VALUES ('rc-used', ?, '${'e'.repeat(64)}', '2026-05-01T10:00:00.000Z')`,
      USER_ID,
    );
    await run(
      `INSERT INTO sessions (id, user_id, token_hash, created_at, last_seen_at, expires_at)
       VALUES ('sess-1', ?, '${'f'.repeat(64)}', '2026-06-01T10:00:00.000Z',
         '2026-06-01T11:00:00.000Z', '2026-12-01T10:00:00.000Z')`,
      USER_ID,
    );
    await run(
      `INSERT INTO app_settings (key, value_json, updated_at)
       VALUES ('ui.theme', '"dark"', '2026-06-01T10:00:00.000Z')`,
    );
    await run(
      `INSERT INTO audit_log (entity_type, entity_id, action, actor_type)
       VALUES ('upgrade_probe', 'probe-1', 'create', 'system')`,
    );

    const snapshot = async () => ({
      users: await all(
        'SELECT id, display_name, email, timezone, locale, currency, week_start, setup_completed_at FROM users',
      ),
      passkeys: await all(
        'SELECT id, user_id, public_key, counter, name, last_used_at FROM passkeys',
      ),
      recoveryCodes: await all(
        'SELECT id, user_id, code_hash, used_at FROM recovery_codes ORDER BY id',
      ),
      sessions: await all(
        'SELECT id, user_id, token_hash, created_at, last_seen_at, expires_at FROM sessions',
      ),
      settings: await all('SELECT key, value_json, updated_at FROM app_settings'),
      audit: await all('SELECT entity_type, entity_id, action FROM audit_log'),
    });

    const before = await snapshot();
    await applyIdentityMigration();
    const after = await snapshot();

    expect(after).toEqual(before);

    // A conta existente pode ser vinculada ao Google sem recriação.
    await run(
      `INSERT INTO auth_identities (id, user_id, provider, subject, email, email_verified)
       VALUES ('id-1', ?, 'google', 'google-sub-1', 'owner@example.com', 1)`,
      USER_ID,
    );
    expect(
      await first<{ user_id: string; email: string }>(
        'SELECT user_id, email FROM auth_identities WHERE id = ?',
        'id-1',
      ),
    ).toEqual({ user_id: USER_ID, email: 'owner@example.com' });

    // Unicidade por (provider, subject) e (user, provider).
    await expect(
      run(
        `INSERT INTO auth_identities (id, user_id, provider, subject, email, email_verified)
         VALUES ('id-2', ?, 'google', 'google-sub-1', 'outro@example.com', 1)`,
        USER_ID,
      ),
    ).rejects.toThrow(/UNIQUE constraint failed/);
  });
});
