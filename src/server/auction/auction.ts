// Açık artırma motoru. Zaman dışarıdan verilir (now), böylece testlerde saat kontrol edilebilir.
// Bütün kurallar burada: teklif sırası, minimum artış, bütçe rezervi, kaleci şartı, son saniye uzatması.
import { MIN_PRICE, startingPrice } from '@/data/players';
import { FORMATION_SLOTS, POSITION_GROUP, type FormationName, type Player } from '@/shared/football';
import { canAddPosition, canUseFormation, DEFAULT_AUCTION_FORMATION, GROUP_NAME_TR, GROUPS, missingByGroup } from '@/shared/squad-rules';
import type { AuctionLot, AuctionResult, Bid } from '@/shared/types';
import { GameError } from '../rooms/room-error';

export type { AuctionLot, AuctionResult, Bid };

export interface AuctionState {
  queue: string[];
  lot: AuctionLot | null;
  /** Satış sonrası kısa ara: sonuç ekranda gösterilir */
  intermission: { until: number; result: AuctionResult } | null;
  history: AuctionResult[];
  finished: boolean;
  /** Her takımın açık artırmada hedeflediği diziliş (eksik mevkiler buna göre hesaplanır) */
  formations?: Record<string, FormationName>;
}

export interface AuctionContext {
  players: Map<string, Player>;
  memberIds: string[];
  budgets: Record<string, number>;
  squads: Record<string, string[]>;
  squadSize: number;
  auctionMs: number;
  minIncrement: number;
  formations: Record<string, FormationName>;
}

/** Son saniyelerde teklif gelirse süre en az bu kadar uzar */
export const ANTI_SNIPE_MS = 5000;
export const INTERMISSION_MS = 2500;

export function createAuction(queue: string[]): AuctionState {
  return { queue: [...queue], lot: null, intermission: null, history: [], finished: false, formations: {} };
}

export const MAX_GOALKEEPERS = 2;

function goalkeeperCount(ctx: AuctionContext, memberId: string) {
  return ctx.squads[memberId].filter((id) => ctx.players.get(id)?.position === 'GK').length;
}

export function formationOf(ctx: AuctionContext, memberId: string): FormationName {
  return ctx.formations[memberId] ?? DEFAULT_AUCTION_FORMATION;
}

function positionsOf(ctx: AuctionContext, memberId: string) {
  return ctx.squads[memberId].map((id) => ctx.players.get(id)!.position);
}

/** Teklif verilemiyorsa nedeni (kadro kuralları), verilebiliyorsa null */
export function squadRuleBlock(ctx: AuctionContext, memberId: string, playerId: string): string | null {
  const p = ctx.players.get(playerId);
  if (!p) return 'Futbolcu bulunamadı';
  if (slotsLeft(ctx, memberId) <= 0) return 'Kadron dolu';
  if (p.position === 'GK' && goalkeeperCount(ctx, memberId) >= MAX_GOALKEEPERS) return `Bir takım en fazla ${MAX_GOALKEEPERS} kaleci alabilir`;
  const formation = formationOf(ctx, memberId);
  if (!canAddPosition(formation, positionsOf(ctx, memberId), ctx.squadSize, p.position)) {
    const miss = missingByGroup(formation, positionsOf(ctx, memberId));
    const list = GROUPS.filter((g) => miss[g] > 0).map((g) => `${miss[g]} ${GROUP_NAME_TR[g].toLowerCase()}`).join(', ');
    return `Kalan yerlerin eksik mevkiler için ayrıldı: önce ${list} almalısın (${formation})`;
  }
  return null;
}

/** Açık artırma sırasında hedef dizilişi değiştirir */
export function setAuctionFormation(state: AuctionState, ctx: AuctionContext, memberId: string, formation: FormationName) {
  if (state.finished) throw new GameError('Açık artırma bitti');
  if (!FORMATION_SLOTS[formation]) throw new GameError('Geçersiz diziliş');
  if (!canUseFormation(formation, positionsOf(ctx, memberId), ctx.squadSize))
    throw new GameError(`${formation} dizilişine geçemezsin: kadrondaki oyuncularla kalan yerler bu dizilişin mevkilerini dolduramaz`);
  state.formations ??= {};
  state.formations[memberId] = formation;
  ctx.formations[memberId] = formation;
}

export function slotsLeft(ctx: AuctionContext, memberId: string) {
  return ctx.squadSize - ctx.squads[memberId].length;
}

/** Kalan boş yerleri en düşük fiyattan doldurabilmek için ayrılması gereken para */
export function reserveFor(ctx: AuctionContext, memberId: string) {
  return Math.max(0, slotsLeft(ctx, memberId) - 1) * MIN_PRICE;
}

/** Bu üyenin bu futbolcu için verebileceği en yüksek teklif (0 = teklif veremez) */
export function maxBid(ctx: AuctionContext, memberId: string, playerId: string): number {
  const left = slotsLeft(ctx, memberId);
  if (left <= 0) return 0;
  // Dizilişin bütün mevkileri dolabilmeli; bir takım en fazla 2 kaleci alabilir (herkese kaleci kalsın)
  if (squadRuleBlock(ctx, memberId, playerId)) return 0;
  return Math.max(0, ctx.budgets[memberId] - reserveFor(ctx, memberId));
}

export function nextMinimumBid(state: AuctionState, ctx: AuctionContext): number {
  const lot = state.lot;
  if (!lot) return 0;
  return lot.highestBidderId ? lot.highestBid + ctx.minIncrement : lot.startPrice;
}

function eligibleBidders(state: AuctionState, ctx: AuctionContext): string[] {
  const lot = state.lot!;
  const min = nextMinimumBid(state, ctx);
  return ctx.memberIds.filter((id) => id !== lot.highestBidderId && maxBid(ctx, id, lot.playerId) >= min);
}

function squadsFull(ctx: AuctionContext) {
  return ctx.memberIds.every((id) => slotsLeft(ctx, id) <= 0);
}

/** Kuyruktan, en az bir kişinin alabileceği sıradaki futbolcuyu açık artırmaya çıkarır */
function openNextLot(state: AuctionState, ctx: AuctionContext, now: number) {
  while (state.queue.length > 0) {
    const playerId = state.queue.shift()!;
    const p = ctx.players.get(playerId)!;
    const start = startingPrice(p);
    if (!ctx.memberIds.some((id) => maxBid(ctx, id, playerId) >= start)) {
      state.history.push({ lotNo: state.history.length + 1, playerId, memberId: null, price: 0 });
      continue;
    }
    state.lot = {
      lotNo: state.history.length + 1,
      playerId,
      startPrice: start,
      highestBid: 0,
      highestBidderId: null,
      endsAt: now + ctx.auctionMs,
      passed: [],
      bids: [],
    };
    return;
  }
  state.lot = null;
}

/** Kuyruk bitti ama kadrosu eksik olan varsa: satılmayanlardan en düşük fiyatla, önce eksik mevkileri doldurarak tamamlar */
function autoFill(state: AuctionState, ctx: AuctionContext, unsoldPool: string[]) {
  const pool = unsoldPool
    .map((id) => ctx.players.get(id)!)
    .sort((a, b) => b.overall - a.overall);
  for (const memberId of ctx.memberIds) {
    while (slotsLeft(ctx, memberId) > 0 && pool.length > 0) {
      const miss = missingByGroup(formationOf(ctx, memberId), positionsOf(ctx, memberId));
      const wanted = GROUPS.filter((g) => miss[g] > 0);
      let idx = wanted.length ? pool.findIndex((p) => wanted.includes(POSITION_GROUP[p.position])) : pool.findIndex((p) => p.position !== 'GK');
      if (idx < 0) idx = pool.findIndex((p) => p.position !== 'GK' || goalkeeperCount(ctx, memberId) === 0);
      if (idx < 0) break;
      const [p] = pool.splice(idx, 1);
      const price = Math.min(MIN_PRICE, ctx.budgets[memberId]);
      ctx.squads[memberId].push(p.id);
      ctx.budgets[memberId] -= price;
      state.history.push({ lotNo: state.history.length + 1, playerId: p.id, memberId, price });
    }
  }
}

function finish(state: AuctionState, ctx: AuctionContext) {
  const sold = new Set(state.history.filter((h) => h.memberId).map((h) => h.playerId));
  const unsold = [...ctx.players.keys()].filter((id) => !sold.has(id) && !state.queue.includes(id));
  if (!squadsFull(ctx)) autoFill(state, ctx, [...state.queue, ...unsold]);
  state.queue = [];
  state.lot = null;
  state.finished = true;
}

function closeLot(state: AuctionState, ctx: AuctionContext, now: number) {
  const lot = state.lot!;
  const result: AuctionResult = {
    lotNo: lot.lotNo,
    playerId: lot.playerId,
    memberId: lot.highestBidderId,
    price: lot.highestBidderId ? lot.highestBid : 0,
  };
  if (result.memberId) {
    // Satış anında kurallar son kez kontrol edilir
    if (maxBid(ctx, result.memberId, lot.playerId) < result.price) throw new Error('Satış kuralı ihlali');
    ctx.squads[result.memberId].push(lot.playerId);
    ctx.budgets[result.memberId] -= result.price;
  }
  state.history.push(result);
  state.lot = null;
  state.intermission = { until: now + INTERMISSION_MS, result };
}

/** Zaman ilerlediğinde çağrılır. Bir şey değiştiyse true döner. */
export function tickAuction(state: AuctionState, ctx: AuctionContext, now: number): boolean {
  if (state.finished) return false;
  if (state.intermission) {
    if (now < state.intermission.until) return false;
    state.intermission = null;
    if (squadsFull(ctx)) return finish(state, ctx), true;
    openNextLot(state, ctx, now);
    if (!state.lot) finish(state, ctx);
    return true;
  }
  if (!state.lot) {
    if (squadsFull(ctx)) return finish(state, ctx), true;
    openNextLot(state, ctx, now);
    if (!state.lot) finish(state, ctx);
    return true;
  }
  const lot = state.lot;
  // Süre doldu veya en yüksek teklif sahibi dışında herkes pas geçti / teklif veremez
  const everyonePassed = eligibleBidders(state, ctx).every((id) => lot.passed.includes(id));
  if (now >= lot.endsAt || everyonePassed) {
    closeLot(state, ctx, now);
    return true;
  }
  return false;
}

export function placeBid(state: AuctionState, ctx: AuctionContext, memberId: string, lotNo: number, amount: number, now: number) {
  const lot = state.lot;
  if (!lot || state.intermission) throw new GameError('Şu anda açık artırmada futbolcu yok');
  if (lot.lotNo !== lotNo) throw new GameError('Bu futbolcunun açık artırması bitti');
  if (now >= lot.endsAt) throw new GameError('Süre doldu');
  if (lot.highestBidderId === memberId) throw new GameError('En yüksek teklif zaten senin');
  const min = nextMinimumBid(state, ctx);
  if (amount < min) throw new GameError(`Teklif en az ${(min / 1e6).toFixed(1)} milyon € olmalı`);
  const max = maxBid(ctx, memberId, lot.playerId);
  const block = squadRuleBlock(ctx, memberId, lot.playerId);
  if (block) throw new GameError(block);
  if (amount > max)
    throw new GameError(
      `Bütçen yetersiz. Kadronu tamamlamak için ${(reserveFor(ctx, memberId) / 1e6).toFixed(1)} milyon € ayırman gerekiyor`,
    );
  lot.highestBid = amount;
  lot.highestBidderId = memberId;
  lot.bids.push({ memberId, amount, at: now });
  lot.passed = lot.passed.filter((id) => id !== memberId);
  if (lot.endsAt - now < ANTI_SNIPE_MS) lot.endsAt = now + ANTI_SNIPE_MS;
}

export function passLot(state: AuctionState, memberId: string, lotNo: number) {
  const lot = state.lot;
  if (!lot || lot.lotNo !== lotNo) throw new GameError('Bu futbolcunun açık artırması bitti');
  if (lot.highestBidderId === memberId) throw new GameError('En yüksek teklif sende, pas geçemezsin');
  if (!lot.passed.includes(memberId)) lot.passed.push(memberId);
}
