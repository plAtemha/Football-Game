'use client';
import { useEffect, useState } from 'react';
import { emit } from './socket';
import type { SeasonSummary } from '@/engine/season';

/** Sezon istatistikleri ve ödüller. Bir maç bittiğinde (oynanan maç sayısı değişince) yeniden çekilir. */
export function useSummary(roomKey: string, playedCount: number) {
  const [summary, setSummary] = useState<SeasonSummary | null>(null);
  useEffect(() => {
    let alive = true;
    void emit<SeasonSummary>('season:summary').then((res) => {
      if (alive && res.ok) setSummary(res.data);
    });
    return () => {
      alive = false;
    };
  }, [roomKey, playedCount]);
  return summary;
}
