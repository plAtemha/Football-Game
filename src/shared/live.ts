// Canlı maç sırasında sunucudan istemciye giden veri yapıları.
import type { DecisionOffer } from '@/engine/decisions';
import type { MatchReport } from '@/engine/report';
import type { MatchEvent } from '@/engine/types';
import type { Position } from './football';
import type { Tactics } from './team';

export interface LivePlayer {
  id: string;
  team: 0 | 1;
  num: number;
  name: string;
  shortName: string;
  role: Position;
  /** Ev sahibi çerçevesinde konum: x ev sahibi kalesinden (0) deplasman kalesine (100) */
  x: number;
  y: number;
  cond: number;
  yellow: number;
  hasBall: boolean;
  /** Bu oyuncu şu an özel markajla izleniyor mu */
  marked: boolean;
}

/** Maçta oynayan (veya oynamış) her oyuncunun canlı karnesi */
export interface LiveRosterEntry {
  id: string;
  team: 0 | 1;
  num: number;
  shortName: string;
  role: Position;
  rating: number;
  minutes: number;
  goals: number;
  assists: number;
  shots: number;
  shotsOnTarget: number;
  passes: number;
  passPct: number;
  keyPasses: number;
  dribblesWon: number;
  tackles: number;
  saves: number;
  yellow: number;
  red: number;
  injured: boolean;
  onPitch: boolean;
  cond: number;
}

export interface LiveTeamStats {
  possession: number;
  shots: number;
  shotsOnTarget: number;
  corners: number;
  fouls: number;
  yellow: number;
  red: number;
  offsides: number;
  xg: number;
  passAccuracy: number;
  playersOnPitch: number;
}

export interface LiveMatchView {
  fixtureId: string;
  round: number;
  homeId: string;
  awayId: string;
  homeName: string;
  awayName: string;
  clock: number;
  half: 1 | 2;
  finished: boolean;
  /** Devre arası bitiş zamanı (sunucu saati, ms) */
  breakUntil: number | null;
  score: [number, number];
  ball: { x: number; y: number; side: 0 | 1 };
  players: LivePlayer[];
  /** Oynayan bütün oyuncuların canlı puanı ve istatistikleri */
  roster: LiveRosterEntry[];
  stats: [LiveTeamStats, LiveTeamStats];
  /** Gerçek saniye başına oyun saniyesi */
  factor: number;
  serverNow: number;
  eventCount: number;
}

export interface LiveTick {
  view: LiveMatchView;
  eventsFrom: number;
  events: MatchEvent[];
}

export interface BenchPlayer {
  id: string;
  name: string;
  shortName: string;
  position: Position;
  overall: number;
  cond: number;
}

/** Yalnızca o takımın teknik direktörüne giden gizli bilgiler */
export interface MatchPrivate {
  fixtureId: string;
  side: 0 | 1;
  formation: string;
  tactics: Tactics;
  offsets: Record<string, { dx: number; dy: number }>;
  bases: Record<string, { x: number; y: number; role: Position }>;
  bench: BenchPlayer[];
  subsLeft: number;
  decision: DecisionOffer | null;
}

export interface LiveSync {
  ticks: LiveTick[];
  privates: MatchPrivate[];
}

export interface StoredReport {
  fixtureId: string;
  report: MatchReport;
  /** Önemli olaylar (gol, kart, değişiklik, penaltı...) */
  keyEvents: MatchEvent[];
  homeName: string;
  awayName: string;
}
