import {
  createTeam,
  listTeamsByTournament,
  updateTeamPlayers,
} from "../repos/teams.repo.js";
import { emitTournamentUpdated } from "../socket.js";
import { getDb } from "../db.js";
import { ObjectId } from "mongodb";

function validatePlayersPayload(players) {
  if (!Array.isArray(players)) {
    return "players must be an array";
  }

  for (const player of players) {
    if (!player || typeof player !== "object" || Array.isArray(player)) {
      return "Each player must be an object with name and gender";
    }

    const name =
      typeof player.name === "string" ? player.name.trim() : "";
    if (!name) {
      return "Each player name is required";
    }

    const rawGender = String(player.gender || "").trim().toUpperCase();
    if (!["M", "F"].includes(rawGender)) {
      return "Each player gender must be M or F";
    }
  }

  return null;
}

export async function getTeams(req, res) {
  const { tournamentId } = req.params;

  const teams = await listTeamsByTournament(tournamentId);
  return res.json({ ok: true, data: teams });
}

export async function postTeam(req, res) {
  const { tournamentId } = req.params;
  const { name, logoUrl, players } = req.body || {};

  if (!name || typeof name !== "string") {
    return res.status(400).json({ ok: false, message: "name is required" });
  }
  if (typeof logoUrl !== "undefined" && typeof logoUrl !== "string") {
    return res.status(400).json({ ok: false, message: "logoUrl must be a string" });
  }
  const playersValidation = validatePlayersPayload(players);
  if (playersValidation) {
    return res.status(400).json({ ok: false, message: playersValidation });
  }

  try {
    const created = await createTeam({ tournamentId, name, logoUrl, players });
    emitTournamentUpdated(tournamentId, { changed: "teamCreated" });
    return res.status(201).json({ ok: true, data: created });
  } catch (err) {
    if (err?.code === 11000) {
      return res.status(409).json({
        ok: false,
        message: "Team name already exists in this tournament",
      });
    }
    throw err;
  }
}

export async function patchTeam(req, res) {
  const { tournamentId, teamId } = req.params;
  const { players, logoUrl } = req.body || {};
  const hasPlayers = typeof players !== "undefined";
  const hasLogoUrl = typeof logoUrl !== "undefined";

  if (!hasPlayers && !hasLogoUrl) {
    return res.status(400).json({
      ok: false,
      message: "players or logoUrl must be provided",
    });
  }
  if (hasPlayers) {
    const playersValidation = validatePlayersPayload(players);
    if (playersValidation) {
      return res.status(400).json({ ok: false, message: playersValidation });
    }
  }
  if (hasLogoUrl && typeof logoUrl !== "string") {
    return res.status(400).json({ ok: false, message: "logoUrl must be a string" });
  }

  const updated = await updateTeamPlayers({
    teamId,
    tournamentId,
    players,
    logoUrl,
  });
  emitTournamentUpdated(tournamentId, { changed: "teamUpdated" });
  return res.json({ ok: true, data: updated });
}

export async function deleteTeam(req, res) {
  const { tournamentId, teamId } = req.params;

  if (!ObjectId.isValid(tournamentId)) {
    return res.status(400).json({ ok: false, message: "Invalid tournamentId" });
  }
  if (!ObjectId.isValid(teamId)) {
    return res.status(400).json({ ok: false, message: "Invalid teamId" });
  }

  const db = await getDb();
  const tid = new ObjectId(tournamentId);
  const teamObjectId = new ObjectId(teamId);

  const team = await db.collection("teams").findOne({
    _id: teamObjectId,
    tournamentId: tid,
    isDeleted: { $ne: true },
  });
  if (!team) {
    return res.status(404).json({ ok: false, message: "Team not found" });
  }

  const relatedMatch = await db.collection("matches").findOne({
    tournamentId: tid,
    $or: [{ teamAId: teamObjectId }, { teamBId: teamObjectId }],
  });
  if (relatedMatch) {
    return res.status(400).json({
      ok: false,
      message: "Delete this team's matches first",
    });
  }

  const deleteResult = await db.collection("teams").updateOne(
    { _id: teamObjectId, tournamentId: tid, isDeleted: { $ne: true } },
    { $set: { isDeleted: true, deletedAt: new Date(), updatedAt: new Date() } },
  );
  if (deleteResult.modifiedCount !== 1) {
    return res.status(500).json({ ok: false, message: "Failed to delete team" });
  }

  emitTournamentUpdated(tournamentId, {
    changed: "teamDeleted",
    teamId: String(teamId),
  });

  return res.json({
    ok: true,
    data: {
      deleted: true,
      teamDeletedCount: deleteResult.modifiedCount || 0,
    },
  });
}
