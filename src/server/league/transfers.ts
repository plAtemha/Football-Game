// Transfer rekabeti kuralları: teklif doğrulama ve onaylanan transferin uygulanması.
import type { Player } from '@/shared/football';
import type { SquadEntry, TransferOffer } from '@/shared/types';
import { GameError } from '../rooms/room-error';

export const MIN_SQUAD = 14;
export const MAX_PLAYERS_PER_SIDE = 5;

export interface TransferContext {
  squads: Record<string, SquadEntry[]>;
  budgets: Record<string, number>;
  players: Map<string, Player>;
  squadSize: number;
}

type Draft = Pick<TransferOffer, 'fromId' | 'toId' | 'offeredPlayerIds' | 'requestedPlayerIds' | 'money'>;

const gkCount = (ctx: TransferContext, ids: string[]) => ids.filter((id) => ctx.players.get(id)?.position === 'GK').length;

export function validateOffer(ctx: TransferContext, o: Draft) {
  if (o.fromId === o.toId) throw new GameError('Kendine teklif gönderemezsin');
  const from = ctx.squads[o.fromId];
  const to = ctx.squads[o.toId];
  if (!from || !to) throw new GameError('Takım bulunamadı');
  if (o.offeredPlayerIds.length + o.requestedPlayerIds.length === 0) throw new GameError('Teklifte en az bir futbolcu olmalı');
  if (o.offeredPlayerIds.length > MAX_PLAYERS_PER_SIDE || o.requestedPlayerIds.length > MAX_PLAYERS_PER_SIDE)
    throw new GameError(`Bir tarafta en fazla ${MAX_PLAYERS_PER_SIDE} futbolcu olabilir`);
  if (new Set([...o.offeredPlayerIds, ...o.requestedPlayerIds]).size !== o.offeredPlayerIds.length + o.requestedPlayerIds.length)
    throw new GameError('Aynı futbolcu iki kez seçilemez');
  const fromIds = from.map((e) => e.playerId);
  const toIds = to.map((e) => e.playerId);
  for (const id of o.offeredPlayerIds) if (!fromIds.includes(id)) throw new GameError('Teklif ettiğin futbolcu artık senin kadronda değil');
  for (const id of o.requestedPlayerIds) if (!toIds.includes(id)) throw new GameError('İstediğin futbolcu artık o takımda değil');
  if (!Number.isInteger(o.money) || o.money < 0) throw new GameError('Geçersiz tutar');
  if (o.money > ctx.budgets[o.fromId]) throw new GameError('Bütçen bu teklif için yetersiz');

  const newFrom = [...fromIds.filter((id) => !o.offeredPlayerIds.includes(id)), ...o.requestedPlayerIds];
  const newTo = [...toIds.filter((id) => !o.requestedPlayerIds.includes(id)), ...o.offeredPlayerIds];
  for (const [ids, who] of [
    [newFrom, 'Senin'],
    [newTo, 'Karşı takımın'],
  ] as const) {
    if (ids.length > ctx.squadSize) throw new GameError(`${who} kadron ${ctx.squadSize} oyuncu sınırını aşar`);
    const min = Math.min(MIN_SQUAD, ctx.squadSize);
    if (ids.length < min) throw new GameError(`${who} kadrosu ${min} oyuncunun altına düşer`);
    if (gkCount(ctx, ids) < 1) throw new GameError(`${who} kadrosunda kaleci kalmaz`);
  }
}

/** Onaylanan transferi uygular (önce tekrar doğrular) */
export function applyOffer(ctx: TransferContext, o: Draft) {
  validateOffer(ctx, o);
  const take = (memberId: string, ids: string[]) => {
    const moved = ctx.squads[memberId].filter((e) => ids.includes(e.playerId));
    ctx.squads[memberId] = ctx.squads[memberId].filter((e) => !ids.includes(e.playerId));
    return moved;
  };
  const toFrom = take(o.toId, o.requestedPlayerIds);
  const toTo = take(o.fromId, o.offeredPlayerIds);
  // Para tek futbolcu alımında o futbolcunun bedeli olarak kaydedilir
  const priceFor = (n: number) => (n === 1 ? o.money : 0);
  ctx.squads[o.fromId].push(...toFrom.map((e) => ({ playerId: e.playerId, price: priceFor(toFrom.length) })));
  ctx.squads[o.toId].push(...toTo.map((e) => ({ playerId: e.playerId, price: 0 })));
  ctx.budgets[o.fromId] -= o.money;
  ctx.budgets[o.toId] += o.money;
}
