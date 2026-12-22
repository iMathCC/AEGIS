import type { HealthKey } from './parse';

export interface HealthDef {
  readonly key: HealthKey;
  readonly label: string;
  /** Unidade de armazenamento (a API só guarda inteiros). */
  readonly unit: string;
  readonly valueKind: 'integer' | 'scale';
}

export const HEALTH_DEFS: Readonly<Record<HealthKey, HealthDef>> = {
  peso: { key: 'peso', label: 'Peso', unit: 'g', valueKind: 'integer' },
  sono: { key: 'sono', label: 'Sono', unit: 'min', valueKind: 'integer' },
  agua: { key: 'agua', label: 'Água', unit: 'ml', valueKind: 'integer' },
  passos: { key: 'passos', label: 'Passos', unit: 'passos', valueKind: 'integer' },
  humor: { key: 'humor', label: 'Humor', unit: 'escala 1-10', valueKind: 'scale' },
  energia: { key: 'energia', label: 'Energia', unit: 'escala 1-10', valueKind: 'scale' },
  fc_repouso: { key: 'fc_repouso', label: 'FC de repouso', unit: 'bpm', valueKind: 'integer' },
};

const decimal = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 });

/** Valor armazenado → texto humano ("72,5 kg", "7h30", "2,5 L"). Chaves desconhecidas ficam cruas. */
export function formatHealthValue(key: string, value: number): string {
  switch (key) {
    case 'peso':
      return `${decimal.format(value / 1000)} kg`;
    case 'sono': {
      const hours = Math.floor(value / 60);
      const minutes = value % 60;
      return minutes === 0 ? `${hours}h` : `${hours}h${String(minutes).padStart(2, '0')}`;
    }
    case 'agua':
      return value >= 1000 ? `${decimal.format(value / 1000)} L` : `${value} ml`;
    case 'passos':
      return decimal.format(value);
    case 'humor':
    case 'energia':
      return `${value}/10`;
    case 'fc_repouso':
      return `${value} bpm`;
    default:
      return String(value);
  }
}

export function healthLabel(key: string): string {
  return (HEALTH_DEFS as Record<string, HealthDef | undefined>)[key]?.label ?? key;
}
