import { extractAegisTraining } from './aegis-format';

/**
 * Interpretador determinístico do "caderninho": transforma texto livre em registros de
 * treino e saúde para conferência. Não usa IA; a mesma entrada gera sempre a mesma saída.
 * Nada é gravado aqui: o usuário revisa e confirma antes.
 */
export const NOTEBOOK_PARSER_VERSION = 'notebook-parser-v2';

export type HealthKey = 'peso' | 'sono' | 'agua' | 'passos' | 'humor' | 'energia' | 'fc_repouso';

export interface TrainingEntry {
  readonly kind: 'training';
  readonly date: string;
  readonly activityType: string;
  /** Minutos; `null` quando o caderno não informa (o usuário precisa preencher). */
  readonly durationMinutes: number | null;
  readonly volume: number | null;
  readonly distanceMeters: number | null;
  readonly intensity: number | null;
  readonly note: string;
  readonly sourceText: string;
  readonly warnings: readonly string[];
  /** Leituras incertas: a tela só inclui o registro depois da confirmação do usuário. */
  readonly doubts: readonly string[];
}

export interface HealthEntry {
  readonly kind: 'health';
  readonly date: string;
  readonly key: HealthKey;
  readonly value: number;
  readonly sourceText: string;
  readonly warnings: readonly string[];
  /** Leituras incertas: a tela só inclui o registro depois da confirmação do usuário. */
  readonly doubts: readonly string[];
}

export type NotebookEntry = TrainingEntry | HealthEntry;

export interface ParseResult {
  readonly entries: readonly NotebookEntry[];
  /** Trechos que não foram entendidos: nunca são descartados em silêncio. */
  readonly unrecognized: readonly { text: string; date: string }[];
}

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
    test: /\bpeso\b/,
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

interface DayBucket {
  readonly date: string;
  readonly items: string[];
  readonly doubts: readonly string[];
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

export function parseNotebook(rawInput: string, today: string): ParseResult {
  const { text, tooLong } = splitLongLines(rawInput);
  const aegis = extractAegisTraining(text, today);
  const input = aegis.rest;
  const buckets: DayBucket[] = [];
  let current: DayBucket = { date: today, items: [], doubts: [] };
  buckets.push(current);

  for (const rawLine of input.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line === '') continue;
    const head = DATE_HEAD.exec(fold(line));
    let content = line;
    const [, token, , separator, tail = ''] = head ?? [];
    if (token !== undefined && !(separator === undefined && UNIT_HEAD.test(tail))) {
      const parsedDate = parseDateToken(token, today);
      const doubts: string[] = [];
      if (parsedDate === null) doubts.push(`A data "${token}" não existe: usei a de hoje.`);
      else if (parsedDate > today) doubts.push(`A data "${token}" está no futuro.`);
      else if (/^\d{1,2}\.\d{1,2}$/.test(token) && separator === undefined && tail !== '')
        doubts.push(`"${token}" foi lido como data, não como quantidade.`);
      current = { date: parsedDate ?? today, items: [], doubts };
      buckets.push(current);
      // Preserva a capitalização original do restante da linha.
      content = tail === '' ? '' : line.slice(line.length - tail.length);
    }
    for (const item of splitItems(content)) current.items.push(item);
  }

  const entries: NotebookEntry[] = [...aegis.entries];
  const unrecognized = tooLong.map((line) => ({ text: line, date: today }));

  for (const bucket of buckets) {
    const exercises: Exercise[] = [];
    const exerciseSources: string[] = [];
    const sessions: TrainingEntry[] = [];
    const looseDurations: number[] = [];
    const looseSources: string[] = [];

    for (const item of bucket.items) {
      const exercise = parseExercise(item);
      if (exercise !== null) {
        exercises.push(exercise);
        exerciseSources.push(item);
        continue;
      }
      const health = parseHealth(item, bucket.date);
      if (health !== null) {
        entries.push({ ...health, doubts: [...bucket.doubts, ...health.doubts] });
        continue;
      }
      const activity = detectActivity(item);
      const { duration, meters: distance, doubts } = parseMeasures(item, activity);
      if (activity !== null || (distance !== null && duration !== null)) {
        const warnings: string[] = [];
        if (duration === null) warnings.push('Duração não encontrada: informe os minutos.');
        sessions.push({
          kind: 'training',
          date: bucket.date,
          activityType: activity ?? 'treino',
          durationMinutes: duration,
          volume: null,
          distanceMeters: distance,
          intensity: parseIntensity(item),
          note: `Caderno: ${item}`,
          sourceText: item,
          warnings,
          doubts: [...bucket.doubts, ...doubts],
        });
        continue;
      }
      if (duration !== null && /^\W*\d/.test(item.trim())) {
        looseDurations.push(duration);
        looseSources.push(item);
        continue;
      }
      unrecognized.push({ text: item, date: bucket.date });
    }

    if (exercises.length > 0) {
      let volume = 0;
      let missingLoad = false;
      for (const ex of exercises) {
        if (ex.loadKg === null) missingLoad = true;
        else volume += Math.round(ex.sets * ex.reps * ex.loadKg);
      }
      const duration = looseDurations.shift() ?? null;
      const warnings: string[] = [];
      if (duration === null) warnings.push('Duração não encontrada: informe os minutos.');
      if (missingLoad) warnings.push('Exercício sem carga: fora do volume (kg × repetições).');
      sessions.push({
        kind: 'training',
        date: bucket.date,
        activityType: 'musculação',
        durationMinutes: duration,
        volume: volume > 0 ? volume : null,
        distanceMeters: null,
        intensity: null,
        note: `Caderno: ${exerciseSources.join('; ')}`,
        sourceText: [...exerciseSources, ...looseSources.slice(0, duration === null ? 0 : 1)].join(
          '; ',
        ),
        warnings,
        doubts: bucket.doubts,
      });
    }
    // Duração solta sem sessão a que se agarrar não é descartada.
    for (const text of looseSources.slice(exercises.length > 0 ? 1 : 0)) {
      unrecognized.push({ text, date: bucket.date });
    }
    entries.push(...sessions);
  }

  return { entries, unrecognized };
}
