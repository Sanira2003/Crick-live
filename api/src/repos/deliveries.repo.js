import { getDb } from "../db.js";
import { ObjectId } from "mongodb";

function col(db) {
  return db.collection("deliveries");
}

export async function getLastDelivery(matchId, inningsNo) {
  const db = await getDb();
  return col(db)
    .find({ matchId: new ObjectId(matchId), inningsNo })
    .sort({ seq: -1 })
    .limit(1)
    .next();
}

export async function nextSeq(matchId, inningsNo) {
  const last = await getLastDelivery(matchId, inningsNo);
  return last ? last.seq + 1 : 1;
}

export async function insertDelivery(doc) {
  const db = await getDb();
  const result = await col(db).insertOne(doc);
  return { _id: result.insertedId, ...doc };
}

/**
 * Returns ALL records for the innings (BALL + SET_BATTER + SET_BOWLER).
 * If you want only balls for UI, filter in controller.
 */
export async function listDeliveries(matchId, inningsNo) {
  const db = await getDb();
  return col(db)
    .find({ matchId: new ObjectId(matchId), inningsNo })
    .sort({ seq: 1 })
    .toArray();
}

export async function deleteLastDelivery(matchId, inningsNo) {
  const db = await getDb();
  const last = await getLastDelivery(matchId, inningsNo);
  if (!last) return null;
  await col(db).deleteOne({ _id: last._id });
  return last;
}

export async function listDeliveriesByMatchIds(matchIds) {
  if (!Array.isArray(matchIds) || matchIds.length === 0) return [];

  const ids = matchIds.map((id) =>
    id instanceof ObjectId ? id : new ObjectId(String(id)),
  );

  const db = await getDb();
  return col(db)
    .find({ matchId: { $in: ids } })
    .sort({ createdAt: 1, seq: 1 })
    .toArray();
}
