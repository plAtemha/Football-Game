'use client';
// Canlı maç verisi: sunucudan gelen güncellemeleri toplar, bağlantı kopunca olay geçmişiyle birlikte yeniden senkronlar.
import { useCallback, useEffect, useRef, useState } from 'react';
import type { MatchEvent } from '@/engine/types';
import type { LiveMatchView, LiveSync, LiveTick, MatchPrivate } from '@/shared/live';
import { emit, getSocket } from './socket';

export interface LiveEntry {
  view: LiveMatchView;
  events: MatchEvent[];
  /** Sunucu saati ile istemci saati arasındaki fark (ms) */
  skew: number;
}

export function useLive(active: boolean) {
  const [matches, setMatches] = useState<Record<string, LiveEntry>>({});
  const [privates, setPrivates] = useState<Record<string, MatchPrivate>>({});
  const ref = useRef(matches);
  ref.current = matches;

  const apply = useCallback((t: LiveTick) => {
    setMatches((prev) => {
      const old = prev[t.view.fixtureId];
      let events: MatchEvent[];
      if (t.eventsFrom === 0) events = t.events;
      else if (old && old.events.length === t.eventsFrom) events = [...old.events, ...t.events];
      else if (old && old.events.length >= t.eventsFrom + t.events.length) events = old.events;
      else {
        // Kaçırılan olay var: tam yeniden senkron iste
        void sync();
        events = old?.events ?? [];
      }
      return { ...prev, [t.view.fixtureId]: { view: t.view, events, skew: t.view.serverNow - Date.now() } };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const sync = useCallback(async () => {
    const res = await emit<LiveSync>('match:sync');
    if (!res.ok) return;
    setMatches((prev) => {
      const next = { ...prev };
      for (const t of res.data.ticks) next[t.view.fixtureId] = { view: t.view, events: t.events, skew: t.view.serverNow - Date.now() };
      return next;
    });
    setPrivates((prev) => {
      const next = { ...prev };
      for (const p of res.data.privates) next[p.fixtureId] = p;
      return next;
    });
  }, []);

  useEffect(() => {
    if (!active) return;
    const s = getSocket();
    const onTick = (t: LiveTick) => apply(t);
    const onPrivate = (p: MatchPrivate) => setPrivates((prev) => ({ ...prev, [p.fixtureId]: p }));
    s.on('match:tick', onTick);
    s.on('match:private', onPrivate);
    s.on('connect', sync);
    void sync();
    return () => {
      s.off('match:tick', onTick);
      s.off('match:private', onPrivate);
      s.off('connect', sync);
    };
  }, [active, apply, sync]);

  return { matches, privates };
}

export function minuteLabel(clock: number, half: 1 | 2) {
  const m = Math.floor(clock / 60) + 1;
  if (half === 1 && m > 45) return `45+${m - 45}'`;
  if (half === 2 && m > 90) return `90+${m - 90}'`;
  return `${m}'`;
}

/** Olayın hangi yarıda olduğunu HALFTIME olayına göre bulur */
export function eventLabels(events: MatchEvent[]) {
  let half: 1 | 2 = 1;
  return events.map((e) => {
    const label = minuteLabel(e.clock, half);
    if (e.type === 'HALFTIME') half = 2;
    return label;
  });
}
