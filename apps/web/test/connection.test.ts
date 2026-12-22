import { describe, expect, it } from 'vitest';
import { connectionHint, OFFICIAL_HOST } from '@/lib/connection';

describe('dica de conexão na falha de inicialização', () => {
  it('sem internet, orienta a verificar a conexão', () => {
    expect(connectionHint({ online: false, host: OFFICIAL_HOST })).toMatch(/Sem conexão/);
  });

  it('em endereço não oficial, aponta o endereço oficial e diz que não depende do computador', () => {
    const hint = connectionHint({ online: true, host: '192-168-1-72.nip.io:8790' });
    expect(hint).toContain('192-168-1-72.nip.io:8790');
    expect(hint).toContain(`https://${OFFICIAL_HOST}`);
    expect(hint).toMatch(/não depende do seu computador/);
  });

  it('no endereço oficial com internet, indica servidor sem resposta', () => {
    expect(connectionHint({ online: true, host: OFFICIAL_HOST })).toMatch(/servidor não respondeu/);
  });
});
