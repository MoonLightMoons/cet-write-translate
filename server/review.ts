import { readFileSync } from 'node:fs';
import Ajv from 'ajv';
import type { Review, ReviewState } from '../shared/practice.ts';

export const reviewSchema = JSON.parse(readFileSync(new URL('../spec/review.schema.json', import.meta.url), 'utf8'));
const validate = new Ajv({ strict: true }).compile<Review>(reviewSchema);

export function parseReview(text: string, file = 'review.json'): ReturnType<typeof validateReview> {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return { state: 'invalid', message: `${file} 的 JSON 格式有误。` };
  }
  return validateReview(data, file);
}

export function validateReview(data: unknown, file = 'review.json'): Exclude<ReviewState, { state: 'pending' }> {
  if (!validate(data)) {
    const first = validate.errors?.[0];
    const location = first?.instancePath || '文件根节点';
    return { state: 'invalid', message: `${file} 不符合批改格式（${location}：${first?.message ?? '无效'}）。` };
  }
  if (data.score && data.score.value > data.score.out_of) {
    return { state: 'invalid', message: `${file} 的分数超过了满分。` };
  }
  if (new Set(data.annotations.map(({ id }) => id)).size !== data.annotations.length) {
    return { state: 'invalid', message: `${file} 中有重复的批注 ID。` };
  }
  for (const annotation of data.annotations) {
    const anchors = annotation.anchors ?? [];
    if (new Set(anchors.map(({ id }) => id)).size !== anchors.length) {
      return { state: 'invalid', message: `批注 ${annotation.id} 中有重复的定位 ID。` };
    }
  }
  return { state: 'ready', review: data };
}
