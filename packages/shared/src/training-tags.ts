/** Etiquetas de treino. A atividade segue como texto livre no registro; a etiqueta é derivada. */
export const TRAINING_TAGS = [
  'upper',
  'lower',
  'push',
  'pull',
  'legs',
  'full_body',
  'cardio',
] as const;
export type TrainingTag = (typeof TRAINING_TAGS)[number];

export const TRAINING_TAG_LABEL: Record<TrainingTag, string> = {
  upper: 'Upper',
  lower: 'Lower',
  push: 'Push',
  pull: 'Pull',
  legs: 'Legs',
  full_body: 'Full body',
  cardio: 'Cardio',
};

const WORDS: Readonly<Record<string, readonly TrainingTag[]>> = {
  upper: ['upper'],
  superior: ['upper'],
  superiores: ['upper'],
  lower: ['lower'],
  inferior: ['lower'],
  inferiores: ['lower'],
  push: ['push'],
  empurrar: ['push'],
  pull: ['pull'],
  puxar: ['pull'],
  // Treino de pernas do PPL também conta para a meta de lower.
  legs: ['legs', 'lower'],
  leg: ['legs', 'lower'],
  pernas: ['legs', 'lower'],
  perna: ['legs', 'lower'],
  fullbody: ['full_body'],
  cardio: ['cardio'],
  corrida: ['cardio'],
  esteira: ['cardio'],
  bicicleta: ['cardio'],
  bike: ['cardio'],
  caminhada: ['cardio'],
  natacao: ['cardio'],
  eliptico: ['cardio'],
  escada: ['cardio'],
};

/** Etiquetas de uma atividade: "Lower + cardio" vira lower e cardio; o que não reconhece, nada. */
export function trainingTags(activityType: string): readonly TrainingTag[] {
  const plain = activityType
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/full[\s-]*body|corpo\s+inteiro/gu, 'fullbody');
  const found = new Set(plain.split(/[^a-z]+/u).flatMap((word) => WORDS[word] ?? []));
  return TRAINING_TAGS.filter((tag) => found.has(tag));
}
