// Socket.IO olay yönlendiricisi: gelen mesajı doğrular, oda kuralına iletir, yeni durumu yayınlar.
import type { Server, Socket } from 'socket.io';
import type { ZodType } from 'zod';
import {
  fixtureRefSchema,
  matchDecisionSchema,
  matchOffsetsSchema,
  matchSubSchema,
  matchTacticsSchema,
  bidSchema,
  offerSchema,
  respondSchema,
  cancelOfferSchema,
  windowSchema,
  passSchema,
  auctionFormationSchema,
  setupSchema,
  createRoomSchema,
  joinRoomSchema,
  kickSchema,
  readySchema,
  resumeSchema,
  settingsPatchSchema,
  teamNameSchema,
} from '@/shared/schemas';
import type { Ack, RoomView, SessionInfo } from '@/shared/types';
import { GameError, type Room } from './rooms/room';
import type { RoomManager } from './rooms/manager';
import {
  cleanupFinished,
  coachDecision,
  coachOffsets,
  coachSub,
  coachTactics,
  privateOf,
  startRound,
  stepLive,
  syncTick,
  tickOf,
  type LiveMatch,
} from './match/live';
import type { LiveSync } from '@/shared/live';
import { LIMITS, SlidingLimiter } from './limits';

interface SocketData {
  code?: string;
  memberId?: string;
  /** Basit hız sınırı: son 10 saniyedeki mesaj zamanları */
  hits: number[];
}

type AckFn<T> = (res: Ack<T>) => void;

const RATE_LIMIT = 40; // 10 saniyede en fazla mesaj

/** Gerçek istemci adresi. Arkada bir vekil (Railway, Render, nginx...) varsa TRUST_PROXY=1 ayarlanır. */
function clientIp(socket: Socket): string {
  if (process.env.TRUST_PROXY === '1') {
    const fwd = socket.handshake.headers['x-forwarded-for'];
    const first = (Array.isArray(fwd) ? fwd[0] : fwd)?.split(',')[0]?.trim();
    if (first) return first;
  }
  return socket.handshake.address;
}

export function registerSocketHandlers(io: Server, rooms: RoomManager) {
  const createLimiter = new SlidingLimiter(LIMITS.roomsPerHour, 60 * 60_000);
  const failLimiter = new SlidingLimiter(LIMITS.failuresPer10Min, 10 * 60_000);
  const socketsPerIp = new Map<string, number>();
  const tooMany = () => new GameError('Çok fazla deneme yaptın, birkaç dakika sonra tekrar dene');
  const broadcast = (room: Room) => {
    io.to(room.id).emit('room:state', room.view());
    rooms.persist(room);
  };

  /** Bir maçın herkese açık güncellemesini ve teknik direktörlerin gizli bilgilerini gönderir */
  const emitMatch = (room: Room, lm: LiveMatch, now: number) => {
    io.to(room.id).emit('match:tick', tickOf(room, lm, now));
    const f = room.getFixture(lm.fixtureId);
    for (const id of [f.homeId, f.awayId]) {
      const priv = privateOf(room, lm, id);
      if (priv) io.to(`m:${id}`).emit('match:private', priv);
    }
  };

  const liveTick = (room: Room, now: number) => {
    const touched = stepLive(room, now);
    let finished = false;
    for (const id of touched) {
      const lm = room.live.get(id);
      if (!lm) continue;
      emitMatch(room, lm, now);
      if (lm.state.finished) finished = true;
    }
    if (finished) {
      cleanupFinished(room);
      broadcast(room);
    }
  };

  // Zamanlayıcı: açık artırma sürelerini sunucu saatine göre ilerletir
  const timer = setInterval(() => {
    const now = Date.now();
    for (const room of rooms.all()) {
      try {
        if (room.tick(now)) broadcast(room);
        if (room.live.size > 0) liveTick(room, now);
      } catch (err) {
        console.error('[tick] hata', room.code, err);
      }
    }
  }, 250);
  const sweeper = setInterval(() => {
    createLimiter.sweep();
    failLimiter.sweep();
    // Uzun süredir kimsenin bağlanmadığı odaları temizle
    const idleMs = LIMITS.idleRoomDays * 24 * 3600_000;
    for (const room of rooms.all()) {
      if (room.connectedCount() === 0 && Date.now() - room.lastActivity > idleMs) rooms.remove(room.code);
    }
  }, 60_000);
  sweeper.unref?.();
  io.on('close', () => {
    clearInterval(timer);
    clearInterval(sweeper);
  });
  timer.unref?.();

  io.on('connection', (socket: Socket) => {
    const data: SocketData = { hits: [] };
    const ip = clientIp(socket);
    const open = (socketsPerIp.get(ip) ?? 0) + 1;
    socketsPerIp.set(ip, open);
    if (open > LIMITS.socketsPerIp) {
      socket.disconnect(true);
      return;
    }
    socket.on('disconnect', () => {
      const n = (socketsPerIp.get(ip) ?? 1) - 1;
      if (n <= 0) socketsPerIp.delete(ip);
      else socketsPerIp.set(ip, n);
    });

    const rateOk = () => {
      const now = Date.now();
      data.hits = data.hits.filter((t) => now - t < 10_000);
      data.hits.push(now);
      return data.hits.length <= RATE_LIMIT;
    };

    /** Her olay için ortak kalıp: hız sınırı, şema doğrulama, hata yakalama */
    function on<S, T>(event: string, schema: ZodType<S> | null, handler: (input: S) => T) {
      socket.on(event, (raw: unknown, ack?: AckFn<T>) => {
        const reply = typeof ack === 'function' ? ack : () => {};
        if (!rateOk()) return reply({ ok: false, error: 'Çok hızlı işlem yapıyorsun, biraz bekle' });
        try {
          let input = raw as S;
          if (schema) {
            const parsed = schema.safeParse(raw);
            if (!parsed.success) return reply({ ok: false, error: parsed.error.issues[0]?.message ?? 'Geçersiz veri' });
            input = parsed.data;
          }
          reply({ ok: true, data: handler(input) });
        } catch (err) {
          if (err instanceof GameError) return reply({ ok: false, error: err.message });
          console.error(`[socket] ${event} hatası`, err);
          reply({ ok: false, error: 'Sunucuda beklenmeyen bir hata oluştu' });
        }
      });
    }

    /** Soketi bir odadaki üyeye bağlar */
    const attach = (room: Room, memberId: string) => {
      if (data.code && data.memberId) detach();
      data.code = room.code;
      data.memberId = memberId;
      socket.data.memberId = memberId;
      socket.join(room.id);
      socket.join(`m:${memberId}`);
      room.connect(memberId);
    };

    const detach = () => {
      if (!data.code || !data.memberId) return;
      if (rooms.has(data.code)) {
        const room = rooms.get(data.code);
        room.disconnect(data.memberId);
        socket.leave(room.id);
        socket.leave(`m:${data.memberId}`);
        io.to(room.id).emit('room:state', room.view());
      }
      data.code = undefined;
      data.memberId = undefined;
      socket.data.memberId = undefined;
    };

    const current = (): { room: Room; memberId: string } => {
      if (!data.code || !data.memberId || !rooms.has(data.code)) throw new GameError('Önce bir odaya katılmalısın');
      return { room: rooms.get(data.code), memberId: data.memberId };
    };

    on('room:create', createRoomSchema, ({ name, teamName }): { session: SessionInfo; room: RoomView } => {
      if (!createLimiter.hit(ip)) throw new GameError('Bu adresten çok fazla oda açıldı, daha sonra tekrar dene');
      if (rooms.all().length >= LIMITS.maxRooms) throw new GameError('Sunucu şu an dolu, daha sonra tekrar dene');
      const room = rooms.create();
      const { member, token } = room.addMember(name, teamName);
      attach(room, member.id);
      broadcast(room);
      return { session: { roomCode: room.code, memberId: member.id, token }, room: room.view() };
    });

    on('room:join', joinRoomSchema, ({ code, name, teamName }): { session: SessionInfo; room: RoomView } => {
      if (failLimiter.blocked(ip)) throw tooMany();
      let room: Room;
      try {
        room = rooms.get(code);
      } catch (err) {
        failLimiter.hit(ip);
        throw err;
      }
      const { member, token } = room.addMember(name, teamName);
      attach(room, member.id);
      broadcast(room);
      return { session: { roomCode: room.code, memberId: member.id, token }, room: room.view() };
    });

    on('session:resume', resumeSchema, ({ code, memberId, token }): { room: RoomView } => {
      if (failLimiter.blocked(ip)) throw tooMany();
      let room: Room;
      try {
        room = rooms.get(code);
        room.verifyToken(memberId, token);
      } catch (err) {
        failLimiter.hit(ip);
        throw err;
      }
      attach(room, memberId);
      broadcast(room);
      return { room: room.view() };
    });

    on('lobby:ready', readySchema, ({ ready }) => {
      const { room, memberId } = current();
      room.setReady(memberId, ready);
      broadcast(room);
    });

    on('lobby:teamName', teamNameSchema, ({ teamName }) => {
      const { room, memberId } = current();
      room.setTeamName(memberId, teamName);
      broadcast(room);
    });

    on('lobby:settings', settingsPatchSchema, (patch) => {
      const { room, memberId } = current();
      room.updateSettings(memberId, patch);
      broadcast(room);
    });

    on('lobby:addBot', null, () => {
      const { room, memberId } = current();
      room.addBot(memberId);
      broadcast(room);
    });

    on('lobby:kick', kickSchema, ({ memberId: target }) => {
      const { room, memberId } = current();
      room.kick(memberId, target);
      // Atılan oyuncunun soketlerini odadan çıkar
      for (const s of io.sockets.sockets.values()) {
        if ((s.data as { memberId?: string }).memberId === target) {
          s.emit('room:kicked');
          s.leave(room.id);
        }
      }
      broadcast(room);
    });

    on('lobby:leave', null, () => {
      const { room, memberId } = current();
      room.leave(memberId);
      socket.leave(room.id);
      data.code = undefined;
      data.memberId = undefined;
      socket.data.memberId = undefined;
      if (room.members.length === 0) rooms.remove(room.code);
      else broadcast(room);
    });

    on('lobby:start', null, () => {
      const { room, memberId } = current();
      room.start(memberId);
      broadcast(room);
    });

    on('season:summary', null, () => {
      const { room } = current();
      return room.seasonSummary();
    });

    on('season:new', null, () => {
      const { room, memberId } = current();
      room.newSeason(memberId);
      broadcast(room);
    });

    on('auction:bid', bidSchema, ({ lotNo, amount }) => {
      const { room, memberId } = current();
      room.bid(memberId, lotNo, amount);
      broadcast(room);
    });

    on('auction:pass', passSchema, ({ lotNo }) => {
      const { room, memberId } = current();
      room.pass(memberId, lotNo);
      if (!room.tick()) io.to(room.id).emit('room:state', room.view());
      else broadcast(room);
    });

    on('auction:formation', auctionFormationSchema, ({ formation }) => {
      const { room, memberId } = current();
      room.setAuctionFormation(memberId, formation);
      io.to(room.id).emit('room:state', room.view());
    });

    /** Futbolcu havuzu büyük ve sabit olduğu için her durum mesajında değil, bir kez istenir */
    on('game:players', null, () => {
      const { room } = current();
      return { seed: room.poolSeed, players: room.players };
    });

    on('team:setup', setupSchema, (setup) => {
      const { room, memberId } = current();
      room.updateSetup(memberId, setup);
      broadcast(room);
    });

    on('transfer:offer', offerSchema, (draft) => {
      const { room, memberId } = current();
      const offer = room.createOffer(memberId, draft);
      broadcast(room);
      return { id: offer.id };
    });

    on('transfer:respond', respondSchema, ({ offerId, accept }) => {
      const { room, memberId } = current();
      room.respondOffer(memberId, offerId, accept);
      broadcast(room);
    });

    on('transfer:cancel', cancelOfferSchema, ({ offerId }) => {
      const { room, memberId } = current();
      room.cancelOffer(memberId, offerId);
      broadcast(room);
    });

    on('transfer:window', windowSchema, ({ open }) => {
      const { room, memberId } = current();
      room.setTransferWindow(memberId, open);
      broadcast(room);
    });

    // ---------------- Canlı maç ----------------
    on('match:start', null, () => {
      const { room, memberId } = current();
      const ids = startRound(room, memberId);
      const now = Date.now();
      broadcast(room);
      for (const id of ids) emitMatch(room, room.live.get(id)!, now);
      return { started: ids.length };
    });

    /** Yeniden bağlanan veya sayfayı açan oyuncu, oynanan maçların güncel durumunu ve olay geçmişini alır */
    on('match:sync', null, (): LiveSync => {
      const { room, memberId } = current();
      const now = Date.now();
      const ticks = [...room.live.values()].map((lm) => syncTick(room, lm, now));
      const privates = [...room.live.values()].map((lm) => privateOf(room, lm, memberId)).filter((p) => p !== null);
      return { ticks, privates };
    });

    on('match:report', fixtureRefSchema, ({ fixtureId }) => {
      const { room } = current();
      const r = room.reports[fixtureId];
      if (!r) throw new GameError('Bu maçın raporu henüz yok');
      return r;
    });

    on('match:reports', null, () => {
      const { room } = current();
      return room.reports;
    });

    const afterCoach = (room: Room, lm: LiveMatch) => {
      emitMatch(room, lm, Date.now());
    };

    on('match:tactics', matchTacticsSchema, ({ fixtureId, tactics }) => {
      const { room, memberId } = current();
      afterCoach(room, coachTactics(room, memberId, fixtureId, tactics));
    });

    on('match:offsets', matchOffsetsSchema, ({ fixtureId, offsets }) => {
      const { room, memberId } = current();
      afterCoach(room, coachOffsets(room, memberId, fixtureId, offsets));
    });

    on('match:sub', matchSubSchema, ({ fixtureId, outId, inId }) => {
      const { room, memberId } = current();
      afterCoach(room, coachSub(room, memberId, fixtureId, outId, inId));
    });

    on('match:decision', matchDecisionSchema, ({ fixtureId, decisionId, optionId }) => {
      const { room, memberId } = current();
      afterCoach(room, coachDecision(room, memberId, fixtureId, decisionId, optionId));
    });

    socket.on('disconnect', () => detach());
  });
}
