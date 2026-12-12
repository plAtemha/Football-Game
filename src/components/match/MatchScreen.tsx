'use client';
// Canlı maç ekranı. Amaç: futbol menajerliği bilmeyen biri de ne olduğunu anında anlasın.
// Üstte skor ve dakika, altında "şu an ne oluyor" şeridi, saha, önemli anlar listesi ve sade taktik/değişiklik panelleri.
import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { emit } from '@/lib/socket';
import { eventLabels, minuteLabel, type LiveEntry } from '@/lib/live';
import { POSITION_NAME_TR, POSITION_TR, type Player } from '@/shared/football';
import type { MatchEvent } from '@/engine/types';
import type { MatchPrivate } from '@/shared/live';
import type { Tactics } from '@/shared/team';
import { condColor, Pitch, type PitchShot } from './Pitch';
import { Momentum, PlayersPanel, ShotMap, shotSpots } from './MatchExtras';
import { FLASH_TYPES, ICON, isShot, KEY_TYPES, teamColor, TYPE_TR, zoneText } from './match-text';

const NEUTRAL = new Set(['KICKOFF', 'HALFTIME', 'FULLTIME']);

type Panel = 'onemli' | 'anlatim' | 'oyuncular' | 'istatistik' | 'taktik' | 'degisiklik';

interface Props {
  entry: LiveEntry;
  priv: MatchPrivate | null;
  meId: string;
  players?: Map<string, Player>;
}

export function MatchScreen({ entry, priv, meId, players }: Props) {
  const { view, events } = entry;
  const mySide: 0 | 1 | null = view.homeId === meId ? 0 : view.awayId === meId ? 1 : null;
  const [panel, setPanel] = useState<Panel>('onemli');
  const [selected, setSelected] = useState<string | null>(null);
  const [showNames, setShowNames] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const now = useTick(entry.skew);
  const nameOf = useNames(entry, priv, players);
  const teamName = (side: 0 | 1 | null) => (side === 0 ? view.homeName : side === 1 ? view.awayName : '');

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

  // Sahada kısa süre gösterilecek son büyük olay
  const lastBig = useMemo(() => {
    for (let i = events.length - 1; i >= 0; i--) if (FLASH_TYPES.has(events[i].type)) return { e: events[i], i };
    return null;
  }, [events]);
  // Topun izi: son konumlar
  const trailRef = useRef<{ x: number; y: number; t: number }[]>([]);
  const lastBall = trailRef.current.at(-1);
  if (!lastBall || lastBall.x !== view.ball.x || lastBall.y !== view.ball.y) {
    if (lastBall && view.clock < lastBall.t) trailRef.current = [];
    trailRef.current = [...trailRef.current, { x: view.ball.x, y: view.ball.y, t: view.clock }].slice(-7);
  }
  const trail = view.finished ? [] : trailRef.current.filter((p) => view.clock - p.t < 45);
  const spots = useMemo(() => shotSpots(events), [events]);
  const recentShots: PitchShot[] = spots
    .filter((s) => view.clock - s.clock >= 0 && view.clock - s.clock < 75)
    .map((s) => ({ ...s, age: (view.clock - s.clock) / 75 }));
  const flash = lastBig && view.clock - lastBig.e.clock < 150 ? flashOf(lastBig.e, lastBig.i, teamName, nameOf, mySide) : null;

  const tabs: [Panel, string][] = [
    ['onemli', 'Önemli anlar'],
    ['anlatim', 'Tüm anlatım'],
    ['oyuncular', 'Oyuncular'],
    ['istatistik', 'İstatistik'],
    ...(mySide !== null && priv
      ? ([
          ['taktik', 'Taktik'],
          ['degisiklik', 'Değişiklik'],
        ] as [Panel, string][])
      : []),
  ];

  return (
    <div className="space-y-3">
      <Scoreboard entry={entry} label={label} breakLeft={breakLeft} mySide={mySide} nameOf={nameOf} />

      <AnimatePresence>
        {priv?.decision && !view.finished && (
          <DecisionCard key={priv.decision.id} priv={priv} clock={view.clock} factor={view.factor} onPick={(optionId) => send('match:decision', { fixtureId: view.fixtureId, decisionId: priv.decision!.id, optionId })} />
        )}
      </AnimatePresence>
      {err && <p className="rounded-lg bg-red-500/15 px-3 py-2 text-sm text-red-300">{err}</p>}

      <NowBar entry={entry} mySide={mySide} teamName={teamName} breakLeft={breakLeft} />
      <Momentum events={events} clock={view.clock} mySide={mySide} homeName={view.homeName} awayName={view.awayName} />

      <div className="grid grid-cols-1 gap-3 xl:grid-cols-[1.45fr_1fr]">
        <div className="min-w-0 space-y-2">
          <Legend view={view} mySide={mySide} showNames={showNames} onToggleNames={() => setShowNames((v) => !v)} />
          <Pitch
            view={view}
            priv={priv}
            mySide={mySide}
            selectedId={selected}
            onSelect={setSelected}
            showNames={showNames}
            flash={flash}
            trail={trail}
            shots={recentShots}
            onMove={(id, dx, dy) => priv && send('match:offsets', { fixtureId: view.fixtureId, offsets: { ...priv.offsets, [id]: { dx, dy } } })}
          />
          <SelectedInfo entry={entry} selected={selected} mySide={mySide} priv={priv} onMark={(markerId, targetId) => priv && send('match:tactics', { fixtureId: view.fixtureId, tactics: { ...priv.tactics, marking: markerId ? { markerId, targetId } : null } })} />
        </div>

        <div className="min-w-0">
          <div className="mb-2 flex gap-1 overflow-x-auto rounded-xl bg-night-900 p-1 text-xs font-semibold">
            {tabs.map(([id, text]) => (
              <button key={id} onClick={() => setPanel(id)} className={`shrink-0 grow rounded-lg px-2.5 py-2 ${panel === id ? 'bg-gold-400 text-night-950' : 'text-white/60 hover:text-white'}`}>
                {text}
              </button>
            ))}
          </div>
          <div className="card max-h-[620px] overflow-y-auto p-3">
            {panel === 'onemli' && <Feed events={events} onlyKey mySide={mySide} teamName={teamName} />}
            {panel === 'anlatim' && <Feed events={events} onlyKey={false} mySide={mySide} teamName={teamName} />}
            {panel === 'oyuncular' && <PlayersPanel entry={entry} mySide={mySide} />}
            {panel === 'istatistik' && (
              <div className="space-y-4">
                <ShotMap spots={spots} mySide={mySide} homeName={view.homeName} awayName={view.awayName} />
                <Stats entry={entry} mySide={mySide} />
              </div>
            )}
            {panel === 'taktik' && priv && (
              <TacticsPanel
                priv={priv}
                entry={entry}
                onChange={(t) => send('match:tactics', { fixtureId: view.fixtureId, tactics: t })}
                onPositions={(t, o) => send('match:offsets', { fixtureId: view.fixtureId, offsets: o }).then(() => t && send('match:tactics', { fixtureId: view.fixtureId, tactics: t }))}
              />
            )}
            {panel === 'degisiklik' && priv && <Subs priv={priv} entry={entry} onSub={(o, i) => send('match:sub', { fixtureId: view.fixtureId, outId: o, inId: i })} />}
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

/** Oyuncu kimliğinden kısa isim: önce futbolcu havuzu, sonra sahada görülen oyuncular */
function useNames(entry: LiveEntry, priv: MatchPrivate | null, players?: Map<string, Player>) {
  const seen = useRef(new Map<string, string>());
  for (const p of entry.view.players) seen.current.set(p.id, p.shortName);
  for (const b of priv?.bench ?? []) seen.current.set(b.id, b.shortName);
  return (id?: string) => (id ? (players?.get(id)?.shortName ?? seen.current.get(id) ?? '') : '');
}

function flashOf(e: MatchEvent, i: number, teamName: (s: 0 | 1 | null) => string, nameOf: (id?: string) => string, mySide: 0 | 1 | null) {
  const color = e.side === null ? '#f6c453' : teamColor(e.side, mySide);
  const who = nameOf(e.playerId);
  const team = teamName(e.side);
  const key = `${i}-${e.clock}`;
  switch (e.type) {
    case 'GOAL':
      return { key, title: 'GOOOL!', sub: `${who} · ${team}`, color: '#f6c453' };
    case 'SAVE':
      return { key, title: 'KURTARIŞ!', sub: `${nameOf(e.otherId) || 'Kaleci'} çıkardı · şut: ${who}`, color };
    case 'SHOT_OFF':
      return { key, title: 'ŞUT · DIŞARI', sub: `${who} · ${team}`, color };
    case 'SHOT_BLOCKED':
      return { key, title: 'ŞUT · BLOK', sub: `${who} vurdu, ${nameOf(e.otherId)} engelledi`, color };
    case 'PENALTY':
      return { key, title: 'PENALTI!', sub: `${team} · topun başında ${who}`, color };
    case 'PENALTY_MISS':
      return { key, title: 'PENALTI KAÇTI', sub: `${team}`, color };
    case 'YELLOW':
      return { key, title: 'SARI KART', sub: `${who} · ${team}`, color: '#facc15' };
    case 'RED':
      return { key, title: 'KIRMIZI KART', sub: `${who} · ${team}`, color: '#ef4444' };
    case 'SUB':
      return { key, title: 'DEĞİŞİKLİK', sub: `${team}: ${nameOf(e.otherId)} çıktı, ${who} girdi`, color };
    case 'CORNER':
      return { key, title: 'KORNER', sub: team, color };
    case 'WOODWORK':
      return { key, title: 'DİREK!', sub: `${who} · ${team}`, color };
    case 'INJURY':
      return { key, title: 'SAKATLIK', sub: `${who} · ${team}`, color: '#ef4444' };
    case 'OFFSIDE':
      return { key, title: 'OFSAYT', sub: `${who} · ${team}`, color };
    case 'HALFTIME':
      return { key, title: 'DEVRE ARASI', sub: e.text, color: '#f6c453' };
    default:
      return null;
  }
}

function Scoreboard({ entry, label, breakLeft, mySide, nameOf }: { entry: LiveEntry; label: string; breakLeft: number; mySide: 0 | 1 | null; nameOf: (id?: string) => string }) {
  const { view, events } = entry;
  const labels = useMemo(() => eventLabels(events), [events]);
  const scorers = useMemo(() => {
    const out: [string[], string[]] = [[], []];
    events.forEach((e, i) => {
      if (e.type === 'GOAL' && e.side !== null) out[e.side].push(`${nameOf(e.playerId) || 'Gol'} ${labels[i]}`);
    });
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [events, labels]);
  const cards = (side: 0 | 1) => view.stats[side];
  const progress = Math.min(100, (view.clock / 5400) * 100);
  const side = (s: 0 | 1) => (
    <div className={`min-w-0 ${s === 0 ? 'text-right' : ''}`}>
      <div className={`flex items-center gap-2 ${s === 0 ? 'justify-end' : ''}`}>
        {s === 1 && <span className="h-3 w-3 shrink-0 rounded-full" style={{ background: teamColor(1, mySide) }} />}
        <span className="truncate title text-lg sm:text-2xl">{s === 0 ? view.homeName : view.awayName}</span>
        {s === 0 && <span className="h-3 w-3 shrink-0 rounded-full" style={{ background: teamColor(0, mySide) }} />}
      </div>
      <div className={`mt-0.5 flex flex-wrap gap-x-2 text-[11px] text-white/60 ${s === 0 ? 'justify-end' : ''}`}>
        {mySide === s && <span className="rounded bg-gold-400 px-1.5 font-bold text-night-950">SENİN TAKIMIN</span>}
        {cards(s).yellow > 0 && <span>🟨 {cards(s).yellow}</span>}
        {cards(s).red > 0 && <span>🟥 {cards(s).red}</span>}
      </div>
      <ul className="mt-1 space-y-0.5 text-xs text-white/80">
        {scorers[s].map((t, i) => (
          <li key={i}>⚽ {t}</li>
        ))}
      </ul>
    </div>
  );
  return (
    <div className="card sticky top-0 z-20 overflow-hidden">
      <div className="grid grid-cols-[1fr_auto_1fr] items-start gap-3 px-3 py-3 sm:px-5">
        {side(0)}
        <div className="text-center">
          <motion.div key={view.score.join('-')} initial={{ scale: 1.5, color: '#f6c453' }} animate={{ scale: 1, color: '#ffffff' }} className="title text-5xl tabular-nums leading-none sm:text-6xl">
            {view.score[0]}<span className="mx-1 text-white/40">-</span>{view.score[1]}
          </motion.div>
          <div className={`mt-1 rounded-full px-2 py-0.5 text-sm font-bold ${view.finished ? 'bg-white/10 text-white/70' : breakLeft ? 'bg-flame-500/20 text-flame-500' : 'bg-pitch-500/20 text-pitch-500'}`}>
            {view.finished ? 'Maç bitti' : breakLeft ? `Devre arası · ${breakLeft} sn` : `● ${label}`}
          </div>
          <div className="mt-1 text-[10px] text-white/40">{view.half}. yarı</div>
        </div>
        {side(1)}
      </div>
      {/* Maç süresi çubuğu: 0'-90' */}
      <div className="relative h-1.5 bg-white/10">
        <div className="h-full bg-pitch-500 transition-all duration-700" style={{ width: `${progress}%` }} />
        <div className="absolute inset-y-0 left-1/2 w-px bg-white/40" />
      </div>
    </div>
  );
}

/** "Şu an ne oluyor": top kimde, sahanın neresinde, son olay ne */
function NowBar({ entry, mySide, teamName, breakLeft }: { entry: LiveEntry; mySide: 0 | 1 | null; teamName: (s: 0 | 1 | null) => string; breakLeft: number }) {
  const { view, events } = entry;
  const holder = view.players.find((p) => p.hasBall);
  const ballSide = view.ball.side;
  const xForHolder = ballSide === 0 ? view.ball.x : 100 - view.ball.x;
  const last = [...events].reverse().find((e) => e.type !== 'BUILDUP');
  const color = teamColor(ballSide, mySide);
  const danger = xForHolder >= 82;
  return (
    <div className="card flex flex-col gap-2 p-3 sm:flex-row sm:items-center">
      <div className="flex items-center gap-2 sm:w-[46%]">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-lg" style={{ background: color }}>⚽</span>
        <div className="min-w-0 text-sm leading-tight">
          {breakLeft || view.finished ? (
            <p className="font-semibold text-white/70">{view.finished ? 'Maç bitti' : 'Oyuncular soyunma odasında'}</p>
          ) : (
            <>
              <p className="truncate font-bold">
                Top {teamName(ballSide)}&apos;da{holder ? ` · ${holder.shortName}` : ''}
              </p>
              <p className={`text-xs ${danger ? 'font-bold text-flame-500' : 'text-white/60'}`}>
                {danger ? '⚠️ Tehlikeli bölge: ' : ''}
                {zoneText(xForHolder)}
              </p>
            </>
          )}
        </div>
      </div>
      {last && (
        <div className="flex min-w-0 flex-1 items-start gap-2 rounded-xl bg-night-900/70 px-3 py-2 text-sm">
          <span className="shrink-0">{ICON[last.type] ?? '•'}</span>
          <span className="min-w-0 text-white/90">{last.text}</span>
        </div>
      )}
    </div>
  );
}

function Legend({ view, mySide, showNames, onToggleNames }: { view: LiveEntry['view']; mySide: 0 | 1 | null; showNames: boolean; onToggleNames: () => void }) {
  const left = mySide ?? 0;
  const right = (1 - left) as 0 | 1;
  const name = (s: 0 | 1) => (s === 0 ? view.homeName : view.awayName);
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
      <span className="flex items-center gap-1.5">
        <span className="h-3 w-3 rounded-full" style={{ background: teamColor(left, mySide) }} />
        <b>{name(left)}</b>
        {mySide !== null && <span className="text-white/50">(sen)</span>}
        <span className="text-white/50">sağa hücum eder →</span>
      </span>
      <span className="flex items-center gap-1.5">
        <span className="h-3 w-3 rounded-full" style={{ background: teamColor(right, mySide) }} />
        <b>{name(right)}</b>
        <span className="text-white/50">← sola hücum eder</span>
      </span>
      <button onClick={onToggleNames} className="ml-auto rounded-full border border-white/15 px-2.5 py-1 text-white/70 hover:bg-white/10">
        {showNames ? 'İsimleri gizle' : 'İsimleri göster'}
      </button>
    </div>
  );
}

function Feed({ events, onlyKey, mySide, teamName }: { events: MatchEvent[]; onlyKey: boolean; mySide: 0 | 1 | null; teamName: (s: 0 | 1 | null) => string }) {
  const labels = useMemo(() => eventLabels(events), [events]);
  const rows = useMemo(
    () =>
      events
        .map((e, i) => ({ e, label: labels[i], i }))
        .filter(({ e }) => (onlyKey ? KEY_TYPES.has(e.type) : e.type !== 'BUILDUP'))
        .reverse()
        .slice(0, onlyKey ? 120 : 150),
    [events, labels, onlyKey],
  );
  if (!rows.length) return <p className="text-sm text-white/50">Henüz önemli bir an yok. Goller, şutlar, kartlar ve değişiklikler burada görünecek.</p>;
  return (
    <ul className="space-y-1.5">
      <AnimatePresence initial={false}>
        {rows.map(({ e, label, i }) => {
          const color = e.side === null || NEUTRAL.has(e.type) ? 'rgba(255,255,255,0.25)' : teamColor(e.side, mySide);
          const goal = e.type === 'GOAL';
          const big = goal || e.type === 'RED' || e.type === 'PENALTY' || e.type === 'HALFTIME' || e.type === 'FULLTIME';
          return (
            <motion.li
              key={`${i}-${e.clock}-${e.type}`}
              initial={{ opacity: 0, y: -8 }}
              animate={{ opacity: 1, y: 0 }}
              className={`flex gap-2 rounded-lg border-l-4 px-2 py-2 text-sm ${goal ? 'bg-gold-400/15' : big ? 'bg-white/5' : ''}`}
              style={{ borderColor: color }}
            >
              <span className="w-10 shrink-0 pt-0.5 text-xs font-bold tabular-nums text-white/60">{label}</span>
              <span className={`shrink-0 ${goal ? 'text-xl' : ''}`}>{ICON[e.type] ?? '•'}</span>
              <div className="min-w-0">
                <p className={`text-xs font-bold uppercase tracking-wide ${goal ? 'text-gold-400' : 'text-white/70'}`}>
                  {TYPE_TR[e.type] ?? e.type}
                  {e.side !== null && !NEUTRAL.has(e.type) && (
                    <span className="ml-1.5 normal-case tracking-normal" style={{ color }}>
                      · {teamName(e.side)}
                    </span>
                  )}
                  {isShot(e) && e.xg !== undefined && <span className="ml-1.5 font-normal normal-case tracking-normal text-white/40">(gol ihtimali %{Math.round(e.xg * 100)})</span>}
                </p>
                <p className={goal ? 'font-bold text-gold-400' : 'text-white/85'}>{e.text}</p>
              </div>
            </motion.li>
          );
        })}
      </AnimatePresence>
    </ul>
  );
}

function Stats({ entry, mySide }: { entry: LiveEntry; mySide: 0 | 1 | null }) {
  const [h, a] = entry.view.stats;
  const rows: [string, number, number][] = [
    ['Topla oynama %', h.possession, a.possession],
    ['Şut', h.shots, a.shots],
    ['İsabetli şut', h.shotsOnTarget, a.shotsOnTarget],
    ['Gol beklentisi (xG)', h.xg, a.xg],
    ['Korner', h.corners, a.corners],
    ['Faul', h.fouls, a.fouls],
    ['Ofsayt', h.offsides, a.offsides],
    ['Sarı kart', h.yellow, a.yellow],
    ['Kırmızı kart', h.red, a.red],
    ['Pas isabeti %', h.passAccuracy, a.passAccuracy],
    ['Sahadaki oyuncu', h.playersOnPitch, a.playersOnPitch],
  ];
  const c0 = teamColor(0, mySide);
  const c1 = teamColor(1, mySide);
  return (
    <div className="space-y-3">
      <div className="flex justify-between text-sm font-bold">
        <span style={{ color: c0 }}>{entry.view.homeName}</span>
        <span style={{ color: c1 }}>{entry.view.awayName}</span>
      </div>
      {rows.map(([name, x, y]) => {
        const total = x + y || 1;
        return (
          <div key={name}>
            <div className="flex justify-between text-sm">
              <span className={`tabular-nums ${x > y ? 'font-bold' : 'text-white/70'}`}>{x}</span>
              <span className="text-white/60">{name}</span>
              <span className={`tabular-nums ${y > x ? 'font-bold' : 'text-white/70'}`}>{y}</span>
            </div>
            <div className="mt-1 flex h-1.5 gap-0.5">
              <div className="flex flex-1 justify-end overflow-hidden rounded-l bg-white/5"><div style={{ width: `${(x / total) * 100}%`, background: c0 }} /></div>
              <div className="flex-1 overflow-hidden rounded-r bg-white/5"><div className="h-full" style={{ width: `${(y / total) * 100}%`, background: c1 }} /></div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** Tek dokunuşla oyun planı: birkaç taktik ayarını birlikte değiştirir */
const PLANS: { id: string; label: string; hint: string; t: Pick<Tactics, 'mentality' | 'pressing' | 'tempo' | 'defensiveLine'> }[] = [
  { id: 'park', label: '🧱 Kapan', hint: 'Geride bekle, gol yeme', t: { mentality: -2, pressing: -1, tempo: -1, defensiveLine: -2 } },
  { id: 'safe', label: '🛡️ Temkinli', hint: 'Önce savunma', t: { mentality: -1, pressing: 0, tempo: 0, defensiveLine: -1 } },
  { id: 'bal', label: '⚖️ Dengeli', hint: 'Normal oyun', t: { mentality: 0, pressing: 0, tempo: 0, defensiveLine: 0 } },
  { id: 'att', label: '⚔️ Hücum', hint: 'Daha çok şut, daha çok risk', t: { mentality: 1, pressing: 1, tempo: 1, defensiveLine: 1 } },
  { id: 'all', label: '🔥 Her şeyle hücum', hint: 'Gol lazım!', t: { mentality: 2, pressing: 2, tempo: 2, defensiveLine: 1 } },
];

const DIALS: { key: 'mentality' | 'pressing' | 'width' | 'tempo' | 'defensiveLine'; label: string; low: string; high: string; help: string }[] = [
  { key: 'mentality', label: 'Hücum anlayışı', low: 'Savunmacı', high: 'Bütün hatlarla hücum', help: 'Kaç oyuncunun hücuma katılacağı' },
  { key: 'pressing', label: 'Pres', low: 'Bekle', high: 'Ön alan presi', help: 'Topu ne kadar önde geri kazanmaya çalışacağınız. Yüksek pres yorar.' },
  { key: 'width', label: 'Oyun genişliği', low: 'Dar', high: 'Çok geniş', help: 'Geniş: kanatlar ve ortalar. Dar: ortadan kısa paslar.' },
  { key: 'tempo', label: 'Tempo', low: 'Yavaş', high: 'Çok hızlı', help: 'Hızlı tempo daha çok atak ama daha çok top kaybı demek.' },
  { key: 'defensiveLine', label: 'Savunma çizgisi', low: 'Geride', high: 'Önde', help: 'Önde: rakibi ofsayta düşürür ama arkada boşluk bırakır.' },
];

function TacticsPanel({ priv, entry, onChange, onPositions }: { priv: MatchPrivate; entry: LiveEntry; onChange: (t: Tactics) => void; onPositions: (t: Tactics | null, offsets: MatchPrivate['offsets']) => void }) {
  const t = priv.tactics;
  const mySide = priv.side;
  const mine = entry.view.players.filter((p) => p.team === mySide && p.role !== 'GK');
  const opp = entry.view.players.filter((p) => p.team !== mySide && p.role !== 'GK');
  const current = PLANS.find((p) => (Object.keys(p.t) as (keyof typeof p.t)[]).every((k) => t[k] === p.t[k]))?.id;
  return (
    <div className="space-y-4">
      <div>
        <p className="label">Oyun planı</p>
        <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
          {PLANS.map((p) => (
            <button
              key={p.id}
              onClick={() => onChange({ ...t, ...p.t })}
              className={`rounded-xl border px-2 py-2 text-left transition active:scale-[0.98] ${current === p.id ? 'border-gold-400 bg-gold-400/15' : 'border-white/10 bg-white/5 hover:bg-white/10'}`}
            >
              <p className="text-sm font-semibold">{p.label}</p>
              <p className="text-[11px] text-white/50">{p.hint}</p>
            </button>
          ))}
        </div>
      </div>

      <Positions priv={priv} onApply={onPositions} />

      <details className="rounded-xl border border-white/10 p-3">
        <summary className="cursor-pointer text-sm font-semibold">Detaylı taktik ayarları</summary>
        <div className="mt-3 space-y-4">
          {DIALS.map((d) => (
            <div key={d.key}>
              <div className="flex justify-between text-sm">
                <span className="font-semibold">{d.label}</span>
                <span className="text-gold-400">{t[d.key] > 0 ? `+${t[d.key]}` : t[d.key]}</span>
              </div>
              <input type="range" min={-2} max={2} step={1} value={t[d.key]} onChange={(e) => onChange({ ...t, [d.key]: Number(e.target.value) })} className="w-full accent-[#f6c453]" />
              <div className="flex justify-between text-[10px] text-white/40"><span>{d.low}</span><span>{d.high}</span></div>
              <p className="text-[11px] text-white/50">{d.help}</p>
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
                <option value="sert">Sert (daha çok faul)</option>
              </select>
            </label>
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={t.counter} onChange={(e) => onChange({ ...t, counter: e.target.checked })} className="h-4 w-4 accent-[#f6c453]" />
            Kontra atak odaklı oyna (topu kazanınca hızlı çık)
          </label>
          <div>
            <p className="label">Özel markaj (bir rakibi yakından takip ettir)</p>
            <div className="grid grid-cols-2 gap-2">
              <select className="input !py-2" value={t.marking?.markerId ?? ''} onChange={(e) => onChange({ ...t, marking: e.target.value && t.marking ? { ...t.marking, markerId: e.target.value } : e.target.value ? { markerId: e.target.value, targetId: opp[0]?.id ?? '' } : null })}>
                <option value="">Markaj yok</option>
                {mine.map((p) => <option key={p.id} value={p.id}>{p.num} · {p.shortName}</option>)}
              </select>
              <select className="input !py-2" disabled={!t.marking} value={t.marking?.targetId ?? ''} onChange={(e) => t.marking && onChange({ ...t, marking: { ...t.marking, targetId: e.target.value } })}>
                {opp.map((p) => <option key={p.id} value={p.id}>{p.num} · {p.shortName} ({POSITION_TR[p.role]})</option>)}
              </select>
            </div>
          </div>
        </div>
      </details>
    </div>
  );
}

function Subs({ priv, entry, onSub }: { priv: MatchPrivate; entry: LiveEntry; onSub: (outId: string, inId: string) => Promise<boolean> }) {
  const [out, setOut] = useState<string | null>(null);
  const [inn, setInn] = useState<string | null>(null);
  const mine = entry.view.players.filter((p) => p.team === priv.side);
  const tired = [...mine].sort((a, b) => a.cond - b.cond)[0];
  if (priv.bench.length === 0)
    return (
      <div className="space-y-2 text-sm text-white/60">
        <p>Yedek oyuncun yok, bu yüzden değişiklik yapamazsın.</p>
        <p className="text-xs text-white/40">Kadro 11 kişi olduğunda yedek alınmaz. Yedek istiyorsan oda ayarlarından kadro büyüklüğünü artırabilirsin.</p>
      </div>
    );
  return (
    <div className="space-y-3">
      <p className="text-sm text-white/60">
        Kalan değişiklik hakkı: <b className="text-gold-400">{priv.subsLeft}</b>
        {tired && tired.cond < 0.55 && <span className="ml-2 text-xs text-flame-500">En yorgun: {tired.shortName} (%{Math.round(tired.cond * 100)})</span>}
      </p>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <p className="label">1. Çıkacak oyuncu</p>
          <div className="space-y-1">
            {mine.map((p) => (
              <button key={p.id} onClick={() => setOut(p.id)} className={`flex w-full items-center gap-2 rounded-lg border px-2 py-1.5 text-left text-xs ${out === p.id ? 'border-gold-400 bg-gold-400/10' : 'border-white/10'}`}>
                <span className="w-5 font-bold">{p.num}</span>
                <span className="flex-1 truncate">{p.shortName} <span className="text-white/40">{POSITION_TR[p.role]}</span></span>
                <span className="h-1.5 w-8 overflow-hidden rounded bg-white/10"><span className="block h-full" style={{ width: `${p.cond * 100}%`, background: condColor(p.cond) }} /></span>
              </button>
            ))}
          </div>
        </div>
        <div>
          <p className="label">2. Girecek oyuncu</p>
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
  const total = Math.max(1, (d.expiresAt - d.createdAt) / factor);
  return (
    <motion.div initial={{ opacity: 0, y: -16, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -16 }} className="card overflow-hidden border-2 border-gold-400 bg-gradient-to-br from-night-700 to-night-800 shadow-2xl shadow-gold-400/20">
      <div className="h-1.5 bg-white/10">
        <div className="h-full bg-flame-500 transition-all duration-500" style={{ width: `${Math.min(100, (left / total) * 100)}%` }} />
      </div>
      <div className="p-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.2em] text-gold-400">🧠 Kritik an · karar senin</p>
            <h3 className="title text-2xl">{d.title}</h3>
            <p className="text-sm text-white/75">{d.description}</p>
          </div>
          <div className="text-center">
            <span className="title block text-4xl tabular-nums text-flame-500">{left}</span>
            <span className="text-[10px] text-white/50">saniye</span>
          </div>
        </div>
        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          {d.options.map((o, i) => (
            <button key={o.id} onClick={() => onPick(o.id)} className={`rounded-xl border px-3 py-2.5 text-left transition active:scale-[0.98] ${o.id === 'keep' ? 'border-white/10 bg-white/5 text-white/70' : 'border-gold-400/50 bg-gold-400/10 hover:bg-gold-400/20'}`}>
              <p className="font-semibold">
                <span className="mr-1.5 text-gold-400">{String.fromCharCode(65 + i)}.</span>
                {o.label}
              </p>
              <p className="text-xs text-white/55">{o.hint}</p>
            </button>
          ))}
        </div>
        <p className="mt-2 text-[11px] text-white/40">Süre dolarsa takım mevcut taktikle devam eder.</p>
      </div>
    </motion.div>
  );
}

/** Hazır oyuncu konumu komutları: oyuncuların sahadaki yerini (offsets) ve gerekirse taktik ayarlarını değiştirir */
function Positions({ priv, onApply }: { priv: MatchPrivate; onApply: (t: Tactics | null, offsets: MatchPrivate['offsets']) => void }) {
  const roles = (ids: string[]) => Object.entries(priv.bases).filter(([, b]) => ids.includes(b.role));
  const shift = (list: string[], f: (cur: { dx: number; dy: number }, base: { x: number; y: number }) => { dx: number; dy: number }) => {
    const o = { ...priv.offsets };
    for (const [id, b] of roles(list)) o[id] = f(o[id] ?? { dx: 0, dy: 0 }, b);
    return o;
  };
  const cl = (v: number) => Math.max(-25, Math.min(25, v));
  const t = priv.tactics;
  const items: { label: string; run: () => void }[] = [
    { label: 'Bekleri ileri gönder', run: () => onApply(null, shift(['LB', 'RB'], (c) => ({ dx: cl(c.dx + 12), dy: c.dy }))) },
    { label: 'Orta sahayı geri çek', run: () => onApply(null, shift(['DM', 'CM', 'AM'], (c) => ({ dx: cl(c.dx - 9), dy: c.dy }))) },
    { label: 'Kanatları ortaya çek', run: () => onApply(null, shift(['LW', 'RW'], (c, b) => ({ dx: c.dx, dy: cl(c.dy + (50 - b.y) * 0.6) }))) },
    { label: 'Orta sahayı sıkılaştır', run: () => onApply(null, shift(['DM', 'CM', 'AM'], (c, b) => ({ dx: c.dx, dy: cl(c.dy + (50 - b.y) * 0.5) }))) },
    { label: 'Forveti önde bırak', run: () => onApply(null, shift(['ST'], (c) => ({ dx: cl(c.dx + 8), dy: c.dy }))) },
    { label: 'Savunmayı geri çek', run: () => onApply({ ...t, defensiveLine: Math.max(-2, t.defensiveLine - 1) }, shift(['CB', 'LB', 'RB'], (c) => ({ dx: cl(c.dx - 4), dy: c.dy }))) },
    { label: 'Konumları sıfırla', run: () => onApply(null, {}) },
  ];
  return (
    <div>
      <p className="label">Oyuncu konumları</p>
      <div className="flex flex-wrap gap-1.5">
        {items.map((i) => (
          <button key={i.label} onClick={i.run} className="rounded-full border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-semibold text-white/80 hover:bg-white/10 active:scale-95">
            {i.label}
          </button>
        ))}
      </div>
      <p className="mt-1 text-[11px] text-white/40">İpucu: kendi oyuncularını sahada sürükleyerek de yerlerini değiştirebilirsin.</p>
    </div>
  );
}

function SelectedInfo({ entry, selected, mySide, priv, onMark }: { entry: LiveEntry; selected: string | null; mySide: 0 | 1 | null; priv: MatchPrivate | null; onMark: (markerId: string | null, targetId: string) => void }) {
  const p = entry.view.players.find((x) => x.id === selected);
  if (!p) return <p className="text-xs text-white/40">Bir oyuncuya dokun: adı, mevkisi ve kondisyonu görünür. {mySide !== null ? 'Kendi oyuncularını sürükleyerek yerlerini değiştirebilirsin.' : ''}</p>;
  const isOpp = mySide !== null && p.team !== mySide;
  const mine = entry.view.players.filter((x) => x.team === mySide && x.role !== 'GK');
  return (
    <div className="card flex flex-wrap items-center gap-3 p-3 text-sm">
      <span className="grid h-9 w-9 place-items-center rounded-full font-bold" style={{ background: teamColor(p.team, mySide) }}>{p.num}</span>
      <div className="flex-1">
        <p className="font-semibold">{p.name} <span className="text-white/50">· {POSITION_NAME_TR[p.role]}</span></p>
        <p className="text-xs text-white/60">
          Kondisyon <b style={{ color: condColor(p.cond) }}>%{Math.round(p.cond * 100)}</b>
          {p.yellow > 0 && ' · 🟨 sarı kartlı'}
          {p.hasBall && ' · ⚽ top onda'}
        </p>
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
