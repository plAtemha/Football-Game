// Maç motorunu binlerce kez oynatıp ortalamaları gösterir (ayar kontrolü için).
import { generatePool } from '../src/data/players';
import { defaultSetup } from '../src/shared/team';
import { buildTeam } from '../src/engine/model';
import { createMatch, simulateToEnd } from '../src/engine/simulate';
import type { Player } from '../src/shared/football';

function squads(seed: number) {
  const pool = generatePool(seed, 2, 18, 'standart');
  const gks = pool.filter((p) => p.position === 'GK').sort((a, b) => b.overall - a.overall);
  const rest = pool.filter((p) => p.position !== 'GK').sort((a, b) => b.overall - a.overall);
  const a: Player[] = [gks[0], gks[2], ...rest.filter((_, i) => i % 2 === 0).slice(0, 16)];
  const b: Player[] = [gks[1], gks[3], ...rest.filter((_, i) => i % 2 === 1).slice(0, 16)];
  return [a, b];
}

const N = Number(process.argv[2] ?? 300);
const acc = { goals: 0, shots: [0, 0], sot: [0, 0], poss: [0, 0], corners: 0, fouls: 0, yellow: 0, red: 0, offs: 0, xg: [0, 0], passAcc: [0, 0], hw: 0, d: 0, aw: 0, steps: 0 };
const t0 = Date.now();
for (let i = 0; i < N; i++) {
  const [sa, sb] = squads(1000 + (i % 40));
  const home = buildTeam('h', 'Ev', defaultSetup(sa), sa);
  const away = buildTeam('a', 'Dep', defaultSetup(sb), sb);
  const m = simulateToEnd(createMatch(i * 7919 + 13, home, away));
  const [h, a] = m.teams;
  acc.goals += m.score[0] + m.score[1];
  acc.shots[0] += h.stats.shots; acc.shots[1] += a.stats.shots;
  acc.sot[0] += h.stats.shotsOnTarget; acc.sot[1] += a.stats.shotsOnTarget;
  acc.poss[0] += h.stats.possessionSeconds; acc.poss[1] += a.stats.possessionSeconds;
  acc.corners += h.stats.corners + a.stats.corners;
  acc.fouls += h.stats.fouls + a.stats.fouls;
  acc.yellow += h.stats.yellow + a.stats.yellow;
  acc.red += h.stats.red + a.stats.red;
  acc.offs += h.stats.offsides + a.stats.offsides;
  acc.xg[0] += h.stats.xg; acc.xg[1] += a.stats.xg;
  acc.passAcc[0] += h.stats.passesCompleted / Math.max(1, h.stats.passes);
  acc.passAcc[1] += a.stats.passesCompleted / Math.max(1, a.stats.passes);
  if (m.score[0] > m.score[1]) acc.hw++; else if (m.score[0] === m.score[1]) acc.d++; else acc.aw++;
}
const f = (v: number) => (v / N).toFixed(2);
console.log(`${N} maç, ${((Date.now() - t0) / N).toFixed(1)} ms/maç`);
console.log('gol/maç', f(acc.goals), '| şut (ev,dep)', f(acc.shots[0]), f(acc.shots[1]), '| isabetli', f(acc.sot[0]), f(acc.sot[1]));
console.log('xG', f(acc.xg[0]), f(acc.xg[1]), '| topla oynama %', ((acc.poss[0] / (acc.poss[0] + acc.poss[1])) * 100).toFixed(1));
console.log('korner', f(acc.corners), 'faul', f(acc.fouls), 'sarı', f(acc.yellow), 'kırmızı', f(acc.red), 'ofsayt', f(acc.offs));
console.log('pas isabeti', f(acc.passAcc[0]), f(acc.passAcc[1]), '| G/B/M (ev)', f(acc.hw), f(acc.d), f(acc.aw));
