import { describe, expect, it } from 'vitest';
import { Room } from '@/server/rooms/room';
import { ANTI_SNIPE_MS, INTERMISSION_MS, createAuction, maxBid, setAuctionFormation, squadRuleBlock, type AuctionContext } from '@/server/auction/auction';
import { totalMissing } from '@/shared/squad-rules';
import { generatePool, MIN_PRICE } from '@/data/players';
import { computeOverall, POSITION_GROUP, positionFit } from '@/shared/football';
import { defaultSetup } from '@/shared/team';
import { validateSetup } from '@/server/team/setup';

function startedRoom(n = 3, patch = {}) {
  const room = new Room('ABC234');
  const members = ['Alp', 'Ahmet', 'Mehmet', 'Can', 'Ece', 'Deniz', 'Selin', 'Kaan'].slice(0, n).map((name) => room.addMember(name, `${name} FK`).member);
  room.updateSettings(members[0].id, { squadSize: 16, auctionSeconds: 10, ...patch });
  for (const m of members.slice(1)) room.setReady(m.id, true);
  room.start(members[0].id);
  return { room, members };
}

describe('Futbolcu havuzu', () => {
  it('aynı tohum aynı havuzu üretir, reyting özelliklerden hesaplanır', () => {
    const a = generatePool(7, 4, 18, 'standart');
    const b = generatePool(7, 4, 18, 'standart');
    expect(a).toEqual(b);
    for (const p of a) {
      expect(p.overall).toBe(computeOverall(p.position, p.attrs));
      for (const v of Object.values(p.attrs)) expect(v).toBeGreaterThanOrEqual(15);
      expect(p.value).toBeGreaterThanOrEqual(MIN_PRICE);
    }
  });
  it('her takım için en az 2 kaleci ve kadroları dolduracak kadar futbolcu vardır', () => {
    for (const teams of [2, 5, 8]) {
      const pool = generatePool(1, teams, 22, 'standart');
      expect(pool.filter((p) => p.position === 'GK').length).toBeGreaterThanOrEqual(teams * 2);
      expect(pool.length).toBeGreaterThan(teams * 22);
    }
  });
  it('yıldız havuzunun ortalama reytingi daha yüksektir', () => {
    const avg = (xs: { overall: number }[]) => xs.reduce((s, p) => s + p.overall, 0) / xs.length;
    expect(avg(generatePool(3, 4, 18, 'yildizlar'))).toBeGreaterThan(avg(generatePool(3, 4, 18, 'standart')) + 4);
  });
  it('yanlış mevki performansı düşürür', () => {
    expect(positionFit('ST', 'ST')).toBe(1);
    expect(positionFit('ST', 'AM')).toBeLessThan(1);
    expect(positionFit('ST', 'CB')).toBeLessThan(positionFit('ST', 'AM'));
    expect(positionFit('CB', 'GK')).toBeLessThan(0.5);
  });
});

describe('AŞAMA 2: açık artırma', () => {
  it('oyun başlayınca herkes eşit bütçeyle açık artırmaya girer ve ilk futbolcu çıkar', () => {
    const { room, members } = startedRoom();
    expect(room.phase).toBe('AUCTION');
    expect(new Set(room.members.map((m) => m.budget))).toEqual(new Set([100_000_000]));
    room.tick(1000);
    const lot = room.auction!.lot!;
    expect(lot).toBeTruthy();
    expect(lot.startPrice).toBeGreaterThanOrEqual(MIN_PRICE);
    expect(room.view().auction!.maxBids[members[0].id]).toBeGreaterThan(0);
  });

  it('teklif sırası: başlangıç fiyatı, minimum artış, süre bitince en yüksek teklife satış, bütçeden düşme', () => {
    const { room, members } = startedRoom();
    const [alp, ahmet, mehmet] = members;
    room.tick(0);
    const lot = room.auction!.lot!;
    const start = lot.startPrice;
    expect(() => room.bid(alp.id, lot.lotNo, start - 100_000, 100)).toThrow(/en az/);
    room.bid(alp.id, lot.lotNo, start, 100);
    expect(() => room.bid(ahmet.id, lot.lotNo, start + 100_000, 200)).toThrow(/en az/); // artış 500 bin
    room.bid(ahmet.id, lot.lotNo, start + 500_000, 200);
    room.bid(mehmet.id, lot.lotNo, start + 2_000_000, 300);
    room.bid(alp.id, lot.lotNo, start + 3_000_000, 400);
    expect(() => room.bid(alp.id, lot.lotNo, start + 4_000_000, 450)).toThrow(/zaten senin/);
    room.tick(lot.endsAt);
    expect(room.auction!.intermission!.result).toMatchObject({ playerId: lot.playerId, memberId: alp.id, price: start + 3_000_000 });
    expect(room.getMember(alp.id).budget).toBe(100_000_000 - start - 3_000_000);
    expect(room.squads[alp.id]).toEqual([{ playerId: lot.playerId, price: start + 3_000_000 }]);
    expect(room.getMember(ahmet.id).budget).toBe(100_000_000);
    // Ara bitince yeni futbolcu çıkar, eski tura teklif verilemez
    room.tick(lot.endsAt + INTERMISSION_MS);
    expect(room.auction!.lot!.playerId).not.toBe(lot.playerId);
    expect(() => room.bid(ahmet.id, lot.lotNo, 50_000_000, lot.endsAt + INTERMISSION_MS + 10)).toThrow(/bitti/);
  });

  it('son saniyelerde gelen teklif süreyi uzatır', () => {
    const { room, members } = startedRoom();
    room.tick(0);
    const lot = room.auction!.lot!;
    const originalEnd = lot.endsAt;
    const late = originalEnd - 1000;
    room.bid(members[1].id, lot.lotNo, lot.startPrice, late);
    expect(room.auction!.lot!.endsAt).toBe(late + ANTI_SNIPE_MS);
    room.tick(originalEnd + 10); // eski bitiş anında satılmaz
    expect(room.auction!.lot).toBeTruthy();
  });

  it('eşzamanlı aynı tutarlı iki tekliften yalnızca ilk işlenen geçerli olur', () => {
    const { room, members } = startedRoom();
    room.tick(0);
    const lot = room.auction!.lot!;
    const results = [members[1], members[2]].map((m) => {
      try {
        room.bid(m.id, lot.lotNo, lot.startPrice + 1_000_000, 500);
        return true;
      } catch {
        return false;
      }
    });
    expect(results).toEqual([true, false]);
    expect(room.auction!.lot!.highestBidderId).toBe(members[1].id);
  });

  it('bütçe, kadroyu tamamlamak için gereken rezervi aşamaz', () => {
    const { room, members } = startedRoom(2, { startingBudget: 20_000_000, minIncrement: 100_000 });
    room.tick(0);
    const lot = room.auction!.lot!;
    const reserve = 15 * MIN_PRICE; // 16 kişilik kadroda 15 boş yer kalacak
    expect(() => room.bid(members[0].id, lot.lotNo, 20_000_000 - reserve + 100_000, 10)).toThrow(/Bütçen yetersiz/);
    room.bid(members[0].id, lot.lotNo, Math.max(lot.startPrice, 20_000_000 - reserve), 10);
  });

  it('herkes pas geçerse futbolcu beklemeden satılır', () => {
    const { room, members } = startedRoom();
    room.tick(0);
    const lot = room.auction!.lot!;
    room.bid(members[0].id, lot.lotNo, lot.startPrice, 10);
    room.pass(members[1].id, lot.lotNo);
    expect(room.tick(20)).toBe(false);
    room.pass(members[2].id, lot.lotNo);
    expect(room.tick(30)).toBe(true);
    expect(room.auction!.intermission!.result.memberId).toBe(members[0].id);
  });

  it.each([2, 4, 6, 8])('tam bir açık artırma (%i takım): kimse eksiye düşmez, futbolcu iki takıma satılmaz, her kadro dolu ve kalecili', (n) => {
    for (let rep = 0; rep < 5; rep++) {
    const { room, members } = startedRoom(n);
    let now = 0;
    let guard = 0;
    // Basit botlar: rastgele teklif verir veya pas geçer
    let seed = 12345;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
    while (room.phase === 'AUCTION' && guard++ < 50_000) {
      room.tick(now);
      const lot = room.auction?.lot;
      if (lot && !room.auction!.intermission) {
        for (const m of members) {
          const r = rnd();
          const view = room.view().auction!;
          if (r < 0.25 && view.maxBids[m.id] >= view.nextMinimum && lot.highestBidderId !== m.id) {
            const amount = Math.min(view.maxBids[m.id], view.nextMinimum + Math.floor(rnd() * 4) * 500_000);
            try {
              room.bid(m.id, lot.lotNo, amount, now);
            } catch {
              /* geçersiz teklif reddedilir */
            }
          } else if (r > 0.7 && lot.highestBidderId !== m.id) {
            try {
              room.pass(m.id, lot.lotNo);
            } catch {
              /* */
            }
          }
        }
      }
      now += 1000;
    }
    expect(room.phase).toBe('LEAGUE');
    const owned = Object.values(room.squads).flat().map((e) => e.playerId);
    expect(new Set(owned).size).toBe(owned.length);
    for (const m of room.members) {
      expect(m.budget).toBeGreaterThanOrEqual(0);
      const spent = room.squads[m.id].reduce((s, e) => s + e.price, 0);
      expect(m.budget + spent).toBe(100_000_000);
      expect(room.squads[m.id]).toHaveLength(16);
      expect(room.squadPlayers(m.id).some((p) => p.position === 'GK')).toBe(true);
      // Açık artırma bitince otomatik geçerli bir kadro kurulur
      expect(room.setups[m.id].lineup).toHaveLength(11);
    }
    }
  });
});

describe('Kadro kurma', () => {
  const pool = generatePool(99, 2, 18, 'standart');
  const squad = [
    ...pool.filter((p) => p.position === 'GK').slice(0, 2),
    ...pool.filter((p) => p.position !== 'GK').slice(0, 16),
  ];

  it('otomatik kadro: kaleci kalede, 11 farklı oyuncu, duran top oyuncuları ilk 11de', () => {
    const s = defaultSetup(squad, '4-4-2');
    expect(new Set(s.lineup).size).toBe(11);
    expect(squad.find((p) => p.id === s.lineup[0])!.position).toBe('GK');
    expect(s.lineup).toContain(s.penaltyId);
    expect(validateSetup(s, squad)).toBeTruthy();
  });

  it('geçersiz kadrolar reddedilir', () => {
    const s = defaultSetup(squad);
    expect(() => validateSetup({ ...s, lineup: s.lineup.slice(0, 10) }, squad)).toThrow(/11/);
    expect(() => validateSetup({ ...s, lineup: [...s.lineup.slice(0, 10), s.lineup[0]] }, squad)).toThrow(/iki kez/);
    expect(() => validateSetup({ ...s, captainId: s.bench[0] }, squad)).toThrow(/Kaptan/);
    expect(() => validateSetup({ ...s, lineup: [...s.lineup.slice(0, 10), 'baskasinin-oyuncusu'] }, squad)).toThrow(/Kadronda olmayan/);
  });
});

describe('Kadro kuralları: ilk 11 ve mevkiler', () => {
  it('varsayılan kadro 11 kişidir ve 11 kişilik oda ayarı kabul edilir', () => {
    const room = new Room('ABC234');
    room.addMember('Alp', 'Alp FK');
    expect(room.settings.squadSize).toBe(11);
  });

  it('dolu bir mevki grubundan oyuncu alınamaz, eksik mevki varken kalan yerler ona ayrılır', () => {
    const pool = generatePool(5, 2, 11, 'standart');
    const players = new Map(pool.map((p) => [p.id, p]));
    const byGroup = (g: string) => pool.filter((p) => POSITION_GROUP[p.position] === g);
    // 4-3-3: 1 KL, 4 defans, 3 orta saha, 3 hücum. Elimizde 1 KL + 4 defans + 3 orta saha + 2 hücum var
    const squad = [byGroup('GK')[0], ...byGroup('DEF').slice(0, 4), ...byGroup('MID').slice(0, 3), ...byGroup('FWD').slice(0, 2)].map((p) => p.id);
    const ctx: AuctionContext = {
      players,
      memberIds: ['a'],
      budgets: { a: 50_000_000 },
      squads: { a: squad },
      squadSize: 11,
      auctionMs: 10_000,
      minIncrement: 500_000,
      formations: {},
    };
    const extraDef = byGroup('DEF')[5].id;
    const fwd = byGroup('FWD')[5].id;
    expect(maxBid(ctx, 'a', extraDef)).toBe(0);
    expect(squadRuleBlock(ctx, 'a', extraDef)).toMatch(/1 hücum/);
    expect(maxBid(ctx, 'a', fwd)).toBe(50_000_000);
    // 16 kişilik kadroda fazladan defans alınabilir (yedek yeri var)
    expect(maxBid({ ...ctx, squadSize: 16 }, 'a', extraDef)).toBeGreaterThan(0);
  });

  it('diziliş değişikliği yalnızca kadro yeni dizilişe sığıyorsa kabul edilir', () => {
    const pool = generatePool(6, 2, 11, 'standart');
    const players = new Map(pool.map((p) => [p.id, p]));
    const defs = pool.filter((p) => POSITION_GROUP[p.position] === 'DEF').slice(0, 5).map((p) => p.id);
    const state = createAuction([]);
    const ctx: AuctionContext = { players, memberIds: ['a'], budgets: { a: 1e8 }, squads: { a: defs }, squadSize: 11, auctionMs: 1, minIncrement: 1, formations: {} };
    // 5 defansla 4-3-3 (4 defans) artık mümkün değil ama 5-3-2 mümkün
    expect(() => setAuctionFormation(state, ctx, 'a', '4-3-3')).toThrow(/geçemezsin/);
    setAuctionFormation(state, ctx, 'a', '5-3-2');
    expect(state.formations!.a).toBe('5-3-2');
  });

  it.each([2, 4, 8])('11 kişilik tam açık artırma (%i takım): her takımın dizilişindeki bütün mevkiler dolu', (n) => {
    const { room, members } = startedRoom(n, { squadSize: 11 });
    const formations = ['4-4-2', '3-5-2', '5-3-2', '4-2-3-1', '3-4-3', '4-1-4-1', '4-3-3', '4-4-2'] as const;
    members.forEach((m, i) => room.setAuctionFormation(m.id, formations[i]));
    let now = 0;
    let guard = 0;
    while (room.phase === 'AUCTION' && guard++ < 50_000) {
      room.tick(now);
      const lot = room.auction?.lot;
      if (lot && !room.auction!.intermission && !lot.highestBidderId) {
        const v = room.view().auction!;
        const bidder = members[guard % n];
        if (v.maxBids[bidder.id] >= v.nextMinimum) room.bid(bidder.id, lot.lotNo, v.nextMinimum, now);
      }
      now += 3000;
    }
    expect(room.phase).toBe('LEAGUE');
    members.forEach((m, i) => {
      const squad = room.squadPlayers(m.id);
      expect(squad).toHaveLength(11);
      expect(totalMissing(formations[i], squad.map((p) => p.position))).toBe(0);
      expect(room.setups[m.id].formation).toBe(formations[i]);
      expect(validateSetup(room.setups[m.id], squad)).toBeTruthy();
    });
  });
});
