import { randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { copyFile, lstat, mkdir, mkdtemp, open, readdir, rename, rmdir, unlink, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import MarkdownIt from 'markdown-it';
import { MAX_ANSWER_LENGTH, MAX_EXAMPLE_LENGTH, MAX_PROMPT_LENGTH } from '../shared/practice.ts';
import type { PracticeDetail, PracticeSummary, QuestionOrder, Review, ReviewReport, ReviewState, SavePractice } from '../shared/practice.ts';
import { parseReview } from './review.ts';

const questionPattern = /^\d{8}-[a-f0-9]{12}$/;
const attemptPattern = /^\d{6}$/;
const defaultReviewFile = 'review.json';
const namedReviewPattern = /^review\.([\p{L}\p{N}][\p{L}\p{M}\p{N}_-]{0,63})\.json$/u;
const markdown = new MarkdownIt({ html: false });
const maxOriginalBytes = 160_000;
const maxReviewBytes = 768_000;
const exampleFile = 'example.md';
const orderFile = 'question-order.json';
const maxOrderBytes = 512_000;

function validOrder(value: unknown): value is QuestionOrder {
  if (!value || typeof value !== 'object') return false;
  const { mode, ids } = value as Partial<QuestionOrder>;
  return (mode === 'recent' || mode === 'title' || mode === 'manual') && Array.isArray(ids) &&
    ids.every((id) => typeof id === 'string' && questionPattern.test(id)) && new Set(ids).size === ids.length;
}

export class PracticeError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

function missing(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'ENOENT';
}

async function readText(path: string, maxBytes: number): Promise<string> {
  const stat = await lstat(path);
  if (!stat.isFile() || stat.size > maxBytes) throw new Error('Invalid practice file.');
  const handle = await open(path, 'r');
  try {
    const buffer = Buffer.alloc(maxBytes + 1);
    let length = 0;
    while (length < buffer.length) {
      const { bytesRead } = await handle.read(buffer, length, buffer.length - length, length);
      if (bytesRead === 0) break;
      length += bytesRead;
    }
    if (length > maxBytes) throw new Error('Practice file is too large.');
    return new TextDecoder('utf-8', { fatal: true }).decode(buffer.subarray(0, length));
  } finally {
    await handle.close();
  }
}

export function practiceTitle(prompt: string): string {
  const tokens = markdown.parse(prompt, {});
  const headingIndex = tokens.findIndex(({ type }) => type === 'heading_open');
  const token = headingIndex >= 0 ? tokens[headingIndex + 1] : tokens.find(({ type }) => type === 'inline');
  const line = token?.children?.map(({ content, type }) =>
    type === 'text' || type === 'code_inline' || type === 'image' ? content : /break$/.test(type) ? '\n' : '',
  ).join('').split('\n').find((value) => value.trim())?.trim();
  const title = line || prompt.split('\n').find((value) => value.trim())?.trim() || '未命名题目';
  const chars = [...title];
  return chars.length > 56 ? `${chars.slice(0, 56).join('')}…` : title;
}

export class PracticeStore {
  readonly root: string;
  private writeTail: Promise<unknown> = Promise.resolve();

  constructor(directory: string) {
    this.root = resolve(directory);
  }

  async init(): Promise<void> {
    await mkdir(this.root, { recursive: true });
    for (const name of ['AGENTS.md', 'review.schema.json']) {
      try {
        await copyFile(new URL(`../spec/${name}`, import.meta.url), join(this.root, name), constants.COPYFILE_EXCL);
      } catch (error) {
        if (!(typeof error === 'object' && error && 'code' in error && error.code === 'EEXIST')) throw error;
      }
    }
  }

  private async questionFolder(id: string): Promise<string> {
    if (!questionPattern.test(id)) throw new PracticeError('找不到这道题。', 404);
    const folder = join(this.root, id);
    try {
      if ((await lstat(folder)).isDirectory()) return folder;
    } catch (error) {
      if (!missing(error)) throw error;
    }
    throw new PracticeError('找不到这道题。', 404);
  }

  private async attempts(folder: string): Promise<string[]> {
    return (await readdir(folder, { withFileTypes: true }))
      .filter((entry) => entry.isDirectory() && attemptPattern.test(entry.name))
      .map((entry) => entry.name).sort();
  }

  async attemptFolder(practiceId: string, attemptId: string): Promise<string> {
    if (!attemptPattern.test(attemptId)) throw new PracticeError('找不到这轮作答。', 404);
    const folder = join(await this.questionFolder(practiceId), attemptId);
    try {
      if ((await lstat(folder)).isDirectory()) return folder;
    } catch (error) {
      if (!missing(error)) throw error;
    }
    throw new PracticeError('找不到这轮作答。', 404);
  }

  async list(): Promise<PracticeSummary[]> {
    const directories = (await readdir(this.root, { withFileTypes: true }))
      .filter((entry) => entry.isDirectory() && questionPattern.test(entry.name));
    const entries = await Promise.all(directories.map(async ({ name }) => {
      try {
        const folder = await this.questionFolder(name);
        const attempts = await this.attempts(folder);
        const latest = attempts.at(-1);
        if (!latest) return null;
        const path = join(folder, latest, 'prompt.md');
        const prompt = await readText(path, maxOriginalBytes);
        const waiting = attempts.length === 1 && latest === '000001' &&
          !(await readText(join(folder, latest, 'answer.txt'), maxOriginalBytes)).trim();
        return { id: name, title: practiceTitle(prompt), attemptCount: waiting ? 0 : attempts.length, time: (await lstat(path)).mtimeMs };
      } catch (error) {
        if (missing(error) || (error instanceof PracticeError && error.status === 404)) return null;
        throw error;
      }
    }));
    const order = await this.order();
    const ranks = new Map(order.ids.map((id, index) => [id, index]));
    const byRecent = (a: NonNullable<(typeof entries)[number]>, b: NonNullable<(typeof entries)[number]>) =>
      b.time - a.time || b.id.localeCompare(a.id);
    return entries.filter((entry) => entry !== null).sort((a, b) => {
      if (order.mode === 'title') return a.title.localeCompare(b.title, 'zh-CN', { numeric: true }) || byRecent(a, b);
      if (order.mode === 'manual') {
        return (ranks.get(a.id) ?? Infinity) - (ranks.get(b.id) ?? Infinity) || a.id.localeCompare(b.id);
      }
      return byRecent(a, b);
    })
      .map(({ id, title, attemptCount }) => ({ id, title, attemptCount }));
  }

  async order(): Promise<QuestionOrder> {
    try {
      const data: unknown = JSON.parse(await readText(join(this.root, orderFile), maxOrderBytes));
      if (validOrder(data)) return data;
    } catch {
      // A missing or unreadable preference must not hide the questions.
    }
    return { mode: 'recent', ids: [] };
  }

  setOrder(input: unknown): Promise<QuestionOrder> {
    return this.enqueueWrite(async () => {
      if (!validOrder(input)) throw new PracticeError('题目排序格式无效。', 400);
      const order = { mode: input.mode, ids: input.ids };
      const text = JSON.stringify(order, null, 2) + '\n';
      if (Buffer.byteLength(text) > maxOrderBytes) throw new PracticeError('题目排序数据过大。', 400);
      const temp = join(this.root, `.question-order-${randomUUID()}.tmp`);
      try {
        await writeFile(temp, text, { flag: 'wx' });
        await rename(temp, join(this.root, orderFile));
      } finally {
        await unlink(temp).catch(() => undefined);
      }
      return order;
    });
  }

  async detail(id: string, attemptId?: string): Promise<PracticeDetail> {
    const parent = await this.questionFolder(id);
    const attempts = await this.attempts(parent);
    const selected = attemptId ?? attempts.at(-1);
    if (!selected || !attempts.includes(selected)) throw new PracticeError('找不到这轮作答。', 404);
    const folder = await this.attemptFolder(id, selected);
    const [prompt, answer] = await Promise.all([
      readText(join(folder, 'prompt.md'), maxOriginalBytes),
      readText(join(folder, 'answer.txt'), maxOriginalBytes),
    ]);
    return { id, title: practiceTitle(prompt), attempts, attempt: { id: selected, prompt, answer, folder } };
  }

  private enqueueWrite<T>(write: () => Promise<T>): Promise<T> {
    const writing = this.writeTail.then(write);
    this.writeTail = writing.catch(() => undefined);
    return writing;
  }

  save(input: SavePractice): Promise<PracticeDetail> {
    return this.enqueueWrite(() => this.writeAttempt(input));
  }

  async example(id: string): Promise<{ text: string }> {
    const folder = await this.questionFolder(id);
    try {
      const text = await readText(join(folder, exampleFile), MAX_EXAMPLE_LENGTH * 4 + 3);
      if (text.length > MAX_EXAMPLE_LENGTH) throw new Error('Example is too long.');
      return { text };
    } catch (error) {
      if (missing(error)) return { text: '' };
      throw new PracticeError(`无法读取 ${exampleFile}。请检查文件大小、权限和 UTF-8 编码。`, 409);
    }
  }

  saveExample(id: string, input: unknown): Promise<{ text: string }> {
    return this.enqueueWrite(async () => {
      const text = input && typeof input === 'object' && 'text' in input ? input.text : undefined;
      if (typeof text !== 'string') throw new PracticeError('请提供范文文本。', 400);
      if (text.length > MAX_EXAMPLE_LENGTH) throw new PracticeError('范文太长。', 400);
      const folder = await this.questionFolder(id);
      const temp = join(folder, `.example-${randomUUID()}.tmp`);
      const content = text.trim() ? text : '';
      try {
        await writeFile(temp, content, { flag: 'wx' });
        await rename(temp, join(folder, exampleFile));
      } finally {
        await unlink(temp).catch(() => undefined);
      }
      return { text: content };
    });
  }

  remove(id: string): Promise<void> {
    return this.enqueueWrite(async () => {
      const folder = await this.questionFolder(id);
      const trash = join(this.root, '.trash');
      await mkdir(trash, { recursive: true });
      if (!(await lstat(trash)).isDirectory()) throw new PracticeError('回收目录不可用。', 409);
      const destination = join(trash, id);
      try {
        await lstat(destination);
        throw new PracticeError('回收目录已存在同名题目，请先移走该目录。', 409);
      } catch (error) {
        if (!missing(error)) throw error;
      }
      await rename(folder, destination);
    });
  }

  private async writeAttempt(input: SavePractice): Promise<PracticeDetail> {
    if (!input || typeof input.prompt !== 'string' || typeof input.answer !== 'string' ||
        (input.practiceId !== undefined && typeof input.practiceId !== 'string')) {
      throw new PracticeError('请提供题面和英文答案。', 400);
    }
    if (!input.prompt.trim()) throw new PracticeError('请填写题面。', 400);
    if (input.prompt.length > MAX_PROMPT_LENGTH || input.answer.length > MAX_ANSWER_LENGTH) {
      throw new PracticeError('题面或答案太长。', 400);
    }
    const id = input.practiceId ?? `${new Date().toISOString().slice(0, 10).replaceAll('-', '')}-${randomUUID().replaceAll('-', '').slice(0, 12)}`;
    const newQuestion = input.practiceId === undefined;
    const parent = newQuestion ? join(this.root, id) : await this.questionFolder(id);
    if (newQuestion) await mkdir(parent);
    let temp: string | undefined;
    let saved = false;
    try {
      const attempts = await this.attempts(parent);
      const previous = attempts.at(-1);
      const waiting = attempts.length === 1 && previous === '000001' &&
        !(await readText(join(parent, previous, 'answer.txt'), maxOriginalBytes)).trim();
      if (!newQuestion && !waiting && !input.answer.trim()) {
        throw new PracticeError('请填写英文答案。', 400);
      }
      const next = Number(previous ?? 0) + 1;
      if (!waiting && next > 999_999) throw new PracticeError('这道题的作答轮数已达到上限。', 409);
      const attemptId = waiting ? '000001' : String(next).padStart(6, '0');
      temp = await mkdtemp(join(parent, '.saving-'));
      await writeFile(join(temp, 'prompt.md'), input.prompt, { flag: 'wx' });
      await writeFile(join(temp, 'answer.txt'), input.answer.trim() ? input.answer : '', { flag: 'wx' });
      if (waiting) {
        // The first round is a mutable question draft until an answer is saved.
        // Commit the answer last so an interrupted save still leaves an unattempted question.
        const folder = join(parent, attemptId);
        await rename(join(temp, 'prompt.md'), join(folder, 'prompt.md'));
        await rename(join(temp, 'answer.txt'), join(folder, 'answer.txt'));
        await rmdir(temp);
      } else {
        await rename(temp, join(parent, attemptId));
      }
      saved = true;
      return await this.detail(id, attemptId);
    } finally {
      if (!saved) {
        if (temp) {
          await Promise.allSettled(['prompt.md', 'answer.txt'].map((name) => unlink(join(temp!, name))));
          await rmdir(temp).catch(() => undefined);
        }
        if (newQuestion) await rmdir(parent).catch(() => undefined);
      }
    }
  }

  async review(id: string, attemptId: string): Promise<ReviewState> {
    return this.readReview(await this.attemptFolder(id, attemptId), defaultReviewFile);
  }

  async reviews(id: string, attemptId: string): Promise<ReviewReport[]> {
    const folder = await this.attemptFolder(id, attemptId);
    const files = (await readdir(folder, { withFileTypes: true })).filter((entry) => entry.isFile())
      .map(({ name }) => name).sort();
    const reports: ReviewReport[] = [];
    for (const file of files) {
      const title = file === defaultReviewFile ? '默认批改' : namedReviewPattern.exec(file)?.[1];
      if (!title) continue;
      const state = await this.readReview(folder, file);
      if (state.state === 'pending') continue;
      const report = { file, title: state.state === 'ready' ? state.review.title ?? title : title, ...state };
      if (file === defaultReviewFile) reports.unshift(report);
      else reports.push(report);
    }
    return reports;
  }

  saveModelReview(id: string, attemptId: string, review: Review): Promise<ReviewReport> {
    return this.enqueueWrite(() => this.writeModelReview(id, attemptId, review));
  }

  private async writeModelReview(id: string, attemptId: string, review: Review): Promise<ReviewReport> {
    const folder = await this.attemptFolder(id, attemptId);
    const stamp = new Date().toISOString().slice(0, 19).replace(/[-:]/g, '').replace('T', '-');
    const name = `模型批改-${stamp}-${randomUUID()}`;
    const file = `review.${name}.json`;
    const text = JSON.stringify(review, null, 2) + '\n';
    if (Buffer.byteLength(text) > maxReviewBytes) throw new PracticeError('模型返回的批改报告过大。', 502);
    const temp = join(folder, `.${file}.tmp`);
    await writeFile(temp, text, { flag: 'wx' });
    try {
      await rename(temp, join(folder, file));
    } finally {
      await unlink(temp).catch(() => undefined);
    }
    return { file, title: review.title ?? name, state: 'ready', review };
  }

  private async readReview(folder: string, file: string): Promise<ReviewState> {
    try {
      return parseReview(await readText(join(folder, file), maxReviewBytes), file);
    } catch (error) {
      if (missing(error)) return { state: 'pending' };
      return { state: 'invalid', message: `无法读取 ${file}。请检查文件大小、权限和 UTF-8 编码。` };
    }
  }
}
