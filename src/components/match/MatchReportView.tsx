'use client';
// Maç sonu raporu: skor, gol atanlar, istatistikler, oyuncu puanları, maçın oyuncusu.
import { useEffect, useState } from 'react';
import { emit } from '@/lib/socket';
import { POSITION_TR, type Position } from '@/shared/football';
import type { StoredReport } from '@/shared/live';
import type { RoomView } from '@/shared/types';

export function MatchReportView({ room, fixtureId, meId, onBack }: { room: RoomView; fixtureId: string; meId: string; onBack: () => void }) {
  const [rep, setRep] = useState<StoredReport | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    emit<StoredReport>('match:report', { fixtureId }).then((r) => (r.ok ? setRep(r.data) : setErr(r.error)));
  }, [fixtureId]);
  void room;
  void meId;
  if (err) return <div className="card p-4 text-red-300">{err}</div>;
  if (!rep) return <p className="text-white/60">Rapor yükleniyor…</p>;
  const r = rep.report;
  const names = new Map(r.players.map((p) => [p.id, p.name]));
  const motm = r.players.find((p) => p.id === r.motmId);
  const rows: [string, number | string, number | string][] = [
    ['Topla oynama %', r.possession[0], r.possession[1]],
    ['Şut', r.shots[0], r.shots[1]],
    ['İsabetli şut', r.shotsOnTarget[0], r.shotsOnTarget[1]],
    ['Beklenen gol (xG)', r.xg[0], r.xg[1]],
    ['Korner', r.corners[0], r.corners[1]],
    ['Faul', r.fouls[0], r.fouls[1]],
    ['Sarı kart', r.yellow[0], r.yellow[1]],
    ['Kırmızı kart', r.red[0], r.red[1]],
    ['Pas isabeti %', r.passAccuracy[0], r.passAccuracy[1]],
  ];
  return (
    <div className="space-y-4">
      <button className="btn-ghost !py-2 text-sm" onClick={onBack}>← Maç Merkezi</button>
      <div className="card p-5 text-center">
        <p className="text-xs uppercase tracking-[0.3em] text-white/40">Maç sonu</p>
        <div className="mt-2 grid grid-cols-[1fr_auto_1fr] items-center gap-3">
          <p className="title text-2xl">{rep.homeName}</p>
          <p className="title text-5xl tabular-nums">{r.score[0]} - {r.score[1]}</p>
          <p className="title text-2xl">{rep.awayName}</p>
        </div>
        <ul className="mt-3 space-y-0.5 text-sm text-white/70">
          {r.goals.map((g, i) => (
            <li key={i}>⚽ {g.minute}' {names.get(g.scorerId)} {g.assistId ? `(asist: ${names.get(g.assistId)})` : ''} <span className="text-white/40">· {g.side === 0 ? rep.homeName : rep.awayName}</span></li>
          ))}
          {r.goals.length === 0 && <li className="text-white/40">Gol yok</li>}
        </ul>
      </div>
      {motm && (
        <div className="card flex items-center gap-4 border-gold-400/40 p-4">
          <span className="title text-5xl text-gold-400">{motm.rating.toFixed(1)}</span>
          <div>
            <p className="text-xs uppercase tracking-widest text-gold-400">Maçın oyuncusu</p>
            <p className="title text-2xl">{motm.name}</p>
            <p className="text-sm text-white/60">{motm.goals} gol · {motm.assists} asist · {motm.shots} şut · {motm.tackles} top kapma</p>
          </div>
        </div>
      )}
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="card p-4">
          <h3 className="title mb-3 text-lg">İstatistikler</h3>
          <div className="space-y-2 text-sm">
            {rows.map(([n, a, b]) => (
              <div key={n} className="grid grid-cols-[3rem_1fr_3rem] items-center text-center">
                <span className="font-bold tabular-nums">{a}</span>
                <span className="text-white/60">{n}</span>
                <span className="font-bold tabular-nums">{b}</span>
              </div>
            ))}
          </div>
          <h3 className="title mb-2 mt-4 text-lg">Önemli anlar</h3>
          <ul className="space-y-1 text-sm text-white/80">
            {rep.keyEvents.filter((e) => ['GOAL', 'YELLOW', 'RED', 'SUB', 'PENALTY'].includes(e.type)).map((e, i) => (
              <li key={i}><span className="mr-2 text-white/40">{e.minute}'</span>{e.text}</li>
            ))}
          </ul>
        </div>
        {[0, 1].map((side) => (
          <div key={side} className="card p-4 lg:col-start-auto">
            <h3 className="title mb-2 text-lg">{side === 0 ? rep.homeName : rep.awayName} · oyuncu puanları</h3>
            <table className="w-full text-sm">
              <tbody>
                {r.players
                  .filter((p) => p.teamIndex === side)
                  .sort((a, b) => b.rating - a.rating)
                  .map((p) => (
                    <tr key={p.id} className={`border-t border-white/5 ${p.id === r.motmId ? 'bg-gold-400/10' : ''}`}>
                      <td className="py-1.5 pr-2"><span className={`inline-block rounded px-1.5 py-0.5 text-xs font-bold ${p.rating >= 7.5 ? 'bg-pitch-500' : p.rating >= 6.5 ? 'bg-lime-600' : p.rating >= 5.8 ? 'bg-amber-600' : 'bg-red-600'}`}>{p.rating.toFixed(1)}</span></td>
                      <td className="w-10 text-xs text-white/50">{POSITION_TR[p.position as Position]}</td>
                      <td className="truncate">{p.name}{p.id === r.motmId && ' ⭐'}</td>
                      <td className="text-right text-xs text-white/60">
                        {p.goals > 0 && `⚽${p.goals} `}{p.assists > 0 && `🅰️${p.assists} `}{p.yellow > 0 && '🟨'}{p.red > 0 && '🟥'}{p.saves > 0 && `🧤${p.saves}`}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        ))}
      </div>
    </div>
  );
}
