// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type {
  HabitDayStateDto,
  HabitMonthItemDto,
  HabitsMonthDto,
  ProgressMonthDto,
  ProgressYearDto,
  TargetDto,
} from '@personal-os/shared';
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
import { ReviewYearPage } from '@/features/habits/ReviewYearPage';
import { HabitsToday } from '@/features/habits/HabitsToday';
import { failure, fakeApi } from './support/fake-api';

const TODAY = '2027-03-18';
const item = (
  state: HabitDayStateDto,
  date = TODAY,
  version: number | null = null,
  auto = false,
) => ({
  id: 'h1',
  name: 'Inglês',
  minimum: '10 minutos',
  day: { date, state, version, auto },
});

function habit(states: Record<number, HabitDayStateDto> = {}): HabitMonthItemDto {
  const days = Array.from({ length: 31 }, (_, i) => ({
    date: `2027-03-${String(i + 1).padStart(2, '0')}`,
    state: states[i + 1] ?? (i + 1 > 18 ? 'upcoming' : 'done'),
    version: i + 1 > 18 ? null : 1,
    auto: false,
  }));
  return {
    id: 'h1',
    name: 'Inglês',
    minimum: '10 minutos',
    weight: 2,
    restDays: [0],
    version: 3,
    endDate: null,
    auto: null,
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

const target = (over: Partial<TargetDto>): TargetDto => ({
  kind: 'training',
  period: '2027-03',
  ref: 'lower',
  label: 'Lower',
  target: 8,
  changedFrom: null,
  version: 1,
  value: 5,
  projected: 8.6,
  status: 'on',
  remaining: 3,
  daysLeft: 14,
  ...over,
});
const progress = (over: Partial<ProgressMonthDto> = {}): ProgressMonthDto => ({
  algorithm: 'progress-v1',
  month: '2027-03',
  today: TODAY,
  targets: [],
  books: { quarter: '2027-T1', finished: 0, partial: 0, target: null, pagesPerWeek: null },
  review: null,
  previousChange: null,
  evidence: [],
  limitations: [],
  ...over,
});

let api: ReturnType<typeof fakeApi>;
beforeEach(() => {
  api = fakeApi({
    'GET /progress/month': (call) => ({ data: progress({ month: call.query.month ?? '' }) }),
    'GET /studies/courses': { data: [{ id: 'c1', title: 'Inglês', status: 'active' }] },
  });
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

it('hábito marcado por outro registro não oferece botão', async () => {
  api.on('GET /habits/today', {
    data: { today: TODAY, habits: [item('done', TODAY, null, true)], pending: [] },
  });
  page(<HabitsToday today={TODAY} />);
  expect(await screen.findByText('Marcado pelo registro de hoje')).toBeTruthy();
  expect(screen.queryByRole('button', { name: /Inglês/ })).toBeNull();
});

describe('Metas do mês', () => {
  beforeEach(() => api.on('GET /habits', { data: month() }));

  it('mostra primeiro o que está em risco, com o que falta e a meta original', async () => {
    api.on('GET /progress/month', {
      data: progress({
        previousChange: 'Falar inglês em semana de prova',
        targets: [
          target({}),
          target({
            kind: 'study',
            ref: '',
            label: 'Estudo',
            target: 2400,
            changedFrom: 3000,
            value: 1200,
            projected: 2066,
            status: 'below',
            remaining: 1200,
          }),
          target({ ref: 'upper', label: 'Upper', remaining: 20, status: 'below', target: 25 }),
        ],
        books: {
          quarter: '2027-T1',
          finished: 6,
          partial: 0.6,
          target: target({ kind: 'books', ref: '', target: 8, value: 6, status: 'near' }),
          pagesPerWeek: 230,
        },
      }),
    });
    page(<HabitsMonthPage timezone="UTC" />);
    const card = (await screen.findByRole('heading', { name: 'Metas do mês' })).parentElement;
    const rows = [...(card?.querySelectorAll('li') ?? [])].map((row) => row.textContent);
    expect(rows[0]).toContain('20 h de 40 h (a meta era 50 h)');
    expect(rows[0]).toContain('1 h 26 min por dia nos 14 dias');
    expect(rows[1]).toContain('não dá mais para fechar');
    expect(rows[2]).toContain('Vai atingir');
    expect(screen.getByText('Falar inglês em semana de prova')).toBeTruthy();
    expect(screen.getByText(/6 concluídos de 8, mais 0,6 em andamento/)).toBeTruthy();
    expect(screen.getByText(/cerca de 230 páginas por semana/)).toBeTruthy();
  });

  it('define meta em horas, altera com a versão e retira', async () => {
    api.on('PUT /progress/targets', { data: { version: 1 } });
    page(<HabitsMonthPage timezone="UTC" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Configurar hábitos e metas' }));
    await screen.findByRole('option', { name: 'Estudo: Inglês' });
    fireEvent.change(screen.getByLabelText('Meta de'), { target: { value: 'study:c1' } });
    fireEvent.change(screen.getByLabelText('Horas no mês'), { target: { value: '10' } });
    api.on('GET /progress/month', { data: progress({ targets: [target({ version: 4 })] }) });
    fireEvent.click(screen.getByRole('button', { name: 'Definir meta' }));
    await waitFor(() => expect(api.calls('PUT /progress/targets')).toHaveLength(1));
    expect(api.calls('PUT /progress/targets')[0]?.body).toEqual({
      kind: 'study',
      period: '2027-03',
      ref: 'c1',
      target: 600,
    });
    fireEvent.change(screen.getByLabelText('Meta de'), { target: { value: 'training:lower' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Retirar meta' }));
    await waitFor(() => expect(api.calls('PUT /progress/targets')).toHaveLength(2));
    const removed = api.calls('PUT /progress/targets')[1];
    expect(removed?.body).toMatchObject({ kind: 'training', ref: 'lower', target: 0 });
    expect(removed?.headers['if-match']).toBe('4');
  });

  it('registra prova de resultado, remove e salva a revisão', async () => {
    const evidence = [
      { id: 'e1', habitId: 'h1', habitName: 'Inglês', date: TODAY, text: 'B2', version: 2 },
    ];
    api.on('GET /progress/month', { data: progress({ evidence }) });
    api.on('POST /progress/evidence', { status: 201, data: { id: 'e2' } });
    api.on('DELETE /progress/evidence/e1', { data: { archived: true } });
    api.on('PUT /progress/reviews/2027-03', { status: 201, data: { version: 1 } });
    page(<HabitsMonthPage timezone="UTC" />);
    fireEvent.change(await screen.findByLabelText('Resultado'), { target: { value: 'Nota 8,5' } });
    fireEvent.click(screen.getByRole('button', { name: 'Registrar resultado' }));
    await waitFor(() =>
      expect(api.calls('POST /progress/evidence')[0]?.body).toEqual({
        habitId: 'h1',
        date: TODAY,
        text: 'Nota 8,5',
      }),
    );
    const remove = screen.getByRole('button', { name: 'Remover: B2' }) as HTMLButtonElement;
    await waitFor(() => expect(remove.disabled).toBe(false));
    fireEvent.click(remove);
    await waitFor(() => expect(api.calls('DELETE /progress/evidence/e1')).toHaveLength(1));
    fireEvent.change(screen.getByLabelText('O que funcionou'), { target: { value: 'Rotina' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar revisão' }));
    expect(await screen.findByText('Revisão salva.')).toBeTruthy();
  });

  it('falha das metas não esconde o tracker', async () => {
    api.on('GET /progress/month', failure(503, 'INTERNAL'));
    page(<HabitsMonthPage timezone="UTC" />);
    expect(await screen.findByText('Metas indisponíveis')).toBeTruthy();
    expect(await screen.findByText('Tracker diário')).toBeTruthy();
  });

  it('liga o hábito a uma matéria', async () => {
    api.on('PATCH /habits/h1', { data: { id: 'h1', version: 4 } });
    page(<HabitsMonthPage timezone="UTC" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Configurar hábitos e metas' }));
    fireEvent.click(screen.getByRole('button', { name: 'Editar Inglês' }));
    const form = within(screen.getByRole('form', { name: 'Editar Inglês' }));
    fireEvent.change(form.getByLabelText('Marcar sozinho com'), { target: { value: 'study' } });
    await form.findByRole('option', { name: 'Inglês' });
    fireEvent.change(form.getByLabelText('Matéria'), { target: { value: 'c1' } });
    fireEvent.change(form.getByLabelText('Minutos no dia'), { target: { value: '10' } });
    fireEvent.click(form.getByRole('button', { name: 'Salvar' }));
    await waitFor(() =>
      expect(api.calls('PATCH /habits/h1')[0]?.body).toMatchObject({
        auto: { kind: 'study', ref: 'c1', minutes: 10 },
      }),
    );
  });
});

describe('Revisão do ano', () => {
  const year = (over: Partial<ProgressYearDto> = {}): ProgressYearDto => ({
    algorithm: 'progress-v1',
    year: '2027',
    today: TODAY,
    months: Array.from({ length: 12 }, (_, i) => ({
      month: `2027-${String(i + 1).padStart(2, '0')}`,
      score: i < 3 ? 9 - i / 2 : null,
      final: i < 2,
    })),
    habits: [{ id: 'h1', name: 'Inglês', done: 60, due: 75, minutes: 1440, evidence: null }],
    books: {
      finished: [4, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0],
      partial: 0.6,
      quarters: [1, 2, 3, 4].map((n) => ({ quarter: `2027-T${n}`, target: 0, version: null })),
      previousYear: 24,
      projected: 28.9,
    },
    limitations: ['Limite.'],
    ...over,
  });

  it('mostra esforço sem prova, notas abertas e projeção', async () => {
    api.on('GET /progress/year', { data: year() });
    page(<ReviewYearPage timezone="UTC" />);
    expect(await screen.findByText('60 de 75 dias (80%), 24 h')).toBeTruthy();
    expect(screen.getByText('Nenhuma prova registrada')).toBeTruthy();
    expect(screen.getByText('8,0*')).toBeTruthy();
    expect(screen.getByText(/cerca de 29\. No ano anterior foram 24/)).toBeTruthy();
    expect(screen.getByRole('img', { name: 'Livros concluídos em 2027: 6.' })).toBeTruthy();
  });

  it('divide a meta do ano e grava só o que mudou', async () => {
    api.on('GET /progress/year', { data: year() });
    api.on('PUT /progress/targets', { data: { version: 1 } });
    page(<ReviewYearPage timezone="UTC" />);
    fireEvent.change(await screen.findByLabelText('Meta do ano'), { target: { value: '30' } });
    fireEvent.click(screen.getByRole('button', { name: 'Dividir por trimestre' }));
    fireEvent.click(screen.getByRole('button', { name: 'Salvar cotas' }));
    await waitFor(() => expect(api.calls('PUT /progress/targets')).toHaveLength(4));
    const sent = api.calls('PUT /progress/targets').map((call) => call.body as { target: number });
    expect(sent.map((body) => body.target)).toEqual([8, 7, 7, 8]);
  });

  it('ano passado não oferece plano', async () => {
    api.on('GET /progress/year', (call) => ({ data: year({ year: call.query.year ?? '' }) }));
    page(<ReviewYearPage timezone="UTC" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Ano anterior' }));
    expect(await screen.findByRole('heading', { name: '2026' })).toBeTruthy();
    await screen.findByText('Livros no ano');
    expect(screen.queryByText('Plano de livros')).toBeNull();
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
      auto: null,
      startDate: '2027-04-01',
    });
  });

  it('edita com a versão e só encerra depois de confirmar', async () => {
    api.on('GET /habits', { data: month({ projected: null }) });
    api.on('PATCH /habits/h1', { data: { id: 'h1', version: 4 } });
    page(<HabitsMonthPage timezone="UTC" />);
    expect(await screen.findByText('Nota até agora')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Configurar hábitos e metas' }));
    fireEvent.click(screen.getByRole('button', { name: 'Editar Inglês' }));
    fireEvent.click(screen.getByRole('button', { name: 'Encerrar hábito' }));
    expect(api.calls('PATCH /habits/h1')).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar encerramento' }));
    await waitFor(() => expect(api.calls('PATCH /habits/h1')).toHaveLength(1));
    expect(api.calls('PATCH /habits/h1')[0]).toMatchObject({ body: { archive: true } });
    expect(api.calls('PATCH /habits/h1')[0]?.headers['if-match']).toBe('3');
  });
});
