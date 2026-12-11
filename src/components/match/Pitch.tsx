'use client';
// Canlı taktik tahtası: üstten görünüşlü saha, 22 oyuncu, top, hücum yönü, kondisyon halkaları, mesafe çizgileri.
// Sahip olduğun takımın oyuncularını sürükleyerek konumlarını değiştirirsin; değişiklik anında sunucuya gider.
import { useMemo, useRef, useState } from 'react';
import type { LiveMatchView, LivePlayer, MatchPrivate } from '@/shared/live';
import { POSITION_TR } from '@/shared/football';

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
}

export function Pitch({ view, priv, mySide, selectedId, onSelect, onMove }: PitchProps) {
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
      {/* Hücum yönü */}
      <g>
        <line x1="40" y1="4" x2="65" y2="4" stroke="rgba(255,255,255,0.7)" strokeWidth="0.5" markerEnd="url(#arrow)" />
        <text x="52.5" y="2.8" textAnchor="middle" fontSize="2.2" fill="rgba(255,255,255,0.8)">Hücum yönü</text>
      </g>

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
        const fill = p.team === 0 ? '#1d4ed8' : '#b91c1c';
        const own = mySide !== null ? mine : p.team === 0;
        return (
          <g
            key={p.id}
            style={{ transform: `translate(${X}px, ${Y}px)`, transition: isDrag ? 'none' : 'transform 650ms linear', cursor: mine ? 'grab' : 'pointer' }}
            onPointerDown={(e) => startDrag(e, p)}
          >
            {sel && <circle r="3.6" fill="none" stroke="#f6c453" strokeWidth="0.4" />}
            {p.marked && <circle r="3.2" fill="none" stroke="#f97316" strokeWidth="0.35" strokeDasharray="0.8 0.6" />}
            <circle r="2.5" fill={fill} stroke={condColor(p.cond)} strokeWidth="0.65" opacity={isDrag ? 0.4 : 1} />
            {own && <circle r="2.5" fill="none" stroke="rgba(246,196,83,0.9)" strokeWidth="0.15" />}
            <text y="0.75" textAnchor="middle" fontSize="2.3" fontWeight="700" fill="white">{p.num}</text>
            <text y="5.1" textAnchor="middle" fontSize="1.7" fill="white" stroke="rgba(0,0,0,0.65)" strokeWidth="0.35" paintOrder="stroke">
              {p.shortName.split(' ').pop()} · {POSITION_TR[p.role]}
            </text>
            {p.yellow > 0 && <rect x="1.4" y="-3.6" width="1.1" height="1.6" fill="#facc15" />}
            {p.hasBall && <circle r="3.1" fill="none" stroke="white" strokeWidth="0.3" />}
          </g>
        );
      })}

      {drag && (
        <g style={{ transform: `translate(${drag.x}px, ${drag.y}px)` }} pointerEvents="none">
          <circle r="2.6" fill="rgba(246,196,83,0.45)" stroke="#f6c453" strokeWidth="0.4" />
        </g>
      )}

      <g style={{ transform: `translate(${ball.X}px, ${ball.Y}px)`, transition: 'transform 500ms linear' }} pointerEvents="none">
        <circle r="1.15" fill="white" stroke="#111" strokeWidth="0.25" />
      </g>
    </svg>
  );
}
