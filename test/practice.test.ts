import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdir, mkdtemp, readFile, rm, utimes, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import { MAX_EXAMPLE_LENGTH } from '../shared/practice.ts';
import { makeHttpServer } from '../server/http.ts';
import { PracticeStore } from '../server/store.ts';

async function temporaryStore(t: TestContext) {
  const folder = await mkdtemp(join(tmpdir(), 'cet-write-translate-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const store = new PracticeStore(folder);
  await store.init();
  return store;
}

async function listen(t: TestContext, server: Server) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  return `http://127.0.0.1:${address.port}`;
}

test('a revision creates its own immutable snapshot under the same question', async (t) => {
  const store = await temporaryStore(t);
  const first = await store.save({ prompt: '# **校园**\r\n\r\nDiscuss...', answer: '  We go.\r\n' });
  assert.equal(first.title, '校园');
  assert.equal(await readFile(join(first.attempt.folder, 'prompt.md'), 'utf8'), '# **校园**\r\n\r\nDiscuss...');
  assert.equal(await readFile(join(first.attempt.folder, 'answer.txt'), 'utf8'), '  We go.\r\n');
  await Promise.all([
    store.save({ practiceId: first.id, prompt: '# A new title', answer: 'We went.' }),
    store.save({ practiceId: first.id, prompt: '# A new title', answer: 'We shall go.' }),
  ]);
  const latest = await store.detail(first.id);
  assert.equal(latest.attempt.answer, 'We shall go.');
  assert.deepEqual(latest.attempts, ['000001', '000002', '000003']);
  assert.equal((await store.detail(first.id, first.attempt.id)).attempt.answer, first.attempt.answer);
  assert.deepEqual(await store.list(), [{ id: first.id, title: 'A new title', attemptCount: 3 }]);
  assert.match(await readFile(join(store.root, 'AGENTS.md'), 'utf8'), /review\.json/);
});

test('imported questions with no answer become the first completed round when answered', async (t) => {
  const store = await temporaryStore(t);
  const id = '20261207-a1b2c3d4e5f6';
  const folder = join(store.root, id, '000001');
  await mkdir(folder, { recursive: true });
  await writeFile(join(folder, 'prompt.md'), '# 中文题目\n\n请翻译。');
  await writeFile(join(folder, 'answer.txt'), '');
  const external = await store.detail(id);
  assert.equal(external.attempt.answer, '');
  assert.deepEqual(await store.list(), [{ id, title: '中文题目', attemptCount: 0 }]);

  const url = await listen(t, makeHttpServer({ store, dist: store.root, async openFolder() {} }).server);
  const post = (path: string, body: object) => fetch(url + path, {
    method: 'POST', headers: { origin: url, 'content-type': 'application/json' }, body: JSON.stringify(body),
  });
  const imported = await post('/api/practices', { prompt: '# Imported essay', answer: '' });
  assert.equal(imported.status, 201);
  const pending = await imported.json();
  assert.equal(pending.attempt.answer, '');
  assert.deepEqual(await readFile(join(pending.attempt.folder, 'answer.txt'), 'utf8'), '');
  assert.equal((await store.list()).find((entry) => entry.id === pending.id)?.attemptCount, 0);
  const reviewPath = `/api/practices/${pending.id}/000001/model-review`;
  const blocked = await post(reviewPath, {});
  assert.equal(blocked.status, 400);
  assert.match((await blocked.json()).message, /先保存英文答案/);

  const updated = await store.save({ practiceId: pending.id, prompt: '# Revised prompt', answer: '  ' });
  assert.deepEqual(updated.attempts, ['000001']);
  assert.equal(updated.attempt.answer, '');
  const completed = await store.save({ practiceId: pending.id, prompt: updated.attempt.prompt, answer: 'My first answer.' });
  assert.deepEqual(completed.attempts, ['000001']);
  assert.equal(completed.attempt.folder, pending.attempt.folder);
  assert.equal(completed.attempt.answer, 'My first answer.');
  assert.equal((await store.list()).find((entry) => entry.id === pending.id)?.attemptCount, 1);
  await assert.rejects(store.save({ practiceId: pending.id, prompt: '题面', answer: '' }), /请填写英文答案/);
  const revised = await store.save({ practiceId: pending.id, prompt: updated.attempt.prompt, answer: 'My revised answer.' });
  assert.deepEqual(revised.attempts, ['000001', '000002']);
  assert.equal((await store.detail(pending.id, '000001')).attempt.answer, 'My first answer.');
});

test('review files can arrive independently and are validated for that attempt', async (t) => {
  const store = await temporaryStore(t);
  const first = await store.save({ prompt: '# 翻译\n\n这本书于 2019 年出版。', answer: 'The book was published.' });
  const pointer = [first.id, first.attempt.id] as const;
  const path = join(first.attempt.folder, 'review.json');
  assert.deepEqual(await store.review(...pointer), { state: 'pending' });
  await writeFile(path, '{');
  assert.equal((await store.review(...pointer)).state, 'invalid');
  await writeFile(path, JSON.stringify({ version: 1, status: 'blocked', annotations: [] }));
  assert.equal((await store.review(...pointer)).state, 'invalid');
  const instructions = await readFile(join(store.root, 'AGENTS.md'), 'utf8');
  const fence = String.fromCharCode(96).repeat(3);
  const sample = JSON.parse(instructions.split(fence + 'json')[1].split(fence)[0]);
  await writeFile(path, '\uFEFF' + JSON.stringify(sample));
  assert.deepEqual(await store.review(...pointer), { state: 'ready', review: sample });
  const next = await store.save({ practiceId: first.id, prompt: first.attempt.prompt, answer: 'The book was published in 2019.' });
  assert.deepEqual(await store.review(first.id, next.attempt.id), { state: 'pending' });
  assert.deepEqual(await store.reviews(first.id, next.attempt.id), []);

  const named = { ...sample, summary: '另一份批改' };
  await Promise.all([
    writeFile(join(first.attempt.folder, 'review.语法专项.json'), JSON.stringify(named)),
    writeFile(join(first.attempt.folder, 'review.broken.json'), '{'),
    writeFile(join(first.attempt.folder, 'review.temp.json.part'), JSON.stringify(sample)),
    writeFile(join(first.attempt.folder, 'unrelated.json'), JSON.stringify(sample)),
  ]);
  assert.deepEqual(await store.reviews(...pointer), [
    { file: 'review.json', title: '默认批改', state: 'ready', review: sample },
    { file: 'review.broken.json', title: 'broken', state: 'invalid', message: 'review.broken.json 的 JSON 格式有误。' },
    { file: 'review.语法专项.json', title: '语法专项', state: 'ready', review: named },
  ]);
});

test('a Markdown example belongs to the question and can be edited independently of attempts', async (t) => {
  const store = await temporaryStore(t);
  const prompt = '# 请翻译';
  const first = await store.save({ prompt, answer: '' });
  const exampleFile = join(store.root, first.id, 'example.md');
  const url = await listen(t, makeHttpServer({ store, dist: store.root, async openFolder() {} }).server);
  const endpoint = `${url}/api/practices/${first.id}/example`;
  const update = (body: object) => fetch(endpoint, {
    method: 'POST', headers: { origin: url, 'content-type': 'application/json' }, body: JSON.stringify(body),
  });
  assert.deepEqual(await (await fetch(endpoint)).json(), { text: '' });
  const example = 'A **reference translation**.\n\n来源：课程讲义。';
  await writeFile(exampleFile, example);
  assert.deepEqual(await (await fetch(endpoint)).json(), { text: example });
  assert.equal((await update({ text: 'x'.repeat(MAX_EXAMPLE_LENGTH + 1) })).status, 400);
  assert.equal(await readFile(exampleFile, 'utf8'), example);
  assert.equal((await update({ text: 1 })).status, 400);
  assert.equal((await update({ text: 'A revised example.' })).status, 200);
  assert.equal(await readFile(exampleFile, 'utf8'), 'A revised example.');
  assert.deepEqual(await store.detail(first.id), first);
  await store.save({ practiceId: first.id, prompt, answer: 'My translation.' });
  await store.save({ practiceId: first.id, prompt, answer: 'My revised translation.' });
  assert.deepEqual(await (await fetch(endpoint)).json(), { text: 'A revised example.' });
  assert.equal((await store.detail(first.id, '000001')).attempt.answer, 'My translation.');
  assert.equal((await update({ text: '' })).status, 200);
  assert.deepEqual(await store.example(first.id), { text: '' });
  await writeFile(exampleFile, Buffer.from([0xff]));
  assert.equal((await fetch(endpoint)).status, 409);
  assert.equal((await fetch(`${url}/api/practices/${first.id}`)).status, 200);
  await store.remove(first.id);
  assert.equal((await fetch(endpoint)).status, 404);
  assert.deepEqual(await readFile(join(store.root, '.trash', first.id, 'example.md')), Buffer.from([0xff]));
});

test('deleting a question moves every round and review to a recoverable directory', async (t) => {
  const store = await temporaryStore(t);
  const first = await store.save({ prompt: '# 要删除的题目', answer: 'First answer.' });
  const second = await store.save({ practiceId: first.id, prompt: first.attempt.prompt, answer: 'Second answer.' });
  const other = await store.save({ prompt: '# 保留的题目', answer: '' });
  const review = JSON.stringify({ version: 1, status: 'complete', annotations: [] });
  await writeFile(join(first.attempt.folder, 'review.json'), review);
  const url = await listen(t, makeHttpServer({ store, dist: store.root, async openFolder() {} }).server);
  const endpoint = `${url}/api/practices/${first.id}/delete`;
  const remove = (origin: string) => fetch(endpoint, {
    method: 'POST', headers: { origin, 'content-type': 'application/json' }, body: '{}',
  });
  assert.equal((await remove('https://example.com')).status, 403);
  assert.equal((await remove(url)).status, 200);
  assert.deepEqual(await store.list(), [{ id: other.id, title: other.title, attemptCount: 0 }]);
  assert.equal((await fetch(`${url}/api/practices/${first.id}`)).status, 404);
  const recovered = join(store.root, '.trash', first.id);
  assert.equal(await readFile(join(recovered, '000001', 'answer.txt'), 'utf8'), first.attempt.answer);
  assert.equal(await readFile(join(recovered, '000001', 'review.json'), 'utf8'), review);
  assert.equal(await readFile(join(recovered, '000002', 'answer.txt'), 'utf8'), second.attempt.answer);
  assert.equal((await remove(url)).status, 404);
  await assert.rejects(store.remove('../'), /找不到这道题/);
});

test('question sorting persists across restarts and keeps new questions after the manual order', async (t) => {
  const store = await temporaryStore(t);
  const b = await store.save({ prompt: '# B', answer: 'Answer B.' });
  const a = await store.save({ prompt: '# A', answer: '' });
  const c = await store.save({ prompt: '# C', answer: 'Answer C.' });
  await utimes(join(b.attempt.folder, 'prompt.md'), 30, 30);
  await utimes(join(a.attempt.folder, 'prompt.md'), 10, 10);
  await utimes(join(c.attempt.folder, 'prompt.md'), 20, 20);
  const ids = async (source = store) => (await source.list()).map((item) => item.id);
  assert.deepEqual(await ids(), [b.id, c.id, a.id]);
  const url = await listen(t, makeHttpServer({ store, dist: store.root, async openFolder() {} }).server);
  const endpoint = `${url}/api/question-order`;
  const setOrder = (body: object, origin = url) => fetch(endpoint, {
    method: 'POST', headers: { origin, 'content-type': 'application/json' }, body: JSON.stringify(body),
  });
  assert.equal((await setOrder({ mode: 'title', ids: [] }, 'https://example.com')).status, 403);
  assert.equal((await setOrder({ mode: 'invalid', ids: [] })).status, 400);
  assert.equal((await setOrder({ mode: 'manual', ids: [a.id, a.id] })).status, 400);
  assert.equal((await setOrder({ mode: 'title', ids: [] })).status, 200);
  assert.deepEqual(await ids(), [a.id, b.id, c.id]);
  const manual = { mode: 'manual', ids: [c.id, a.id, b.id] };
  assert.equal((await setOrder(manual)).status, 200);
  assert.deepEqual(await (await fetch(endpoint)).json(), manual);
  assert.deepEqual(await ids(new PracticeStore(store.root)), manual.ids);
  const d = await store.save({ prompt: '# D', answer: '' });
  await store.save({ practiceId: c.id, prompt: '# C edited', answer: 'Revised.' });
  assert.deepEqual(await ids(), [...manual.ids, d.id]);
  await store.remove(a.id);
  assert.deepEqual(await ids(), [c.id, b.id, d.id]);
  assert.equal((await setOrder({ ...manual, mode: 'recent' })).status, 200);
  assert.equal((await setOrder(manual)).status, 200);
  assert.deepEqual(await ids(), [c.id, b.id, d.id]);
});

test('HTTP cannot save from another origin or read arbitrary disk paths', async (t) => {
  const store = await temporaryStore(t);
  const opened: string[] = [];
  const { server } = makeHttpServer({ store, dist: store.root, async openFolder(path) { opened.push(path); } });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise<void>((resolve, reject) =>
    server.close((error) => error ? reject(error) : resolve())));
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const url = `http://127.0.0.1:${address.port}`;
  const endpoint = url + '/api/practices';
  const payload = JSON.stringify({ prompt: '# A prompt', answer: 'An answer.' });
  const post = (target: string, origin: string, body: string) =>
    fetch(target, { method: 'POST', headers: { origin, 'content-type': 'application/json' }, body });
  assert.equal((await post(endpoint, 'https://example.com', payload)).status, 403);
  assert.deepEqual(await (await fetch(endpoint)).json(), []);
  assert.equal((await post(endpoint, url, '{"prompt":"","answer":""}')).status, 400);
  const created = await post(endpoint, url, payload);
  assert.equal(created.status, 201);
  const practice = await created.json();
  const saved = endpoint + '/' + practice.id + '/' + practice.attempt.id;
  assert.equal((await fetch(saved)).status, 200);
  assert.deepEqual(await (await fetch(saved + '/reviews')).json(), []);
  assert.equal((await fetch(saved + '/answer.txt')).status, 404);
  assert.equal((await fetch(url + '/AGENTS.md')).status, 404);
  assert.equal((await post(saved + '/open', url, '{}')).status, 200);
  assert.deepEqual(opened, [practice.attempt.folder]);
});

test('model review sends only the saved attempt and publishes a validated report alongside existing files', async (t) => {
  const store = await temporaryStore(t);
  const first = await store.save({ prompt: '# 翻译\n\n这本书于 2019 年出版。', answer: 'The book was published.' });
  const next = await store.save({ practiceId: first.id, prompt: first.attempt.prompt, answer: 'The book was published in 2019.' });
  const previous = { version: 1, status: 'complete', annotations: [], summary: '已有批改' };
  await writeFile(join(first.attempt.folder, 'review.json'), JSON.stringify(previous));
  const generated = { ...previous, title: '漏译出版年份', summary: '漏译年份。', score: { value: 11, out_of: 15, note: '主要意思准确，但遗漏关键信息。' } };
  const key = 'test-key-not-for-storage';
  const calls: { path?: string; method?: string; auth?: string; body: string }[] = [];
  const provider = await listen(t, createServer(async (req, res) => {
    req.setEncoding('utf8');
    let body = '';
    for await (const chunk of req) body += chunk;
    calls.push({ path: req.url, method: req.method, auth: req.headers.authorization, body });
    res.setHeader('content-type', 'application/json');
    if (req.url === '/compat/v1/models') {
      res.end(JSON.stringify({ data: [{ id: 'grading-model' }, { id: 'bad-model' }, { id: 'grading-model' }] }));
    } else if (req.url === '/compat/v1/chat/completions') {
      const { model } = JSON.parse(body);
      const review = { ...generated, title: model === 'untitled-model' ? undefined : `  ${generated.title}\n` };
      const content = model === 'bad-model' ? '不是报告' : '```json\n' + JSON.stringify(review) + '\n```';
      res.end(JSON.stringify({ choices: [{ message: { content }, finish_reason: 'stop' }] }));
    } else {
      res.writeHead(302, { location: '/compat/v1/models' }).end();
    }
  }));
  const url = await listen(t, makeHttpServer({ store, dist: store.root, async openFolder() {} }).server);
  const request = (path: string, body: object, origin = url) => fetch(url + path, {
    method: 'POST', headers: { origin, 'content-type': 'application/json' }, body: JSON.stringify(body),
  });
  const config = { baseUrl: provider + '/compat/v1/', apiKey: key };
  assert.equal((await request('/api/models', config, 'https://example.com')).status, 403);
  assert.equal(calls.length, 0);
  const models = await request('/api/models', config);
  assert.deepEqual(await models.json(), ['bad-model', 'grading-model']);
  assert.deepEqual(calls[0], { path: '/compat/v1/models', method: 'GET', auth: `Bearer ${key}`, body: '' });

  const endpoint = `/api/practices/${first.id}/${first.attempt.id}/model-review`;
  const response = await request(endpoint, { ...config, model: 'grading-model', answer: 'Unsaved draft' });
  assert.equal(response.status, 201);
  const report = await response.json();
  const sent = JSON.parse(calls[1].body);
  assert.equal(calls[1].path, '/compat/v1/chat/completions');
  assert.equal(calls[1].auth, `Bearer ${key}`);
  assert.equal(sent.model, 'grading-model');
  assert.match(sent.messages.find(({ role }: { role: string }) => role === 'system').content, /填写 title/);
  assert.deepEqual(JSON.parse(sent.messages.find(({ role }: { role: string }) => role === 'user').content), {
    prompt: first.attempt.prompt, answer: first.attempt.answer,
  });
  assert.ok(!calls[1].body.includes(key));
  assert.equal(report.title, generated.title);
  assert.deepEqual(report.review, generated);
  const saved = await readFile(join(first.attempt.folder, report.file), 'utf8');
  assert.deepEqual(JSON.parse(saved), generated);
  assert.ok(!saved.includes(key));

  const untitled = await request(endpoint, { ...config, model: 'untitled-model' });
  assert.equal(untitled.status, 201);
  const fallback = await untitled.json();
  assert.equal(fallback.title, '模型批改');
  assert.equal((await request(endpoint, { ...config, model: 'bad-model' })).status, 502);
  const listed = await store.reviews(first.id, first.attempt.id);
  assert.equal(listed[0].title, '默认批改');
  assert.equal(listed.length, 3);
  assert.deepEqual(listed.find(({ file }) => file === report.file), report);
  assert.deepEqual(listed.find(({ file }) => file === fallback.file), fallback);
  assert.deepEqual(await store.reviews(first.id, next.attempt.id), []);
  assert.equal((await request('/api/models', { ...config, baseUrl: provider + '/redirect' })).status, 502);
  assert.equal(calls.length, 5);
});
