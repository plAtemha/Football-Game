'use client';
// Profesyonel futbolcu kartı: reyting, mevki, yaş, değer ve 8 özellik.
import { ATTRIBUTE_TR, POSITION_TR, type Attributes, type Player } from '@/shared/football';
import { formatMoney } from '@/shared/settings';

const FLAG: Record<string, string> = { TR: '🇹🇷', BR: '🇧🇷', ES: '🇪🇸', FR: '🇫🇷', DE: '🇩🇪', IT: '🇮🇹', EN: '🏴', NL: '🇳🇱', AR: '🇦🇷', PT: '🇵🇹', AF: '🌍' };

export function tier(overall: number) {
  if (overall >= 85) return { ring: 'from-gold-400 via-amber-200 to-flame-500', text: 'text-night-950', label: 'Elit' };
  if (overall >= 78) return { ring: 'from-gold-400 to-amber-600', text: 'text-night-950', label: 'Altın' };
  if (overall >= 70) return { ring: 'from-slate-200 to-slate-400', text: 'text-night-950', label: 'Gümüş' };
  return { ring: 'from-amber-700 to-amber-900', text: 'text-white', label: 'Bronz' };
}

export function attrColor(v: number) {
  if (v >= 85) return 'bg-pitch-500';
  if (v >= 75) return 'bg-lime-400';
  if (v >= 65) return 'bg-gold-400';
  if (v >= 50) return 'bg-flame-500';
  return 'bg-red-500';
}

const ORDER: (keyof Attributes)[] = ['pace', 'shooting', 'passing', 'dribbling', 'defending', 'physical', 'stamina', 'goalkeeping'];

export function PlayerCard({ player, size = 'lg' }: { player: Player; size?: 'lg' | 'md' }) {
  const t = tier(player.overall);
  return (
    <div className={`rounded-3xl bg-gradient-to-br p-[3px] shadow-2xl shadow-black/50 ${t.ring} ${size === 'lg' ? 'w-full max-w-sm' : 'w-full max-w-xs'}`}>
      <div className="rounded-[22px] bg-gradient-to-b from-night-700 to-night-900 p-5">
        <div className="flex items-start justify-between">
          <div className="text-center">
            <p className="title text-5xl leading-none text-gold-400">{player.overall}</p>
            <p className="title mt-1 text-lg text-white/80">{POSITION_TR[player.position]}</p>
          </div>
          <div className="text-right text-sm text-white/60">
            <p className="text-2xl">{FLAG[player.nationality] ?? '🏳️'}</p>
            <p>{player.age} yaş</p>
            <p className={`mt-1 inline-block rounded-md bg-gradient-to-r px-2 py-0.5 text-xs font-bold ${t.ring} ${t.text}`}>{t.label}</p>
          </div>
        </div>
        <p className="title mt-3 truncate text-3xl text-white">{player.name}</p>
        <p className="text-sm text-white/50">Piyasa değeri: <span className="font-semibold text-gold-400">{formatMoney(player.value)}</span></p>
        <div className="mt-4 grid grid-cols-2 gap-x-5 gap-y-2">
          {ORDER.map((k) => (
            <div key={k}>
              <div className="flex justify-between text-xs">
                <span className="text-white/60">{ATTRIBUTE_TR[k]}</span>
                <span className="font-bold">{player.attrs[k]}</span>
              </div>
              <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-white/10">
                <div className={`h-full rounded-full ${attrColor(player.attrs[k])}`} style={{ width: `${player.attrs[k]}%` }} />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/** Listelerde kullanılan küçük satır */
export function PlayerRow({ player, right, onClick, active }: { player: Player; right?: React.ReactNode; onClick?: () => void; active?: boolean }) {
  const t = tier(player.overall);
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex w-full items-center gap-3 rounded-xl border px-3 py-2 text-left transition ${active ? 'border-gold-400 bg-gold-400/10' : 'border-white/5 bg-night-900/60 hover:bg-night-700/60'}`}
    >
      <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-gradient-to-br title text-lg ${t.ring} ${t.text}`}>{player.overall}</span>
      <span className="w-10 shrink-0 text-xs font-bold text-white/60">{POSITION_TR[player.position]}</span>
      <span className="min-w-0 flex-1 truncate font-medium">{player.name}</span>
      {right}
    </button>
  );
}
