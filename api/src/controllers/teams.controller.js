import {
  createTeam,
  listTeamsByTournament,
  updateTeamPlayers,
} from "../repos/teams.repo.js";
import { emitTournamentUpdated } from "../socket.js";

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
  if (!logoUrl || typeof logoUrl !== "string") {
    return res.status(400).json({ ok: false, message: "logoUrl is required" });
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
  const { players } = req.body || {};

  if (!Array.isArray(players)) {
    return res
      .status(400)
      .json({ ok: false, message: "players must be an array" });
  }

  const updated = await updateTeamPlayers({ teamId, tournamentId, players });
  emitTournamentUpdated(tournamentId, { changed: "teamUpdated" });
  return res.json({ ok: true, data: updated });
}
