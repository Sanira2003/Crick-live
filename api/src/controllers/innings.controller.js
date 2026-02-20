import { ObjectId } from "mongodb";
import { getMatch } from "../repos/matchById.repo.js";
import { getTeam } from "../repos/teamsById.repo.js";
import { setMatchStatusAndState } from "../repos/matchEngine.repo.js";
import { emitMatchUpdate, emitTournamentUpdated } from "../socket.js";
import { computeLiveStateMetrics } from "../stats/liveState.service.js";
import {
  girlsPhaseForMatch,
  inningsGenderBuckets,
  PHASE_BOYS,
  PHASE_GIRLS,
} from "../utils/girlsOver.js";

function isObjectIdStr(x) {
  return typeof x === "string" && ObjectId.isValid(x);
}

function opponentTeamId(match, teamId) {
  const teamAId = String(match?.teamAId || "");
  const teamBId = String(match?.teamBId || "");
  const id = String(teamId || "");
  if (!id) return "";
  if (id === teamAId) return teamBId;
  if (id === teamBId) return teamAId;
  return "";
}

function superOverAbsoluteInningsNo(round, superOverInningsNo) {
  const r = Number(round);
  const i = Number(superOverInningsNo);
  return 2 + (r - 1) * 2 + i;
}

function initialSuperOverFirstBattingTeamId(match) {
  const summaries = match?.inningsSummaries || [];
  const regularInnings2 = summaries.find((summary) => Number(summary?.inningsNo) === 2);
  if (regularInnings2?.battingTeamId) {
    return String(regularInnings2.battingTeamId);
  }
  if (match?.innings?.battingTeamId) {
    return String(match.innings.battingTeamId);
  }
  return "";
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
  if (match.currentState?.awaitingSuperOverStart) {
    return res.status(400).json({
      ok: false,
      message: "Use start-super-over for super over restart",
    });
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

export async function postStartSuperOver(req, res) {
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

  const pending = match.currentState;
  if (!pending?.awaitingSuperOverStart) {
    return res.status(400).json({
      ok: false,
      message: "Super over is not pending",
    });
  }

  const round = Number(pending.superOverRound || 1);
  const superOverInningsNo = Number(pending.superOverInningsNo || 1);
  if (![1, 2].includes(superOverInningsNo)) {
    return res.status(400).json({
      ok: false,
      message: "Bad super over state: innings marker invalid",
    });
  }

  const firstBattingTeamId =
    String(pending.superOverFirstBattingTeamId || "") ||
    initialSuperOverFirstBattingTeamId(match);
  if (!firstBattingTeamId) {
    return res.status(400).json({
      ok: false,
      message: "Cannot determine first batting team for super over",
    });
  }

  const secondBattingTeamId = opponentTeamId(match, firstBattingTeamId);
  if (!secondBattingTeamId) {
    return res.status(400).json({
      ok: false,
      message: "Cannot determine second batting team for super over",
    });
  }

  const battingTeamId =
    superOverInningsNo === 1 ? firstBattingTeamId : secondBattingTeamId;
  const bowlingTeamId =
    superOverInningsNo === 1 ? secondBattingTeamId : firstBattingTeamId;

  const [battingTeam, bowlingTeam] = await Promise.all([
    getTeam(battingTeamId),
    getTeam(bowlingTeamId),
  ]);
  if (!battingTeam || !bowlingTeam) {
    return res.status(404).json({
      ok: false,
      message: "Super over teams not found",
    });
  }

  const battingPlayerIds = (battingTeam.players || []).map((player) =>
    String(player._id),
  );
  const bowlingPlayerIds = (bowlingTeam.players || []).map((player) =>
    String(player._id),
  );
  if (
    !battingPlayerIds.includes(String(strikerId)) ||
    !battingPlayerIds.includes(String(nonStrikerId))
  ) {
    return res.status(400).json({
      ok: false,
      message: "Striker and non-striker must be from super over batting team",
    });
  }
  if (!bowlingPlayerIds.includes(String(bowlerId))) {
    return res.status(400).json({
      ok: false,
      message: "Bowler must be from super over bowling team",
    });
  }

  const absoluteInningsNo = superOverAbsoluteInningsNo(round, superOverInningsNo);
  const target =
    superOverInningsNo === 2
      ? (() => {
        const firstInningsNo = superOverAbsoluteInningsNo(round, 1);
        const firstSummary = (match.inningsSummaries || []).find(
          (summary) => Number(summary?.inningsNo) === firstInningsNo,
        );
        return firstSummary ? Number(firstSummary.runs || 0) + 1 : null;
      })()
      : null;
  if (superOverInningsNo === 2 && target == null) {
    return res.status(400).json({
      ok: false,
      message: "Missing super over innings 1 summary",
    });
  }

  const prevInnings = match.innings || {};
  const newInnings = {
    ...prevInnings,
    current: absoluteInningsNo,
    battingTeamId,
    bowlingTeamId,
    battingPlayerIds,
    bowlingPlayerIds,
    battingMalePlayerIds: battingPlayerIds,
    battingFemalePlayerIds: [],
    bowlingMalePlayerIds: bowlingPlayerIds,
    bowlingFemalePlayerIds: [],
    starts: {
      ...(prevInnings.starts || {}),
      [absoluteInningsNo]: {
        strikerId,
        nonStrikerId,
        bowlerId,
        phase: PHASE_BOYS,
      },
    },
  };

  const newState = {
    inningsNo: absoluteInningsNo,
    girlsOverEnabled: false,
    phase: PHASE_BOYS,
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
    isSuperOver: true,
    awaitingSuperOverStart: false,
    superOverRound: round,
    superOverInningsNo,
    superOverFirstBattingTeamId: firstBattingTeamId,
    maxWickets: 2,
    maxBalls: Number(match.ballsPerOver || 6),
  };

  const newStateWithMetrics = {
    ...newState,
    ...computeLiveStateMetrics({
      match: {
        ...match,
        overs: 1,
      },
      state: newState,
      records: [],
    }),
  };

  const updated = await setMatchStatusAndState(matchId, {
    status: "LIVE",
    innings: newInnings,
    currentState: newStateWithMetrics,
    result: null,
  });

  emitMatchUpdate(updated);
  emitTournamentUpdated(match.tournamentId, {
    changed: "matchStatusChanged",
    matchId: String(updated._id),
    status: updated.status,
  });

  return res.json({ ok: true, data: updated });
}
