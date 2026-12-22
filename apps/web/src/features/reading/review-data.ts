import { personalRecordsApi } from '@/lib/api';
import type { ReviewState } from './review';

export interface ReviewData {
  readonly states: ReadonlyMap<string, ReviewState>;
  readonly goal: number | null;
}

export async function loadReviewData(signal: AbortSignal): Promise<ReviewData> {
  const [reviews, goals] = await Promise.all([
    personalRecordsApi.list('reading_review', signal),
    personalRecordsApi.list('reading_goal', signal),
  ]);
  const states = new Map(reviews.map((r) => [r.key, r.data as unknown as ReviewState]));
  const pages = (goals.find((g) => g.key === 'weekly')?.data as { pagesPerWeek?: number })
    ?.pagesPerWeek;
  return { states, goal: pages ?? null };
}
