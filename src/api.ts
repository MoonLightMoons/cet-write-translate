import type { ModelConnection, ModelReviewRequest, PracticeDetail, PracticeSummary, QuestionOrder, ReviewReport, SavePractice } from '../shared/practice.ts';
import type { SystemFont } from '../shared/fonts.ts';

const base = '/api/practices';
const practiceUrl = (id: string, attempt?: string) => `${base}/${encodeURIComponent(id)}${attempt ? '/' + encodeURIComponent(attempt) : ''}`;

async function request<T>(path: string, body?: object): Promise<T> {
  const response = await fetch(path, {
    cache: 'no-store',
    ...(body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {}),
  });
  if (!response.ok) {
    const error = await response.json().catch(() => null);
    throw new Error(error?.message ?? '无法访问本地练习室。');
  }
  return response.json() as Promise<T>;
}

export const api = {
  fonts: () => request<SystemFont[]>('/api/fonts'),
  list: () => request<PracticeSummary[]>(base),
  order: () => request<QuestionOrder>('/api/question-order'),
  setOrder: (input: QuestionOrder) => request<QuestionOrder>('/api/question-order', input),
  load: (id: string, attempt?: string) => request<PracticeDetail>(practiceUrl(id, attempt)),
  save: (input: SavePractice) => request<PracticeDetail>(base, input),
  remove: (id: string) => request<{ ok: true }>(practiceUrl(id) + '/delete', {}),
  example: (id: string) => request<{ text: string }>(practiceUrl(id) + '/example'),
  saveExample: (id: string, text: string) => request<{ text: string }>(practiceUrl(id) + '/example', { text }),
  reviews: (id: string, attempt: string) => request<ReviewReport[]>(practiceUrl(id, attempt) + '/reviews'),
  models: (input: ModelConnection) => request<string[]>('/api/models', input),
  modelReview: (id: string, attempt: string, input: ModelReviewRequest) =>
    request<ReviewReport>(practiceUrl(id, attempt) + '/model-review', input),
  open: (id: string, attempt: string) => request<{ ok: true }>(practiceUrl(id, attempt) + '/open', {}),
};
