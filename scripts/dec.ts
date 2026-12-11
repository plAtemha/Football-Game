import { buildTeam } from '../src/engine/model';
import { createMatch, stepMatch } from '../src/engine/simulate';
import { defaultSetup } from '../src/shared/team';
import { balancedSquads } from '../tests/helpers';
let bad = 0;
const kinds: Record<string, number> = {};
for (let i = 0; i < 150; i++) {
  const [a, b] = balancedSquads(11);
  const m = createMatch(100 + i, buildTeam('A', 'A', defaultSetup(a), a), buildTeam('B', 'B', defaultSetup(b), b));
  const seen: [string, number][] = [];
  const ids = new Set<string>();
  while (!m.finished) {
    stepMatch(m);
    for (const s of [0, 1] as const) { const d = m.pendingDecisions[s]; if (d && !ids.has(d.id)) { ids.add(d.id); seen.push([d.id, m.clock]); kinds[d.kind] = (kinds[d.kind] ?? 0) + 1; } }
  }
  const by = new Map<string, number[]>();
  for (const [id, c] of seen) { const [side, kind] = id.split('-'); if (kind === 'opp') continue; const k = `${side}:${kind}`; by.set(k, [...(by.get(k) ?? []), c]); }
  for (const [k, ts] of by) for (let j = 1; j < ts.length; j++) if (ts[j] - ts[j - 1] < 719) { bad++; if (bad < 6) console.log('ihlal', k, ts); }
}
console.log('ihlal sayısı', bad, kinds);
