import { getDb } from "../db.js";
import { ObjectId } from "mongodb";

function col(db) {
  return db.collection("tournaments");
}

function sanitizeTournament(doc) {
  if (!doc) return null;
  const { scorerPinHash, ownerKeyHash, ...safe } = doc;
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
  ownerKeyHash,
  createdBy,
  allowLbw = false,
}) {
  const db = await getDb();

  const doc = {
    name: name.trim(),
    logoUrl: (logoUrl || "").trim(),
    scorerPinHash,
    ownerKeyHash,
    createdBy: createdBy || null,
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

export async function listAllTournaments() {
  const db = await getDb();
  const list = await col(db).find({}).sort({ createdAt: -1 }).toArray();
  return list.map(sanitizeTournament);
}

export async function deleteTournamentCascade(tournamentId) {
  if (!ObjectId.isValid(tournamentId)) {
    return {
      deleted: false,
      tournamentDeletedCount: 0,
      teamsDeletedCount: 0,
      matchesDeletedCount: 0,
      deliveriesDeletedCount: 0,
    };
  }

  const db = await getDb();
  const tid = new ObjectId(tournamentId);

  const matchIds = await db
    .collection("matches")
    .find({ tournamentId: tid }, { projection: { _id: 1 } })
    .toArray();

  const ids = matchIds.map((m) => m._id);
  const deliveriesDelete = ids.length
    ? await db.collection("deliveries").deleteMany({ matchId: { $in: ids } })
    : { deletedCount: 0 };

  const matchesDelete = await db.collection("matches").deleteMany({ tournamentId: tid });
  const teamsDelete = await db.collection("teams").deleteMany({ tournamentId: tid });
  const tournamentDelete = await db.collection("tournaments").deleteOne({ _id: tid });

  return {
    deleted: tournamentDelete.deletedCount === 1,
    tournamentDeletedCount: tournamentDelete.deletedCount || 0,
    teamsDeletedCount: teamsDelete.deletedCount || 0,
    matchesDeletedCount: matchesDelete.deletedCount || 0,
    deliveriesDeletedCount: deliveriesDelete.deletedCount || 0,
  };
}
