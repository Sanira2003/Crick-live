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

  await teams.updateMany(
    { isDeleted: { $exists: false } },
    { $set: { isDeleted: false } },
  );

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
      { $match: { isDeleted: false } },
      { $sort: { createdAt: 1, _id: 1 } },
      {
        $group: {
          _id: { tournamentId: "$tournamentId", name: "$name" },
          ids: { $push: "$_id" },
          count: { $sum: 1 },
        },
      },
      { $match: { count: { $gt: 1 } } },
    ])
    .toArray();

  if (duplicateNames.length > 0) {
    const now = new Date();
    let marked = 0;

    for (const group of duplicateNames) {
      const ids = Array.isArray(group.ids) ? group.ids : [];
      if (ids.length <= 1) continue;
      const [, ...dropIds] = ids;
      if (dropIds.length === 0) continue;

      const result = await teams.updateMany(
        { _id: { $in: dropIds } },
        {
          $set: {
            isDeleted: true,
            duplicateIndexCleanup: true,
            updatedAt: now,
          },
        },
      );
      marked += result.modifiedCount || 0;
    }

    if (marked > 0) {
      console.warn(
        `[db] marked ${marked} duplicate teams as deleted to enforce unique tournamentId+name`,
      );
    }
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

  await teams.createIndex({ tournamentId: 1, name: 1 }, {
    name: "teams_tournamentId_name_lookup",
  });

  await teams.createIndex({ tournamentId: 1, name: 1 }, {
    unique: true,
    name: "teams_tournamentId_name_unique",
    partialFilterExpression: { isDeleted: false },
  });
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
