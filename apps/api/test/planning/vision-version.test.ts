import { beforeEach, describe, expect, it } from 'vitest';
import type { Client } from '../auth/helpers';
import { all } from '../db/helpers';
import { expectError, get, mutate, setupPlanning, success } from './characterization-helpers';

interface Vision {
  id: string;
  version: number;
  statement: string;
  status: string;
}

describe('versão da visão: o If-Match é a versão devolvida pela API', () => {
  let client: Client;

  beforeEach(async () => {
    ({ client } = await setupPlanning());
  });

  const current = () => get<Vision>(client, '/vision');
  const edit = (id: string, statement: string, version: number) =>
    mutate(client, 'PATCH', `/vision/${id}`, { statement }, { version });
  /** Edita como a tela: com o id e a versão que acabou de ler. */
  async function editCurrent(statement: string): Promise<Vision> {
    const vision = await current();
    return success<Vision>(await edit(vision.id, statement, vision.version), 201);
  }

  it('aceita três edições seguidas, uma versão por vez', async () => {
    await success(await mutate(client, 'POST', '/vision', { statement: 'v1' }), 201);
    for (const version of [2, 3, 4]) {
      expect(await editCurrent(`v${version}`)).toMatchObject({ version, status: 'active' });
      expect(await current()).toMatchObject({ version, statement: `v${version}` });
    }
    expect(await all('SELECT version, status FROM life_vision_versions ORDER BY version')).toEqual([
      { version: 1, status: 'superseded' },
      { version: 2, status: 'superseded' },
      { version: 3, status: 'superseded' },
      { version: 4, status: 'active' },
    ]);
  });

  it('recusa versão antiga e visão substituída, sem gravar', async () => {
    const v1 = await success<Vision>(
      await mutate(client, 'POST', '/vision', { statement: 'v1' }),
      201,
    );
    const v2 = await editCurrent('v2');
    const rows = () => all('SELECT * FROM life_vision_versions ORDER BY version');
    const before = await rows();
    // A versão 1 é antiga para a visão atual, mesmo sendo o `version_row` de toda linha.
    await expectError(
      await edit(v2.id, 'antiga', 1),
      409,
      'CONFLICT',
      'Visão foi alterada por outra operação.',
    );
    await expectError(
      await edit(v1.id, 'substituída', v1.version),
      409,
      'CONFLICT',
      'Versão da visão já foi substituída.',
    );
    expect(await rows()).toEqual(before);
  });
});
