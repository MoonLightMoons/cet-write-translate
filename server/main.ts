import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { makeHttpServer } from './http.ts';
import { PracticeStore } from './store.ts';

const root = fileURLToPath(new URL('..', import.meta.url));
const port = Number(process.env.CET_PORT ?? 18765);
if (!Number.isInteger(port) || port < 0 || port > 65535) {
  throw new Error('CET_PORT 必须是 0 到 65535 之间的整数。');
}

const store = new PracticeStore(process.env.CET_DATA_DIR || fileURLToPath(new URL('../practice/', import.meta.url)));
await store.init();

function openFolder(folder: string): Promise<void> {
  const command = process.platform === 'win32' ? 'explorer.exe' :
    process.platform === 'darwin' ? 'open' : 'xdg-open';
  return new Promise((resolve, reject) => {
    const child = spawn(command, [folder], { detached: true, stdio: 'ignore' });
    child.once('error', reject);
    child.once('spawn', () => {
      child.unref();
      resolve();
    });
  });
}

const { server, setDevMiddleware } = makeHttpServer({
  store,
  dist: fileURLToPath(new URL('../dist/', import.meta.url)),
  openFolder,
  onError: (error) => console.error(error),
});

if (process.argv.includes('--dev')) {
  const { createServer } = await import('vite');
  const dataGlob = store.root.replaceAll('\\', '/') + '/**';
  const vite = await createServer({
    root,
    server: {
      middlewareMode: true,
      hmr: { server },
      fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/practice/**', dataGlob] },
    },
  });
  setDevMiddleware(vite.middlewares);
}

server.on('error', (error: NodeJS.ErrnoException) => {
  console.error(`无法监听 127.0.0.1:${port}（${error.code ?? error.message}）。可将 CET_PORT 设为 0，让系统分配端口。`);
  process.exit(1);
});
server.listen(port, '127.0.0.1', () => {
  const address = server.address();
  if (address && typeof address !== 'string') {
    console.log(`四六级写译练习室：http://127.0.0.1:${address.port}`);
    console.log(`练习目录：${store.root}`);
  }
});
