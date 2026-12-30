// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { HabitDayStateDto, HabitMonthItemDto, HabitsMonthDto } from '@personal-os/shared';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  dayLabel,
  describeHabitMonth,
  formatScore,
  monthLabel,
  shiftMonth,
} from '@/features/habits/format';
import { HabitsMonthPage } from '@/features/habits/HabitsMonthPage';
import { HabitsToday } from '@/features/habits/HabitsToday';
import { failure, fakeApi } from './support/fake-api';

const TODAY = '2027-03-18';
const item = (state: HabitDayStateDto, date = TODAY, version: number | null = null) => ({
  id: 'h1',
  name: 'Inglês',
  minimum: '10 minutos',
  day: { date, state, version },
});

function habit(states: Record<number, HabitDayStateDto> = {}): HabitMonthItemDto {
  const days = Array.from({ length: 31 }, (_, i) => ({
    date: `2027-03-${String(i + 1).padStart(2, '0')}`,
    state: states[i + 1] ?? (i + 1 > 18 ? 'upcoming' : 'done'),
    version: i + 1 > 18 ? null : 1,
  }));
  return {
    id: 'h1',
    name: 'Inglês',
    minimum: '10 minutos',
    weight: 2,
    restDays: [0],
    version: 3,
    endDate: null,
    done: 14,
    missed: 2,
    score: 8.8,
    days,
  };
}
const month = (over: Partial<HabitsMonthDto> = {}): HabitsMonthDto => ({
  algorithm: 'habit-month-v1',
  month: '2027-03',
  today: TODAY,
  open: true,
  score: 8.4,
  best: 9.1,
  projected: { low: 8.2, high: 8.7 },
  excusedUsed: 1,
  excusedLimit: 2,
  habits: [habit({ 7: 'rest', 13: 'missed', 17: 'pending' })],
  limitations: ['Explicação.'],
  ...over,
});

let api: ReturnType<typeof fakeApi>;
beforeEach(() => {
  api = fakeApi({});
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(`${TODAY}T12:00:00Z`) });
});
afterEach(() => {
  cleanup();
  expect(api.unexpected).toEqual([]);
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const page = (node: React.ReactNode) => render(<MemoryRouter>{node}</MemoryRouter>);

describe('formatos', () => {
  it('escreve nota, mês e dia em português', () => {
    expect(formatScore(8)).toBe('8,0');
    expect(formatScore(null)).toBe('—');
    expect(monthLabel('2027-03')).toBe('Março de 2027');
    expect(dayLabel('2027-03-17')).toBe('quarta-feira, 17 de março');
    expect(shiftMonth('2027-01', -1)).toBe('2026-12');
    expect(shiftMonth('2026-12', 1)).toBe('2027-01');
  });

  it('descreve a grade para leitor de tela', () => {
    expect(describeHabitMonth(habit({ 7: 'rest', 13: 'missed', 17: 'pending' }))).toBe(
      'Inglês: 15 feitos; 1 faltas (dias 13); 1 pendentes (dias 17); 1 folgas.',
    );
  });
});

describe('Mínimos do dia', () => {
  it('marca, desfaz com a versão e responde o pendente', async () => {
    api.on('GET /habits/today', {
      data: { today: TODAY, habits: [item('open')], pending: [item('pending', '2027-03-17')] },
    });
    api.on('PUT /habits/h1/logs/2027-03-18', { data: { version: 1 } });
    api.on('PUT /habits/h1/logs/2027-03-17', { data: { version: 1 } });
    page(<HabitsToday today={TODAY} />);
    const button = await screen.findByRole('button', { name: 'Marcar Inglês' });
    expect(screen.getByText('0 de 1')).toBeTruthy();

    api.on('GET /habits/today', {
      data: {
        today: TODAY,
        habits: [item('done', TODAY, 1)],
        pending: [item('pending', '2027-03-17')],
      },
    });
    fireEvent.click(button);
    await screen.findByText('1 de 1');
    const [first] = api.calls('PUT /habits/h1/logs/2027-03-18');
    expect(first?.body).toEqual({ state: 'done' });
    expect(first?.headers['if-match']).toBeUndefined();

    fireEvent.click(screen.getByRole('button', { name: 'Feito: Inglês. Desfazer' }));
    await waitFor(() => expect(api.calls('PUT /habits/h1/logs/2027-03-18')).toHaveLength(2));
    const second = api.calls('PUT /habits/h1/logs/2027-03-18')[1];
    expect(second?.body).toEqual({ state: 'cleared' });
    expect(second?.headers['if-match']).toBe('1');

    const missed = screen.getByRole('button', {
      name: 'Inglês, quarta-feira, 17 de março: Faltei',
    });
    await waitFor(() => expect((missed as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(missed);
    await waitFor(() =>
      expect(api.calls('PUT /habits/h1/logs/2027-03-17')[0]?.body).toEqual({ state: 'missed' }),
    );
  });

  it('mostra o caminho quando não há hábito e a falha com nova tentativa', async () => {
    api.on('GET /habits/today', failure(503, 'INTERNAL'));
    page(<HabitsToday today={TODAY} />);
    expect((await screen.findByRole('alert')).textContent).toContain('Hábitos indisponíveis');
    api.on('GET /habits/today', { data: { today: TODAY, habits: [], pending: [] } });
    fireEvent.click(screen.getByRole('button', { name: 'Tentar novamente' }));
    expect(await screen.findByText(/Nenhum hábito vale para hoje/)).toBeTruthy();
  });

  it('em conflito, avisa e recarrega o estado atual', async () => {
    api.on('GET /habits/today', { data: { today: TODAY, habits: [item('open')], pending: [] } });
    api.on('PUT /habits/h1/logs/2027-03-18', failure(409, 'CONFLICT', 'O dia mudou.'));
    page(<HabitsToday today={TODAY} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Marcar Inglês' }));
    expect((await screen.findByRole('alert')).textContent).toBe('O dia mudou.');
    await waitFor(() => expect(api.calls('GET /habits/today')).toHaveLength(2));
  });
});

describe('Revisão do mês', () => {
  it('mostra faixa, teto, grade descrita e corrige um dia', async () => {
    api.on('GET /habits', { data: month() });
    api.on('PUT /habits/h1/logs/2027-03-13', { data: { version: 2 } });
    page(<HabitsMonthPage timezone="UTC" />);
    expect(await screen.findByText('8,2 e 8,7')).toBeTruthy();
    expect(screen.getByText(/pode chegar a 9,1/)).toBeTruthy();
    expect(screen.getByRole('img', { name: /1 faltas \(dias 13\)/ })).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Dia'), { target: { value: '2027-03-13' } });
    expect(screen.getByText('Situação: Falta.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Fiz' }));
    await waitFor(() => expect(api.calls('PUT /habits/h1/logs/2027-03-13')).toHaveLength(1));
    expect(api.calls('PUT /habits/h1/logs/2027-03-13')[0]?.headers['if-match']).toBe('1');
  });

  it('mês fechado mostra a nota definitiva, sem correção nem configuração', async () => {
    const closed = month({ month: '2027-02', open: false, score: 8.6, projected: null });
    api.on('GET /habits', (call) => ({ data: call.query.month === '2027-02' ? closed : month() }));
    page(<HabitsMonthPage timezone="UTC" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Mês anterior' }));
    expect(await screen.findByText('Mês encerrado: a nota é definitiva.')).toBeTruthy();
    expect(screen.getByText('8,6')).toBeTruthy();
    expect(screen.queryByText('Responder ou corrigir um dia')).toBeNull();
    expect(screen.queryByText('Seus hábitos')).toBeNull();
  });

  it('cria hábito com início futuro e vai para o mês em que ele começa', async () => {
    const empty = { habits: [], score: null, best: null, projected: null };
    api.on('GET /habits', (call) => ({ data: month({ ...empty, month: call.query.month ?? '' }) }));
    api.on('POST /habits', { status: 201, data: { id: 'h2', version: 1 } });
    page(<HabitsMonthPage timezone="UTC" />);
    fireEvent.change(await screen.findByLabelText('Nome'), { target: { value: 'Leitura' } });
    fireEvent.change(screen.getByLabelText('Peso na nota'), { target: { value: '2' } });
    fireEvent.click(screen.getByLabelText('Dom'));
    fireEvent.change(screen.getByLabelText(/Começa em/), { target: { value: '2027-04-01' } });
    fireEvent.click(screen.getByRole('button', { name: 'Adicionar hábito' }));
    expect(await screen.findByRole('heading', { name: 'Abril de 2027' })).toBeTruthy();
    expect(api.calls('POST /habits')[0]?.body).toEqual({
      name: 'Leitura',
      minimum: '',
      weight: 2,
      restDays: [0],
      startDate: '2027-04-01',
    });
  });

  it('edita com a versão e só encerra depois de confirmar', async () => {
    api.on('GET /habits', { data: month({ projected: null }) });
    api.on('PATCH /habits/h1', { data: { id: 'h1', version: 4 } });
    page(<HabitsMonthPage timezone="UTC" />);
    expect(await screen.findByText('Nota até agora')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Editar Inglês' }));
    fireEvent.click(screen.getByRole('button', { name: 'Encerrar hábito' }));
    expect(api.calls('PATCH /habits/h1')).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar encerramento' }));
    await waitFor(() => expect(api.calls('PATCH /habits/h1')).toHaveLength(1));
    expect(api.calls('PATCH /habits/h1')[0]).toMatchObject({ body: { archive: true } });
    expect(api.calls('PATCH /habits/h1')[0]?.headers['if-match']).toBe('3');
  });
});
