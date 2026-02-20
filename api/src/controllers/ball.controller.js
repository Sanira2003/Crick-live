import { ObjectId } from "mongodb";
import { getMatch, updateMatch } from "../repos/matchById.repo.js";
import {
  getLastDelivery,
  insertDelivery,
  listDeliveries,
  deleteLastDelivery,
} from "../repos/deliveries.repo.js";
import {
  pushInningsSummary,
  setMatchStatusAndState,
  removeInningsSummary,
} from "../repos/matchEngine.repo.js";
import { emitMatchUpdate, emitTournamentUpdated } from "../socket.js";
import { buildTournamentDashboard } from "../services/dashboard.service.js";
import {
  completionReasonFromFlags,
  computeLiveStateMetrics,
  resultTextFromResult,
} from "../stats/liveState.service.js";

const EXTRAS = ["NONE", "WIDE", "NOBALL", "BYE", "LEG_BYE"];
const WICKETS = ["BOWLED", "CAUGHT", "STUMPED", "RUNOUT", "HIT_WICKET", "LBW"];

function isObjectIdStr(x) {
  return typeof x === "string" && ObjectId.isValid(x);
}

function isLegalBall(extrasType) {
  return extrasType !== "WIDE" && extrasType !== "NOBALL";
}

function creditedToBowler(wicketKind) {
  if (wicketKind === "RUNOUT") return false;
  return ["BOWLED", "CAUGHT", "STUMPED", "LBW"].includes(wicketKind);
}

function maxLegalBalls(match) {
  return (match.overs || 0) * (match.ballsPerOver || 0);
}

function battingCountFromMatch(match) {
  return (match.innings?.battingPlayerIds || []).length;
}

function computeResult(match, innings1Runs, innings2State) {
  const chasingRuns = innings2State.runs;

  const batCount = (match.innings?.battingPlayerIds || []).length;
  const wicketsLost = innings2State.wickets;

  if (innings2State.target != null && chasingRuns >= innings2State.target) {
    const wktsRemaining = Math.max(0, batCount - 1 - wicketsLost);
    return {
      winnerTeamId: innings2State.battingTeamId,
      wonBy: "WICKETS",
      margin: wktsRemaining,
    };
  }

  if (chasingRuns === innings1Runs)
    return { winnerTeamId: null, wonBy: "TIE", margin: 0 };

  if (chasingRuns < innings1Runs) {
    return {
      winnerTeamId: innings2State.bowlingTeamId,
      wonBy: "RUNS",
      margin: innings1Runs - chasingRuns,
    };
  }

  return { winnerTeamId: null, wonBy: "TIE", margin: 0 };
}

function withResultSummary(result, completionReason) {
  if (!result) return null;
  return {
    ...result,
    completionReason,
    resultText: resultTextFromResult(result),
  };
}

function withLiveMetrics(match, state, records) {
  return {
    ...state,
    ...computeLiveStateMetrics({
      match,
      state,
      records,
    }),
  };
}

function computeAwaitingBowler(state) {
  if (!state) return false;
  if (state.awaiting) return false;
  const balls = state.balls || 0;
  const bpo = state.ballsPerOver;
  if (!bpo || balls === 0) return false;

  const atOverEnd = balls % bpo === 0;
  if (!atOverEnd) return false;

  const bowlerSetAtBall = Number.isInteger(state.bowlerSetAtBall)
    ? state.bowlerSetAtBall
    : -1;
  return bowlerSetAtBall !== balls;
}

/**
 * Replay ALL records:
 * - BALL: scoring + strike + wicket + over-end strike swap
 * - SET_BATTER: fills end + clears awaiting
 * - SET_BOWLER: sets bowler + clears awaitingBowler
 */
function replayState(baseState, records) {
  // If we have at least one BALL record, use its striker/nonStriker/bowler as seed (prevents “wrong base” bugs)
  const firstBall = records.find((r) => r.kind === "BALL");
  const seedStriker = firstBall?.strikerId ?? baseState.strikerId ?? null;
  const seedNonStriker =
    firstBall?.nonStrikerId ?? baseState.nonStrikerId ?? null;
  const seedBowler = firstBall?.bowlerId ?? baseState.bowlerId ?? null;

  let state = {
    ...baseState,

    strikerId: seedStriker,
    nonStrikerId: seedNonStriker,
    bowlerId: seedBowler,

    runs: 0,
    wickets: 0,
    balls: 0,
    overs: 0,
    lastBall: null,

    awaiting: null, // { end, outBatterId, kind }
    awaitingBowler: false,
    bowlerSetAtBall: Number.isInteger(baseState.bowlerSetAtBall)
      ? baseState.bowlerSetAtBall
      : 0,
  };

  for (const r of records) {
    if (r.kind === "SET_BATTER") {
      // apply only if it matches the expected end
      if (r.end === "STRIKER_END") state.strikerId = r.batterId;
      if (r.end === "NON_STRIKER_END") state.nonStrikerId = r.batterId;
      state.awaiting = null;
      // after batter set, recompute awaitingBowler from current ball count
      state.awaitingBowler = computeAwaitingBowler(state);
      continue;
    }

    if (r.kind === "SET_BOWLER") {
      state.bowlerId = r.bowlerId;
      state.bowlerSetAtBall = state.balls; // mark selected at this boundary
      state.awaitingBowler = false;
      continue;
    }

    // default: treat as BALL
    const d = r;

    const total =
      (d.runsOffBat || 0) +
      (d.overthrowRuns || 0) +
      (d.extras?.base || 0) +
      (d.extras?.runs || 0);

    state.runs += total;

    // legal balls advance ball count
    if (d.legal) {
      state.balls += 1;
      state.overs = Math.floor(state.balls / state.ballsPerOver);
    }

    // Strike swap parity:
    // IMPORTANT: base (the +1 for wide/no-ball) does NOT swap strike.
    const paritySource =
      (d.runsOffBat || 0) + (d.overthrowRuns || 0) + (d.extras?.runs || 0);

    let strikerId = state.strikerId;
    let nonStrikerId = state.nonStrikerId;

    if (paritySource % 2 === 1) {
      [strikerId, nonStrikerId] = [nonStrikerId, strikerId];
    }

    // over-end swap (only on legal ball)
    const overEnded = d.legal && state.balls % state.ballsPerOver === 0;
    if (overEnded) {
      [strikerId, nonStrikerId] = [nonStrikerId, strikerId];
    }

    state.strikerId = strikerId;
    state.nonStrikerId = nonStrikerId;

    // wicket -> create awaiting & clear the correct end
    if (d.wicket?.kind) {
      state.wickets += 1;

      if (d.wicket.newBatterEnd && d.wicket.outBatterId) {
        state.awaiting = {
          end: d.wicket.newBatterEnd,
          outBatterId: d.wicket.outBatterId,
          kind: d.wicket.kind,
        };

        if (d.wicket.newBatterEnd === "STRIKER_END") state.strikerId = null;
        if (d.wicket.newBatterEnd === "NON_STRIKER_END")
          state.nonStrikerId = null;
      }
    }

    state.lastBall = {
      seq: d.seq,
      total,
      legal: !!d.legal,
      runsOffBat: d.runsOffBat || 0,
      overthrowRuns: d.overthrowRuns || 0,
      extras: d.extras,
      wicket: d.wicket,
    };

    // after any ball, compute awaitingBowler (but if awaiting batter, bowler lock should be false)
    state.awaitingBowler = computeAwaitingBowler(state);
    if (state.awaiting) state.awaitingBowler = false;
  }

  return state;
}

function buildReplayBase(match, state) {
  const inningsNo = Number(state?.inningsNo || match?.innings?.current || 1);
  const start = match?.innings?.starts?.[inningsNo] || null;

  return {
    inningsNo,
    battingTeamId: state?.battingTeamId ?? match?.innings?.battingTeamId ?? null,
    bowlingTeamId: state?.bowlingTeamId ?? match?.innings?.bowlingTeamId ?? null,
    strikerId: start?.strikerId ?? state?.strikerId ?? null,
    nonStrikerId: start?.nonStrikerId ?? state?.nonStrikerId ?? null,
    bowlerId: start?.bowlerId ?? state?.bowlerId ?? null,
    runs: 0,
    wickets: 0,
    balls: 0,
    overs: 0,
    ballsPerOver: state?.ballsPerOver || match?.ballsPerOver || 6,
    target: state?.target ?? null,
    lastBall: null,
    awaiting: null,
    awaitingBowler: false,
    bowlerSetAtBall: Number.isInteger(start?.bowlerSetAtBall)
      ? start.bowlerSetAtBall
      : 0,
    outBatterIds: Array.isArray(state?.outBatterIds) ? state.outBatterIds : [],
    lastOverBowlerId: state?.lastOverBowlerId ?? null,
  };
}

function toInningsSummary(state) {
  return {
    inningsNo: state.inningsNo,
    battingTeamId: state.battingTeamId,
    bowlingTeamId: state.bowlingTeamId,
    runs: state.runs,
    wickets: state.wickets,
    balls: state.balls,
    ballsPerOver: state.ballsPerOver,
    endedAt: new Date(),
  };
}

function toInningsBreakState(summary) {
  const balls = Number(summary?.balls || 0);
  const bpo = Number(summary?.ballsPerOver || 0);
  return {
    inningsNo: 1,
    battingTeamId: summary?.battingTeamId ?? null,
    bowlingTeamId: summary?.bowlingTeamId ?? null,
    strikerId: null,
    nonStrikerId: null,
    bowlerId: null,
    runs: Number(summary?.runs || 0),
    wickets: Number(summary?.wickets || 0),
    balls,
    overs: bpo > 0 ? Math.floor(balls / bpo) : 0,
    ballsPerOver: bpo,
    target: null,
    lastBall: null,
    awaiting: null,
    awaitingBowler: false,
    bowlerSetAtBall: balls,
    outBatterIds: [],
    lastOverBowlerId: null,
  };
}

function toInningsOneConfig(match, innings1Summary) {
  const prev = match?.innings || {};
  const battingTeamId =
    innings1Summary?.battingTeamId ?? prev.bowlingTeamId ?? prev.battingTeamId ?? null;
  const bowlingTeamId =
    innings1Summary?.bowlingTeamId ?? prev.battingTeamId ?? prev.bowlingTeamId ?? null;

  const battingPlayerIds = Array.isArray(prev.bowlingPlayerIds)
    ? prev.bowlingPlayerIds
    : Array.isArray(prev.battingPlayerIds)
      ? prev.battingPlayerIds
      : [];
  const bowlingPlayerIds = Array.isArray(prev.battingPlayerIds)
    ? prev.battingPlayerIds
    : Array.isArray(prev.bowlingPlayerIds)
      ? prev.bowlingPlayerIds
      : [];

  return {
    current: 1,
    battingTeamId,
    bowlingTeamId,
    battingPlayerIds,
    bowlingPlayerIds,
    starts: prev.starts || {},
  };
}

export async function getDeliveries(req, res) {
  const { matchId } = req.params;
  const inningsNo = Number(req.query.inningsNo || 1);
  const includeEvents = String(req.query.includeEvents || "0") === "1";

  if (!isObjectIdStr(matchId)) {
    return res.status(400).json({ ok: false, message: "Invalid matchId" });
  }

  const match = await getMatch(matchId);
  if (!match)
    return res.status(404).json({ ok: false, message: "Match not found" });

  const list = await listDeliveries(matchId, inningsNo);
  const data = includeEvents ? list : list.filter((r) => r.kind === "BALL");
  return res.json({ ok: true, data });
}

export async function postBall(req, res) {
  const { matchId } = req.params;

  if (!isObjectIdStr(matchId)) {
    return res.status(400).json({ ok: false, message: "Invalid matchId" });
  }

  const match = await getMatch(matchId);
  if (!match)
    return res.status(404).json({ ok: false, message: "Match not found" });
  if (match.status !== "LIVE")
    return res.status(400).json({ ok: false, message: "Match is not LIVE" });

  const state = match.currentState;
  if (!state)
    return res
      .status(400)
      .json({ ok: false, message: "Match state not initialized" });

  if (state.awaiting) {
    return res.status(400).json({
      ok: false,
      message: "Select new batter first",
      awaiting: state.awaiting,
    });
  }

  if (state.awaitingBowler) {
    return res.status(400).json({
      ok: false,
      message: "Select bowler first (over ended)",
    });
  }

  // sanity
  if (state.strikerId && !isObjectIdStr(state.strikerId)) {
    return res
      .status(500)
      .json({ ok: false, message: "Bad state: strikerId invalid" });
  }
  if (state.nonStrikerId && !isObjectIdStr(state.nonStrikerId)) {
    return res
      .status(500)
      .json({ ok: false, message: "Bad state: nonStrikerId invalid" });
  }
  if (state.bowlerId && !isObjectIdStr(state.bowlerId)) {
    return res
      .status(500)
      .json({ ok: false, message: "Bad state: bowlerId invalid" });
  }

  const payload = req.body || {};

  const extrasType = payload.extras?.type || "NONE";
  const base = Number(payload.extras?.base ?? 0);
  const extraRuns = Number(payload.extras?.runs ?? 0);

  const runsOffBat = Number(payload.runsOffBat ?? 0);
  const overthrowRuns = Number(payload.overthrowRuns ?? 0);

  const wicket = payload.wicket ?? null;

  // validation
  if (!EXTRAS.includes(extrasType))
    return res.status(400).json({ ok: false, message: "extras.type invalid" });

  if (!Number.isInteger(runsOffBat) || runsOffBat < 0 || runsOffBat > 6)
    return res
      .status(400)
      .json({ ok: false, message: "runsOffBat must be 0..6" });

  if (
    !Number.isInteger(overthrowRuns) ||
    overthrowRuns < 0 ||
    overthrowRuns > 20
  )
    return res
      .status(400)
      .json({ ok: false, message: "overthrowRuns invalid" });

  if (!Number.isInteger(base) || base < 0)
    return res.status(400).json({ ok: false, message: "extras.base invalid" });
  if (!Number.isInteger(extraRuns) || extraRuns < 0)
    return res.status(400).json({ ok: false, message: "extras.runs invalid" });

  // wide/no-ball must have base 1
  if (extrasType === "WIDE" || extrasType === "NOBALL") {
    if (base !== 1)
      return res
        .status(400)
        .json({ ok: false, message: "extras.base must be 1 for WIDE/NOBALL" });
  } else {
    if (base !== 0)
      return res.status(400).json({
        ok: false,
        message: "extras.base must be 0 for NONE/BYE/LEG_BYE",
      });
  }

  // wide can't have bat runs
  if (extrasType === "WIDE" && runsOffBat !== 0)
    return res
      .status(400)
      .json({ ok: false, message: "runsOffBat must be 0 for WIDE" });

  // boundary rule: keep extraRuns 0 when bat is 4/6
  if ((runsOffBat === 4 || runsOffBat === 6) && extraRuns !== 0) {
    return res.status(400).json({
      ok: false,
      message:
        "extras.runs must be 0 when runsOffBat is 4 or 6 (use overthrowRuns if needed)",
    });
  }

  // compute over-end for this ball (if legal)
  const legal = isLegalBall(extrasType);

  // wicket
  let wicketDoc = null;
  if (wicket !== null) {
    if (!WICKETS.includes(wicket.kind)) {
      return res
        .status(400)
        .json({ ok: false, message: "wicket.kind invalid" });
    }

    if (wicket.kind === "LBW" && !match.allowLbw) {
      return res.status(400).json({
        ok: false,
        message: "LBW is disabled for this match",
      });
    }

    if (wicket.kind === "RUNOUT") {
      const outRole = wicket.outRole;
      const newBatterEnd = wicket.newBatterEnd;

      if (!["STRIKER", "NON_STRIKER"].includes(outRole)) {
        return res.status(400).json({
          ok: false,
          message: "RUNOUT requires wicket.outRole STRIKER/NON_STRIKER",
        });
      }
      if (!["STRIKER_END", "NON_STRIKER_END"].includes(newBatterEnd)) {
        return res.status(400).json({
          ok: false,
          message:
            "RUNOUT requires wicket.newBatterEnd STRIKER_END/NON_STRIKER_END",
        });
      }

      const outBatterId =
        outRole === "STRIKER" ? state.strikerId : state.nonStrikerId;
      if (!outBatterId) {
        return res.status(400).json({
          ok: false,
          message: "RUNOUT: missing batter at selected outRole",
        });
      }

      wicketDoc = {
        kind: "RUNOUT",
        outBatterId,
        outRole,
        newBatterEnd,
        creditedToBowler: false,
      };
    } else {
      // striker is out (softball: bowler credited only for bowled/caught/stumped)
      wicketDoc = {
        kind: wicket.kind,
        outBatterId: state.strikerId,
        outRole: "STRIKER",
        newBatterEnd: "STRIKER_END",
        creditedToBowler: creditedToBowler(wicket.kind),
      };
    }
  }

  // seq
  const last = await getLastDelivery(matchId, state.inningsNo);
  const nextSeq = last ? last.seq + 1 : 1;

  const deliveryDoc = {
    kind: "BALL",
    matchId: new ObjectId(matchId),
    inningsNo: state.inningsNo,
    seq: nextSeq,

    strikerId: state.strikerId,
    nonStrikerId: state.nonStrikerId,
    bowlerId: state.bowlerId,

    legal,
    runsOffBat,
    overthrowRuns,
    extras: { type: extrasType, base, runs: extraRuns },
    wicket: wicketDoc,

    createdAt: new Date(),
  };

  const saved = await insertDelivery(deliveryDoc);

  // recompute state from records (BALL + events)
  const records = await listDeliveries(matchId, state.inningsNo);
  let newState = replayState(buildReplayBase(match, state), records);
  newState = withLiveMetrics(match, newState, records);

  // ---- innings/match end checks ----
  const limitBalls = maxLegalBalls(match);
  const batters = battingCountFromMatch(match);

  const allOut = batters > 0 && newState.wickets >= batters - 1;
  const ballsDone = limitBalls > 0 && newState.balls >= limitBalls;
  const targetReached =
    newState.inningsNo === 2 &&
    newState.target != null &&
    newState.runs >= newState.target;

  const inningsEnded = allOut || ballsDone || targetReached;
  const completionReason = completionReasonFromFlags({
    allOut,
    ballsDone,
    targetReached,
  });

  if (inningsEnded) {
    newState.awaiting = null;
    newState.awaitingBowler = false;

    const afterSummary = await pushInningsSummary(matchId, toInningsSummary(newState));

    if (newState.inningsNo === 1) {
      // innings 1 -> break
      let breakState = {
        ...newState,
        strikerId: null,
        nonStrikerId: null,
        bowlerId: null,
      };
      breakState = withLiveMetrics(match, breakState, records);

      const updatedMatch = await setMatchStatusAndState(matchId, {
        status: "INNINGS_BREAK",
        currentState: breakState,
        result: null,
      });

      emitMatchUpdate(updatedMatch);
      const dashboard = await buildTournamentDashboard(match.tournamentId);
      emitTournamentUpdated(match.tournamentId, {
        changed: "matchStatusChanged",
        matchId: String(updatedMatch._id),
        status: updatedMatch.status,
        dashboard,
      });

      return res
        .status(201)
        .json({ ok: true, data: { match: updatedMatch, delivery: saved } });
    }

    // innings 2 -> completed
    const summaries = afterSummary.inningsSummaries || [];
    const i1 = summaries.find((s) => s.inningsNo === 1);
    const innings1Runs = i1 ? Number(i1.runs) : null;

    const result =
      innings1Runs == null
        ? null
        : withResultSummary(
          computeResult(match, innings1Runs, newState),
          completionReason,
        );

    const updatedMatch = await setMatchStatusAndState(matchId, {
      status: "COMPLETED",
      currentState: newState,
      result,
    });

    emitMatchUpdate(updatedMatch);
    const dashboard = await buildTournamentDashboard(match.tournamentId);
    emitTournamentUpdated(match.tournamentId, {
      changed: "matchCompleted",
      matchId: String(updatedMatch._id),
      status: updatedMatch.status,
      dashboard,
    });

    return res
      .status(201)
      .json({ ok: true, data: { match: updatedMatch, delivery: saved } });
  }

  // normal flow
  const updatedMatch = await updateMatch(matchId, { currentState: newState });
  emitMatchUpdate(updatedMatch);
  return res
    .status(201)
    .json({ ok: true, data: { match: updatedMatch, delivery: saved } });
}

/**
 * Undo removes the last record (ball or event),
 * then replays records to rebuild state.
 */
export async function postUndo(req, res) {
  const { matchId } = req.params;

  if (!isObjectIdStr(matchId))
    return res.status(400).json({ ok: false, message: "Invalid matchId" });

  const match = await getMatch(matchId);
  if (!match)
    return res.status(404).json({ ok: false, message: "Match not found" });

  const state = match.currentState;
  if (!state)
    return res
      .status(400)
      .json({ ok: false, message: "Match state not initialized" });

  if (!["LIVE", "INNINGS_BREAK", "COMPLETED"].includes(match.status)) {
    return res
      .status(400)
      .json({ ok: false, message: "Undo not allowed in current status" });
  }

  const removed = await deleteLastDelivery(matchId, state.inningsNo);
  if (!removed)
    return res
      .status(400)
      .json({ ok: false, message: "No deliveries to undo" });

  const records = await listDeliveries(matchId, state.inningsNo);
  let newState = replayState(buildReplayBase(match, state), records);
  newState = withLiveMetrics(match, newState, records);

  // recompute ended flags
  const limitBalls = maxLegalBalls(match);
  const batters = battingCountFromMatch(match);

  const allOut = batters > 0 && newState.wickets >= batters - 1;
  const ballsDone = limitBalls > 0 && newState.balls >= limitBalls;
  const targetReached =
    newState.inningsNo === 2 &&
    newState.target != null &&
    newState.runs >= newState.target;

  const inningsEnded = allOut || ballsDone || targetReached;
  const completionReason = completionReasonFromFlags({
    allOut,
    ballsDone,
    targetReached,
  });

  // Decide status
  if (newState.inningsNo === 1) {
    if (inningsEnded) {
      // still break
      await pushInningsSummary(matchId, toInningsSummary(newState));
      let breakState = {
        ...newState,
        strikerId: null,
        nonStrikerId: null,
        bowlerId: null,
      };
      breakState = withLiveMetrics(match, breakState, records);
      const updated = await setMatchStatusAndState(matchId, {
        status: "INNINGS_BREAK",
        currentState: breakState,
        result: null,
      });
      emitMatchUpdate(updated);
      const dashboard = await buildTournamentDashboard(match.tournamentId);
      emitTournamentUpdated(match.tournamentId, {
        changed: "undo",
        matchId: String(updated._id),
        status: updated.status,
        dashboard,
      });
      return res.json({ ok: true, data: { removed, match: updated } });
    }

    // back to live -> remove innings 1 summary if it exists
    await removeInningsSummary(matchId, 1);
    const updated = await setMatchStatusAndState(matchId, {
      status: "LIVE",
      currentState: newState,
      result: null,
    });
    emitMatchUpdate(updated);
    const dashboard = await buildTournamentDashboard(match.tournamentId);
    emitTournamentUpdated(match.tournamentId, {
      changed: "undo",
      matchId: String(updated._id),
      status: updated.status,
      dashboard,
    });
    return res.json({ ok: true, data: { removed, match: updated } });
  }

  // innings 2
  if (records.length === 0) {
    await removeInningsSummary(matchId, 2);
    const summaries = match.inningsSummaries || [];
    const i1 = summaries.find((s) => s.inningsNo === 1);
    if (!i1) {
      const updated = await setMatchStatusAndState(matchId, {
        status: "LIVE",
        currentState: newState,
        result: null,
      });
      emitMatchUpdate(updated);
      const dashboard = await buildTournamentDashboard(match.tournamentId);
      emitTournamentUpdated(match.tournamentId, {
        changed: "undo",
        matchId: String(updated._id),
        status: updated.status,
        dashboard,
      });
      return res.json({ ok: true, data: { removed, match: updated } });
    }

    let breakState = toInningsBreakState(i1);
    breakState = withLiveMetrics(match, breakState, records);
    const inningsOne = toInningsOneConfig(match, i1);
    const updated = await setMatchStatusAndState(matchId, {
      status: "INNINGS_BREAK",
      innings: inningsOne,
      currentState: breakState,
      result: null,
    });
    emitMatchUpdate(updated);
    const dashboard = await buildTournamentDashboard(match.tournamentId);
    emitTournamentUpdated(match.tournamentId, {
      changed: "undo",
      matchId: String(updated._id),
      status: updated.status,
      dashboard,
    });
    return res.json({ ok: true, data: { removed, match: updated } });
  }

  if (inningsEnded) {
    const afterSummary = await pushInningsSummary(matchId, toInningsSummary(newState));
    const summaries = afterSummary.inningsSummaries || [];
    const i1 = summaries.find((s) => s.inningsNo === 1);
    const innings1Runs = i1 ? Number(i1.runs) : null;
    const result =
      innings1Runs == null
        ? null
        : withResultSummary(
          computeResult(match, innings1Runs, newState),
          completionReason,
        );

    const updated = await setMatchStatusAndState(matchId, {
      status: "COMPLETED",
      currentState: newState,
      result,
    });
    emitMatchUpdate(updated);
    const dashboard = await buildTournamentDashboard(match.tournamentId);
    emitTournamentUpdated(match.tournamentId, {
      changed: "undo",
      matchId: String(updated._id),
      status: updated.status,
      dashboard,
    });
    return res.json({ ok: true, data: { removed, match: updated } });
  }

  // back to live -> clear summary 2 + clear result
  await removeInningsSummary(matchId, 2);
  const updated = await setMatchStatusAndState(matchId, {
    status: "LIVE",
    currentState: newState,
    result: null,
  });
  emitMatchUpdate(updated);
  const dashboard = await buildTournamentDashboard(match.tournamentId);
  emitTournamentUpdated(match.tournamentId, {
    changed: "undo",
    matchId: String(updated._id),
    status: updated.status,
    dashboard,
  });
  return res.json({ ok: true, data: { removed, match: updated } });
}
