import {
  DomainError,
  localDateFor,
  notFound,
  quarterOf,
  validationError,
} from '@personal-os/domain';
import {
  createTaskBodySchema,
  type ConnectorScope,
  type HabitsMonthDto,
  type ReadingMaterialDto,
} from '@personal-os/shared';
import { z } from 'zod';
import type { MutatingRequest } from '../../lib/route-helpers';
import { sha256Hex } from '../auth/security';
import { getHabitsMonth, getHabitsToday, saveHabitLog } from '../habits/service';
import { correctRecord, createRecord, listRecords } from '../life/service';
import { todayFor, type DeclaredContext } from '../operations/declared';
import type { IdempotentResult } from '../operations/idempotency';
import { getProgressMonth } from '../progress/read';
import { createEvidence } from '../progress/write';
import { createStudySession, listAllCourses } from '../studies/service';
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

async function readableBooks(run: ToolRun): Promise<ReadingMaterialDto[]> {
  const page = await listRecords(run.ctx, 'reading_materials', {
    // Materiais não têm data; o período é exigido pelo contrato e ignorado pela consulta.
    from: run.today,
    to: run.today,
    limit: 200,
  });
  return (page.items as ReadingMaterialDto[]).filter((item) => item.status !== 'finished');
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
    description: 'Nomes exatos das matérias de estudo e dos livros não concluídos.',
    scope: 'aegis:read',
    input: z.object({}).strict(),
    async run(run) {
      const [courses, books] = await Promise.all([listAllCourses(run.ctx), readableBooks(run)]);
      return {
        materias: courses.filter((item) => item.status !== 'dropped').map((item) => item.title),
        livros: books.map((item) => ({ titulo: item.title, situacao: item.status })),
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
      'Cria uma tarefa, com prazo opcional. Serve para provas, entregas e compromissos lidos em uma foto ou mensagem. Confirme título e data com a pessoa antes de gravar.',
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
