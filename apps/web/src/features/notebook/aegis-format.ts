import type { TrainingEntry } from './parse';

/**
 * Formato `AEGIS-TREINO`: texto estruturado que uma IA externa (ex.: Gemini) gera a partir da
 * foto do caderno. O app não depende dela: aceita o mesmo bloco digitado à mão. A leitura é
 * determinística; dúvidas viram avisos e nada é inventado.
 *
 *   AEGIS-TREINO
 *   data: 16/12/2026
 *   tipo: Legs
 *   duracao: 01:30
 *   1. Abdutora: 45x8, 45x8
 *   2. Agachamento: 110x6, 114x4
 */
export const AEGIS_TRAINING_FORMAT_VERSION = 'aegis-treino-v1';

const HEADER = /^\s*aegis[-\s]?treino\b/i;

export const AEGIS_TRAINING_PROMPT = `Você vai transcrever fotos do meu caderno de treino de musculação para um formato fixo. Responda SOMENTE com o bloco de texto, sem explicações, sem markdown e sem crases.

Formato (um bloco por treino; se a foto tiver vários dias, um bloco para cada):
AEGIS-TREINO
data: DD/MM/AAAA
tipo: nome do treino (ex.: Legs, Peito e tríceps)
duracao: HH:MM
1. Nome do exercício: CARGAxREPS, CARGAxREPS
2. Outro exercício: CARGAxREPS

Regras:
- No caderno, a data vem no topo e o tempo entre parênteses é a DURAÇÃO do treino (ex.: (01:30) = 1h30), não o horário.
- Cada série é "carga x repetições" (carga em kg, repetições como número). Ex.: "110 (6) 114 (4)" vira "110x6, 114x4". Se a mesma carga tem várias séries, repita a carga em cada uma: "45 (8, 8)" vira "45x8, 45x8".
- No caderno, "8/9" significa repetições entre 8 e 9. Copie a faixa exatamente como está, no formato "carga x 8/9" (ex.: "45x8/9"). NÃO escolha um valor nem some os números.
- Se não conseguir ler um número com certeza, escreva o melhor palpite seguido de "?" (ex.: "45?x8"). Se não conseguir ler o nome do exercício, escreva "ilegível?" e mantenha a linha.
- Mantenha a numeração e a ordem do caderno. Anotações soltas (ex.: "2 tempos") vão em uma linha "obs: ...".
- Não invente exercício, carga ou repetição que não esteja na foto.`;

export interface AegisParseOutcome {
  readonly entries: TrainingEntry[];
  /** Texto da entrada sem os blocos reconhecidos (para o interpretador geral). */
  readonly rest: string;
}

const pad = (n: number) => String(n).padStart(2, '0');

function parseDate(raw: string): string | null {
  const text = raw.trim();
  let year: number;
  let month: number;
  let day: number;
  const br = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/.exec(text);
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(text);
  if (iso !== null) {
    year = Number(iso[1]);
    month = Number(iso[2]);
    day = Number(iso[3]);
  } else if (br !== null) {
    day = Number(br[1]);
    month = Number(br[2]);
    year = Number(br[3]);
    if (year < 100) year += 2000;
  } else return null;
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  )
    return null;
  return `${year}-${pad(month)}-${pad(day)}`;
}

function parseDurationMinutes(raw: string): number | null {
  const text = raw.trim().toLowerCase();
  let match = /^(\d{1,2}):(\d{2})$/.exec(text);
  if (match !== null) return Number(match[1]) * 60 + Number(match[2]);
  match = /^(\d{1,2})\s*h\s*(\d{1,2})?\s*(?:min)?$/.exec(text);
  if (match !== null) return Number(match[1]) * 60 + Number(match[2] ?? 0);
  match = /^(\d{1,4})\s*(?:min|m)?$/.exec(text);
  return match === null ? null : Number(match[1]);
}

interface ParsedSet {
  readonly kilos: number | null;
  readonly reps: number | null;
  readonly warning: string | null;
}

/** `110x6`, `45 kg x 8`, `45?x8`, `45x8?`, `45x8/9` (faixa: entre 8 e 9). Cargas decimais aceitam vírgula. */
function parseSet(raw: string): ParsedSet {
  const text = raw.trim().toLowerCase().replace(/kg/g, '').replace(/\s+/g, '');
  const match = /^(\d+(?:[.,]\d+)?)(\?)?[x×](\d+(?:\/\d+)?)(\?)?$/.exec(text);
  if (match === null)
    return { kilos: null, reps: null, warning: `série "${raw.trim()}" não entendida` };
  const kilos = Number((match[1] ?? '').replace(',', '.'));
  const repsText = match[3] ?? '';
  const uncertain = match[2] !== undefined || match[4] !== undefined;
  if (repsText.includes('/')) {
    // "8/9" = entre 8 e 9 repetições: o volume usa o menor valor (conservador) e o texto guarda a faixa.
    const [a, b] = repsText.split('/').map(Number) as [number, number];
    if (a > b)
      return {
        kilos,
        reps: null,
        warning: `série "${raw.trim()}" com faixa invertida: conferir, não entra no volume`,
      };
    return {
      kilos,
      reps: a,
      warning: uncertain ? `série "${raw.trim()}" marcada como incerta: conferir` : null,
    };
  }
  const reps = Number(repsText);
  if (uncertain)
    return { kilos, reps, warning: `série "${raw.trim()}" marcada como incerta: conferir` };
  return { kilos, reps, warning: null };
}

const SET_PATTERN = /\d+(?:[.,]\d+)?\??\s*(?:kg)?\s*[x×]\s*\d+(?:\/\d+)?\??/gi;

/** Separa as séries sem confundir a vírgula decimal da carga (60,5 kg) com o separador. */
function splitSets(text: string, exercise: string, warnings: string[]): ParsedSet[] {
  const found = [...text.matchAll(SET_PATTERN)].map((m) => m[0]);
  const leftover = text.replace(SET_PATTERN, '').replace(/[\s,;]/g, '');
  if (leftover !== '' || found.length === 0)
    warnings.push(`${exercise}: séries "${text.trim()}" não entendidas por completo: conferir.`);
  return found.map(parseSet);
}

interface Exercise {
  readonly line: string;
  readonly sets: ParsedSet[];
}

function parseBlock(lines: readonly string[], today: string): TrainingEntry {
  const warnings: string[] = [];
  const doubts: string[] = [];
  let date: string | null = null;
  let type = 'treino';
  let duration: number | null = null;
  let intensity: number | null = null;
  const obs: string[] = [];
  const exercises: Exercise[] = [];

  for (const raw of lines) {
    const line = raw.trim();
    if (line === '') continue;
    const field =
      /^(data|tipo|treino|dura[cç][aã]o|duracao|tempo|intensidade|esfor[cç]o|obs)\s*:\s*(.*)$/i.exec(
        line,
      );
    if (field !== null) {
      const name = (field[1] ?? '')
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '');
      const value = (field[2] ?? '').trim();
      if (name === 'data') {
        date = parseDate(value);
        if (date === null) doubts.push(`Data "${value}" não entendida: usei a de hoje.`);
        else if (date > today) doubts.push(`A data "${value}" está no futuro.`);
      } else if (name === 'tipo' || name === 'treino')
        type = value === '' ? 'treino' : value.slice(0, 80);
      else if (name === 'duracao' || name === 'tempo') {
        duration = parseDurationMinutes(value);
        if (duration === null)
          warnings.push(`Duração "${value}" não entendida: informe os minutos.`);
      } else if (name === 'intensidade' || name === 'esforco') {
        const n = Number(value.replace(/\/10$/, ''));
        if (Number.isInteger(n) && n >= 1 && n <= 10) intensity = n;
        else warnings.push(`Intensidade "${value}" ignorada (use 1 a 10).`);
      } else obs.push(value);
      continue;
    }
    const exercise = /^\s*(\d+)\s*[.)-]\s*(.+?)\s*:\s*(.+)$/.exec(line);
    if (exercise !== null) {
      const name = (exercise[2] ?? '').trim();
      const sets = splitSets(exercise[3] ?? '', name, warnings);
      for (const set of sets) if (set.warning !== null) warnings.push(`${name}: ${set.warning}.`);
      if (/ileg[ií]vel/i.test(name))
        warnings.push(`Exercício ${exercise[1]} com nome ilegível: corrigir.`);
      exercises.push({ line: `${exercise[1]}. ${name}: ${(exercise[3] ?? '').trim()}`, sets });
      continue;
    }
    warnings.push(`Linha não entendida: "${line}".`);
  }

  if (date === null) date = today;
  if (exercises.length === 0) warnings.push('Nenhum exercício encontrado no bloco.');
  if (duration === null && !warnings.some((w) => w.startsWith('Duração')))
    warnings.push('Duração não encontrada: informe os minutos.');

  const volume = Math.round(
    exercises
      .flatMap((e) => e.sets)
      .reduce((sum, s) => (s.kilos !== null && s.reps !== null ? sum + s.kilos * s.reps : sum), 0),
  );
  const body = [`${type} — ${exercises.length} exercício(s)`, ...exercises.map((e) => e.line)];
  if (obs.length > 0) body.push(`obs: ${obs.join(' | ')}`);
  let note = body.join('\n');
  if (note.length > 1000) {
    note = `${note.slice(0, 997)}...`;
    warnings.push('Anotação longa demais: os últimos exercícios foram cortados no texto salvo.');
  }
  return {
    kind: 'training',
    date,
    activityType: type,
    durationMinutes: duration,
    volume: exercises.length === 0 ? null : volume,
    distanceMeters: null,
    intensity,
    note,
    sourceText: lines
      .map((l) => l.trim())
      .filter((l) => l !== '')
      .join('\n'),
    warnings,
    doubts,
  };
}

/** Separa os blocos AEGIS-TREINO do resto do texto e os interpreta. */
export function extractAegisTraining(input: string, today: string): AegisParseOutcome {
  const entries: TrainingEntry[] = [];
  const rest: string[] = [];
  let block: string[] | null = null;
  const flush = () => {
    if (block !== null) entries.push(parseBlock(block, today));
    block = null;
  };
  for (const line of input.split(/\r?\n/)) {
    if (HEADER.test(line)) {
      flush();
      block = [];
      continue;
    }
    if (block !== null) block.push(line);
    else rest.push(line);
  }
  flush();
  return { entries, rest: rest.join('\n') };
}
