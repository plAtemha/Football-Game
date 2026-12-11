import type { RoomSettings } from './types';

export const MILLION = 1_000_000;

export const DEFAULT_SETTINGS: RoomSettings = {
  maxPlayers: 8,
  startingBudget: 100 * MILLION,
  auctionSeconds: 20,
  minIncrement: 500_000,
  matchMinutes: 6,
  playerPool: 'standart',
  transfersEnabled: false,
  squadSize: 18,
  fixtureSystem: 'cift',
};

export const SETTING_LIMITS = {
  maxPlayers: [2, 8],
  startingBudget: [20 * MILLION, 1000 * MILLION],
  auctionSeconds: [8, 90],
  minIncrement: [100_000, 10 * MILLION],
  matchMinutes: [3, 15],
  squadSize: [14, 25],
} as const;

export const MIN_PLAYERS_TO_START = 2;

export function formatMoney(value: number): string {
  if (Math.abs(value) >= MILLION) {
    const m = value / MILLION;
    return `${Number.isInteger(m) ? m : m.toFixed(1)} milyon €`;
  }
  return `${Math.round(value / 1000)} bin €`;
}
