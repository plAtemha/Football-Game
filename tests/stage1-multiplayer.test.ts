// Gerçek bir sunucu açıp birden fazla istemciyle bağlanarak lobi akışını uçtan uca test eder.
import { createServer, type Server as HttpServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { io as connect, type Socket } from 'socket.io-client';
import { attachGameServer } from '@/server';
import { MemoryStore } from '@/server/persistence';
import type { Ack, RoomView, SessionInfo } from '@/shared/types';

let http: HttpServer;
let url: string;
const clients: Socket[] = [];

beforeEach(async () => {
  http = createServer();
  await attachGameServer(http, new MemoryStore());
  await new Promise<void>((r) => http.listen(0, r));
  url = `http://localhost:${(http.address() as AddressInfo).port}`;
});

afterEach(async () => {
  for (const c of clients.splice(0)) c.disconnect();
  await new Promise((r) => http.close(r));
});

function client(): Socket {
  const s = connect(url, { transports: ['websocket'], forceNew: true, reconnection: false });
  clients.push(s);
  return s;
}

function call<T>(s: Socket, event: string, payload?: unknown): Promise<Ack<T>> {
  return new Promise((resolve) => s.emit(event, payload, resolve));
}

async function ok<T>(s: Socket, event: string, payload?: unknown): Promise<T> {
  const res = await call<T>(s, event, payload);
  if (!res.ok) throw new Error(res.error);
  return res.data;
}

function nextState(s: Socket, pred: (v: RoomView) => boolean = () => true): Promise<RoomView> {
  return new Promise((resolve) => {
    const h = (v: RoomView) => {
      if (pred(v)) {
        s.off('room:state', h);
        resolve(v);
      }
    };
    s.on('room:state', h);
  });
}

describe('AŞAMA 1: çok oyunculu lobi', () => {
  it('oda kurulur, kodla katılınır, herkes aynı durumu görür, hazır olunca başlar', async () => {
    const alp = client();
    const ahmet = client();
    const mehmet = client();

    const created = await ok<{ session: SessionInfo; room: RoomView }>(alp, 'room:create', { name: 'Alp', teamName: 'Alp FK' });
    const code = created.session.roomCode;
    expect(code).toMatch(/^[A-Z]{3}[0-9]{3}$/);

    const alpSees3 = nextState(alp, (v) => v.members.length === 3);
    await ok(ahmet, 'room:join', { code: code.toLowerCase(), name: 'Ahmet', teamName: 'Ahmetspor' });
    await ok(mehmet, 'room:join', { code, name: 'Mehmet', teamName: 'Mehmet SK' });
    const view = await alpSees3;
    expect(view.members.map((m) => m.name)).toEqual(['Alp', 'Ahmet', 'Mehmet']);
    expect(view.members.every((m) => m.connected)).toBe(true);

    // Hazır olmayanlar varken başlatılamaz
    const early = await call(alp, 'lobby:start');
    expect(early.ok).toBe(false);

    // Yönetici olmayan başlatamaz
    await ok(ahmet, 'lobby:ready', { ready: true });
    await ok(mehmet, 'lobby:ready', { ready: true });
    const notHost = await call(ahmet, 'lobby:start');
    expect(notHost).toEqual({ ok: false, error: 'Bu işlemi yalnızca oda yöneticisi yapabilir' });

    const started = nextState(mehmet, (v) => v.phase === 'AUCTION');
    await ok(alp, 'lobby:start');
    expect((await started).phase).toBe('AUCTION');
  });

  it('yanlış kod, geçersiz isim ve istemciden gelen bütçe hilesi reddedilir', async () => {
    const alp = client();
    const bad = await call(alp, 'room:join', { code: 'ZZZ999', name: 'Alp', teamName: 'Alp FK' });
    expect(bad).toEqual({ ok: false, error: 'Bu davet koduyla bir oda bulunamadı' });

    const badName = await call(alp, 'room:create', { name: 'A', teamName: 'Alp FK' });
    expect(badName.ok).toBe(false);

    await ok(alp, 'room:create', { name: 'Alp', teamName: 'Alp FK' });
    // Ayar şemasında olmayan alan (ör. kendi bütçesini değiştirmek) kabul edilmez
    const hack = await call(alp, 'lobby:settings', { budget: 999_999_999 });
    expect(hack.ok).toBe(false);
    const hack2 = await call(alp, 'lobby:settings', { maxPlayers: 50 });
    expect(hack2.ok).toBe(false);
  });

  it('bağlantı kopan oyuncu "bağlantı koptu" görünür, anahtarıyla geri dönünce kaldığı yerden devam eder', async () => {
    const alp = client();
    const ahmet = client();
    const created = await ok<{ session: SessionInfo }>(alp, 'room:create', { name: 'Alp', teamName: 'Alp FK' });
    const joined = await ok<{ session: SessionInfo }>(ahmet, 'room:join', {
      code: created.session.roomCode,
      name: 'Ahmet',
      teamName: 'Ahmetspor',
    });
    await ok(ahmet, 'lobby:ready', { ready: true });

    const sawDrop = nextState(alp, (v) => v.members.some((m) => m.name === 'Ahmet' && !m.connected));
    ahmet.disconnect();
    await sawDrop;

    const ahmet2 = client();
    const sawBack = nextState(alp, (v) => v.members.some((m) => m.name === 'Ahmet' && m.connected));
    const resumed = await ok<{ room: RoomView }>(ahmet2, 'session:resume', {
      code: joined.session.roomCode,
      memberId: joined.session.memberId,
      token: joined.session.token,
    });
    await sawBack;
    const me = resumed.room.members.find((m) => m.id === joined.session.memberId)!;
    expect(me.isReady).toBe(true); // hazır durumu korunmuş
    expect(resumed.room.members).toHaveLength(2);

    // Başkasının kimliğiyle bağlanma denemesi reddedilir
    const thief = client();
    const stolen = await call(thief, 'session:resume', {
      code: joined.session.roomCode,
      memberId: created.session.memberId,
      token: joined.session.token,
    });
    expect(stolen.ok).toBe(false);
  });

  it('aynı isimle gelen iki eşzamanlı katılım isteğinden yalnızca biri kabul edilir', async () => {
    const alp = client();
    const created = await ok<{ session: SessionInfo }>(alp, 'room:create', { name: 'Alp', teamName: 'Alp FK' });
    const a = client();
    const b = client();
    const [r1, r2] = await Promise.all([
      call(a, 'room:join', { code: created.session.roomCode, name: 'Can', teamName: 'Can FK' }),
      call(b, 'room:join', { code: created.session.roomCode, name: 'Can', teamName: 'Can SK' }),
    ]);
    expect([r1.ok, r2.ok].filter(Boolean)).toHaveLength(1);
  });

  it('yönetici bir oyuncuyu odadan çıkarabilir', async () => {
    const alp = client();
    const ahmet = client();
    const created = await ok<{ session: SessionInfo }>(alp, 'room:create', { name: 'Alp', teamName: 'Alp FK' });
    const joined = await ok<{ session: SessionInfo }>(ahmet, 'room:join', {
      code: created.session.roomCode,
      name: 'Ahmet',
      teamName: 'Ahmetspor',
    });
    const kicked = new Promise<void>((r) => ahmet.once('room:kicked', () => r()));
    await ok(alp, 'lobby:kick', { memberId: joined.session.memberId });
    await kicked;
    const after = await call(ahmet, 'lobby:ready', { ready: true });
    expect(after.ok).toBe(false);
  });
});
