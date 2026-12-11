import { createServer, type Server as HttpServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { io as connect, type Socket } from 'socket.io-client';
import { attachGameServer } from '@/server';
import { MemoryStore } from '@/server/persistence';
import { SlidingLimiter } from '@/server/limits';
import type { Ack, SessionInfo } from '@/shared/types';

let http: HttpServer;
let url: string;
let rooms: Awaited<ReturnType<typeof attachGameServer>>['rooms'];
const clients: Socket[] = [];
beforeEach(async () => {
  http = createServer();
  rooms = (await attachGameServer(http, new MemoryStore())).rooms;
  await new Promise<void>((r) => http.listen(0, r));
  url = `http://localhost:${(http.address() as AddressInfo).port}`;
});
afterEach(async () => {
  for (const c of clients.splice(0)) c.disconnect();
  await new Promise((r) => http.close(r));
});
const client = () => {
  const s = connect(url, { transports: ['websocket'], forceNew: true, reconnection: false });
  clients.push(s);
  return s;
};
const call = <T,>(s: Socket, e: string, p?: unknown) => new Promise<Ack<T>>((r) => s.emit(e, p, r));
const ok = async <T,>(s: Socket, e: string, p?: unknown) => {
  const r = await call<T>(s, e, p);
  if (!r.ok) throw new Error(r.error);
  return r.data;
};
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('AŞAMA 7: sınırlayıcı', () => {
  it('kayan pencere: sınırı aşan reddedilir, süre dolunca açılır', () => {
    const l = new SlidingLimiter(3, 1000);
    expect([1, 2, 3].map(() => l.hit('a', 0))).toEqual([true, true, true]);
    expect(l.hit('a', 10)).toBe(false);
    expect(l.hit('b', 10)).toBe(true); // başka anahtar etkilenmez
    expect(l.blocked('a', 500)).toBe(true);
    expect(l.hit('a', 2000)).toBe(true);
    l.sweep(10_000);
  });
});

describe('AŞAMA 7: güvenlik', () => {
  it('odaya girmemiş soket hiçbir oyun işlemini yapamaz', async () => {
    const s = client();
    for (const ev of ['lobby:start', 'match:start', 'season:new', 'season:summary', 'game:players', 'lobby:leave', 'match:reports']) {
      const r = await call(s, ev);
      expect(r.ok, ev).toBe(false);
    }
    expect((await call(s, 'auction:bid', { lotNo: 1, amount: 1 })).ok).toBe(false);
  });

  it('yönetici olmayan oyuncu başlatma, yeni sezon, atma ve ayar işlemlerini yapamaz', async () => {
    const a = client();
    const b = client();
    const c = await ok<{ session: SessionInfo }>(a, 'room:create', { name: 'Alp', teamName: 'Alp FK' });
    const j = await ok<{ session: SessionInfo }>(b, 'room:join', { code: c.session.roomCode, name: 'Ahmet', teamName: 'Ahmetspor' });
    await ok(b, 'lobby:ready', { ready: true });
    expect((await call(b, 'lobby:start')).ok).toBe(false);
    expect((await call(b, 'lobby:kick', { memberId: c.session.memberId })).ok).toBe(false);
    expect((await call(b, 'lobby:settings', { startingBudget: 999_000_000 })).ok).toBe(false);
    expect((await call(b, 'season:new')).ok).toBe(false);
    expect((await call(a, 'season:new')).ok).toBe(false); // yönetici bile sezon bitmeden başlatamaz
    expect(j.session.memberId).not.toBe(c.session.memberId);
  });

  it('bozuk, fazla büyük ve fazladan alanlı veriler reddedilir; sunucu ayakta kalır', async () => {
    const a = client();
    expect((await call(a, 'room:create', { name: 'x'.repeat(5000), teamName: 'T' })).ok).toBe(false);
    expect((await call(a, 'room:create', { name: '<img src=x onerror=alert(1)>', teamName: 'T', admin: true })).ok).toBe(false);
    expect((await call(a, 'room:create', null)).ok).toBe(false);
    expect((await call(a, 'room:create', 'merhaba')).ok).toBe(false);
    expect((await call(a, 'room:join', { code: '../../etc', name: 'A', teamName: 'B' })).ok).toBe(false);
    const good = await call(a, 'room:create', { name: 'Alp', teamName: 'Alp FK' });
    expect(good.ok).toBe(true);
  });

  it('yanlış oturum belirteci reddedilir ve başkasının kimliğine bürünülemez', async () => {
    const a = client();
    const c = await ok<{ session: SessionInfo }>(a, 'room:create', { name: 'Alp', teamName: 'Alp FK' });
    const x = client();
    const r = await call(x, 'session:resume', { code: c.session.roomCode, memberId: c.session.memberId, token: 'f'.repeat(48) });
    expect(r.ok).toBe(false);
    expect((await call(x, 'lobby:settings', { maxPlayers: 2 })).ok).toBe(false);
  });

  it('oda kodu tahmin etmeye çalışan adres geçici olarak engellenir', async () => {
    const a = client();
    let blocked = false;
    for (let i = 0; i < 30; i++) {
      const r = await call(a, 'room:join', { code: `ZZZ${String(100 + i)}`, name: 'Kötü', teamName: 'Niyet' });
      if (!r.ok && /Çok fazla deneme/.test(r.error)) blocked = true;
    }
    expect(blocked).toBe(true);
  });

  it('bir adres saatte sınırsız oda açamaz', async () => {
    let refused = 0;
    for (let i = 0; i < 16; i++) {
      const s = client();
      const r = await call(s, 'room:create', { name: `P${i}`, teamName: `T${i}` });
      if (!r.ok) refused++;
    }
    expect(refused).toBeGreaterThanOrEqual(3);
    expect(rooms.all().length).toBeLessThanOrEqual(12);
  });
});

describe('AŞAMA 7: eş zamanlı teklifler', () => {
  async function auctionRoom(n: number) {
    const socks = Array.from({ length: n }, client);
    const c = await ok<{ session: SessionInfo }>(socks[0], 'room:create', { name: 'P0', teamName: 'T0' });
    const sessions = [c.session];
    await ok(socks[0], 'lobby:settings', { squadSize: 14, auctionSeconds: 30 });
    for (let i = 1; i < n; i++) {
      const j = await ok<{ session: SessionInfo }>(socks[i], 'room:join', { code: c.session.roomCode, name: `P${i}`, teamName: `T${i}` });
      sessions.push(j.session);
      await ok(socks[i], 'lobby:ready', { ready: true });
    }
    await ok(socks[0], 'lobby:start');
    return { socks, sessions, room: rooms.get(c.session.roomCode) };
  }
  async function openLot(room: ReturnType<typeof rooms.get>) {
    for (let i = 0; i < 100; i++) {
      const a = room.view().auction;
      if (a?.lot && !a.intermission) return a;
      await wait(100);
    }
    throw new Error('Açık artırma başlamadı');
  }

  it('aynı anda aynı tutarı teklif eden 6 kişiden yalnızca biri kabul edilir', async () => {
    const { socks, room } = await auctionRoom(6);
    const a = await openLot(room);
    const amount = a.nextMinimum;
    const results = await Promise.all(socks.map((s) => call(s, 'auction:bid', { lotNo: a.lot!.lotNo, amount })));
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    const after = room.view().auction!;
    expect(after.lot!.highestBid).toBe(amount);
    expect(after.lot!.highestBidderId).not.toBeNull();
    for (const m of room.members) expect(m.budget).toBeGreaterThanOrEqual(0);
  }, 30_000);

  it('farklı tutarlarla ard arda yarışan tekliflerde en yüksek kazanır, fiyat asla düşmez', async () => {
    const { socks, sessions, room } = await auctionRoom(5);
    const a = await openLot(room);
    const base = a.nextMinimum;
    const amounts = [base, base + 500_000, base + 1_000_000, base + 1_500_000, base + 2_000_000];
    const results = await Promise.all(socks.map((s, i) => call(s, 'auction:bid', { lotNo: a.lot!.lotNo, amount: amounts[i] })));
    const accepted = results.map((r, i) => (r.ok ? i : -1)).filter((i) => i >= 0);
    expect(accepted.length).toBeGreaterThan(0);
    const best = Math.max(...accepted);
    const lot = room.view().auction!.lot!;
    expect(lot.highestBid).toBe(amounts[best]);
    expect(lot.highestBidderId).toBe(sessions[best].memberId);
  }, 30_000);

  it('eski lot numarasına verilen teklif reddedilir (çifte satış yok)', async () => {
    const { socks, room } = await auctionRoom(3);
    const a = await openLot(room);
    const r = await call(socks[1], 'auction:bid', { lotNo: a.lot!.lotNo + 5, amount: a.nextMinimum });
    expect(r.ok).toBe(false);
    // Bütçeyi aşan teklif
    const big = await call(socks[1], 'auction:bid', { lotNo: a.lot!.lotNo, amount: 10_000_000_000 });
    expect(big.ok).toBe(false);
  }, 30_000);
});
