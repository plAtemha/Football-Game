// Oyunun giriş noktası: Next.js sayfalarını ve Socket.IO'yu aynı portta çalıştırır.
import 'dotenv/config';
import { createServer } from 'node:http';
import next from 'next';
import { attachGameServer } from './src/server';
import { createStore } from './src/server/persistence';

const dev = process.env.NODE_ENV !== 'production';
const port = Number(process.env.PORT ?? 3000);

async function main() {
  const app = next({ dev });
  const handle = app.getRequestHandler();
  await app.prepare();

  const http = createServer((req, res) => handle(req, res));
  const store = await createStore();
  await attachGameServer(http, store);

  http.listen(port, '0.0.0.0', () => {
    console.log(`\n⚽  Futbol Menajer hazır: http://localhost:${port}\n`);
  });
}

main().catch((err) => {
  console.error('Sunucu başlatılamadı:', err);
  process.exit(1);
});
