import { getMatch, updateMatch } from "../repos/matchById.repo.js";
import { getTeam, hasPlayer } from "../repos/teamsById.repo.js";
import { emitMatchUpdate, emitTournamentUpdated } from "../socket.js";
import { buildMatchView } from "../services/dashboard.service.js";
import { computeLiveStateMetrics } from "../stats/liveState.service.js";
import {
  girlsPhaseForMatch,
  normalizeGender,
  PHASE_GIRLS,
} from "../utils/girlsOver.js";

function toIdArray(ids) {
  if (!Array.isArray(ids)) return [];
  return ids.map((id) => String(id));
}

function hasDuplicates(ids) {
  return new Set(ids).size !== ids.length;
}

function playerGenderMap(team) {
  const map = new Map();
  for (const player of team?.players || []) {
    map.set(String(player._id), normalizeGender(player.gender));
  }
  return map;
}

function splitByGender(playerIds, genderMap) {
  const males = [];
  const females = [];
  for (const playerId of playerIds) {
    if (genderMap.get(String(playerId)) === "F") females.push(String(playerId));
    else males.push(String(playerId));
  }
  return { males, females };
}

export async function postToss(req, res) {
  const { matchId } = req.params;
  const { tossWinnerTeamId, decision } = req.body || {};

  const match = await getMatch(matchId);
  if (!match)
    return res.status(404).json({ ok: false, message: "Match not found" });

  if (!tossWinnerTeamId || typeof tossWinnerTeamId !== "string") {
    return res
      .status(400)
      .json({ ok: false, message: "tossWinnerTeamId is required" });
  }
  if (!["BAT", "BOWL"].includes(decision)) {
    return res
      .status(400)
      .json({ ok: false, message: "decision must be BAT or BOWL" });
  }

  // ensure toss winner is one of the match teams
  const okTeam =
    tossWinnerTeamId === String(match.teamAId) ||
    tossWinnerTeamId === String(match.teamBId);

  if (!okTeam) {
    return res.status(400).json({
      ok: false,
      message: "tossWinnerTeamId must be teamAId or teamBId",
    });
  }

  const updated = await updateMatch(matchId, {
    toss: { winnerTeamId: tossWinnerTeamId, decision },
  });

  emitMatchUpdate(updated);
  emitTournamentUpdated(match.tournamentId, {
    changed: "tossUpdated",
    matchId: String(updated._id),
    status: updated.status,
  });
  return res.json({ ok: true, data: updated });
}

export async function getMatchById(req, res) {
  const { matchId } = req.params;
  const view = await buildMatchView(matchId);
  if (!view?.match) {
    return res.status(404).json({ ok: false, message: "Match not found" });
  }
  return res.json({ ok: true, data: view.match });
}

export async function postStartInnings(req, res) {
  const { matchId } = req.params;
  const {
    battingTeamId,
    bowlingTeamId,
    battingPlayerIds,
    bowlingPlayerIds,
    strikerId,
    nonStrikerId,
    bowlerId,
  } = req.body || {};

  const match = await getMatch(matchId);
  if (!match)
    return res.status(404).json({ ok: false, message: "Match not found" });

  if (!match.toss) {
    return res.status(400).json({ ok: false, message: "Toss not set yet" });
  }

  // basic required fields
  if (!battingTeamId || !bowlingTeamId) {
    return res.status(400).json({
      ok: false,
      message: "battingTeamId and bowlingTeamId are required",
    });
  }
  if (!Array.isArray(battingPlayerIds) || !Array.isArray(bowlingPlayerIds)) {
    return res.status(400).json({
      ok: false,
      message: "battingPlayerIds and bowlingPlayerIds must be arrays",
    });
  }

  // enforce 6–11 players
  const battingIds = toIdArray(battingPlayerIds);
  const bowlingIds = toIdArray(bowlingPlayerIds);

  if (hasDuplicates(battingIds) || hasDuplicates(bowlingIds)) {
    return res.status(400).json({
      ok: false,
      message: "Squad playerIds must be unique",
    });
  }

  if (battingIds.length < 6 || battingIds.length > 11) {
    return res
      .status(400)
      .json({ ok: false, message: "batting squad must be 6 to 11 players" });
  }
  if (bowlingIds.length < 6 || bowlingIds.length > 11) {
    return res
      .status(400)
      .json({ ok: false, message: "bowling squad must be 6 to 11 players" });
  }

  if (!strikerId || !nonStrikerId || !bowlerId) {
    return res.status(400).json({
      ok: false,
      message: "strikerId, nonStrikerId, bowlerId are required",
    });
  }
  if (strikerId === nonStrikerId) {
    return res.status(400).json({
      ok: false,
      message: "strikerId and nonStrikerId must be different",
    });
  }

  // validate teams belong to match
  const okTeams =
    (battingTeamId === String(match.teamAId) ||
      battingTeamId === String(match.teamBId)) &&
    (bowlingTeamId === String(match.teamAId) ||
      bowlingTeamId === String(match.teamBId)) &&
    battingTeamId !== bowlingTeamId;

  if (!okTeams) {
    return res.status(400).json({
      ok: false,
      message: "Invalid batting/bowling team selection for this match",
    });
  }

  // validate against toss decision
  const tossWinner = match.toss.winnerTeamId;
  const expectedBatting =
    match.toss.decision === "BAT"
      ? tossWinner
      : String(match.teamAId) === tossWinner
        ? String(match.teamBId)
        : String(match.teamAId);

  if (String(battingTeamId) !== String(expectedBatting)) {
    return res.status(400).json({
      ok: false,
      message: "Batting team does not match toss decision",
    });
  }

  // load team docs
  const battingTeam = await getTeam(battingTeamId);
  const bowlingTeam = await getTeam(bowlingTeamId);

  if (!battingTeam || !bowlingTeam) {
    return res.status(404).json({ ok: false, message: "Team not found" });
  }

  // validate selected players belong to correct teams
  for (const pid of battingIds) {
    if (!hasPlayer(battingTeam, pid)) {
      return res.status(400).json({
        ok: false,
        message: "A batting playerId is not in batting team",
      });
    }
  }
  for (const pid of bowlingIds) {
    if (!hasPlayer(bowlingTeam, pid)) {
      return res.status(400).json({
        ok: false,
        message: "A bowling playerId is not in bowling team",
      });
    }
  }

  // validate striker/nonStriker and bowler are in squads
  if (
    !battingIds.includes(strikerId) ||
    !battingIds.includes(nonStrikerId)
  ) {
    return res.status(400).json({
      ok: false,
      message: "striker/nonStriker must be in batting squad",
    });
  }
  if (!bowlingIds.includes(bowlerId)) {
    return res
      .status(400)
      .json({ ok: false, message: "bowler must be in bowling squad" });
  }

  const battingGenderMap = playerGenderMap(battingTeam);
  const bowlingGenderMap = playerGenderMap(bowlingTeam);
  const battingByGender = splitByGender(battingIds, battingGenderMap);
  const bowlingByGender = splitByGender(bowlingIds, bowlingGenderMap);

  const phase = girlsPhaseForMatch(match);
  const girlsEnabled = !!match.girlsOverEnabled;

  if (phase === PHASE_GIRLS && girlsEnabled) {
    if (
      !battingByGender.females.includes(strikerId) ||
      !battingByGender.females.includes(nonStrikerId)
    ) {
      return res.status(400).json({
        ok: false,
        message: "Girls phase requires striker/non-striker from girls only",
      });
    }
    if (!bowlingByGender.females.includes(bowlerId)) {
      return res.status(400).json({
        ok: false,
        message: "Girls phase requires bowler from girls only",
      });
    }
  } else {
    if (
      !battingByGender.males.includes(strikerId) ||
      !battingByGender.males.includes(nonStrikerId)
    ) {
      return res.status(400).json({
        ok: false,
        message: "Only boys can open batting in BOYS phase",
      });
    }
    if (!bowlingByGender.males.includes(bowlerId)) {
      return res.status(400).json({
        ok: false,
        message: "Only boys can bowl in BOYS phase",
      });
    }
  }

  // Create a simple initial snapshot (we'll improve later)
  const snapshot = {
    inningsNo: 1,
    girlsOverEnabled: girlsEnabled,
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
    target: null,
    lastBall: null,
    awaiting: null,
    awaitingBowler: false,
    bowlerSetAtBall: 0,
    outBatterIds: [],
    lastOverBowlerId: null,
  };

  const snapshotWithMetrics = {
    ...snapshot,
    ...computeLiveStateMetrics({
      match,
      state: snapshot,
      records: [],
    }),
  };

  const updated = await updateMatch(matchId, {
    status: "LIVE",
    innings: {
      current: 1,
      battingTeamId,
      bowlingTeamId,
      battingPlayerIds: battingIds,
      bowlingPlayerIds: bowlingIds,
      battingMalePlayerIds: battingByGender.males,
      battingFemalePlayerIds: battingByGender.females,
      bowlingMalePlayerIds: bowlingByGender.males,
      bowlingFemalePlayerIds: bowlingByGender.females,
      starts: {
        ...(match.innings?.starts || {}),
        1: { strikerId, nonStrikerId, bowlerId, phase },
      },
    },
    currentState: snapshotWithMetrics,
  });

  emitMatchUpdate(updated);
  emitTournamentUpdated(match.tournamentId, {
    changed: "matchStatusChanged",
    matchId: String(updated._id),
    status: updated.status,
  });
  return res.json({ ok: true, data: updated });
}
