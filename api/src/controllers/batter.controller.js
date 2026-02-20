import { ObjectId } from "mongodb";
import { getMatch, updateMatch } from "../repos/matchById.repo.js";
import { insertDelivery, listDeliveries, nextSeq } from "../repos/deliveries.repo.js";
import { emitMatchUpdate, emitTournamentUpdated } from "../socket.js";
import { computeLiveStateMetrics } from "../stats/liveState.service.js";
import {
  collectBattedPlayerIds,
  eligibleBattersForPhase,
  inningsGenderBuckets,
  PHASE_BOYS,
} from "../utils/girlsOver.js";

function isObjectIdStr(x) {
  return typeof x === "string" && ObjectId.isValid(x);
}

function shouldAwaitBowler(state) {
  const balls = Number(state?.balls || 0);
  const bpo = Number(state?.ballsPerOver || 0);
  if (!bpo || balls === 0) return false;
  if (balls % bpo !== 0) return false;

  const bowlerSetAtBall = Number.isInteger(state?.bowlerSetAtBall)
    ? state.bowlerSetAtBall
    : -1;
  return bowlerSetAtBall !== balls;
}

export async function postSetBatter(req, res) {
  const { matchId } = req.params;
  const { end, batterId } = req.body || {};

  if (!isObjectIdStr(matchId))
    return res.status(400).json({ ok: false, message: "Invalid matchId" });

  if (!["STRIKER_END", "NON_STRIKER_END"].includes(end)) {
    return res.status(400).json({
      ok: false,
      message: "end must be STRIKER_END or NON_STRIKER_END",
    });
  }

  if (!isObjectIdStr(batterId))
    return res.status(400).json({ ok: false, message: "Invalid batterId" });

  const match = await getMatch(matchId);
  if (!match)
    return res.status(404).json({ ok: false, message: "Match not found" });

  if (match.status !== "LIVE")
    return res.status(400).json({ ok: false, message: "Match is not LIVE" });

  const state = match.currentState;
  if (!state?.awaiting) {
    return res
      .status(400)
      .json({ ok: false, message: "No batter is required right now" });
  }

  if (state.awaiting.end !== end) {
    return res.status(400).json({
      ok: false,
      message: `Expected end ${state.awaiting.end}`,
      awaiting: state.awaiting,
    });
  }

  const battingIds = (match.innings?.battingPlayerIds || []).map((id) => String(id));
  if (!battingIds.includes(String(batterId))) {
    return res
      .status(400)
      .json({ ok: false, message: "batterId not in battingPlayerIds" });
  }

  const phase = state.phase || PHASE_BOYS;
  const buckets = inningsGenderBuckets(match?.innings);
  const phaseEligible = state.isSuperOver
    ? buckets.battingPlayerIds
    : eligibleBattersForPhase(match, phase);
  if (!phaseEligible.includes(String(batterId))) {
    return res.status(400).json({
      ok: false,
      message:
        state.isSuperOver
          ? "Batter must be from batting squad"
          :
        phase === "GIRLS"
          ? "Only girls can bat in GIRLS phase"
          : "Only boys can bat in BOYS phase",
    });
  }

  if (state.strikerId === batterId || state.nonStrikerId === batterId) {
    return res
      .status(400)
      .json({ ok: false, message: "batter already on pitch" });
  }

  const records = await listDeliveries(matchId, state.inningsNo);
  if (!state.isSuperOver) {
    const battedSet = collectBattedPlayerIds({
      records,
      starts: match.innings?.starts?.[state.inningsNo],
    });
    if (battedSet.has(String(batterId))) {
      return res.status(400).json({
        ok: false,
        message: "Batter has already batted in this innings",
      });
    }
  }

  const outIds = new Set((state.outBatterIds || []).map((id) => String(id)));
  if (outIds.has(String(batterId))) {
    return res.status(400).json({
      ok: false,
      message: "Batter already out and cannot bat again",
    });
  }

  const newState = { ...state, awaiting: null };
  if (end === "STRIKER_END") newState.strikerId = batterId;
  else newState.nonStrikerId = batterId;

  if (!newState.strikerId) {
    newState.awaiting = {
      end: "STRIKER_END",
      outBatterId: null,
      kind: "PHASE_SWITCH",
    };
  } else if (!newState.nonStrikerId) {
    newState.awaiting = {
      end: "NON_STRIKER_END",
      outBatterId: null,
      kind: "PHASE_SWITCH",
    };
  } else {
    newState.awaiting = null;
  }

  newState.awaitingBowler = newState.awaiting ? false : shouldAwaitBowler(newState);

  const seq = await nextSeq(matchId, state.inningsNo);
  await insertDelivery({
    kind: "SET_BATTER",
    matchId: new ObjectId(matchId),
    inningsNo: state.inningsNo,
    phase,
    seq,
    end,
    batterId,
    createdAt: new Date(),
  });

  const nextRecords = await listDeliveries(matchId, state.inningsNo);
  const mergedState = {
    ...newState,
    ...computeLiveStateMetrics({
      match,
      state: newState,
      records: nextRecords,
    }),
  };

  const updated = await updateMatch(matchId, { currentState: mergedState });

  emitMatchUpdate(updated);
  emitTournamentUpdated(match.tournamentId, {
    changed: "setBatter",
    matchId: String(updated._id),
    status: updated.status,
  });

  return res.json({ ok: true, data: updated });
}
