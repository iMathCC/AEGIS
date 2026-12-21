import type { PersonalObservationKind } from '@personal-os/shared';

export interface ObservationKindOption {
  readonly value: PersonalObservationKind;
  readonly label: string;
  readonly help: string;
}

/** Rótulos compartilhados pela captura rápida e pelo histórico completo. */
export const OBSERVATION_KINDS: readonly ObservationKindOption[] = [
  { value: 'executed', label: 'Atividade executada', help: 'Algo que você fez de fato.' },
  {
    value: 'observed_result',
    label: 'Resultado observado',
    help: 'Resultado percebido, ainda não confirmado.',
  },
  {
    value: 'confirmed_result',
    label: 'Resultado confirmado',
    help: 'Resultado verificado com evidência.',
  },
  { value: 'intention', label: 'Intenção', help: 'Intenção declarada; não é execução.' },
  { value: 'planning', label: 'Planejamento', help: 'Plano; não é fato executado.' },
  {
    value: 'inference',
    label: 'Inferência',
    help: 'Hipótese/derivação; exige confidence.',
  },
];
