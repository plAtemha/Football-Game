// Canlı maç yürütücüsü: motoru gerçek zamana bağlar, teknik direktör müdahalelerini uygular.
// Sunucu otoritedir: skor, saat ve konumlar yalnızca burada hesaplanır.
import { buildReport, playerRating } from '@/engine/report';
import { buildTeam, keeper, onPitch, positionOf } from '@/engine/model';
import { applyDecision, createMatch, makeSub, MatchRuleError, setOffsets, setTactics, stepMatch } from '@/engine/simulate';
import type { MatchState, Side } from '@/engine/types';
import type { LiveMatchView, LivePlayer, LiveRosterEntry, LiveTeamStats, LiveTick, MatchPrivate, StoredReport } from '@/shared/live';
import type { Tactics } from '@/shared/team';
import { GameError } from '../rooms/room-error';
import { botCoach } from '../bots/bots';
import type { Room } from '../rooms/room';

export const BREAK_MS = 20_000;
const MATCH_TOTAL_SECONDS = 5400;
export const KEY_EVENTS = new Set(['INJURY', 'WOODWORK', 'GOAL', 'YELLOW', 'RED', 'SUB', 'PENALTY', 'PENALTY_MISS', 'HALFTIME', 'FULLTIME', 'KICKOFF', 'DECISION']);

export interface LiveMatch {
  fixtureId: string;
  state: MatchState;
  /** Henüz oynatılmamış oyun saniyesi birikimi */
  acc: number;
  last: number;
  breakUntil: number | null;
  sentEvents: number;
  startedAt: number;
}

export function factorFor(room: Room) {
  return MATCH_TOTAL_SECONDS / (room.settings.matchMinutes * 60);
}

export function isLiveMember(room: Room, memberId: string) {
  return room.fixtures.some((f) => f.status === 'LIVE' && (f.homeId === memberId || f.awayId === memberId));
}

/** Sıradaki haftanın bütün maçlarını aynı anda başlatır */
export function startRound(room: Room, memberId: string, now = Date.now()): string[] {
  if (memberId !== room.hostId) throw new GameError('Haftayı yalnızca oda yöneticisi başlatabilir');
  if (room.phase !== 'LEAGUE') throw new GameError('Lig şu anda oynanmıyor');
  if (room.hasLiveMatch()) throw new GameError('Bu haftanın maçları zaten oynanıyor');
  const round = room.currentRound();
  if (round === 0) throw new GameError('Oynanacak maç kalmadı');
  const started: string[] = [];
  for (const f of room.fixtures.filter((x) => x.round === round && x.status === 'SCHEDULED')) {
    const setup = (id: string) => room.setups[id];
    const team = (id: string) => buildTeam(id, room.getMember(id).teamName, setup(id), room.squadPlayers(id));
    const state = createMatch(f.seed, team(f.homeId), team(f.awayId));
    f.status = 'LIVE';
    f.homeGoals = 0;
    f.awayGoals = 0;
    room.live.set(f.id, { fixtureId: f.id, state, acc: 0, last: now, breakUntil: null, sentEvents: 0, startedAt: now });
    started.push(f.id);
  }
  return started;
}

/** Gerçek zamanı ilerletir. Değişen maçların kimliklerini döndürür. */
export function stepLive(room: Room, now = Date.now()): string[] {
  const touched: string[] = [];
  const factor = factorFor(room);
  for (const lm of room.live.values()) {
    const s = lm.state;
    if (s.finished) continue;
    const dt = Math.min(2, Math.max(0, (now - lm.last) / 1000));
    lm.last = now;
    if (lm.breakUntil) {
      if (now < lm.breakUntil) {
        touched.push(lm.fixtureId);
        continue;
      }
      lm.breakUntil = null;
    }
    lm.acc += dt * factor;
    let guard = 0;
    while (lm.acc > 0 && !s.finished && !lm.breakUntil && guard++ < 40) {
      const before = s.clock;
      const half = s.half;
      stepMatch(s);
      for (const side of [0, 1] as const) if (room.isBot(s.teams[side].memberId)) botCoach(s, side);
      lm.acc -= Math.max(0.5, s.clock - before);
      if (s.half !== half) lm.breakUntil = now + BREAK_MS;
    }
    const f = room.getFixture(lm.fixtureId);
    f.homeGoals = s.score[0];
    f.awayGoals = s.score[1];
    touched.push(lm.fixtureId);
    if (s.finished) finishMatch(room, lm);
  }
  return touched;
}

function finishMatch(room: Room, lm: LiveMatch) {
  const s = lm.state;
  const f = room.getFixture(lm.fixtureId);
  f.status = 'LIVE'; // recordResult PLAYED yapar
  room.recordResult(f.id, s.score[0], s.score[1]);
  const report = buildReport(s);
  const stored: StoredReport = {
    fixtureId: f.id,
    report,
    keyEvents: s.events.filter((e) => KEY_EVENTS.has(e.type)),
    homeName: s.teams[0].name,
    awayName: s.teams[1].name,
  };
  room.reports[f.id] = stored;
  // Maçta yapılan taktik ve tahta değişiklikleri sonraki maçlara taşınır
  s.teams.forEach((t) => {
    const setup = room.setups[t.memberId];
    if (!setup) return;
    const inXi = new Set(setup.lineup);
    setup.tactics = { ...t.tactics, marking: null };
    setup.offsets = Object.fromEntries(Object.entries(t.offsets).filter(([id]) => inXi.has(id)));
  });
  room.checkSeasonEnd();
}

/** Biten maçlar yayınlandıktan sonra bellekten temizlenir */
export function cleanupFinished(room: Room) {
  for (const [id, lm] of room.live) if (lm.state.finished) room.live.delete(id);
}

const r1 = (v: number) => Math.round(v * 10) / 10;

export function viewOf(room: Room, lm: LiveMatch, now = Date.now()): LiveMatchView {
  const s = lm.state;
  const f = room.getFixture(lm.fixtureId);
  const players: LivePlayer[] = [];
  const marked = new Set<string>();
  for (const t of s.teams) if (t.tactics.marking) marked.add(t.tactics.marking.targetId);
  s.teams.forEach((t, side) => {
    for (const p of onPitch(t)) {
      const pos = positionOf(s, side as Side, p);
      players.push({
        id: p.id,
        team: side as 0 | 1,
        num: t.players.indexOf(p) + 1,
        name: p.name,
        shortName: p.shortName,
        role: p.role,
        x: r1(side === 0 ? pos.x : 100 - pos.x),
        y: r1(side === 0 ? pos.y : 100 - pos.y),
        cond: Math.round(p.condition * 100) / 100,
        yellow: p.stats.yellow,
        hasBall: s.ball.side === side && s.ball.carrierId === p.id,
        marked: marked.has(p.id),
      });
    }
  });
  const roster: LiveRosterEntry[] = [];
  s.teams.forEach((t, i) => {
    const side = i as 0 | 1;
    const conceded = s.score[1 - side];
    for (const p of t.players) {
      if (p.stats.minutes < 0.5 && !p.onPitch) continue;
      roster.push({
        id: p.id,
        team: side,
        num: t.players.indexOf(p) + 1,
        shortName: p.shortName,
        role: p.role,
        rating: playerRating(p, t, conceded, s.score[side] > s.score[1 - side], s.score[0] === s.score[1]) || 6,
        minutes: Math.round(p.stats.minutes),
        goals: p.stats.goals,
        assists: p.stats.assists,
        shots: p.stats.shots,
        shotsOnTarget: p.stats.shotsOnTarget,
        passes: p.stats.passes,
        passPct: Math.round((p.stats.passesCompleted / Math.max(1, p.stats.passes)) * 100),
        keyPasses: p.stats.keyPasses,
        dribblesWon: p.stats.dribblesWon,
        tackles: p.stats.tackles + p.stats.interceptions,
        saves: p.stats.saves,
        yellow: p.stats.yellow,
        red: p.stats.red,
        injured: !!p.injured,
        onPitch: p.onPitch,
        cond: Math.round(p.condition * 100) / 100,
      });
    }
  });
  const total = s.teams[0].stats.possessionSeconds + s.teams[1].stats.possessionSeconds || 1;
  const stat = (i: 0 | 1): LiveTeamStats => {
    const t = s.teams[i];
    return {
      possession: Math.round((t.stats.possessionSeconds / total) * 100),
      shots: t.stats.shots,
      shotsOnTarget: t.stats.shotsOnTarget,
      corners: t.stats.corners,
      fouls: t.stats.fouls,
      yellow: t.stats.yellow,
      red: t.stats.red,
      offsides: t.stats.offsides,
      xg: r1(t.stats.xg),
      passAccuracy: Math.round((t.stats.passesCompleted / Math.max(1, t.stats.passes)) * 100),
      playersOnPitch: onPitch(t).length,
    };
  };
  const ball = s.ball;
  return {
    fixtureId: lm.fixtureId,
    round: f.round,
    homeId: f.homeId,
    awayId: f.awayId,
    homeName: s.teams[0].name,
    awayName: s.teams[1].name,
    clock: Math.round(s.clock),
    half: s.half,
    finished: s.finished,
    breakUntil: lm.breakUntil,
    score: [s.score[0], s.score[1]],
    ball: { x: r1(ball.side === 0 ? ball.x : 100 - ball.x), y: r1(ball.side === 0 ? ball.y : 100 - ball.y), side: ball.side },
    players,
    roster,
    stats: [stat(0), stat(1)],
    factor: factorFor(room),
    serverNow: now,
    eventCount: s.events.length,
  };
}

/** Henüz gönderilmemiş olayları da içeren tam güncelleme */
export function tickOf(room: Room, lm: LiveMatch, now = Date.now()): LiveTick {
  const events = lm.state.events.slice(lm.sentEvents);
  const eventsFrom = lm.sentEvents;
  lm.sentEvents = lm.state.events.length;
  return { view: viewOf(room, lm, now), eventsFrom, events };
}

/** Yeniden bağlanan oyuncu için bütün olay geçmişi */
export function syncTick(room: Room, lm: LiveMatch, now = Date.now()): LiveTick {
  return { view: viewOf(room, lm, now), eventsFrom: 0, events: lm.state.events };
}

export function sideOf(room: Room, lm: LiveMatch, memberId: string): Side | null {
  const f = room.getFixture(lm.fixtureId);
  return f.homeId === memberId ? 0 : f.awayId === memberId ? 1 : null;
}

export function privateOf(room: Room, lm: LiveMatch, memberId: string): MatchPrivate | null {
  const side = sideOf(room, lm, memberId);
  if (side === null) return null;
  const t = lm.state.teams[side];
  const bases: MatchPrivate['bases'] = {};
  for (const p of t.players) bases[p.id] = { x: p.baseX, y: p.baseY, role: p.role };
  const orig = room.playerIndex;
  return {
    fixtureId: lm.fixtureId,
    side,
    formation: t.formation,
    tactics: t.tactics,
    offsets: t.offsets,
    bases,
    bench: t.players
      .filter((p) => !p.onPitch && !p.sentOff && p.enteredAt === null)
      .map((p) => ({ id: p.id, name: p.name, shortName: p.shortName, position: p.position, overall: orig.get(p.id)?.overall ?? 0, cond: p.condition })),
    subsLeft: t.subsLeft,
    decision: lm.state.pendingDecisions[side],
  };
}

function coachMatch(room: Room, fixtureId: string, memberId: string): { lm: LiveMatch; side: Side } {
  const lm = room.live.get(fixtureId);
  if (!lm || lm.state.finished) throw new GameError('Bu maç şu anda oynanmıyor');
  const side = sideOf(room, lm, memberId);
  if (side === null) throw new GameError('Bu maçta teknik direktör değilsin');
  return { lm, side };
}

const wrap = <T,>(fn: () => T): T => {
  try {
    return fn();
  } catch (e) {
    if (e instanceof MatchRuleError) throw new GameError(e.message);
    throw e;
  }
};

export function coachTactics(room: Room, memberId: string, fixtureId: string, tactics: Tactics) {
  const { lm, side } = coachMatch(room, fixtureId, memberId);
  wrap(() => setTactics(lm.state, side, tactics));
  return lm;
}

export function coachOffsets(room: Room, memberId: string, fixtureId: string, offsets: Record<string, { dx: number; dy: number }>) {
  const { lm, side } = coachMatch(room, fixtureId, memberId);
  wrap(() => setOffsets(lm.state, side, offsets));
  return lm;
}

export function coachSub(room: Room, memberId: string, fixtureId: string, outId: string, inId: string) {
  const { lm, side } = coachMatch(room, fixtureId, memberId);
  wrap(() => makeSub(lm.state, side, outId, inId));
  return lm;
}

export function coachDecision(room: Room, memberId: string, fixtureId: string, decisionId: string, optionId: string) {
  const { lm, side } = coachMatch(room, fixtureId, memberId);
  wrap(() => applyDecision(lm.state, side, decisionId, optionId));
  return lm;
}

void keeper;
