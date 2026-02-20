function toNumber(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function toRate(numerator, denominator) {
  if (!denominator || denominator <= 0) return 0;
  return numerator / denominator;
}

function isBatterBallFaced(record) {
  const extrasType = String(record?.extras?.type || "NONE");
  return extrasType !== "WIDE";
}

function oversTextFromBalls(legalBalls, ballsPerOver) {
  const bpo = toNumber(ballsPerOver) || 6;
  const balls = toNumber(legalBalls);
  const overs = Math.floor(balls / bpo);
  const rem = balls % bpo;
  return `${overs}.${rem}`;
}

function buildEmptyBatter(playerId = null) {
  return {
    playerId: playerId ? String(playerId) : null,
    runs: 0,
    balls: 0,
    fours: 0,
    sixes: 0,
    strikeRate: 0,
  };
}

function buildEmptyBowler(playerId = null, ballsPerOver = 6) {
  return {
    playerId: playerId ? String(playerId) : null,
    legalBalls: 0,
    overs: oversTextFromBalls(0, ballsPerOver),
    runsConceded: 0,
    wickets: 0,
    economy: 0,
  };
}

export function resultTextFromResult(result) {
  if (!result) return null;

  if (result.wonBy === "TIE") return "Match tied";
  if (result.wonBy === "WICKETS") {
    const base = `Won by ${toNumber(result.margin)} wickets`;
    return result.decidedBySuperOver ? `${base} (Super Over)` : base;
  }
  if (result.wonBy === "RUNS") {
    const base = `Won by ${toNumber(result.margin)} runs`;
    return result.decidedBySuperOver ? `${base} (Super Over)` : base;
  }
  return null;
}

export function completionReasonFromFlags({ allOut, ballsDone, targetReached }) {
  if (targetReached) return "TARGET_REACHED";
  if (allOut) return "ALL_OUT";
  if (ballsDone) return "OVERS_COMPLETE";
  return "UNKNOWN";
}

export function computeLiveStateMetrics({ match, state, records }) {
  const inningsNo = toNumber(state?.inningsNo) || 1;
  const ballsPerOver = toNumber(state?.ballsPerOver || match?.ballsPerOver) || 6;
  const runs = toNumber(state?.runs);
  const balls = toNumber(state?.balls);

  const batterMap = new Map();
  const bowlerMap = new Map();
  const outSet = new Set();

  let legalCounter = 0;
  let lastOverBowlerId = null;

  for (const record of records || []) {
    if (record?.kind !== "BALL") continue;
    if (toNumber(record.inningsNo || inningsNo) !== inningsNo) continue;

    const strikerId = record.strikerId ? String(record.strikerId) : null;
    const bowlerId = record.bowlerId ? String(record.bowlerId) : null;
    const runsOffBat = toNumber(record.runsOffBat);
    const overthrowRuns = toNumber(record.overthrowRuns);
    const extrasBase = toNumber(record.extras?.base);
    const extrasRuns = toNumber(record.extras?.runs);
    const total = runsOffBat + overthrowRuns + extrasBase + extrasRuns;
    const batterRuns = runsOffBat + overthrowRuns;

    if (strikerId) {
      const batter = batterMap.get(strikerId) || buildEmptyBatter(strikerId);
      batter.runs += batterRuns;
      if (isBatterBallFaced(record)) batter.balls += 1;
      if (batterRuns === 4) batter.fours += 1;
      if (batterRuns === 6) batter.sixes += 1;
      batterMap.set(strikerId, batter);
    }

    if (bowlerId) {
      const bowler = bowlerMap.get(bowlerId) || buildEmptyBowler(bowlerId, ballsPerOver);
      bowler.runsConceded += total;
      if (record.legal) bowler.legalBalls += 1;
      if (record.wicket?.creditedToBowler) bowler.wickets += 1;
      bowlerMap.set(bowlerId, bowler);
    }

    if (record.wicket?.outBatterId) {
      outSet.add(String(record.wicket.outBatterId));
    }

    if (record.legal) {
      legalCounter += 1;
      if (legalCounter > 0 && legalCounter % ballsPerOver === 0 && bowlerId) {
        lastOverBowlerId = bowlerId;
      }
    }
  }

  for (const batter of batterMap.values()) {
    batter.strikeRate = toRate(batter.runs * 100, batter.balls);
  }

  for (const bowler of bowlerMap.values()) {
    const oversFloat = toRate(bowler.legalBalls, ballsPerOver);
    bowler.overs = oversTextFromBalls(bowler.legalBalls, ballsPerOver);
    bowler.economy = oversFloat > 0 ? bowler.runsConceded / oversFloat : 0;
  }

  const strikerId = state?.strikerId ? String(state.strikerId) : null;
  const nonStrikerId = state?.nonStrikerId ? String(state.nonStrikerId) : null;
  const bowlerId = state?.bowlerId ? String(state.bowlerId) : null;

  const strikerStats = strikerId
    ? (batterMap.get(strikerId) || buildEmptyBatter(strikerId))
    : null;
  const nonStrikerStats = nonStrikerId
    ? (batterMap.get(nonStrikerId) || buildEmptyBatter(nonStrikerId))
    : null;
  const bowlerStats = bowlerId
    ? (bowlerMap.get(bowlerId) || buildEmptyBowler(bowlerId, ballsPerOver))
    : null;

  const currentRR = balls > 0 ? runs / (balls / ballsPerOver) : 0;

  let requiredRR = null;
  let runsNeeded = null;
  let ballsRemaining = null;

  if (state?.target != null) {
    const maxBalls = toNumber(state?.maxBalls) || toNumber(match?.overs) * ballsPerOver;
    runsNeeded = Math.max(toNumber(state.target) - runs, 0);
    ballsRemaining = Math.max(maxBalls - balls, 0);
    requiredRR = runsNeeded === 0
      ? 0
      : ballsRemaining > 0
        ? runsNeeded / (ballsRemaining / ballsPerOver)
        : null;
  }

  return {
    outBatterIds: Array.from(outSet),
    lastOverBowlerId,
    currentRR,
    requiredRR,
    runsNeeded,
    ballsRemaining,
    strikerStats,
    nonStrikerStats,
    bowlerStats,
  };
}
