// Puan tablosu. Sıralama: puan, averaj, atılan gol, ikili averaj (aralarındaki maçlar).
import type { Fixture, StandingRow } from '@/shared/types';

function emptyRow(memberId: string): StandingRow {
  return { memberId, played: 0, won: 0, drawn: 0, lost: 0, goalsFor: 0, goalsAgainst: 0, goalDiff: 0, points: 0, form: [] };
}

function accumulate(memberIds: string[], fixtures: Fixture[]): Map<string, StandingRow> {
  const rows = new Map(memberIds.map((id) => [id, emptyRow(id)]));
  const played = fixtures.filter((f) => f.status === 'PLAYED').sort((a, b) => a.round - b.round);
  for (const f of played) {
    const h = rows.get(f.homeId);
    const a = rows.get(f.awayId);
    if (!h || !a) continue;
    const hg = f.homeGoals!;
    const ag = f.awayGoals!;
    h.played++;
    a.played++;
    h.goalsFor += hg;
    h.goalsAgainst += ag;
    a.goalsFor += ag;
    a.goalsAgainst += hg;
    if (hg > ag) {
      h.won++, a.lost++, (h.points += 3);
      h.form.push('G'), a.form.push('M');
    } else if (hg < ag) {
      a.won++, h.lost++, (a.points += 3);
      a.form.push('G'), h.form.push('M');
    } else {
      h.drawn++, a.drawn++, h.points++, a.points++;
      h.form.push('B'), a.form.push('B');
    }
  }
  for (const r of rows.values()) {
    r.goalDiff = r.goalsFor - r.goalsAgainst;
    r.form = r.form.slice(-5);
  }
  return rows;
}

export function computeStandings(memberIds: string[], fixtures: Fixture[]): StandingRow[] {
  const rows = [...accumulate(memberIds, fixtures).values()];
  const primary = (a: StandingRow, b: StandingRow) =>
    b.points - a.points || b.goalDiff - a.goalDiff || b.goalsFor - a.goalsFor;
  rows.sort(primary);
  // Eşit kalan grupları kendi aralarındaki maçlara göre sırala (ikili averaj)
  const out: StandingRow[] = [];
  for (let i = 0; i < rows.length; ) {
    let j = i + 1;
    while (j < rows.length && primary(rows[i], rows[j]) === 0) j++;
    const group = rows.slice(i, j);
    if (group.length > 1) {
      const ids = new Set(group.map((r) => r.memberId));
      const h2h = accumulate(
        [...ids],
        fixtures.filter((f) => ids.has(f.homeId) && ids.has(f.awayId)),
      );
      group.sort((a, b) => {
        const x = h2h.get(a.memberId)!;
        const y = h2h.get(b.memberId)!;
        return y.points - x.points || y.goalDiff - x.goalDiff || y.goalsFor - x.goalsFor;
      });
    }
    out.push(...group);
    i = j;
  }
  return out;
}
