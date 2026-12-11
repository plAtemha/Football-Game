import { beforeAll, describe, expect, it } from 'vitest';
import { Room } from '@/server/rooms/room';
import { cleanupFinished, startRound, stepLive } from '@/server/match/live';
import { buildSeasonSummary } from '@/engine/season';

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


describe('AŞAMA 6: sezon sonu, ödüller, yeni sezon', () => {
  let room: Room;
  let hostId: string;
  let ids: string[];
  beforeAll(() => {
    const r = leagueRoom(3, { fixtureSystem: 'tek' });
    room = r.room;
    hostId = r.m[0].id;
    ids = r.m.map((x) => x.id);
    let now = 0;
    let rounds = 0;
    while (room.phase === 'LEAGUE' && rounds++ < 10) {
      startRound(room, hostId, now);
      now = playRound(room, now);
    }
  }, 120_000);

  it('sezon bitince geçmişe şampiyon yazılır (bir kez)', () => {
    expect(room.phase).toBe('SEASON_END');
    expect(room.history).toHaveLength(1);
    expect(room.history[0].champion).toBe(room.members.find((m) => m.id === room.standings()[0].memberId)!.teamName);
    room.checkSeasonEnd();
    expect(room.history).toHaveLength(1);
  });

  it('özet: şampiyon tablo lideri, podyum 3 takım, toplam gol maç skorlarıyla tutuyor', () => {
    const s = room.seasonSummary();
    expect(s.champion).toBe(room.standings()[0].memberId);
    expect(s.podium).toEqual(room.standings().map((r) => r.memberId));
    const goals = room.fixtures.reduce((a, f) => a + (f.homeGoals ?? 0) + (f.awayGoals ?? 0), 0);
    expect(s.totalGoals).toBe(goals);
    expect(s.matches).toBe(3);
    // Takım istatistikleri puan tablosuyla uyumlu
    for (const row of room.standings()) {
      const t = s.teams.find((x) => x.memberId === row.memberId)!;
      expect(t.goalsFor).toBe(row.goalsFor);
      expect(t.goalsAgainst).toBe(row.goalsAgainst);
    }
    // Oyuncu golleri toplamı takım golleriyle (karşı kaleye atılanlar dahil değil: yalnızca golcüler sayılır)
    const playerGoals = s.players.reduce((a, p) => a + p.goals, 0);
    expect(playerGoals).toBeLessThanOrEqual(goals);
    expect(playerGoals).toBeGreaterThanOrEqual(goals - 2);
  });

  it('ödüller gerçek istatistiklerden gelir', () => {
    const s = room.seasonSummary();
    const boot = s.awards.find((a) => a.id === 'golden_boot');
    if (s.players.some((p) => p.goals > 0)) {
      expect(boot!.playerId).toBeDefined();
      const best = Math.max(...s.players.map((p) => p.goals));
      expect(s.players.find((p) => p.playerId === boot!.playerId)!.goals).toBe(best);
    }
    const atk = s.awards.find((a) => a.id === 'best_attack')!;
    expect(s.teams.find((t) => t.memberId === atk.memberId)!.goalsFor).toBe(Math.max(...s.teams.map((t) => t.goalsFor)));
    const dfn = s.awards.find((a) => a.id === 'best_defense')!;
    expect(s.teams.find((t) => t.memberId === dfn.memberId)!.goalsAgainst).toBe(Math.min(...s.teams.map((t) => t.goalsAgainst)));
    expect(s.awards.find((a) => a.id === 'best_manager')).toBeDefined();
    expect(s.awards.find((a) => a.id === 'player_of_season')).toBeDefined();
  });

  it('teknik direktör ödülü takım gücüne göre beklenenin üstüne bakar', () => {
    const table = [
      { memberId: 'A', played: 10, won: 5, drawn: 0, lost: 5, goalsFor: 10, goalsAgainst: 10, goalDiff: 0, points: 15, form: [] },
      { memberId: 'B', played: 10, won: 5, drawn: 0, lost: 5, goalsFor: 10, goalsAgainst: 10, goalDiff: 0, points: 15, form: [] },
    ] as never[];
    const s = buildSeasonSummary({ fixtures: [], reports: {}, standings: table, teamStrength: { A: 60, B: 80 } });
    expect(s.awards.find((a) => a.id === 'best_manager')!.memberId).toBe('A'); // zayıf kadroyla aynı puan
  });

  it('yalnızca yönetici ve yalnızca sezon bitince yeni sezon başlatılır; her şey sıfırlanır', () => {
    expect(() => room.newSeason(ids[1])).toThrow(/yalnızca oda yöneticisi/);
    room.newSeason(hostId);
    expect(room.phase).toBe('LOBBY');
    expect(room.seasonNumber).toBe(2);
    expect(room.fixtures).toHaveLength(0);
    expect(Object.keys(room.reports)).toHaveLength(0);
    expect(room.players).toHaveLength(0);
    expect(room.transfers).toHaveLength(0);
    expect(Object.values(room.squads).flat()).toHaveLength(0);
    for (const m of room.members) {
      expect(m.budget).toBe(room.settings.startingBudget);
      if (!m.isHost) expect(m.isReady).toBe(false);
    }
    expect(room.history).toHaveLength(1); // yalnızca geçmiş özeti kalır
    expect(() => room.newSeason(hostId)).toThrow(/sezon bittikten sonra/);
    // Yeni sezon yeniden başlatılabilir ve sıfırdan açık artırma yapılır
    room.members.forEach((m) => !m.isHost && room.setReady(m.id, true));
    room.start(hostId);
    expect(room.phase).toBe('AUCTION');
    expect(room.players.length).toBeGreaterThan(0);
  });

  it('anlık görüntüden geri yüklenince geçmiş korunur', () => {
    const copy = Room.fromSnapshot(JSON.parse(JSON.stringify(room.toSnapshot())));
    expect(copy.history).toHaveLength(1);
    expect(copy.seasonNumber).toBe(2);
  });
});
