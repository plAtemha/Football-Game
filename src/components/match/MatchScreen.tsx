'use client';
// Canlı maç ekranı: skor tabelası, taktik tahtası, maç anlatımı, istatistik, taktik ayarları, oyuncu değişikliği, kritik kararlar.
import { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { emit } from '@/lib/socket';
import { eventLabels, minuteLabel, type LiveEntry } from '@/lib/live';
import { POSITION_TR } from '@/shared/football';
import type { MatchPrivate } from '@/shared/live';
import type { Tactics } from '@/shared/team';
import { condColor, Pitch } from './Pitch';

const ICON: Record<string, string> = {
  GOAL: '⚽', YELLOW: '🟨', RED: '🟥', SUB: '🔁', CORNER: '🚩', SAVE: '🧤', SHOT_BLOCKED: '🛡️', SHOT_OFF: '💨',
  FOUL: '⚠️', PENALTY: '🎯', PENALTY_MISS: '🧤', FREE_KICK: '🎯', OFFSIDE: '🚫', TACKLE: '🦶', INTERCEPTION: '✋',
  DRIBBLE: '💫', COUNTER: '⚡', THROUGH_BALL: '🎯', CROSS: '↗️', CLEARANCE: '🧹', KICKOFF: '▶️', HALFTIME: '⏸️',
  FULLTIME: '🏁', TACTIC: '📋', DECISION: '🧠', ATTACK: '➡️', BUILDUP: '🔄',
};
const QUIET = new Set(['BUILDUP', 'ATTACK']);

type Panel = 'anlatim' | 'istatistik' | 'taktik' | 'degisiklik';

export function MatchScreen({ entry, priv, meId }: { entry: LiveEntry; priv: MatchPrivate | null; meId: string }) {
  const { view, events } = entry;
  const mySide: 0 | 1 | null = view.homeId === meId ? 0 : view.awayId === meId ? 1 : null;
  const [panel, setPanel] = useState<Panel>('anlatim');
  const [selected, setSelected] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const now = useTick(entry.skew);

  const send = async (event: string, payload: unknown) => {
    setErr(null);
    const res = await emit(event, payload);
    if (!res.ok) {
      setErr(res.error);
      setTimeout(() => setErr(null), 3500);
    }
    return res.ok;
  };

  const breakLeft = view.breakUntil ? Math.max(0, Math.ceil((view.breakUntil - now) / 1000)) : 0;
  const label = minuteLabel(view.clock, view.half);

  return (
    <div className="space-y-3">
      <Scoreboard entry={entry} label={label} breakLeft={breakLeft} mySide={mySide} />

      <AnimatePresence>
        {priv?.decision && !view.finished && (
          <DecisionCard key={priv.decision.id} priv={priv} clock={view.clock} factor={view.factor} onPick={(optionId) => send('match:decision', { fixtureId: view.fixtureId, decisionId: priv.decision!.id, optionId })} />
        )}
      </AnimatePresence>
      {err && <p className="rounded-lg bg-red-500/15 px-3 py-2 text-sm text-red-300">{err}</p>}

      <div className="grid gap-3 xl:grid-cols-[1.5fr_1fr]">
        <div className="space-y-2">
          <Pitch
            view={view}
            priv={priv}
            mySide={mySide}
            selectedId={selected}
            onSelect={setSelected}
            onMove={(id, dx, dy) => priv && send('match:offsets', { fixtureId: view.fixtureId, offsets: { ...priv.offsets, [id]: { dx, dy } } })}
          />
          {mySide !== null && priv && <Presets priv={priv} onApply={(t, o) => send('match:offsets', { fixtureId: view.fixtureId, offsets: o }).then(() => t && send('match:tactics', { fixtureId: view.fixtureId, tactics: t }))} />}
          <SelectedInfo entry={entry} selected={selected} mySide={mySide} priv={priv} onMark={(markerId, targetId) => priv && send('match:tactics', { fixtureId: view.fixtureId, tactics: { ...priv.tactics, marking: markerId ? { markerId, targetId } : null } })} />
        </div>

        <div>
          <div className="mb-2 grid grid-cols-4 gap-1 rounded-xl bg-night-900 p-1 text-xs font-semibold">
            {(
              [
                ['anlatim', 'Anlatım'],
                ['istatistik', 'İstatistik'],
                ['taktik', 'Taktik'],
                ['degisiklik', 'Değişiklik'],
              ] as const
            ).map(([id, text]) => (
              <button key={id} onClick={() => setPanel(id)} className={`rounded-lg py-2 ${panel === id ? 'bg-gold-400 text-night-950' : 'text-white/60'}`}>
                {text}
              </button>
            ))}
          </div>
          <div className="card max-h-[560px] overflow-y-auto p-3">
            {panel === 'anlatim' && <Commentary events={events} />}
            {panel === 'istatistik' && <Stats entry={entry} />}
            {panel === 'taktik' && (mySide !== null && priv ? <TacticsPanel priv={priv} entry={entry} onChange={(t) => send('match:tactics', { fixtureId: view.fixtureId, tactics: t })} /> : <p className="text-sm text-white/50">Bu maçta teknik direktör değilsin.</p>)}
            {panel === 'degisiklik' && (mySide !== null && priv ? <Subs priv={priv} entry={entry} onSub={(o, i) => send('match:sub', { fixtureId: view.fixtureId, outId: o, inId: i })} /> : <p className="text-sm text-white/50">Bu maçta teknik direktör değilsin.</p>)}
          </div>
        </div>
      </div>
    </div>
  );
}

function useTick(skew: number) {
  const [now, setNow] = useState(() => Date.now() + skew);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now() + skew), 500);
    return () => clearInterval(t);
  }, [skew]);
  return now;
}

function Scoreboard({ entry, label, breakLeft, mySide }: { entry: LiveEntry; label: string; breakLeft: number; mySide: 0 | 1 | null }) {
  const { view } = entry;
  return (
    <div className="card overflow-hidden">
      <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 px-4 py-3">
        <div className={`truncate text-right title text-xl sm:text-2xl ${mySide === 0 ? 'text-gold-400' : ''}`}>{view.homeName}</div>
        <div className="text-center">
          <motion.div key={view.score.join('-')} initial={{ scale: 1.4 }} animate={{ scale: 1 }} className="title text-4xl tabular-nums sm:text-5xl">
            {view.score[0]} - {view.score[1]}
          </motion.div>
          <div className={`text-sm font-bold ${view.finished ? 'text-white/60' : breakLeft ? 'text-flame-500' : 'text-pitch-500'}`}>
            {view.finished ? 'Maç bitti' : breakLeft ? `Devre arası · ${breakLeft}s` : `● ${label}`}
          </div>
        </div>
        <div className={`truncate title text-xl sm:text-2xl ${mySide === 1 ? 'text-gold-400' : ''}`}>{view.awayName}</div>
      </div>
      <div className="flex h-1.5">
        <div className="bg-blue-600 transition-all duration-700" style={{ width: `${view.stats[0].possession}%` }} />
        <div className="flex-1 bg-red-600" />
      </div>
      <div className="flex justify-between px-4 py-1 text-xs text-white/50">
        <span>Topla oynama %{view.stats[0].possession}</span>
        <span>%{view.stats[1].possession}</span>
      </div>
    </div>
  );
}

function Commentary({ events }: { events: LiveEntry['events'] }) {
  const labels = useMemo(() => eventLabels(events), [events]);
  const rows = events.map((e, i) => ({ e, label: labels[i] })).filter(({ e }) => !QUIET.has(e.type) || true);
  return (
    <ul className="space-y-1.5">
      <AnimatePresence initial={false}>
        {[...rows].reverse().slice(0, 80).map(({ e, label }) => (
          <motion.li
            key={`${e.clock}-${e.type}-${e.text}`}
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            className={`flex gap-2 rounded-lg px-2 py-1.5 text-sm ${e.type === 'GOAL' ? 'bg-gold-400/15 font-bold text-gold-400' : e.type === 'RED' ? 'bg-red-500/15' : QUIET.has(e.type) ? 'text-white/45' : ''}`}
          >
            <span className="w-11 shrink-0 text-xs font-bold text-white/50">{label}</span>
            <span className="shrink-0">{ICON[e.type] ?? '•'}</span>
            <span>{e.text}</span>
          </motion.li>
        ))}
      </AnimatePresence>
    </ul>
  );
}

function Stats({ entry }: { entry: LiveEntry }) {
  const [h, a] = entry.view.stats;
  const rows: [string, number, number, boolean?][] = [
    ['Topla oynama %', h.possession, a.possession],
    ['Şut', h.shots, a.shots],
    ['İsabetli şut', h.shotsOnTarget, a.shotsOnTarget],
    ['Beklenen gol (xG)', h.xg, a.xg],
    ['Korner', h.corners, a.corners],
    ['Faul', h.fouls, a.fouls],
    ['Ofsayt', h.offsides, a.offsides],
    ['Sarı kart', h.yellow, a.yellow],
    ['Kırmızı kart', h.red, a.red],
    ['Pas isabeti %', h.passAccuracy, a.passAccuracy],
    ['Sahadaki oyuncu', h.playersOnPitch, a.playersOnPitch],
  ];
  return (
    <div className="space-y-3">
      <div className="flex justify-between text-sm font-bold">
        <span className="text-blue-400">{entry.view.homeName}</span>
        <span className="text-red-400">{entry.view.awayName}</span>
      </div>
      {rows.map(([name, x, y]) => {
        const total = x + y || 1;
        return (
          <div key={name}>
            <div className="flex justify-between text-sm">
              <span className="font-bold tabular-nums">{x}</span>
              <span className="text-white/60">{name}</span>
              <span className="font-bold tabular-nums">{y}</span>
            </div>
            <div className="mt-1 flex h-1.5 gap-0.5">
              <div className="flex flex-1 justify-end overflow-hidden rounded-l bg-white/5"><div className="bg-blue-600" style={{ width: `${(x / total) * 100}%` }} /></div>
              <div className="flex-1 overflow-hidden rounded-r bg-white/5"><div className="bg-red-600" style={{ width: `${(y / total) * 100}%` }} /></div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

const DIALS: { key: 'mentality' | 'pressing' | 'width' | 'tempo' | 'defensiveLine'; label: string; low: string; high: string }[] = [
  { key: 'mentality', label: 'Hücum anlayışı', low: 'Savunmacı', high: 'Bütün hatlarla hücum' },
  { key: 'pressing', label: 'Pres seviyesi', low: 'Bekle', high: 'Ön alan presi' },
  { key: 'width', label: 'Oyun genişliği', low: 'Dar', high: 'Çok geniş' },
  { key: 'tempo', label: 'Tempo', low: 'Yavaş', high: 'Çok hızlı' },
  { key: 'defensiveLine', label: 'Savunma çizgisi', low: 'Geride', high: 'Önde' },
];

function TacticsPanel({ priv, entry, onChange }: { priv: MatchPrivate; entry: LiveEntry; onChange: (t: Tactics) => void }) {
  const t = priv.tactics;
  const mySide = priv.side;
  const mine = entry.view.players.filter((p) => p.team === mySide && p.role !== 'GK');
  const opp = entry.view.players.filter((p) => p.team !== mySide && p.role !== 'GK');
  return (
    <div className="space-y-4">
      {DIALS.map((d) => (
        <div key={d.key}>
          <div className="flex justify-between text-sm">
            <span className="font-semibold">{d.label}</span>
            <span className="text-gold-400">{t[d.key] > 0 ? `+${t[d.key]}` : t[d.key]}</span>
          </div>
          <input type="range" min={-2} max={2} step={1} value={t[d.key]} onChange={(e) => onChange({ ...t, [d.key]: Number(e.target.value) })} className="w-full accent-[#f6c453]" />
          <div className="flex justify-between text-[10px] text-white/40"><span>{d.low}</span><span>{d.high}</span></div>
        </div>
      ))}
      <div className="grid grid-cols-2 gap-2">
        <label className="text-sm">
          <span className="label">Pas tarzı</span>
          <select className="input !py-2" value={t.passing} onChange={(e) => onChange({ ...t, passing: e.target.value as Tactics['passing'] })}>
            <option value="kisa">Kısa pas</option>
            <option value="karma">Karma</option>
            <option value="direkt">Direkt / uzun</option>
          </select>
        </label>
        <label className="text-sm">
          <span className="label">Savunma anlayışı</span>
          <select className="input !py-2" value={t.defensiveStyle} onChange={(e) => onChange({ ...t, defensiveStyle: e.target.value as Tactics['defensiveStyle'] })}>
            <option value="normal">Normal</option>
            <option value="sert">Sert</option>
          </select>
        </label>
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={t.counter} onChange={(e) => onChange({ ...t, counter: e.target.checked })} className="h-4 w-4 accent-[#f6c453]" />
        Kontra atak odaklı oyna
      </label>
      <div>
        <p className="label">Özel markaj</p>
        <div className="grid grid-cols-2 gap-2">
          <select className="input !py-2" value={t.marking?.markerId ?? ''} onChange={(e) => onChange({ ...t, marking: e.target.value && t.marking ? { ...t.marking, markerId: e.target.value } : e.target.value ? { markerId: e.target.value, targetId: opp[0]?.id ?? '' } : null })}>
            <option value="">Markaj yok</option>
            {mine.map((p) => <option key={p.id} value={p.id}>{p.shortName}</option>)}
          </select>
          <select className="input !py-2" disabled={!t.marking} value={t.marking?.targetId ?? ''} onChange={(e) => t.marking && onChange({ ...t, marking: { ...t.marking, targetId: e.target.value } })}>
            {opp.map((p) => <option key={p.id} value={p.id}>{p.shortName} ({POSITION_TR[p.role]})</option>)}
          </select>
        </div>
      </div>
    </div>
  );
}

function Subs({ priv, entry, onSub }: { priv: MatchPrivate; entry: LiveEntry; onSub: (outId: string, inId: string) => Promise<boolean> }) {
  const [out, setOut] = useState<string | null>(null);
  const [inn, setInn] = useState<string | null>(null);
  const mine = entry.view.players.filter((p) => p.team === priv.side);
  return (
    <div className="space-y-3">
      <p className="text-sm text-white/60">Kalan değişiklik hakkı: <b className="text-gold-400">{priv.subsLeft}</b></p>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <p className="label">Çıkacak</p>
          <div className="space-y-1">
            {mine.map((p) => (
              <button key={p.id} onClick={() => setOut(p.id)} className={`flex w-full items-center gap-2 rounded-lg border px-2 py-1.5 text-left text-xs ${out === p.id ? 'border-gold-400 bg-gold-400/10' : 'border-white/10'}`}>
                <span className="w-5 font-bold">{p.num}</span>
                <span className="flex-1 truncate">{p.shortName}</span>
                <span className="h-1.5 w-8 overflow-hidden rounded bg-white/10"><span className="block h-full" style={{ width: `${p.cond * 100}%`, background: condColor(p.cond) }} /></span>
              </button>
            ))}
          </div>
        </div>
        <div>
          <p className="label">Girecek (yedekler)</p>
          <div className="space-y-1">
            {priv.bench.map((b) => (
              <button key={b.id} onClick={() => setInn(b.id)} className={`flex w-full items-center gap-2 rounded-lg border px-2 py-1.5 text-left text-xs ${inn === b.id ? 'border-gold-400 bg-gold-400/10' : 'border-white/10'}`}>
                <span className="w-7 font-bold text-white/60">{POSITION_TR[b.position]}</span>
                <span className="flex-1 truncate">{b.shortName}</span>
                <span className="font-bold">{b.overall}</span>
              </button>
            ))}
          </div>
        </div>
      </div>
      <button
        className="btn-gold w-full"
        disabled={!out || !inn || priv.subsLeft <= 0}
        onClick={async () => {
          if (out && inn && (await onSub(out, inn))) {
            setOut(null);
            setInn(null);
          }
        }}
      >
        Değişikliği yap
      </button>
    </div>
  );
}

function DecisionCard({ priv, clock, factor, onPick }: { priv: MatchPrivate; clock: number; factor: number; onPick: (id: string) => void }) {
  const d = priv.decision!;
  const left = Math.max(0, Math.round((d.expiresAt - clock) / factor));
  return (
    <motion.div initial={{ opacity: 0, y: -16, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -16 }} className="card border-gold-400/60 bg-gradient-to-br from-night-700 to-night-800 p-4 shadow-2xl shadow-gold-400/10">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.25em] text-gold-400">Kritik an · karar ver</p>
          <h3 className="title text-2xl">{d.title}</h3>
          <p className="text-sm text-white/70">{d.description}</p>
        </div>
        <span className="title text-3xl tabular-nums text-flame-500">{left}s</span>
      </div>
      <div className="mt-3 grid gap-2 sm:grid-cols-2">
        {d.options.map((o) => (
          <button key={o.id} onClick={() => onPick(o.id)} className={`rounded-xl border px-3 py-2 text-left transition active:scale-[0.98] ${o.id === 'keep' ? 'border-white/10 bg-white/5 text-white/70' : 'border-gold-400/40 bg-gold-400/10 hover:bg-gold-400/20'}`}>
            <p className="font-semibold">{o.label}</p>
            <p className="text-xs text-white/50">{o.hint}</p>
          </button>
        ))}
      </div>
    </motion.div>
  );
}

/** Hazır taktik komutları: oyuncu konumlarını (offsets) ve gerekirse taktik ayarlarını değiştirir */
function Presets({ priv, onApply }: { priv: MatchPrivate; onApply: (t: Tactics | null, offsets: MatchPrivate['offsets']) => void }) {
  const roles = (ids: string[]) => Object.entries(priv.bases).filter(([, b]) => ids.includes(b.role));
  const shift = (list: string[], f: (cur: { dx: number; dy: number }, base: { x: number; y: number }) => { dx: number; dy: number }) => {
    const o = { ...priv.offsets };
    for (const [id, b] of roles(list)) o[id] = f(o[id] ?? { dx: 0, dy: 0 }, b);
    return o;
  };
  const cl = (v: number) => Math.max(-25, Math.min(25, v));
  const t = priv.tactics;
  const items: { label: string; run: () => void }[] = [
    { label: 'Sağ/sol beki ileri gönder', run: () => onApply(null, shift(['LB', 'RB'], (c) => ({ dx: cl(c.dx + 12), dy: c.dy }))) },
    { label: 'Orta sahayı savunmaya yaklaştır', run: () => onApply(null, shift(['DM', 'CM', 'AM'], (c) => ({ dx: cl(c.dx - 9), dy: c.dy }))) },
    { label: 'Kanatları merkeze çek', run: () => onApply(null, shift(['LW', 'RW'], (c, b) => ({ dx: c.dx, dy: cl(c.dy + (50 - b.y) * 0.6) }))) },
    { label: 'Orta sahayı kompakt yap', run: () => onApply(null, shift(['DM', 'CM', 'AM'], (c, b) => ({ dx: c.dx, dy: cl(c.dy + (50 - b.y) * 0.5) }))) },
    { label: 'Santraforu önde yalnız bırak', run: () => onApply(null, shift(['ST'], (c) => ({ dx: cl(c.dx + 8), dy: c.dy }))) },
    { label: 'Savunma çizgisini geriye çek', run: () => onApply({ ...t, defensiveLine: Math.max(-2, t.defensiveLine - 1) }, shift(['CB', 'LB', 'RB'], (c) => ({ dx: cl(c.dx - 4), dy: c.dy }))) },
    { label: 'Sıfırla', run: () => onApply(null, {}) },
  ];
  return (
    <div className="flex flex-wrap gap-1.5">
      {items.map((i) => (
        <button key={i.label} onClick={i.run} className="rounded-full border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-semibold text-white/80 hover:bg-white/10 active:scale-95">
          {i.label}
        </button>
      ))}
    </div>
  );
}

function SelectedInfo({ entry, selected, mySide, priv, onMark }: { entry: LiveEntry; selected: string | null; mySide: 0 | 1 | null; priv: MatchPrivate | null; onMark: (markerId: string | null, targetId: string) => void }) {
  const p = entry.view.players.find((x) => x.id === selected);
  if (!p) return <p className="text-xs text-white/40">Bir oyuncuya dokun: en yakın takım arkadaşlarına olan mesafeler (metre) gösterilir. Kendi oyuncularını sahada sürükleyerek konumlarını değiştirebilirsin.</p>;
  const isOpp = mySide !== null && p.team !== mySide;
  const mine = entry.view.players.filter((x) => x.team === mySide && x.role !== 'GK');
  return (
    <div className="card flex flex-wrap items-center gap-3 p-3 text-sm">
      <span className="grid h-8 w-8 place-items-center rounded-full bg-night-700 font-bold">{p.num}</span>
      <div className="flex-1">
        <p className="font-semibold">{p.name} <span className="text-white/50">({POSITION_TR[p.role]})</span></p>
        <p className="text-xs text-white/50">Kondisyon %{Math.round(p.cond * 100)}</p>
      </div>
      {isOpp && priv && (
        <select className="input !w-auto !py-1.5 text-xs" value="" onChange={(e) => e.target.value && onMark(e.target.value, p.id)}>
          <option value="">Özel markaj ata…</option>
          {mine.map((m) => <option key={m.id} value={m.id}>{m.shortName} markalasın</option>)}
        </select>
      )}
    </div>
  );
}
