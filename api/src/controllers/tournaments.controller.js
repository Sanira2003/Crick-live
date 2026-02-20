import {
  createTournament,
  deleteTournamentCascade,
  getTournamentById,
  listTournaments,
} from "../repos/tournaments.repo.js";
import { hashPin, verifyPin } from "../utils/hash.js";
import { signTournamentToken, TOKEN_EXPIRES_IN } from "../utils/jwt.js";
import { buildTournamentDashboard } from "../services/dashboard.service.js";
import {
  emitGlobalTournamentUpdated,
  emitTournamentUpdated,
} from "../socket.js";
import crypto from "crypto";

function generateOwnerKey() {
  return crypto.randomBytes(24).toString("base64url");
}

export async function getTournaments(_req, res) {
  const list = await listTournaments();
  return res.json({ ok: true, data: list });
}

export async function postTournament(req, res) {
  const { name, logoUrl, pin, scorerPin, allowLbw, createdBy } = req.body || {};
  const resolvedPin = scorerPin ?? pin;

  if (!name || typeof name !== "string") {
    return res.status(400).json({ ok: false, message: "name is required" });
  }
  if (typeof logoUrl !== "undefined" && typeof logoUrl !== "string") {
    return res.status(400).json({ ok: false, message: "logoUrl must be a string" });
  }
  if (!resolvedPin || typeof resolvedPin !== "string") {
    return res.status(400).json({ ok: false, message: "scorerPin is required" });
  }
  if (!/^\d{4,}$/.test(resolvedPin.trim())) {
    return res
      .status(400)
      .json({ ok: false, message: "scorerPin must be at least 4 digits" });
  }
  if (typeof allowLbw !== "undefined" && typeof allowLbw !== "boolean") {
    return res.status(400).json({ ok: false, message: "allowLbw must be boolean" });
  }

  const scorerPinHash = await hashPin(resolvedPin);
  const ownerKey = generateOwnerKey();
  const ownerKeyHash = await hashPin(ownerKey);

  const created = await createTournament({
    name,
    logoUrl,
    scorerPinHash,
    ownerKeyHash,
    createdBy,
    allowLbw: !!allowLbw,
  });

  emitGlobalTournamentUpdated({
    changed: "tournamentCreated",
    tournamentId: String(created._id),
    tournament: created,
  });

  return res.status(201).json({
    ok: true,
    data: {
      ...created,
      ownerKey,
    },
  });
}

export async function postTournamentAuth(req, res) {
  const { tournamentId } = req.params;
  const { pin, scorerPin } = req.body || {};
  const resolvedPin = scorerPin ?? pin;

  if (!resolvedPin || typeof resolvedPin !== "string") {
    return res.status(400).json({ ok: false, message: "pin is required" });
  }

  const tournament = await getTournamentById(tournamentId, { includeSecret: true });
  if (!tournament) {
    return res.status(404).json({ ok: false, message: "Tournament not found" });
  }

  const ok = await verifyPin(resolvedPin, tournament.scorerPinHash);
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
  const dashboard = await buildTournamentDashboard(tournamentId);
  if (!dashboard) {
    return res.status(404).json({ ok: false, message: "Tournament not found" });
  }
  return res.json({ ok: true, data: dashboard });
}

export async function deleteTournament(req, res) {
  const { tournamentId } = req.params;
  const tournament = await getTournamentById(tournamentId);

  if (!tournament) {
    return res.status(404).json({ ok: false, message: "Tournament not found" });
  }

  const removed = await deleteTournamentCascade(tournamentId);
  if (!removed.deleted) {
    return res.status(500).json({ ok: false, message: "Failed to delete tournament" });
  }

  emitTournamentUpdated(tournamentId, { changed: "tournamentDeleted" });

  return res.json({ ok: true, data: removed });
}
