// Bütün odaları bellekte tutar; her değişiklikten sonra kalıcı depoya yazar.
import { generateRoomCode } from './code';
import { GameError, Room } from './room';
import type { RoomStore } from '../persistence';

export class RoomManager {
  private rooms = new Map<string, Room>();

  constructor(private store: RoomStore) {}

  async loadAll() {
    const rooms = await this.store.loadAll();
    for (const r of rooms) this.rooms.set(r.code, r);
    return rooms.length;
  }

  create(): Room {
    const code = generateRoomCode((c) => this.rooms.has(c));
    const room = new Room(code);
    this.rooms.set(code, room);
    return room;
  }

  get(code: string): Room {
    const room = this.rooms.get(code.toUpperCase());
    if (!room) throw new GameError('Bu davet koduyla bir oda bulunamadı');
    return room;
  }

  has(code: string) {
    return this.rooms.has(code.toUpperCase());
  }

  remove(code: string) {
    this.rooms.delete(code);
    void this.store.delete(code);
  }

  /** Oda durumunu kaydeder (hata oyunu durdurmaz, yalnızca loglanır) */
  persist(room: Room) {
    room.lastActivity = Date.now();
    this.store.save(room).catch((err) => console.error('[db] Oda kaydedilemedi', room.code, err));
  }

  all(): Room[] {
    return [...this.rooms.values()];
  }
}
