import {
  deleteTournamentCascade,
  getTournamentById,
  listAllTournaments,
} from "../repos/tournaments.repo.js";
import { emitTournamentUpdated } from "../socket.js";
import { signAdminToken, ADMIN_TOKEN_EXPIRES_IN } from "../utils/jwt.js";
import { verifyPin } from "../utils/hash.js";
import { getDb } from "../db.js";
import { ObjectId } from "mongodb";

export async function postAdminAuth(req, res) {
  const providedPin = req.body?.pin ?? req.body?.password;
  if (!providedPin || typeof providedPin !== "string") {
    return res.status(400).json({ ok: false, message: "pin is required" });
  }

  const configuredHash =
    process.env.SUPER_ADMIN_PIN_HASH || process.env.ADMIN_PASSWORD_HASH;
  const configuredPin =
    process.env.SUPER_ADMIN_PIN ||
    process.env.SUPER_ADMIN_PASSWORD ||
    process.env.ADMIN_PASSWORD;

  if (!configuredHash && !configuredPin) {
    console.error(
      "[admin] Missing SUPER_ADMIN_PIN (or SUPER_ADMIN_PASSWORD)",
    );
    return res.status(500).json({
      ok: false,
      message: "Admin login is not configured on server",
    });
  }

  const ok = configuredHash
    ? await verifyPin(providedPin, configuredHash)
    : providedPin === configuredPin;

  if (!ok) {
    return res.status(401).json({ ok: false, message: "Invalid admin pin" });
  }

  const token = signAdminToken({ admin: true });
  return res.json({
    ok: true,
    data: {
      token,
      expiresIn: ADMIN_TOKEN_EXPIRES_IN,
    },
  });
}

export async function getAdminTournaments(_req, res) {
  const tournaments = await listAllTournaments();
  const db = await getDb();

  const enriched = await Promise.all(
    tournaments.map(async (tournament) => {
      const tid = new ObjectId(String(tournament._id));
      const [teamsCount, matchesCount] = await Promise.all([
        db
          .collection("teams")
          .countDocuments({ tournamentId: tid, isDeleted: { $ne: true } }),
        db.collection("matches").countDocuments({ tournamentId: tid }),
      ]);

      return {
        ...tournament,
        teamsCount,
        matchesCount,
      };
    }),
  );

  return res.json({ ok: true, data: enriched });
}

export async function deleteAdminTournament(req, res) {
  const { tournamentId } = req.params;
  const existing = await getTournamentById(tournamentId);
  if (!existing) {
    return res.status(404).json({ ok: false, message: "Tournament not found" });
  }

  const removed = await deleteTournamentCascade(tournamentId);
  if (!removed.deleted) {
    return res.status(500).json({ ok: false, message: "Failed to delete tournament" });
  }

  emitTournamentUpdated(tournamentId, { changed: "tournamentDeleted" });

  return res.json({ ok: true, data: removed });
}
