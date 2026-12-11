// Sezon özeti: tüm maç raporlarından gerçek istatistikler ve ödüller.
// Ödüller rastgele değil, oynanmış maçlardaki katkılardan hesaplanır.
import type { Position } from '@/shared/football';
import type { Fixture, StandingRow } from '@/shared/types';
import type { StoredReport } from '@/shared/live';

export interface SeasonPlayerStat {
  playerId: string;
  name: string;
  memberId: string;
  position: Position;
  matches: number;
  minutes: number;
  goals: number;
  assists: number;
  avgRating: number;
  motm: number;
  saves: number;
  tackles: number;
  interceptions: number;
  yellow: number;
  red: number;
  cleanSheets: number;
}

export interface SeasonTeamStat {
  memberId: string;
  played: number;
  goalsFor: number;
  goalsAgainst: number;
  shots: number;
  shotsOnTarget: number;
  xg: number;
  possession: number;
  passAccuracy: number;
  fouls: number;
  yellow: number;
  red: number;
  corners: number;
  cleanSheets: number;
}

export interface Award {
  id: string;
  title: string;
  /** Kazanan oyuncu (varsa) */
  playerId?: string;
  playerName?: string;
  memberId: string;
  /** Kazananın sebebi, örn. "14 gol" */
  detail: string;
}

export interface SeasonSummary {
  champion: string | null;
  podium: string[];
  awards: Award[];
  players: SeasonPlayerStat[];
  teams: SeasonTeamStat[];
  totalGoals: number;
  matches: number;
  biggestWin: { fixtureId: string; homeId: string; awayId: string; homeGoals: number; awayGoals: number } | null;
}

export interface SeasonInput {
  fixtures: Fixture[];
  reports: Record<string, StoredReport>;
  standings: StandingRow[];
  /** Futbolcu -> ortalama güç (teknik direktör ödülü için takımın beklenen puanı) */
  teamStrength: Record<string, number>;
}

const DEF: Position[] = ['CB', 'LB', 'RB'];
const MID: Position[] = ['DM', 'CM', 'AM'];
const r1 = (v: number) => Math.round(v * 10) / 10;
const r2 = (v: number) => Math.round(v * 100) / 100;

export function buildSeasonSummary(input: SeasonInput): SeasonSummary {
  const { fixtures, reports, standings, teamStrength } = input;
  const played = fixtures.filter((f) => f.status === 'PLAYED');
  const players = new Map<string, SeasonPlayerStat & { ratingSum: number; posCount: Map<Position, number> }>();
  const teams = new Map<string, SeasonTeamStat & { possSum: number; passSum: number }>();
  const teamOf = (id: string) => {
    let t = teams.get(id);
    if (!t) {
      t = {
        memberId: id, played: 0, goalsFor: 0, goalsAgainst: 0, shots: 0, shotsOnTarget: 0, xg: 0,
        possession: 0, passAccuracy: 0, fouls: 0, yellow: 0, red: 0, corners: 0, cleanSheets: 0, possSum: 0, passSum: 0,
      };
      teams.set(id, t);
    }
    return t;
  };

  let totalGoals = 0;
  let biggest: SeasonSummary['biggestWin'] = null;
  for (const f of played) {
    const hg = f.homeGoals ?? 0;
    const ag = f.awayGoals ?? 0;
    totalGoals += hg + ag;
    if (!biggest || Math.abs(hg - ag) > Math.abs(biggest.homeGoals - biggest.awayGoals) || (Math.abs(hg - ag) === Math.abs(biggest.homeGoals - biggest.awayGoals) && hg + ag > biggest.homeGoals + biggest.awayGoals)) {
      biggest = { fixtureId: f.id, homeId: f.homeId, awayId: f.awayId, homeGoals: hg, awayGoals: ag };
    }
    const sr = reports[f.id];
    if (!sr) continue;
    const rep = sr.report;
    const ids: [string, string] = [f.homeId, f.awayId];
    for (const side of [0, 1] as const) {
      const t = teamOf(ids[side]);
      t.played++;
      t.goalsFor += side === 0 ? hg : ag;
      t.goalsAgainst += side === 0 ? ag : hg;
      if ((side === 0 ? ag : hg) === 0) t.cleanSheets++;
      t.shots += rep.shots[side];
      t.shotsOnTarget += rep.shotsOnTarget[side];
      t.xg += rep.xg[side];
      t.possSum += rep.possession[side];
      t.passSum += rep.passAccuracy[side];
      t.fouls += rep.fouls[side];
      t.yellow += rep.yellow[side];
      t.red += rep.red[side];
      t.corners += rep.corners[side];
    }
    for (const p of rep.players) {
      if (p.minutes < 1) continue;
      const memberId = ids[p.teamIndex];
      let s = players.get(p.id);
      if (!s) {
        s = {
          playerId: p.id, name: p.name, memberId, position: p.position as Position, matches: 0, minutes: 0, goals: 0,
          assists: 0, avgRating: 0, motm: 0, saves: 0, tackles: 0, interceptions: 0, yellow: 0, red: 0, cleanSheets: 0,
          ratingSum: 0, posCount: new Map(),
        };
        players.set(p.id, s);
      }
      s.memberId = memberId; // transferden sonra son takımı
      s.matches++;
      s.minutes += p.minutes;
      s.goals += p.goals;
      s.assists += p.assists;
      s.ratingSum += p.rating;
      s.saves += p.saves;
      s.tackles += p.tackles;
      s.interceptions += p.interceptions;
      s.yellow += p.yellow;
      s.red += p.red;
      if (rep.motmId === p.id) s.motm++;
      const conceded = p.teamIndex === 0 ? ag : hg;
      if (conceded === 0 && p.minutes >= 60 && (p.position === 'GK' || DEF.includes(p.position as Position))) s.cleanSheets++;
      s.posCount.set(p.position as Position, (s.posCount.get(p.position as Position) ?? 0) + p.minutes);
    }
  }

  const playerList: SeasonPlayerStat[] = [...players.values()].map((s) => {
    let best: Position = s.position;
    let bm = -1;
    for (const [pos, m] of s.posCount) if (m > bm) { best = pos; bm = m; }
    return {
      playerId: s.playerId, name: s.name, memberId: s.memberId, position: best, matches: s.matches, minutes: s.minutes,
      goals: s.goals, assists: s.assists, avgRating: r2(s.matches ? s.ratingSum / s.matches : 0), motm: s.motm,
      saves: s.saves, tackles: s.tackles, interceptions: s.interceptions, yellow: s.yellow, red: s.red, cleanSheets: s.cleanSheets,
    };
  });
  const teamList: SeasonTeamStat[] = [...teams.values()].map((t) => ({
    memberId: t.memberId, played: t.played, goalsFor: t.goalsFor, goalsAgainst: t.goalsAgainst, shots: t.shots,
    shotsOnTarget: t.shotsOnTarget, xg: r1(t.xg), possession: t.played ? Math.round(t.possSum / t.played) : 0,
    passAccuracy: t.played ? Math.round(t.passSum / t.played) : 0, fouls: t.fouls, yellow: t.yellow, red: t.red,
    corners: t.corners, cleanSheets: t.cleanSheets,
  }));

  const awards: Award[] = [];
  const maxMatches = Math.max(1, ...teamList.map((t) => t.played));
  const eligible = (p: SeasonPlayerStat) => p.matches >= Math.max(1, Math.ceil(maxMatches * 0.4));
  const pick = (list: SeasonPlayerStat[], score: (p: SeasonPlayerStat) => number) =>
    [...list].sort((a, b) => score(b) - score(a) || b.avgRating - a.avgRating || a.playerId.localeCompare(b.playerId))[0];
  const add = (id: string, title: string, p: SeasonPlayerStat | undefined, detail: string) => {
    if (p) awards.push({ id, title, playerId: p.playerId, playerName: p.name, memberId: p.memberId, detail });
  };

  const scorer = pick(playerList.filter((p) => p.goals > 0), (p) => p.goals * 1000 - p.minutes / 100);
  add('golden_boot', 'Altın Ayakkabı', scorer, scorer ? `${scorer.goals} gol` : '');
  const assister = pick(playerList.filter((p) => p.assists > 0), (p) => p.assists * 1000 - p.minutes / 100);
  add('assist_king', 'Asist Kralı', assister, assister ? `${assister.assists} asist` : '');
  const gk = pick(
    playerList.filter((p) => p.position === 'GK' && eligible(p)),
    (p) => p.cleanSheets * 1000 + p.saves,
  );
  add('golden_glove', 'Altın Eldiven', gk, gk ? `${gk.cleanSheets} gol yemeden maç, ${gk.saves} kurtarış` : '');
  const potm = pick(playerList.filter(eligible), (p) => p.avgRating + 0.12 * p.motm);
  add('player_of_season', 'Sezonun Oyuncusu', potm, potm ? `ortalama puan ${potm.avgRating.toFixed(2)}, ${potm.motm}× maçın oyuncusu` : '');
  const def = pick(playerList.filter((p) => DEF.includes(p.position) && eligible(p)), (p) => p.avgRating + 0.02 * (p.tackles + p.interceptions) / Math.max(1, p.matches));
  add('best_defender', 'En İyi Savunmacı', def, def ? `ortalama puan ${def.avgRating.toFixed(2)}, ${def.tackles + def.interceptions} top kapma` : '');
  const mid = pick(playerList.filter((p) => MID.includes(p.position) && eligible(p)), (p) => p.avgRating + 0.03 * (p.goals + p.assists) / Math.max(1, p.matches) * 10);
  add('best_midfielder', 'En İyi Orta Saha', mid, mid ? `ortalama puan ${mid.avgRating.toFixed(2)}, ${mid.goals} gol ${mid.assists} asist` : '');

  // Teknik direktör: takım gücüne göre beklenenin üstünde puan toplayan. Güç farkı başına maç başı 0.04 puan beklenir.
  const strengths = Object.values(teamStrength);
  const avgStrength = strengths.length ? strengths.reduce((a, b) => a + b, 0) / strengths.length : 0;
  const mgr = [...standings]
    .filter((s) => s.played > 0)
    .map((s) => ({ s, over: s.points / s.played - (1.4 + 0.04 * ((teamStrength[s.memberId] ?? avgStrength) - avgStrength)) }))
    .sort((a, b) => b.over - a.over || b.s.points - a.s.points)[0];
  if (mgr) {
    awards.push({
      id: 'best_manager', title: 'En İyi Teknik Direktör', memberId: mgr.s.memberId,
      detail: `beklentinin maç başına ${mgr.over >= 0 ? '+' : ''}${mgr.over.toFixed(2)} puan üstünde (${mgr.s.points} puan)`,
    });
  }
  const tBy = (score: (t: SeasonTeamStat) => number) => [...teamList].sort((a, b) => score(b) - score(a))[0];
  const atk = tBy((t) => t.goalsFor);
  if (atk) awards.push({ id: 'best_attack', title: 'En Çok Gol Atan Takım', memberId: atk.memberId, detail: `${atk.goalsFor} gol` });
  const dfn = tBy((t) => -t.goalsAgainst);
  if (dfn) awards.push({ id: 'best_defense', title: 'En Az Gol Yiyen Takım', memberId: dfn.memberId, detail: `${dfn.goalsAgainst} gol yedi` });
  const gd = tBy((t) => t.goalsFor - t.goalsAgainst);
  if (gd) awards.push({ id: 'best_goal_diff', title: 'En İyi Averaj', memberId: gd.memberId, detail: `${gd.goalsFor - gd.goalsAgainst >= 0 ? '+' : ''}${gd.goalsFor - gd.goalsAgainst}` });

  return {
    champion: standings.length && played.length ? standings[0].memberId : null,
    podium: standings.slice(0, 3).map((s) => s.memberId),
    awards,
    players: playerList.sort((a, b) => b.goals - a.goals || b.assists - a.assists || b.avgRating - a.avgRating),
    teams: teamList,
    totalGoals,
    matches: played.length,
    biggestWin: biggest,
  };
}
