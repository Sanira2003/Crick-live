import { HydratedDocument } from "mongoose";
import { replayMatch } from "./engine";
import { addBallSchema, changeBowlerSchema, inningsSetupSchema, swapStrikeSchema } from "./schemas";
import { DeliveryEvent, InningsSetup, MatchStateSnapshot } from "./types";

export type MatchDocumentLike = HydratedDocument<any> & {
  overs: number;
  ballsPerOver: number;
  teamAId: string;
  teamBId: string;
  status: string;
  inningsSetups: Record<string, unknown>;
  deliveries: DeliveryEvent[];
  strikerOverrides: Array<{ inningsNo: 1 | 2; strikerId: string; nonStrikerId: string }>;
  bowlerOverrides: Array<{ inningsNo: 1 | 2; bowlerId: string }>;
  snapshot?: MatchStateSnapshot;
  result?: { winnerTeamId: string | null; marginText: string };
  startedAt?: Date | null;
  completedAt?: Date | null;
};

function toInningsSetups(raw: Record<string, unknown>): Partial<Record<1 | 2, InningsSetup>> {
  const output: Partial<Record<1 | 2, InningsSetup>> = {};

  const first = raw?.["1"];
  const second = raw?.["2"];

  if (first) {
    const parsed = inningsSetupSchema.safeParse(first);
    if (parsed.success) {
      output[1] = parsed.data;
    }
  }

  if (second) {
    const parsed = inningsSetupSchema.safeParse(second);
    if (parsed.success) {
      output[2] = parsed.data;
    }
  }

  return output;
}

export function replayForMatch(match: MatchDocumentLike): MatchStateSnapshot {
  const inningsSetups = toInningsSetups(match.inningsSetups ?? {});
  const deliveries = Array.isArray(match.deliveries) ? match.deliveries : [];

  return replayMatch({
    config: {
      overs: match.overs,
      ballsPerOver: match.ballsPerOver,
      teamAId: String(match.teamAId),
      teamBId: String(match.teamBId),
    },
    inningsSetups,
    deliveries,
    strikerOverrides: match.strikerOverrides ?? [],
    bowlerOverrides: match.bowlerOverrides ?? [],
  });
}

export function syncMatchFromSnapshot(
  match: MatchDocumentLike,
  snapshot: MatchStateSnapshot,
): void {
  match.snapshot = snapshot;
  match.status = snapshot.status;
  match.result = snapshot.result;

  if (snapshot.status === "LIVE" && !match.startedAt) {
    match.startedAt = new Date();
  }

  if (snapshot.status === "COMPLETED") {
    match.completedAt = new Date();
  } else {
    match.completedAt = null;
  }
}

export function currentInningsNo(snapshot: MatchStateSnapshot): 1 | 2 {
  if (snapshot.currentInningsNo) {
    return snapshot.currentInningsNo;
  }

  if (snapshot.status === "INNINGS_BREAK") {
    return 2;
  }

  return 1;
}

export function applyInningsSetup(match: MatchDocumentLike, setupRaw: unknown): MatchStateSnapshot {
  const parsed = inningsSetupSchema.parse(setupRaw);

  const inningsSetups = { ...(match.inningsSetups ?? {}) };
  inningsSetups[String(parsed.inningsNo)] = parsed;
  match.inningsSetups = inningsSetups;
  match.bowlerOverrides = [
    ...(match.bowlerOverrides ?? []).filter(
      (entry: { inningsNo: 1 | 2 }) => entry.inningsNo !== parsed.inningsNo,
    ),
  ];

  const snapshot = replayForMatch(match);
  syncMatchFromSnapshot(match, snapshot);
  return snapshot;
}

export function applyAddBall(match: MatchDocumentLike, ballRaw: unknown): MatchStateSnapshot {
  const parsed = addBallSchema.parse(ballRaw);
  const snapshot = replayForMatch(match);

  if (snapshot.status !== "LIVE") {
    throw new Error("Match is not live. Start innings before scoring.");
  }

  const inningsNo = currentInningsNo(snapshot);
  const innings = inningsNo === 1 ? snapshot.innings1 : snapshot.innings2;

  if (!innings.started || innings.completed) {
    throw new Error("Current innings is not available for scoring.");
  }

  const nextSeq = snapshot.nextSeq;

  const bowlerId = parsed.bowlerId ?? innings.currentBowlerId;
  if (!bowlerId) {
    throw new Error("Bowler is required to score this ball.");
  }

  if (innings.needsBowlerChange) {
    if (!parsed.bowlerId) {
      throw new Error("Please select a new bowler before scoring the next over.");
    }

    if (parsed.bowlerId === innings.currentBowlerId) {
      throw new Error("Bowler must be changed at over end.");
    }
  }

  // Bowler override is only needed until the first scored delivery of that over.
  // After we record a ball with selected bowler, replay should derive bowler from deliveries.
  match.bowlerOverrides = (match.bowlerOverrides ?? []).filter(
    (entry: { inningsNo: 1 | 2 }) => entry.inningsNo !== inningsNo,
  );

  const delivery: DeliveryEvent = {
    seq: nextSeq,
    inningsNo,
    runsOffBat: parsed.runsOffBat,
    extras: parsed.extras,
    wicket: parsed.wicket,
    newBatterId: parsed.newBatterId,
    bowlerId,
    strikerId: parsed.strikerId ?? innings.strikerId,
    nonStrikerId: parsed.nonStrikerId ?? innings.nonStrikerId,
  };

  match.deliveries = [...(match.deliveries ?? []), delivery];

  const nextSnapshot = replayForMatch(match);
  syncMatchFromSnapshot(match, nextSnapshot);
  return nextSnapshot;
}

export function applyUndo(match: MatchDocumentLike): MatchStateSnapshot {
  const deliveries = [...(match.deliveries ?? [])];
  if (!deliveries.length) {
    throw new Error("No delivery available to undo.");
  }

  deliveries.pop();
  match.deliveries = deliveries;

  const snapshot = replayForMatch(match);
  syncMatchFromSnapshot(match, snapshot);
  return snapshot;
}

export function applySwapStrike(match: MatchDocumentLike, swapRaw: unknown): MatchStateSnapshot {
  const parsed = swapStrikeSchema.parse(swapRaw);
  const snapshot = replayForMatch(match);

  const inningsNo = parsed.inningsNo ?? currentInningsNo(snapshot);
  const innings = inningsNo === 1 ? snapshot.innings1 : snapshot.innings2;

  if (!innings.started || innings.completed) {
    throw new Error("Cannot swap strike for a completed/unstarted innings.");
  }

  const strikerId = parsed.strikerId ?? innings.nonStrikerId;
  const nonStrikerId = parsed.nonStrikerId ?? innings.strikerId;

  if (!strikerId || !nonStrikerId) {
    throw new Error("Unable to resolve striker and non-striker.");
  }

  match.strikerOverrides = [
    ...(match.strikerOverrides ?? []).filter(
      (item: { inningsNo: 1 | 2 }) => item.inningsNo !== inningsNo,
    ),
    {
      inningsNo,
      strikerId,
      nonStrikerId,
    },
  ];

  const nextSnapshot = replayForMatch(match);
  syncMatchFromSnapshot(match, nextSnapshot);
  return nextSnapshot;
}

export function applyChangeBowler(match: MatchDocumentLike, payloadRaw: unknown): MatchStateSnapshot {
  const payload = changeBowlerSchema.parse(payloadRaw);
  const snapshot = replayForMatch(match);
  const inningsNo = payload.inningsNo ?? currentInningsNo(snapshot);
  const innings = inningsNo === 1 ? snapshot.innings1 : snapshot.innings2;

  if (!innings.started || innings.completed) {
    throw new Error("Cannot change bowler for completed/unstarted innings.");
  }

  if (!innings.bowlingPlayerIds.includes(payload.bowlerId)) {
    throw new Error("Selected bowler is not in bowling squad.");
  }

  if (payload.bowlerId === innings.currentBowlerId) {
    throw new Error("Select a different bowler.");
  }

  const inningsSetups = { ...(match.inningsSetups ?? {}) };
  const currentSetupRaw = inningsSetups[String(inningsNo)];
  const parsedSetup = inningsSetupSchema.safeParse(currentSetupRaw);

  if (!parsedSetup.success) {
    throw new Error("Innings setup is missing. Start innings first.");
  }

  const setup = {
    ...parsedSetup.data,
    currentBowlerId: payload.bowlerId,
  };

  inningsSetups[String(inningsNo)] = setup;
  match.inningsSetups = inningsSetups;
  match.bowlerOverrides = [
    ...(match.bowlerOverrides ?? []).filter(
      (entry: { inningsNo: 1 | 2 }) => entry.inningsNo !== inningsNo,
    ),
    { inningsNo, bowlerId: payload.bowlerId },
  ];

  const nextSnapshot = replayForMatch(match);
  syncMatchFromSnapshot(match, nextSnapshot);
  return nextSnapshot;
}
