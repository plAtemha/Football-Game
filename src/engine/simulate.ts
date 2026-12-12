// Olay tabanlı maç motoru.
// Her adımda: top hangi bölgede -> topu kim taşıyor -> hangi eylemi seçiyor (taktiğe ve konuma göre)
// -> hangi rakip müdahale ediyor -> sonuç iki oyuncunun özelliklerinden olasılıkla çıkıyor.
// Şut dört aşamada çözülür: pozisyon kalitesi, blok, isabet, kaleci.
import { POSITION_GROUP, positionFit } from '@/shared/football';
import { say } from './commentary';
import { evaluateDecisions, type DecisionOffer, type DecisionPatch } from './decisions';
import {
  baseXg, clamp, defenderWeights, eff, influence, keeper, lastDefenderX, logit, onPitch, outfield,
  positionOf, pressureAt, sigmoid, positionsInFrame,
} from './model';
import { createRng, type Rng } from './rng';
import type { EnginePlayer, EngineTeam, EventType, MatchEvent, MatchState, Side } from './types';
import type { Tactics } from '@/shared/team';

export const HALF_SECONDS = 2700;

export function createMatch(seed: number, home: EngineTeam, away: EngineTeam): MatchState {
  const rng = createRng(seed ^ 0x9e3779b9);
  const s1 = rng.int(30, 150);
  const s2 = rng.int(60, 240);
  const state: MatchState = {
    seed,
    rngState: rng.state(),
    clock: 0,
    half: 1,
    halfLength: [HALF_SECONDS + s1, 2 * HALF_SECONDS + s1 + s2],
    score: [0, 0],
    teams: [home, away],
    ball: { side: 0, x: 50, y: 50, carrierId: '', transition: 0, lastPasserId: null, keyPasserId: null },
    events: [],
    finished: false,
    pendingDecisions: [null, null],
    decisionCooldowns: {},
    decisionsTaken: [],
  };
  state.ball.carrierId = pickKickoffCarrier(home);
  push(state, { type: 'KICKOFF', side: 0, text: `Maç başladı! ${home.name} ile ${away.name} karşı karşıya.` });
  return state;
}

function pickKickoffCarrier(team: EngineTeam) {
  const mids = outfield(team).filter((p) => ['CM', 'AM', 'DM'].includes(p.role));
  return (mids[0] ?? outfield(team)[0]).id;
}

const minuteOf = (clock: number) => Math.floor(clock / 60) + 1;

function push(state: MatchState, e: Omit<MatchEvent, 'clock' | 'minute'>) {
  state.events.push({ ...e, clock: Math.round(state.clock), minute: minuteOf(state.clock) });
}

const find = (team: EngineTeam, id: string) => team.players.find((p) => p.id === id)!;
const other = (s: Side) => (1 - s) as Side;

function flipBall(state: MatchState, newSide: Side, x: number, y: number, carrier: EnginePlayer, transition = 0) {
  state.ball = {
    side: newSide,
    x: clamp(x, 1, 99),
    y: clamp(y, 2, 98),
    carrierId: carrier.id,
    transition,
    lastPasserId: null,
    keyPasserId: null,
  };
}

/** Kaybeden takımın çerçevesinde (x, y) olan top, kazanan takımın çerçevesine çevrilir */
const mirror = (x: number, y: number) => ({ x: 100 - x, y: 100 - y });

// ---------------- Eylem seçimi ----------------

type Action = 'pass' | 'through' | 'dribble' | 'cross' | 'shot' | 'long';

function chooseAction(state: MatchState, rng: Rng, side: Side, c: EnginePlayer): Action {
  const team = state.teams[side];
  const t = team.tactics;
  const { x, y } = state.ball;
  const P = pressureAt(state, side, x, y, c.id);
  const wing = y < 26 || y > 74;
  const trans = state.ball.transition > 0 ? 1 : 0;
  const space = 100 - lastDefenderX(state, side);
  const w: Record<Action, number> = {
    pass: 5.0 * (t.passing === 'kisa' ? 1.35 : t.passing === 'direkt' ? 0.7 : 1),
    long: x < 55 ? 0.35 + (t.passing === 'direkt' ? 1.0 : 0) + 0.15 * t.tempo : 0,
    dribble: 0.9 * (eff(c, 'dribbling') / 70) ** 2 * (['LW', 'RW', 'AM'].includes(c.role) ? 1.5 : 1) * (1 + 0.25 * trans),
    through: x >= 38 ? 0.38 * (eff(c, 'passing') / 70) * clamp(space / 20, 0.35, 1.8) * (1 + 0.3 * trans + (t.passing === 'direkt' ? 0.45 : 0)) : 0,
    cross: wing && x >= 60 ? 1.3 * (eff(c, 'passing') / 70) * (1 + 0.2 * t.width) * (['LB', 'RB', 'LW', 'RW'].includes(c.role) ? 1.3 : 0.8) : 0,
    shot:
      (x >= 62 ? 1.55 * ((x - 55) / 45) ** 2 * (eff(c, 'shooting') / 65) ** 2 * (1 + 0.2 * t.mentality) * (1 - 0.18 * Math.min(P, 2.5)) : 0) +
      (x >= 48 && x < 62 && eff(c, 'shooting') > 72 ? 0.11 * (eff(c, 'shooting') / 75) ** 3 : 0),
  };
  // Tempo daha çok eylem ve daha az bekleme demektir; seçim ağırlığı etkilenmez ama süre kısalır
  return rng.weighted(Object.keys(w) as Action[], (k) => w[k]);
}

/** Sahadaki oyuncu sayısı farkı (+ = bizim lehimize). Kırmızı kart sonrası sayısal üstünlük/dezavantaj. */
function numbersDiff(state: MatchState, side: Side) {
  return onPitch(state.teams[side]).length - onPitch(state.teams[other(side)]).length;
}

// ---------------- Yardımcılar: oyuncu seçimi ----------------

function pickReceiver(state: MatchState, rng: Rng, side: Side, c: EnginePlayer): EnginePlayer {
  const team = state.teams[side];
  const t = team.tactics;
  const cp = { x: state.ball.x, y: state.ball.y };
  const pref = t.passing === 'kisa' ? 13 : t.passing === 'direkt' ? 27 : 19;
  const fwd = 0.5 + 0.25 * t.mentality + (state.ball.transition > 0 || t.counter ? 0.4 : 0);
  const cands = onPitch(team).filter((p) => p.id !== c.id);
  return rng.weighted(cands, (p) => {
    const pos = positionOf(state, side, p);
    const dist = Math.hypot(pos.x - cp.x, pos.y - cp.y);
    let w = Math.exp(-((dist - pref) ** 2) / (2 * 14 * 14));
    w *= 1 + (fwd * (pos.x - cp.x)) / 30;
    w *= Math.exp(-0.45 * pressureAt(state, side, pos.x, pos.y, p.id));
    if (p.role === 'GK') w *= cp.x < 35 ? 0.35 : 0.02;
    if (state.teams[other(side)].tactics.marking?.targetId === p.id) w *= 0.55;
    return Math.max(0.01, w);
  });
}

function pickDefender(state: MatchState, rng: Rng, side: Side, x: number, y: number, targetId?: string) {
  const ds = defenderWeights(state, side, x, y, targetId);
  return rng.weighted(ds, (d) => d.w + 0.005).p;
}

function addDelta(p: EnginePlayer, v: number) {
  p.stats.ratingDelta += v;
}

// ---------------- Şut zinciri ----------------

interface ShotOpts {
  header?: boolean;
  throughBall?: boolean;
  /** Serbest vuruş veya penaltı gibi duran top */
  setPiece?: 'fk' | 'pen';
}

function resolveShot(state: MatchState, rng: Rng, side: Side, shooter: EnginePlayer, x: number, y: number, opts: ShotOpts = {}): 'goal' | 'saved' | 'blocked' | 'off' {
  const team = state.teams[side];
  const opp = state.teams[other(side)];
  const gk = keeper(opp);
  const dg = shotDistanceLabel(x);

  if (opts.setPiece === 'pen') {
    team.stats.shots++;
    team.stats.shotsOnTarget++;
    shooter.stats.shots++;
    const p = sigmoid(logit(0.76) + (eff(shooter, 'shooting') - 70) / 25 - (eff(gk, 'goalkeeping') - 70) / 30);
    team.stats.xg += 0.76;
    if (rng.chance(p)) {
      score(state, rng, side, shooter, null, 0.76, 'pen');
      return 'goal';
    }
    shooter.stats.shotsOnTarget++;
    gk.stats.saves++;
    addDelta(gk, 0.5);
    addDelta(shooter, -0.5);
    push(state, { type: 'PENALTY_MISS', side, playerId: shooter.id, otherId: gk.id, text: say(rng, 'PENALTY_MISS', shooter.name, gk.name), x, y });
    return 'saved';
  }

  const geo = baseXg(x, y);
  let xg0 = opts.setPiece === 'fk' ? clamp(geo * 0.55, 0.02, 0.12) : opts.header ? geo * 0.72 : geo;
  if (opts.throughBall) xg0 = clamp(geo * 1.25, 0.05, 0.6);
  const P = pressureAt(state, side, x, y, shooter.id) * (opts.throughBall ? 0.3 : opts.setPiece === 'fk' ? 0.4 : 1);
  // Şutçunun çevresindeki rakip sayısı pozisyon kalitesini düşürür
  if (opts.setPiece !== 'fk') xg0 = clamp(xg0 / (1 + 0.3 * Math.max(0, P - 0.5)), 0.01, 0.7);
  const shootSkill = opts.header ? (eff(shooter, 'shooting') * 0.45 + eff(shooter, 'physical') * 0.55) : eff(shooter, 'shooting');
  const lastShooterThreat = { playerId: shooter.id, clock: state.clock };

  team.stats.shots++;
  shooter.stats.shots++;
  team.stats.xg += xg0;
  opp.threatLog.push(lastShooterThreat);

  push(state, {
    type: 'ATTACK',
    side,
    playerId: shooter.id,
    x, y, xg: xg0,
    text: opts.setPiece === 'fk' ? say(rng, 'FREE_KICK', shooter.name) : opts.header ? say(rng, 'HEADER', shooter.name) : x < 72 ? say(rng, 'SHOT_LONG', shooter.name) : say(rng, 'SHOT', shooter.name),
  });
  void dg;

  // 2. aşama: blok
  const pBlock = opts.setPiece === 'fk' ? 0.18 : clamp(0.04 + 0.11 * P, 0, 0.5);
  if (rng.chance(pBlock)) {
    const blocker = pickDefender(state, rng, side, x, y, shooter.id);
    blocker.stats.blocks++;
    addDelta(blocker, 0.1);
    push(state, { type: 'SHOT_BLOCKED', side, playerId: shooter.id, otherId: blocker.id, text: say(rng, 'SHOT_BLOCKED', blocker.name), x, y });
    if (rng.chance(0.45)) corner(state, rng, side);
    else turnoverTo(state, rng, other(side), blocker, 100 - x, 100 - y);
    return 'blocked';
  }

  // 3. aşama: isabet
  const pOn = clamp(sigmoid((shootSkill - 62) / 20 - 0.4 - 0.3 * Math.min(P, 3) - 0.028 * (shotMeters(x, y) - 16)), 0.12, 0.85);
  if (!rng.chance(pOn)) {
    // İsabetsiz şutların küçük bir kısmı direğe/üst direğe çarpar
    if (rng.chance(0.09)) push(state, { type: 'WOODWORK', side, playerId: shooter.id, text: say(rng, 'WOODWORK', shooter.name), x, y });
    else push(state, { type: 'SHOT_OFF', side, playerId: shooter.id, text: say(rng, 'SHOT_OFF', shooter.name), x, y });
    addDelta(shooter, -0.1);
    if (rng.chance(0.2)) corner(state, rng, side);
    else turnoverTo(state, rng, other(side), gk, 4, 50);
    return 'off';
  }
  team.stats.shotsOnTarget++;
  shooter.stats.shotsOnTarget++;
  addDelta(shooter, 0.07);

  // 4. aşama: kaleci
  const pGoal = clamp(sigmoid(logit(clamp(xg0 * 2.35 + 0.05, 0.05, 0.9)) + (shootSkill - 65) / 22 - (eff(gk, 'goalkeeping') - 65) / 18), 0.03, 0.93);
  if (rng.chance(pGoal)) {
    const kind: GoalKind = opts.setPiece === 'fk' ? 'fk' : opts.header ? 'header' : opts.throughBall ? 'through' : x < 72 ? 'long' : state.ball.transition > 0 ? 'counter' : 'normal';
    score(state, rng, side, shooter, opts.setPiece === 'fk' ? null : (state.ball.lastPasserId ?? null), xg0, kind);
    return 'goal';
  }
  gk.stats.saves++;
  addDelta(gk, 0.28);
  push(state, { type: 'SAVE', side, playerId: shooter.id, otherId: gk.id, text: say(rng, 'SAVE', gk.name, shooter.name), x, y });
  if (rng.chance(0.4)) corner(state, rng, side);
  else {
    // Kaleci topu kontrol etti: top kalecide
    flipBall(state, other(side), 6, 50, gk);
  }
  return 'saved';
}

const shotMeters = (x: number, y: number) => Math.hypot((100 - x) * 1.05, Math.abs(50 - y) * 0.68);
const shotDistanceLabel = (x: number) => (x < 72 ? 'uzak' : 'yakın');

export type GoalKind = 'pen' | 'fk' | 'header' | 'through' | 'long' | 'counter' | 'normal';

const GOAL_KIND_TR: Record<GoalKind, string> = {
  pen: 'Penaltı golü',
  fk: 'Serbest vuruştan gol',
  header: 'Kafa golü',
  through: 'Ara pasıyla gelen gol',
  long: 'Uzak mesafeden gol',
  counter: 'Kontra atak golü',
  normal: 'Ceza sahasından gol',
};

/** Skor durumuna göre golün anlamı: öne geçti, eşitledi, farkı açtı... */
function goalContext(state: MatchState, side: Side): string {
  const team = state.teams[side].name;
  const us = state.score[side];
  const them = state.score[other(side)];
  if (us === them) return `${team} skoru eşitledi!`;
  if (us === them + 1) return us === 1 && them === 0 ? `${team} öne geçti!` : `${team} yeniden öne geçti!`;
  if (us > them) return `${team} farkı ${us - them}'ye çıkardı!`;
  return `${team} farkı ${them - us}'e indirdi.`;
}

function score(state: MatchState, rng: Rng, side: Side, shooter: EnginePlayer, assisterId: string | null, xg: number, kind: GoalKind = 'normal') {
  const team = state.teams[side];
  const opp = state.teams[other(side)];
  state.score[side]++;
  shooter.stats.goals++;
  addDelta(shooter, 1.1);
  const assister = assisterId && assisterId !== shooter.id ? team.players.find((p) => p.id === assisterId) : null;
  if (assister) {
    assister.stats.assists++;
    addDelta(assister, 0.6);
  }
  const gk = keeper(opp);
  gk.stats.goalsConceded++;
  addDelta(gk, -0.3);
  for (const d of outfield(opp)) {
    d.stats.goalsConceded++;
    if (POSITION_GROUP[d.role] === 'DEF') addDelta(d, -0.2);
  }
  for (const p of onPitch(team)) p.stats.goalsConceded += 0;
  push(state, {
    type: 'GOAL',
    side,
    playerId: shooter.id,
    otherId: assister?.id,
    xg,
    x: 100,
    y: 50,
    text: `${say(rng, 'GOAL', shooter.name)} ${GOAL_KIND_TR[kind]}.${assister ? ` Asist: ${assister.name}.` : ''} ${goalContext(state, side)} (${state.score[0]}-${state.score[1]})`,
  });
  // Santradan rakip başlar
  const kicker = outfield(opp).find((p) => ['CM', 'AM', 'DM'].includes(p.role)) ?? outfield(opp)[0];
  flipBall(state, other(side), 50, 50, kicker);
}

function turnoverTo(state: MatchState, rng: Rng, newSide: Side, by: EnginePlayer, x: number, y: number, transition?: number) {
  void rng;
  const newTeam = state.teams[newSide];
  const carrier = by.role === 'GK' && by.id && newTeam.players.includes(by) ? by : by;
  flipBall(state, newSide, x, y, carrier, transition ?? (x > 40 ? 1 : 0));
}

function corner(state: MatchState, rng: Rng, side: Side) {
  const team = state.teams[side];
  team.stats.corners++;
  const taker = find(team, team.cornerId).onPitch ? find(team, team.cornerId) : outfield(team)[0];
  push(state, { type: 'CORNER', side, playerId: taker.id, text: say(rng, 'CORNER', taker.name), x: 100, y: rng.chance(0.5) ? 0 : 100 });
  resolveAerialDelivery(state, rng, side, taker, true);
}

// ---------------- Orta ve hava topu ----------------

function resolveAerialDelivery(state: MatchState, rng: Rng, side: Side, crosser: EnginePlayer, set: boolean) {
  const team = state.teams[side];
  const opp = state.teams[other(side)];
  const y = state.ball.y;
  const P = pressureAt(state, side, 88, y);
  const acc = sigmoid((eff(crosser, 'passing') - 60) / 14 + (set ? 0.55 : 0.1) - 0.25 * P);
  crosser.stats.passes++;
  team.stats.passes++;
  if (!rng.chance(acc)) {
    const d = pickDefender(state, rng, side, 88, 50);
    d.stats.clearances++;
    addDelta(d, 0.04);
    addDelta(crosser, -0.05);
    push(state, { type: 'CLEARANCE', side: other(side), playerId: d.id, text: say(rng, 'CLEARANCE', d.name), x: 88, y: 50 });
    if (!set && rng.chance(0.25)) return corner(state, rng, side);
    turnoverTo(state, rng, other(side), d, 18, 50 + rng.int(-25, 25), 0);
    return;
  }
  crosser.stats.passesCompleted++;
  team.stats.passesCompleted++;
  // Kutudaki hava topu düellosu
  const attackers = positionsInFrame(state, side, side).filter((a) => a.p.role !== 'GK' && a.p.id !== crosser.id);
  const aw = attackers.map((a) => ({ ...a, w: influence(a.x, a.y, 90, 50, 14) * (0.4 + (eff(a.p, 'physical') + eff(a.p, 'shooting') * 0.5) / 110) * (opp.tactics.marking?.targetId === a.p.id ? 0.55 : 1) + 0.01 }));
  const att = rng.weighted(aw, (a) => a.w).p;
  const dws = defenderWeights(state, side, 90, 50, att.id).map((d) => ({ ...d, w: d.w * (0.4 + eff(d.p, 'physical') / 100) }));
  const dfn = rng.weighted(dws, (d) => d.w).p;
  const pAtt = sigmoid((eff(att, 'physical') * 0.7 + eff(att, 'shooting') * 0.3 - eff(dfn, 'physical') * 0.7 - eff(dfn, 'defending') * 0.3) / 14 - 0.2 + 0.08 * (opp.tactics.defensiveLine === -2 ? 1 : 0));
  state.ball.lastPasserId = crosser.id;
  if (rng.chance(pAtt)) {
    att.stats.aerialsWon++;
    addDelta(att, 0.04);
    crosser.stats.keyPasses++;
    addDelta(crosser, 0.12);
    if (y < 50) team.stats.crossesLeft++;
    else team.stats.crossesRight++;
    resolveShot(state, rng, side, att, 90 + rng.int(-3, 3), 50 + rng.int(-10, 10), { header: true });
  } else {
    dfn.stats.aerialsWon++;
    dfn.stats.clearances++;
    addDelta(dfn, 0.06);
    push(state, { type: 'CLEARANCE', side: other(side), playerId: dfn.id, text: say(rng, 'CLEARANCE', dfn.name), x: 90, y: 50 });
    turnoverTo(state, rng, other(side), dfn, 20, 50 + rng.int(-30, 30), 0);
  }
}

// ---------------- Faul ve kartlar ----------------

/** Faul başına sakatlık olasılığı (ortalama maçta ~0.3 sakatlık) */
export const INJURY_ON_FOUL = 0.03;

/**
 * Oyuncu sakatlanır. Değişiklik hakkı ve uygun yedek varsa sağlık ekibinin isteğiyle otomatik değişiklik yapılır;
 * yoksa oyuncu sahada kalır ama verimi çok düşer.
 */
export function injure(state: MatchState, side: Side, p: EnginePlayer) {
  const team = state.teams[side];
  p.injured = true;
  const bench = team.players.filter((b) => !b.onPitch && !b.sentOff && b.enteredAt === null && (p.role === 'GK' ? b.position === 'GK' : b.position !== 'GK'));
  const best = bench.sort((a, b) => positionFit(b.position, p.role) * b.attrs.stamina - positionFit(a.position, p.role) * a.attrs.stamina)[0];
  if (team.subsLeft > 0 && best) {
    push(state, { type: 'INJURY', side, playerId: p.id, text: `${p.name} sakatlandı ve devam edemiyor. Sağlık ekibi oyuncunun çıkmasını istedi.` });
    makeSub(state, side, p.id, best.id);
  } else {
    p.condition = Math.min(p.condition, 0.3);
    push(state, { type: 'INJURY', side, playerId: p.id, text: `${p.name} sakatlandı! Değişiklik yapılamadığı için sahada topallayarak devam ediyor.` });
  }
}

function foul(state: MatchState, rng: Rng, fouledSide: Side, offender: EnginePlayer, victim: EnginePlayer, x: number, y: number) {
  const fTeam = state.teams[other(fouledSide)];
  const vTeam = state.teams[fouledSide];
  fTeam.stats.fouls++;
  offender.stats.fouls++;
  addDelta(offender, -0.05);
  push(state, { type: 'FOUL', side: other(fouledSide), playerId: offender.id, otherId: victim.id, text: say(rng, 'FOUL', offender.name, victim.name), x, y });
  const hard = fTeam.tactics.defensiveStyle === 'sert' ? 1 : 0;
  // Sert fauller sakatlığa yol açabilir; yorgun oyuncu daha kolay sakatlanır
  if (victim.role !== 'GK' && rng.chance(INJURY_ON_FOUL * (1 + 0.6 * hard) * (1.6 - 0.6 * victim.condition))) injure(state, fouledSide, victim);
  if (!victim.onPitch) victim = outfield(vTeam).find((p) => p.id === vTeam.penaltyId) ?? outfield(vTeam)[0];
  const inBox = x >= 84 && y > 22 && y < 78;
  const pRed = 0.003 + 0.004 * hard + (inBox ? 0.004 : 0);
  const pYellow = 0.13 + 0.1 * hard + (inBox ? 0.1 : 0);
  if (rng.chance(pRed)) sendOff(state, rng, other(fouledSide), offender, false);
  else if (rng.chance(offender.stats.yellow >= 1 ? pYellow * 0.5 : pYellow)) {
    if (offender.stats.yellow >= 1) sendOff(state, rng, other(fouledSide), offender, true);
    else {
      offender.stats.yellow++;
      fTeam.stats.yellow++;
      addDelta(offender, -0.3);
      push(state, { type: 'YELLOW', side: other(fouledSide), playerId: offender.id, text: say(rng, 'YELLOW', offender.name) });
    }
  }
  if (inBox) {
    const taker = find(vTeam, vTeam.penaltyId).onPitch ? find(vTeam, vTeam.penaltyId) : victim;
    push(state, { type: 'PENALTY', side: fouledSide, playerId: taker.id, text: say(rng, 'PENALTY', taker.name) });
    const gkStatsBefore = state.score[fouledSide];
    const r = resolveShot(state, rng, fouledSide, taker, 88, 50, { setPiece: 'pen' });
    if (r !== 'goal' && state.score[fouledSide] === gkStatsBefore) flipBall(state, other(fouledSide), 6, 50, keeper(fTeam));
    return;
  }
  const fk = find(vTeam, vTeam.freeKickId).onPitch ? find(vTeam, vTeam.freeKickId) : victim;
  if (x >= 70) {
    push(state, { type: 'FREE_KICK', side: fouledSide, playerId: fk.id, text: say(rng, 'FREE_KICK', fk.name), x, y });
    const r = resolveShot(state, rng, fouledSide, fk, x, y, { setPiece: 'fk' });
    void r;
    return;
  }
  flipBall(state, fouledSide, x, y, victim.role === 'GK' ? outfield(vTeam)[0] : victim, 0);
}

function sendOff(state: MatchState, rng: Rng, side: Side, p: EnginePlayer, second: boolean) {
  const team = state.teams[side];
  p.onPitch = false;
  p.sentOff = true;
  p.leftAt = state.clock;
  p.stats.red++;
  team.stats.red++;
  addDelta(p, -1.5);
  push(state, { type: 'RED', side, playerId: p.id, text: say(rng, second ? 'SECOND_YELLOW' : 'RED', p.name) });
  // Kaleci atılırsa yedek kaleci girer (en az etkili saha oyuncusu çıkar)
  if (p.role === 'GK') {
    const bench = team.players.find((b) => !b.onPitch && !b.sentOff && b.enteredAt === null && b.position === 'GK');
    if (bench) {
      const victim = outfield(team).sort((a, b) => a.attrs.shooting + a.attrs.dribbling - (b.attrs.shooting + b.attrs.dribbling))[0];
      victim.onPitch = false;
      victim.leftAt = state.clock;
      bench.onPitch = true;
      bench.enteredAt = state.clock;
      bench.role = 'GK';
      bench.baseX = p.baseX;
      bench.baseY = p.baseY;
      push(state, { type: 'SUB', side, playerId: bench.id, otherId: victim.id, text: `${team.name}: ${victim.name} çıktı, yedek kaleci ${bench.name} girdi.` });
    } else {
      const fill = outfield(team).sort((a, b) => b.attrs.physical - a.attrs.physical)[0];
      if (fill) fill.role = 'GK';
    }
  }
}

// ---------------- Eylemlerin çözümü ----------------

function doPass(state: MatchState, rng: Rng, side: Side, c: EnginePlayer, kind: 'short' | 'long') {
  const team = state.teams[side];
  const t = team.tactics;
  const recv = pickReceiver(state, rng, side, c);
  const rp = positionOf(state, side, recv);
  const dist = Math.hypot(rp.x - state.ball.x, rp.y - state.ball.y);
  const Pc = pressureAt(state, side, state.ball.x, state.ball.y, c.id);
  const Pr = pressureAt(state, side, rp.x, rp.y, recv.id);
  const style = t.passing === 'kisa' ? 0.3 : t.passing === 'direkt' ? -0.3 : 0;
  const z = 2.7 + 0.3 * numbersDiff(state, side) + (eff(c, 'passing') - 66) / 12 - 0.3 * Pc - 0.38 * Pr - 0.03 * (dist - 16) + style - 0.08 * t.tempo - (kind === 'long' ? 0.5 : 0);
  c.stats.passes++;
  team.stats.passes++;
  const ok = rng.chance(sigmoid(z));
  if (ok) {
    c.stats.passesCompleted++;
    team.stats.passesCompleted++;
    addDelta(c, 0.004);
    const forward = rp.x - state.ball.x;
    if (forward > 16 && rp.x > 62) {
      c.stats.keyPasses++;
      state.ball.keyPasserId = c.id;
    }
    state.ball.lastPasserId = c.id;
    state.ball.x = clamp(rp.x, 2, 98);
    state.ball.y = clamp(rp.y, 3, 97);
    state.ball.carrierId = recv.id;
    state.ball.transition = Math.max(0, state.ball.transition - 1);
    return;
  }
  addDelta(c, -0.03);
  const mx = (state.ball.x + rp.x) / 2;
  const my = (state.ball.y + rp.y) / 2;
  const d = pickDefender(state, rng, side, mx, my, recv.id);
  d.stats.interceptions++;
  addDelta(d, 0.05);
  const dTeam = state.teams[other(side)];
  dTeam.stats.tackles++;
  if (state.ball.x < 50 && dTeam.tactics.pressing >= 1) dTeam.stats.pressWins++;
  push(state, {
    type: state.ball.x < 50 && dTeam.tactics.pressing >= 1 ? 'INTERCEPTION' : 'INTERCEPTION',
    side: other(side),
    playerId: d.id,
    text: state.ball.x < 50 && dTeam.tactics.pressing >= 1 && rng.chance(0.5) ? say(rng, 'PRESS_WIN', d.name, c.name) : say(rng, 'INTERCEPTION', d.name),
    x: mx,
    y: my,
  });
  const m = mirror(mx, my);
  turnoverTo(state, rng, other(side), d, m.x, m.y);
}

function doDribble(state: MatchState, rng: Rng, side: Side, c: EnginePlayer) {
  const { x, y } = state.ball;
  const d = pickDefender(state, rng, side, x + 4, y, c.id);
  const dTeam = state.teams[other(side)];
  const P = pressureAt(state, side, x, y, c.id);
  const z = ((eff(c, 'dribbling') + 0.5 * eff(c, 'pace')) - (eff(d, 'defending') + 0.4 * eff(d, 'physical'))) / 18 + 0.35 + 0.22 * numbersDiff(state, side) - 0.3 * Math.max(0, P - 0.8);
  c.stats.dribbles++;
  if (rng.chance(sigmoid(z))) {
    c.stats.dribblesWon++;
    addDelta(c, 0.1);
    addDelta(d, -0.04);
    push(state, { type: 'DRIBBLE', side, playerId: c.id, otherId: d.id, text: say(rng, 'DRIBBLE', c.name, d.name), x, y });
    state.ball.x = clamp(x + 6 + eff(c, 'pace') / 18 + rng.int(0, 4), 2, 97);
    state.ball.y = clamp(y + rng.int(-6, 6), 3, 97);
    state.ball.transition = Math.max(state.ball.transition, 0);
    return;
  }
  addDelta(c, -0.05);
  const pFoul = 0.17 + 0.07 * (dTeam.tactics.defensiveStyle === 'sert' ? 1 : 0);
  if (rng.chance(pFoul)) return foul(state, rng, side, d, c, x + 2, y);
  d.stats.tackles++;
  dTeam.stats.tackles++;
  addDelta(d, 0.07);
  push(state, { type: 'TACKLE', side: other(side), playerId: d.id, otherId: c.id, text: say(rng, 'TACKLE', d.name, c.name), x, y });
  const m = mirror(x + 2, y);
  turnoverTo(state, rng, other(side), d, m.x, m.y);
}

function doThrough(state: MatchState, rng: Rng, side: Side, c: EnginePlayer) {
  const team = state.teams[side];
  const opp = state.teams[other(side)];
  const fwd = onPitch(team).filter((p) => p.id !== c.id && ['ST', 'LW', 'RW', 'AM'].includes(p.role));
  if (!fwd.length) return doPass(state, rng, side, c, 'short');
  const target = rng.weighted(fwd, (p) => eff(p, 'pace') * (0.5 + eff(p, 'shooting') / 100) * (opp.tactics.marking?.targetId === p.id ? 0.55 : 1));
  const space = 100 - lastDefenderX(state, side);
  // Ofsayt: yüksek savunma çizgisi daha çok tuzak kurar
  const pOff = clamp(0.04 + 0.05 * opp.tactics.defensiveLine + 0.0012 * (60 - space), 0.015, 0.35);
  c.stats.passes++;
  team.stats.passes++;
  if (rng.chance(pOff)) {
    opp.stats.offsides += 0;
    team.stats.offsides++;
    push(state, { type: 'OFFSIDE', side, playerId: target.id, text: say(rng, 'OFFSIDE', target.name), x: 90, y: state.ball.y });
    const back = outfield(opp).find((p) => POSITION_GROUP[p.role] === 'DEF') ?? outfield(opp)[0];
    flipBall(state, other(side), 30, 50, back, 0);
    return;
  }
  const Pc = pressureAt(state, side, state.ball.x, state.ball.y, c.id);
  const z = (eff(c, 'passing') - 64) / 12 + clamp(space / 22, 0.1, 1.2) - 0.3 * Pc - 0.45 - 0.1 * opp.tactics.pressing;
  if (!rng.chance(sigmoid(z))) {
    const d = pickDefender(state, rng, side, state.ball.x + 18, state.ball.y);
    d.stats.interceptions++;
    addDelta(d, 0.07);
    addDelta(c, -0.04);
    opp.stats.tackles++;
    push(state, { type: 'INTERCEPTION', side: other(side), playerId: d.id, text: say(rng, 'INTERCEPTION', d.name) });
    const m = mirror(state.ball.x + 18, state.ball.y);
    turnoverTo(state, rng, other(side), d, m.x, m.y);
    return;
  }
  c.stats.passesCompleted++;
  team.stats.passesCompleted++;
  c.stats.keyPasses++;
  addDelta(c, 0.12);
  push(state, { type: 'THROUGH_BALL', side, playerId: c.id, otherId: target.id, text: say(rng, 'THROUGH_BALL', c.name, target.name), x: 85, y: state.ball.y });
  // Bire bir koşu: koşucunun şeridinde savunmacı var mı, yetişebilir mi?
  const lane = clamp(50 + (positionOf(state, side, target).y - 50) * 0.8, 12, 88);
  const chaser = pickDefender(state, rng, side, 85, lane, target.id);
  const cover = positionsInFrame(state, other(side), side)
    .filter((d) => d.p.role !== 'GK')
    .reduce((sum, d) => sum + influence(d.x, d.y, 85, lane, 14), 0);
  const pCaught =
    sigmoid((eff(chaser, 'pace') - eff(target, 'pace')) / 11 - 0.35 + 0.1 * (opp.tactics.defensiveLine < 0 ? 1 : 0)) *
    clamp(cover / 0.9, 0.3, 1.15);
  if (rng.chance(pCaught)) {
    chaser.stats.tackles++;
    addDelta(chaser, 0.1);
    push(state, { type: 'TACKLE', side: other(side), playerId: chaser.id, otherId: target.id, text: say(rng, 'TACKLE', chaser.name, target.name) });
    const m = mirror(82, 50);
    turnoverTo(state, rng, other(side), chaser, m.x, m.y, 0);
    return;
  }
  state.ball.lastPasserId = c.id;
  resolveShot(state, rng, side, target, 87 + rng.int(0, 4), clamp(lane + rng.int(-8, 8), 10, 90), { throughBall: true });
}

function doCross(state: MatchState, rng: Rng, side: Side, c: EnginePlayer) {
  push(state, { type: 'CROSS', side, playerId: c.id, text: say(rng, 'CROSS', c.name, undefined, state.ball.y < 50 ? 'Sol' : 'Sağ'), x: state.ball.x, y: state.ball.y });
  resolveAerialDelivery(state, rng, side, c, false);
}

function doShot(state: MatchState, rng: Rng, side: Side, c: EnginePlayer) {
  resolveShot(state, rng, side, c, state.ball.x, state.ball.y);
}

// ---------------- Adım ----------------

const FIRST_HALF_END = (s: MatchState) => s.halfLength[0];

/** Her adım bir "eylem": ortalama 7-9 saniye. Tempo yüksekse eylemler daha sık gelir. */
export function stepMatch(state: MatchState): void {
  if (state.finished) return;
  const rng = createRng(state.rngState);
  const side = state.ball.side;
  const team = state.teams[side];
  let carrier = team.players.find((p) => p.id === state.ball.carrierId);
  if (!carrier || !carrier.onPitch) {
    carrier = outfield(team)[0] ?? onPitch(team)[0];
    state.ball.carrierId = carrier.id;
  }

  const dt = clamp(rng.normal(9.5 - 1.1 * team.tactics.tempo, 2), 4, 16);
  advance(state, side, dt);

  const phaseEnd = state.half === 1 ? FIRST_HALF_END(state) : state.halfLength[1];
  if (state.clock >= phaseEnd) {
    if (state.half === 1) {
      push(state, { type: 'HALFTIME', side: null, text: `Devre arası. Skor ${state.score[0]}-${state.score[1]}.` });
      state.half = 2;
      state.clock = HALF_SECONDS + (state.halfLength[0] - HALF_SECONDS);
      const kick = state.teams[1];
      flipBall(state, 1, 50, 50, outfield(kick).find((p) => ['CM', 'AM', 'DM'].includes(p.role)) ?? outfield(kick)[0]);
      // Dinlenme: kondisyon kısmen toparlanır
      for (const t of state.teams) for (const p of t.players) p.condition = Math.min(1, p.condition + 0.08);
    } else {
      state.finished = true;
      for (const t of state.teams) for (const p of onPitch(t)) {
        p.leftAt = state.clock;
      }
      push(state, { type: 'FULLTIME', side: null, text: `Maç bitti! ${state.teams[0].name} ${state.score[0]}-${state.score[1]} ${state.teams[1].name}.` });
    }
    state.rngState = rng.state();
    return;
  }

  // Top taşıyıcıya yapılan olağan fauller (müdahale sırasında)
  const opponent = state.teams[other(side)];
  const pFoul = 0.03 * (opponent.tactics.defensiveStyle === 'sert' ? 1.5 : 1) * (1 + 0.12 * opponent.tactics.pressing);
  if (rng.chance(pFoul)) {
    const d = pickDefender(state, rng, side, state.ball.x, state.ball.y, carrier.id);
    foul(state, rng, side, d, carrier, state.ball.x, state.ball.y);
    state.rngState = rng.state();
    evaluateDecisions(state);
    return;
  }
  const sideBefore = state.ball.side;
  const action = chooseAction(state, rng, side, carrier);
  if (state.ball.transition > 0 && state.events.at(-1)?.type !== 'COUNTER' && rng.chance(0.55) && state.ball.x < 70) {
    push(state, { type: 'COUNTER', side, playerId: carrier.id, text: say(rng, 'COUNTER', carrier.name), x: state.ball.x, y: state.ball.y });
  } else if (state.ball.x > 58 && state.ball.x < 70 && rng.chance(0.12)) {
    push(state, { type: 'ATTACK', side, playerId: carrier.id, text: say(rng, 'ATTACK', carrier.name), x: state.ball.x, y: state.ball.y });
  } else if (state.ball.x < 35 && rng.chance(0.05)) {
    push(state, { type: 'BUILDUP', side, playerId: carrier.id, text: say(rng, 'BUILDUP', carrier.name), x: state.ball.x, y: state.ball.y });
  }
  switch (action) {
    case 'pass': doPass(state, rng, side, carrier, 'short'); break;
    case 'long': doPass(state, rng, side, carrier, 'long'); break;
    case 'dribble': doDribble(state, rng, side, carrier); break;
    case 'through': doThrough(state, rng, side, carrier); break;
    case 'cross': doCross(state, rng, side, carrier); break;
    case 'shot': doShot(state, rng, side, carrier); break;
  }
  void sideBefore;
  evaluateDecisions(state);
  state.rngState = rng.state();
}

/** Zamanı ilerletir: top süresi, kondisyon, oynanan dakika */
function advance(state: MatchState, possessionSide: Side, dt: number) {
  state.clock += dt;
  state.teams[possessionSide].stats.possessionSeconds += dt;
  for (const t of state.teams) {
    const tc = t.tactics;
    for (const p of onPitch(t)) {
      const rate = 0.0075 * (1 + 0.5 * tc.pressing + 0.3 * tc.tempo) * (1.45 - p.attrs.stamina / 100);
      p.condition = clamp(p.condition - (rate * dt) / 60, 0.2, 1);
      p.stats.minutes += dt / 60;
    }
  }
}

export function simulateToEnd(state: MatchState, onStep?: (s: MatchState) => void): MatchState {
  let guard = 0;
  while (!state.finished && guard++ < 5000) {
    stepMatch(state);
    onStep?.(state);
  }
  return state;
}

// ---------------- Teknik direktör müdahaleleri ----------------

export class MatchRuleError extends Error {}

export function setTactics(state: MatchState, side: Side, tactics: Tactics) {
  const team = state.teams[side];
  const ids = new Set(onPitch(team).map((p) => p.id));
  team.tactics = {
    ...tactics,
    marking: tactics.marking && ids.has(tactics.marking.markerId) && state.teams[other(side)].players.some((p) => p.id === tactics.marking!.targetId) ? tactics.marking : null,
  };
  push(state, { type: 'TACTIC', side, text: `${team.name} taktik değişikliği yaptı.` });
}

export function setOffsets(state: MatchState, side: Side, offsets: Record<string, { dx: number; dy: number }>) {
  const team = state.teams[side];
  const ids = new Set(onPitch(team).map((p) => p.id));
  const clean: Record<string, { dx: number; dy: number }> = {};
  for (const [id, o] of Object.entries(offsets)) if (ids.has(id)) clean[id] = { dx: clamp(o.dx, -25, 25), dy: clamp(o.dy, -25, 25) };
  team.offsets = clean;
  push(state, { type: 'TACTIC', side, text: `${team.name} oyuncu konumlarını değiştirdi.` });
}

export function makeSub(state: MatchState, side: Side, outId: string, inId: string) {
  const team = state.teams[side];
  if (state.finished) throw new MatchRuleError('Maç bitti');
  if (team.subsLeft <= 0) throw new MatchRuleError('Değişiklik hakkın kalmadı');
  const out = team.players.find((p) => p.id === outId && p.onPitch);
  const inn = team.players.find((p) => p.id === inId && !p.onPitch && !p.sentOff && p.enteredAt === null);
  if (!out) throw new MatchRuleError('Çıkacak oyuncu sahada değil');
  if (!inn) throw new MatchRuleError('Girecek oyuncu yedekte değil veya zaten oynadı');
  if (out.role === 'GK' && inn.position !== 'GK') throw new MatchRuleError('Kalecinin yerine kaleci girmeli');
  out.onPitch = false;
  out.leftAt = state.clock;
  inn.onPitch = true;
  inn.enteredAt = state.clock;
  inn.role = out.role;
  inn.baseX = out.baseX;
  inn.baseY = out.baseY;
  inn.condition = 1;
  team.subsLeft--;
  for (const k of ['captainId', 'penaltyId', 'freeKickId', 'cornerId'] as const) {
    if (team[k] === out.id) team[k] = inn.id;
  }
  if (team.tactics.marking?.markerId === out.id) team.tactics = { ...team.tactics, marking: null };
  if (state.ball.side === side && state.ball.carrierId === out.id) state.ball.carrierId = inn.id;
  push(state, { type: 'SUB', side, playerId: inn.id, otherId: out.id, text: `${team.name}: ${out.name} çıktı, ${inn.name} girdi.` });
}

/** Kritik karar seçeneğini uygular. Seçenek yalnızca taktik ayarlarını ve konumları değiştirir. */
export function applyDecision(state: MatchState, side: Side, decisionId: string, optionId: string) {
  const offer = state.pendingDecisions[side];
  if (!offer || offer.id !== decisionId) throw new MatchRuleError('Bu karar artık geçerli değil');
  const opt = offer.options.find((o) => o.id === optionId);
  if (!opt) throw new MatchRuleError('Geçersiz seçenek');
  const team = state.teams[side];
  const patch: DecisionPatch = opt.patch;
  if (patch.sub) makeSub(state, side, patch.sub.outId, patch.sub.inId);
  if (patch.tactics) team.tactics = { ...team.tactics, ...patch.tactics };
  const offsets = { ...team.offsets };
  for (const sh of patch.shiftRoles ?? []) {
    for (const p of onPitch(team)) {
      if (sh.roles.includes(p.role)) {
        const o = offsets[p.id] ?? { dx: 0, dy: 0 };
        offsets[p.id] = { dx: clamp(o.dx + (sh.dx ?? 0), -25, 25), dy: clamp(o.dy + (sh.dy ?? 0), -25, 25) };
      }
    }
  }
  if (patch.compactCenterBacks) {
    for (const p of onPitch(team)) {
      if (p.role === 'CB') {
        const o = offsets[p.id] ?? { dx: 0, dy: 0 };
        offsets[p.id] = { dx: o.dx, dy: clamp(o.dy + (50 - p.baseY) * 0.6, -25, 25) };
      }
    }
  }
  team.offsets = offsets;
  state.pendingDecisions[side] = null;
  state.decisionsTaken.push({ side, kind: offer.kind, option: optionId, clock: state.clock });
  push(state, { type: 'DECISION', side, text: `${team.name} teknik direktörü karar verdi: ${opt.label}.` });
}

export type { DecisionOffer };
export type { EventType };
