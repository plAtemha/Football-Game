import { describe, expect, it } from 'vitest';
import { generateFixtures } from '@/server/league/fixtures';
import { computeStandings } from '@/server/league/standings';
import { Room } from '@/server/rooms/room';
import type { Fixture } from '@/shared/types';

const ids = (n: number) => Array.from({ length: n }, (_, i) => `t${i + 1}`);

describe('Otomatik fikstür', () => {
  it.each([2, 3, 4, 5, 6, 7, 8])('%i takım: herkes herkesle bir iç saha bir deplasman oynar, haftada en fazla bir maç', (n) => {
    const teams = ids(n);
    const fx = generateFixtures(teams, true, 42);
    expect(fx).toHaveLength(n * (n - 1));
    for (const a of teams)
      for (const b of teams) {
        if (a === b) continue;
        expect(fx.filter((f) => f.homeId === a && f.awayId === b)).toHaveLength(1);
      }
    const rounds = new Set(fx.map((f) => f.round));
    for (const r of rounds) {
      const inRound = fx.filter((f) => f.round === r).flatMap((f) => [f.homeId, f.awayId]);
      expect(new Set(inRound).size).toBe(inRound.length);
    }
    expect(rounds.size).toBe(2 * (n % 2 === 0 ? n - 1 : n));
    // Ev sahipliği dengeli
    for (const t of teams) expect(fx.filter((f) => f.homeId === t)).toHaveLength(n - 1);
  });
  it('tek devrede her eşleşme bir kez oynanır', () => {
    const fx = generateFixtures(ids(6), false, 1);
    expect(fx).toHaveLength(15);
  });
});

const played = (round: number, homeId: string, awayId: string, hg: number, ag: number): Fixture => ({
  id: `${round}-${homeId}-${awayId}`,
  round,
  homeId,
  awayId,
  status: 'PLAYED',
  homeGoals: hg,
  awayGoals: ag,
  seed: 0,
});

describe('Puan tablosu', () => {
  it('galibiyet 3, beraberlik 1, mağlubiyet 0; averaj ve atılan gol', () => {
    const table = computeStandings(['A', 'B', 'C'], [played(1, 'A', 'B', 2, 0), played(2, 'B', 'C', 1, 1), played(3, 'C', 'A', 3, 3)]);
    const a = table.find((r) => r.memberId === 'A')!;
    expect(a).toMatchObject({ played: 2, won: 1, drawn: 1, lost: 0, goalsFor: 5, goalsAgainst: 3, goalDiff: 2, points: 4 });
    expect(table[0].memberId).toBe('A');
  });
  it('puan ve averaj eşitse atılan gol, o da eşitse ikili averaj belirler', () => {
    // A ve B: 3 puan, averaj 0, atılan gol eşit. A, B'yi yendi -> A önde
    const t1 = computeStandings(['A', 'B', 'C'], [played(1, 'A', 'B', 2, 1), played(2, 'C', 'A', 2, 1), played(3, 'B', 'C', 2, 1)]);
    expect(t1.map((r) => r.memberId).slice(0, 3)).toEqual(['A', 'B', 'C']);
    // A, B, C: hepsi 3 puan ve 0 averaj. C 3 golle önde; A ile B tamamen eşit, B aralarındaki maçı kazandı.
    const t2 = computeStandings(['A', 'B', 'C'], [played(1, 'A', 'B', 0, 1), played(2, 'A', 'C', 2, 1), played(3, 'B', 'C', 1, 2)]);
    expect(t2.map((r) => r.memberId)).toEqual(['C', 'B', 'A']);
  });
});

function leagueRoom(transfers = true) {
  const room = new Room('LIG234');
  const m = ['Alp', 'Ahmet', 'Mehmet'].map((n) => room.addMember(n, `${n} FK`).member);
  room.updateSettings(m[0].id, { squadSize: 16, transfersEnabled: transfers });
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

describe('AŞAMA 3: lig ve transfer rekabeti', () => {
  it('açık artırma bitince fikstür oluşur ve tablo herkesle başlar', () => {
    const { room } = leagueRoom();
    expect(room.phase).toBe('LEAGUE');
    expect(room.fixtures).toHaveLength(6);
    expect(room.currentRound()).toBe(1);
    expect(room.view().standings).toHaveLength(3);
    room.recordResult(room.fixtures[0].id, 2, 1);
    expect(room.view().standings[0].points).toBe(3);
    expect(() => room.recordResult(room.fixtures[0].id, 0, 0)).toThrow();
  });

  it('transfer rekabeti kapalıysa teklif verilemez', () => {
    const { room, m } = leagueRoom(false);
    const target = room.squads[m[1].id][0].playerId;
    expect(() => room.createOffer(m[0].id, { toId: m[1].id, offeredPlayerIds: [], requestedPlayerIds: [target], money: 1_000_000 })).toThrow(/kapalı/);
  });

  it('para karşılığı transfer: karşı taraf onaylayınca futbolcu ve para el değiştirir', () => {
    const { room, m } = leagueRoom();
    const [alp, ahmet, mehmet] = m;
    // Alp kadrosundan bir oyuncu verip yer açar (kadro 16 sınırında)
    const alpOut = room.squadPlayers(alp.id).find((p) => p.position !== 'GK')!.id;
    const target = room.squadPlayers(ahmet.id).find((p) => p.position !== 'GK')!.id;
    const budgetA = room.getMember(alp.id).budget;
    const budgetB = room.getMember(ahmet.id).budget;
    const money = Math.min(budgetA, 2_000_000);
    const offer = room.createOffer(alp.id, { toId: ahmet.id, offeredPlayerIds: [alpOut], requestedPlayerIds: [target], money });
    expect(() => room.respondOffer(mehmet.id, offer.id, true)).toThrow(/yalnızca karşı takım/);
    room.respondOffer(ahmet.id, offer.id, true);
    expect(room.squads[alp.id].map((e) => e.playerId)).toContain(target);
    expect(room.squads[ahmet.id].map((e) => e.playerId)).toContain(alpOut);
    expect(room.getMember(alp.id).budget).toBe(budgetA - money);
    expect(room.getMember(ahmet.id).budget).toBe(budgetB + money);
    // Bir futbolcu aynı anda iki takımda olamaz
    const all = Object.values(room.squads).flat().map((e) => e.playerId);
    expect(new Set(all).size).toBe(all.length);
    // Kurulumlar onarılmış: ilk 11 yalnızca kendi oyuncuları
    for (const id of [alp.id, ahmet.id]) {
      const own = new Set(room.squads[id].map((e) => e.playerId));
      expect(room.setups[id].lineup.every((p) => own.has(p))).toBe(true);
    }
  });

  it('kadro sınırı, bütçe, kaleci ve maç sırasında transfer kuralları', () => {
    const { room, m } = leagueRoom();
    const [alp, ahmet] = m;
    const target = room.squadPlayers(ahmet.id).find((p) => p.position !== 'GK')!.id;
    // Alp'in kadrosu dolu (16): yer açmadan futbolcu alamaz
    expect(() => room.createOffer(alp.id, { toId: ahmet.id, offeredPlayerIds: [], requestedPlayerIds: [target], money: 0 })).toThrow(/sınırını aşar/);
    // Bütçeden fazla para teklif edilemez
    const out = room.squadPlayers(alp.id).find((p) => p.position !== 'GK')!.id;
    expect(() =>
      room.createOffer(alp.id, { toId: ahmet.id, offeredPlayerIds: [out], requestedPlayerIds: [target], money: room.getMember(alp.id).budget + 1 }),
    ).toThrow(/Bütçen/);
    // Tek kalecisini veren takım kalecisiz kalamaz
    const gks = room.squadPlayers(ahmet.id).filter((p) => p.position === 'GK');
    if (gks.length === 1) {
      expect(() => room.createOffer(alp.id, { toId: ahmet.id, offeredPlayerIds: [out], requestedPlayerIds: [gks[0].id], money: 0 })).toThrow(/kaleci/);
    }
    // Maç başladıktan sonra transfer yapılamaz
    room.fixtures[0].status = 'LIVE';
    expect(() => room.createOffer(alp.id, { toId: ahmet.id, offeredPlayerIds: [out], requestedPlayerIds: [target], money: 0 })).toThrow(/Maç oynanırken/);
    room.fixtures[0].status = 'SCHEDULED';
    // Oda yöneticisi pencereyi kapatabilir
    expect(() => room.setTransferWindow(ahmet.id, false)).toThrow(/yönetici/);
    room.setTransferWindow(alp.id, false);
    expect(() => room.createOffer(alp.id, { toId: ahmet.id, offeredPlayerIds: [out], requestedPlayerIds: [target], money: 0 })).toThrow(/penceresi/);
  });

  it('kabul edilen transfer, aynı futbolcuyu içeren diğer bekleyen teklifleri geçersiz kılar; geçmiş tutulur', () => {
    const { room, m } = leagueRoom();
    const [alp, ahmet, mehmet] = m;
    const target = room.squadPlayers(ahmet.id).find((p) => p.position !== 'GK')!.id;
    const outA = room.squadPlayers(alp.id).find((p) => p.position !== 'GK')!.id;
    const outM = room.squadPlayers(mehmet.id).find((p) => p.position !== 'GK')!.id;
    const o1 = room.createOffer(alp.id, { toId: ahmet.id, offeredPlayerIds: [outA], requestedPlayerIds: [target], money: 0 });
    const o2 = room.createOffer(mehmet.id, { toId: ahmet.id, offeredPlayerIds: [outM], requestedPlayerIds: [target], money: 0 });
    room.respondOffer(ahmet.id, o1.id, true);
    expect(room.transfers.find((t) => t.id === o2.id)!.status).toBe('EXPIRED');
    expect(() => room.respondOffer(ahmet.id, o2.id, true)).toThrow(/geçerli değil/);
    const o3 = room.createOffer(mehmet.id, { toId: alp.id, offeredPlayerIds: [outM], requestedPlayerIds: [outA === target ? outA : room.squadPlayers(alp.id).find((p) => p.position !== 'GK')!.id], money: 0 });
    room.cancelOffer(mehmet.id, o3.id);
    expect(room.view().transfers.map((t) => t.status)).toEqual(['ACCEPTED', 'EXPIRED', 'CANCELLED']);
  });
});
