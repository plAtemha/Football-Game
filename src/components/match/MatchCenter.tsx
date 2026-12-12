'use client';
// Maç Merkezi: haftayı başlat, canlı maçlar, kendi maçın, biten maçlar.
import { useEffect, useState } from 'react';
import { emit } from '@/lib/socket';
import { useLive } from '@/lib/live';
import type { RoomView } from '@/shared/types';
import type { Player } from '@/shared/football';
import type { StoredReport } from '@/shared/live';
import { MatchScreen } from './MatchScreen';
import { MatchReportView } from './MatchReportView';

export function MatchCenter({ room, meId, players }: { room: RoomView; meId: string; players?: Map<string, Player> }) {
  const liveFixtures = room.fixtures.filter((f) => f.status === 'LIVE');
  const { matches, privates } = useLive(room.phase === 'LEAGUE' || room.phase === 'SEASON_END');
  const [watch, setWatch] = useState<string | null>(null);
  const [report, setReport] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const isHost = room.hostId === meId;

  const mine = room.fixtures.find((f) => f.status === 'LIVE' && (f.homeId === meId || f.awayId === meId));
  const current = watch ?? mine?.id ?? liveFixtures[0]?.id ?? null;
  const entry = current ? matches[current] : null;
  const round = room.currentRound;
  const roundFixtures = room.fixtures.filter((f) => f.round === round);
  const name = (id: string) => room.members.find((m) => m.id === id)?.teamName ?? '?';

  const start = async () => {
    setErr(null);
    const res = await emit('match:start');
    if (!res.ok) setErr(res.error);
  };

  // Maç bitince rapora geç
  const [lastFinished, setLastFinished] = useState<string | null>(null);
  useEffect(() => {
    const done = Object.values(matches).find((m) => m.view.finished);
    if (done && done.view.fixtureId !== lastFinished && !liveFixtures.length) setLastFinished(done.view.fixtureId);
  }, [matches, liveFixtures.length, lastFinished]);

  if (report) return <MatchReportView room={room} fixtureId={report} meId={meId} onBack={() => setReport(null)} />;

  return (
    <div className="space-y-4">
      {liveFixtures.length === 0 && room.phase === 'LEAGUE' && (
        <div className="card flex flex-wrap items-center gap-3 p-4">
          <div className="flex-1">
            <p className="title text-2xl">{round}. Hafta</p>
            <p className="text-sm text-white/60">
              {roundFixtures.map((f) => `${name(f.homeId)} - ${name(f.awayId)}`).join('  ·  ')}
            </p>
            <p className="mt-1 text-xs text-white/40">Bütün maçlar aynı anda başlar. Maç sırasında taktiği canlı değiştirebilirsin.</p>
          </div>
          {isHost ? (
            <button className="btn-gold" onClick={start}>Haftayı Başlat</button>
          ) : (
            <p className="text-sm text-white/60">Oda yöneticisi haftayı başlatacak…</p>
          )}
        </div>
      )}
      {err && <p className="rounded-lg bg-red-500/15 px-3 py-2 text-sm text-red-300">{err}</p>}

      {liveFixtures.length > 1 && (
        <div className="flex flex-wrap gap-2">
          {liveFixtures.map((f) => {
            const e = matches[f.id];
            return (
              <button key={f.id} onClick={() => setWatch(f.id)} className={`rounded-xl border px-3 py-2 text-left text-sm ${current === f.id ? 'border-gold-400 bg-gold-400/10' : 'border-white/10 bg-night-800'}`}>
                <span className="font-semibold">{name(f.homeId)} {e ? `${e.view.score[0]}-${e.view.score[1]}` : '-'} {name(f.awayId)}</span>
                {(f.homeId === meId || f.awayId === meId) && <span className="ml-2 text-xs text-gold-400">senin maçın</span>}
              </button>
            );
          })}
        </div>
      )}

      {entry && !entry.view.finished && liveFixtures.some((f) => f.id === current) && (
        <MatchScreen entry={entry} priv={privates[entry.view.fixtureId] ?? null} meId={meId} players={players} />
      )}
      {liveFixtures.length > 0 && !entry && <p className="text-white/60">Maça bağlanılıyor…</p>}

      <FinishedList room={room} meId={meId} onOpen={setReport} />
    </div>
  );
}

function FinishedList({ room, meId, onOpen }: { room: RoomView; meId: string; onOpen: (id: string) => void }) {
  const played = room.fixtures.filter((f) => f.status === 'PLAYED').sort((a, b) => b.round - a.round);
  const name = (id: string) => room.members.find((m) => m.id === id)?.teamName ?? '?';
  if (!played.length) return null;
  return (
    <div className="card p-4">
      <h2 className="title mb-2 text-lg">Biten maçlar</h2>
      <ul className="space-y-1">
        {played.map((f) => (
          <li key={f.id}>
            <button onClick={() => onOpen(f.id)} className={`grid w-full grid-cols-[auto_1fr_auto_1fr_auto] items-center gap-2 rounded-lg px-2 py-2 text-sm hover:bg-white/5 ${f.homeId === meId || f.awayId === meId ? 'bg-gold-400/5' : ''}`}>
              <span className="text-xs text-white/40">H{f.round}</span>
              <span className="truncate text-right">{name(f.homeId)}</span>
              <span className="rounded-md bg-white/10 px-2 py-0.5 font-bold tabular-nums">{f.homeGoals} - {f.awayGoals}</span>
              <span className="truncate">{name(f.awayId)}</span>
              <span className="text-xs text-gold-400">Rapor →</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

export type { StoredReport };
