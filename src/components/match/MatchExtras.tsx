'use client';
// Canlı maçın görsel ekleri: baskı grafiği, şut haritası, oyuncu puanları.
import { useMemo, useState } from 'react';
import type { MatchEvent } from '@/engine/types';
import type { LiveEntry } from '@/lib/live';
import { POSITION_TR } from '@/shared/football';
import type { LiveRosterEntry } from '@/shared/live';
import { condColor } from './Pitch';
import { ratingColor, teamColor, threatOf, toHomeFrame } from './match-text';

export interface ShotSpot {
  key: string;
  x: number;
  y: number;
  side: 0 | 1;
  outcome: 'goal' | 'saved' | 'off' | 'blocked' | 'post';
  clock: number;
  xg: number;
  playerId?: string;
}

const OUTCOME: Record<string, ShotSpot['outcome']> = { GOAL: 'goal', SAVE: 'saved', SHOT_OFF: 'off', SHOT_BLOCKED: 'blocked', WOODWORK: 'post', PENALTY_MISS: 'saved' };

/** Şut sonuçlarını şut noktasıyla birlikte çıkarır (ev sahibi çerçevesi) */
export function shotSpots(events: MatchEvent[]): ShotSpot[] {
  const out: ShotSpot[] = [];
  events.forEach((e, i) => {
    const outcome = OUTCOME[e.type];
    if (!outcome || e.side === null) return;
    let src: MatchEvent | null = e;
    if (e.type === 'GOAL') {
      src = null;
      for (let j = i - 1; j >= Math.max(0, i - 4); j--) {
        const p = events[j];
        if (p.type === 'ATTACK' && p.playerId === e.playerId && p.x !== undefined) { src = p; break; }
        if (p.type === 'PENALTY') { src = { ...e, x: 88, y: 50 }; break; }
      }
      src ??= { ...e, x: 86, y: 50 };
    }
    const pos = toHomeFrame({ ...src, side: e.side });
    if (!pos) return;
    out.push({ key: `${i}`, x: pos.x, y: pos.y, side: e.side, outcome, clock: e.clock, xg: e.xg ?? src.xg ?? 0.08, playerId: e.playerId });
  });
  return out;
}

const BIN = 180; // 3 oyun dakikası

/** Baskı grafiği: her 3 dakikada hangi takım ne kadar tehlike yarattı */
export function Momentum({ events, clock, mySide, homeName, awayName }: { events: MatchEvent[]; clock: number; mySide: 0 | 1 | null; homeName: string; awayName: string }) {
  const data = useMemo(() => {
    const bins = Math.max(30, Math.ceil(clock / BIN));
    const v: [number[], number[]] = [new Array(bins).fill(0), new Array(bins).fill(0)];
    const goals: { bin: number; side: 0 | 1 }[] = [];
    let half = 0;
    for (const e of events) {
      if (e.type === 'HALFTIME') half = Math.floor(e.clock / BIN);
      if (e.side === null) continue;
      const b = Math.min(bins - 1, Math.floor(e.clock / BIN));
      v[e.side][b] += threatOf(e);
      if (e.type === 'GOAL') goals.push({ bin: b, side: e.side });
    }
    const max = Math.max(3, ...v[0], ...v[1]);
    return { bins, v, max, goals, half };
  }, [events, clock]);
  const W = 300;
  const H = 56;
  const bw = W / data.bins;
  const now = Math.min(W, (clock / BIN) * bw);
  const c0 = teamColor(0, mySide);
  const c1 = teamColor(1, mySide);
  const last10 = (side: 0 | 1) => {
    const from = Math.max(0, Math.floor((clock - 600) / BIN));
    return data.v[side].slice(from, Math.floor(clock / BIN) + 1).reduce((s, x) => s + x, 0);
  };
  const l0 = last10(0);
  const l1 = last10(1);
  const lead = l0 + l1 < 1 ? null : l0 > l1 * 1.3 ? 0 : l1 > l0 * 1.3 ? 1 : null;
  return (
    <div className="card p-3">
      <div className="mb-1 flex items-center justify-between text-xs">
        <span className="font-semibold text-white/80">Baskı grafiği</span>
        <span className="text-white/60">
          {lead === null ? 'Son 10 dakika dengeli' : <>Son 10 dakikada baskı: <b style={{ color: lead === 0 ? c0 : c1 }}>{lead === 0 ? homeName : awayName}</b></>}
        </span>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="h-14 w-full" preserveAspectRatio="none">
        <rect width={W} height={H} fill="rgba(255,255,255,0.03)" rx="3" />
        {data.half > 0 && <line x1={data.half * bw} y1="0" x2={data.half * bw} y2={H} stroke="rgba(255,255,255,0.25)" strokeDasharray="2 2" />}
        {data.v[0].map((val, i) => {
          const h = (val / data.max) * (H / 2 - 3);
          return h > 0 ? <rect key={`h${i}`} x={i * bw + 0.6} y={H / 2 - h} width={bw - 1.2} height={h} fill={c0} rx="1" /> : null;
        })}
        {data.v[1].map((val, i) => {
          const h = (val / data.max) * (H / 2 - 3);
          return h > 0 ? <rect key={`a${i}`} x={i * bw + 0.6} y={H / 2} width={bw - 1.2} height={h} fill={c1} rx="1" /> : null;
        })}
        <line x1="0" y1={H / 2} x2={W} y2={H / 2} stroke="rgba(255,255,255,0.3)" strokeWidth="0.5" />
        {data.goals.map((g, i) => (
          <text key={i} x={g.bin * bw + bw / 2} y={g.side === 0 ? 8 : H - 2} textAnchor="middle" fontSize="7">⚽</text>
        ))}
        <line x1={now} y1="0" x2={now} y2={H} stroke="#f6c453" strokeWidth="1" />
      </svg>
      <div className="mt-0.5 flex justify-between text-[10px] text-white/40">
        <span>0&apos;</span>
        <span>
          <span style={{ color: c0 }}>▲ {homeName}</span> · <span style={{ color: c1 }}>▼ {awayName}</span>
        </span>
        <span>90&apos;</span>
      </div>
    </div>
  );
}

/** Şut haritası: kendi takımın sağa, rakip sola hücum eder */
export function ShotMap({ spots, mySide, homeName, awayName }: { spots: ShotSpot[]; mySide: 0 | 1 | null; homeName: string; awayName: string }) {
  const W = 105;
  const H = 68;
  const mirror = mySide === 1;
  const sx = (x: number) => (mirror ? 100 - x : x) * (W / 100);
  const sy = (y: number) => (mirror ? 100 - y : y) * (H / 100);
  const count = (side: 0 | 1, f: (s: ShotSpot) => boolean) => spots.filter((s) => s.side === side && f(s)).length;
  return (
    <div>
      <p className="label">Şut haritası</p>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full rounded-xl border border-white/10">
        <rect width={W} height={H} fill="#1d6b3f" />
        <g fill="none" stroke="rgba(255,255,255,0.45)" strokeWidth="0.3">
          <rect x="0.5" y="0.5" width={W - 1} height={H - 1} />
          <line x1={W / 2} y1="0.5" x2={W / 2} y2={H - 0.5} />
          <circle cx={W / 2} cy={H / 2} r="9.15" />
          <rect x="0.5" y="13.8" width="16.5" height="40.3" />
          <rect x={W - 17} y="13.8" width="16.5" height="40.3" />
          <rect x="0.5" y="24.8" width="5.5" height="18.3" />
          <rect x={W - 6} y="24.8" width="5.5" height="18.3" />
        </g>
        {spots.map((s) => {
          const color = s.outcome === 'goal' ? '#f6c453' : teamColor(s.side, mySide);
          const r = 1 + Math.sqrt(s.xg) * 4;
          const solid = s.outcome === 'goal' || s.outcome === 'saved';
          return <circle key={s.key} cx={sx(s.x)} cy={sy(s.y)} r={r} fill={solid ? color : 'none'} fillOpacity={solid ? 0.85 : 0} stroke={color} strokeWidth="0.5" />;
        })}
      </svg>
      <div className="mt-1 flex justify-between gap-2 text-[11px] text-white/60">
        {([0, 1] as const).map((side) => (
          <span key={side} style={{ color: teamColor(side, mySide) }}>
            {side === 0 ? homeName : awayName}: {count(side, () => true)} şut · {count(side, (s) => s.outcome === 'goal' || s.outcome === 'saved')} isabetli
          </span>
        ))}
      </div>
      <p className="mt-1 text-[10px] text-white/40">Daire büyüdükçe gol ihtimali artar. Dolu: gol (sarı) veya kaleciye giden şut. Boş: dışarı, direk veya blok.</p>
    </div>
  );
}

const ROLE_ORDER = ['GK', 'RB', 'CB', 'LB', 'DM', 'CM', 'AM', 'RW', 'LW', 'ST'];

/** Oyuncular: canlı puanlar ve maç içi istatistikler */
export function PlayersPanel({ entry, mySide }: { entry: LiveEntry; mySide: 0 | 1 | null }) {
  const [open, setOpen] = useState<string | null>(null);
  const roster = entry.view.roster ?? [];
  if (!roster.length) return <p className="text-sm text-white/50">Oyuncu bilgisi yükleniyor…</p>;
  const best = [...roster].sort((a, b) => b.rating - a.rating)[0];
  const order: (0 | 1)[] = mySide === 1 ? [1, 0] : [0, 1];
  return (
    <div className="space-y-4">
      {best && (
        <div className="flex items-center gap-2 rounded-xl bg-gold-400/10 px-3 py-2 text-sm">
          <span>⭐</span>
          <span className="flex-1">Şu an maçın en iyisi: <b>{best.shortName}</b></span>
          <RatingBadge r={best.rating} />
        </div>
      )}
      {order.map((side) => {
        const list = roster
          .filter((p) => p.team === side)
          .sort((a, b) => Number(b.onPitch) - Number(a.onPitch) || ROLE_ORDER.indexOf(a.role) - ROLE_ORDER.indexOf(b.role));
        return (
          <div key={side}>
            <p className="mb-1 flex items-center gap-2 text-sm font-bold">
              <span className="h-3 w-3 rounded-full" style={{ background: teamColor(side, mySide) }} />
              {side === 0 ? entry.view.homeName : entry.view.awayName}
            </p>
            <ul className="space-y-1">
              {list.map((p) => (
                <li key={p.id}>
                  <button onClick={() => setOpen(open === p.id ? null : p.id)} className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-white/5 ${p.onPitch ? '' : 'opacity-50'}`}>
                    <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full text-[11px] font-bold" style={{ background: teamColor(side, mySide) }}>{p.num}</span>
                    <span className="w-8 shrink-0 text-[11px] text-white/50">{POSITION_TR[p.role]}</span>
                    <span className="min-w-0 flex-1 truncate">
                      {p.shortName}
                      <span className="ml-1.5 text-xs">
                        {'⚽'.repeat(p.goals)}
                        {p.assists > 0 && `🅰️${p.assists > 1 ? p.assists : ''}`}
                        {p.yellow > 0 && '🟨'}
                        {p.red > 0 && '🟥'}
                        {p.injured && '🚑'}
                        {!p.onPitch && !p.red && '↩️'}
                      </span>
                    </span>
                    {p.onPitch && <span className="h-1.5 w-8 shrink-0 overflow-hidden rounded bg-white/10"><span className="block h-full" style={{ width: `${p.cond * 100}%`, background: condColor(p.cond) }} /></span>}
                    <RatingBadge r={p.rating} />
                  </button>
                  {open === p.id && <PlayerStats p={p} />}
                </li>
              ))}
            </ul>
          </div>
        );
      })}
      <p className="text-[10px] text-white/40">Puanlar maç içindeki katkıya göre canlı hesaplanır (6.0 ortalama). Satıra dokun: ayrıntılı istatistik.</p>
    </div>
  );
}

function RatingBadge({ r }: { r: number }) {
  return <span className="w-9 shrink-0 rounded-md py-0.5 text-center text-xs font-bold tabular-nums text-white" style={{ background: ratingColor(r) }}>{r.toFixed(1)}</span>;
}

function PlayerStats({ p }: { p: LiveRosterEntry }) {
  const rows: [string, string | number][] = p.role === 'GK'
    ? [['Dakika', p.minutes], ['Kurtarış', p.saves], ['Pas', `${p.passes} (%${p.passPct})`], ['Top kapma', p.tackles]]
    : [
        ['Dakika', p.minutes],
        ['Gol / Asist', `${p.goals} / ${p.assists}`],
        ['Şut (isabetli)', `${p.shots} (${p.shotsOnTarget})`],
        ['Pas', `${p.passes} (%${p.passPct})`],
        ['Kilit pas', p.keyPasses],
        ['Başarılı çalım', p.dribblesWon],
        ['Top kapma', p.tackles],
        ['Kondisyon', `%${Math.round(p.cond * 100)}`],
      ];
  return (
    <div className="mx-2 mb-1 grid grid-cols-2 gap-x-4 gap-y-0.5 rounded-lg bg-night-900/70 px-3 py-2 text-xs sm:grid-cols-4">
      {rows.map(([k, v]) => (
        <div key={k} className="flex justify-between gap-2">
          <span className="text-white/50">{k}</span>
          <b className="tabular-nums">{v}</b>
        </div>
      ))}
      {p.injured && <p className="col-span-full text-red-300">🚑 Sakat</p>}
    </div>
  );
}
