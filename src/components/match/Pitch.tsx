'use client';
// Canlı taktik tahtası: üstten görünüşlü saha, 22 oyuncu, top, hücum yönü, kondisyon halkaları, mesafe çizgileri.
// Sahip olduğun takımın oyuncularını sürükleyerek konumlarını değiştirirsin; değişiklik anında sunucuya gider.
import { useMemo, useRef, useState } from 'react';
import type { LiveMatchView, LivePlayer, MatchPrivate } from '@/shared/live';
import { teamColor } from './match-text';

const W = 105;
const H = 68;

export function condColor(c: number) {
  return c > 0.7 ? '#22c55e' : c > 0.45 ? '#facc15' : '#ef4444';
}

export interface PitchProps {
  view: LiveMatchView;
  priv: MatchPrivate | null;
  mySide: 0 | 1 | null;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onMove: (playerId: string, dx: number, dy: number) => void;
  /** Oyuncu isimleri gösterilsin mi */
  showNames?: boolean;
  /** Sahanın ortasında kısa süre gösterilen büyük olay yazısı */
  flash?: { key: string; title: string; sub: string; color: string } | null;
  /** Topun son konumları (ev sahibi çerçevesi), eskiden yeniye */
  trail?: { x: number; y: number }[];
  /** Son şutlar: şut noktasından kaleye çizgi */
  shots?: PitchShot[];
}

export interface PitchShot {
  key: string;
  /** Ev sahibi çerçevesinde şut noktası */
  x: number;
  y: number;
  side: 0 | 1;
  outcome: 'goal' | 'saved' | 'off' | 'blocked' | 'post';
  /** 0 (yeni) - 1 (eski) */
  age: number;
}

export function Pitch({ view, priv, mySide, selectedId, onSelect, onMove, showNames = true, flash, trail = [], shots = [] }: PitchProps) {
  const svgRef = useRef<SVGSVGElement>(null);
  const [drag, setDrag] = useState<{ id: string; x: number; y: number } | null>(null);
  const mirror = mySide === 1;
  // Ekranda her zaman kendi takımın sola doğru kalesini savunur, sağa doğru hücum eder
  const toScreen = (x: number, y: number) => ({ X: (mirror ? 100 - x : x) * (W / 100), Y: (mirror ? 100 - y : y) * (H / 100) });
  const me = mySide ?? 0;

  const players = view.players;
  const ball = toScreen(view.ball.x, view.ball.y);

  const lines = useMemo(() => {
    const sel = players.find((p) => p.id === selectedId);
    if (!sel) return [];
    const mates = players.filter((p) => p.team === sel.team && p.id !== sel.id);
    const sp = toScreen(sel.x, sel.y);
    return mates
      .map((p) => {
        const q = toScreen(p.x, p.y);
        return { id: p.id, x1: sp.X, y1: sp.Y, x2: q.X, y2: q.Y, d: Math.hypot(sp.X - q.X, sp.Y - q.Y) };
      })
      .sort((a, b) => a.d - b.d)
      .slice(0, 3);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [players, selectedId, mirror]);

  const pointer = (e: React.PointerEvent) => {
    const r = svgRef.current!.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * W, y: ((e.clientY - r.top) / r.height) * H };
  };

  const startDrag = (e: React.PointerEvent, p: LivePlayer) => {
    onSelect(p.id);
    if (mySide === null || p.team !== me || !priv) return;
    (e.target as Element).setPointerCapture?.(e.pointerId);
    const pt = pointer(e);
    setDrag({ id: p.id, ...pt });
  };

  const endDrag = (e: React.PointerEvent) => {
    if (!drag || !priv) return setDrag(null);
    const pt = pointer(e);
    const base = priv.bases[drag.id];
    setDrag(null);
    if (!base) return;
    // Ekran konumu -> kendi takımımın çerçevesi (x: kendi kalemden rakip kaleye 0-100)
    const myX = Math.max(1, Math.min(99, (pt.x / W) * 100));
    const myY = Math.max(2, Math.min(98, (pt.y / H) * 100));
    onMove(drag.id, Math.max(-25, Math.min(25, myX - base.x)), Math.max(-25, Math.min(25, myY - base.y)));
  };

  return (
    <svg
      ref={svgRef}
      viewBox={`0 0 ${W} ${H}`}
      className="w-full touch-none select-none rounded-2xl border border-white/20 shadow-xl"
      onPointerMove={(e) => drag && setDrag({ ...drag, ...pointer(e) })}
      onPointerUp={endDrag}
      onPointerCancel={() => setDrag(null)}
      onClick={(e) => e.target === svgRef.current && onSelect(null)}
    >
      <defs>
        <pattern id="grass" width="10.5" height="68" patternUnits="userSpaceOnUse">
          <rect width="5.25" height="68" fill="#23804a" />
          <rect x="5.25" width="5.25" height="68" fill="#2a8f53" />
        </pattern>
        <marker id="arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto">
          <path d="M0 0L10 5L0 10z" fill="rgba(255,255,255,0.7)" />
        </marker>
      </defs>
      <rect width={W} height={H} fill="url(#grass)" />
      <g fill="none" stroke="rgba(255,255,255,0.6)" strokeWidth="0.3">
        <rect x="0.5" y="0.5" width={W - 1} height={H - 1} />
        <line x1={W / 2} y1="0.5" x2={W / 2} y2={H - 0.5} />
        <circle cx={W / 2} cy={H / 2} r="9.15" />
        <rect x="0.5" y="13.8" width="16.5" height="40.3" />
        <rect x="0.5" y="24.8" width="5.5" height="18.3" />
        <rect x={W - 17} y="13.8" width="16.5" height="40.3" />
        <rect x={W - 6} y="24.8" width="5.5" height="18.3" />
        <path d={`M17 27.5 A9.15 9.15 0 0 1 17 40.5`} />
        <path d={`M${W - 17} 27.5 A9.15 9.15 0 0 0 ${W - 17} 40.5`} />
      </g>
      {/* Hücum yönü: kendi takımın her zaman sağa hücum eder */}
      <g opacity="0.55">
        <line x1="46" y1="64.6" x2="59" y2="64.6" stroke="white" strokeWidth="0.45" markerEnd="url(#arrow)" />
      </g>

      {/* Topun izi */}
      {trail.length > 1 && (
        <polyline
          points={trail.map((p) => { const q = toScreen(p.x, p.y); return `${q.X},${q.Y}`; }).join(' ')}
          fill="none" stroke="rgba(255,255,255,0.55)" strokeWidth="0.45" strokeDasharray="1.2 0.9" strokeLinecap="round" pointerEvents="none"
        />
      )}
      {trail.slice(0, -1).map((p, i) => {
        const q = toScreen(p.x, p.y);
        return <circle key={i} cx={q.X} cy={q.Y} r={0.35 + (0.5 * i) / trail.length} fill="white" opacity={0.15 + (0.5 * i) / trail.length} pointerEvents="none" />;
      })}

      {/* Son şutlar: şut noktasından kaleye */}
      {shots.map((s) => {
        const from = toScreen(s.x, s.y);
        const gx = s.side === 0 ? 100 : 0;
        const gy = s.outcome === 'goal' ? 50 : s.outcome === 'off' ? (s.y < 50 ? 38 : 62) : s.outcome === 'post' ? (s.y < 50 ? 44.6 : 55.4) : 50;
        const tx = s.outcome === 'blocked' ? s.x + (gx - s.x) * 0.25 : s.outcome === 'saved' ? (s.side === 0 ? 97 : 3) : gx;
        const ty = s.outcome === 'blocked' ? s.y + (gy - s.y) * 0.25 : gy;
        const to = toScreen(tx, ty);
        const color = s.outcome === 'goal' ? '#f6c453' : teamColor(s.side, mySide);
        const op = 1 - 0.7 * s.age;
        return (
          <g key={s.key} opacity={op} pointerEvents="none">
            <line x1={from.X} y1={from.Y} x2={to.X} y2={to.Y} stroke={color} strokeWidth={s.outcome === 'goal' ? 0.9 : 0.55} strokeLinecap="round" />
            <circle cx={from.X} cy={from.Y} r="1" fill={color} stroke="white" strokeWidth="0.25" />
            <text x={to.X} y={to.Y + 0.9} textAnchor="middle" fontSize="2.6" fill="white">{s.outcome === 'goal' ? '⚽' : s.outcome === 'saved' ? '🧤' : s.outcome === 'blocked' ? '🛡' : s.outcome === 'post' ? '🥅' : '✕'}</text>
          </g>
        );
      })}

      {lines.map((l) => (
        <g key={l.id}>
          <line x1={l.x1} y1={l.y1} x2={l.x2} y2={l.y2} stroke="white" strokeWidth="0.25" strokeDasharray="1 1" opacity="0.8" />
          <text x={(l.x1 + l.x2) / 2} y={(l.y1 + l.y2) / 2 - 0.6} textAnchor="middle" fontSize="2" fill="white" stroke="rgba(0,0,0,0.6)" strokeWidth="0.4" paintOrder="stroke">
            {Math.round(l.d)} m
          </text>
        </g>
      ))}

      {players.map((p) => {
        const { X, Y } = toScreen(p.x, p.y);
        const mine = mySide !== null && p.team === me;
        const isDrag = drag?.id === p.id;
        const sel = selectedId === p.id;
        const fill = teamColor(p.team, mySide);
        const surname = p.shortName.split(' ').pop();
        return (
          <g
            key={p.id}
            style={{ transform: `translate(${X}px, ${Y}px)`, transition: isDrag ? 'none' : 'transform 650ms linear', cursor: mine ? 'grab' : 'pointer' }}
            onPointerDown={(e) => startDrag(e, p)}
          >
            {p.hasBall && <circle r="4.4" fill="rgba(255,255,255,0.18)" stroke="white" strokeWidth="0.35" />}
            {sel && <circle r="4" fill="none" stroke="#f6c453" strokeWidth="0.5" />}
            {p.marked && <circle r="3.6" fill="none" stroke="#f97316" strokeWidth="0.35" strokeDasharray="0.8 0.6" />}
            <circle r="2.8" fill={fill} stroke="white" strokeWidth="0.45" opacity={isDrag ? 0.4 : 1} />
            {/* Kondisyon: oyuncunun altında küçük çubuk */}
            <rect x="-2.2" y="3.1" width="4.4" height="0.55" rx="0.25" fill="rgba(0,0,0,0.45)" />
            <rect x="-2.2" y="3.1" width={4.4 * Math.max(0, Math.min(1, p.cond))} height="0.55" rx="0.25" fill={condColor(p.cond)} />
            <text y="0.95" textAnchor="middle" fontSize="2.7" fontWeight="800" fill="white">{p.num}</text>
            {(showNames || p.hasBall || sel) && (
              <text y="6" textAnchor="middle" fontSize={p.hasBall ? 2.3 : 1.9} fontWeight={p.hasBall ? 800 : 600} fill="white" stroke="rgba(0,0,0,0.75)" strokeWidth="0.45" paintOrder="stroke">
                {surname}
              </text>
            )}
            {p.yellow > 0 && <rect x="1.7" y="-4" width="1.3" height="1.8" rx="0.2" fill="#facc15" />}
          </g>
        );
      })}

      {drag && (
        <g style={{ transform: `translate(${drag.x}px, ${drag.y}px)` }} pointerEvents="none">
          <circle r="2.6" fill="rgba(246,196,83,0.45)" stroke="#f6c453" strokeWidth="0.4" />
        </g>
      )}

      <g style={{ transform: `translate(${ball.X}px, ${ball.Y}px)`, transition: 'transform 500ms linear' }} pointerEvents="none">
        <circle r="1.3" fill="white" stroke="#111" strokeWidth="0.3" />
      </g>

      {flash && (
        <g key={flash.key} pointerEvents="none" className="animate-[fadeout_3.2s_ease-out_forwards]">
          <rect x={W / 2 - 30} y={H / 2 - 9} width="60" height="18" rx="3" fill="rgba(5,7,15,0.82)" stroke={flash.color} strokeWidth="0.6" />
          <text x={W / 2} y={H / 2 - 0.5} textAnchor="middle" fontSize="6.5" fontWeight="900" fill="white" style={{ fontFamily: 'var(--font-display)' }}>{flash.title}</text>
          <text x={W / 2} y={H / 2 + 5.5} textAnchor="middle" fontSize="2.8" fill="rgba(255,255,255,0.85)">{flash.sub}</text>
        </g>
      )}
    </svg>
  );
}
