import { ObjectId } from "mongodb";
import { getMatch } from "../repos/matchById.repo.js";
import { verifyTournamentToken } from "../utils/jwt.js";

function parseBearerToken(req) {
  const header = req.headers.authorization || "";
  if (!header.startsWith("Bearer ")) return null;
  return header.slice(7).trim();
}

function unauthorized(res, message = "Unauthorized") {
  return res.status(401).json({ ok: false, message });
}

function readAuth(req, res) {
  const token = parseBearerToken(req);
  if (!token) {
    unauthorized(res, "Missing Bearer token");
    return null;
  }

  try {
    const payload = verifyTournamentToken(token);
    if (!payload || typeof payload !== "object" || !payload.tournamentId) {
      unauthorized(res, "Invalid token payload");
      return null;
    }
    return { tournamentId: String(payload.tournamentId) };
  } catch (_err) {
    unauthorized(res, "Invalid or expired token");
    return null;
  }
}

export function requireTournamentAuth(req, res, next) {
  const auth = readAuth(req, res);
  if (!auth) return;
  req.auth = auth;
  next();
}

export function requireTournamentParamAuth(paramName = "tournamentId") {
  return (req, res, next) => {
    const routeTournamentId = req.params[paramName];
    if (!routeTournamentId) {
      return res.status(400).json({
        ok: false,
        message: `${paramName} is required in route params`,
      });
    }

    if (!req.auth?.tournamentId) return unauthorized(res);

    if (String(routeTournamentId) !== String(req.auth.tournamentId)) {
      return res.status(403).json({
        ok: false,
        message: "Token tournamentId does not match route tournamentId",
      });
    }

    next();
  };
}

export async function requireMatchTournamentAuth(req, res, next) {
  const auth = readAuth(req, res);
  if (!auth) return;

  const { matchId } = req.params;
  if (!ObjectId.isValid(matchId)) {
    return res.status(400).json({ ok: false, message: "Invalid matchId" });
  }

  const match = await getMatch(matchId);
  if (!match) {
    return res.status(404).json({ ok: false, message: "Match not found" });
  }

  if (String(match.tournamentId) !== String(auth.tournamentId)) {
    return res.status(403).json({
      ok: false,
      message: "Token tournamentId does not match match tournamentId",
    });
  }

  req.auth = auth;
  req.authMatch = match;
  next();
}
