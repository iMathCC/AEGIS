import {
  conflict,
  DomainError,
  localDateFor,
  notFound,
  quarterOf,
  validationError,
} from '@personal-os/domain';
import {
  createHabitRequestSchema,
  createTaskBodySchema,
  updateHabitRequestSchema,
  type ConnectorScope,
  type HabitAuto,
  type HabitMonthItemDto,
  type HabitsMonthDto,
  type ReadingMaterialDto,
} from '@personal-os/shared';
import { z } from 'zod';
import type { MutatingRequest } from '../../lib/route-helpers';
import { sha256Hex } from '../auth/security';
import {
  createHabit,
  getHabitsMonth,
  getHabitsToday,
  saveHabitLog,
  updateHabit,
} from '../habits/service';
import { correctRecord, createRecord, listRecords, readingPagesFor } from '../life/service';
import { todayFor, type DeclaredContext } from '../operations/declared';
import type { IdempotentResult } from '../operations/idempotency';
import { getProgressMonth } from '../progress/read';
import { createEvidence } from '../progress/write';
import { createCourse, createStudySession, listAllCourses, updateCourse } from '../studies/service';
import { createTask, listTasks } from '../tasks/service';

interface ToolRun {
  readonly ctx: DeclaredContext;
  readonly today: string;
  /**
   * Chave derivada da ferramenta, dos argumentos e do dia: o cliente que repete a chamada recebe o
   * resultado original em vez de gravar em dobro.
   */
  request(part: string, extra?: string): Promise<MutatingRequest>;
}

export interface Tool {
  readonly name: string;
  readonly title: string;
  readonly description: string;
  readonly scope: ConnectorScope;
  readonly input: z.ZodObject;
  run(run: ToolRun, args: never): Promise<object>;
}

function defineTool<S extends z.ZodObject>(tool: {
  name: string;
  title: string;
  description: string;
  scope: ConnectorScope;
  input: S;
  run(run: ToolRun, args: z.infer<S>): Promise<object>;
}): Tool {
  return tool as unknown as Tool;
}

const date = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .optional()
  .describe('Dia no formato AAAA-MM-DD. Omita para hoje.');
const repeat = z
  .number()
  .int()
  .min(1)
  .max(20)
  .optional()
  .describe(
    'Use 2, 3… só quando a pessoa confirmar que fez de novo algo idêntico no mesmo dia. Sem isso, a repetição é ignorada.',
  );
const minutes = z.number().int().min(1).max(1440);

const normalize = (text: string) =>
  text.normalize('NFD').replace(/\p{M}/gu, '').trim().toLowerCase();

/** Acha pelo nome exato, sem acento nem maiúscula. Na dúvida, devolve as opções e não grava. */
function pick<T>(
  items: readonly T[],
  nameOf: (item: T) => string,
  wanted: string,
  what: string,
): T {
  const found = items.filter((item) => normalize(nameOf(item)) === normalize(wanted));
  if (found.length === 1 && found[0] !== undefined) return found[0];
  const options = items.map(nameOf).slice(0, 30).join('; ');
  throw notFound(
    `${what} "${wanted}" ${found.length === 0 ? 'não encontrado' : 'é ambíguo'}. Opções: ${options || 'nenhuma'}.`,
  );
}

function dayOrToday(run: ToolRun, value: string | undefined): string {
  if (value === undefined) return run.today;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) {
    throw validationError('Data inválida.');
  }
  if (value > run.today) throw validationError('A data não pode ser futura.');
  return value;
}

/** Instante de uma sessão: agora, se for de hoje; meio-dia UTC, se for de outro dia. */
function instantOf(run: ToolRun, day: string): string {
  if (day === run.today) return run.ctx.now;
  const noon = `${day}T12:00:00.000Z`;
  return localDateFor(Date.parse(noon), run.ctx.timezone) === day ? noon : `${day}T00:00:00.000Z`;
}

const saved = (result: IdempotentResult, summary: string) => ({
  gravado: !result.replayed,
  resumo: result.replayed ? `Já estava registrado, nada foi repetido: ${summary}` : summary,
});

async function habitDay(run: ToolRun, name: string, day: string) {
  const month: HabitsMonthDto = await getHabitsMonth(run.ctx, day.slice(0, 7));
  const habit = pick(month.habits, (item) => item.name, name, 'Hábito');
  const entry = habit.days.find((item) => item.date === day);
  if (entry === undefined || entry.state === 'inactive') {
    throw validationError('O hábito não vale nesse dia.');
  }
  return { habit, entry };
}

/** Todos os livros da estante, inclusive os concluídos. */
async function shelf(run: ToolRun): Promise<ReadingMaterialDto[]> {
  const page = await listRecords(run.ctx, 'reading_materials', {
    // Materiais não têm data; o período é exigido pelo contrato e ignorado pela consulta.
    from: run.today,
    to: run.today,
    limit: 200,
  });
  return page.items as ReadingMaterialDto[];
}

async function readableBooks(run: ToolRun): Promise<ReadingMaterialDto[]> {
  return (await shelf(run)).filter((item) => item.status !== 'finished');
}

/** Nome repetido, sem acento nem maiúscula, ignorando o próprio item numa edição. */
function assertNew<T extends { id: string }>(
  items: readonly T[],
  nameOf: (item: T) => string,
  wanted: string,
  what: string,
  ownId?: string,
): void {
  const twin = items.find(
    (item) => item.id !== ownId && normalize(nameOf(item)) === normalize(wanted),
  );
  if (twin !== undefined) throw conflict(`Já existe ${what} com esse nome: "${nameOf(twin)}".`);
}

const idOf = (result: IdempotentResult) =>
  (JSON.parse(result.bodyJson) as { data: { id: string } }).data.id;

/** Hábitos que ainda valem, do mês corrente: só eles podem ser editados ou vinculados. */
async function activeHabits(run: ToolRun): Promise<HabitMonthItemDto[]> {
  const month = await getHabitsMonth(run.ctx, run.today.slice(0, 7));
  return month.habits.filter((habit) => habit.endDate === null);
}

/** Minutos para a marcação automática: o informado, o que o hábito já usava ou 20. */
const DEFAULT_AUTO_MINUTES = 20;

async function linkHabit(
  run: ToolRun,
  habit: HabitMonthItemDto,
  courseId: string,
  wantedMinutes: number | undefined,
): Promise<{ wrote: boolean; text: string }> {
  const minutes =
    wantedMinutes ?? (habit.auto?.kind === 'study' ? habit.auto.minutes : DEFAULT_AUTO_MINUTES);
  const auto: HabitAuto = { kind: 'study', ref: courseId, minutes };
  const text = `hábito ${habit.name} marcado com ${minutes} min desta matéria`;
  if (JSON.stringify(habit.auto) === JSON.stringify(auto)) return { wrote: false, text };
  const result = await updateHabit(
    run.ctx,
    await run.request('vinculo', `${habit.id}:${habit.version}`),
    habit.id,
    { auto },
    habit.version,
  );
  return { wrote: !result.replayed, text };
}

const WEEKDAYS = ['domingo', 'segunda', 'terca', 'quarta', 'quinta', 'sexta', 'sabado'] as const;
const restDays = z
  .array(z.enum(WEEKDAYS))
  .max(6)
  .optional()
  .describe('Dias fixos de folga na semana, sem acento (ex.: ["sabado", "domingo"]).');
const weight = z
  .number()
  .int()
  .min(1)
  .max(5)
  .optional()
  .describe('Peso na nota do mês, de 1 a 5. Padrão 1.');
const toRestDays = (days: ReadonlyArray<(typeof WEEKDAYS)[number]> | undefined) =>
  days?.map((day) => WEEKDAYS.indexOf(day));

const courseName = z.string().trim().min(1).max(60);
const bookTitle = z.string().trim().min(1).max(300);
const pages = z.number().int().min(0).max(20_000);
const autoMinutes = minutes
  .optional()
  .describe('Minutos no dia que marcam o hábito. Omita para manter o que ele usa (ou 20).');
/** Regras do contrato da API (ex.: dias repetidos) voltam como texto, não como erro interno. */
function parsed<S extends z.ZodType>(schema: S, input: unknown): z.infer<S> {
  const result = schema.safeParse(input);
  if (!result.success) {
    throw validationError(result.error.issues.map((issue) => issue.message).join('; '));
  }
  return result.data;
}

interface BookEdit {
  readonly novo_titulo?: string | undefined;
  readonly autor?: string | undefined;
  readonly total_paginas?: number | undefined;
  readonly pagina_atual?: number | undefined;
  readonly concluido?: boolean | undefined;
}

/** Colunas que mudam de fato; o que já está igual não gera correção. */
function bookChanges(
  book: ReadingMaterialDto,
  edit: BookEdit,
  today: string,
  done: number,
): Record<string, unknown> {
  const changes: Record<string, unknown> = {};
  if (edit.novo_titulo !== undefined && edit.novo_titulo !== book.title) {
    changes['title'] = edit.novo_titulo;
  }
  if (edit.autor !== undefined && edit.autor !== book.author) changes['author'] = edit.autor;
  if (edit.total_paginas !== undefined && edit.total_paginas !== book.totalPages) {
    changes['totalPages'] = edit.total_paginas;
  }
  const finished = book.status === 'finished';
  if (edit.concluido === true && !finished) {
    Object.assign(changes, { status: 'finished', finishedOn: today });
  } else if (edit.concluido === false && finished) {
    Object.assign(changes, { status: 'reading', finishedOn: null });
  } else if (book.status === 'planned' && (edit.pagina_atual ?? 0) > done) {
    changes['status'] = 'reading';
  }
  return changes;
}

const CONFIRM = 'Confirme com a pessoa antes de gravar.';
const ADJUSTMENT_NOTE = 'Ajuste de página atual (conector).';

/** Página atual vira uma sessão com a diferença: o progresso da estante é a soma das sessões. */
async function adjustPages(
  run: ToolRun,
  bookId: string,
  done: number,
  wanted: number,
): Promise<boolean> {
  if (wanted === done) return false;
  const result = await createRecord(
    run.ctx,
    await run.request('ajuste', `${bookId}:${done}`),
    'reading_sessions',
    { materialId: bookId, date: run.today, pagesRead: wanted - done, note: ADJUSTMENT_NOTE },
  );
  return !result.replayed;
}

const HABIT_STATE = {
  feito: 'done',
  falta: 'missed',
  folga: 'excused',
  limpar: 'cleared',
} as const;

export const TOOLS: readonly Tool[] = [
  defineTool({
    name: 'consultar_dia',
    title: 'Consultar o dia',
    description:
      'Mostra os hábitos de hoje, os dias pendentes de resposta e as tarefas abertas com prazo até hoje. Use antes de registrar, para saber os nomes exatos.',
    scope: 'aegis:read',
    input: z.object({}).strict(),
    async run({ ctx, today }) {
      const [habits, tasks] = await Promise.all([
        getHabitsToday(ctx),
        listTasks(ctx, { limit: 200, dueBefore: today }),
      ]);
      return {
        hoje: today,
        habitos: habits.habits.map(({ name, minimum, day }) => ({
          nome: name,
          minimo: minimum,
          situacao: day.state,
          automatico: day.auto,
        })),
        pendentes: habits.pending.map(({ name, day }) => ({ nome: name, dia: day.date })),
        tarefas: tasks.items
          .filter((task) => task.status !== 'completed' && task.status !== 'cancelled')
          .map((task) => ({ titulo: task.title, prazo: task.dueDate })),
      };
    },
  }),
  defineTool({
    name: 'consultar_mes',
    title: 'Consultar o mês',
    description:
      'Nota do mês, faixa provável, metas com projeção, cota de livros e provas de resultado. Os números são calculados pelo AEGIS: apresente-os como estão, sem recalcular.',
    scope: 'aegis:read',
    input: z
      .object({
        mes: z
          .string()
          .regex(/^\d{4}-(0[1-9]|1[0-2])$/)
          .optional()
          .describe('AAAA-MM. Omita para o mês atual.'),
      })
      .strict(),
    async run({ ctx, today }, { mes }) {
      const month = mes ?? today.slice(0, 7);
      const [habits, progress] = await Promise.all([
        getHabitsMonth(ctx, month),
        getProgressMonth(ctx, month),
      ]);
      return {
        mes: month,
        aberto: habits.open,
        nota: habits.score,
        notaMaximaPossivel: habits.best,
        faixaProvavel: habits.projected,
        habitos: habits.habits.map((habit) => ({
          nome: habit.name,
          peso: habit.weight,
          feitos: habit.done,
          faltas: habit.missed,
          nota: habit.score,
        })),
        metas: progress.targets.map((target) => ({
          meta: target.label,
          unidade: target.kind === 'study' ? 'minutos' : 'dias',
          alvo: target.target,
          feito: target.value,
          projecao: target.projected,
          situacao: target.status,
        })),
        livros: {
          trimestre: quarterOf(month),
          concluidos: progress.books.finished,
          emAndamento: progress.books.partial,
          cota: progress.books.target?.target ?? null,
        },
        mudancaDoMesAnterior: progress.previousChange,
        provas: progress.evidence.map((item) => ({
          habito: item.habitName,
          dia: item.date,
          texto: item.text,
        })),
      };
    },
  }),
  defineTool({
    name: 'listar_opcoes',
    title: 'Listar matérias e livros',
    description:
      'Nomes exatos das matérias (ativas e arquivadas, em listas separadas) e de todos os livros da estante. "concluido: true" indica livro já finalizado: não registre leitura nele. Use antes de criar, para não duplicar.',
    scope: 'aegis:read',
    input: z.object({}).strict(),
    async run(run) {
      const [courses, books] = await Promise.all([listAllCourses(run.ctx), shelf(run)]);
      const archived = (item: { status: string }) => item.status === 'dropped';
      return {
        materias: courses.filter((item) => !archived(item)).map((item) => item.title),
        materiasArquivadas: courses.filter(archived).map((item) => item.title),
        livros: books.map((item) => ({
          titulo: item.title,
          situacao: item.status,
          concluido: item.status === 'finished',
        })),
      };
    },
  }),
  defineTool({
    name: 'responder_habito',
    title: 'Responder um hábito',
    description:
      'Marca um hábito como feito, falta ou folga justificada (até 2 por mês), ou limpa a resposta. Hábitos com "automatico: true" já foram marcados por estudo ou treino. Confirme com a pessoa antes de gravar.',
    scope: 'aegis:write',
    input: z
      .object({
        habito: z.string().min(1).max(60),
        situacao: z.enum(['feito', 'falta', 'folga', 'limpar']),
        dia: date,
      })
      .strict(),
    async run(run, { habito, situacao, dia }) {
      const day = dayOrToday(run, dia);
      const { habit, entry } = await habitDay(run, habito, day);
      const state = HABIT_STATE[situacao];
      if (entry.state === state && !entry.auto) {
        return { gravado: false, resumo: `${habit.name} já estava como ${situacao} em ${day}.` };
      }
      const result = await saveHabitLog(
        run.ctx,
        // A versão entra na chave: feito → falta → feito no mesmo dia são três operações.
        await run.request('habito', String(entry.version ?? 0)),
        habit.id,
        day,
        state,
        entry.version ?? undefined,
      );
      return saved(result, `${habit.name}: ${situacao} em ${day}.`);
    },
  }),
  defineTool({
    name: 'registrar_estudo',
    title: 'Registrar estudo',
    description:
      'Registra uma sessão de estudo. Pode marcar sozinho o hábito ligado à matéria. Confirme com a pessoa antes de gravar.',
    scope: 'aegis:write',
    input: z
      .object({
        assunto: z
          .string()
          .min(1)
          .max(190)
          .describe('O que foi estudado e, se houver, o resultado.'),
        minutos: minutes,
        materia: z.string().max(200).optional().describe('Nome exato, de listar_opcoes.'),
        dia: date,
        repeticao: repeat,
      })
      .strict(),
    async run(run, { assunto, minutos, materia, dia }) {
      const day = dayOrToday(run, dia);
      const course =
        materia === undefined
          ? null
          : pick(await listAllCourses(run.ctx), (item) => item.title, materia, 'Matéria');
      const result = await createStudySession(run.ctx, await run.request('estudo'), {
        topic: assunto,
        durationMinutes: minutos,
        startedAt: instantOf(run, day),
        timezone: run.ctx.timezone,
        courseId: course?.id ?? null,
      });
      return saved(
        result,
        `${minutos} min de ${course?.title ?? 'estudo'} (${assunto}) em ${day}.`,
      );
    },
  }),
  defineTool({
    name: 'registrar_treino',
    title: 'Registrar treino',
    description:
      'Registra um treino. Na atividade, use Upper, Lower, Push, Pull, Legs, Full body ou Cardio (pode combinar: "Lower + cardio") para contar nas metas. Confirme com a pessoa antes de gravar.',
    scope: 'aegis:write',
    input: z
      .object({
        atividade: z.string().min(1).max(80),
        minutos: minutes,
        dia: date,
        observacao: z.string().max(1000).optional(),
        repeticao: repeat,
      })
      .strict(),
    async run(run, { atividade, minutos, dia, observacao }) {
      const day = dayOrToday(run, dia);
      const result = await createRecord(run.ctx, await run.request('treino'), 'training_sessions', {
        activityType: atividade,
        durationMinutes: minutos,
        date: day,
        note: observacao ?? null,
      });
      return saved(result, `${atividade}, ${minutos} min, em ${day}.`);
    },
  }),
  defineTool({
    name: 'registrar_leitura',
    title: 'Registrar leitura',
    description:
      'Registra páginas ou minutos lidos de um livro da estante e, se terminou, marca como concluído. Confirme com a pessoa antes de gravar.',
    scope: 'aegis:write',
    input: z
      .object({
        livro: z.string().min(1).max(300).describe('Título exato, de listar_opcoes.'),
        paginas: z.number().int().min(1).max(20_000).optional(),
        minutos: minutes.optional(),
        terminou: z.boolean().optional(),
        dia: date,
        repeticao: repeat,
      })
      .strict(),
    async run(run, { livro, paginas, minutos, terminou, dia }) {
      if (paginas === undefined && minutos === undefined && terminou !== true) {
        throw validationError('Informe páginas, minutos ou que terminou o livro.');
      }
      const day = dayOrToday(run, dia);
      const book = pick(await readableBooks(run), (item) => item.title, livro, 'Livro');
      const parts: string[] = [];
      let wrote = false;
      if (paginas !== undefined || minutos !== undefined) {
        const result = await createRecord(
          run.ctx,
          await run.request('leitura'),
          'reading_sessions',
          { materialId: book.id, date: day, pagesRead: paginas ?? null, minutes: minutos ?? null },
        );
        wrote = !result.replayed;
        parts.push(paginas === undefined ? `${minutos} min` : `${paginas} páginas`);
      }
      if (terminou === true) {
        const result = await correctRecord(
          run.ctx,
          await run.request('conclusao', book.id),
          'reading_materials',
          book.id,
          { status: 'finished', finishedOn: day },
          book.version,
        );
        wrote ||= !result.replayed;
        parts.push('concluído');
      }
      return {
        gravado: wrote,
        resumo: `${wrote ? '' : 'Já estava registrado, nada foi repetido: '}${book.title}: ${parts.join(', ')} em ${day}.`,
      };
    },
  }),
  defineTool({
    name: 'criar_tarefa',
    title: 'Criar tarefa',
    description:
      'Cria uma tarefa, com prazo opcional. Serve para provas, entregas e compromissos lidos em uma foto ou mensagem. Confira título e data. Confirme com a pessoa antes de gravar.',
    scope: 'aegis:write',
    input: z
      .object({
        titulo: z.string().min(1).max(180),
        prazo: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .optional()
          .describe('AAAA-MM-DD'),
        prioridade: z.enum(['baixa', 'media', 'alta']).optional(),
        repeticao: repeat,
      })
      .strict(),
    async run(run, { titulo, prazo, prioridade }) {
      const priority = { baixa: 'low', media: 'medium', alta: 'high' }[prioridade ?? 'media'];
      const body = createTaskBodySchema.safeParse({
        title: titulo,
        priority,
        ...(prazo === undefined ? {} : { dueDate: prazo }),
      });
      if (!body.success) throw validationError('Título ou prazo inválido.');
      const result = await createTask(run.ctx, await run.request('tarefa'), body.data);
      return saved(result, `Tarefa "${titulo}"${prazo === undefined ? '' : ` para ${prazo}`}.`);
    },
  }),
  defineTool({
    name: 'registrar_resultado',
    title: 'Registrar prova de resultado',
    description:
      'Guarda uma prova de que o esforço deu resultado: nota de prova, teste de nível, carga, avaliação de uma gravação. Confirme com a pessoa antes de gravar.',
    scope: 'aegis:write',
    input: z
      .object({ habito: z.string().min(1).max(60), texto: z.string().min(1).max(200), dia: date })
      .strict(),
    async run(run, { habito, texto, dia }) {
      const day = dayOrToday(run, dia);
      const { habit } = await habitDay(run, habito, day);
      const result = await createEvidence(run.ctx, await run.request('resultado'), {
        habitId: habit.id,
        date: day,
        text: texto,
      });
      return saved(result, `${habit.name}: ${texto} (${day}).`);
    },
  }),
  defineTool({
    name: 'criar_materia',
    title: 'Criar matéria',
    description: `Cria uma matéria de estudo que ainda não existe em listar_opcoes. Pode ligar um hábito existente, que passa a ser marcado sozinho pelos minutos estudados nela. ${CONFIRM}`,
    scope: 'aegis:write',
    input: z
      .object({
        nome: courseName,
        habito_vinculado: z.string().min(1).max(60).optional().describe('Nome exato do hábito.'),
        minutos_minimos: autoMinutes,
      })
      .strict(),
    async run(run, { nome, habito_vinculado, minutos_minimos }) {
      if (minutos_minimos !== undefined && habito_vinculado === undefined) {
        throw validationError('minutos_minimos só vale com habito_vinculado.');
      }
      assertNew(await listAllCourses(run.ctx), (item) => item.title, nome, 'uma matéria');
      const habit =
        habito_vinculado === undefined
          ? null
          : pick(await activeHabits(run), (item) => item.name, habito_vinculado, 'Hábito');
      const result = await createCourse(run.ctx, await run.request('materia'), {
        title: nome,
        status: 'active',
      });
      const link =
        habit === null ? null : await linkHabit(run, habit, idOf(result), minutos_minimos);
      const summary = `Matéria "${nome}"${link === null ? '' : `; ${link.text}`}.`;
      return {
        gravado: !result.replayed || link?.wrote === true,
        resumo: result.replayed ? `Já estava registrado, nada foi repetido: ${summary}` : summary,
      };
    },
  }),
  defineTool({
    name: 'editar_materia',
    title: 'Editar matéria',
    description: `Renomeia, liga a um hábito, arquiva ou reativa uma matéria. Arquivar tira a matéria das opções sem apagar as sessões; não existe exclusão. ${CONFIRM}`,
    scope: 'aegis:write',
    input: z
      .object({
        nome_atual: z.string().min(1).max(200).describe('Nome exato, de listar_opcoes.'),
        novo_nome: courseName.optional(),
        habito_vinculado: z.string().min(1).max(60).optional().describe('Nome exato do hábito.'),
        minutos_minimos: autoMinutes,
        arquivar: z.boolean().optional().describe('true arquiva; false reativa uma arquivada.'),
      })
      .strict(),
    async run(run, { nome_atual, novo_nome, habito_vinculado, minutos_minimos, arquivar }) {
      if (minutos_minimos !== undefined && habito_vinculado === undefined) {
        throw validationError('minutos_minimos só vale com habito_vinculado.');
      }
      if (novo_nome === undefined && habito_vinculado === undefined && arquivar === undefined) {
        throw validationError('Nada para alterar.');
      }
      const courses = await listAllCourses(run.ctx);
      const course = pick(courses, (item) => item.title, nome_atual, 'Matéria');
      if (novo_nome !== undefined) {
        assertNew(courses, (item) => item.title, novo_nome, 'uma matéria', course.id);
      }
      const habit =
        habito_vinculado === undefined
          ? null
          : pick(await activeHabits(run), (item) => item.name, habito_vinculado, 'Hábito');
      const parts: string[] = [];
      let wrote = false;
      const rename = novo_nome !== undefined && novo_nome !== course.title;
      const archive =
        arquivar !== undefined && arquivar !== (course.status === 'dropped') ? arquivar : undefined;
      if (rename || archive !== undefined) {
        const result = await updateCourse(
          run.ctx,
          await run.request('materia-edicao', String(course.version)),
          course.id,
          {
            ...(rename ? { title: novo_nome } : {}),
            ...(archive === undefined ? {} : { archived: archive }),
          },
          course.version,
        );
        wrote ||= !result.replayed;
      }
      if (rename) parts.push(`agora "${novo_nome}"`);
      if (arquivar === true) parts.push('arquivada');
      if (arquivar === false) parts.push('ativa');
      if (habit !== null) {
        const link = await linkHabit(run, habit, course.id, minutos_minimos);
        wrote ||= link.wrote;
        parts.push(link.text);
      }
      return {
        gravado: wrote,
        resumo: `${wrote ? '' : 'Nada mudou: '}Matéria "${course.title}": ${parts.join('; ')}.`,
      };
    },
  }),
  defineTool({
    name: 'adicionar_livro',
    title: 'Adicionar livro',
    description: `Coloca na estante um livro que não está em listar_opcoes. pagina_atual registra o que já foi lido como uma sessão de ajuste com a data de hoje. ${CONFIRM}`,
    scope: 'aegis:write',
    input: z
      .object({
        titulo: bookTitle,
        autor: z.string().trim().min(1).max(200).optional(),
        total_paginas: pages.min(1).optional(),
        pagina_atual: pages.optional().describe('Última página lida. Padrão 0.'),
      })
      .strict(),
    async run(run, { titulo, autor, total_paginas, pagina_atual = 0 }) {
      if (total_paginas !== undefined && pagina_atual > total_paginas) {
        throw validationError('pagina_atual não pode passar de total_paginas.');
      }
      assertNew(await shelf(run), (item) => item.title, titulo, 'um livro');
      const result = await createRecord(run.ctx, await run.request('livro'), 'reading_materials', {
        title: titulo,
        author: autor ?? null,
        kind: 'book',
        status: pagina_atual > 0 ? 'reading' : 'planned',
        totalPages: total_paginas ?? null,
      });
      const adjusted = await adjustPages(run, idOf(result), 0, pagina_atual);
      return saved(
        { ...result, replayed: result.replayed && !adjusted },
        `Livro "${titulo}"${total_paginas === undefined ? '' : `, ${total_paginas} páginas`}${pagina_atual > 0 ? `, na página ${pagina_atual}` : ''}.`,
      );
    },
  }),
  defineTool({
    name: 'editar_livro',
    title: 'Editar livro',
    description: `Corrige título, autor ou total de páginas, ajusta a página atual ou marca como concluído (ou reabre) sem registrar leitura. A página atual só avança; para voltar, corrija as sessões no app. ${CONFIRM}`,
    scope: 'aegis:write',
    input: z
      .object({
        titulo_atual: z.string().min(1).max(300).describe('Título exato, de listar_opcoes.'),
        novo_titulo: bookTitle.optional(),
        autor: z.string().trim().min(1).max(200).optional(),
        total_paginas: pages.min(1).optional(),
        pagina_atual: pages.optional(),
        concluido: z.boolean().optional(),
      })
      .strict(),
    async run(run, input) {
      const { titulo_atual, novo_titulo, autor, total_paginas, pagina_atual, concluido } = input;
      const books = await shelf(run);
      const book = pick(books, (item) => item.title, titulo_atual, 'Livro');
      if (novo_titulo !== undefined) {
        assertNew(books, (item) => item.title, novo_titulo, 'um livro', book.id);
      }
      const total = total_paginas ?? book.totalPages;
      const done = pagina_atual === undefined ? 0 : await readingPagesFor(run.ctx, book.id);
      if (pagina_atual !== undefined) {
        if (total !== null && pagina_atual > total) {
          throw validationError('pagina_atual não pode passar de total_paginas.');
        }
        if (pagina_atual < done) {
          throw validationError(
            `Já há ${done} páginas registradas; a página atual só avança. Para voltar, corrija as sessões no app.`,
          );
        }
      }
      const changes = bookChanges(book, input, run.today, done);
      const advance = pagina_atual !== undefined && pagina_atual > done;
      if (Object.keys(changes).length === 0 && !advance) {
        return { gravado: false, resumo: `Nada mudou em "${book.title}".` };
      }
      // A sessão vem antes: a correção cria um id novo e leva as sessões ativas junto.
      let wrote = advance && (await adjustPages(run, book.id, done, pagina_atual));
      if (Object.keys(changes).length > 0) {
        const result = await correctRecord(
          run.ctx,
          await run.request('livro-edicao', `${book.id}:${book.version}`),
          'reading_materials',
          book.id,
          changes,
          book.version,
        );
        wrote ||= !result.replayed;
      }
      const parts = [
        ...(changes['title'] === undefined ? [] : [`agora "${novo_titulo}"`]),
        ...(changes['author'] === undefined ? [] : [`autor ${autor}`]),
        ...(changes['totalPages'] === undefined ? [] : [`${total_paginas} páginas`]),
        ...(advance ? [`na página ${pagina_atual}`] : []),
        ...(changes['finishedOn'] === undefined
          ? []
          : [concluido === true ? 'concluído' : 'reaberto']),
      ];
      return {
        gravado: wrote,
        resumo: `${wrote ? '' : 'Já estava registrado, nada foi repetido: '}"${book.title}": ${parts.join(', ') || 'em leitura'}.`,
      };
    },
  }),
  defineTool({
    name: 'criar_habito',
    title: 'Criar hábito',
    description: `Cria um hábito diário que ainda não existe, valendo a partir de hoje (até 8 ativos). ${CONFIRM}`,
    scope: 'aegis:write',
    input: z
      .object({
        nome: z.string().trim().min(1).max(60),
        minimo: z.string().trim().max(120).describe('O que conta como feito, ex.: "20 minutos".'),
        peso: weight,
        dias_de_folga: restDays,
      })
      .strict(),
    async run(run, { nome, minimo, peso, dias_de_folga }) {
      const body = parsed(createHabitRequestSchema, {
        name: nome,
        minimum: minimo,
        ...(peso === undefined ? {} : { weight: peso }),
        ...(dias_de_folga === undefined ? {} : { restDays: toRestDays(dias_de_folga) }),
      });
      const result = await createHabit(run.ctx, await run.request('habito-novo'), body);
      const rest = dias_de_folga?.length ? `, folga ${dias_de_folga.join(', ')}` : '';
      return saved(
        result,
        `Hábito "${nome}" (${minimo || 'sem mínimo'}), peso ${body.weight}${rest}.`,
      );
    },
  }),
  defineTool({
    name: 'editar_habito',
    title: 'Editar hábito',
    description: `Renomeia, muda o mínimo, o peso ou as folgas, ou arquiva um hábito. Peso e folgas valem do mês atual em diante. Arquivar encerra o hábito hoje e preserva o histórico; não existe exclusão. ${CONFIRM}`,
    scope: 'aegis:write',
    input: z
      .object({
        nome_atual: z.string().min(1).max(60),
        novo_nome: z.string().trim().min(1).max(60).optional(),
        minimo: z.string().trim().max(120).optional(),
        peso: weight,
        dias_de_folga: restDays,
        arquivar: z.literal(true).optional().describe('Encerra o hábito hoje.'),
      })
      .strict(),
    async run(run, { nome_atual, novo_nome, minimo, peso, dias_de_folga, arquivar }) {
      const habit = pick(await activeHabits(run), (item) => item.name, nome_atual, 'Hábito');
      const changes = {
        ...(novo_nome === undefined ? {} : { name: novo_nome }),
        ...(minimo === undefined ? {} : { minimum: minimo }),
        ...(peso === undefined ? {} : { weight: peso }),
        ...(dias_de_folga === undefined ? {} : { restDays: toRestDays(dias_de_folga) }),
        ...(arquivar === undefined ? {} : { archive: true }),
      };
      if (Object.keys(changes).length === 0) throw validationError('Nada para alterar.');
      const body = parsed(updateHabitRequestSchema, changes);
      const result = await updateHabit(
        run.ctx,
        await run.request('habito-edicao', `${habit.id}:${habit.version}`),
        habit.id,
        body,
        habit.version,
      );
      const parts = [
        ...(novo_nome === undefined ? [] : [`agora "${novo_nome}"`]),
        ...(minimo === undefined ? [] : [`mínimo "${minimo}"`]),
        ...(peso === undefined ? [] : [`peso ${peso}`]),
        ...(dias_de_folga === undefined
          ? []
          : [dias_de_folga.length ? `folga ${dias_de_folga.join(', ')}` : 'sem folga fixa']),
        ...(arquivar === true ? ['arquivado'] : []),
      ];
      return saved(result, `Hábito "${habit.name}": ${parts.join(', ')}.`);
    },
  }),
];

export interface ToolOutcome {
  readonly ok: boolean;
  readonly text: string;
}

/** Erros de domínio voltam como texto para o cliente corrigir; o resto segue para o tratador geral. */
export async function runTool(
  ctx: DeclaredContext,
  tool: Tool,
  rawArgs: unknown,
): Promise<ToolOutcome> {
  const parsed = tool.input.safeParse(rawArgs ?? {});
  if (!parsed.success) {
    const issues = parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`);
    return { ok: false, text: `Argumentos inválidos. ${issues.slice(0, 5).join('; ')}` };
  }
  const today = todayFor(ctx);
  const canonical = JSON.stringify(
    Object.entries(parsed.data).sort(([a], [b]) => a.localeCompare(b)),
  );
  const run: ToolRun = {
    ctx,
    today,
    request: async (part, extra = '') => ({
      clientKey: await sha256Hex([tool.name, part, today, extra, canonical].join('\n')),
      method: 'POST',
      path: `/api/connector/tools/${tool.name}/${part}`,
      query: '',
      rawBody: canonical,
    }),
  };
  try {
    return { ok: true, text: JSON.stringify(await tool.run(run, parsed.data as never)) };
  } catch (error) {
    if (error instanceof DomainError && error.code !== 'DEPENDENCY_UNAVAILABLE') {
      return { ok: false, text: error.message };
    }
    throw error;
  }
}
