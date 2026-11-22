import type { PracticeDetail, PracticeSummary, ReviewReport, SavePractice } from '../shared/practice.ts';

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
  list: () => request<PracticeSummary[]>(base),
  load: (id: string, attempt?: string) => request<PracticeDetail>(practiceUrl(id, attempt)),
  save: (input: SavePractice) => request<PracticeDetail>(base, input),
  reviews: (id: string, attempt: string) => request<ReviewReport[]>(practiceUrl(id, attempt) + '/reviews'),
  open: (id: string, attempt: string) => request<{ ok: true }>(practiceUrl(id, attempt) + '/open', {}),
};
