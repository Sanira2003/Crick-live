import { getDb } from "../db.js";
import { ObjectId } from "mongodb";

function matchesCol(db) {
  return db.collection("matches");
}

// Upsert by inningsNo (remove old one then push)
export async function pushInningsSummary(matchId, summary) {
  const db = await getDb();
  const col = matchesCol(db);

  await col.updateOne(
    { _id: new ObjectId(matchId) },
    { $pull: { inningsSummaries: { inningsNo: summary.inningsNo } } },
  );

  await col.updateOne(
    { _id: new ObjectId(matchId) },
    { $push: { inningsSummaries: summary } },
  );

  return col.findOne({ _id: new ObjectId(matchId) });
}

export async function removeInningsSummary(matchId, inningsNo) {
  const db = await getDb();
  const col = matchesCol(db);

  await col.updateOne(
    { _id: new ObjectId(matchId) },
    { $pull: { inningsSummaries: { inningsNo } } },
  );

  return col.findOne({ _id: new ObjectId(matchId) });
}

/**
 * patch can include:
 * { status, currentState, innings, result }
 * IMPORTANT: result can be null (to clear)
 */
export async function setMatchStatusAndState(matchId, patch) {
  const db = await getDb();
  const col = matchesCol(db);

  const setDoc = { updatedAt: new Date() };

  if ("status" in patch) setDoc.status = patch.status;
  if ("currentState" in patch) setDoc.currentState = patch.currentState;
  if ("innings" in patch) setDoc.innings = patch.innings;

  const inningsNo = Number(patch?.currentState?.inningsNo);
  if (Number.isInteger(inningsNo)) {
    if ("innings" in patch && patch.innings && typeof patch.innings === "object") {
      setDoc.innings = { ...patch.innings, current: inningsNo };
    } else {
      setDoc["innings.current"] = inningsNo;
      if (patch?.currentState?.battingTeamId) {
        setDoc["innings.battingTeamId"] = patch.currentState.battingTeamId;
      }
      if (patch?.currentState?.bowlingTeamId) {
        setDoc["innings.bowlingTeamId"] = patch.currentState.bowlingTeamId;
      }
    }
  }

  // allow result to be null (clear)
  if ("result" in patch) setDoc.result = patch.result;

  const updated = await col.findOneAndUpdate(
    { _id: new ObjectId(matchId) },
    { $set: setDoc },
    { returnDocument: "after" },
  );

  if (updated?.value) return updated.value;

  return col.findOne({ _id: new ObjectId(matchId) });
}
