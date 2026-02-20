import { getDb } from "../db.js";
import { ObjectId } from "mongodb";

function col(db) {
  return db.collection("matches");
}

export async function listMatchesByTournament(tournamentId) {
  const db = await getDb();
  return col(db)
    .find({ tournamentId: new ObjectId(tournamentId) })
    .sort({ createdAt: -1 })
    .toArray();
}

export async function createMatch({
  tournamentId,
  teamAId,
  teamBId,
  overs,
  ballsPerOver,
  allowLbw = false,
  girlsOverEnabled = false,
}) {
  const db = await getDb();

  const doc = {
    tournamentId: new ObjectId(tournamentId),
    teamAId: new ObjectId(teamAId),
    teamBId: new ObjectId(teamBId),
    overs,
    ballsPerOver,
    allowLbw: !!allowLbw,
    girlsOverEnabled: !!girlsOverEnabled,
    status: "UPCOMING",
    createdAt: new Date(),
  };

  const result = await col(db).insertOne(doc);
  return { _id: result.insertedId, ...doc };
}
