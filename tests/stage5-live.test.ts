import { createServer, type Server as HttpServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { io as connect, type Socket } from 'socket.io-client';
import { attachGameServer } from '@/server';
import { MemoryStore } from '@/server/persistence';
import { Room } from '@/server/rooms/room';
import { GameError } from '@/server/rooms/room-error';
import { cleanupFinished, coachDecision, coachOffsets, coachSub, coachTactics, privateOf, startRound, stepLive, viewOf } from '@/server/match/live';
import type { Ack, RoomView, SessionInfo } from '@/shared/types';
import type { LiveSync, LiveTick, MatchPrivate } from '@/shared/live';
import { DEFAULT_TACTICS } from '@/shared/team';

function leagueRoom(n = 4, patch = {}) {
  const room = new Room('LIG234');
  const m = ['Alp', 'Ahmet', 'Mehmet', 'Can', 'Ece', 'Deniz'].slice(0, n).map((x) => room.addMember(x, `${x} FK`).member);
  room.updateSettings(m[0].id, { squadSize: 16, matchMinutes: 3, ...patch });
  m.slice(1).forEach((x) => room.setReady(x.id, true));
  room.start(m[0].id);
  let now = 0;
  while (room.phase === 'AUCTION') {
    room.tick(now);
    const lot = room.auction?.lot;
    if (lot && !lot.highestBidderId) {
      const v = room.view().auction!;
      const bidder = m.find((x) => v.maxBids[x.id] >= v.nextMinimum);
      if (bidder) room.bid(bidder.id, lot.lotNo, v.nextMinimum, now);
    }
    now += 3000;
  }
  return { room, m };
}

function playRound(room: Room, now0 = 1_000_000) {
  let now = now0;
  let guard = 0;
  while (room.hasLiveMatch() && guard++ < 100_000) {
    now += 250;
    stepLive(room, now);
    cleanupFinished(room);
  }
  return now;
}

describe('AŞAMA 5: canlı maç yürütücüsü', () => {
  it('yalnızca yönetici haftayı başlatır; bir hafta bütün maçları aynı anda başlatır', () => {
    const { room, m } = leagueRoom(4);
    expect(() => startRound(room, m[1].id)).toThrow(/yalnızca oda yöneticisi/);
    const ids = startRound(room, m[0].id, 0);
    expect(ids).toHaveLength(2);
    expect(room.fixtures.filter((f) => f.status === 'LIVE')).toHaveLength(2);
    expect(() => startRound(room, m[0].id, 0)).toThrow(/zaten oynanıyor/);
    // Canlıyken transfer ve kadro değişikliği yapılamaz
    expect(() => room.updateSetup(m[0].id, room.setups[m[0].id])).toThrow(/canlı taktik/);
  });

  it('maç gerçek zamana bağlıdır: 3 dakikalık maç yaklaşık 3 gerçek dakikada biter, saat sunucudan akar', () => {
    const { room, m } = leagueRoom(2);
    const [fid] = startRound(room, m[0].id, 0);
    const lm = room.live.get(fid)!;
    stepLive(room, 10_000); // 10 gerçek saniye (bir adımda en fazla 2 sn işlenir)
    stepLive(room, 20_000);
    const c1 = lm.state.clock;
    expect(c1).toBeGreaterThan(0);
    // Gerçek 1 saniye ≈ 30 oyun saniyesi (3 dk = 5400 oyun sn)
    for (let t = 20_000; t < 30_000; t += 250) stepLive(room, t);
    const gained = lm.state.clock - c1;
    expect(gained).toBeGreaterThan(200);
    expect(gained).toBeLessThan(400);
  });

  it('tam bir hafta oynanır: sonuçlar tabloya işlenir, rapor kaydedilir, devre arasında durur', () => {
    const { room, m } = leagueRoom(4);
    startRound(room, m[0].id, 0);
    let sawBreak = false;
    let now = 0;
    let guard = 0;
    while (room.hasLiveMatch() && guard++ < 100_000) {
      now += 250;
      stepLive(room, now);
      for (const lm of room.live.values()) if (lm.breakUntil && lm.breakUntil > now) sawBreak = true;
      cleanupFinished(room);
    }
    expect(sawBreak).toBe(true);
    const played = room.fixtures.filter((f) => f.status === 'PLAYED');
    expect(played).toHaveLength(2);
    for (const f of played) {
      expect(f.homeGoals).not.toBeNull();
      const rep = room.reports[f.id];
      expect(rep.report.score).toEqual([f.homeGoals, f.awayGoals]);
      expect(rep.report.players.length).toBeGreaterThan(18);
      expect(rep.keyEvents.some((e) => e.type === 'FULLTIME')).toBe(true);
    }
    const t = room.standings();
    expect(t.reduce((s, r) => s + r.played, 0)).toBe(4);
    expect(room.currentRound()).toBe(2);
    // Süre: devre arası dahil 3 dakikalık maç ~ 3.5 gerçek dakika
    expect(now).toBeGreaterThan(3 * 60_000);
    expect(now).toBeLessThan(5 * 60_000);
  }, 60_000);

  it('bütün haftalar oynanınca sezon sona erer ve herkes eşit sayıda maç oynamıştır', () => {
    const { room, m } = leagueRoom(3, { fixtureSystem: 'tek' });
    let now = 0;
    let rounds = 0;
    while (room.phase === 'LEAGUE' && rounds++ < 10) {
      startRound(room, m[0].id, now);
      now = playRound(room, now);
    }
    expect(room.phase).toBe('SEASON_END');
    expect(room.fixtures.every((f) => f.status === 'PLAYED')).toBe(true);
    expect(room.standings().every((r) => r.played === 2)).toBe(true);
    expect(Object.keys(room.reports)).toHaveLength(3);
  }, 120_000);

  it('teknik direktör müdahaleleri yalnızca kendi maçında ve kendi takımı için çalışır', () => {
    const { room, m } = leagueRoom(4);
    const ids = startRound(room, m[0].id, 0);
    const f = room.getFixture(ids[0]);
    const other = room.getFixture(ids[1]);
    stepLive(room, 2000);
    const coach = f.homeId;
    const t = { ...DEFAULT_TACTICS, pressing: 2, mentality: 2 };
    coachTactics(room, coach, f.id, t);
    expect(room.live.get(f.id)!.state.teams[0].tactics.pressing).toBe(2);
    expect(room.live.get(f.id)!.state.teams[1].tactics.pressing).toBe(0); // rakip etkilenmez
    expect(() => coachTactics(room, other.homeId, f.id, t)).toThrow(/değilsin/);
    expect(() => coachTactics(room, coach, 'yok', t)).toThrow(/oynanmıyor/);
    // Oyuncuyu tahtada kaydır
    const priv = privateOf(room, room.live.get(f.id)!, coach)!;
    const rb = Object.keys(priv.bases)[4];
    coachOffsets(room, coach, f.id, { [rb]: { dx: 15, dy: 0 } });
    expect(privateOf(room, room.live.get(f.id)!, coach)!.offsets[rb].dx).toBe(15);
    // Gizli bilgi rakibe gitmez
    expect(privateOf(room, room.live.get(f.id)!, other.homeId)).toBeNull();
    // Oyuncu değişikliği
    const out = Object.keys(priv.bases)[8];
    const inn = priv.bench.find((b) => b.position !== 'GK')!;
    coachSub(room, coach, f.id, out, inn.id);
    expect(privateOf(room, room.live.get(f.id)!, coach)!.subsLeft).toBe(4);
    expect(() => coachSub(room, coach, f.id, out, inn.id)).toThrow(GameError);
    const view = viewOf(room, room.live.get(f.id)!);
    expect(view.players.find((p) => p.id === inn.id)).toBeTruthy();
    expect(view.players.find((p) => p.id === out)).toBeFalsy();
    expect(view.players).toHaveLength(22);
  });

  it('herkese açık görünüm rakibin taktiğini sızdırmaz; konumlar sahada ve ev sahibi çerçevesindedir', () => {
    const { room, m } = leagueRoom(2);
    const [fid] = startRound(room, m[0].id, 0);
    stepLive(room, 2000);
    const v = viewOf(room, room.live.get(fid)!);
    expect(JSON.stringify(v)).not.toContain('pressing');
    expect(JSON.stringify(v)).not.toContain('tactics');
    for (const p of v.players) {
      expect(p.x).toBeGreaterThanOrEqual(0);
      expect(p.x).toBeLessThanOrEqual(100);
      expect(p.y).toBeGreaterThanOrEqual(0);
      expect(p.y).toBeLessThanOrEqual(100);
    }
    // Ev sahibi kalecisi kendi kalesi (x küçük), deplasman kalecisi öbür uçta
    const gkHome = v.players.find((p) => p.team === 0 && p.role === 'GK')!;
    const gkAway = v.players.find((p) => p.team === 1 && p.role === 'GK')!;
    expect(gkHome.x).toBeLessThan(25);
    expect(gkAway.x).toBeGreaterThan(75);
    expect(v.players.filter((p) => p.hasBall)).toHaveLength(1);
  });

  it('kritik karar teknik direktöre iletilir, seçimi motora yansır', () => {
    const { room, m } = leagueRoom(2);
    const [fid] = startRound(room, m[0].id, 0);
    const lm = room.live.get(fid)!;
    lm.state.half = 2;
    lm.state.clock = 4300;
    lm.state.score = [0, 1];
    stepLive(room, 1000);
    const priv = privateOf(room, lm, room.getFixture(fid).homeId)!;
    expect(priv.decision?.kind).toBe('behind_late');
    const home = room.getFixture(fid).homeId;
    expect(() => coachDecision(room, home, fid, priv.decision!.id, 'yok')).toThrow(GameError);
    coachDecision(room, home, fid, priv.decision!.id, 'allout');
    expect(lm.state.teams[0].tactics.mentality).toBe(2);
    expect(privateOf(room, lm, home)!.decision).toBeNull();
    // Karar bir kez uygulanır
    expect(() => coachDecision(room, home, fid, priv.decision!.id, 'allout')).toThrow(GameError);
  });

  it('sunucu yeniden başlarsa yarım kalan maç sıfırdan oynanmak üzere sıraya döner', () => {
    const { room, m } = leagueRoom(2);
    startRound(room, m[0].id, 0);
    stepLive(room, 5000);
    const snap = room.toSnapshot();
    const restored = Room.fromSnapshot(JSON.parse(JSON.stringify(snap)));
    expect(restored.fixtures.every((f) => f.status === 'SCHEDULED')).toBe(true);
    expect(restored.hasLiveMatch()).toBe(false);
    expect(restored.reports).toEqual({});
  });
});

// ---------------- Uçtan uca: gerçek Socket.IO bağlantılarıyla ----------------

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

describe('AŞAMA 5: canlı maç, gerçek bağlantılarla', () => {
  it('iki teknik direktör aynı maçı görür, birinin taktik değişikliği anında herkese yansır, rakibin taktiği gizli kalır', async () => {
    const a = client();
    const b = client();
    const created = await ok<{ session: SessionInfo }>(a, 'room:create', { name: 'Alp', teamName: 'Alp FK' });
    const joined = await ok<{ session: SessionInfo }>(b, 'room:join', { code: created.session.roomCode, name: 'Ahmet', teamName: 'Ahmetspor' });
    await ok(a, 'lobby:settings', { squadSize: 14, auctionSeconds: 8, matchMinutes: 3 });
    await ok(b, 'lobby:ready', { ready: true });
    await ok(a, 'lobby:start');
    // Açık artırmayı sunucu tarafında hızlandırılmış saatle bitir (gerçek zamanlı açık artırma Aşama 2 testlerinde)
    const me = [created.session.memberId, joined.session.memberId];
    const room = rooms.get(created.session.roomCode);
    let t = 0;
    while (room.phase === 'AUCTION') {
      room.tick(t);
      const lot = room.auction?.lot;
      if (lot && !lot.highestBidderId) {
        const v = room.view().auction!;
        const bidder = me.find((x) => v.maxBids[x] >= v.nextMinimum);
        if (bidder) room.bid(bidder, lot.lotNo, v.nextMinimum, t);
      }
      t += 3000;
    }
    expect(room.phase).toBe('LEAGUE');
    await ok(a, 'session:resume', { code: created.session.roomCode, memberId: me[0], token: created.session.token });
    expect(await call(b, 'match:start')).toEqual({ ok: false, error: 'Haftayı yalnızca oda yöneticisi başlatabilir' });

    const ticksA: LiveTick[] = [];
    const ticksB: LiveTick[] = [];
    const privB: MatchPrivate[] = [];
    a.on('match:tick', (t: LiveTick) => ticksA.push(t));
    b.on('match:tick', (t: LiveTick) => ticksB.push(t));
    b.on('match:private', (p: MatchPrivate) => privB.push(p));
    const privA: MatchPrivate[] = [];
    a.on('match:private', (p: MatchPrivate) => privA.push(p));
    await ok(a, 'match:start');
    await new Promise((r) => setTimeout(r, 1500));
    expect(ticksA.length).toBeGreaterThan(2);
    expect(ticksB.length).toBeGreaterThan(2);
    expect(ticksA.at(-1)!.view.clock).toBeGreaterThan(0);
    expect(ticksA.at(-1)!.view.score).toEqual(ticksB.at(-1)!.view.score); // herkes aynı maçı görür
    // Ev sahibi / deplasman fikstür kurasıyla belirlenir
    const fx = room.fixtures.find((f: { status: string }) => f.status === 'LIVE')!;
    const sideOf = (id: string) => (fx.homeId === id ? 0 : 1);
    expect(privA.at(-1)!.side).toBe(sideOf(me[0]));
    expect(privB.at(-1)!.side).toBe(sideOf(me[1]));

    const fid = ticksA[0].view.fixtureId;
    // Deplasman direktörü pres seviyesini artırır
    await ok(b, 'match:tactics', { fixtureId: fid, tactics: { ...privB.at(-1)!.tactics, pressing: 2 } });
    await new Promise((r) => setTimeout(r, 600));
    expect(privB.at(-1)!.tactics.pressing).toBe(2);
    expect(privA.at(-1)!.tactics.pressing).toBe(0); // rakibin taktiği ona gönderilmedi
    expect(ticksA.flatMap((t) => t.events).some((e) => e.type === 'TACTIC' && e.side === sideOf(me[1]))).toBe(true);
    // Başkasının takımına müdahale edemez; geçersiz veri reddedilir
    const bad = await call(b, 'match:tactics', { fixtureId: fid, tactics: { ...privB.at(-1)!.tactics, pressing: 9 } });
    expect(bad.ok).toBe(false);

    // Bağlantı kopup geri gelen oyuncu olay geçmişiyle birlikte güncel durumu alır
    b.disconnect();
    const b2 = client();
    await ok(b2, 'session:resume', { code: joined.session.roomCode, memberId: joined.session.memberId, token: joined.session.token });
    const sync = await ok<LiveSync>(b2, 'match:sync');
    expect(sync.ticks).toHaveLength(1);
    expect(sync.ticks[0].events[0].type).toBe('KICKOFF');
    expect(sync.privates[0].tactics.pressing).toBe(2);
    expect(sync.ticks[0].view.clock).toBeGreaterThan(ticksA[0].view.clock);
  }, 60_000);
});
