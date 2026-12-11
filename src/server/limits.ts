// Kötüye kullanım sınırları: IP başına oda açma, başarısız giriş denemesi ve eş zamanlı bağlantı.

/** Kayan pencereli sayaç: `max` olaydan fazlası `windowMs` içinde olursa reddeder */
export class SlidingLimiter {
  private hits = new Map<string, number[]>();
  constructor(
    private max: number,
    private windowMs: number,
  ) {}

  /** Olayı kaydeder; sınır aşıldıysa false döner */
  hit(key: string, now = Date.now()): boolean {
    const list = (this.hits.get(key) ?? []).filter((t) => now - t < this.windowMs);
    list.push(now);
    this.hits.set(key, list);
    return list.length <= this.max;
  }

  /** Kayıt eklemeden sınırın dolup dolmadığına bakar */
  blocked(key: string, now = Date.now()): boolean {
    return (this.hits.get(key) ?? []).filter((t) => now - t < this.windowMs).length >= this.max;
  }

  /** Eski kayıtları temizler (bellek şişmesin) */
  sweep(now = Date.now()) {
    for (const [k, v] of this.hits) {
      const fresh = v.filter((t) => now - t < this.windowMs);
      if (fresh.length) this.hits.set(k, fresh);
      else this.hits.delete(k);
    }
  }
}

export const LIMITS = {
  /** IP başına saatte açılabilecek oda */
  roomsPerHour: Number(process.env.LIMIT_ROOMS_PER_HOUR ?? 12),
  /** IP başına 10 dakikada başarısız oda girişi / oturum denemesi (kod tahmini engeli) */
  failuresPer10Min: Number(process.env.LIMIT_FAILURES ?? 20),
  /** IP başına eş zamanlı soket */
  socketsPerIp: Number(process.env.LIMIT_SOCKETS_PER_IP ?? 40),
  /** Sunucudaki toplam oda sayısı */
  maxRooms: Number(process.env.MAX_ROOMS ?? 500),
  /** Bağlantısı olmayan odanın silinmeden önce bekleme süresi (gün) */
  idleRoomDays: Number(process.env.IDLE_ROOM_DAYS ?? 14),
};
