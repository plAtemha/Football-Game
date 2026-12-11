// Otomatik fikstür: "çember" yöntemiyle her hafta herkes bir maç oynar.
// Çift devrede ikinci yarı, ilk yarının ev sahibi/deplasman ters çevrilmiş hâlidir.
import { createRng } from '@/engine/rng';
import type { Fixture } from '@/shared/types';

export function generateFixtures(memberIds: string[], double: boolean, seed: number): Fixture[] {
  const rng = createRng(seed);
  const teams: (string | null)[] = rng.shuffle([...memberIds]);
  if (teams.length % 2 === 1) teams.push(null); // tek sayıda takımda her hafta biri bay geçer
  const n = teams.length;
  const rounds: [string, string][][] = [];
  const rot = [...teams];
  for (let r = 0; r < n - 1; r++) {
    const pairs: [string, string][] = [];
    for (let i = 0; i < n / 2; i++) {
      const a = rot[i];
      const b = rot[n - 1 - i];
      if (a && b) {
        // Ev sahipliğini dengelemek için tur ve sıraya göre değiştir
        pairs.push((r + i) % 2 === 0 ? [a, b] : [b, a]);
      }
    }
    rounds.push(pairs);
    // İlk takım sabit, diğerleri döner
    rot.splice(1, 0, rot.pop()!);
  }
  const all = double ? [...rounds, ...rounds.map((ps) => ps.map(([h, a]) => [a, h] as [string, string]))] : rounds;
  const fixtures: Fixture[] = [];
  all.forEach((pairs, ri) =>
    pairs.forEach(([homeId, awayId], i) =>
      fixtures.push({
        id: `f${ri + 1}-${i + 1}`,
        round: ri + 1,
        homeId,
        awayId,
        status: 'SCHEDULED',
        homeGoals: null,
        awayGoals: null,
        seed: Math.floor(rng.next() * 2 ** 31),
      }),
    ),
  );
  return fixtures;
}
