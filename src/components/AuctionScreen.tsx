'use client';
// Canlı açık artırma ekranı. Bütün kurallar sunucuda; burada yalnızca teklif niyeti gönderilir.
import { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { emit } from '@/lib/socket';
import { useNow } from '@/lib/usePlayers';
import { formatMoney, MILLION } from '@/shared/settings';
import type { Player } from '@/shared/football';
import type { RoomView } from '@/shared/types';
import { PlayerCard, PlayerRow } from './PlayerCard';
import { AuctionLineup } from './AuctionLineup';
import { canAddPosition, DEFAULT_AUCTION_FORMATION, GROUP_NAME_TR, GROUPS, missingByGroup } from '@/shared/squad-rules';
import { POSITION_GROUP } from '@/shared/football';

export function AuctionScreen({ room, meId, players }: { room: RoomView; meId: string; players: Map<string, Player> }) {
  const a = room.auction!;
  const now = useNow(room.serverNow);
  const [error, setError] = useState<string | null>(null);
  const [custom, setCustom] = useState('');
  const me = room.members.find((m) => m.id === meId)!;
  const nameOf = (id: string | null) => room.members.find((m) => m.id === id)?.teamName ?? '—';
  const lot = a.lot;
  const player = lot ? players.get(lot.playerId) : null;
  const remaining = lot ? Math.max(0, Math.ceil((lot.endsAt - now) / 1000)) : 0;
  const total = room.settings.auctionSeconds;
  const myMax = a.maxBids[meId] ?? 0;
  const iLead = lot?.highestBidderId === meId;
  const passed = lot?.passed.includes(meId);
  const mySquad = room.squads[meId] ?? [];

  const bid = async (amount: number) => {
    if (!lot) return;
    setError(null);
    const res = await emit('auction:bid', { lotNo: lot.lotNo, amount });
    if (!res.ok) setError(res.error);
  };
  const pass = async () => {
    if (!lot) return;
    const res = await emit('auction:pass', { lotNo: lot.lotNo });
    if (!res.ok) setError(res.error);
  };

  const quick = useMemo(() => {
    const base = a.nextMinimum;
    return [base, base + MILLION, base + 5 * MILLION].filter((v, i, arr) => v <= myMax && arr.indexOf(v) === i);
  }, [a.nextMinimum, myMax]);

  const formation = a.formations?.[meId] ?? DEFAULT_AUCTION_FORMATION;
  const squadPlayers = useMemo(() => mySquad.map((e) => players.get(e.playerId)).filter((p): p is Player => !!p), [mySquad, players]);
  const miss = missingByGroup(formation, squadPlayers.map((p) => p.position));
  const missText = GROUPS.filter((g) => miss[g] > 0).map((g) => `${miss[g]} ${GROUP_NAME_TR[g].toLowerCase()}`).join(', ');
  const lotFillsGap = player ? miss[POSITION_GROUP[player.position]] > 0 : false;
  const lotBlocked = player ? !canAddPosition(formation, squadPlayers.map((p) => p.position), room.settings.squadSize, player.position) : false;

  return (
    <main className="mx-auto max-w-6xl px-4 pb-10 pt-4 sm:px-6">
      <header className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-xs uppercase tracking-[0.3em] text-white/40">Açık Artırma · {room.code}</p>
          <h1 className="title text-3xl">Transfer Odası</h1>
        </div>
        <div className="text-right text-sm text-white/60">
          <p>
            Bütçen: <span className="title text-2xl text-gold-400">{formatMoney(me.budget)}</span>
          </p>
          <p>
            Kadro: {mySquad.length} / {room.settings.squadSize} · Kalan futbolcu: {a.remaining}
          </p>
        </div>
      </header>

      <div className="grid gap-5 lg:grid-cols-[1fr_1.1fr_0.9fr]">
        <section className="flex flex-col items-center">
          <AnimatePresence mode="wait">
            {player && lot ? (
              <motion.div
                key={lot.lotNo}
                initial={{ rotateY: 90, opacity: 0 }}
                animate={{ rotateY: 0, opacity: 1 }}
                exit={{ scale: 0.9, opacity: 0 }}
                transition={{ duration: 0.45 }}
                className="w-full max-w-sm"
              >
                <PlayerCard player={player} />
              </motion.div>
            ) : a.intermission ? (
              <motion.div key="sold" initial={{ scale: 0.8, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className="card w-full max-w-sm p-8 text-center">
                {(() => {
                  const r = a.intermission.result;
                  const p = players.get(r.playerId);
                  return r.memberId ? (
                    <>
                      <p className="title text-5xl text-gold-400">SATILDI!</p>
                      <p className="mt-3 text-xl font-semibold">{p?.name}</p>
                      <p className="mt-1 text-white/70">
                        {nameOf(r.memberId)} · {formatMoney(r.price)}
                      </p>
                    </>
                  ) : (
                    <>
                      <p className="title text-4xl text-white/60">SATILMADI</p>
                      <p className="mt-3 text-lg">{p?.name}</p>
                    </>
                  );
                })()}
              </motion.div>
            ) : (
              <div className="card w-full max-w-sm p-8 text-center text-white/60">Sıradaki futbolcu hazırlanıyor…</div>
            )}
          </AnimatePresence>
        </section>

        <section className="card p-5">
          {lot && player ? (
            <>
              <div className="flex items-center justify-between">
                <p className="label !mb-0">Başlangıç: {formatMoney(lot.startPrice)}</p>
                <p className={`title text-4xl tabular-nums ${remaining <= 5 ? 'animate-pulse text-flame-500' : 'text-white'}`}>{remaining}s</p>
              </div>
              <div className="mt-2 h-2 overflow-hidden rounded-full bg-white/10">
                <div
                  className={`h-full transition-all duration-200 ${remaining <= 5 ? 'bg-flame-500' : 'bg-pitch-500'}`}
                  style={{ width: `${Math.min(100, (remaining / total) * 100)}%` }}
                />
              </div>
              <div className="mt-5 rounded-2xl bg-night-900 p-4 text-center">
                <p className="label">En yüksek teklif</p>
                <motion.p key={lot.highestBid} initial={{ scale: 1.25, color: '#f6c453' }} animate={{ scale: 1, color: '#ffffff' }} className="title text-5xl">
                  {lot.highestBidderId ? formatMoney(lot.highestBid) : '—'}
                </motion.p>
                <p className={`mt-1 font-semibold ${iLead ? 'text-pitch-500' : 'text-white/60'}`}>
                  {lot.highestBidderId ? (iLead ? 'Sende! 🔥' : nameOf(lot.highestBidderId)) : 'Henüz teklif yok'}
                </p>
              </div>

              <div className="mt-4 grid grid-cols-3 gap-2">
                {quick.map((v) => (
                  <button key={v} className="btn-gold !px-2 !py-3 text-sm" disabled={iLead} onClick={() => bid(v)}>
                    {formatMoney(v)}
                  </button>
                ))}
              </div>
              <form
                className="mt-2 flex gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  const m = Number(custom.replace(',', '.'));
                  if (m > 0) void bid(Math.round(m * 10) * 100_000);
                  setCustom('');
                }}
              >
                <input className="input !py-2" inputMode="decimal" placeholder="Tutar (milyon €)" value={custom} onChange={(e) => setCustom(e.target.value)} />
                <button className="btn-ghost !py-2" disabled={iLead}>Teklif</button>
              </form>
              <button className="btn-ghost mt-2 w-full !py-2 text-sm" disabled={iLead || passed} onClick={pass}>
                {passed ? 'Pas geçtin' : 'Pas geç (ilgilenmiyorum)'}
              </button>
              <p className="mt-2 text-center text-xs text-white/40">
                {myMax > 0 ? `Bu futbolcu için en fazla ${formatMoney(myMax)} verebilirsin` : 'Bu futbolcuya teklif veremezsin'}
              </p>
              {lotFillsGap && <p className="mt-2 rounded-lg bg-pitch-500/15 px-3 py-2 text-center text-xs font-semibold text-pitch-500">Bu oyuncu ilk 11&apos;indeki eksik bir mevkiyi doldurur</p>}
              {lotBlocked && mySquad.length < room.settings.squadSize && (
                <p className="mt-2 rounded-lg bg-red-500/15 px-3 py-2 text-center text-xs text-red-300">Kalan yerlerin eksik mevkiler için ayrıldı. Önce {missText} almalısın.</p>
              )}
              {error && <p className="mt-2 rounded-lg bg-red-500/15 px-3 py-2 text-sm text-red-300">{error}</p>}

              {lot.bids.length > 0 && (
                <ul className="mt-4 space-y-1 text-sm">
                  {[...lot.bids].reverse().slice(0, 6).map((b, i) => (
                    <li key={b.at + b.memberId} className={`flex justify-between ${i === 0 ? 'text-white' : 'text-white/40'}`}>
                      <span>{nameOf(b.memberId)}</span>
                      <span className="tabular-nums">{formatMoney(b.amount)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </>
          ) : (
            <p className="text-white/50">Bir sonraki futbolcu birazdan çıkacak.</p>
          )}
        </section>

        <section className="space-y-4">
          <AuctionLineup formation={formation} squad={squadPlayers} squadSize={room.settings.squadSize} />
          <div className="card p-4">
            <h2 className="title mb-2 text-lg">Takımlar</h2>
            <ul className="space-y-1.5 text-sm">
              {room.members.map((m) => (
                <li key={m.id} className="flex items-center gap-2">
                  <span className={`h-2 w-2 rounded-full ${m.connected ? 'bg-pitch-500' : 'bg-red-500'}`} />
                  <span className={`flex-1 truncate ${m.id === meId ? 'font-bold text-gold-400' : ''}`}>{m.teamName}</span>
                  <span className="text-white/50">{(room.squads[m.id] ?? []).length}/{room.settings.squadSize}</span>
                  <span className="w-24 text-right tabular-nums">{formatMoney(m.budget)}</span>
                </li>
              ))}
            </ul>
          </div>
          <div className="card p-4">
            <h2 className="title mb-2 text-lg">Kadrom</h2>
            {mySquad.length === 0 && <p className="mb-2 text-xs text-white/50">Henüz oyuncun yok</p>}
            <div className="max-h-56 space-y-1 overflow-y-auto">
              {mySquad.map((e) => {
                const p = players.get(e.playerId);
                return p ? <PlayerRow key={e.playerId} player={p} right={<span className="text-xs text-white/50">{formatMoney(e.price)}</span>} /> : null;
              })}
            </div>
          </div>
          <div className="card p-4">
            <h2 className="title mb-2 text-lg">Son satışlar</h2>
            <ul className="space-y-1 text-sm">
              {a.recent.map((r) => (
                <li key={r.lotNo} className="flex justify-between gap-2">
                  <span className="truncate">{players.get(r.playerId)?.name}</span>
                  <span className="shrink-0 text-white/50">
                    {nameOf(r.memberId)} · {formatMoney(r.price)}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </section>
      </div>
    </main>
  );
}
