import {
  createTeam,
  listTeamsByTournament,
  updateTeamPlayers,
} from "../repos/teams.repo.js";
import { emitTournamentUpdated } from "../socket.js";
import { normalizeGender } from "../utils/girlsOver.js";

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
