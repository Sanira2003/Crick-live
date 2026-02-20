import { MongoClient } from "mongodb";

const uri = process.env.MONGODB_URI;
if (!uri) throw new Error("Missing MONGODB_URI");

let client;
let db;
let connecting = null;
let ensuringIndexes = null;

function isIndexNotFound(err) {
  if (!err) return false;
  if (err.code === 27) return true;
  if (err.codeName === "IndexNotFound") return true;
  return /index not found/i.test(String(err.message || ""));
}

async function ensureIndexes(database) {
  const teams = database.collection("teams");

  try {
    await teams.dropIndex("name_1");
    console.log("[db] dropped legacy teams.name_1 index");
  } catch (err) {
    if (!isIndexNotFound(err)) {
      console.warn("[db] unable to drop legacy teams.name_1 index:", err.message);
    }
  }

  const duplicateNames = await teams
    .aggregate([
      {
        $group: {
          _id: { tournamentId: "$tournamentId", name: "$name" },
          count: { $sum: 1 },
        },
      },
      { $match: { count: { $gt: 1 } } },
      { $limit: 5 },
    ])
    .toArray();

  if (duplicateNames.length > 0) {
    console.warn(
      "[db] skipped unique teams index (tournamentId+name): existing duplicates detected",
    );
    await teams.createIndex(
      { tournamentId: 1, name: 1 },
      { name: "teams_tournamentId_name_lookup" },
    );
    return;
  }

  try {
    await teams.dropIndex("teams_tournamentId_name_lookup");
  } catch (err) {
    if (!isIndexNotFound(err)) {
      console.warn(
        "[db] unable to drop teams_tournamentId_name_lookup index:",
        err.message,
      );
    }
  }

  await teams.createIndex(
    { tournamentId: 1, name: 1 },
    {
      unique: true,
      name: "teams_tournamentId_name_unique",
    },
  );
}

async function ensureIndexesOnce(database) {
  if (ensuringIndexes) return ensuringIndexes;
  ensuringIndexes = ensureIndexes(database).catch((err) => {
    console.warn("[db] index setup warning:", err.message);
  });
  return ensuringIndexes;
}

async function connectWithRetry() {
  // prevent multiple connects at once
  if (connecting) return connecting;

  connecting = (async () => {
    client = new MongoClient(uri, {
      serverSelectionTimeoutMS: 5000, // fail faster instead of hanging
      connectTimeoutMS: 5000,
    });

    // retry a few times
    for (let i = 1; i <= 3; i++) {
      try {
        await client.connect();
        db = client.db();
        await ensureIndexesOnce(db);
        return db;
      } catch (e) {
        if (i === 3) throw e;
        await new Promise((r) => setTimeout(r, 800 * i));
      }
    }
  })();

  return connecting;
}

export async function getDb() {
  if (db) return db;
  return connectWithRetry();
}
