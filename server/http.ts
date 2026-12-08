import { createServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { listSystemFonts } from './fonts.ts';
import { listModels, reviewWithModel } from './model.ts';
import { PracticeError, PracticeStore } from './store.ts';
import type { SavePractice } from '../shared/practice.ts';

const maxBodyBytes = 512_000;
const assets = new Map([
  ['.css', 'text/css; charset=utf-8'],
  ['.js', 'text/javascript; charset=utf-8'],
  ['.svg', 'image/svg+xml'],
  ['.png', 'image/png'],
]);

type DevMiddleware = (req: IncomingMessage, res: ServerResponse, next: (error?: unknown) => void) => void;

export interface HttpOptions {
  store: PracticeStore;
  dist: string;
  openFolder: (folder: string) => Promise<void>;
  onError?: (error: unknown) => void;
}

function sendJson(res: ServerResponse, status: number, data: unknown) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(data));
}

async function jsonBody(req: IncomingMessage): Promise<unknown> {
  const declared = Number(req.headers['content-length']);
  if (declared > maxBodyBytes) {
    req.resume();
    throw new PracticeError('本次作答的数据太大。', 413);
  }
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += bytes.length;
    if (total > maxBodyBytes) {
      req.resume();
      throw new PracticeError('本次作答的数据太大。', 413);
    }
    chunks.push(bytes);
  }
  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks, total)));
  } catch {
    throw new PracticeError('无法读取提交的数据。', 400);
  }
}

export function makeHttpServer({ store, dist, openFolder, onError }: HttpOptions) {
  let middleware: DevMiddleware | undefined;
  const server = createServer((req, res) => {
    void handle(req, res).catch((error: unknown) => {
      if (res.headersSent) {
        res.end();
      } else if (error instanceof PracticeError) {
        sendJson(res, error.status, { message: error.message });
      } else {
        onError?.(error);
        sendJson(res, 500, { message: '本地服务遇到问题，请查看运行窗口。' });
      }
    });
  });

  async function handle(req: IncomingMessage, res: ServerResponse) {
    const address = server.address();
    const host = address && typeof address !== 'string' ? `127.0.0.1:${address.port}` : '';
    res.setHeader('x-content-type-options', 'nosniff');
    res.setHeader('referrer-policy', 'no-referrer');
    if (!host || req.headers.host !== host || !req.url?.startsWith('/') || req.url.startsWith('//')) {
      throw new PracticeError('请通过本机地址打开练习室。', 403);
    }
    const origin = `http://${host}`;
    const url = new URL(req.url, origin);
    if (url.origin !== origin) throw new PracticeError('请求地址无效。', 400);
    if (req.method === 'POST') {
      if (req.headers.origin !== origin) throw new PracticeError('仅允许练习室页面提交请求。', 403);
      if (req.headers['content-type']?.split(';')[0].trim() !== 'application/json') {
        throw new PracticeError('提交格式必须是 JSON。', 415);
      }
    }

    if (url.pathname.startsWith('/api/')) {
      const parts = url.pathname.split('/').slice(2);
      if (parts.length === 1 && parts[0] === 'fonts' && req.method === 'GET') {
        return sendJson(res, 200, await listSystemFonts());
      }
      if (parts.length === 1 && parts[0] === 'models' && req.method === 'POST') {
        return sendJson(res, 200, await listModels(await jsonBody(req)));
      }
      if (parts.length === 1 && parts[0] === 'question-order') {
        if (req.method === 'GET') return sendJson(res, 200, await store.order());
        if (req.method === 'POST') return sendJson(res, 200, await store.setOrder(await jsonBody(req)));
      }
      if (parts[0] === 'practices') {
        if (parts.length === 1 && req.method === 'GET') return sendJson(res, 200, await store.list());
        if (parts.length === 1 && req.method === 'POST') return sendJson(res, 201, await store.save(await jsonBody(req) as SavePractice));
        if (parts.length === 3 && parts[2] === 'delete' && req.method === 'POST') {
          req.resume();
          await store.remove(parts[1]);
          return sendJson(res, 200, { ok: true });
        }
        if (parts.length === 3 && parts[2] === 'example') {
          if (req.method === 'GET') return sendJson(res, 200, await store.example(parts[1]));
          if (req.method === 'POST') return sendJson(res, 200, await store.saveExample(parts[1], await jsonBody(req)));
        }
        if ((parts.length === 2 || parts.length === 3) && req.method === 'GET') {
          return sendJson(res, 200, await store.detail(parts[1], parts[2]));
        }
        if (parts.length === 4 && parts[3] === 'review' && req.method === 'GET') {
          return sendJson(res, 200, await store.review(parts[1], parts[2]));
        }
        if (parts.length === 4 && parts[3] === 'reviews' && req.method === 'GET') {
          return sendJson(res, 200, await store.reviews(parts[1], parts[2]));
        }
        if (parts.length === 4 && parts[3] === 'model-review' && req.method === 'POST') {
          const config = await jsonBody(req);
          const { attempt } = await store.detail(parts[1], parts[2]);
          const review = await reviewWithModel(config, attempt);
          return sendJson(res, 201, await store.saveModelReview(parts[1], parts[2], review));
        }
        if (parts.length === 4 && parts[3] === 'open' && req.method === 'POST') {
          req.resume();
          try {
            await openFolder(await store.attemptFolder(parts[1], parts[2]));
          } catch (error) {
            if (error instanceof PracticeError) throw error;
            throw new PracticeError('无法打开文件夹，请复制路径后手动打开。', 500);
          }
          return sendJson(res, 200, { ok: true });
        }
      }
      throw new PracticeError('找不到这个操作。', 404);
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') throw new PracticeError('不支持这个操作。', 405);
    if (middleware) {
      await new Promise<void>((resolve, reject) => {
        res.once('finish', resolve);
        res.once('close', resolve);
        middleware!(req, res, (error) => {
          if (error) reject(error);
          else if (!res.writableEnded) reject(new PracticeError('找不到这个页面。', 404));
          else resolve();
        });
      });
      return;
    }
    const isHome = url.pathname === '/';
    if (!isHome && !/^\/assets\/[a-zA-Z0-9_.-]+$/.test(url.pathname)) {
      throw new PracticeError('找不到这个页面。', 404);
    }
    const mime = isHome ? 'text/html; charset=utf-8' : assets.get(extname(url.pathname));
    if (!mime) throw new PracticeError('找不到这个资源。', 404);
    const file = join(dist, isHome ? 'index.html' : url.pathname.slice(1));
    let payload: Buffer;
    try {
      payload = await readFile(file);
    } catch {
      throw new PracticeError(isHome ? '前端还没有构建。请先运行 npm run build。' : '找不到这个资源。', 404);
    }
    res.writeHead(200, {
      'content-type': mime,
      'cache-control': isHome ? 'no-store' : 'public, max-age=31536000, immutable',
      'content-security-policy': "default-src 'self'; img-src 'self' data:; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
    });
    res.end(req.method === 'HEAD' ? undefined : payload);
  }

  return { server, setDevMiddleware(value: DevMiddleware) { middleware = value; } };
}
