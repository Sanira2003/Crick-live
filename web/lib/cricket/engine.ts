import {
  BallSummary,
  BatsmanInningsStats,
  BowlerInningsStats,
  DeliveryEvent,
  DeliveryWicket,
  InningsSetup,
  InningsSnapshot,
  MatchResult,
  MatchStateSnapshot,
  ReplayInput,
  WicketType,
} from "./types";

type MutableInnings = {
  inningsNo: 1 | 2;
  setup?: InningsSetup;
  started: boolean;
  completed: boolean;
  completionReason?: "OVERS_COMPLETED" | "ALL_OUT" | "TARGET_CHASED";
  runs: number;
  wickets: number;
  legalBalls: number;
  strikerId?: string;
  nonStrikerId?: string;
  currentBowlerId?: string;
  needsBowlerChange: boolean;
  batsmanStats: Record<string, BatsmanInningsStats>;
  bowlerStats: Record<string, BowlerInningsStats>;
  dismissedPlayerIds: Set<string>;
  battingPlayerIds: string[];
  bowlingPlayerIds: string[];
  balls: BallSummary[];
};

const BOWLER_WICKET_TYPES = new Set<WicketType>([
  "BOWLED",
  "CAUGHT",
  "LBW",
  "STUMPED",
  "HIT_WICKET",
]);

const RUNOUT_WICKET = "RUN_OUT";

export function formatOvers(legalBalls: number, ballsPerOver: number): string {
  const overs = Math.floor(legalBalls / ballsPerOver);
  const balls = legalBalls % ballsPerOver;
  return `${overs}.${balls}`;
}

function toStrikeRate(runs: number, balls: number): number {
  if (!balls) return 0;
  return Number(((runs / balls) * 100).toFixed(2));
}

function toEconomy(runs: number, balls: number, ballsPerOver: number): number {
  if (!balls) return 0;
  return Number(((runs / balls) * ballsPerOver).toFixed(2));
}

function emptyBatsmanStats(): BatsmanInningsStats {
  return {
    runs: 0,
    balls: 0,
    fours: 0,
    sixes: 0,
    strikeRate: 0,
    isOut: false,
  };
}

function emptyBowlerStats(): BowlerInningsStats {
  return {
    balls: 0,
    overs: "0.0",
    runs: 0,
    wickets: 0,
    economy: 0,
  };
}

function initializeInnings(
  inningsNo: 1 | 2,
  setup: InningsSetup | undefined,
): MutableInnings {
  return {
    inningsNo,
    setup,
    started: Boolean(setup),
    completed: false,
    runs: 0,
    wickets: 0,
    legalBalls: 0,
    strikerId: setup?.strikerId,
    nonStrikerId: setup?.nonStrikerId,
    currentBowlerId: setup?.currentBowlerId,
    needsBowlerChange: false,
    batsmanStats: {},
    bowlerStats: {},
    dismissedPlayerIds: new Set<string>(),
    battingPlayerIds: setup?.battingPlayerIds ?? [],
    bowlingPlayerIds: setup?.bowlingPlayerIds ?? [],
    balls: [],
  };
}

function getOrCreateBatsman(
  innings: MutableInnings,
  playerId: string,
): BatsmanInningsStats {
  if (!innings.batsmanStats[playerId]) {
    innings.batsmanStats[playerId] = emptyBatsmanStats();
  }
  return innings.batsmanStats[playerId];
}

function getOrCreateBowler(
  innings: MutableInnings,
  playerId: string,
): BowlerInningsStats {
  if (!innings.bowlerStats[playerId]) {
    innings.bowlerStats[playerId] = emptyBowlerStats();
  }
  return innings.bowlerStats[playerId];
}

function validateDelivery(delivery: DeliveryEvent): void {
  if (delivery.runsOffBat < 0 || delivery.runsOffBat > 6) {
    throw new Error(`Invalid runsOffBat at seq ${delivery.seq}`);
  }

  if (delivery.extras.runsCompleted < 0) {
    throw new Error(`Invalid extras.runsCompleted at seq ${delivery.seq}`);
  }

  if (delivery.extras.type === "NONE" && delivery.extras.extraRuns !== 0) {
    throw new Error(`extraRuns must be 0 for NONE at seq ${delivery.seq}`);
  }

  if (
    delivery.extras.type !== "NONE" &&
    Math.max(1, delivery.extras.extraRuns) < 1
  ) {
    throw new Error(`extraRuns must be >= 1 for extras at seq ${delivery.seq}`);
  }

  if (!delivery.wicket?.isWicket) {
    return;
  }

  if (delivery.extras.type === "NOBALL" && delivery.wicket.type !== RUNOUT_WICKET) {
    throw new Error(`Only run-out is valid on no-ball at seq ${delivery.seq}`);
  }

  if (
    delivery.extras.type === "WIDE" &&
    ![RUNOUT_WICKET, "STUMPED"].includes(delivery.wicket.type)
  ) {
    throw new Error(`Only run-out/stumped valid on wide at seq ${delivery.seq}`);
  }
}

function decideBallLabel(delivery: DeliveryEvent, totalRuns: number): string {
  const wicket = Boolean(delivery.wicket?.isWicket);

  let base = "0";
  if (delivery.extras.type === "NONE") {
    base = String(delivery.runsOffBat);
  }

  if (delivery.extras.type === "WIDE") {
    base = delivery.extras.extraRuns === 1 ? "Wd" : `Wd+${delivery.extras.extraRuns - 1}`;
  }

  if (delivery.extras.type === "NOBALL") {
    const bonus = Math.max(0, totalRuns - 1);
    base = bonus === 0 ? "Nb" : `Nb+${bonus}`;
  }

  if (!wicket) {
    return base;
  }

  if (base === "0") {
    return "W";
  }

  return `${base}W`;
}

function rotateStrike(innings: MutableInnings): void {
  const currentStriker = innings.strikerId;
  innings.strikerId = innings.nonStrikerId;
  innings.nonStrikerId = currentStriker;
}

function pickNextBatter(innings: MutableInnings, onField: string[]): string | undefined {
  return innings.battingPlayerIds.find(
    (playerId) => !innings.dismissedPlayerIds.has(playerId) && !onField.includes(playerId),
  );
}

function canInningsContinue(innings: MutableInnings): boolean {
  const maxWickets = Math.max(1, innings.battingPlayerIds.length - 1);
  return innings.wickets < maxWickets;
}

function applyWicket(
  innings: MutableInnings,
  wicket: DeliveryWicket,
  delivery: DeliveryEvent,
  strikerAtEnd: string,
  nonStrikerAtEnd: string,
): { strikerAtEnd: string; nonStrikerAtEnd: string } {
  innings.wickets += 1;
  innings.dismissedPlayerIds.add(wicket.playerOutId);

  const outStats = getOrCreateBatsman(innings, wicket.playerOutId);
  outStats.isOut = true;
  outStats.dismissalType = wicket.type;

  if (!canInningsContinue(innings)) {
    return { strikerAtEnd, nonStrikerAtEnd };
  }

  let dismissedEnd: "STRIKER" | "NON_STRIKER" = "STRIKER";

  if (wicket.type === RUNOUT_WICKET && wicket.runoutEnd) {
    dismissedEnd = wicket.runoutEnd === "STRIKER_END" ? "STRIKER" : "NON_STRIKER";
  } else if (wicket.playerOutId === nonStrikerAtEnd) {
    dismissedEnd = "NON_STRIKER";
  }

  const replacement =
    delivery.newBatterId ?? pickNextBatter(innings, [strikerAtEnd, nonStrikerAtEnd]);

  if (!replacement) {
    return { strikerAtEnd, nonStrikerAtEnd };
  }

  if (dismissedEnd === "STRIKER") {
    return {
      strikerAtEnd: replacement,
      nonStrikerAtEnd,
    };
  }

  return {
    strikerAtEnd,
    nonStrikerAtEnd: replacement,
  };
}

function finalizeInningsStatus(
  innings: MutableInnings,
  overs: number,
  ballsPerOver: number,
  target?: number,
): void {
  const maxWickets = Math.max(1, innings.battingPlayerIds.length - 1);
  const maxLegalBalls = overs * ballsPerOver;

  if (typeof target === "number" && innings.runs >= target) {
    innings.completed = true;
    innings.completionReason = "TARGET_CHASED";
    innings.needsBowlerChange = false;
    return;
  }

  if (innings.wickets >= maxWickets) {
    innings.completed = true;
    innings.completionReason = "ALL_OUT";
    innings.needsBowlerChange = false;
    return;
  }

  if (innings.legalBalls >= maxLegalBalls) {
    innings.completed = true;
    innings.completionReason = "OVERS_COMPLETED";
    innings.needsBowlerChange = false;
  }
}

function updateStrikerFromOverride(
  innings: MutableInnings,
  overrides: ReplayInput["strikerOverrides"],
): void {
  if (!overrides?.length || innings.completed || !innings.started) {
    return;
  }

  const override = [...overrides]
    .reverse()
    .find((entry) => entry.inningsNo === innings.inningsNo);

  if (!override) {
    return;
  }

  innings.strikerId = override.strikerId;
  innings.nonStrikerId = override.nonStrikerId;
}

function updateBowlerFromOverride(
  innings: MutableInnings,
  overrides: ReplayInput["bowlerOverrides"],
): void {
  if (!overrides?.length || innings.completed || !innings.started) {
    return;
  }

  const override = [...overrides]
    .reverse()
    .find((entry) => entry.inningsNo === innings.inningsNo);

  if (!override) {
    return;
  }

  if (
    innings.bowlingPlayerIds.length > 0 &&
    !innings.bowlingPlayerIds.includes(override.bowlerId)
  ) {
    return;
  }

  innings.currentBowlerId = override.bowlerId;
  innings.needsBowlerChange = false;
}

function pickLastOverBalls(
  balls: BallSummary[],
  ballsPerOver: number,
  legalBalls: number,
): BallSummary[] {
  if (!balls.length || legalBalls === 0) {
    return [];
  }

  const legalInLastOver =
    legalBalls % ballsPerOver === 0 ? ballsPerOver : legalBalls % ballsPerOver;

  if (legalInLastOver === 0) {
    return [];
  }

  let legalCount = 0;
  const selected: BallSummary[] = [];

  for (let index = balls.length - 1; index >= 0; index -= 1) {
    const ball = balls[index];
    selected.unshift(ball);

    if (ball.isLegal) {
      legalCount += 1;
      if (legalCount === legalInLastOver) {
        break;
      }
    }
  }

  return selected;
}

function buildSnapshot(
  innings: MutableInnings,
  ballsPerOver: number,
  target?: number,
): InningsSnapshot {
  return {
    inningsNo: innings.inningsNo,
    started: innings.started,
    completed: innings.completed,
    completionReason: innings.completionReason,
    battingTeamId: innings.setup?.battingTeamId,
    bowlingTeamId: innings.setup?.bowlingTeamId,
    runs: innings.runs,
    wickets: innings.wickets,
    legalBalls: innings.legalBalls,
    overs: formatOvers(innings.legalBalls, ballsPerOver),
    target,
    strikerId: innings.strikerId,
    nonStrikerId: innings.nonStrikerId,
    currentBowlerId: innings.currentBowlerId,
    needsBowlerChange: innings.needsBowlerChange,
    batsmanStats: innings.batsmanStats,
    bowlerStats: innings.bowlerStats,
    dismissedPlayerIds: [...innings.dismissedPlayerIds],
    battingPlayerIds: innings.battingPlayerIds,
    bowlingPlayerIds: innings.bowlingPlayerIds,
    lastSixBalls: innings.balls.slice(-6),
    lastOverBalls: pickLastOverBalls(
      innings.balls,
      ballsPerOver,
      innings.legalBalls,
    ),
  };
}

function computeResult(innings1: InningsSnapshot, innings2: InningsSnapshot): MatchResult {
  const target = (innings1.runs ?? 0) + 1;

  if (innings2.runs >= target && innings2.battingTeamId) {
    const wicketsLeft = Math.max(0, innings2.battingPlayerIds.length - 1 - innings2.wickets);
    return {
      winnerTeamId: innings2.battingTeamId,
      marginText: `${wicketsLeft} wicket${wicketsLeft === 1 ? "" : "s"}`,
    };
  }

  if (innings1.runs > innings2.runs && innings1.battingTeamId) {
    const runs = innings1.runs - innings2.runs;
    return {
      winnerTeamId: innings1.battingTeamId,
      marginText: `${runs} run${runs === 1 ? "" : "s"}`,
    };
  }

  if (innings2.runs > innings1.runs && innings2.battingTeamId) {
    const wicketsLeft = Math.max(0, innings2.battingPlayerIds.length - 1 - innings2.wickets);
    return {
      winnerTeamId: innings2.battingTeamId,
      marginText: `${wicketsLeft} wicket${wicketsLeft === 1 ? "" : "s"}`,
    };
  }

  return {
    winnerTeamId: null,
    marginText: "Match tied",
  };
}

export function replayMatch(input: ReplayInput): MatchStateSnapshot {
  const deliveries = [...input.deliveries].sort((a, b) => a.seq - b.seq);

  const innings1 = initializeInnings(1, input.inningsSetups[1]);
  const innings2 = initializeInnings(2, input.inningsSetups[2]);

  for (const delivery of deliveries) {
    validateDelivery(delivery);

    const innings = delivery.inningsNo === 1 ? innings1 : innings2;
    if (!innings.started || innings.completed) {
      continue;
    }

    if (delivery.strikerId && delivery.nonStrikerId) {
      innings.strikerId = delivery.strikerId;
      innings.nonStrikerId = delivery.nonStrikerId;
    }

    if (delivery.bowlerId) {
      innings.currentBowlerId = delivery.bowlerId;
    }

    if (!innings.strikerId || !innings.nonStrikerId || !innings.currentBowlerId) {
      throw new Error(`Missing striker/non-striker/bowler at seq ${delivery.seq}`);
    }

    const extrasType = delivery.extras.type;
    const extraRuns = extrasType === "NONE" ? 0 : Math.max(1, delivery.extras.extraRuns);
    const runsCompleted = Math.max(0, delivery.extras.runsCompleted);
    const totalRuns = delivery.runsOffBat + extraRuns;
    const isLegal = extrasType === "NONE";

    innings.runs += totalRuns;

    const striker = getOrCreateBatsman(innings, innings.strikerId);
    striker.runs += delivery.runsOffBat;

    const ballFaced = isLegal || extrasType === "NOBALL";
    if (ballFaced) {
      striker.balls += 1;
    }

    if (delivery.runsOffBat === 4) {
      striker.fours += 1;
    }

    if (delivery.runsOffBat === 6) {
      striker.sixes += 1;
    }

    striker.strikeRate = toStrikeRate(striker.runs, striker.balls);

    const bowler = getOrCreateBowler(innings, innings.currentBowlerId);
    bowler.runs += totalRuns;

    if (isLegal) {
      innings.legalBalls += 1;
      bowler.balls += 1;
    }

    const wicket = delivery.wicket?.isWicket ? delivery.wicket : undefined;
    if (wicket && BOWLER_WICKET_TYPES.has(wicket.type) && wicket.type !== RUNOUT_WICKET) {
      if (extrasType !== "NOBALL") {
        bowler.wickets += 1;
      }
    }

    bowler.overs = formatOvers(bowler.balls, input.config.ballsPerOver);
    bowler.economy = toEconomy(bowler.runs, bowler.balls, input.config.ballsPerOver);

    const crossedOnRuns = (() => {
      if (wicket?.type === RUNOUT_WICKET) {
        const wicketRuns = Math.max(0, wicket.runsCompleted ?? runsCompleted);
        return wicketRuns % 2 === 1;
      }

      if (extrasType === "NONE") {
        return totalRuns % 2 === 1;
      }

      return runsCompleted % 2 === 1;
    })();

    let strikerAtEnd = crossedOnRuns ? innings.nonStrikerId : innings.strikerId;
    let nonStrikerAtEnd = crossedOnRuns ? innings.strikerId : innings.nonStrikerId;

    if (wicket) {
      const replacement = applyWicket(
        innings,
        wicket,
        delivery,
        strikerAtEnd,
        nonStrikerAtEnd,
      );
      strikerAtEnd = replacement.strikerAtEnd;
      nonStrikerAtEnd = replacement.nonStrikerAtEnd;
    }

    innings.strikerId = strikerAtEnd;
    innings.nonStrikerId = nonStrikerAtEnd;

    const target =
      innings.inningsNo === 2 && innings1.completed ? innings1.runs + 1 : undefined;
    finalizeInningsStatus(innings, input.config.overs, input.config.ballsPerOver, target);

    if (
      isLegal &&
      innings.legalBalls % input.config.ballsPerOver === 0 &&
      !innings.completed
    ) {
      rotateStrike(innings);
      innings.needsBowlerChange = true;
    } else if (!innings.completed) {
      innings.needsBowlerChange = false;
    }

    const summary: BallSummary = {
      seq: delivery.seq,
      inningsNo: delivery.inningsNo,
      label: decideBallLabel(delivery, totalRuns),
      isLegal,
      totalRuns,
      wicket: Boolean(wicket),
    };

    innings.balls.push(summary);
  }

  updateStrikerFromOverride(innings1, input.strikerOverrides);
  updateStrikerFromOverride(innings2, input.strikerOverrides);
  updateBowlerFromOverride(innings1, input.bowlerOverrides);
  updateBowlerFromOverride(innings2, input.bowlerOverrides);

  const targetForInnings2 = innings1.completed ? innings1.runs + 1 : undefined;
  const innings1Snapshot = buildSnapshot(innings1, input.config.ballsPerOver);
  const innings2Snapshot = buildSnapshot(
    innings2,
    input.config.ballsPerOver,
    targetForInnings2,
  );

  const maxLegalBalls = input.config.overs * input.config.ballsPerOver;

  if (innings2Snapshot.started && targetForInnings2) {
    const ballsRemaining = Math.max(0, maxLegalBalls - innings2Snapshot.legalBalls);
    const requiredRuns = Math.max(0, targetForInnings2 - innings2Snapshot.runs);
    innings2Snapshot.ballsRemaining = ballsRemaining;
    innings2Snapshot.requiredRuns = requiredRuns;
    innings2Snapshot.requiredRate =
      ballsRemaining > 0
        ? Number(((requiredRuns / ballsRemaining) * input.config.ballsPerOver).toFixed(2))
        : 0;
  }

  let status: MatchStateSnapshot["status"] = "UPCOMING";
  let currentInningsNo: 1 | 2 | null = null;
  let result: MatchResult | undefined;

  if (!innings1Snapshot.started) {
    status = "UPCOMING";
  } else if (!innings1Snapshot.completed) {
    status = "LIVE";
    currentInningsNo = 1;
  } else if (!innings2Snapshot.started) {
    status = "INNINGS_BREAK";
  } else if (!innings2Snapshot.completed) {
    status = "LIVE";
    currentInningsNo = 2;
  } else {
    status = "COMPLETED";
    result = computeResult(innings1Snapshot, innings2Snapshot);
  }

  const nextSeq = deliveries.length
    ? Math.max(...deliveries.map((delivery) => delivery.seq)) + 1
    : 1;

  return {
    status,
    currentInningsNo,
    innings1: innings1Snapshot,
    innings2: innings2Snapshot,
    result,
    deliveriesCount: deliveries.length,
    nextSeq,
  };
}
