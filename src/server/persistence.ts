// Oda durumunun kalıcı saklanması. DATABASE_URL varsa PostgreSQL (Prisma), yoksa yalnızca bellek.
import { Room, type RoomSnapshot } from './rooms/room';

export interface RoomStore {
  loadAll(): Promise<Room[]>;
  save(room: Room): Promise<void>;
  delete(code: string): Promise<void>;
}

export class MemoryStore implements RoomStore {
  private data = new Map<string, RoomSnapshot>();
  async loadAll() {
    return [...this.data.values()].map((s) => Room.fromSnapshot(structuredClone(s)));
  }
  async save(room: Room) {
    this.data.set(room.code, structuredClone(room.toSnapshot()));
  }
  async delete(code: string) {
    this.data.delete(code);
  }
}

export class PrismaStore implements RoomStore {
  // Aynı oda için yazmaları sıraya koyar, böylece eski durum yenisinin üstüne yazılmaz.
  private queues = new Map<string, Promise<void>>();

  constructor(private prisma: import('@prisma/client').PrismaClient) {}

  async loadAll() {
    const rows = await this.prisma.room.findMany({ where: { phase: { not: 'CLOSED' } } });
    return rows.map((r) => Room.fromSnapshot(r.state as unknown as RoomSnapshot));
  }

  save(room: Room): Promise<void> {
    const snap = room.toSnapshot();
    const prev = this.queues.get(room.code) ?? Promise.resolve();
    const next = prev.catch(() => {}).then(() => this.write(snap));
    this.queues.set(room.code, next);
    return next;
  }

  private async write(snap: RoomSnapshot) {
    const state = JSON.parse(JSON.stringify(snap));
    await this.prisma.$transaction([
      this.prisma.room.upsert({
        where: { id: snap.id },
        create: { id: snap.id, code: snap.code, phase: snap.phase, seasonNumber: snap.seasonNumber, settings: state.settings, state },
        update: { phase: snap.phase, seasonNumber: snap.seasonNumber, settings: state.settings, state },
      }),
      this.prisma.member.deleteMany({ where: { roomId: snap.id, id: { notIn: snap.members.map((m) => m.id) } } }),
      ...snap.members.map((m) =>
        this.prisma.member.upsert({
          where: { id: m.id },
          create: { id: m.id, roomId: snap.id, name: m.name, teamName: m.teamName, tokenHash: m.tokenHash, isHost: m.isHost, isReady: m.isReady, budget: m.budget },
          update: { name: m.name, teamName: m.teamName, isHost: m.isHost, isReady: m.isReady, budget: m.budget },
        }),
      ),
    ]);
  }

  async delete(code: string) {
    await this.prisma.room.deleteMany({ where: { code } });
  }
}

export async function createStore(): Promise<RoomStore> {
  if (!process.env.DATABASE_URL) {
    console.warn('[db] DATABASE_URL tanımlı değil: oyun yalnızca bellekte çalışacak (sunucu kapanınca odalar silinir).');
    return new MemoryStore();
  }
  const { PrismaClient } = await import('@prisma/client');
  const prisma = new PrismaClient();
  await prisma.$connect();
  console.log('[db] PostgreSQL bağlantısı kuruldu');
  return new PrismaStore(prisma);
}
