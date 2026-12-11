// Maç sonu raporu: gerçek sahadaki katkılardan oyuncu puanları, maçın oyuncusu, özet istatistikler.
import type { EnginePlayer, EngineTeam, MatchState } from './types';

export interface PlayerReport {
  id: string;
  name: string;
  teamIndex: 0 | 1;
  position: string;
  rating: number;
  minutes: number;
  goals: number;
  assists: number;
  shots: number;
  shotsOnTarget: number;
  keyPasses: number;
  tackles: number;
  interceptions: number;
  saves: number;
  yellow: number;
  red: number;
}

export interface MatchReport {
  score: [number, number];
  possession: [number, number];
  shots: [number, number];
  shotsOnTarget: [number, number];
  corners: [number, number];
  fouls: [number, number];
  yellow: [number, number];
  red: [number, number];
  offsides: [number, number];
  xg: [number, number];
  passAccuracy: [number, number];
  goals: { minute: number; side: 0 | 1; scorerId: string; assistId?: string; text: string }[];
  players: PlayerReport[];
  motmId: string | null;
}

const r1 = (v: number) => Math.round(v * 10) / 10;

export function playerRating(p: EnginePlayer, team: EngineTeam, conceded: number, won: boolean, drew: boolean): number {
  const s = p.stats;
  if (s.minutes < 1) return 0;
  let v = 6.0 + s.ratingDelta;
  // Gol yemeden kapanan maçta savunma ve kaleci ek puan alır
  if (conceded === 0 && s.minutes >= 60 && (p.role === 'GK' || ['CB', 'LB', 'RB', 'DM'].includes(p.role))) v += 0.5;
  v += won ? 0.25 : drew ? 0 : -0.15;
  void team;
  return Math.max(3, Math.min(10, r1(v)));
}

export function buildReport(state: MatchState): MatchReport {
  const [h, a] = state.teams;
  const totalPoss = h.stats.possessionSeconds + a.stats.possessionSeconds || 1;
  const pair = <T,>(f: (t: EngineTeam) => T): [T, T] => [f(h), f(a)];
  const players: PlayerReport[] = [];
  state.teams.forEach((t, i) => {
    const conceded = state.score[1 - i];
    const won = state.score[i] > state.score[1 - i];
    const drew = state.score[i] === state.score[1 - i];
    for (const p of t.players) {
      if (p.stats.minutes < 1) continue;
      players.push({
        id: p.id,
        name: p.name,
        teamIndex: i as 0 | 1,
        position: p.role,
        rating: playerRating(p, t, conceded, won, drew),
        minutes: Math.round(p.stats.minutes),
        goals: p.stats.goals,
        assists: p.stats.assists,
        shots: p.stats.shots,
        shotsOnTarget: p.stats.shotsOnTarget,
        keyPasses: p.stats.keyPasses,
        tackles: p.stats.tackles + p.stats.interceptions,
        interceptions: p.stats.interceptions,
        saves: p.stats.saves,
        yellow: p.stats.yellow,
        red: p.stats.red,
      });
    }
  });
  const motm = [...players].sort((x, y) => y.rating - x.rating || y.goals - x.goals)[0];
  return {
    score: [...state.score] as [number, number],
    possession: [Math.round((h.stats.possessionSeconds / totalPoss) * 100), 100 - Math.round((h.stats.possessionSeconds / totalPoss) * 100)],
    shots: pair((t) => t.stats.shots),
    shotsOnTarget: pair((t) => t.stats.shotsOnTarget),
    corners: pair((t) => t.stats.corners),
    fouls: pair((t) => t.stats.fouls),
    yellow: pair((t) => t.stats.yellow),
    red: pair((t) => t.stats.red),
    offsides: pair((t) => t.stats.offsides),
    xg: pair((t) => r1(t.stats.xg * 10) / 10),
    passAccuracy: pair((t) => Math.round((t.stats.passesCompleted / Math.max(1, t.stats.passes)) * 100)),
    goals: state.events
      .filter((e) => e.type === 'GOAL')
      .map((e) => ({ minute: e.minute, side: e.side!, scorerId: e.playerId!, assistId: e.otherId, text: e.text })),
    players,
    motmId: motm?.id ?? null,
  };
}
