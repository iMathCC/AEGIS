import { extractAegisTraining } from './aegis-format';
import type { HealthEntry, HealthKey, NotebookEntry, ParseResult, TrainingEntry } from './types';

/**
 * Interpretador determinístico do "caderninho": transforma texto livre em registros de
 * treino e saúde para conferência. Não usa IA; a mesma entrada gera sempre a mesma saída.
 * Nada é gravado aqui: o usuário revisa e confirma antes.
 */
export const NOTEBOOK_PARSER_VERSION = 'notebook-parser-v4';

const fold = (text: string): string =>
  text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

const num = (text: string): number => Number(text.replace(',', '.'));

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

function isoDate(year: number, month: number, day: number): string | null {
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  )
    return null;
  return `${year}-${pad(month)}-${pad(day)}`;
}

export function shiftDate(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Lê "22/12", "22/12/26", "22-12-2026" ou hoje/ontem/anteontem. */
function parseDateToken(token: string, today: string): string | null {
  const word = fold(token.trim());
  if (word === 'hoje') return today;
  if (word === 'ontem') return shiftDate(today, -1);
  if (word === 'anteontem') return shiftDate(today, -2);
  const match = /^(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{2}|\d{4}))?$/.exec(word);
  if (match === null) return null;
  const day = Number(match[1]);
  const month = Number(match[2]);
  const currentYear = Number(today.slice(0, 4));
  if (match[3] !== undefined) {
    const year = match[3].length === 2 ? 2000 + Number(match[3]) : Number(match[3]);
    return isoDate(year, month, day);
  }
  const candidate = isoDate(currentYear, month, day);
  if (candidate === null) return null;
  // Sem ano, uma data bem no futuro é do ano anterior (caderno de dezembro lido em janeiro).
  return candidate > shiftDate(today, 7) ? isoDate(currentYear - 1, month, day) : candidate;
}

const WEEKDAY = '(?:segunda|terca|quarta|quinta|sexta|sabado|domingo|seg|ter|qua|qui|sex|sab|dom)';
const DATE_HEAD = new RegExp(
  `^\\s*(?:${WEEKDAY}[a-z-]*[\\s,.-]*)?(hoje|ontem|anteontem|\\d{1,2}[/.-]\\d{1,2}(?:[/.-]\\d{2,4})?)(?!\\d)(\\s*)([:\\-–—]\\s*)?(.*)$`,
);

/** "5.5 km": o número tem unidade, então não é data. */
const UNIT_HEAD = /^(?:km|k|m|metros?|mts|kg|l|litros?|ml|h|horas?|min|minutos?)\b/;

/** Marcador de lista: "- 21/12 peso 72,5". */
const LIST_MARK = /^[-–—*•]\s+/;

/** Separa itens por `;`, `|` ou vírgula seguida de espaço (a vírgula decimal "72,5" não tem espaço e não separa). */
function splitItems(line: string): string[] {
  return line
    .split(/\s*[;|]\s*|,\s+/)
    .map((item) => item.trim())
    .filter((item) => item !== '');
}

const ACTIVITIES: ReadonlyArray<readonly [RegExp, string]> = [
  [/\b(corrida|correr|corri|run)\b/, 'corrida'],
  [/\b(caminhada|caminhei|caminhar|walk)\b/, 'caminhada'],
  [/\b(bike|bicicleta|ciclismo|pedal|pedalei)\b/, 'ciclismo'],
  [/\b(natacao|nadei|nadar|piscina)\b/, 'natação'],
  [/\b(yoga|ioga)\b/, 'yoga'],
  [/\b(pilates)\b/, 'pilates'],
  [/\b(futebol|bola)\b/, 'futebol'],
  [/\b(musculacao|academia|treino de forca|hipertrofia)\b/, 'musculação'],
  [/\b(alongamento|mobilidade)\b/, 'alongamento'],
  [/\b(luta|jiu|boxe|muay|judo|karate)\b/, 'luta'],
  [/\b(hiit|funcional|crossfit)\b/, 'funcional'],
];

const DISTANCE_ACTIVITIES: ReadonlySet<string> = new Set([
  'corrida',
  'caminhada',
  'ciclismo',
  'natação',
]);

/** Abaixo disto, "m" sozinho em atividade de distância pode ser minuto ou metro. */
const CLEAR_METERS = 300;

const THOUSANDS = /^\d{1,3}(?:[.,]\d{3})+$/;
const wholeNumber = (text: string): number =>
  THOUSANDS.test(text) ? Number(text.replace(/[.,]/g, '')) : num(text);

interface Measures {
  readonly duration: number | null;
  readonly meters: number | null;
  readonly doubts: readonly string[];
}

/** Lê duração e distância juntas: o "m" só se resolve olhando as duas e a atividade. */
function parseMeasures(text: string, activity: string | null): Measures {
  const doubts: string[] = [];
  let rest = fold(text);
  let duration: number | null = null;
  let meters: number | null = null;
  const take = (pattern: RegExp): RegExpExecArray | null => {
    const match = pattern.exec(rest);
    if (match !== null) rest = rest.replace(match[0], ' ');
    return match;
  };

  const km = take(/(\d+(?:[.,]\d+)?)\s*km?\b/);
  if (km?.[1] !== undefined) {
    meters = Math.round(num(km[1]) * 1000);
    if (THOUSANDS.test(km[1]))
      doubts.push(`"${km[0]}" foi lido como ${String(num(km[1])).replace('.', ',')} km.`);
  }
  const hours = take(/\b(\d{1,2})\s*h\s*(\d{1,2})?\s*(?:min|m)?\b/);
  if (hours !== null) duration = Number(hours[1]) * 60 + Number(hours[2] ?? 0);
  else {
    const min = take(/(?<![\d.,])(\d{1,4})\s*(?:minutos|mins|min|')(?![a-z])/);
    if (min !== null) duration = Number(min[1]);
  }

  const laps = take(/\b(\d{1,2})\s*[x×]\s*(\d{2,5})\s*(?:metros|mts|m)\b/);
  if (laps !== null && meters === null) {
    meters = Number(laps[1]) * Number(laps[2]);
    doubts.push(`"${laps[0]}" foi lido como ${meters} metros no total.`);
  }
  const named = take(/(?<![\d.,])(\d+(?:[.,]\d+)*)\s*(?:metros|mts)\b/);
  if (named?.[1] !== undefined && meters === null) meters = Math.round(wholeNumber(named[1]));

  const bare = take(/(?<![\d.,])(\d+(?:[.,]\d+)*)\s*m(?![a-z])/);
  if (bare?.[1] !== undefined) {
    const value = Math.round(wholeNumber(bare[1]));
    const byDistance = activity !== null && DISTANCE_ACTIVITIES.has(activity);
    if (duration !== null && meters === null) meters = value;
    else if (meters !== null && duration === null) duration = value;
    else if (duration === null && !byDistance && value <= CLEAR_METERS) duration = value;
    else if (duration === null && byDistance && value >= CLEAR_METERS) meters = value;
    else doubts.push(`"${bare[0]}" pode ser minutos ou metros: confira e informe a duração.`);
  }
  return { duration, meters, doubts };
}

function parseIntensity(text: string): number | null {
  const match = /\b(?:rpe|intensidade|esforco|int)\s*[:=]?\s*(\d{1,2})\b/.exec(fold(text));
  if (match?.[1] === undefined) return null;
  const value = Number(match[1]);
  return value >= 1 && value <= 10 ? value : null;
}

interface Exercise {
  readonly name: string;
  readonly sets: number;
  readonly reps: number;
  readonly loadKg: number | null;
}

function parseExercise(item: string): Exercise | null {
  const match =
    /^(.*?)\s*(\d{1,2})\s*[x×]\s*(\d{1,3})(?:\s*(?:@|com|de)?\s*(\d+(?:[.,]\d+)?)\s*kg)?\s*$/i.exec(
      item.trim(),
    );
  if (match === null || match[1] === undefined || match[1].trim() === '') return null;
  return {
    name: match[1]
      .trim()
      .replace(/[-:]+$/, '')
      .trim(),
    sets: Number(match[2]),
    reps: Number(match[3]),
    loadKg: match[4] === undefined ? null : num(match[4]),
  };
}

interface HealthRule {
  readonly key: HealthKey;
  readonly test: RegExp;
  readonly read: (folded: string) => { value: number; warning?: string; doubt?: string } | null;
}

/** Mais de 14 h ou menos de 2 h costuma ser um horário lido como duração. */
function sleepOf(minutes: number): { value: number; doubt?: string } {
  return minutes >= 120 && minutes <= 840
    ? { value: minutes }
    : { value: minutes, doubt: 'Duração de sono fora do comum: pode ser um horário.' };
}

const HEALTH_RULES: readonly HealthRule[] = [
  {
    key: 'peso',
    test: /\bpeso\b(?! morto)/,
    read: (t) => {
      const m = /(?<![\d.,])(\d{2,3}(?:[.,]\d{1,2})?)(?![\d]|[.,]\d)/.exec(
        t.replace(/\bpeso\b/, ''),
      );
      if (m?.[1] === undefined) return null;
      const kg = num(m[1]);
      return kg >= 20 && kg <= 400 ? { value: Math.round(kg * 1000) } : null;
    },
  },
  {
    key: 'sono',
    test: /\b(sono|dormi|dormiu)\b/,
    read: (t) => {
      const span =
        /(\d{1,2})(?:[h:](\d{2})?)?\s*(?:as|a|ate)\s+(\d{1,2})(?:[h:](\d{2})?)?/.exec(t) ??
        /(\d{1,2})[h:](\d{2})?\s*[-–—]\s*(\d{1,2})[h:](\d{2})?/.exec(t);
      if (span !== null) {
        const start = Number(span[1]) * 60 + Number(span[2] ?? 0);
        const end = Number(span[3]) * 60 + Number(span[4] ?? 0);
        return sleepOf((end - start + 1440) % 1440);
      }
      const dec = /(\d{1,2}[.,]\d{1,2})\s*(?:h|horas)/.exec(t);
      if (dec?.[1] !== undefined) return sleepOf(Math.round(num(dec[1]) * 60));
      const hm = /(\d{1,2})\s*(?:h|:)\s*(\d{1,2})?/.exec(t);
      if (hm?.[1] !== undefined) return sleepOf(Number(hm[1]) * 60 + Number(hm[2] ?? 0));
      const min = /(\d{2,4})\s*min/.exec(t);
      if (min?.[1] !== undefined) return { value: Number(min[1]) };
      const hours = /(\d{1,2})\s*horas?/.exec(t);
      return hours?.[1] === undefined ? null : { value: Number(hours[1]) * 60 };
    },
  },
  {
    key: 'agua',
    test: /\b(agua|hidratacao)\b/,
    read: (t) => {
      const l = /(\d+(?:[.,]\d+)?)\s*(?:l|litros?)\b/.exec(t);
      if (l?.[1] !== undefined) return { value: Math.round(num(l[1]) * 1000) };
      const ml = /(?<![\d.,])(\d{2,5}|\d{1,2}[.,]\d{3})\s*ml\b/.exec(t);
      return ml?.[1] === undefined ? null : { value: wholeNumber(ml[1]) };
    },
  },
  {
    key: 'passos',
    test: /\bpassos?\b/,
    read: (t) => {
      const m = /(\d{1,3}(?:[.]\d{3})+|\d{3,6})/.exec(t);
      return m?.[1] === undefined ? null : { value: Number(m[1].replace(/\./g, '')) };
    },
  },
  {
    key: 'fc_repouso',
    test: /\b(fc|bpm|frequencia)\b/,
    read: (t) => {
      const m = /(\d{2,3})/.exec(t);
      const value = m?.[1] === undefined ? 0 : Number(m[1]);
      return value >= 30 && value <= 220 ? { value } : null;
    },
  },
  ...(['humor', 'energia'] as const).map((key): HealthRule => ({
    key,
    test: new RegExp(`\\b${key}\\b`),
    read: (t) => {
      const m = /(\d{1,2})\s*(?:\/\s*(\d{1,2}))?/.exec(t.replace(key, ''));
      if (m?.[1] === undefined) return null;
      const raw = Number(m[1]);
      const scale = m[2] === undefined ? 10 : Number(m[2]);
      if (scale === 5 && raw >= 1 && raw <= 5)
        return { value: raw * 2, warning: `Convertido de ${raw}/5 para a escala 1–10.` };
      return raw >= 1 && raw <= 10 && scale === 10 ? { value: raw } : null;
    },
  })),
];

function parseHealth(item: string, date: string): HealthEntry | null {
  const folded = fold(item);
  for (const rule of HEALTH_RULES) {
    if (!rule.test.test(folded)) continue;
    const read = rule.read(folded);
    if (read === null) return null;
    return {
      kind: 'health',
      date,
      key: rule.key,
      value: read.value,
      sourceText: item,
      warnings: read.warning === undefined ? [] : [read.warning],
      doubts: read.doubt === undefined ? [] : [read.doubt],
    };
  }
  return null;
}

function detectActivity(text: string): string | null {
  const folded = fold(text);
  for (const [pattern, name] of ACTIVITIES) if (pattern.test(folded)) return name;
  return null;
}

interface Item {
  readonly text: string;
  /** A linha inteira, para saber se ela fala de exercício. */
  readonly line: string;
  /** Dúvidas da linha ou da data: valem para todo registro que sair deste trecho. */
  readonly doubts: readonly string[];
}

interface DayBucket {
  readonly date: string;
  readonly items: Item[];
}

/** Nenhuma anotação real chega perto disto; acima, a leitura ficaria lenta a ponto de travar. */
const MAX_LINE = 500;

function splitLongLines(input: string): { text: string; tooLong: string[] } {
  const lines = input.split(/\r?\n/);
  return {
    text: lines.filter((line) => line.length <= MAX_LINE).join('\n'),
    tooLong: lines
      .filter((line) => line.length > MAX_LINE)
      .map((line) => `${line.trim().slice(0, 80)}…`),
  };
}

function startsKnownRecord(tail: string): boolean {
  return HEALTH_RULES.some((rule) => rule.test.test(tail)) || detectActivity(tail) !== null;
}

/** "7/10 humor" ou "7/10: humor": a nota do item, não a data. */
function isScore(token: string, tail: string, separated: boolean): boolean {
  const first = separated ? tail : (splitItems(tail)[0] ?? '');
  const named = separated ? /^(?:humor|energia)$/ : /\b(?:humor|energia)\b/;
  const [score = 0, scale = 0] = token.split('/').map(Number);
  return named.test(first) && !/\d/.test(first) && (scale === 10 || scale === 5) && score <= scale;
}

/**
 * "- 10-12 agachamentos": depois de um marcador, o número é quantidade, salvo antes de um
 * registro com valor próprio ("- 21/12 peso 72,5").
 */
function isListedAmount(tail: string): boolean {
  const first = splitItems(tail)[0] ?? '';
  return !(startsKnownRecord(first) && /\d/.test(first));
}

/** "10-12-15 agachamentos": repetições por série. "05-01-24 corrida" é data (2020 em diante). */
function isRepSeries(line: string, today: string): boolean {
  const [, , last = '', tail = ''] =
    /^\d{1,2}([/.-])\d{1,2}\1(\d{1,2})(?=\s|$)\s*(.*)$/.exec(line) ?? [];
  // "21-12-8 h sono": data colada à medida.
  if (last === '' || UNIT_HEAD.test(tail)) return false;
  if (last.length === 1) return true;
  const plausibleYear = Number(last) >= 20 && Number(last) <= Number(today.slice(2, 4)) + 1;
  return !plausibleYear && /^[a-z]/.test(tail) && isListedAmount(tail);
}

/** "30/40 flexões" é faixa de repetições; "32/12 peso 72,5" é data digitada errado. */
function isRepRange(token: string, tail: string): boolean {
  const [day = 0, month = 0] = token.split(/[/.-]/).map(Number);
  return tail !== '' && (day > 31 || month > 12) && !startsKnownRecord(tail);
}

const ambiguous = (token: string): string =>
  `"${token}" pode ser uma data ou uma quantidade (repetições, por exemplo): confira o dia e o valor.`;

/** O texto começa com um registro que tem valor próprio: "peso 72,5", "corrida 5km", "supino 4x10". */
function describesRecord(tail: string): boolean {
  const first = splitItems(tail)[0] ?? '';
  if (parseExercise(first) !== null) return true;
  return startsKnownRecord(/^[a-z]+/.exec(first)?.[0] ?? '') && !isListedAmount(first);
}

/** Datas do caderno são recentes: com ano e nos últimos meses, não há outra leitura. */
const RECENT_DAYS = 90;

/**
 * Número lido como data que também poderia ser quantidade. Não decide qual é: a tela pergunta.
 * Faixa cresce ("8/10") ou usa hífen; "21/12" só pode ser data.
 */
function mayBeAmount(token: string, tail: string, date: string | null, today: string): boolean {
  if (tail !== '' && describesRecord(tail)) return false;
  const [first = 0, second = 0, year] = token.split(/[/.-]/);
  if (year === undefined) return Number(first) <= Number(second) || token.includes('-');
  if (year.length === 4 || year === today.slice(2, 4)) return false;
  return date === null || date < shiftDate(today, -RECENT_DAYS);
}

type LineHead =
  | {
      readonly kind: 'date';
      readonly date: string;
      readonly content: string;
      readonly doubts: string[];
    }
  /** Número que ficou no dia corrente; `spreads`: se for data, as linhas seguintes também mudam. */
  | { readonly kind: 'amount'; readonly doubts: string[]; readonly spreads: boolean };

function readAsAmount(token: string, today: string): LineHead {
  const pair = /^\d{1,2}[/.-]\d{1,2}/.exec(token)?.[0] ?? token;
  return {
    kind: 'amount',
    doubts: [ambiguous(token)],
    spreads: parseDateToken(pair, today) !== null,
  };
}

/** "-21/12 peso", "1- 21/12 peso", "21 / 12 peso": há uma possível data antes do texto, não lida. */
function unreadHead(folded: string): string | null {
  const numbers = /^[^a-z]*/.exec(folded)?.[0] ?? '';
  const pair =
    /\d{1,2} ?\/ ?\d{1,2}(?!\d)/.exec(numbers) ?? /\d{1,2} ?[-–—] ?\d{1,2}(?!\d)/.exec(numbers);
  return pair === null
    ? null
    : pair[0].replace(/ ?([/–—-]) ?/, (_, mark) => (mark === '/' ? '/' : '-'));
}

/** Data no começo da linha; "1.5 l de água" é medida, não 1º de maio. */
function readLineHead(rawLine: string, today: string): LineHead | null {
  const line = rawLine.replace(LIST_MARK, '');
  const folded = fold(line);
  const [, token, , separator, tail = ''] = DATE_HEAD.exec(folded) ?? [];
  if (token === undefined) {
    const unread = unreadHead(folded);
    return unread === null ? null : readAsAmount(unread, today);
  }
  if (separator === undefined && UNIT_HEAD.test(tail)) return null;
  if (isRepSeries(folded, today))
    return readAsAmount(/^[\d/.-]+/.exec(folded)?.[0] ?? token, today);
  const separated = separator !== undefined;
  // Dia da semana, "hoje" e "ontem" não deixam dúvida: só números podem ser outra coisa.
  const numeric = /^\d/.test(token) && folded.startsWith(token);
  if (numeric && /^\d+[/.-]\d+$/.test(token)) {
    if (isScore(token, tail, separated))
      return /^(?:humor|energia)$/.test(splitItems(tail)[0] ?? '')
        ? null
        : readAsAmount(token, today);
    if (!separated && isRepRange(token, tail)) return readAsAmount(token, today);
    if (!separated && line !== rawLine && tail !== '' && isListedAmount(tail))
      return readAsAmount(token, today);
  }
  const date = parseDateToken(token, today);
  const doubts: string[] = [];
  if (date === null) doubts.push(`A data "${token}" não existe: usei a de hoje.`);
  else if (date > today) doubts.push(`A data "${token}" está no futuro.`);
  else if (/^\d{1,2}\.\d{1,2}$/.test(token) && separator === undefined && tail !== '')
    doubts.push(`"${token}" foi lido como data, não como quantidade.`);
  if (numeric && mayBeAmount(token, tail, date, today)) doubts.push(ambiguous(token));
  return {
    kind: 'date',
    date: date ?? today,
    doubts,
    // Preserva a capitalização original do restante da linha.
    content: tail === '' ? '' : line.slice(line.length - tail.length),
  };
}

function groupByDay(text: string, today: string): DayBucket[] {
  let current: DayBucket = { date: today, items: [] };
  const buckets = [current];
  // Dúvidas sobre o dia: valem até a próxima data.
  let dayDoubts: readonly string[] = [];
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line === '') continue;
    const head = readLineHead(line, today);
    if (head?.kind === 'date') {
      current = { date: head.date, items: [] };
      buckets.push(current);
      dayDoubts = head.doubts;
    } else if (head?.spreads === true) {
      dayDoubts = [...dayDoubts, ...head.doubts];
    }
    const doubts = head?.kind === 'amount' ? [...dayDoubts, ...head.doubts] : dayDoubts;
    const content = head?.kind === 'date' ? head.content : line;
    current.items.push(
      ...splitItems(content).map((item) => ({
        text: item,
        line: content,
        doubts: [...new Set(doubts)],
      })),
    );
  }
  return buckets;
}

function activitySession(
  { text: item, doubts: lineDoubts }: Item,
  date: string,
): TrainingEntry | null {
  const activity = detectActivity(item);
  const { duration, meters, doubts } = parseMeasures(item, activity);
  if (activity === null && (meters === null || duration === null)) return null;
  return {
    kind: 'training',
    date,
    activityType: activity ?? 'treino',
    durationMinutes: duration,
    volume: null,
    distanceMeters: meters,
    intensity: parseIntensity(item),
    note: `Caderno: ${item}`,
    sourceText: item,
    warnings: duration === null ? ['Duração não encontrada: informe os minutos.'] : [],
    doubts: [...lineDoubts, ...doubts],
  };
}

interface Sourced<T> {
  readonly value: T;
  readonly source: Item;
}

const EXERCISE =
  /\b(?:agach|supino|remada|rosca|leg\b|terra|morto|stiff|flex(?:ao|oes)|flexor|extensor|barra|triceps|biceps|desenvolvimento|elevac|levantamento|afundo|avanco|passadas|panturrilha|abdom|abdutor|adutor|puxad|crucifixo|voador|prancha|burpee|polichinelo|hack|gluteo|treino|exercicio|serie|repetic|halter|anilha|kettlebell)|\d\s*[x×]\s*\d/;

const citesExercise = (text: string): boolean =>
  EXERCISE.test(fold(text)) || detectActivity(text) !== null;

const WEIGHT_WORDS = new Set(
  'meu peso corporal atual hoje em jejum de da manha ao acordar kg kgs quilo quilos'.split(' '),
);

/** "peso 72,5", "meu peso 72,5 kg", "peso em jejum 72,5": só o peso, sem outro assunto. */
const onlyWeight = (text: string): boolean =>
  (fold(text).match(/[a-z]+/g) ?? []).every((word) => WEIGHT_WORDS.has(word));

/** "peso 72,5 após a corrida": o exercício é o momento da pesagem, talvez não a carga. */
const WEIGHING_MOMENT = /\b(?:antes|depois|apos|pos)\b/;

/**
 * Carga de exercício não é peso corporal; `null` recusa a leitura, texto pede confirmação.
 * Sem pergunta, só quando a linha inteira é de saúde.
 */
function bodyWeightDoubt({ text, line }: Item): string | null {
  if (citesExercise(text) && !WEIGHING_MOMENT.test(fold(text))) return null;
  const healthLine = splitItems(line).every((item) => parseHealth(item, '') !== null);
  return onlyWeight(text) && healthLine
    ? ''
    : 'Pode ser a carga de um exercício, e não o seu peso corporal.';
}

/** Os exercícios do dia formam uma sessão; a duração solta do dia, se houver, é a dela. */
function strengthSession(
  exercises: readonly Sourced<Exercise>[],
  looseDuration: Sourced<number> | undefined,
  date: string,
): TrainingEntry {
  let volume = 0;
  let missingLoad = false;
  for (const { value } of exercises) {
    if (value.loadKg === null) missingLoad = true;
    else volume += Math.round(value.sets * value.reps * value.loadKg);
  }
  const warnings: string[] = [];
  if (looseDuration === undefined) warnings.push('Duração não encontrada: informe os minutos.');
  if (missingLoad) warnings.push('Exercício sem carga: fora do volume (kg × repetições).');
  const sources = exercises.map(({ source }) => source.text);
  const items = [...exercises, ...(looseDuration === undefined ? [] : [looseDuration])];
  return {
    kind: 'training',
    date,
    activityType: 'musculação',
    durationMinutes: looseDuration?.value ?? null,
    volume: volume > 0 ? volume : null,
    distanceMeters: null,
    intensity: null,
    note: `Caderno: ${sources.join('; ')}`,
    sourceText: items.map(({ source }) => source.text).join('; '),
    warnings,
    doubts: [...new Set(items.flatMap(({ source }) => source.doubts))],
  };
}

function readDay(bucket: DayBucket): { entries: NotebookEntry[]; unrecognized: string[] } {
  const entries: NotebookEntry[] = [];
  const unrecognized: string[] = [];
  const sessions: TrainingEntry[] = [];
  const exercises: Sourced<Exercise>[] = [];
  const looseDurations: Sourced<number>[] = [];

  for (const item of bucket.items) {
    const exercise = parseExercise(item.text);
    if (exercise !== null) {
      exercises.push({ value: exercise, source: item });
      continue;
    }
    const health = parseHealth(item.text, bucket.date);
    const weightDoubt = health?.key === 'peso' ? bodyWeightDoubt(item) : '';
    if (health !== null && weightDoubt !== null) {
      const doubts = weightDoubt === '' ? health.doubts : [...health.doubts, weightDoubt];
      entries.push({ ...health, doubts: [...item.doubts, ...doubts] });
      continue;
    }
    const session = activitySession(item, bucket.date);
    if (session !== null) {
      sessions.push(session);
      continue;
    }
    const { duration } = parseMeasures(item.text, null);
    if (duration !== null && /^\W*\d/.test(item.text.trim())) {
      looseDurations.push({ value: duration, source: item });
    } else {
      unrecognized.push(item.text);
    }
  }

  if (exercises.length > 0) {
    sessions.push(strengthSession(exercises, looseDurations.shift(), bucket.date));
  }
  // Duração solta sem sessão a que se agarrar não é descartada.
  unrecognized.push(...looseDurations.map(({ source }) => source.text));
  return { entries: [...entries, ...sessions], unrecognized };
}

export function parseNotebook(rawInput: string, today: string): ParseResult {
  const { text, tooLong } = splitLongLines(rawInput);
  const aegis = extractAegisTraining(text, today);
  const entries: NotebookEntry[] = [...aegis.entries];
  const unrecognized = tooLong.map((line) => ({ text: line, date: today }));
  for (const bucket of groupByDay(aegis.rest, today)) {
    const day = readDay(bucket);
    entries.push(...day.entries);
    unrecognized.push(...day.unrecognized.map((item) => ({ text: item, date: bucket.date })));
  }
  return { entries, unrecognized };
}
