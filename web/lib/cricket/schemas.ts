import { z } from "zod";
import { EXTRAS_TYPES, RUNOUT_ENDS, WICKET_TYPES } from "./types";

export const idSchema = z.string().min(1);

const logoUrlSchema = z
  .string()
  .trim()
  .min(1)
  .refine(
    (value) => {
      if (value.startsWith("/uploads/")) {
        return true;
      }

      try {
        const parsed = new URL(value);
        return parsed.protocol === "http:" || parsed.protocol === "https:";
      } catch {
        return false;
      }
    },
    { message: "Logo must be an absolute URL or /uploads/* path" },
  );

export const tournamentCreateSchema = z.object({
  name: z.string().trim().min(1),
  logoUrl: logoUrlSchema,
  status: z.enum(["DRAFT", "ACTIVE", "ARCHIVED"]).optional(),
});

export const tournamentUpdateSchema = z.object({
  name: z.string().trim().min(1).optional(),
  logoUrl: logoUrlSchema.optional(),
  status: z.enum(["DRAFT", "ACTIVE", "ARCHIVED"]).optional(),
});

export const playerSchema = z.object({
  _id: z.string().optional(),
  name: z.string().trim().min(1),
});

export const teamCreateSchema = z.object({
  name: z.string().trim().min(1),
  logoUrl: logoUrlSchema,
  players: z.array(playerSchema).default([]),
});

export const teamUpdateSchema = z.object({
  name: z.string().trim().min(1).optional(),
  logoUrl: logoUrlSchema.optional(),
  players: z.array(playerSchema).optional(),
  isDeleted: z.boolean().optional(),
});

export const matchCreateSchema = z
  .object({
    teamAId: idSchema,
    teamBId: idSchema,
    overs: z.coerce.number().int().min(1).max(50),
    ballsPerOver: z.coerce.number().int().min(4).max(8),
  })
  .refine((value) => value.teamAId !== value.teamBId, {
    message: "Both teams must be different",
    path: ["teamBId"],
  });

export const tossSchema = z
  .object({
    tossWinnerTeamId: idSchema,
    tossDecision: z.enum(["BAT", "BOWL"]),
  })
  .strict();

export const inningsSetupSchema = z
  .object({
    inningsNo: z.union([z.literal(1), z.literal(2)]),
    battingTeamId: idSchema,
    bowlingTeamId: idSchema,
    battingPlayerIds: z.array(idSchema).min(6).max(11),
    bowlingPlayerIds: z.array(idSchema).min(6).max(11),
    strikerId: idSchema,
    nonStrikerId: idSchema,
    currentBowlerId: idSchema,
  })
  .refine((value) => value.strikerId !== value.nonStrikerId, {
    message: "Striker and non-striker must be different",
    path: ["nonStrikerId"],
  });

export const deliveryExtrasSchema = z
  .object({
    type: z.enum(EXTRAS_TYPES),
    extraRuns: z.coerce.number().int().min(0),
    runsCompleted: z.coerce.number().int().min(0).default(0),
  })
  .superRefine((value, ctx) => {
    if (value.type === "NONE" && value.extraRuns !== 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "extraRuns must be 0 when extras type is NONE",
        path: ["extraRuns"],
      });
    }

    if (value.type !== "NONE" && value.extraRuns < 1) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "extraRuns must be at least 1 for WIDE/NOBALL",
        path: ["extraRuns"],
      });
    }
  });

export const wicketSchema = z
  .object({
    isWicket: z.boolean(),
    type: z.enum(WICKET_TYPES),
    playerOutId: idSchema,
    runoutEnd: z.enum(RUNOUT_ENDS).optional(),
    runsCompleted: z.coerce.number().int().min(0).optional(),
  })
  .superRefine((value, ctx) => {
    if (value.type === "RUN_OUT" && !value.runoutEnd) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "runoutEnd is required for run-out",
        path: ["runoutEnd"],
      });
    }
  });

export const addBallSchema = z.object({
  runsOffBat: z.coerce.number().int().min(0).max(6),
  extras: deliveryExtrasSchema,
  wicket: wicketSchema.optional(),
  newBatterId: idSchema.optional(),
  bowlerId: idSchema.optional(),
  strikerId: idSchema.optional(),
  nonStrikerId: idSchema.optional(),
});

export const swapStrikeSchema = z
  .object({
    inningsNo: z.union([z.literal(1), z.literal(2)]).optional(),
    strikerId: idSchema.optional(),
    nonStrikerId: idSchema.optional(),
  })
  .strict();

export const changeBowlerSchema = z
  .object({
    inningsNo: z.union([z.literal(1), z.literal(2)]).optional(),
    bowlerId: idSchema,
  })
  .strict();

export const adminLoginSchema = z.object({
  username: z.string().trim().min(1),
  password: z.string().min(1),
});
