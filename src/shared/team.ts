// Takım kurulumu (diziliş, ilk 11, yedekler, duran top oyuncuları) ve taktik ayarları.
import { FORMATION_SLOTS, positionFit, type FormationName, type Player } from './football';

export type PassingStyle = 'kisa' | 'karma' | 'direkt';
export type DefensiveStyle = 'normal' | 'sert';

/** -2 ile +2 arası ayarlar: 0 dengeli */
export interface Tactics {
  /** Hücum anlayışı: -2 çok savunmacı, +2 bütün hatlarla hücum */
  mentality: number;
  /** Pres seviyesi: -2 bekle, +2 ön alan presi */
  pressing: number;
  /** Oyun genişliği: -2 dar, +2 çok geniş */
  width: number;
  /** Tempo: -2 yavaş, +2 çok hızlı */
  tempo: number;
  /** Savunma çizgisi: -2 çok geride, +2 çok önde */
  defensiveLine: number;
  passing: PassingStyle;
  defensiveStyle: DefensiveStyle;
  /** Kontra atak odaklı oyun */
  counter: boolean;
  /** Özel markaj: bizim oyuncumuz -> rakip oyuncu */
  marking: { markerId: string; targetId: string } | null;
}

export const DEFAULT_TACTICS: Tactics = {
  mentality: 0,
  pressing: 0,
  width: 0,
  tempo: 0,
  defensiveLine: 0,
  passing: 'karma',
  defensiveStyle: 'normal',
  counter: false,
  marking: null,
};

export interface TeamSetup {
  formation: FormationName;
  /** 11 oyuncu, dizilişteki mevki sırasıyla */
  lineup: string[];
  bench: string[];
  captainId: string;
  penaltyId: string;
  freeKickId: string;
  cornerId: string;
  tactics: Tactics;
  /** Taktik tahtasında oyuncunun temel konumundan kaydırılması (saha birimi) */
  offsets: Record<string, { dx: number; dy: number }>;
}

/** Bir oyuncunun dizilişteki slotta ne kadar verimli oynayacağını gösterir */
export function slotScore(p: Player, slotRole: Parameters<typeof positionFit>[1]): number {
  return p.overall * positionFit(p.position, slotRole);
}

/** En iyi ilk 11'i seçer: önce kaleci, sonra uygun oyuncu sayısı az olan mevkiler */
export function autoLineup(players: Player[], formation: FormationName): { lineup: string[]; bench: string[] } {
  const slots = FORMATION_SLOTS[formation];
  const free = new Set(players.map((p) => p.id));
  const byId = new Map(players.map((p) => [p.id, p]));
  const lineup: string[] = new Array(slots.length).fill('');
  const order = slots
    .map((s, i) => ({ i, role: s.role, natural: players.filter((p) => p.position === s.role).length }))
    .sort((a, b) => (a.role === 'GK' ? -1 : b.role === 'GK' ? 1 : a.natural - b.natural));
  for (const { i, role } of order) {
    let best: Player | null = null;
    for (const id of free) {
      const p = byId.get(id)!;
      if (!best || slotScore(p, role) > slotScore(best, role)) best = p;
    }
    if (best) {
      lineup[i] = best.id;
      free.delete(best.id);
    }
  }
  const bench = [...free].sort((a, b) => byId.get(b)!.overall - byId.get(a)!.overall);
  return { lineup, bench };
}

export function defaultSetup(players: Player[], formation: FormationName = '4-3-3'): TeamSetup {
  const { lineup, bench } = autoLineup(players, formation);
  const xi = lineup.map((id) => players.find((p) => p.id === id)!).filter(Boolean);
  const best = (score: (p: Player) => number) =>
    xi.filter((p) => p.position !== 'GK').sort((a, b) => score(b) - score(a))[0]?.id ?? lineup[0];
  return {
    formation,
    lineup,
    bench,
    captainId: [...xi].sort((a, b) => b.overall - a.overall)[0]?.id ?? lineup[0],
    penaltyId: best((p) => p.attrs.shooting),
    freeKickId: best((p) => p.attrs.shooting * 0.6 + p.attrs.passing * 0.4),
    cornerId: best((p) => p.attrs.passing),
    tactics: { ...DEFAULT_TACTICS },
    offsets: {},
  };
}
