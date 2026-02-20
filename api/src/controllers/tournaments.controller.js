import {
  createTournament,
  getTournamentById,
  listTournaments,
} from "../repos/tournaments.repo.js";
import { listTeamsByTournament } from "../repos/teams.repo.js";
import { listMatchesByTournament } from "../repos/matches.repo.js";
import { listDeliveriesByMatchIds } from "../repos/deliveries.repo.js";
import { hashPin, verifyPin } from "../utils/hash.js";
import { signTournamentToken, TOKEN_EXPIRES_IN } from "../utils/jwt.js";
import { computeStandings } from "../stats/standings.service.js";
import { computeTopStats } from "../stats/stats.service.js";

async function buildDashboard(tournamentId) {
  const tournament = await getTournamentById(tournamentId);
  if (!tournament) return null;

  const [teams, matches] = await Promise.all([
    listTeamsByTournament(tournamentId),
    listMatchesByTournament(tournamentId),
  ]);

  const deliveries = await listDeliveriesByMatchIds(matches.map((m) => m._id));
  const standings = computeStandings(teams, matches);
  const { topBatters, topBowlers, extrasSummary } = computeTopStats(
    teams,
    matches,
    deliveries,
  );

  const liveMatch = matches.find((m) => m.status === "LIVE") || null;

  return {
    tournament,
    teams,
    matches,
    liveMatch,
    standings,
    topBatters,
    topBowlers,
    extrasSummary,
  };
}

export async function getTournaments(_req, res) {
  const list = await listTournaments();
  return res.json({ ok: true, data: list });
}

export async function postTournament(req, res) {
  const { name, logoUrl, pin, allowLbw } = req.body || {};

  if (!name || typeof name !== "string") {
    return res.status(400).json({ ok: false, message: "name is required" });
  }
  if (typeof logoUrl !== "undefined" && typeof logoUrl !== "string") {
    return res.status(400).json({ ok: false, message: "logoUrl must be a string" });
  }
  if (!pin || typeof pin !== "string") {
    return res.status(400).json({ ok: false, message: "pin is required" });
  }
  if (typeof allowLbw !== "undefined" && typeof allowLbw !== "boolean") {
    return res.status(400).json({ ok: false, message: "allowLbw must be boolean" });
  }

  const scorerPinHash = await hashPin(pin);

  const created = await createTournament({
    name,
    logoUrl,
    scorerPinHash,
    allowLbw: !!allowLbw,
  });
  return res.status(201).json({ ok: true, data: created });
}

export async function postTournamentAuth(req, res) {
  const { tournamentId } = req.params;
  const { pin } = req.body || {};

  if (!pin || typeof pin !== "string") {
    return res.status(400).json({ ok: false, message: "pin is required" });
  }

  const tournament = await getTournamentById(tournamentId, { includeSecret: true });
  if (!tournament) {
    return res.status(404).json({ ok: false, message: "Tournament not found" });
  }

  const ok = await verifyPin(pin, tournament.scorerPinHash);
  if (!ok) {
    return res.status(401).json({ ok: false, message: "Invalid PIN" });
  }

  const token = signTournamentToken({ tournamentId: String(tournament._id) });
  return res.json({
    ok: true,
    data: {
      tournamentId: String(tournament._id),
      token,
      expiresIn: TOKEN_EXPIRES_IN,
    },
  });
}

export async function getTournamentDashboard(req, res) {
  const { tournamentId } = req.params;
  const dashboard = await buildDashboard(tournamentId);
  if (!dashboard) {
    return res.status(404).json({ ok: false, message: "Tournament not found" });
  }
  return res.json({ ok: true, data: dashboard });
}
