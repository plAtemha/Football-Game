'use client';
// Kadrom: diziliş, ilk 11, yedekler, kaptan ve duran top oyuncuları.
// Oyuncu yerleştirme: bilgisayarda sürükle-bırak, telefonda "dokun ve değiştir".
import { useEffect, useMemo, useState } from 'react';
import { emit } from '@/lib/socket';
import { FORMATIONS, FORMATION_SLOTS, POSITION_TR, positionFit, type FormationName, type Player } from '@/shared/football';
import type { TeamSetup } from '@/shared/team';
import type { RoomView } from '@/shared/types';
import { PlayerCard, PlayerRow, tier } from './PlayerCard';

type Ref = { where: 'xi' | 'bench'; index: number };

export function SquadScreen({ room, meId, players }: { room: RoomView; meId: string; players: Map<string, Player> }) {
  const saved = room.setups[meId];
  const [draft, setDraft] = useState<TeamSetup | null>(saved ?? null);
  const [selected, setSelected] = useState<Ref | null>(null);
  const [inspect, setInspect] = useState<Player | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const dirty = JSON.stringify(draft) !== JSON.stringify(saved);

  useEffect(() => {
    if (!dirty) setDraft(saved ?? null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [saved]);

  const slots = draft ? FORMATION_SLOTS[draft.formation] : [];
  const xiPlayers = useMemo(() => (draft ? draft.lineup.map((id) => players.get(id)!) : []), [draft, players]);

  if (!draft) return <p className="p-6 text-white/60">Kadro henüz oluşmadı.</p>;

  const idAt = (r: Ref) => (r.where === 'xi' ? draft.lineup[r.index] : draft.bench[r.index]);

  const swap = (a: Ref, b: Ref) => {
    const next = { ...draft, lineup: [...draft.lineup], bench: [...draft.bench] };
    const ida = idAt(a);
    const idb = idAt(b);
    (a.where === 'xi' ? next.lineup : next.bench)[a.index] = idb;
    (b.where === 'xi' ? next.lineup : next.bench)[b.index] = ida;
    // İlk 11'den çıkan oyuncu duran top görevlerinden de çıkar
    const xi = new Set(next.lineup);
    for (const k of ['captainId', 'penaltyId', 'freeKickId', 'cornerId'] as const) {
      if (!xi.has(next[k])) next[k] = next.lineup.find((id) => players.get(id)?.position !== 'GK') ?? next.lineup[0];
    }
    setDraft(next);
  };

  const tap = (r: Ref) => {
    if (!selected) return setSelected(r);
    if (selected.where !== r.where || selected.index !== r.index) swap(selected, r);
    setSelected(null);
  };

  const dragProps = (r: Ref) => ({
    draggable: true,
    onDragStart: (e: React.DragEvent) => e.dataTransfer.setData('text/plain', JSON.stringify(r)),
    onDragOver: (e: React.DragEvent) => e.preventDefault(),
    onDrop: (e: React.DragEvent) => {
      e.preventDefault();
      const from = JSON.parse(e.dataTransfer.getData('text/plain')) as Ref;
      swap(from, r);
      setSelected(null);
    },
  });

  const save = async () => {
    const res = await emit('team:setup', draft);
    setMsg(res.ok ? { ok: true, text: 'Kadro kaydedildi' } : { ok: false, text: res.error });
    setTimeout(() => setMsg(null), 2500);
  };

  const isSel = (r: Ref) => selected?.where === r.where && selected.index === r.index;
  const strength = Math.round(xiPlayers.reduce((s, p, i) => s + p.overall * positionFit(p.position, slots[i].role), 0) / 11);

  return (
    <div className="grid gap-5 lg:grid-cols-[1.2fr_1fr]">
      <section className="card p-4">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <select
            className="input !w-auto !py-2"
            value={draft.formation}
            onChange={(e) => setDraft({ ...draft, formation: e.target.value as FormationName, offsets: {} })}
          >
            {FORMATIONS.map((f) => (
              <option key={f}>{f}</option>
            ))}
          </select>
          <span className="text-sm text-white/60">
            Takım gücü: <b className="text-gold-400">{strength}</b>
          </span>
          <span className="flex-1" />
          <button className="btn-gold !py-2" disabled={!dirty} onClick={save}>
            Kaydet
          </button>
        </div>
        {msg && <p className={`mb-2 rounded-lg px-3 py-2 text-sm ${msg.ok ? 'bg-pitch-500/20 text-pitch-500' : 'bg-red-500/15 text-red-300'}`}>{msg.text}</p>}
        <p className="mb-2 text-xs text-white/40">Bir oyuncuya dokun, sonra yer değiştireceği oyuncuya dokun (bilgisayarda sürükleyip bırakabilirsin).</p>

        <div className="relative mx-auto aspect-[68/100] w-full max-w-md overflow-hidden rounded-2xl border border-white/20 bg-[repeating-linear-gradient(0deg,#23804a_0,#23804a_10%,#2a8f53_10%,#2a8f53_20%)]">
          <PitchLines />
          {slots.map((s, i) => {
            const p = xiPlayers[i];
            const fit = p ? positionFit(p.position, s.role) : 1;
            const r: Ref = { where: 'xi', index: i };
            return (
              <button
                key={i}
                {...dragProps(r)}
                onClick={() => tap(r)}
                className="absolute flex w-16 -translate-x-1/2 translate-y-1/2 flex-col items-center"
                style={{ left: `${s.y}%`, bottom: `${s.x}%` }}
              >
                <span
                  className={`grid h-11 w-11 place-items-center rounded-full border-2 bg-gradient-to-br title text-lg shadow-lg ${tier(p?.overall ?? 60).ring} ${tier(p?.overall ?? 60).text} ${
                    isSel(r) ? 'border-white ring-4 ring-white/50' : fit < 0.9 ? 'border-red-500' : 'border-night-950'
                  }`}
                >
                  {p?.overall}
                </span>
                <span className="mt-0.5 max-w-full truncate rounded bg-night-950/80 px-1 text-[10px] font-semibold">
                  {p?.shortName}
                  {draft.captainId === p?.id && ' (K)'}
                </span>
                <span className={`text-[10px] font-bold ${fit < 0.9 ? 'text-red-300' : 'text-white/80'}`}>
                  {POSITION_TR[s.role]}
                  {fit < 1 && ` ${Math.round(fit * 100)}%`}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      <section className="space-y-4">
        <div className="card p-4">
          <h2 className="title mb-2 text-lg">Yedekler</h2>
          <div className="space-y-1">
            {draft.bench.map((id, i) => {
              const p = players.get(id)!;
              const r: Ref = { where: 'bench', index: i };
              return (
                <div key={id} {...dragProps(r)}>
                  <PlayerRow
                    player={p}
                    active={isSel(r)}
                    onClick={() => tap(r)}
                    right={
                      <span
                        className="text-xs text-white/40 underline"
                        onClick={(e) => {
                          e.stopPropagation();
                          setInspect(p);
                        }}
                      >
                        kart
                      </span>
                    }
                  />
                </div>
              );
            })}
          </div>
        </div>
        <div className="card space-y-3 p-4">
          <h2 className="title text-lg">Görevler</h2>
          {(
            [
              ['captainId', 'Kaptan'],
              ['penaltyId', 'Penaltıcı'],
              ['freeKickId', 'Serbest vuruşçu'],
              ['cornerId', 'Korner kullanan'],
            ] as const
          ).map(([k, label]) => (
            <div key={k} className="grid grid-cols-[1fr_1.4fr] items-center gap-2">
              <span className="text-sm text-white/70">{label}</span>
              <select className="input !py-2" value={draft[k]} onChange={(e) => setDraft({ ...draft, [k]: e.target.value })}>
                {xiPlayers.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({POSITION_TR[p.position]})
                  </option>
                ))}
              </select>
            </div>
          ))}
        </div>
        {inspect && (
          <div className="fixed inset-0 z-40 grid place-items-center bg-black/70 p-4" onClick={() => setInspect(null)}>
            <PlayerCard player={inspect} />
          </div>
        )}
      </section>
    </div>
  );
}

export function PitchLines() {
  return (
    <svg viewBox="0 0 68 100" className="pointer-events-none absolute inset-0 h-full w-full" preserveAspectRatio="none">
      <g fill="none" stroke="rgba(255,255,255,0.55)" strokeWidth="0.4">
        <rect x="1" y="1" width="66" height="98" />
        <line x1="1" y1="50" x2="67" y2="50" />
        <circle cx="34" cy="50" r="9" />
        <rect x="14" y="1" width="40" height="16" />
        <rect x="24" y="1" width="20" height="6" />
        <rect x="14" y="83" width="40" height="16" />
        <rect x="24" y="93" width="20" height="6" />
      </g>
    </svg>
  );
}
