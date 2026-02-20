import { getDb } from "../db.js";
import { ObjectId } from "mongodb";

export async function getTeam(teamId) {
  const db = await getDb();
  return db
    .collection("teams")
    .findOne({ _id: new ObjectId(teamId), isDeleted: { $ne: true } });
}

export function hasPlayer(teamDoc, playerId) {
  return (teamDoc?.players || []).some(
    (p) => String(p._id) === String(playerId),
  );
}
