// Bir odanın lobi kuralları. Bu dosya ağ veya veritabanı bilmez; yalnızca kuralları uygular.
// Böylece testlerde doğrudan çağrılabilir.
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { DEFAULT_SETTINGS, MIN_PLAYERS_TO_START } from '@/shared/settings';
import type { SettingsPatch } from '@/shared/schemas';
import type { AuctionView, Fixture, MemberView, Phase, RoomSettings, RoomView, SeasonHistoryEntry, SquadEntry, TransferOffer } from '@/shared/types';
import { generateFixtures } from '../league/fixtures';
import { computeStandings } from '../league/standings';
import { applyOffer, validateOffer, type TransferContext } from '../league/transfers';

import { buildSeasonSummary, type SeasonSummary } from '@/engine/season';
import { GameError } from './room-error';
import { BOT_TEAMS, botAcceptsOffer, botAuctionStep, botFormation } from '../bots/bots';
import type { LiveMatch } from '../match/live';
import type { StoredReport } from '@/shared/live';
import { generatePool } from '@/data/players';
import { createRng, randomSeed } from '@/engine/rng';
import type { FormationName, Player } from '@/shared/football';
import { DEFAULT_AUCTION_FORMATION } from '@/shared/squad-rules';
import { defaultSetup, type TeamSetup } from '@/shared/team';
import { validateSetup } from '../team/setup';
import {
  createAuction,
  maxBid,
  nextMinimumBid,
  passLot,
  placeBid,
  setAuctionFormation,
  tickAuction,
  type AuctionContext,
  type AuctionState,
} from '../auction/auction';

export { GameError };

export interface Member {
  id: string;
  name: string;
  teamName: string;
  tokenHash: string;
  isHost: boolean;
  isReady: boolean;
  budget: number;
  joinedAt: number;
  /** Bilgisayar rakip */
  isBot?: boolean;
}

/** Odanın veritabanına yazılan tam durumu (anlık görüntü) */
export interface RoomSnapshot {
  id: string;
  code: string;
  phase: Phase;
  seasonNumber: number;
  settings: RoomSettings;
  hostId: string;
  members: Member[];
  createdAt: number;
  poolSeed: number;
  players: Player[];
  squads: Record<string, SquadEntry[]>;
  auction: AuctionState | null;
  setups: Record<string, TeamSetup>;
  fixtures: Fixture[];
  transfers: TransferOffer[];
  transferWindowOpen: boolean;
  reports: Record<string, StoredReport>;
  history?: SeasonHistoryEntry[];
}

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function newToken(): string {
  return randomBytes(24).toString('hex');
}

export class Room {
  id: string;
  code: string;
  phase: Phase = 'LOBBY';
  seasonNumber = 1;
  settings: RoomSettings;
  hostId = '';
  members: Member[] = [];
  createdAt: number;
  poolSeed = 0;
  /** Bu sezonun futbolcu havuzu (sabit reytingler) */
  players: Player[] = [];
  playerIndex = new Map<string, Player>();
  /** Takım kadroları: üye -> futbolcu + ödenen bedel */
  squads: Record<string, SquadEntry[]> = {};
  auction: AuctionState | null = null;
  setups: Record<string, TeamSetup> = {};
  fixtures: Fixture[] = [];
  transfers: TransferOffer[] = [];
  transferWindowOpen = true;
  reports: Record<string, StoredReport> = {};
  /** Bitmiş sezonların kısa özeti (yalnızca geçmiş olarak gösterilir, yeni sezonu etkilemez) */
  history: SeasonHistoryEntry[] = [];
  /** Yalnızca bellekte: son etkinlik zamanı (boşta kalan odaları temizlemek için) */
  lastActivity = Date.now();
  /** Yalnızca bellekte: şu an oynanan canlı maçlar */
  live = new Map<string, LiveMatch>();
  /** Bağlı soket sayısı (aynı kişi iki sekme açabilir) */
  private connections = new Map<string, number>();

  constructor(code: string, settings: RoomSettings = DEFAULT_SETTINGS) {
    this.id = randomUUID();
    this.code = code;
    this.settings = { ...settings };
    this.createdAt = Date.now();
  }

  static fromSnapshot(s: RoomSnapshot): Room {
    const r = new Room(s.code, { ...DEFAULT_SETTINGS, ...s.settings });
    r.id = s.id;
    r.phase = s.phase;
    r.seasonNumber = s.seasonNumber;
    r.hostId = s.hostId;
    r.members = s.members.map((m) => ({ ...m }));
    r.createdAt = s.createdAt;
    r.poolSeed = s.poolSeed ?? 0;
    r.players = s.players ?? [];
    r.playerIndex = new Map(r.players.map((p) => [p.id, p]));
    r.squads = s.squads ?? {};
    r.auction = s.auction ?? null;
    r.setups = s.setups ?? {};
    r.fixtures = s.fixtures ?? [];
    r.transfers = s.transfers ?? [];
    r.transferWindowOpen = s.transferWindowOpen ?? true;
    r.reports = s.reports ?? {};
    r.history = s.history ?? [];
    // Sunucu canlı maç sırasında kapandıysa o maçlar yeniden oynanmak üzere sıraya döner
    for (const f of r.fixtures) if (f.status === 'LIVE') f.status = 'SCHEDULED';
    return r;
  }

  toSnapshot(): RoomSnapshot {
    return {
      id: this.id,
      code: this.code,
      phase: this.phase,
      seasonNumber: this.seasonNumber,
      settings: { ...this.settings },
      hostId: this.hostId,
      members: this.members.map((m) => ({ ...m })),
      createdAt: this.createdAt,
      poolSeed: this.poolSeed,
      players: this.players,
      squads: structuredClone(this.squads),
      auction: this.auction ? structuredClone(this.auction) : null,
      setups: structuredClone(this.setups),
      fixtures: structuredClone(this.fixtures),
      transfers: structuredClone(this.transfers),
      transferWindowOpen: this.transferWindowOpen,
      reports: structuredClone(this.reports),
      history: structuredClone(this.history),
    };
  }

  getMember(id: string): Member {
    const m = this.members.find((x) => x.id === id);
    if (!m) throw new GameError('Oyuncu bu odada bulunamadı');
    return m;
  }

  private assertHost(memberId: string) {
    if (memberId !== this.hostId) throw new GameError('Bu işlemi yalnızca oda yöneticisi yapabilir');
  }

  private assertLobby() {
    if (this.phase !== 'LOBBY') throw new GameError('Oyun başladı, bu işlem artık yapılamaz');
  }

  /** Yeni oyuncu ekler ve yeniden bağlanma anahtarını döndürür */
  addMember(name: string, teamName: string): { member: Member; token: string } {
    this.assertLobby();
    if (this.members.length >= this.settings.maxPlayers) throw new GameError('Oda dolu');
    const lower = (s: string) => s.toLocaleLowerCase('tr');
    if (this.members.some((m) => lower(m.name) === lower(name)))
      throw new GameError('Bu isim odada zaten kullanılıyor');
    if (this.members.some((m) => lower(m.teamName) === lower(teamName)))
      throw new GameError('Bu takım adı odada zaten kullanılıyor');

    const token = newToken();
    const member: Member = {
      id: randomUUID(),
      name,
      teamName,
      tokenHash: hashToken(token),
      isHost: this.members.length === 0,
      isReady: false,
      budget: this.settings.startingBudget,
      joinedAt: Date.now(),
    };
    if (member.isHost) this.hostId = member.id;
    this.members.push(member);
    return { member, token };
  }

  /** Yönetici odaya bilgisayar rakip ekler (tek başına oynamak için) */
  addBot(hostId: string): Member {
    this.assertHost(hostId);
    this.assertLobby();
    const lower = (s: string) => s.toLocaleLowerCase('tr');
    const free = BOT_TEAMS.find(([n, t]) => !this.members.some((m) => lower(m.name) === lower(n) || lower(m.teamName) === lower(t)));
    if (!free) throw new GameError('Eklenebilecek bilgisayar rakip kalmadı');
    const { member } = this.addMember(free[0], free[1]);
    member.isBot = true;
    member.isReady = true;
    return member;
  }

  botIds(): string[] {
    return this.members.filter((m) => m.isBot).map((m) => m.id);
  }

  isBot(memberId: string): boolean {
    return !!this.members.find((m) => m.id === memberId)?.isBot;
  }

  /** Yeniden bağlanan oyuncunun anahtarını doğrular */
  verifyToken(memberId: string, token: string): Member {
    const m = this.members.find((x) => x.id === memberId);
    if (!m || m.tokenHash !== hashToken(token)) throw new GameError('Oturum bulunamadı, lütfen tekrar katıl');
    return m;
  }

  setReady(memberId: string, ready: boolean) {
    this.assertLobby();
    this.getMember(memberId).isReady = ready;
  }

  setTeamName(memberId: string, teamName: string) {
    this.assertLobby();
    const lower = (s: string) => s.toLocaleLowerCase('tr');
    if (this.members.some((m) => m.id !== memberId && lower(m.teamName) === lower(teamName)))
      throw new GameError('Bu takım adı odada zaten kullanılıyor');
    this.getMember(memberId).teamName = teamName;
  }

  updateSettings(memberId: string, patch: SettingsPatch) {
    this.assertHost(memberId);
    this.assertLobby();
    const next = { ...this.settings, ...patch };
    if (next.maxPlayers < this.members.length)
      throw new GameError(`Odada ${this.members.length} oyuncu var, sınır bundan düşük olamaz`);
    if (next.minIncrement * 10 > next.startingBudget)
      throw new GameError('Minimum artış, bütçenin onda birinden büyük olamaz');
    const budgetChanged = next.startingBudget !== this.settings.startingBudget;
    this.settings = next;
    if (budgetChanged) for (const m of this.members) m.budget = next.startingBudget;
    // Ayarlar değişince herkes yeniden onay versin
    for (const m of this.members) if (!m.isHost && !m.isBot) m.isReady = false;
  }

  kick(hostId: string, memberId: string) {
    this.assertHost(hostId);
    this.assertLobby();
    if (memberId === hostId) throw new GameError('Kendini odadan çıkaramazsın');
    this.getMember(memberId);
    this.members = this.members.filter((m) => m.id !== memberId);
    this.connections.delete(memberId);
  }

  /** Oyuncu lobiden kendi isteğiyle ayrılır. Yönetici ayrılırsa yönetim sıradakine geçer. */
  leave(memberId: string) {
    this.assertLobby();
    this.getMember(memberId);
    this.members = this.members.filter((m) => m.id !== memberId);
    this.connections.delete(memberId);
    if (memberId === this.hostId && this.members.length > 0) {
      const next = this.members.find((m) => !m.isBot) ?? this.members[0];
      next.isHost = true;
      this.hostId = next.id;
    }
  }

  canStart(): { ok: boolean; reason?: string } {
    if (this.phase !== 'LOBBY') return { ok: false, reason: 'Oyun zaten başladı' };
    if (this.members.length < MIN_PLAYERS_TO_START)
      return { ok: false, reason: `Başlamak için en az ${MIN_PLAYERS_TO_START} oyuncu gerekli` };
    const notReady = this.members.filter((m) => !m.isHost && !m.isReady);
    if (notReady.length > 0)
      return { ok: false, reason: `Hazır olmayan oyuncular: ${notReady.map((m) => m.name).join(', ')}` };
    return { ok: true };
  }

  start(memberId: string) {
    this.assertHost(memberId);
    const check = this.canStart();
    if (!check.ok) throw new GameError(check.reason!);
    this.startSeason();
  }

  /** Yeni sezon: kadrolar silinir, herkese başlangıç bütçesi verilir, yeni havuz üretilir */
  private startSeason() {
    for (const m of this.members) m.budget = this.settings.startingBudget;
    this.poolSeed = randomSeed();
    this.players = generatePool(this.poolSeed, this.members.length, this.settings.squadSize, this.settings.playerPool);
    this.playerIndex = new Map(this.players.map((p) => [p.id, p]));
    this.squads = Object.fromEntries(this.members.map((m) => [m.id, []]));
    this.setups = {};
    this.fixtures = [];
    this.transfers = [];
    this.reports = {};
    this.live.clear();
    this.transferWindowOpen = true;
    // Açık artırma sırası: karışık, ama kaleciler havuza dengeli dağılsın
    const rng = createRng(this.poolSeed ^ 0x5eed);
    const order = rng.shuffle(this.players.map((p) => p.id));
    this.auction = createAuction(order);
    for (const id of this.botIds()) this.auction.formations![id] = botFormation(id, this.poolSeed);
    this.phase = 'AUCTION';
  }

  player(id: string): Player {
    const p = this.playerIndex.get(id);
    if (!p) throw new GameError('Futbolcu bulunamadı');
    return p;
  }

  squadPlayers(memberId: string): Player[] {
    return (this.squads[memberId] ?? []).map((e) => this.player(e.playerId));
  }

  /** Açık artırma motoruna verilen bağlam. Bütçe ve kadro değişiklikleri odaya geri yazılır. */
  private auctionContext(): AuctionContext & { commit(): void } {
    const budgets = Object.fromEntries(this.members.map((m) => [m.id, m.budget]));
    const squads = Object.fromEntries(this.members.map((m) => [m.id, (this.squads[m.id] ?? []).map((e) => e.playerId)]));
    return {
      players: this.playerIndex,
      memberIds: this.members.map((m) => m.id),
      budgets,
      squads,
      squadSize: this.settings.squadSize,
      auctionMs: this.settings.auctionSeconds * 1000,
      minIncrement: this.settings.minIncrement,
      formations: this.auction ? (this.auction.formations ??= {}) : {},
      commit: () => {
        for (const m of this.members) {
          m.budget = budgets[m.id];
          const known = new Set((this.squads[m.id] ?? []).map((e) => e.playerId));
          for (const pid of squads[m.id]) {
            if (known.has(pid)) continue;
            const sale = [...this.auction!.history].reverse().find((h) => h.playerId === pid && h.memberId === m.id);
            this.squads[m.id].push({ playerId: pid, price: sale?.price ?? 0 });
          }
        }
      },
    };
  }

  bid(memberId: string, lotNo: number, amount: number, now = Date.now()) {
    if (this.phase !== 'AUCTION' || !this.auction) throw new GameError('Açık artırma aktif değil');
    this.getMember(memberId);
    const ctx = this.auctionContext();
    placeBid(this.auction, ctx, memberId, lotNo, amount, now);
  }

  /** Açık artırmada hedef dizilişi seçer: sağdaki ilk 11 paneli ve eksik mevki kuralları buna göre çalışır */
  setAuctionFormation(memberId: string, formation: FormationName) {
    if (this.phase !== 'AUCTION' || !this.auction) throw new GameError('Açık artırma aktif değil');
    this.getMember(memberId);
    setAuctionFormation(this.auction, this.auctionContext(), memberId, formation);
  }

  pass(memberId: string, lotNo: number) {
    if (this.phase !== 'AUCTION' || !this.auction) throw new GameError('Açık artırma aktif değil');
    passLot(this.auction, memberId, lotNo);
  }

  /** Zamanlayıcı her çeyrek saniyede çağırır. Durum değiştiyse true döner. */
  tick(now = Date.now()): boolean {
    if (this.phase !== 'AUCTION' || !this.auction) return false;
    const ctx = this.auctionContext();
    const bots = this.botIds();
    const botMoved = bots.length > 0 && botAuctionStep(this.auction, ctx, bots, now);
    const changed = tickAuction(this.auction, ctx, now) || botMoved;
    if (changed) ctx.commit();
    if (this.auction.finished) this.finishAuction();
    return changed;
  }

  private finishAuction() {
    for (const m of this.members) {
      this.setups[m.id] = defaultSetup(this.squadPlayers(m.id), this.auction?.formations?.[m.id] ?? DEFAULT_AUCTION_FORMATION);
    }
    this.fixtures = generateFixtures(
      this.members.map((m) => m.id),
      this.settings.fixtureSystem === 'cift',
      this.poolSeed ^ 0xf1c7,
    );
    this.phase = 'LEAGUE';
  }

  // ---------------- Lig ----------------

  currentRound(): number {
    const open = this.fixtures.filter((f) => f.status !== 'PLAYED');
    return open.length ? Math.min(...open.map((f) => f.round)) : 0;
  }

  hasLiveMatch(): boolean {
    return this.fixtures.some((f) => f.status === 'LIVE');
  }

  getFixture(id: string): Fixture {
    const f = this.fixtures.find((x) => x.id === id);
    if (!f) throw new GameError('Maç bulunamadı');
    return f;
  }

  /** Maç sonucunu kaydeder (yalnızca sunucudaki maç motoru çağırır) */
  recordResult(fixtureId: string, homeGoals: number, awayGoals: number) {
    const f = this.getFixture(fixtureId);
    if (f.status === 'PLAYED') throw new Error('Maç zaten oynandı');
    f.status = 'PLAYED';
    f.homeGoals = homeGoals;
    f.awayGoals = awayGoals;
  }

  /** Sezon istatistikleri ve ödüller (oynanmış maç raporlarından hesaplanır) */
  seasonSummary(): SeasonSummary {
    const strength: Record<string, number> = {};
    for (const m of this.members) {
      const top = this.squadPlayers(m.id).map((p) => p.overall).sort((a, b) => b - a).slice(0, 11);
      strength[m.id] = top.length ? top.reduce((a, b) => a + b, 0) / top.length : 0;
    }
    return buildSeasonSummary({ fixtures: this.fixtures, reports: this.reports, standings: this.standings(), teamStrength: strength });
  }

  /** Sezon bittiğinde şampiyonu geçmişe yazar (bir kez) */
  private archiveSeason() {
    if (this.history.some((h) => h.seasonNumber === this.seasonNumber)) return;
    const sum = this.seasonSummary();
    const name = (id: string | undefined) => this.members.find((m) => m.id === id)?.teamName ?? '—';
    const boot = sum.awards.find((a) => a.id === 'golden_boot');
    this.history.push({
      seasonNumber: this.seasonNumber,
      champion: name(sum.champion ?? undefined),
      runnerUp: name(sum.podium[1]),
      topScorer: boot ? `${boot.playerName} (${boot.detail})` : null,
      totalGoals: sum.totalGoals,
    });
  }

  /** Yeni sezon: her şey sıfırdan başlar, yalnızca oda üyeleri ve ayarlar kalır */
  newSeason(memberId: string) {
    this.assertHost(memberId);
    if (this.phase !== 'SEASON_END') throw new GameError('Yeni sezon yalnızca sezon bittikten sonra başlatılabilir');
    this.archiveSeason();
    this.seasonNumber += 1;
    for (const m of this.members) {
      m.budget = this.settings.startingBudget;
      m.isReady = !!m.isBot;
    }
    this.players = [];
    this.playerIndex = new Map();
    this.squads = {};
    this.setups = {};
    this.fixtures = [];
    this.transfers = [];
    this.reports = {};
    this.auction = null;
    this.live.clear();
    this.transferWindowOpen = true;
    this.phase = 'LOBBY';
  }

  /** Bütün maçlar bittiyse sezonu sonlandırır */
  checkSeasonEnd() {
    if (this.phase === 'LEAGUE' && this.fixtures.length > 0 && this.fixtures.every((f) => f.status === 'PLAYED')) {
      this.phase = 'SEASON_END';
      this.archiveSeason();
    }
  }

  standings() {
    return computeStandings(
      this.members.map((m) => m.id),
      this.fixtures,
    );
  }

  // ---------------- Transfer rekabeti ----------------

  private transferContext(): TransferContext & { commit(): void } {
    const budgets = Object.fromEntries(this.members.map((m) => [m.id, m.budget]));
    const squads = structuredClone(this.squads);
    return {
      squads,
      budgets,
      players: this.playerIndex,
      squadSize: this.settings.squadSize,
      commit: () => {
        this.squads = squads;
        for (const m of this.members) m.budget = budgets[m.id];
      },
    };
  }

  private assertTransfersOpen() {
    if (this.phase !== 'LEAGUE') throw new GameError('Transferler yalnızca lig döneminde yapılabilir');
    if (!this.settings.transfersEnabled) throw new GameError('Bu odada transfer rekabeti kapalı');
    if (!this.transferWindowOpen) throw new GameError('Transfer penceresi şu anda kapalı');
    if (this.hasLiveMatch()) throw new GameError('Maç oynanırken transfer yapılamaz');
  }

  createOffer(fromId: string, draft: { toId: string; offeredPlayerIds: string[]; requestedPlayerIds: string[]; money: number }, now = Date.now()) {
    this.assertTransfersOpen();
    this.getMember(fromId);
    this.getMember(draft.toId);
    const pending = this.transfers.filter((t) => t.status === 'PENDING' && t.fromId === fromId);
    if (pending.length >= 10) throw new GameError('Aynı anda en fazla 10 bekleyen teklifin olabilir');
    const offer: TransferOffer = {
      id: randomUUID(),
      fromId,
      ...draft,
      status: 'PENDING',
      createdAt: now,
      resolvedAt: null,
    };
    validateOffer(this.transferContext(), offer);
    this.transfers.push(offer);
    // Bilgisayar rakip teklifi hemen değerlendirir
    if (this.isBot(draft.toId)) this.respondOffer(draft.toId, offer.id, botAcceptsOffer(this.playerIndex, draft.offeredPlayerIds, draft.requestedPlayerIds, draft.money), now);
    return offer;
  }

  respondOffer(memberId: string, offerId: string, accept: boolean, now = Date.now()) {
    const offer = this.transfers.find((t) => t.id === offerId);
    if (!offer || offer.status !== 'PENDING') throw new GameError('Teklif bulunamadı veya artık geçerli değil');
    if (offer.toId !== memberId) throw new GameError('Bu teklife yalnızca karşı takım yanıt verebilir');
    if (!accept) {
      offer.status = 'REJECTED';
      offer.resolvedAt = now;
      return;
    }
    this.assertTransfersOpen();
    const ctx = this.transferContext();
    applyOffer(ctx, offer);
    ctx.commit();
    offer.status = 'ACCEPTED';
    offer.resolvedAt = now;
    for (const id of [offer.fromId, offer.toId]) this.repairSetup(id);
    // Artık geçersiz hâle gelen diğer teklifleri düşür
    for (const t of this.transfers) {
      if (t.status !== 'PENDING') continue;
      try {
        validateOffer(this.transferContext(), t);
      } catch (e) {
        t.status = 'EXPIRED';
        t.resolvedAt = now;
        t.note = (e as Error).message;
      }
    }
  }

  cancelOffer(memberId: string, offerId: string, now = Date.now()) {
    const offer = this.transfers.find((t) => t.id === offerId);
    if (!offer || offer.status !== 'PENDING') throw new GameError('Teklif bulunamadı veya artık geçerli değil');
    if (offer.fromId !== memberId) throw new GameError('Yalnızca kendi teklifini geri çekebilirsin');
    offer.status = 'CANCELLED';
    offer.resolvedAt = now;
  }

  setTransferWindow(memberId: string, open: boolean) {
    this.assertHost(memberId);
    if (!this.settings.transfersEnabled) throw new GameError('Bu odada transfer rekabeti kapalı');
    this.transferWindowOpen = open;
  }

  /** Kadro değişince, artık takımda olmayan oyuncuları ilk 11'den çıkarıp kurulumu onarır */
  private repairSetup(memberId: string) {
    const squad = this.squadPlayers(memberId);
    const old = this.setups[memberId];
    const ids = new Set(squad.map((p) => p.id));
    if (old && old.lineup.every((id) => ids.has(id))) {
      const used = new Set(old.lineup);
      this.setups[memberId] = { ...old, bench: squad.filter((p) => !used.has(p.id)).map((p) => p.id) };
      return;
    }
    const fresh = defaultSetup(squad, old?.formation);
    this.setups[memberId] = old ? { ...fresh, tactics: old.tactics } : fresh;
  }

  updateSetup(memberId: string, setup: TeamSetup) {
    if (this.phase !== 'LEAGUE') throw new GameError('Kadro ancak açık artırmadan sonra düzenlenebilir');
    if (this.fixtures.some((f) => f.status === 'LIVE' && (f.homeId === memberId || f.awayId === memberId)))
      throw new GameError('Maç sırasında kadroyu canlı taktik tahtasından değiştirebilirsin');
    const squad = this.squadPlayers(memberId);
    this.setups[memberId] = validateSetup(setup, squad);
  }

  connect(memberId: string) {
    this.connections.set(memberId, (this.connections.get(memberId) ?? 0) + 1);
  }

  disconnect(memberId: string) {
    const n = (this.connections.get(memberId) ?? 0) - 1;
    if (n <= 0) this.connections.delete(memberId);
    else this.connections.set(memberId, n);
  }

  isConnected(memberId: string): boolean {
    return (this.connections.get(memberId) ?? 0) > 0;
  }

  connectedCount(): number {
    return this.connections.size;
  }

  view(): RoomView {
    const members: MemberView[] = this.members.map((m) => ({
      id: m.id,
      name: m.name,
      teamName: m.teamName,
      isHost: m.isHost,
      isReady: m.isHost || m.isReady || !!m.isBot,
      connected: !!m.isBot || this.isConnected(m.id),
      isBot: !!m.isBot,
      budget: m.budget,
    }));
    return {
      id: this.id,
      code: this.code,
      phase: this.phase,
      seasonNumber: this.seasonNumber,
      settings: { ...this.settings },
      members,
      hostId: this.hostId,
      squads: this.squads,
      setups: this.setups,
      auction: this.auctionView(),
      serverNow: Date.now(),
      fixtures: this.fixtures,
      standings: this.standings(),
      transfers: this.transfers,
      transferWindowOpen: this.transferWindowOpen,
      currentRound: this.currentRound(),
      history: this.history,
    };
  }

  private auctionView(): AuctionView | null {
    const a = this.auction;
    if (!a) return null;
    const ctx = this.phase === 'AUCTION' ? this.auctionContext() : null;
    return {
      lot: a.lot,
      intermission: a.intermission,
      recent: a.history.filter((h) => h.memberId).slice(-12).reverse(),
      remaining: a.queue.length,
      total: this.players.length,
      finished: a.finished,
      formations: Object.fromEntries(this.members.map((m) => [m.id, a.formations?.[m.id] ?? DEFAULT_AUCTION_FORMATION])),
      nextMinimum: ctx && a.lot ? nextMinimumBid(a, ctx) : 0,
      maxBids: ctx && a.lot ? Object.fromEntries(this.members.map((m) => [m.id, maxBid(ctx, m.id, a.lot!.playerId)])) : {},
    };
  }
}
