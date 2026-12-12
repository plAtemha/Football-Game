// İstemci ve sunucunun ortak kullandığı tipler.
import type { FormationName } from './football';
import type { TeamSetup } from './team';

export type Phase = 'LOBBY' | 'AUCTION' | 'LEAGUE' | 'SEASON_END';

export type PlayerPool = 'standart' | 'genis' | 'yildizlar';
export type FixtureSystem = 'cift' | 'tek';

export interface RoomSettings {
  /** Odaya girebilecek en fazla oyuncu (2-8) */
  maxPlayers: number;
  /** Başlangıç bütçesi (€) */
  startingBudget: number;
  /** Her futbolcu için açık artırma süresi (saniye) */
  auctionSeconds: number;
  /** Minimum teklif artırma miktarı (€) */
  minIncrement: number;
  /** 90 dakikalık maçın gerçek süresi (dakika) */
  matchMinutes: number;
  /** Futbolcu havuzu türü */
  playerPool: PlayerPool;
  /** Transfer rekabeti açık mı */
  transfersEnabled: boolean;
  /** Takım başına kadro büyüklüğü */
  squadSize: number;
  /** Lig fikstürü: çift devre (iç saha + deplasman) veya tek devre */
  fixtureSystem: FixtureSystem;
}

export interface MemberView {
  id: string;
  name: string;
  teamName: string;
  isHost: boolean;
  isReady: boolean;
  connected: boolean;
  budget: number;
  /** Bilgisayar rakip */
  isBot?: boolean;
}

export interface RoomView {
  id: string;
  code: string;
  phase: Phase;
  seasonNumber: number;
  settings: RoomSettings;
  members: MemberView[];
  hostId: string;
  squads: Record<string, SquadEntry[]>;
  setups: Record<string, TeamSetup>;
  auction: AuctionView | null;
  /** Sunucu saati: istemci geri sayımı buna göre düzeltir */
  serverNow: number;
  fixtures: Fixture[];
  standings: StandingRow[];
  transfers: TransferOffer[];
  transferWindowOpen: boolean;
  currentRound: number;
  /** Önceki sezonların kısa özeti */
  history: SeasonHistoryEntry[];
}

export interface SquadEntry {
  playerId: string;
  /** Açık artırmada / transferde ödenen bedel */
  price: number;
}

export interface Bid {
  memberId: string;
  amount: number;
  at: number;
}

export interface AuctionLot {
  lotNo: number;
  playerId: string;
  startPrice: number;
  highestBid: number;
  highestBidderId: string | null;
  endsAt: number;
  passed: string[];
  bids: Bid[];
}

export interface AuctionResult {
  lotNo: number;
  playerId: string;
  memberId: string | null;
  price: number;
}

export interface AuctionView {
  lot: AuctionLot | null;
  intermission: { until: number; result: AuctionResult } | null;
  recent: AuctionResult[];
  remaining: number;
  total: number;
  finished: boolean;
  /** Her takımın açık artırmada hedeflediği diziliş */
  formations: Record<string, FormationName>;
  nextMinimum: number;
  /** Her üyenin şu anki futbolcu için verebileceği en yüksek teklif */
  maxBids: Record<string, number>;
}

/** Odaya katılım / yeniden bağlanma sonrası istemcinin sakladığı oturum bilgisi */
export interface SessionInfo {
  roomCode: string;
  memberId: string;
  token: string;
}

export interface SeasonHistoryEntry {
  seasonNumber: number;
  champion: string;
  runnerUp: string;
  topScorer: string | null;
  totalGoals: number;
}

export type Ack<T = undefined> = { ok: true; data: T } | { ok: false; error: string };

export type FixtureStatus = 'SCHEDULED' | 'LIVE' | 'PLAYED';

export interface Fixture {
  id: string;
  round: number;
  homeId: string;
  awayId: string;
  status: FixtureStatus;
  homeGoals: number | null;
  awayGoals: number | null;
  seed: number;
}

export interface StandingRow {
  memberId: string;
  played: number;
  won: number;
  drawn: number;
  lost: number;
  goalsFor: number;
  goalsAgainst: number;
  goalDiff: number;
  points: number;
  form: ('G' | 'B' | 'M')[];
}

export type TransferStatus = 'PENDING' | 'ACCEPTED' | 'REJECTED' | 'CANCELLED' | 'EXPIRED';

export interface TransferOffer {
  id: string;
  fromId: string;
  toId: string;
  /** Teklif edenin karşı tarafa verdiği futbolcular */
  offeredPlayerIds: string[];
  /** Teklif edenin karşı taraftan istediği futbolcular */
  requestedPlayerIds: string[];
  /** Teklif edenin karşı tarafa ödediği para (€) */
  money: number;
  status: TransferStatus;
  createdAt: number;
  resolvedAt: number | null;
  note?: string;
}
