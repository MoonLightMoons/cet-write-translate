import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import { makeHttpServer } from '../server/http.ts';
import { PracticeStore } from '../server/store.ts';

async function temporaryStore(t: TestContext) {
  const folder = await mkdtemp(join(tmpdir(), 'cet-write-translate-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const store = new PracticeStore(folder);
  await store.init();
  return store;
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
