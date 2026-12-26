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
