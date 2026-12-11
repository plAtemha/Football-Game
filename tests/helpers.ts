import { generatePool } from '@/data/players';
import { buildTeam } from '@/engine/model';
import { createMatch, simulateToEnd } from '@/engine/simulate';
import type { EngineTeam, MatchState } from '@/engine/types';
import type { Player } from '@/shared/football';
import { defaultSetup, type Tactics, type TeamSetup } from '@/shared/team';

/** Dengeli iki kadro: aynı havuzdan sırayla dağıtılır, ortalama güçleri yakındır */
export function balancedSquads(seed: number): [Player[], Player[]] {
  const pool = generatePool(seed, 2, 18, 'standart');
  const gks = pool.filter((p) => p.position === 'GK').sort((a, b) => b.overall - a.overall);
  const rest = pool.filter((p) => p.position !== 'GK').sort((a, b) => b.overall - a.overall);
  return [
    [gks[0], gks[2], ...rest.filter((_, i) => i % 4 === 0 || i % 4 === 3).slice(0, 16)],
    [gks[1], gks[3], ...rest.filter((_, i) => i % 4 === 1 || i % 4 === 2).slice(0, 16)],
  ];
}

export interface Variant {
  tactics?: Partial<Tactics>;
  setup?: (s: TeamSetup, squad: Player[]) => TeamSetup;
  team?: (t: EngineTeam) => void;
}

export function runBatch(n: number, a: Variant, b: Variant, visit: (m: MatchState, i: number) => void, seedBase = 1) {
  for (let i = 0; i < n; i++) {
    const [sa, sb] = balancedSquads(2000 + (i % 25));
    const mk = (squad: Player[], v: Variant, id: string) => {
      let setup = defaultSetup(squad);
      setup = { ...setup, tactics: { ...setup.tactics, ...v.tactics } };
      if (v.setup) setup = v.setup(setup, squad);
      const team = buildTeam(id, id, setup, squad);
      v.team?.(team);
      return team;
    };
    const m = createMatch(seedBase + i * 104729, mk(sa, a, 'A'), mk(sb, b, 'B'));
    simulateToEnd(m);
    visit(m, i);
  }
}

export const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;
