import { ObjectId } from "mongodb";
import { getMatch, updateMatch } from "../repos/matchById.repo.js";
import { insertDelivery, listDeliveries, nextSeq } from "../repos/deliveries.repo.js";
import { emitMatchUpdate, emitTournamentUpdated } from "../socket.js";
import { computeLiveStateMetrics } from "../stats/liveState.service.js";
import {
  eligibleBowlersForPhase,
  inningsGenderBuckets,
  PHASE_BOYS,
} from "../utils/girlsOver.js";

function isObjectIdStr(x) {
  return typeof x === "string" && ObjectId.isValid(x);
}

export async function postSetBowler(req, res) {
  const { matchId } = req.params;
  const { bowlerId } = req.body || {};

  if (!isObjectIdStr(matchId))
    return res.status(400).json({ ok: false, message: "Invalid matchId" });

  if (!isObjectIdStr(bowlerId))
    return res.status(400).json({ ok: false, message: "Invalid bowlerId" });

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

  if (!state.awaitingBowler) {
    return res.status(400).json({
      ok: false,
      message: "Bowler can only be changed after over end",
    });
  }

  const balls = state.balls || 0;
  const bpo = state.ballsPerOver;
  const atOverEnd = balls > 0 && bpo && balls % bpo === 0;

  if (!atOverEnd) {
    return res.status(400).json({
      ok: false,
      message: "Bowler can be changed only at over end",
      balls,
      ballsPerOver: bpo,
    });
  }

  const bowlingIds = match.innings?.bowlingPlayerIds || [];
  if (!bowlingIds.map((id) => String(id)).includes(String(bowlerId))) {
    return res
      .status(400)
      .json({ ok: false, message: "bowlerId not in bowlingPlayerIds" });
  }

  const phase = state.phase || PHASE_BOYS;
  const buckets = inningsGenderBuckets(match?.innings);
  const phaseEligible = state.isSuperOver
    ? buckets.bowlingPlayerIds
    : eligibleBowlersForPhase(match, phase);
  if (!phaseEligible.includes(String(bowlerId))) {
    return res.status(400).json({
      ok: false,
      message:
        state.isSuperOver
          ? "Bowler must be from bowling squad"
          :
        phase === "GIRLS"
          ? "Only girls can bowl in GIRLS phase"
          : "Only boys can bowl in BOYS phase",
    });
  }

  if (bowlerId === state.bowlerId) {
    return res
      .status(400)
      .json({ ok: false, message: "Bowler is already selected" });
  }

  if (
    !state.isSuperOver &&
    state.lastOverBowlerId &&
    String(bowlerId) === String(state.lastOverBowlerId)
  ) {
    return res.status(400).json({
      ok: false,
      message: "Previous over bowler cannot bowl consecutive overs",
      lastOverBowlerId: String(state.lastOverBowlerId),
    });
  }

  const newState = {
    ...state,
    bowlerId,
    bowlerSetAtBall: balls,
    awaitingBowler: false,
  };

  const seq = await nextSeq(matchId, state.inningsNo);
  await insertDelivery({
    kind: "SET_BOWLER",
    matchId: new ObjectId(matchId),
    inningsNo: state.inningsNo,
    phase,
    seq,
    bowlerId,
    setAtBall: balls,
    createdAt: new Date(),
  });

  const records = await listDeliveries(matchId, state.inningsNo);
  const mergedState = {
    ...newState,
    ...computeLiveStateMetrics({
      match,
      state: newState,
      records,
    }),
  };

  const updated = await updateMatch(matchId, { currentState: mergedState });

  emitMatchUpdate(updated);
  emitTournamentUpdated(match.tournamentId, {
    changed: "setBowler",
    matchId: String(updated._id),
    status: updated.status,
  });
  return res.json({ ok: true, data: updated });
}
