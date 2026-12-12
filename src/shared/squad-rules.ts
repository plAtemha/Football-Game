// Açık artırmada kadro kuralları: seçilen dizilişin her mevki grubu dolmalı.
// Hem sunucu (teklif kuralları) hem arayüz (sağdaki ilk 11 paneli) bunu kullanır.
import { FORMATION_SLOTS, POSITION_GROUP, positionFit, type FormationName, type Player, type Position, type PositionGroup } from './football';

export const GROUPS: PositionGroup[] = ['GK', 'DEF', 'MID', 'FWD'];

export const GROUP_NAME_TR: Record<PositionGroup, string> = {
  GK: 'Kaleci',
  DEF: 'Defans',
  MID: 'Orta saha',
  FWD: 'Hücum',
};

export const DEFAULT_AUCTION_FORMATION: FormationName = '4-3-3';

/** Dizilişin her mevki grubundan kaç oyuncu istediği */
export function formationNeeds(formation: FormationName): Record<PositionGroup, number> {
  const need: Record<PositionGroup, number> = { GK: 0, DEF: 0, MID: 0, FWD: 0 };
  for (const s of FORMATION_SLOTS[formation]) need[POSITION_GROUP[s.role]]++;
  return need;
}

/** Bütün dizilişler içinde bir grubun en fazla istediği oyuncu sayısı (havuz üretimi için) */
export function maxGroupNeeds(): Record<PositionGroup, number> {
  const max: Record<PositionGroup, number> = { GK: 0, DEF: 0, MID: 0, FWD: 0 };
  for (const f of Object.keys(FORMATION_SLOTS) as FormationName[]) {
    const n = formationNeeds(f);
    for (const g of GROUPS) max[g] = Math.max(max[g], n[g]);
  }
  return max;
}

export function groupCounts(positions: Position[]): Record<PositionGroup, number> {
  const have: Record<PositionGroup, number> = { GK: 0, DEF: 0, MID: 0, FWD: 0 };
  for (const p of positions) have[POSITION_GROUP[p]]++;
  return have;
}

/** Hâlâ eksik olan mevki grupları (dizilişe göre) */
export function missingByGroup(formation: FormationName, positions: Position[]): Record<PositionGroup, number> {
  const need = formationNeeds(formation);
  const have = groupCounts(positions);
  const miss: Record<PositionGroup, number> = { GK: 0, DEF: 0, MID: 0, FWD: 0 };
  for (const g of GROUPS) miss[g] = Math.max(0, need[g] - have[g]);
  return miss;
}

export function totalMissing(formation: FormationName, positions: Position[]): number {
  const m = missingByGroup(formation, positions);
  return GROUPS.reduce((s, g) => s + m[g], 0);
}

/**
 * Bu mevkideki bir oyuncuyu almak kadro kurallarını bozar mı?
 * Kalan boş yerler, hâlâ eksik olan mevkileri doldurmaya yetmeli.
 */
export function canAddPosition(formation: FormationName, positions: Position[], squadSize: number, pos: Position): boolean {
  const left = squadSize - positions.length;
  if (left <= 0) return false;
  const miss = missingByGroup(formation, positions);
  const total = GROUPS.reduce((s, g) => s + miss[g], 0);
  if (miss[POSITION_GROUP[pos]] > 0) return true;
  return left - 1 >= total;
}

/** Diziliş değişikliği mümkün mü: mevcut kadro yeni dizilişin eksiklerini kalan yerlerle kapatabilmeli */
export function canUseFormation(formation: FormationName, positions: Position[], squadSize: number): boolean {
  return totalMissing(formation, positions) <= squadSize - positions.length;
}

export interface SlotFill {
  role: Position;
  group: PositionGroup;
  x: number;
  y: number;
  player: Player | null;
}

/** Alınan oyuncuları dizilişin 11 yerine yerleştirir: önce birebir mevki, sonra aynı gruptan en uygun oyuncu */
export function fillSlots(formation: FormationName, players: Player[]): { slots: SlotFill[]; extras: Player[] } {
  const slots: SlotFill[] = FORMATION_SLOTS[formation].map((s) => ({ role: s.role, group: POSITION_GROUP[s.role], x: s.x, y: s.y, player: null }));
  const free = [...players].sort((a, b) => b.overall - a.overall);
  const take = (match: (p: Player, s: SlotFill) => boolean) => {
    for (const s of slots) {
      if (s.player) continue;
      const i = free.findIndex((p) => match(p, s));
      if (i >= 0) s.player = free.splice(i, 1)[0];
    }
  };
  take((p, s) => p.position === s.role);
  take((p, s) => POSITION_GROUP[p.position] === s.group && positionFit(p.position, s.role) >= 0.92);
  take((p, s) => POSITION_GROUP[p.position] === s.group);
  return { slots, extras: free };
}
