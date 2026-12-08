export const MAX_PROMPT_LENGTH = 20_000;
export const MAX_ANSWER_LENGTH = 20_000;
export const MAX_EXAMPLE_LENGTH = 20_000;

export interface PracticeSummary {
  id: string;
  title: string;
  attemptCount: number;
}

export type QuestionSortMode = 'recent' | 'title' | 'manual';

export interface QuestionOrder {
  mode: QuestionSortMode;
  ids: string[];
}

export interface SavePractice {
  practiceId?: string;
  prompt: string;
  answer: string;
}

export interface ModelConnection {
  baseUrl: string;
  apiKey: string;
}

export interface ModelReviewRequest extends ModelConnection {
  model: string;
}

export interface PracticeDetail {
  id: string;
  title: string;
  attempts: string[];
  attempt: {
    id: string;
    prompt: string;
    answer: string;
    folder: string;
  };
}

export interface ReviewAnchor {
  id: string;
  file: 'prompt.md' | 'answer.txt';
  quote: string;
  context?: string;
}

export interface ReviewEdit {
  op: 'replace' | 'delete' | 'insert_before' | 'insert_after';
  anchor: string;
  text?: string;
}

export interface ReviewOption {
  label?: string;
  edits: ReviewEdit[];
}

export type Judgment = 'error' | 'suggestion' | 'uncertain' | 'strength';
export type AnnotationKind =
  'grammar' | 'spelling' | 'punctuation' | 'wording' | 'style' | 'structure' |
  'content' | 'task' | 'mistranslation' | 'omission' | 'addition' | 'other';

export interface Annotation {
  id: string;
  kind: AnnotationKind;
  judgment: Judgment;
  note: string;
  anchors?: ReviewAnchor[];
  options?: ReviewOption[];
}

export interface Review {
  version: 1;
  status: 'complete' | 'partial' | 'blocked';
  title?: string;
  task?: 'essay' | 'translation';
  level?: 'CET-4' | 'CET-6';
  summary?: string;
  score?: { value: number; out_of: number; note: string };
  annotations: Annotation[];
  questions?: string[];
}

export type ReviewState =
  | { state: 'pending' }
  | { state: 'invalid'; message: string }
  | { state: 'ready'; review: Review };

export type ReviewReport = { file: string; title: string } & Exclude<ReviewState, { state: 'pending' }>;
