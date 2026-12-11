// Maç motorunun matematiksel temeli: konumlar, bölge etkisi (Gauss ağırlığı), baskı, etkin özellik.
import { FORMATION_SLOTS, POSITION_GROUP, positionFit, type Attributes, type Player } from '@/shared/football';
import type { TeamSetup } from '@/shared/team';
import type { EnginePlayer, EngineTeam, MatchState, PlayerMatchStats, Side, TeamStats } from './types';

export const SIGMA = 12;
export const PITCH_LEN_M = 105;
export const PITCH_WID_M = 68;

export const sigmoid = (z: number) => 1 / (1 + Math.exp(-z));
export const logit = (p: number) => Math.log(p / (1 - p));
export const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

export function emptyPlayerStats(): PlayerMatchStats {
  return {
    goals: 0, assists: 0, shots: 0, shotsOnTarget: 0, keyPasses: 0, passes: 0, passesCompleted: 0,
    dribbles: 0, dribblesWon: 0, tackles: 0, interceptions: 0, blocks: 0, clearances: 0, aerialsWon: 0,
    saves: 0, goalsConceded: 0, fouls: 0, yellow: 0, red: 0, minutes: 0, ratingDelta: 0,
  };
}

export function emptyTeamStats(): TeamStats {
  return {
    possessionSeconds: 0, shots: 0, shotsOnTarget: 0, xg: 0, corners: 0, fouls: 0, yellow: 0, red: 0,
    offsides: 0, passes: 0, passesCompleted: 0, crossesLeft: 0, crossesRight: 0, tackles: 0, pressWins: 0,
  };
}

/** Kurulum + kadrodan motorun takım nesnesini üretir */
export function buildTeam(memberId: string, name: string, setup: TeamSetup, squad: Player[]): EngineTeam {
  const byId = new Map(squad.map((p) => [p.id, p]));
  const slots = FORMATION_SLOTS[setup.formation];
  const mk = (p: Player, i: number | null): EnginePlayer => ({
    id: p.id,
    name: p.name,
    shortName: p.shortName,
    position: p.position,
    attrs: { ...p.attrs },
    role: i === null ? p.position : slots[i].role,
    baseX: i === null ? 0 : slots[i].x,
    baseY: i === null ? 50 : slots[i].y,
    condition: 1,
    onPitch: i !== null,
    sentOff: false,
    enteredAt: i === null ? null : 0,
    leftAt: null,
    stats: emptyPlayerStats(),
  });
  const players = [
    ...setup.lineup.map((id, i) => mk(byId.get(id)!, i)),
    ...setup.bench.filter((id) => byId.has(id)).map((id) => mk(byId.get(id)!, null)),
  ];
  return {
    memberId,
    name,
    formation: setup.formation,
    tactics: { ...setup.tactics },
    offsets: { ...setup.offsets },
    players,
    captainId: setup.captainId,
    penaltyId: setup.penaltyId,
    freeKickId: setup.freeKickId,
    cornerId: setup.cornerId,
    subsLeft: 5,
    stats: emptyTeamStats(),
    threatLog: [],
  };
}

export const onPitch = (t: EngineTeam) => t.players.filter((p) => p.onPitch);
export const outfield = (t: EngineTeam) => onPitch(t).filter((p) => p.role !== 'GK');
export const keeper = (t: EngineTeam) => onPitch(t).find((p) => p.role === 'GK') ?? onPitch(t)[0];

/**
 * Etkin özellik: sabit özellik × kondisyon etkisi × mevki uyumu.
 * Futbolcunun temel değerleri hiç değişmez; yalnızca maç içindeki verimi değişir.
 */
export function eff(p: EnginePlayer, key: keyof Attributes): number {
  const fit = positionFit(p.position, p.role);
  return p.attrs[key] * (0.72 + 0.28 * p.condition) * fit;
}

/**
 * Oyuncunun kendi takım çerçevesindeki anlık konumu.
 * Temel konum + taktik tahtası kaydırması + taktik ayarları + topa göre kayma.
 */
export function positionOf(state: MatchState, side: Side, p: EnginePlayer): { x: number; y: number } {
  const team = state.teams[side];
  const t = team.tactics;
  const off = team.offsets[p.id] ?? { dx: 0, dy: 0 };
  let x = p.baseX + off.dx;
  let y = p.baseY + off.dy;
  if (p.role === 'GK') return { x: clamp(x, 1, 18), y: clamp(y, 35, 65) };
  const group = POSITION_GROUP[p.role];
  // Hücum anlayışı bütün hattı ileri/geri iter
  x += 3 * t.mentality;
  // Savunma çizgisi en çok savunmacıları etkiler
  x += group === 'DEF' ? 4.5 * t.defensiveLine : group === 'MID' ? 2 * t.defensiveLine : 0.5 * t.defensiveLine;
  // Oyun genişliği
  y = 50 + (y - 50) * (1 + 0.12 * t.width);

  const ball = state.ball;
  const attacking = ball.side === side;
  // Topun konumu bu takımın çerçevesinde
  const bx = attacking ? ball.x : 100 - ball.x;
  const by = attacking ? ball.y : 100 - ball.y;
  // Top yeni kaybedildiyse (kontra anı) takım hâlâ hücum duruşundadır: geri dönmesi zaman alır
  const recovering = !attacking && state.ball.transition > 0;
  if (attacking || recovering) {
    const lag = recovering ? 0.85 : 1;
    x += lag * (7 + (group === 'DEF' && (p.role === 'LB' || p.role === 'RB') ? 4 + 2 * t.mentality : 0));
  }
  if (!attacking && !recovering) {
    x -= 6;
    // Pres: oyuncular topa doğru yaklaşır
    const pressPull = 0.12 + 0.05 * t.pressing;
    x += (bx - x) * Math.max(0, pressPull);
  }
  // Blok topa doğru kayar
  x += (bx - x) * 0.12;
  y += (by - y) * (attacking ? 0.18 : 0.28);
  // Özel markaj: marke eden oyuncu hedefin yakınında durur
  if (!attacking && t.marking?.markerId === p.id) {
    const opp = state.teams[(1 - side) as Side];
    const target = opp.players.find((q) => q.id === t.marking!.targetId && q.onPitch);
    if (target) {
      const tp = positionOf(state, (1 - side) as Side, target);
      x = 100 - tp.x - 3;
      y = 100 - tp.y;
    }
  }
  return { x: clamp(x, 2, 98), y: clamp(y, 2, 98) };
}

/** Bir takımın oyuncularının, başka bir takımın çerçevesine çevrilmiş konumları */
export function positionsInFrame(state: MatchState, side: Side, frame: Side) {
  return onPitch(state.teams[side]).map((p) => {
    const pos = positionOf(state, side, p);
    return { p, x: frame === side ? pos.x : 100 - pos.x, y: frame === side ? pos.y : 100 - pos.y };
  });
}

/** Gauss etki ağırlığı: oyuncu noktaya yaklaştıkça 1'e, uzaklaştıkça 0'a gider */
export function influence(px: number, py: number, bx: number, by: number, sigma = SIGMA) {
  const d2 = (px - bx) ** 2 + (py - by) ** 2;
  return Math.exp(-d2 / (2 * sigma * sigma));
}

/**
 * Bir noktadaki rakip baskısı: rakiplerin etki ağırlıkları toplamı × pres çarpanı.
 * (x, y) saldıran takımın çerçevesindedir.
 */
export function pressureAt(state: MatchState, attackingSide: Side, x: number, y: number, targetPlayerId?: string) {
  const defSide = (1 - attackingSide) as Side;
  const def = state.teams[defSide];
  let sum = 0;
  for (const { p, x: px, y: py } of positionsInFrame(state, defSide, attackingSide)) {
    if (p.role === 'GK') continue;
    // Savunma becerisi ve kondisyonu yüksek oyuncu daha etkili baskı kurar
    const quality = 0.55 + 0.45 * (eff(p, 'defending') / 80);
    sum += influence(px, py, x, y) * quality;
  }
  let pressure = sum * (1 + 0.15 * def.tactics.pressing);
  if (targetPlayerId && def.tactics.marking?.targetId === targetPlayerId) pressure += 0.5;
  return pressure;
}

/** Noktaya yakın rakipler arasından, yakınlık ve savunma becerisiyle ağırlıklı bir savunmacı seçer */
export function defenderWeights(state: MatchState, attackingSide: Side, x: number, y: number, targetPlayerId?: string) {
  const defSide = (1 - attackingSide) as Side;
  const def = state.teams[defSide];
  return positionsInFrame(state, defSide, attackingSide)
    .filter((d) => d.p.role !== 'GK')
    .map((d) => {
      let w = influence(d.x, d.y, x, y, SIGMA * 1.1) * (0.5 + eff(d.p, 'defending') / 100);
      if (def.tactics.marking?.markerId === d.p.id && def.tactics.marking.targetId === targetPlayerId) w = w * 3 + 0.5;
      return { ...d, w };
    });
}

/** Kaleye uzaklık (metre) ve kalenin görünen açısı (radyan) */
export function shotGeometry(x: number, y: number) {
  const dx = Math.max(0.5, (100 - x) * (PITCH_LEN_M / 100));
  const dy = Math.abs(50 - y) * (PITCH_WID_M / 100);
  const d = Math.hypot(dx, dy);
  const half = 3.66;
  const theta = Math.abs(Math.atan2(2 * half * dx, dx * dx + dy * dy - half * half));
  return { d, theta };
}

/** Pozisyon kalitesi (xG₀): mesafe ve açıdan */
export function baseXg(x: number, y: number) {
  const { d, theta } = shotGeometry(x, y);
  return sigmoid(-1.42 + 1.6 * theta - 0.085 * d);
}

/** En geri savunmacının x konumu (saldıran çerçevesinde) - ara pası ve ofsayt için */
export function lastDefenderX(state: MatchState, attackingSide: Side) {
  const defs = positionsInFrame(state, (1 - attackingSide) as Side, attackingSide).filter((d) => d.p.role !== 'GK');
  return defs.length ? Math.max(...defs.map((d) => d.x)) : 90;
}

/** Görsel ve rapor için takım özellikleri (0-100) */
export function teamRatings(team: EngineTeam) {
  const ps = onPitch(team);
  const avg = (sel: (p: EnginePlayer) => boolean, f: (p: EnginePlayer) => number) => {
    const xs = ps.filter(sel);
    return xs.length ? xs.reduce((s, p) => s + f(p), 0) / xs.length : 0;
  };
  const g = (p: EnginePlayer) => POSITION_GROUP[p.role];
  const t = team.tactics;
  return {
    attack: Math.round(avg((p) => g(p) === 'FWD' || p.role === 'AM', (p) => (eff(p, 'shooting') + eff(p, 'dribbling') + eff(p, 'pace')) / 3) + 2 * t.mentality),
    midfield: Math.round(avg((p) => g(p) === 'MID', (p) => (eff(p, 'passing') * 2 + eff(p, 'dribbling') + eff(p, 'defending')) / 4)),
    defense: Math.round(avg((p) => g(p) === 'DEF', (p) => (eff(p, 'defending') * 2 + eff(p, 'physical') + eff(p, 'pace')) / 4) - 1.5 * t.mentality),
    wings: Math.round(avg((p) => ['LW', 'RW', 'LB', 'RB'].includes(p.role), (p) => (eff(p, 'pace') + eff(p, 'dribbling') + eff(p, 'passing')) / 3) + 2 * t.width),
    passing: Math.round(avg((p) => p.role !== 'GK', (p) => eff(p, 'passing'))),
    pressing: Math.round(avg((p) => p.role !== 'GK', (p) => (eff(p, 'stamina') + eff(p, 'defending')) / 2) + 4 * t.pressing),
    counter: Math.round(avg((p) => g(p) === 'FWD', (p) => eff(p, 'pace')) + (t.counter ? 6 : 0)),
    aerial: Math.round(avg((p) => p.role !== 'GK', (p) => eff(p, 'physical'))),
  };
}
