import { createMatch, listMatchesByTournament } from "../repos/matches.repo.js";
import { getTournamentById } from "../repos/tournaments.repo.js";
import { emitTournamentUpdated } from "../socket.js";

export async function getMatches(req, res) {
  const { tournamentId } = req.params;
  const list = await listMatchesByTournament(tournamentId);
  return res.json({ ok: true, data: list });
}

export async function postMatch(req, res) {
  const { tournamentId } = req.params;
  const { teamAId, teamBId, overs, ballsPerOver, allowLbw } = req.body || {};

  if (!teamAId || typeof teamAId !== "string") {
    return res.status(400).json({ ok: false, message: "teamAId is required" });
  }
  if (!teamBId || typeof teamBId !== "string") {
    return res.status(400).json({ ok: false, message: "teamBId is required" });
  }
  if (teamAId === teamBId) {
    return res
      .status(400)
      .json({ ok: false, message: "teamAId and teamBId must be different" });
  }

  const o = Number(overs);
  const bpo = Number(ballsPerOver);

  if (!Number.isInteger(o) || o <= 0) {
    return res
      .status(400)
      .json({ ok: false, message: "overs must be a positive integer" });
  }
  if (!Number.isInteger(bpo) || bpo <= 0) {
    return res
      .status(400)
      .json({ ok: false, message: "ballsPerOver must be a positive integer" });
  }
  if (typeof allowLbw !== "undefined" && typeof allowLbw !== "boolean") {
    return res.status(400).json({ ok: false, message: "allowLbw must be boolean" });
  }

  const tournament = await getTournamentById(tournamentId);
  if (!tournament) {
    return res.status(404).json({ ok: false, message: "Tournament not found" });
  }

  const created = await createMatch({
    tournamentId,
    teamAId,
    teamBId,
    overs: o,
    ballsPerOver: bpo,
    allowLbw: typeof allowLbw === "boolean" ? allowLbw : !!tournament.allowLbw,
  });
  emitTournamentUpdated(tournamentId, {
    changed: "matchCreated",
    matchId: String(created._id),
  });
  return res.status(201).json({ ok: true, data: created });
}
