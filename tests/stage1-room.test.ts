import { describe, expect, it } from 'vitest';
import { GameError, Room } from '@/server/rooms/room';
import { generateRoomCode } from '@/server/rooms/code';
import { RoomManager } from '@/server/rooms/manager';
import { MemoryStore } from '@/server/persistence';

describe('Davet kodu', () => {
  it('3 harf + 3 rakam, karışan karakter yok', () => {
    for (let i = 0; i < 500; i++) {
      const code = generateRoomCode(() => false);
      expect(code).toMatch(/^[A-HJ-NP-Z]{3}[2-9]{3}$/);
    }
  });
  it('kullanılan kodu tekrar vermez', () => {
    const used = new Set<string>();
    for (let i = 0; i < 2000; i++) {
      const c = generateRoomCode((x) => used.has(x));
      expect(used.has(c)).toBe(false);
      used.add(c);
    }
  });
});

describe('Lobi kuralları', () => {
  const setup = () => {
    const room = new Room('FTB729');
    const alp = room.addMember('Alp', 'Alp FK');
    const ahmet = room.addMember('Ahmet', 'Ahmetspor');
    return { room, alp, ahmet };
  };

  it('ilk giren oda yöneticisi olur ve herkes eşit bütçe alır', () => {
    const { room, alp, ahmet } = setup();
    expect(room.hostId).toBe(alp.member.id);
    expect(alp.member.isHost).toBe(true);
    expect(ahmet.member.isHost).toBe(false);
    expect(alp.member.budget).toBe(100_000_000);
    expect(ahmet.member.budget).toBe(alp.member.budget);
  });

  it('aynı isim veya takım adı kullanılamaz (büyük/küçük harf fark etmez)', () => {
    const { room } = setup();
    expect(() => room.addMember('alp', 'Başka')).toThrow(GameError);
    expect(() => room.addMember('Mehmet', 'ALP FK')).toThrow(GameError);
  });

  it('maksimum oyuncu sayısı aşılamaz', () => {
    const { room, alp } = setup();
    room.updateSettings(alp.member.id, { maxPlayers: 3 });
    room.addMember('Mehmet', 'Mehmet SK');
    expect(() => room.addMember('Can', 'Can FK')).toThrow('Oda dolu');
  });

  it('herkes hazır olmadan oyun başlamaz', () => {
    const { room, alp, ahmet } = setup();
    expect(() => room.start(alp.member.id)).toThrow(/Hazır olmayan/);
    room.setReady(ahmet.member.id, true);
    room.start(alp.member.id);
    expect(room.phase).toBe('AUCTION');
  });

  it('tek kişiyle oyun başlamaz', () => {
    const room = new Room('ABC234');
    const alp = room.addMember('Alp', 'Alp FK');
    expect(() => room.start(alp.member.id)).toThrow(/en az 2/);
  });

  it('yalnızca yönetici ayar değiştirebilir ve başlatabilir', () => {
    const { room, ahmet } = setup();
    room.setReady(ahmet.member.id, true);
    expect(() => room.updateSettings(ahmet.member.id, { squadSize: 20 })).toThrow(/yalnızca oda yöneticisi/);
    expect(() => room.start(ahmet.member.id)).toThrow(/yalnızca oda yöneticisi/);
  });

  it('ayar değişince hazır durumları sıfırlanır, bütçe değişince herkese yeni bütçe verilir', () => {
    const { room, alp, ahmet } = setup();
    room.setReady(ahmet.member.id, true);
    room.updateSettings(alp.member.id, { startingBudget: 150_000_000, transfersEnabled: true });
    expect(room.getMember(ahmet.member.id).isReady).toBe(false);
    expect(room.members.every((m) => m.budget === 150_000_000)).toBe(true);
    expect(room.settings.transfersEnabled).toBe(true);
  });

  it('oyuncu sayısı sınırı mevcut oyuncu sayısının altına inemez', () => {
    const { room, alp } = setup();
    room.addMember('Mehmet', 'Mehmet SK');
    expect(() => room.updateSettings(alp.member.id, { maxPlayers: 2 })).toThrow(/3 oyuncu var/);
  });

  it('oyun başladıktan sonra yeni oyuncu katılamaz, ayar değişmez', () => {
    const { room, alp, ahmet } = setup();
    room.setReady(ahmet.member.id, true);
    room.start(alp.member.id);
    expect(() => room.addMember('Geç', 'Geç FK')).toThrow(/Oyun başladı/);
    expect(() => room.updateSettings(alp.member.id, { squadSize: 20 })).toThrow(/Oyun başladı/);
  });

  it('yönetici ayrılırsa yönetim sıradaki oyuncuya geçer', () => {
    const { room, alp, ahmet } = setup();
    room.leave(alp.member.id);
    expect(room.hostId).toBe(ahmet.member.id);
    expect(room.getMember(ahmet.member.id).isHost).toBe(true);
  });

  it('yeniden bağlanma anahtarı doğrulanır, yanlış anahtar reddedilir', () => {
    const { room, alp } = setup();
    expect(room.verifyToken(alp.member.id, alp.token).id).toBe(alp.member.id);
    expect(() => room.verifyToken(alp.member.id, 'x'.repeat(48))).toThrow(GameError);
    // Anahtarın kendisi saklanmaz, yalnızca özeti
    expect(JSON.stringify(room.toSnapshot())).not.toContain(alp.token);
  });

  it('bağlantı durumu birden fazla sekmeyi doğru sayar', () => {
    const { room, alp } = setup();
    room.connect(alp.member.id);
    room.connect(alp.member.id);
    room.disconnect(alp.member.id);
    expect(room.isConnected(alp.member.id)).toBe(true);
    room.disconnect(alp.member.id);
    expect(room.isConnected(alp.member.id)).toBe(false);
  });

  it('anlık görüntüden geri yüklenen oda aynı durumu taşır', async () => {
    const store = new MemoryStore();
    const mgr = new RoomManager(store);
    const room = mgr.create();
    const a = room.addMember('Alp', 'Alp FK');
    room.addMember('Ahmet', 'Ahmetspor');
    await store.save(room);
    const mgr2 = new RoomManager(store);
    await mgr2.loadAll();
    const restored = mgr2.get(room.code);
    expect(restored.view().members.map((m) => m.name)).toEqual(['Alp', 'Ahmet']);
    expect(restored.verifyToken(a.member.id, a.token).name).toBe('Alp');
  });
});
