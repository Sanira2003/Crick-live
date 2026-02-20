import { getDb } from "../db.js";
import { ObjectId } from "mongodb";

export async function getMatch(matchId) {
  const db = await getDb();
  return db.collection("matches").findOne({ _id: new ObjectId(matchId) });
}

export async function updateMatch(matchId, patch) {
  const db = await getDb();
  const setDoc = { ...patch, updatedAt: new Date() };

  const inningsNo = Number(patch?.currentState?.inningsNo);
  if (Number.isInteger(inningsNo)) {
    if (patch?.innings && typeof patch.innings === "object") {
      setDoc.innings = { ...patch.innings, current: inningsNo };
    } else {
      setDoc["innings.current"] = inningsNo;
    }
  }

  await db
    .collection("matches")
    .updateOne(
      { _id: new ObjectId(matchId) },
      { $set: setDoc },
    );
  return getMatch(matchId);
}
