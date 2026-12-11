'use client';
import { useEffect, useState } from 'react';
import { emit } from './socket';
import type { Player } from '@/shared/football';

/** Odanın futbolcu havuzunu bir kez çeker (havuz sezon boyunca değişmez) */
export function usePlayers(key: string, enabled: boolean) {
  const [players, setPlayers] = useState<Map<string, Player> | null>(null);
  useEffect(() => {
    setPlayers(null); // yeni sezonda eski havuz kalmasın
    if (!enabled) return;
    let alive = true;
    const load = async (attempt = 0) => {
      const res = await emit<{ seed: number; players: Player[] }>('game:players');
      if (!alive) return;
      if (res.ok) setPlayers(new Map(res.data.players.map((p) => [p.id, p])));
      else if (attempt < 5) setTimeout(() => load(attempt + 1), 1000);
    };
    void load();
    return () => {
      alive = false;
    };
  }, [key, enabled]);
  return players;
}

/** Sunucu saatiyle istemci saati arasındaki farkı hesaba katarak geri sayım */
export function useNow(serverNow: number, intervalMs = 200) {
  const [offset] = useState(() => serverNow - Date.now());
  const [now, setNow] = useState(() => Date.now() + offset);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now() + offset), intervalMs);
    return () => clearInterval(t);
  }, [offset, intervalMs]);
  return now;
}
