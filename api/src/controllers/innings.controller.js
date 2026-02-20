import { ObjectId } from "mongodb";
import { getMatch } from "../repos/matchById.repo.js";
import { setMatchStatusAndState } from "../repos/matchEngine.repo.js";
import { emitMatchUpdate, emitTournamentUpdated } from "../socket.js";
import { computeLiveStateMetrics } from "../stats/liveState.service.js";
import {
  girlsPhaseForMatch,
  inningsGenderBuckets,
  PHASE_GIRLS,
} from "../utils/girlsOver.js";

function isObjectIdStr(x) {
  return typeof x === "string" && ObjectId.isValid(x);
}

export async function postStartInnings2(req, res) {
  const { matchId } = req.params;
  const { strikerId, nonStrikerId, bowlerId } = req.body || {};

  if (!isObjectIdStr(matchId)) {
    return res.status(400).json({ ok: false, message: "Invalid matchId" });
  }
  if (
    !isObjectIdStr(strikerId) ||
    !isObjectIdStr(nonStrikerId) ||
    !isObjectIdStr(bowlerId)
  ) {
    return res
      .status(400)
      .json({ ok: false, message: "Invalid strikerId/nonStrikerId/bowlerId" });
  }
  if (strikerId === nonStrikerId) {
    return res.status(400).json({
      ok: false,
      message: "strikerId and nonStrikerId must be different",
    });
  }

  const match = await getMatch(matchId);
  if (!match)
    return res.status(404).json({ ok: false, message: "Match not found" });

  if (match.status !== "INNINGS_BREAK") {
    return res
      .status(400)
      .json({ ok: false, message: "Match is not in INNINGS_BREAK" });
  }

  const summaries = match.inningsSummaries || [];
  const i1 = summaries.find((s) => s.inningsNo === 1);
  if (!i1) {
    return res
      .status(400)
      .json({ ok: false, message: "Missing innings 1 summary" });
  }

  const prevInnings = match.innings;
  if (!prevInnings?.battingPlayerIds || !prevInnings?.bowlingPlayerIds) {
    return res
      .status(400)
      .json({ ok: false, message: "Match innings players not initialized" });
  }

  // swap teams + players for innings 2
  const battingTeamId = prevInnings.bowlingTeamId;
  const bowlingTeamId = prevInnings.battingTeamId;

  const battingPlayerIds = (prevInnings.bowlingPlayerIds || []).map((id) =>
    String(id),
  );
  const bowlingPlayerIds = (prevInnings.battingPlayerIds || []).map((id) =>
    String(id),
  );
  const prevGenderBuckets = inningsGenderBuckets(prevInnings);
  const battingMalePlayerIds = prevGenderBuckets.bowlingMalePlayerIds;
  const battingFemalePlayerIds = prevGenderBuckets.bowlingFemalePlayerIds;
  const bowlingMalePlayerIds = prevGenderBuckets.battingMalePlayerIds;
  const bowlingFemalePlayerIds = prevGenderBuckets.battingFemalePlayerIds;

  if (
    !battingPlayerIds.includes(strikerId) ||
    !battingPlayerIds.includes(nonStrikerId)
  ) {
    return res.status(400).json({
      ok: false,
      message: "Strikers must be from batting team players",
    });
  }
  if (!bowlingPlayerIds.includes(bowlerId)) {
    return res
      .status(400)
      .json({ ok: false, message: "Bowler must be from bowling team players" });
  }

  const phase = girlsPhaseForMatch(match);
  if (phase === PHASE_GIRLS && match.girlsOverEnabled) {
    if (
      !battingFemalePlayerIds.includes(strikerId) ||
      !battingFemalePlayerIds.includes(nonStrikerId)
    ) {
      return res.status(400).json({
        ok: false,
        message: "Girls phase requires striker/non-striker from girls only",
      });
    }
    if (!bowlingFemalePlayerIds.includes(bowlerId)) {
      return res.status(400).json({
        ok: false,
        message: "Girls phase requires bowler from girls only",
      });
    }
  } else {
    if (
      !battingMalePlayerIds.includes(strikerId) ||
      !battingMalePlayerIds.includes(nonStrikerId)
    ) {
      return res.status(400).json({
        ok: false,
        message: "Only boys can bat in BOYS phase",
      });
    }
    if (!bowlingMalePlayerIds.includes(bowlerId)) {
      return res.status(400).json({
        ok: false,
        message: "Only boys can bowl in BOYS phase",
      });
    }
  }

  const target = Number(i1.runs) + 1;

  const newInnings = {
    current: 2,
    battingTeamId,
    bowlingTeamId,
    battingPlayerIds,
    bowlingPlayerIds,
    battingMalePlayerIds,
    battingFemalePlayerIds,
    bowlingMalePlayerIds,
    bowlingFemalePlayerIds,
    starts: {
      ...(prevInnings.starts || {}),
      2: { strikerId, nonStrikerId, bowlerId, phase },
    },
  };

  const newState = {
    inningsNo: 2,
    girlsOverEnabled: !!match.girlsOverEnabled,
    phase,
    girlsPhaseBallsConsumed: 0,
    battingTeamId,
    bowlingTeamId,

    strikerId,
    nonStrikerId,
    bowlerId,

    runs: 0,
    wickets: 0,
    balls: 0,
    overs: 0,
    ballsPerOver: match.ballsPerOver,

    target,
    lastBall: null,

    awaiting: null,
    awaitingBowler: false,
    bowlerSetAtBall: 0,
    outBatterIds: [],
    lastOverBowlerId: null,
  };

  const newStateWithMetrics = {
    ...newState,
    ...computeLiveStateMetrics({
      match,
      state: newState,
      records: [],
    }),
  };

  const updated = await setMatchStatusAndState(matchId, {
    status: "LIVE",
    innings: newInnings,
    currentState: newStateWithMetrics,
  });

  emitMatchUpdate(updated);
  emitTournamentUpdated(match.tournamentId, {
    changed: "matchStatusChanged",
    matchId: String(updated._id),
    status: updated.status,
  });

  return res.json({ ok: true, data: updated });
}
