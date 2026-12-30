// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ConnectPage } from '@/features/connector/ConnectPage';
import { ConnectorSection } from '@/features/connector/ConnectorSection';
import { ApiError, authApi, connectorApi } from '@/lib/api';

vi.mock('@simplewebauthn/browser', () => ({
  startAuthentication: vi.fn(async () => ({ id: 'credencial' })),
}));

const query = (over: Record<string, string> = {}) =>
  new URLSearchParams({
    response_type: 'code',
    client_id: 'claude',
    redirect_uri: 'https://claude.ai/api/mcp/auth_callback',
    code_challenge: 'c'.repeat(43),
    code_challenge_method: 'S256',
    state: 's1',
    scope: 'aegis:read aegis:write',
    ...over,
  }).toString();
const open = (search: string) =>
  render(
    <MemoryRouter initialEntries={[`/conectar?${search}`]}>
      <ConnectPage />
    </MemoryRouter>,
  );
const denied = () => new ApiError(403, 'FORBIDDEN', 'Reautenticação recente necessária.');

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('Consentimento do conector', () => {
  it('mostra o destino e o alcance, pede passkey quando a API exige e envia a escolha', async () => {
    const authorize = vi
      .spyOn(connectorApi, 'authorize')
      .mockRejectedValueOnce(denied())
      .mockRejectedValueOnce(new Error('fim'));
    vi.spyOn(authApi, 'reauthOptions').mockResolvedValue({
      challengeId: 'd1',
      options: {},
    } as never);
    const verify = vi.spyOn(authApi, 'reauthVerify').mockResolvedValue({} as never);
    open(query());
    expect(screen.getByText('claude.ai')).toBeTruthy();
    expect(screen.getByText(/ver finanças, saúde/)).toBeTruthy();
    fireEvent.click(screen.getByLabelText(/Permitir registrar/));
    expect(screen.queryByText(/registrar hábitos, estudo/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Autorizar com passkey' }));
    await waitFor(() => expect(authorize).toHaveBeenCalledTimes(2));
    expect(verify).toHaveBeenCalledOnce();
    expect(authorize.mock.lastCall?.[0]).toMatchObject({ allowWrite: false, state: 's1' });
    expect(await screen.findByRole('alert')).toBeTruthy();
  });

  it('pedido incompleto ou sem PKCE não oferece autorizar', () => {
    open(query({ code_challenge_method: 'plain' }));
    expect(screen.getByRole('alert').textContent).toContain('Nada foi autorizado');
    expect(screen.queryByRole('button')).toBeNull();
  });
});

describe('Conector em Configurações', () => {
  it('lista e revoga', async () => {
    const grant = {
      id: 'g1',
      clientName: 'Claude',
      canWrite: true,
      createdAt: '2027-01-02T12:00:00.000Z',
      lastUsedAt: null,
    };
    vi.spyOn(connectorApi, 'status')
      .mockResolvedValueOnce({ enabled: true, url: 'https://a.example/mcp', grants: [grant] })
      .mockResolvedValue({ enabled: true, url: 'https://a.example/mcp', grants: [] });
    const revoke = vi.spyOn(connectorApi, 'revoke').mockResolvedValue({ revoked: true });
    render(<ConnectorSection timezone="UTC" />);
    fireEvent.click(await screen.findByRole('button', { name: /Revogar Claude/ }));
    await waitFor(() => expect(revoke).toHaveBeenCalledWith('g1'));
    await waitFor(() => expect(screen.queryByRole('button', { name: /Revogar/ })).toBeNull());
  });

  it('desligado avisa e não mostra endereço', async () => {
    vi.spyOn(connectorApi, 'status').mockResolvedValue({ enabled: false, url: null, grants: [] });
    render(<ConnectorSection timezone="UTC" />);
    expect(await screen.findByText(/desligado nesta instalação/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Copiar endereço' })).toBeNull();
  });
});
