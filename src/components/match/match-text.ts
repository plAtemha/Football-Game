// Canlı maç ekranında olayları herkesin anlayacağı dille göstermek için yardımcılar.
import type { MatchEvent } from '@/engine/types';

export const BLUE = '#2563eb';
export const RED = '#dc2626';

/** Seyirciye göre takım rengi: kendi takımın her zaman mavi, rakip kırmızı */
export function teamColor(side: 0 | 1, mySide: 0 | 1 | null) {
  return side === (mySide ?? 0) ? BLUE : RED;
}

export const ICON: Record<string, string> = {
  GOAL: '⚽', YELLOW: '🟨', RED: '🟥', SUB: '🔁', CORNER: '🚩', SAVE: '🧤', SHOT_BLOCKED: '🛡️', SHOT_OFF: '💨',
  FOUL: '⚠️', PENALTY: '🎯', PENALTY_MISS: '❌', FREE_KICK: '🎯', OFFSIDE: '🚫', TACKLE: '🦶', INTERCEPTION: '✋',
  DRIBBLE: '💫', COUNTER: '⚡', THROUGH_BALL: '🎯', CROSS: '↗️', CLEARANCE: '🧹', KICKOFF: '▶️', HALFTIME: '⏸️',
  FULLTIME: '🏁', TACTIC: '📋', DECISION: '🧠', ATTACK: '➡️', BUILDUP: '🔄',
};

/** Olayın kısa başlığı (takım adıyla birlikte gösterilir) */
export const TYPE_TR: Record<string, string> = {
  GOAL: 'GOL',
  SAVE: 'Şut · kaleci kurtardı',
  SHOT_OFF: 'Şut · dışarı',
  SHOT_BLOCKED: 'Şut · savunmaya çarptı',
  PENALTY: 'Penaltı kazandı',
  PENALTY_MISS: 'Penaltı kaçtı',
  YELLOW: 'Sarı kart',
  RED: 'Kırmızı kart',
  SUB: 'Oyuncu değişikliği',
  CORNER: 'Korner',
  FREE_KICK: 'Serbest vuruş',
  FOUL: 'Faul yaptı',
  OFFSIDE: 'Ofsayt',
  TACKLE: 'Top kaptı',
  INTERCEPTION: 'Pas arası',
  DRIBBLE: 'Çalım',
  COUNTER: 'Kontra atak',
  THROUGH_BALL: 'Ara pası',
  CROSS: 'Orta',
  CLEARANCE: 'Uzaklaştırdı',
  ATTACK: 'Hücum',
  BUILDUP: 'Oyun kuruyor',
  TACTIC: 'Taktik değişikliği',
  DECISION: 'Teknik direktör kararı',
  KICKOFF: 'Maç başladı',
  HALFTIME: 'Devre arası',
  FULLTIME: 'Maç bitti',
};

/** "Önemli anlar" listesinde gösterilen olaylar: gol, şut, kart, değişiklik, duran top... */
export const KEY_TYPES = new Set([
  'GOAL', 'SAVE', 'SHOT_OFF', 'SHOT_BLOCKED', 'PENALTY', 'PENALTY_MISS', 'YELLOW', 'RED', 'SUB', 'CORNER',
  'FREE_KICK', 'OFFSIDE', 'KICKOFF', 'HALFTIME', 'FULLTIME', 'DECISION', 'TACTIC',
]);

/** Sahanın üstünde kısa süre parlayan büyük olaylar */
export const FLASH_TYPES = new Set(['GOAL', 'SAVE', 'SHOT_OFF', 'SHOT_BLOCKED', 'PENALTY', 'PENALTY_MISS', 'YELLOW', 'RED', 'SUB', 'CORNER', 'OFFSIDE', 'HALFTIME']);

export const isShot = (e: MatchEvent) => e.type === 'GOAL' || e.type === 'SAVE' || e.type === 'SHOT_OFF' || e.type === 'SHOT_BLOCKED' || e.type === 'PENALTY_MISS';

/** Topun bulunduğu yer, top kimdeyse onun gözünden */
export function zoneText(xForHolder: number) {
  if (xForHolder < 30) return 'kendi yarı sahasında';
  if (xForHolder < 60) return 'orta sahada';
  if (xForHolder < 82) return 'rakip yarı sahada';
  return 'rakip ceza sahası önünde';
}
