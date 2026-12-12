'use client';
// Lig dönemi ana menüsü: Genel Bakış, Kadrom, Açık Artırma, Transfer Merkezi, Fikstür, Lig Tablosu, Maç Merkezi, İstatistikler.
import { useState } from 'react';
import type { Player } from '@/shared/football';
import type { RoomView } from '@/shared/types';
import { formatMoney } from '@/shared/settings';
import { SquadScreen } from './SquadScreen';
import { PlayerRow } from './PlayerCard';
import { FixturesScreen, TableScreen, TransferScreen } from './LeagueScreens';
import { StatsScreen } from './SeasonScreens';
import { MatchCenter } from './match/MatchCenter';

export type Tab = 'genel' | 'kadro' | 'artirma' | 'transfer' | 'fikstur' | 'tablo' | 'mac' | 'istatistik';

export const TABS: { id: Tab; label: string; icon: string }[] = [
  { id: 'genel', label: 'Genel Bakış', icon: '🏠' },
  { id: 'kadro', label: 'Kadrom', icon: '👕' },
  { id: 'artirma', label: 'Açık Artırma', icon: '🔨' },
  { id: 'transfer', label: 'Transfer Merkezi', icon: '🔁' },
  { id: 'fikstur', label: 'Fikstür', icon: '📅' },
  { id: 'tablo', label: 'Lig Tablosu', icon: '🏆' },
  { id: 'mac', label: 'Maç Merkezi', icon: '⚽' },
  { id: 'istatistik', label: 'İstatistikler', icon: '📊' },
];

export function LeagueShell({
  room,
  meId,
  players,
  renderTab,
  onCeremony,
}: {
  room: RoomView;
  meId: string;
  players: Map<string, Player>;
  /** Sonraki aşamaların ekranları buradan eklenir */
  renderTab?: (tab: Tab) => React.ReactNode | null;
  /** Sezon bittiyse tören ekranına dönüş */
  onCeremony?: () => void;
}) {
  const [tab, setTab] = useState<Tab>('kadro');
  // Maç başlayınca herkes otomatik Maç Merkezi'ne geçer
  const live = room.fixtures.some((f) => f.status === 'LIVE');
  const [wasLive, setWasLive] = useState(false);
  if (live !== wasLive) {
    setWasLive(live);
    if (live) setTab('mac');
  }
  const me = room.members.find((m) => m.id === meId)!;
  const enabled = (t: Tab) => t !== 'transfer' || room.settings.transfersEnabled;

  const content = renderTab?.(tab) ?? defaultTab(tab, room, meId, players);

  return (
    <div className="mx-auto max-w-7xl lg:grid lg:grid-cols-[220px_1fr] lg:gap-6 lg:px-6">
      <aside className="hidden pt-6 lg:block">
        <div className="card sticky top-6 p-3">
          <p className="px-2 text-xs uppercase tracking-[0.2em] text-white/40">{room.code} · Sezon {room.seasonNumber}</p>
          <p className="title truncate px-2 text-xl text-gold-400">{me.teamName}</p>
          <p className="mb-3 px-2 text-sm text-white/60">{formatMoney(me.budget)}</p>
          <nav className="space-y-1">
            {TABS.map((t) => (
              <button
                key={t.id}
                disabled={!enabled(t.id)}
                onClick={() => setTab(t.id)}
                className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-semibold transition disabled:opacity-30 ${
                  tab === t.id ? 'bg-gold-400 text-night-950' : 'text-white/70 hover:bg-white/5'
                }`}
              >
                <span>{t.icon}</span>
                {t.label}
              </button>
            ))}
          </nav>
        </div>
      </aside>
      <main className="px-4 pb-40 pt-4 lg:px-0 lg:pb-10 lg:pt-6">
        {onCeremony && (
          <button className="btn-gold mb-3 w-full" onClick={onCeremony}>🏆 Sezon sonu törenine dön</button>
        )}
        <h1 className="title mb-4 text-3xl">{TABS.find((t) => t.id === tab)!.label}</h1>
        {content}
      </main>
      {/* Mobil alt menü */}
      <nav className="fixed inset-x-0 bottom-0 z-30 flex overflow-x-auto border-t border-white/10 bg-night-950/95 px-1 py-1 backdrop-blur lg:hidden">
        {TABS.map((t) => (
          <button
            key={t.id}
            disabled={!enabled(t.id)}
            onClick={() => setTab(t.id)}
            className={`flex min-w-[68px] flex-1 flex-col items-center whitespace-nowrap rounded-lg px-1 py-1.5 text-[10px] font-semibold disabled:opacity-25 ${
              tab === t.id ? 'text-gold-400' : 'text-white/60'
            }`}
          >
            <span className="text-lg">{t.icon}</span>
            {t.label.split(' ')[0]}
          </button>
        ))}
      </nav>
    </div>
  );
}

function defaultTab(tab: Tab, room: RoomView, meId: string, players: Map<string, Player>) {
  if (tab === 'kadro') return <SquadScreen room={room} meId={meId} players={players} />;
  if (tab === 'istatistik') return <StatsScreen room={room} meId={meId} />;
  if (tab === 'mac') return <MatchCenter room={room} meId={meId} players={players} />;
  if (tab === 'fikstur') return <FixturesScreen room={room} meId={meId} />;
  if (tab === 'tablo') return <TableScreen room={room} meId={meId} />;
  if (tab === 'transfer') return <TransferScreen room={room} meId={meId} players={players} />;
  if (tab === 'artirma') return <AuctionSummary room={room} players={players} />;
  if (tab === 'genel')
    return (
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {room.members.map((m) => {
          const squad = (room.squads[m.id] ?? []).map((e) => players.get(e.playerId)!).filter(Boolean);
          const avg = squad.length ? Math.round(squad.reduce((s, p) => s + p.overall, 0) / squad.length) : 0;
          return (
            <div key={m.id} className={`card p-4 ${m.id === meId ? 'border-gold-400/40' : ''}`}>
              <p className="title text-xl">{m.teamName}</p>
              <p className="text-sm text-white/50">{m.name}</p>
              <p className="mt-2 text-sm">Ortalama reyting: <b className="text-gold-400">{avg}</b></p>
              <p className="text-sm">Kalan bütçe: <b>{formatMoney(m.budget)}</b></p>
            </div>
          );
        })}
      </div>
    );
  return <div className="card p-6 text-white/60">Bu bölüm sonraki aşamada eklenecek.</div>;
}

function AuctionSummary({ room, players }: { room: RoomView; players: Map<string, Player> }) {
  return (
    <div className="grid gap-4 md:grid-cols-2">
      {room.members.map((m) => {
        const squad = room.squads[m.id] ?? [];
        const spent = squad.reduce((s, e) => s + e.price, 0);
        return (
          <div key={m.id} className="card p-4">
            <div className="mb-2 flex justify-between">
              <p className="title text-xl">{m.teamName}</p>
              <p className="text-sm text-white/60">Harcanan: {formatMoney(spent)}</p>
            </div>
            <div className="space-y-1">
              {[...squad]
                .sort((a, b) => b.price - a.price)
                .map((e) => {
                  const p = players.get(e.playerId);
                  return p ? <PlayerRow key={e.playerId} player={p} right={<span className="text-xs text-white/50">{formatMoney(e.price)}</span>} /> : null;
                })}
            </div>
          </div>
        );
      })}
    </div>
  );
}
