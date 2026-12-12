import { describe, expect, it } from 'vitest';
import { Room } from '@/server/rooms/room';
import { startRound, stepLive } from '@/server/match/live';
import { validateSetup } from '@/server/team/setup';
import { totalMissing } from '@/shared/squad-rules';

function soloRoom(bots = 3, patch = {}) {
  const room = new Room('BOT234');
  const me = room.addMember('Alp', 'Alp FK').member;
  for (let i = 0; i < bots; i++) room.addBot(me.id);
  room.updateSettings(me.id, { auctionSeconds: 10, ...patch });
  return { room, me };
}

/** Açık artırmayı çeyrek saniyelik adımlarla oynatır; insan oyuncu isterse her futbolcuya başlangıç fiyatını teklif eder */
function playAuction(room: Room, humanId: string, humanBids: boolean) {
  let now = 0;
  let guard = 0;
  while (room.phase === 'AUCTION' && guard++ < 200_000) {
    room.tick(now);
    const lot = room.auction?.lot;
    if (lot && !room.auction!.intermission) {
      const v = room.view().auction!;
      if (humanBids && !lot.highestBidderId && v.maxBids[humanId] >= v.nextMinimum) room.bid(humanId, lot.lotNo, v.nextMinimum, now);
      else if (!humanBids && !lot.passed.includes(humanId) && lot.highestBidderId !== humanId) room.pass(humanId, lot.lotNo);
    }
    now += 250;
  }
  return now;
}

describe('Tek başına oyun: bilgisayar rakipler', () => {
  it('yönetici bilgisayar rakip ekler; botlar hep hazırdır ve oyun başlatılabilir', () => {
    const { room, me } = soloRoom(3);
    expect(room.members).toHaveLength(4);
    expect(room.view().members.filter((m) => m.isBot).every((m) => m.isReady && m.connected)).toBe(true);
    expect(room.canStart().ok).toBe(true);
    const other = room.addMember('Ahmet', 'Ahmetspor').member;
    expect(() => room.addBot(other.id)).toThrow(/yönetici/);
  });

  it('insan hiç teklif vermese de botlar açık artırmayı oynar, kadrolar kurallara uygun dolar', () => {
    const { room, me } = soloRoom(3);
    room.start(me.id);
    playAuction(room, me.id, false);
    expect(room.phase).toBe('LEAGUE');
    for (const id of room.botIds()) {
      const squad = room.squadPlayers(id);
      expect(squad).toHaveLength(11);
      expect(totalMissing(room.setups[id].formation, squad.map((p) => p.position))).toBe(0);
      expect(validateSetup(room.setups[id], squad)).toBeTruthy();
      const m = room.getMember(id);
      expect(m.budget).toBeGreaterThanOrEqual(0);
      // Botlar gerçekten rekabet eder: bütçenin bir kısmını harcarlar
      expect(m.budget).toBeLessThan(room.settings.startingBudget * 0.95);
    }
  });

  it('insan teklif verirse botlar fiyatı yükseltir ama bütçe kurallarını çiğnemez', () => {
    const { room, me } = soloRoom(2, { squadSize: 14 });
    room.start(me.id);
    playAuction(room, me.id, true);
    expect(room.phase).toBe('LEAGUE');
    const bids = room.auction!.history.filter((h) => h.memberId && room.isBot(h.memberId));
    expect(bids.length).toBeGreaterThan(5);
    for (const m of room.members) {
      expect(room.squads[m.id]).toHaveLength(14);
      expect(m.budget).toBeGreaterThanOrEqual(0);
    }
  });

  it('bot transfer tekliflerini değerlendirir: iyi teklifi kabul, kötüyü ret', () => {
    const { room, me } = soloRoom(1, { squadSize: 14, transfersEnabled: true });
    room.start(me.id);
    playAuction(room, me.id, true);
    const bot = room.botIds()[0];
    const target = [...room.squadPlayers(bot)].filter((p) => p.position !== 'GK').sort((a, b) => b.value - a.value)[0];
    const mine = [...room.squadPlayers(me.id)].filter((p) => p.position !== 'GK').sort((a, b) => a.value - b.value)[0];
    const cheap = room.createOffer(me.id, { toId: bot, offeredPlayerIds: [mine.id], requestedPlayerIds: [target.id], money: 0 });
    expect(cheap.status).toBe('REJECTED');
    const money = Math.ceil((target.value * 1.3) / 100_000) * 100_000;
    room.getMember(me.id).budget = Math.max(room.getMember(me.id).budget, money);
    const good = room.createOffer(me.id, { toId: bot, offeredPlayerIds: [mine.id], requestedPlayerIds: [target.id], money });
    expect(good.status).toBe('ACCEPTED');
    expect(room.squads[me.id].some((e) => e.playerId === target.id)).toBe(true);
    expect(room.squads[bot].some((e) => e.playerId === mine.id)).toBe(true);
  });

  it('botların maçları sonuna kadar oynanır, bot teknik direktör yorulanı değiştirir', () => {
    const { room, me } = soloRoom(3, { squadSize: 16, matchMinutes: 3 });
    room.start(me.id);
    playAuction(room, me.id, true);
    startRound(room, me.id, 0);
    let now = 0;
    while (room.hasLiveMatch() && now < 600_000) {
      now += 1000;
      stepLive(room, now);
    }
    const played = room.fixtures.filter((f) => f.status === 'PLAYED');
    expect(played).toHaveLength(2);
    const reports = Object.values(room.reports);
    const botSubs = reports.flatMap((r) => {
      const f = room.getFixture(r.fixtureId);
      return r.keyEvents.filter((e) => e.type === 'SUB' && e.side !== null && room.isBot(e.side === 0 ? f.homeId : f.awayId));
    });
    expect(botSubs.length).toBeGreaterThan(0);
  });
});
