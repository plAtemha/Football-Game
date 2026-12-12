// Teknik direktörün gönderdiği kadro kurulumunu sunucuda doğrular.
import { FORMATION_SLOTS, type Player } from '@/shared/football';
import type { TeamSetup } from '@/shared/team';
import { GameError } from '../rooms/room-error';

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

export function validateSetup(setup: TeamSetup, squad: Player[]): TeamSetup {
  const own = new Set(squad.map((p) => p.id));
  const slots = FORMATION_SLOTS[setup.formation];
  if (!slots) throw new GameError('Geçersiz diziliş');
  if (setup.lineup.length !== 11) throw new GameError('İlk 11 tam olarak 11 oyuncudan oluşmalı');
  const all = [...setup.lineup, ...setup.bench];
  if (new Set(all).size !== all.length) throw new GameError('Bir oyuncu iki kez seçilemez');
  for (const id of all) if (!own.has(id)) throw new GameError('Kadronda olmayan bir oyuncu seçtin');
  if (all.length !== squad.length) throw new GameError('Kadrodaki her oyuncu ya ilk 11 ya da yedeklerde olmalı');
  if (!squad.some((p) => p.position === 'GK')) throw new GameError('Takımında en az bir kaleci olmalı');
  const minBench = Math.min(3, squad.length - 11);
  if (setup.bench.length < minBench) throw new GameError(`En az ${minBench} yedek oyuncu gerekli`);
  const xi = new Set(setup.lineup);
  for (const [key, label] of [
    ['captainId', 'Kaptan'],
    ['penaltyId', 'Penaltıcı'],
    ['freeKickId', 'Serbest vuruşçu'],
    ['cornerId', 'Kornerci'],
  ] as const) {
    if (!xi.has(setup[key])) throw new GameError(`${label} ilk 11'de olmalı`);
  }
  const t = setup.tactics;
  const offsets: TeamSetup['offsets'] = {};
  for (const [id, o] of Object.entries(setup.offsets ?? {})) {
    if (xi.has(id)) offsets[id] = { dx: clamp(o.dx, -25, 25), dy: clamp(o.dy, -25, 25) };
  }
  return {
    ...setup,
    lineup: [...setup.lineup],
    bench: [...setup.bench],
    offsets,
    tactics: {
      ...t,
      marking: t.marking && xi.has(t.marking.markerId) ? t.marking : null,
    },
  };
}
