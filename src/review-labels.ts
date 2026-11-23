import type { AnnotationKind, Judgment, Review } from '../shared/practice.ts';

export const judgmentLabel: Record<Judgment, string> = {
  error: '明确错误', suggestion: '优化建议', uncertain: '待确认项', strength: '可取之处',
};
export const kindLabel: Record<AnnotationKind, string> = {
  grammar: '语法', spelling: '拼写', punctuation: '标点', wording: '用词', style: '表达',
  structure: '结构', content: '内容', task: '题目要求', mistranslation: '误译',
  omission: '漏译', addition: '增译', other: '其他',
};
export const reviewStatus: Record<Review['status'], string> = {
  complete: '批改完成', partial: '部分完成', blocked: '待补充',
};
export const taskLabel: Record<NonNullable<Review['task']>, string> = {
  essay: '作文', translation: '汉译英',
};
