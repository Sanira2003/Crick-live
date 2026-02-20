import { ObjectId } from "mongodb";
import { getMatch, updateMatch } from "../repos/matchById.repo.js";
import { insertDelivery, nextSeq } from "../repos/deliveries.repo.js";
import { emitMatchUpdate } from "../socket.js";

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
  if (!bowlingIds.includes(bowlerId)) {
    return res
      .status(400)
      .json({ ok: false, message: "bowlerId not in bowlingPlayerIds" });
  }

  if (bowlerId === state.bowlerId) {
    return res
      .status(400)
      .json({ ok: false, message: "Bowler is already selected" });
  }

  const newState = {
    ...state,
    bowlerId,
    bowlerSetAtBall: balls,
    awaitingBowler: false,
  };

  const updated = await updateMatch(matchId, { currentState: newState });

  const seq = await nextSeq(matchId, state.inningsNo);
  await insertDelivery({
    kind: "SET_BOWLER",
    matchId: new ObjectId(matchId),
    inningsNo: state.inningsNo,
    seq,
    bowlerId,
    setAtBall: balls,
    createdAt: new Date(),
  });

  emitMatchUpdate(updated);
  return res.json({ ok: true, data: updated });
}
