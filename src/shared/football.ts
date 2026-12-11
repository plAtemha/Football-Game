// Futbolcu, mevki ve diziliş tanımları. Hem sunucu hem arayüz hem de maç motoru bunları kullanır.

export type Position = 'GK' | 'CB' | 'LB' | 'RB' | 'DM' | 'CM' | 'AM' | 'LW' | 'RW' | 'ST';

export const POSITIONS: Position[] = ['GK', 'CB', 'LB', 'RB', 'DM', 'CM', 'AM', 'LW', 'RW', 'ST'];

export const POSITION_TR: Record<Position, string> = {
  GK: 'KL',
  CB: 'STP',
  LB: 'SLB',
  RB: 'SĞB',
  DM: 'DOS',
  CM: 'OS',
  AM: 'OOS',
  LW: 'SLK',
  RW: 'SĞK',
  ST: 'SNT',
};

export const POSITION_NAME_TR: Record<Position, string> = {
  GK: 'Kaleci',
  CB: 'Stoper',
  LB: 'Sol bek',
  RB: 'Sağ bek',
  DM: 'Defansif orta saha',
  CM: 'Merkez orta saha',
  AM: 'Ofansif orta saha',
  LW: 'Sol kanat',
  RW: 'Sağ kanat',
  ST: 'Santrfor',
};

export type PositionGroup = 'GK' | 'DEF' | 'MID' | 'FWD';
export const POSITION_GROUP: Record<Position, PositionGroup> = {
  GK: 'GK',
  CB: 'DEF',
  LB: 'DEF',
  RB: 'DEF',
  DM: 'MID',
  CM: 'MID',
  AM: 'MID',
  LW: 'FWD',
  RW: 'FWD',
  ST: 'FWD',
};

export interface Attributes {
  pace: number; // Hız
  shooting: number; // Şut
  passing: number; // Pas
  dribbling: number; // Dribbling
  defending: number; // Savunma
  physical: number; // Fizik
  stamina: number; // Dayanıklılık
  goalkeeping: number; // Kalecilik
}

export const ATTRIBUTE_TR: Record<keyof Attributes, string> = {
  pace: 'Hız',
  shooting: 'Şut',
  passing: 'Pas',
  dribbling: 'Dribbling',
  defending: 'Savunma',
  physical: 'Fizik',
  stamina: 'Dayanıklılık',
  goalkeeping: 'Kalecilik',
};

export interface Player {
  id: string;
  name: string;
  shortName: string;
  age: number;
  position: Position;
  overall: number;
  value: number; // Piyasa değeri (€)
  attrs: Attributes;
  nationality: string;
}

/** Genel reytingi mevkiye göre özelliklerin ağırlıklı ortalamasından hesaplar */
export const OVERALL_WEIGHTS: Record<Position, Partial<Attributes>> = {
  GK: { goalkeeping: 0.8, physical: 0.1, passing: 0.1 },
  CB: { defending: 0.5, physical: 0.25, pace: 0.1, passing: 0.15 },
  LB: { defending: 0.35, pace: 0.25, passing: 0.2, stamina: 0.1, dribbling: 0.1 },
  RB: { defending: 0.35, pace: 0.25, passing: 0.2, stamina: 0.1, dribbling: 0.1 },
  DM: { defending: 0.35, passing: 0.3, physical: 0.2, stamina: 0.15 },
  CM: { passing: 0.4, dribbling: 0.15, defending: 0.15, stamina: 0.15, shooting: 0.15 },
  AM: { passing: 0.35, dribbling: 0.3, shooting: 0.25, pace: 0.1 },
  LW: { pace: 0.3, dribbling: 0.35, passing: 0.15, shooting: 0.2 },
  RW: { pace: 0.3, dribbling: 0.35, passing: 0.15, shooting: 0.2 },
  ST: { shooting: 0.5, physical: 0.15, pace: 0.2, dribbling: 0.15 },
};

export function computeOverall(position: Position, a: Attributes): number {
  const w = OVERALL_WEIGHTS[position];
  let sum = 0;
  for (const [k, v] of Object.entries(w)) sum += a[k as keyof Attributes] * (v as number);
  return Math.round(sum);
}

/**
 * Mevki uyumu: oyuncu kendi mevkisinde 1.0, yakın mevkide 0.92, uzak mevkide 0.78 verimle oynar.
 * Kalede oynayan saha oyuncusu ve sahada oynayan kaleci çok ciddi ceza alır.
 */
const NEAR: Record<Position, Position[]> = {
  GK: [],
  CB: ['DM', 'LB', 'RB'],
  LB: ['CB', 'LW', 'RB'],
  RB: ['CB', 'RW', 'LB'],
  DM: ['CB', 'CM'],
  CM: ['DM', 'AM'],
  AM: ['CM', 'LW', 'RW', 'ST'],
  LW: ['RW', 'AM', 'LB', 'ST'],
  RW: ['LW', 'AM', 'RB', 'ST'],
  ST: ['AM', 'LW', 'RW'],
};

export function positionFit(natural: Position, slot: Position): number {
  if (natural === slot) return 1;
  if (natural === 'GK' || slot === 'GK') return natural === 'GK' ? 0.3 : 0.35;
  if (NEAR[natural].includes(slot)) return 0.92;
  if (POSITION_GROUP[natural] === POSITION_GROUP[slot]) return 0.85;
  return 0.75;
}

export type FormationName = '4-3-3' | '4-2-3-1' | '4-4-2' | '3-5-2' | '5-3-2' | '3-4-3' | '4-1-4-1';
export const FORMATIONS: FormationName[] = ['4-3-3', '4-2-3-1', '4-4-2', '3-5-2', '5-3-2', '3-4-3', '4-1-4-1'];

export interface FormationSlot {
  role: Position;
  /** Kendi kalesinden rakip kaleye 0-100 */
  x: number;
  /** Hücum yönüne bakarken soldan sağa 0-100 */
  y: number;
}

const S = (role: Position, x: number, y: number): FormationSlot => ({ role, x, y });

/** Her dizilişin 11 mevkisi ve sahadaki temel konumu (savunurken/hücumdayken ortalama yer) */
export const FORMATION_SLOTS: Record<FormationName, FormationSlot[]> = {
  '4-3-3': [S('GK', 4, 50), S('LB', 26, 14), S('CB', 22, 38), S('CB', 22, 62), S('RB', 26, 86), S('CM', 44, 30), S('DM', 38, 50), S('CM', 44, 70), S('LW', 68, 16), S('ST', 74, 50), S('RW', 68, 84)],
  '4-2-3-1': [S('GK', 4, 50), S('LB', 26, 14), S('CB', 22, 38), S('CB', 22, 62), S('RB', 26, 86), S('DM', 38, 40), S('DM', 38, 60), S('LW', 60, 18), S('AM', 58, 50), S('RW', 60, 82), S('ST', 74, 50)],
  '4-4-2': [S('GK', 4, 50), S('LB', 26, 14), S('CB', 22, 38), S('CB', 22, 62), S('RB', 26, 86), S('LW', 50, 16), S('CM', 44, 40), S('CM', 44, 60), S('RW', 50, 84), S('ST', 70, 40), S('ST', 70, 60)],
  '3-5-2': [S('GK', 4, 50), S('CB', 22, 30), S('CB', 20, 50), S('CB', 22, 70), S('LB', 44, 10), S('CM', 44, 34), S('DM', 38, 50), S('CM', 44, 66), S('RB', 44, 90), S('ST', 70, 40), S('ST', 70, 60)],
  '5-3-2': [S('GK', 4, 50), S('LB', 28, 10), S('CB', 20, 30), S('CB', 18, 50), S('CB', 20, 70), S('RB', 28, 90), S('CM', 42, 32), S('CM', 40, 50), S('CM', 42, 68), S('ST', 68, 40), S('ST', 68, 60)],
  '3-4-3': [S('GK', 4, 50), S('CB', 22, 30), S('CB', 20, 50), S('CB', 22, 70), S('LB', 44, 12), S('CM', 42, 40), S('CM', 42, 60), S('RB', 44, 88), S('LW', 68, 18), S('ST', 74, 50), S('RW', 68, 82)],
  '4-1-4-1': [S('GK', 4, 50), S('LB', 26, 14), S('CB', 22, 38), S('CB', 22, 62), S('RB', 26, 86), S('DM', 36, 50), S('LW', 54, 16), S('CM', 50, 38), S('CM', 50, 62), S('RW', 54, 84), S('ST', 74, 50)],
};
