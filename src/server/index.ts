// Oyun sunucusunu (Socket.IO + oda yöneticisi) bir HTTP sunucusuna bağlar.
// Hem server.ts (gerçek oyun) hem de testler bunu kullanır.
import type { Server as HttpServer } from 'node:http';
import { Server } from 'socket.io';
import { RoomManager } from './rooms/manager';
import type { RoomStore } from './persistence';
import { registerSocketHandlers } from './socket';

export async function attachGameServer(http: HttpServer, store: RoomStore) {
  const rooms = new RoomManager(store);
  const restored = await rooms.loadAll();
  if (restored > 0) console.log(`[oyun] ${restored} oda veritabanından geri yüklendi`);
  const io = new Server(http, {
    // Telefon kilitlenince bağlantı hemen düşmesin
    pingInterval: 10_000,
    pingTimeout: 20_000,
    connectionStateRecovery: { maxDisconnectionDuration: 2 * 60_000 },
    maxHttpBufferSize: 64 * 1024,
    // ALLOWED_ORIGINS="https://oyun.example.com" verilirse başka sitelerden gelen bağlantılar reddedilir
    allowRequest: (req, cb) => {
      const allowed = (process.env.ALLOWED_ORIGINS ?? '').split(',').map((s) => s.trim()).filter(Boolean);
      const origin = req.headers.origin;
      cb(null, allowed.length === 0 || !origin || allowed.includes(origin));
    },
  });
  registerSocketHandlers(io, rooms);
  return { io, rooms };
}
