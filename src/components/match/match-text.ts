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
  FULLTIME: '🏁', TACTIC: '📋', DECISION: '🧠', ATTACK: '➡️', BUILDUP: '🔄', WOODWORK: '🥅', INJURY: '🚑',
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
  WOODWORK: 'Direk!',
  INJURY: 'Sakatlık',
  HALFTIME: 'Devre arası',
  FULLTIME: 'Maç bitti',
};

/** "Önemli anlar" listesinde gösterilen olaylar: gol, şut, kart, değişiklik, duran top... */
export const KEY_TYPES = new Set([
  'GOAL', 'SAVE', 'SHOT_OFF', 'SHOT_BLOCKED', 'PENALTY', 'PENALTY_MISS', 'YELLOW', 'RED', 'SUB', 'CORNER',
  'FREE_KICK', 'OFFSIDE', 'KICKOFF', 'HALFTIME', 'FULLTIME', 'DECISION', 'TACTIC', 'WOODWORK', 'INJURY',
]);

/** Sahanın üstünde kısa süre parlayan büyük olaylar */
export const FLASH_TYPES = new Set(['WOODWORK', 'INJURY', 'GOAL', 'SAVE', 'SHOT_OFF', 'SHOT_BLOCKED', 'PENALTY', 'PENALTY_MISS', 'YELLOW', 'RED', 'SUB', 'CORNER', 'OFFSIDE', 'HALFTIME']);

export const isShot = (e: MatchEvent) => e.type === 'WOODWORK' || e.type === 'GOAL' || e.type === 'SAVE' || e.type === 'SHOT_OFF' || e.type === 'SHOT_BLOCKED' || e.type === 'PENALTY_MISS';

/** Topun bulunduğu yer, top kimdeyse onun gözünden */
export function zoneText(xForHolder: number) {
  if (xForHolder < 30) return 'kendi yarı sahasında';
  if (xForHolder < 60) return 'orta sahada';
  if (xForHolder < 82) return 'rakip yarı sahada';
  return 'rakip ceza sahası önünde';
}

/** Baskı grafiği için olayın tehlike ağırlığı */
export function threatOf(e: MatchEvent): number {
  switch (e.type) {
    case 'GOAL': return 3;
    case 'PENALTY': return 1.5;
    case 'SAVE': case 'SHOT_OFF': case 'SHOT_BLOCKED': case 'WOODWORK': return 1 + 4 * (e.xg ?? 0.08);
    case 'CORNER': return 0.6;
    case 'THROUGH_BALL': return 0.6;
    case 'FREE_KICK': return 0.5;
    case 'COUNTER': return 0.4;
    case 'CROSS': return 0.35;
    case 'ATTACK': return 0.3;
    case 'DRIBBLE': return (e.x ?? 0) > 60 ? 0.3 : 0.1;
    default: return 0;
  }
}

/** Olay konumunu (olayı yapan takımın çerçevesi) ev sahibi çerçevesine çevirir */
export function toHomeFrame(e: MatchEvent): { x: number; y: number } | null {
  if (e.x === undefined || e.y === undefined || e.side === null) return null;
  return e.side === 0 ? { x: e.x, y: e.y } : { x: 100 - e.x, y: 100 - e.y };
}

export function ratingColor(r: number) {
  return r >= 8 ? '#16a34a' : r >= 7 ? '#65a30d' : r >= 6.5 ? '#ca8a04' : r >= 6 ? '#ea580c' : '#dc2626';
}
