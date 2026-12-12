// Maç motorunun veri yapıları. Motor saf TypeScript'tir: ağ, veritabanı veya saat bilmez.
import type { Attributes, FormationName, Position } from '@/shared/football';
import type { Tactics } from '@/shared/team';

export type Side = 0 | 1; // 0 = ev sahibi, 1 = deplasman

export interface PlayerMatchStats {
  goals: number;
  assists: number;
  shots: number;
  shotsOnTarget: number;
  keyPasses: number;
  passes: number;
  passesCompleted: number;
  dribbles: number;
  dribblesWon: number;
  tackles: number;
  interceptions: number;
  blocks: number;
  clearances: number;
  aerialsWon: number;
  saves: number;
  goalsConceded: number;
  fouls: number;
  yellow: number;
  red: number;
  minutes: number;
  /** Maç puanına giden katkıların toplamı */
  ratingDelta: number;
}

export interface EnginePlayer {
  id: string;
  name: string;
  shortName: string;
  position: Position;
  attrs: Attributes;
  /** Oynadığı mevki (dizilişteki slot) */
  role: Position;
  /** Dizilişten gelen temel konum (kendi kalesi x=0) */
  baseX: number;
  baseY: number;
  /** Kondisyon 0-1 */
  condition: number;
  onPitch: boolean;
  sentOff: boolean;
  enteredAt: number | null;
  /** Maçta sakatlandı mı (sakat oyuncu değiştirilemezse düşük verimle oynar) */
  injured?: boolean;
  leftAt: number | null;
  stats: PlayerMatchStats;
}

export interface TeamStats {
  possessionSeconds: number;
  shots: number;
  shotsOnTarget: number;
  xg: number;
  corners: number;
  fouls: number;
  yellow: number;
  red: number;
  offsides: number;
  passes: number;
  passesCompleted: number;
  /** Kanattan gelen orta sayısı (sol, sağ) */
  crossesLeft: number;
  crossesRight: number;
  tackles: number;
  /** Rakibin topu kaybettiği pres anları */
  pressWins: number;
}

export interface EngineTeam {
  memberId: string;
  name: string;
  formation: FormationName;
  tactics: Tactics;
  offsets: Record<string, { dx: number; dy: number }>;
  players: EnginePlayer[];
  captainId: string;
  penaltyId: string;
  freeKickId: string;
  cornerId: string;
  subsLeft: number;
  stats: TeamStats;
  /** Rakip oyuncuların son 15 dakikadaki tehlike sayısı (kritik karar tetikleyicisi için) */
  threatLog: { playerId: string; clock: number }[];
}

export type EventType =
  | 'KICKOFF'
  | 'HALFTIME'
  | 'FULLTIME'
  | 'BUILDUP'
  | 'ATTACK'
  | 'COUNTER'
  | 'DRIBBLE'
  | 'TACKLE'
  | 'INTERCEPTION'
  | 'CROSS'
  | 'CLEARANCE'
  | 'THROUGH_BALL'
  | 'OFFSIDE'
  | 'SHOT_BLOCKED'
  | 'SHOT_OFF'
  | 'SAVE'
  | 'GOAL'
  | 'CORNER'
  | 'FOUL'
  | 'YELLOW'
  | 'RED'
  | 'FREE_KICK'
  | 'PENALTY'
  | 'PENALTY_MISS'
  | 'SUB'
  | 'TACTIC'
  | 'DECISION'
  | 'WOODWORK'
  | 'INJURY';

export interface MatchEvent {
  clock: number; // saniye
  minute: number;
  type: EventType;
  side: Side | null;
  playerId?: string;
  otherId?: string;
  text: string;
  /** Ev sahibi çerçevesinde top konumu (0-100) */
  x?: number;
  y?: number;
  xg?: number;
}

export interface BallState {
  side: Side;
  /** Top sahibinin çerçevesinde konum: x rakip kaleye doğru 0-100 */
  x: number;
  y: number;
  carrierId: string;
  /** Top kazanıldıktan sonraki hızlı geçiş anı (kontra) */
  transition: number;
  /** Son başarılı pası veren (asist için) */
  lastPasserId: string | null;
  /** Bu hücumdaki son kilit pası veren */
  keyPasserId: string | null;
}

export interface MatchState {
  seed: number;
  rngState: number;
  clock: number; // saniye, 0-5400 + uzatma
  half: 1 | 2;
  halfLength: [number, number];
  score: [number, number];
  teams: [EngineTeam, EngineTeam];
  ball: BallState;
  events: MatchEvent[];
  finished: boolean;
  /** Bekleyen kritik karar teklifleri (takım başına bir) */
  pendingDecisions: (import('./decisions').DecisionOffer | null)[];
  decisionCooldowns: Record<string, number>;
  /** Tetiklenen kararların takibi: aynı tür kararın tekrar tetiklenmesini sınırlar */
  decisionsTaken: { side: Side; kind: string; option: string; clock: number }[];
}
