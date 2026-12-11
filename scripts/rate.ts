import { buildTeam } from '../src/engine/model';
import { createMatch, simulateToEnd } from '../src/engine/simulate';
import { buildReport } from '../src/engine/report';
import { defaultSetup } from '../src/shared/team';
import { balancedSquads, mean } from '../tests/helpers';
const all: number[] = [], sc: number[] = [], gk: number[] = [], motm: number[] = [];
const byPos: Record<string, number[]> = {};
for (let i = 0; i < 120; i++) {
  const [a, b] = balancedSquads(2000 + (i % 25));
  const m = simulateToEnd(createMatch(i * 13 + 1, buildTeam('A', 'A', defaultSetup(a), a), buildTeam('B', 'B', defaultSetup(b), b)));
  const r = buildReport(m);
  for (const p of r.players) { all.push(p.rating); (byPos[p.position] ??= []).push(p.rating); if (p.goals) sc.push(p.rating); if (p.position === 'GK') gk.push(p.rating); }
  motm.push(r.players.find((p) => p.id === r.motmId)!.rating);
}
console.log('ort', mean(all).toFixed(2), 'golcü', mean(sc).toFixed(2), 'kaleci', mean(gk).toFixed(2), 'MOTM', mean(motm).toFixed(2), 'min', Math.min(...all), 'max', Math.max(...all));
for (const [k, v] of Object.entries(byPos)) console.log(k, mean(v).toFixed(2));
