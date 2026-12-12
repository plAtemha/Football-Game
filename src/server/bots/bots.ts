// Bilgisayar rakipler: tek başına oynamak isteyenler için açık artırmada teklif veren,
// transfer tekliflerine cevap veren ve maç sırasında basit teknik direktörlük yapan takımlar.
import { startingPrice } from '@/data/players';
import { onPitch } from '@/engine/model';
import { applyDecision, makeSub } from '@/engine/simulate';
import type { MatchState, Side } from '@/engine/types';
import { FORMATIONS, POSITION_GROUP, positionFit, type FormationName, type Player } from '@/shared/football';
import { canAddPosition, missingByGroup, totalMissing } from '@/shared/squad-rules';
import {
  formationOf,
  maxBid,
  nextMinimumBid,
  passLot,
  placeBid,
  reserveFor,
  slotsLeft,
  type AuctionContext,
  type AuctionState,
} from '../auction/auction';

export const BOT_TEAMS: [string, string][] = [
  ['Hoca Kemal', 'Kartal Gücü SK'],
  ['Hoca Nevzat', 'Boğaziçi FK'],
  ['Hoca Selin', 'Anadolu Yıldızları'],
  ['Hoca Rıza', 'Liman Spor'],
  ['Hoca Ayşe', 'Rüzgar FK'],
  ['Hoca Tarık', 'Dağ Kartalları'],
  ['Hoca Zeynep', 'Mavi Şimşek SK'],
];

/** Kimlik ve tura göre 0-1 arası sabit "rastgele" sayı (aynı durumda bot hep aynı kararı verir) */
export function hash01(...parts: (string | number)[]): number {
  let h = 2166136261;
  for (const ch of parts.join('|')) {
    h ^= ch.charCodeAt(0);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 100000) / 100000;
}

/** Botun açık artırma için seçtiği diziliş */
export function botFormation(botId: string, seed: number): FormationName {
  return FORMATIONS[Math.floor(hash01(botId, seed, 'f') * FORMATIONS.length)];
}

/** Botun bu futbolcu için çıkabileceği en yüksek fiyat */
export function botLimit(ctx: AuctionContext, botId: string, p: Player, lotNo: number): number {
  const max = maxBid(ctx, botId, p.id);
  if (max <= 0) return 0;
  const formation = formationOf(ctx, botId);
  const positions = ctx.squads[botId].map((id) => ctx.players.get(id)!.position);
  if (!canAddPosition(formation, positions, ctx.squadSize, p.position)) return 0;
  const left = slotsLeft(ctx, botId);
  const free = ctx.budgets[botId] - reserveFor(ctx, botId);
  const perSlot = free / left;
  const fillsGap = missingByGroup(formation, positions)[POSITION_GROUP[p.position]] > 0;
  const spare = left - totalMissing(formation, positions);
  // Eksik mevki için daha istekli, yedek için daha temkinli; kaleciden ikincisini pek istemez
  let need = fillsGap ? 1.3 : spare > 1 ? 0.75 : 0.45;
  if (p.position === 'GK' && !fillsGap) need = 0.2;
  const q = Math.max(0, Math.min(1, (p.overall - 60) / 28));
  const noise = 0.75 + 0.5 * hash01(botId, lotNo, 'n');
  const byValue = Math.max(startingPrice(p), p.value * need * noise * (1 + 0.6 * q));
  const bySlot = perSlot * (1.1 + 2.4 * q) * (fillsGap ? 1.15 : 0.8);
  return Math.min(max, byValue, Math.max(startingPrice(p), bySlot));
}

/**
 * Açık artırmada botların hamlesi. Bir çağrıda en fazla bir bot teklif verir; bilgisayar rakipler
 * insan gibi kısa bir süre düşünür. Bir şey değiştiyse true döner.
 */
export function botAuctionStep(state: AuctionState, ctx: AuctionContext, botIds: string[], now: number): boolean {
  const lot = state.lot;
  if (!lot || state.intermission || state.finished || now >= lot.endsAt) return false;
  const p = ctx.players.get(lot.playerId)!;
  const min = nextMinimumBid(state, ctx);
  const lastAt = lot.bids.at(-1)?.at ?? lot.endsAt - ctx.auctionMs;
  let changed = false;
  const order = [...botIds].sort((a, b) => hash01(a, lot.lotNo, lot.bids.length) - hash01(b, lot.lotNo, lot.bids.length));
  for (const id of order) {
    if (lot.highestBidderId === id || lot.passed.includes(id)) continue;
    const limit = botLimit(ctx, id, p, lot.lotNo);
    if (limit < min) {
      passLot(state, id, lot.lotNo);
      changed = true;
      continue;
    }
    // Düşünme süresi: 0.9-2.8 sn, süre azalınca daha hızlı
    const think = 900 + 1900 * hash01(id, lot.lotNo, lot.bids.length, 't');
    const hurry = lot.endsAt - now < 2500;
    if (!hurry && now - lastAt < think) continue;
    const jump = hash01(id, lot.lotNo, lot.bids.length, 'j') < 0.25 ? ctx.minIncrement * 2 : 0;
    const amount = Math.min(limit, min + jump);
    try {
      placeBid(state, ctx, id, lot.lotNo, Math.max(min, Math.floor(amount / 100_000) * 100_000), now);
      return true;
    } catch {
      passLot(state, id, lot.lotNo);
      changed = true;
    }
  }
  return changed;
}

/** Bot transfer teklifini değerlendirir: aldığı değer verdiğinden belirgin fazlaysa kabul eder */
export function botAcceptsOffer(players: Map<string, Player>, offered: string[], requested: string[], money: number): boolean {
  const val = (ids: string[]) => ids.reduce((s, id) => s + (players.get(id)?.value ?? 0), 0);
  const gain = val(offered) + money;
  const loss = val(requested);
  return gain >= loss * 1.15 && gain > 0;
}

/** Maç sırasında bot teknik direktör: kritik karara cevap verir, yorulan oyuncuyu değiştirir */
export function botCoach(state: MatchState, side: Side) {
  if (state.finished) return;
  const offer = state.pendingDecisions[side];
  if (offer) {
    const opts = offer.options.filter((o) => o.id !== 'keep');
    const pick = opts.length ? opts[Math.floor(hash01(offer.id, side) * opts.length)] : offer.options[0];
    try {
      applyDecision(state, side, offer.id, pick.id);
    } catch {
      /* karar artık geçerli değil */
    }
  }
  const team = state.teams[side];
  if (team.subsLeft <= 0 || state.clock < 55 * 60) return;
  const tired = onPitch(team)
    .filter((p) => p.role !== 'GK' && (p.condition < 0.5 || p.injured))
    .sort((a, b) => a.condition - b.condition)[0];
  if (!tired) return;
  const bench = team.players.filter((b) => !b.onPitch && !b.sentOff && b.enteredAt === null && b.position !== 'GK');
  const best = bench.sort((a, b) => positionFit(b.position, tired.role) * b.attrs.stamina - positionFit(a.position, tired.role) * a.attrs.stamina)[0];
  if (best) makeSub(state, side, tired.id, best.id);
}
