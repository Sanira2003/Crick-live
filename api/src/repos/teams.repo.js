import { getDb } from "../db.js";
import { ObjectId } from "mongodb";

function col(db) {
  return db.collection("teams");
}

export async function listTeamsByTournament(tournamentId) {
  const db = await getDb();
  return col(db)
    .find({
      tournamentId: new ObjectId(tournamentId),
      isDeleted: { $ne: true },
    })
    .sort({ createdAt: 1 })
    .toArray();
}

export async function createTeam({ tournamentId, name, logoUrl, players }) {
  const db = await getDb();

  const doc = {
    tournamentId: new ObjectId(tournamentId),
    name: name.trim(),
    logoUrl: logoUrl.trim(),
    players: Array.isArray(players)
      ? players
          .filter((p) => typeof p === "string" && p.trim())
          .map((p) => ({ _id: new ObjectId(), name: p.trim() }))
      : [],
    isDeleted: false,
    createdAt: new Date(),
  };

  const result = await col(db).insertOne(doc);
  return { _id: result.insertedId, ...doc };
}

export async function updateTeamPlayers({ teamId, tournamentId, players }) {
  const db = await getDb();

  const newPlayers = Array.isArray(players)
    ? players
        .filter((p) => typeof p === "string" && p.trim())
        .map((p) => ({ _id: new ObjectId(), name: p.trim() }))
    : [];

  await db
    .collection("teams")
    .updateOne(
      { _id: new ObjectId(teamId), tournamentId: new ObjectId(tournamentId) },
      { $set: { players: newPlayers, updatedAt: new Date() } },
    );

  return db.collection("teams").findOne({ _id: new ObjectId(teamId) });
}
