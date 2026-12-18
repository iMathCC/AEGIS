import {
  EVENT_TITLE_MAX_LENGTH,
  STUDY_EVENT_TITLE_PREFIX,
  STUDY_TOPIC_MAX_LENGTH,
  createStudySessionRequestSchema,
  studyEventTitle,
} from '@personal-os/shared';
import { describe, expect, it } from 'vitest';
import { topicMaxLength, topicRemaining } from '@/features/studies/topic';

const validBody = (topic: string) => ({
  topic,
  startedAt: '2026-11-23T12:00:00.000Z',
  timezone: 'UTC',
  durationMinutes: 30,
});

describe('limite do tópico na interface de estudos', () => {
  it('usa o mesmo limite do contrato da API', () => {
    expect(topicMaxLength).toBe(STUDY_TOPIC_MAX_LENGTH);
    expect(STUDY_TOPIC_MAX_LENGTH + STUDY_EVENT_TITLE_PREFIX.length).toBe(EVENT_TITLE_MAX_LENGTH);
    expect(topicRemaining('')).toBe(STUDY_TOPIC_MAX_LENGTH);
    expect(topicRemaining('T'.repeat(STUDY_TOPIC_MAX_LENGTH))).toBe(0);
    expect(topicRemaining('T'.repeat(STUDY_TOPIC_MAX_LENGTH + 5))).toBe(0);
  });

  it('o limite exibido aceita no formulário é o mesmo aceito pela API', () => {
    expect(
      createStudySessionRequestSchema.safeParse(validBody('T'.repeat(topicMaxLength))).success,
    ).toBe(true);
    expect(
      createStudySessionRequestSchema.safeParse(validBody('T'.repeat(topicMaxLength + 1))).success,
    ).toBe(false);
    expect(studyEventTitle('T'.repeat(topicMaxLength)).length).toBe(EVENT_TITLE_MAX_LENGTH);
  });
});
