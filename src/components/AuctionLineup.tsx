'use client';
// Açık artırmada sağdaki ilk 11 paneli: seçilen dizilişin mevkileri, alınan oyuncularla dolar; eksik mevkiler kırmızı.
import { useState } from 'react';
import { emit } from '@/lib/socket';
import { FORMATIONS, POSITION_TR, type FormationName, type Player } from '@/shared/football';
import { canUseFormation, fillSlots, formationNeeds, groupCounts, GROUP_NAME_TR, GROUPS } from '@/shared/squad-rules';

export function AuctionLineup({ formation, squad, squadSize }: { formation: FormationName; squad: Player[]; squadSize: number }) {
  const [err, setErr] = useState<string | null>(null);
  const { slots, extras } = fillSlots(formation, squad);
  const need = formationNeeds(formation);
  const have = groupCounts(squad.map((p) => p.position));
  const missing = slots.filter((s) => !s.player).length;
  const benchSlots = Math.max(0, squadSize - 11);

  const change = async (f: FormationName) => {
    setErr(null);
    const res = await emit('auction:formation', { formation: f });
    if (!res.ok) setErr(res.error);
  };

  return (
    <div className="card p-4">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h2 className="title text-lg">İlk 11</h2>
        <select className="input !w-auto !py-1.5 text-sm" value={formation} onChange={(e) => change(e.target.value as FormationName)}>
          {FORMATIONS.map((f) => (
            <option key={f} value={f} disabled={!canUseFormation(f, squad.map((p) => p.position), squadSize)}>
              {f}
            </option>
          ))}
        </select>
      </div>

      <div className="mb-3 grid grid-cols-4 gap-1 text-center text-[11px] font-semibold">
        {GROUPS.map((g) => {
          const ok = have[g] >= need[g];
          return (
            <div key={g} className={`rounded-lg px-1 py-1 ${ok ? 'bg-pitch-500/15 text-pitch-500' : 'bg-red-500/15 text-red-300'}`}>
              <div>{GROUP_NAME_TR[g]}</div>
              <div className="tabular-nums">{Math.min(have[g], need[g])}/{need[g]}</div>
            </div>
          );
        })}
      </div>

      {/* Dikey saha: hücum yukarı doğru */}
      <div className="relative aspect-[4/5] w-full overflow-hidden rounded-xl border border-white/15 bg-[repeating-linear-gradient(0deg,#23804a_0_10%,#2a8f53_10%_20%)]">
        <div className="absolute inset-x-[22%] top-0 h-[14%] border-x border-b border-white/40" />
        <div className="absolute inset-x-[22%] bottom-0 h-[14%] border-x border-t border-white/40" />
        <div className="absolute inset-x-0 top-1/2 border-t border-white/40" />
        {slots.map((s, i) => (
          <div
            key={i}
            className="absolute flex w-[23%] -translate-x-1/2 -translate-y-1/2 flex-col items-center"
            style={{ left: `${s.y}%`, top: `${92 - ((s.x - 4) / 70) * 80}%` }}
          >
            <div
              className={`grid h-8 w-8 place-items-center rounded-full border-2 text-[10px] font-bold ${
                s.player ? 'border-white bg-blue-700 text-white' : 'animate-pulse border-red-400 border-dashed bg-red-600/70 text-white'
              }`}
            >
              {s.player ? s.player.overall : POSITION_TR[s.role]}
            </div>
            <div className={`mt-0.5 max-w-full truncate rounded px-1 text-[10px] font-semibold leading-tight ${s.player ? 'bg-black/50 text-white' : 'bg-red-600/90 text-white'}`}>
              {s.player ? s.player.shortName.split(' ').pop() : `${POSITION_TR[s.role]} eksik`}
            </div>
          </div>
        ))}
      </div>

      <p className={`mt-2 text-xs ${missing ? 'text-red-300' : 'text-pitch-500'}`}>
        {missing
          ? `${missing} mevki boş. Kırmızı mevkiler dolmadan kadron tamamlanamaz; kalan bütçenin bir kısmı bunlar için ayrılır.`
          : 'İlk 11 tamam! Her mevki dolu.'}
      </p>
      {err && <p className="mt-2 rounded-lg bg-red-500/15 px-3 py-2 text-xs text-red-300">{err}</p>}

      {benchSlots > 0 && (
        <div className="mt-3">
          <p className="label">Yedekler ({extras.length}/{benchSlots})</p>
          <div className="flex flex-wrap gap-1">
            {extras.map((p) => (
              <span key={p.id} className="rounded-full bg-white/10 px-2 py-0.5 text-[11px]">
                {POSITION_TR[p.position]} · {p.shortName.split(' ').pop()} {p.overall}
              </span>
            ))}
            {Array.from({ length: Math.max(0, benchSlots - extras.length) }, (_, i) => (
              <span key={`e${i}`} className="rounded-full border border-dashed border-white/20 px-2 py-0.5 text-[11px] text-white/40">boş</span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
