'use client';
// Sezon sonu töreni, ödüller ve İstatistikler sekmesi.
import { useState } from 'react';
import { motion } from 'framer-motion';
import type { SeasonSummary } from '@/engine/season';
import type { RoomView } from '@/shared/types';
import { POSITION_TR } from '@/shared/football';
import { useSummary } from '@/lib/useSummary';
import { emit } from '@/lib/socket';

const teamName = (room: RoomView, id: string | undefined | null) => room.members.find((m) => m.id === id)?.teamName ?? '—';
const playedCount = (room: RoomView) => room.fixtures.filter((f) => f.status === 'PLAYED').length;

const AWARD_ICON: Record<string, string> = {
  golden_boot: '👟', assist_king: '🎯', golden_glove: '🧤', player_of_season: '⭐',
  best_defender: '🛡️', best_midfielder: '🧠', best_manager: '🎓', best_attack: '🔥', best_defense: '🧱', best_goal_diff: '➕',
};

/** Sezon bitince herkesin gördüğü tam ekran tören */
export function SeasonEndScreen({ room, meId, onBrowse }: { room: RoomView; meId: string; onBrowse: () => void }) {
  const summary = useSummary(`${room.id}-${room.seasonNumber}`, playedCount(room));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const isHost = room.hostId === meId;
  const podium = summary?.podium ?? room.standings.slice(0, 3).map((r) => r.memberId);
  const champion = podium[0];
  const order = [1, 0, 2].filter((i) => podium[i]); // ikinci, birinci, üçüncü
  const heights = ['h-28', 'h-40', 'h-20'];
  const medals = ['🥈', '🥇', '🥉'];

  async function next() {
    setBusy(true);
    const res = await emit('season:new');
    setBusy(false);
    if (!res.ok) setError(res.error);
  }

  return (
    <main className="mx-auto max-w-4xl px-4 py-8">
      <motion.div initial={{ opacity: 0, y: -20 }} animate={{ opacity: 1, y: 0 }} className="text-center">
        <p className="text-xs uppercase tracking-[0.3em] text-white/50">Sezon {room.seasonNumber} sona erdi</p>
        <motion.div initial={{ scale: 0 }} animate={{ scale: 1, rotate: 0 }} transition={{ type: 'spring', delay: 0.3 }} className="my-3 text-7xl">🏆</motion.div>
        <h1 className="title text-4xl text-gold-400 md:text-6xl">{teamName(room, champion)}</h1>
        <p className="mt-1 text-white/70">şampiyon! Teknik direktör: <b>{room.members.find((m) => m.id === champion)?.name}</b></p>
      </motion.div>

      <div className="mt-8 flex items-end justify-center gap-3">
        {order.map((i, k) => {
          const row = room.standings.find((r) => r.memberId === podium[i]);
          return (
            <motion.div key={podium[i]} initial={{ opacity: 0, y: 40 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.6 + k * 0.25 }} className="w-28 text-center sm:w-40">
              <p className="text-3xl">{medals[k]}</p>
              <p className="title truncate text-lg">{teamName(room, podium[i])}</p>
              <div className={`${heights[k]} mt-1 rounded-t-xl border border-white/10 bg-gradient-to-b ${i === 0 ? 'from-gold-400/60' : 'from-white/20'} to-transparent p-2 text-sm`}>
                <b>{row?.points} puan</b>
                <p className="text-xs text-white/60">{row ? `${row.won}G ${row.drawn}B ${row.lost}M` : ''}</p>
              </div>
            </motion.div>
          );
        })}
      </div>

      {summary && (
        <>
          <h2 className="title mt-10 text-2xl">Sezon Ödülleri</h2>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            {summary.awards.map((a, i) => (
              <motion.div key={a.id} initial={{ opacity: 0, x: -20 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 1.4 + i * 0.15 }} className={`card flex items-center gap-3 p-3 ${a.memberId === meId ? 'border-gold-400/50' : ''}`}>
                <span className="text-3xl">{AWARD_ICON[a.id] ?? '🏅'}</span>
                <div className="min-w-0">
                  <p className="text-xs uppercase tracking-wider text-gold-400">{a.title}</p>
                  <p className="truncate font-semibold">{a.playerName ?? teamName(room, a.memberId)}</p>
                  <p className="truncate text-xs text-white/60">{a.playerName ? `${teamName(room, a.memberId)} · ` : ''}{a.detail}</p>
                </div>
              </motion.div>
            ))}
          </div>
          <div className="card mt-6 grid grid-cols-3 gap-2 p-4 text-center">
            <div><p className="title text-3xl text-gold-400">{summary.matches}</p><p className="text-xs text-white/60">maç</p></div>
            <div><p className="title text-3xl text-gold-400">{summary.totalGoals}</p><p className="text-xs text-white/60">gol</p></div>
            <div><p className="title text-3xl text-gold-400">{summary.matches ? (summary.totalGoals / summary.matches).toFixed(1) : '0'}</p><p className="text-xs text-white/60">maç başına</p></div>
          </div>
          {summary.biggestWin && (
            <p className="mt-3 text-center text-sm text-white/60">
              Sezonun en farklı skoru: {teamName(room, summary.biggestWin.homeId)} {summary.biggestWin.homeGoals}-{summary.biggestWin.awayGoals} {teamName(room, summary.biggestWin.awayId)}
            </p>
          )}
        </>
      )}

      {room.history.length > 1 && (
        <div className="card mt-6 p-4">
          <p className="label">Önceki sezonlar</p>
          {room.history.filter((h) => h.seasonNumber !== room.seasonNumber).map((h) => (
            <p key={h.seasonNumber} className="text-sm text-white/70">Sezon {h.seasonNumber}: 🏆 {h.champion}{h.topScorer ? ` · 👟 ${h.topScorer}` : ''}</p>
          ))}
        </div>
      )}

      <div className="mt-8 flex flex-col items-center gap-3 sm:flex-row sm:justify-center">
        <button className="btn-ghost" onClick={onBrowse}>Tablo, istatistikler ve raporlar</button>
        {isHost ? (
          <button className="btn-gold" disabled={busy} onClick={next}>Yeni sezonu başlat (her şey sıfırlanır)</button>
        ) : (
          <p className="text-sm text-white/60">Yeni sezonu oda yöneticisi başlatır.</p>
        )}
      </div>
      {error && <p className="mt-3 text-center text-red-400">{error}</p>}
    </main>
  );
}

/** İstatistikler sekmesi: skor, asist, puan sıralamaları ve takım istatistikleri */
export function StatsScreen({ room, meId }: { room: RoomView; meId: string }) {
  const summary = useSummary(`${room.id}-${room.seasonNumber}`, playedCount(room));
  if (!summary) return <div className="card p-6 text-white/60">Yükleniyor…</div>;
  if (summary.matches === 0) return <div className="card p-6 text-white/60">Henüz maç oynanmadı. İlk haftadan sonra istatistikler burada görünecek.</div>;
  return (
    <div className="space-y-4">
      {summary.awards.length > 0 && <AwardStrip summary={summary} room={room} meId={meId} />}
      <div className="grid gap-4 lg:grid-cols-3">
        <Leaderboard title="Gol Krallığı" rows={summary.players.filter((p) => p.goals > 0).sort((a, b) => b.goals - a.goals).slice(0, 8)} value={(p) => `${p.goals}`} room={room} />
        <Leaderboard title="Asist Krallığı" rows={[...summary.players].filter((p) => p.assists > 0).sort((a, b) => b.assists - a.assists).slice(0, 8)} value={(p) => `${p.assists}`} room={room} />
        <Leaderboard title="Ortalama Puan" rows={[...summary.players].filter((p) => p.matches >= 1).sort((a, b) => b.avgRating - a.avgRating).slice(0, 8)} value={(p) => p.avgRating.toFixed(2)} room={room} />
      </div>
      <div className="card overflow-x-auto p-4">
        <p className="label mb-2">Takım istatistikleri</p>
        <table className="w-full min-w-[560px] text-sm">
          <thead className="text-left text-xs text-white/50">
            <tr><th className="py-1">Takım</th><th>Gol</th><th>Yenen</th><th>Şut</th><th>İsabet</th><th>xG</th><th>Top %</th><th>Pas %</th><th>Faul</th><th>🟨</th><th>🟥</th><th>Gol yemeden</th></tr>
          </thead>
          <tbody>
            {summary.teams.map((t) => (
              <tr key={t.memberId} className={`border-t border-white/5 ${t.memberId === meId ? 'text-gold-400' : ''}`}>
                <td className="py-1.5 font-semibold">{teamName(room, t.memberId)}</td>
                <td>{t.goalsFor}</td><td>{t.goalsAgainst}</td><td>{t.shots}</td><td>{t.shotsOnTarget}</td><td>{t.xg}</td>
                <td>{t.possession}</td><td>{t.passAccuracy}</td><td>{t.fouls}</td><td>{t.yellow}</td><td>{t.red}</td><td>{t.cleanSheets}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {room.history.length > 0 && (
        <div className="card p-4">
          <p className="label">Geçmiş sezonlar</p>
          {room.history.filter((h) => h.seasonNumber !== room.seasonNumber || room.phase === 'SEASON_END').map((h) => (
            <p key={h.seasonNumber} className="text-sm text-white/70">Sezon {h.seasonNumber}: 🏆 {h.champion} · {h.totalGoals} gol{h.topScorer ? ` · 👟 ${h.topScorer}` : ''}</p>
          ))}
        </div>
      )}
    </div>
  );
}

function AwardStrip({ summary, room, meId }: { summary: SeasonSummary; room: RoomView; meId: string }) {
  return (
    <div className="card p-4">
      <p className="label mb-2">{room.phase === 'SEASON_END' ? 'Sezon ödülleri' : 'Şu anki ödül adayları'}</p>
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {summary.awards.slice(0, 6).map((a) => (
          <div key={a.id} className={`flex items-center gap-2 rounded-lg bg-white/5 p-2 ${a.memberId === meId ? 'ring-1 ring-gold-400/50' : ''}`}>
            <span className="text-2xl">{AWARD_ICON[a.id] ?? '🏅'}</span>
            <div className="min-w-0 text-sm">
              <p className="text-[11px] uppercase text-gold-400">{a.title}</p>
              <p className="truncate font-semibold">{a.playerName ?? teamName(room, a.memberId)}</p>
              <p className="truncate text-xs text-white/50">{a.detail}</p>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function Leaderboard({ title, rows, value, room }: { title: string; rows: SeasonSummary['players']; value: (p: SeasonSummary['players'][number]) => string; room: RoomView }) {
  return (
    <div className="card p-4">
      <p className="label mb-2">{title}</p>
      {rows.length === 0 && <p className="text-sm text-white/50">Henüz yok</p>}
      {rows.map((p, i) => (
        <div key={p.playerId} className="flex items-center gap-2 border-t border-white/5 py-1.5 text-sm first:border-0">
          <span className="w-5 text-white/40">{i + 1}</span>
          <div className="min-w-0 flex-1">
            <p className="truncate font-semibold">{p.name} <span className="text-xs text-white/40">{POSITION_TR[p.position]}</span></p>
            <p className="truncate text-xs text-white/50">{teamName(room, p.memberId)} · {p.matches} maç</p>
          </div>
          <b className="text-gold-400">{value(p)}</b>
        </div>
      ))}
    </div>
  );
}
