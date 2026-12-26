import { beforeEach, describe, expect, it } from 'vitest';
import { VirtualAuthenticator } from '../spike/virtual-authenticator';
import {
  addPasskey,
  auditRows,
  bodyOf,
  loginWith,
  newClient,
  ORIGIN,
  performSetup,
  resetAuthDatabase,
  RP_ID,
} from './helpers';

describe('remoção de passkey', () => {
  beforeEach(resetAuthDatabase);

  it('encerra as outras sessões, que podem ter sido abertas com ela, e mantém a atual', async () => {
    const setup = await performSetup();
    const lost = await VirtualAuthenticator.create({ rpId: RP_ID, origin: ORIGIN });
    const added = await bodyOf<{ data: { id: string } }>(
      await addPasskey(setup.client, lost, 'Aparelho perdido'),
    );
    const lostDevice = await newClient();
    expect((await loginWith(lostDevice, lost)).status).toBe(200);
    expect((await lostDevice.request('/auth/me')).status).toBe(200);

    const removed = await setup.client.request(`/auth/passkeys/${added.data.id}`, {
      method: 'DELETE',
    });
    expect(removed.status).toBe(200);
    expect((await lostDevice.request('/auth/me')).status).toBe(401);
    expect((await setup.client.request('/auth/me')).status).toBe(200);

    const audit = (await auditRows()).filter((row) => row.action === 'passkey_remove');
    expect(audit).toHaveLength(1);
    expect(JSON.stringify(audit)).toContain('othersRevoked');
  });
});
