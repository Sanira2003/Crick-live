import { getDb } from "../db.js";
import { ObjectId } from "mongodb";
import { normalizeTeamPlayersInput } from "../utils/girlsOver.js";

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
  const tournamentObjectId = new ObjectId(tournamentId);
  const normalizedName = name.trim();

  const existing = await col(db).findOne({
    tournamentId: tournamentObjectId,
    name: normalizedName,
    isDeleted: { $ne: true },
  });

  if (existing) {
    const duplicate = new Error("duplicate team name");
    duplicate.code = 11000;
    throw duplicate;
  }

  const doc = {
    tournamentId: tournamentObjectId,
    name: normalizedName,
    logoUrl: typeof logoUrl === "string" ? logoUrl.trim() : "",
    players: normalizeTeamPlayersInput(players).map((player) => ({
      _id: new ObjectId(),
      name: player.name,
      gender: player.gender,
    })),
    isDeleted: false,
    createdAt: new Date(),
  };

  const result = await col(db).insertOne(doc);
  return { _id: result.insertedId, ...doc };
}

export async function updateTeamPlayers({
  teamId,
  tournamentId,
  players,
  logoUrl,
}) {
  const db = await getDb();
  const setDoc = { updatedAt: new Date() };

  if (Array.isArray(players)) {
    setDoc.players = normalizeTeamPlayersInput(players).map((player) => ({
      _id: new ObjectId(),
      name: player.name,
      gender: player.gender,
    }));
  }

  if (typeof logoUrl === "string") {
    setDoc.logoUrl = logoUrl.trim();
  }

  await db.collection("teams").updateOne(
    { _id: new ObjectId(teamId), tournamentId: new ObjectId(tournamentId) },
    { $set: setDoc },
  );

  return db.collection("teams").findOne({ _id: new ObjectId(teamId) });
}
