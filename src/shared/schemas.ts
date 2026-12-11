// İstemciden gelen her mesaj burada doğrulanır. Sunucu, şemaya uymayan veriyi asla işlemez.
import { z } from 'zod';
import { SETTING_LIMITS } from './settings';

const name = z
  .string()
  .trim()
  .min(2, 'İsim en az 2 karakter olmalı')
  .max(20, 'İsim en fazla 20 karakter olabilir')
  .regex(/^[\p{L}\p{N} ._-]+$/u, 'İsimde yalnızca harf, rakam, boşluk ve . _ - kullanılabilir');

export const roomCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9]{6}$/, 'Davet kodu 6 karakter olmalı');

export const createRoomSchema = z.object({ name, teamName: name });
export const joinRoomSchema = z.object({ code: roomCodeSchema, name, teamName: name });
export const resumeSchema = z.object({
  code: roomCodeSchema,
  memberId: z.string().min(1).max(64),
  token: z.string().min(16).max(128),
});
export const readySchema = z.object({ ready: z.boolean() });
export const kickSchema = z.object({ memberId: z.string().min(1).max(64) });
export const teamNameSchema = z.object({ teamName: name });

const range = (k: keyof typeof SETTING_LIMITS) =>
  z.number().int().min(SETTING_LIMITS[k][0]).max(SETTING_LIMITS[k][1]);

export const settingsPatchSchema = z
  .object({
    maxPlayers: range('maxPlayers'),
    startingBudget: range('startingBudget'),
    auctionSeconds: range('auctionSeconds'),
    minIncrement: range('minIncrement'),
    matchMinutes: range('matchMinutes'),
    playerPool: z.enum(['standart', 'genis', 'yildizlar']),
    transfersEnabled: z.boolean(),
    squadSize: range('squadSize'),
    fixtureSystem: z.enum(['cift', 'tek']),
  })
  .partial()
  .strict();

export type SettingsPatch = z.infer<typeof settingsPatchSchema>;

export const bidSchema = z.object({
  lotNo: z.number().int().positive(),
  amount: z.number().int().positive().max(5_000_000_000),
});
export const passSchema = z.object({ lotNo: z.number().int().positive() });
export const auctionFormationSchema = z.object({ formation: z.enum(['4-3-3', '4-2-3-1', '4-4-2', '3-5-2', '5-3-2', '3-4-3', '4-1-4-1']) });

const lvl = z.number().int().min(-2).max(2);
export const tacticsSchema = z
  .object({
    mentality: lvl,
    pressing: lvl,
    width: lvl,
    tempo: lvl,
    defensiveLine: lvl,
    passing: z.enum(['kisa', 'karma', 'direkt']),
    defensiveStyle: z.enum(['normal', 'sert']),
    counter: z.boolean(),
    marking: z.object({ markerId: z.string().max(64), targetId: z.string().max(64) }).nullable(),
  })
  .strict();

const pid = z.string().min(1).max(64);
export const setupSchema = z
  .object({
    formation: z.enum(['4-3-3', '4-2-3-1', '4-4-2', '3-5-2', '5-3-2', '3-4-3', '4-1-4-1']),
    lineup: z.array(pid).length(11),
    bench: z.array(pid).max(30),
    captainId: pid,
    penaltyId: pid,
    freeKickId: pid,
    cornerId: pid,
    tactics: tacticsSchema,
    offsets: z.record(pid, z.object({ dx: z.number().finite(), dy: z.number().finite() })),
  })
  .strict();

export const offerSchema = z
  .object({
    toId: pid,
    offeredPlayerIds: z.array(pid).max(5),
    requestedPlayerIds: z.array(pid).max(5),
    money: z.number().int().min(0).max(5_000_000_000),
  })
  .strict();
export const respondSchema = z.object({ offerId: pid, accept: z.boolean() });
export const cancelOfferSchema = z.object({ offerId: pid });
export const windowSchema = z.object({ open: z.boolean() });

export const matchStartSchema = z.object({}).strict().optional();
export const fixtureRefSchema = z.object({ fixtureId: z.string().min(1).max(64) });
export const matchTacticsSchema = z.object({ fixtureId: z.string().min(1).max(64), tactics: tacticsSchema });
export const matchOffsetsSchema = z.object({
  fixtureId: z.string().min(1).max(64),
  offsets: z.record(z.string().max(64), z.object({ dx: z.number().finite(), dy: z.number().finite() })),
});
export const matchSubSchema = z.object({ fixtureId: z.string().min(1).max(64), outId: z.string().max(64), inId: z.string().max(64) });
export const matchDecisionSchema = z.object({ fixtureId: z.string().min(1).max(64), decisionId: z.string().max(80), optionId: z.string().max(40) });
