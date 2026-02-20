import { getDb } from "../db.js";
import { ObjectId } from "mongodb";

function col(db) {
  return db.collection("tournaments");
}

function sanitizeTournament(doc) {
  if (!doc) return null;
  const { scorerPinHash, ...safe } = doc;
  return safe;
}

export async function listTournaments() {
  const db = await getDb();
  const list = await col(db).find({}).sort({ createdAt: -1 }).toArray();
  return list.map(sanitizeTournament);
}

export async function createTournament({
  name,
  logoUrl,
  scorerPinHash,
  allowLbw = false,
}) {
  const db = await getDb();

  const doc = {
    name: name.trim(),
    logoUrl: (logoUrl || "").trim(),
    scorerPinHash,
    allowLbw: !!allowLbw,
    status: "ACTIVE",
    createdAt: new Date(),
  };

  const result = await col(db).insertOne(doc);
  return sanitizeTournament({ _id: result.insertedId, ...doc });
}

export async function getTournamentById(tournamentId, { includeSecret = false } = {}) {
  if (!ObjectId.isValid(tournamentId)) return null;

  const db = await getDb();
  const doc = await col(db).findOne({ _id: new ObjectId(tournamentId) });
  if (!doc) return null;
  return includeSecret ? doc : sanitizeTournament(doc);
}
