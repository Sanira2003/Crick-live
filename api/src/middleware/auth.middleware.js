import { ObjectId } from "mongodb";
import { getMatch } from "../repos/matchById.repo.js";
import { verifyAdminToken, verifyTournamentToken } from "../utils/jwt.js";

function parseBearerToken(req) {
  const header = req.headers.authorization || "";
  if (!header.startsWith("Bearer ")) return null;
  return header.slice(7).trim();
}

function unauthorized(res, message = "Unauthorized") {
  return res.status(401).json({ ok: false, message });
}

function isSuperAdminHeader(req) {
  const configured =
    process.env.SUPER_ADMIN_TOKEN ||
    process.env.SUPER_ADMIN_PIN ||
    process.env.SUPER_ADMIN_PASSWORD;
  if (!configured) return false;
  const provided = req.headers["x-super-admin-token"];
  if (typeof provided !== "string") return false;
  return provided === configured;
}

function isAdminBearer(req) {
  const token = parseBearerToken(req);
  if (!token) return false;
  try {
    verifyAdminToken(token);
    return true;
  } catch (_err) {
    return false;
  }
}

function hasSuperAdminToken(req) {
  return isSuperAdminHeader(req) || isAdminBearer(req);
}

function readAuth(req, res) {
  const token = parseBearerToken(req);
  if (!token) {
    unauthorized(res, "Missing Bearer token");
    return null;
  }

  try {
    const payload = verifyTournamentToken(token);
    if (payload && typeof payload === "object" && payload.tournamentId) {
      return { tournamentId: String(payload.tournamentId) };
    }
  } catch (_err) {
    // fall through
  }

  try {
    const payload = verifyAdminToken(token);
    if (payload?.admin === true) {
      return { tournamentId: null, superAdmin: true };
    }
  } catch (_err) {
    // fall through
  }

  unauthorized(res, "Invalid or expired token");
  return null;
}

export function requireTournamentAuth(req, res, next) {
  if (hasSuperAdminToken(req)) {
    req.auth = { tournamentId: null, superAdmin: true };
    return next();
  }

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

    if (req.auth?.superAdmin) return next();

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
  if (hasSuperAdminToken(req)) {
    const { matchId } = req.params;
    if (!ObjectId.isValid(matchId)) {
      return res.status(400).json({ ok: false, message: "Invalid matchId" });
    }

    const match = await getMatch(matchId);
    if (!match) {
      return res.status(404).json({ ok: false, message: "Match not found" });
    }

    req.auth = { tournamentId: String(match.tournamentId), superAdmin: true };
    req.authMatch = match;
    return next();
  }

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

export function requireSuperAdmin(req, res, next) {
  if (!hasSuperAdminToken(req)) {
    return unauthorized(res, "Invalid super admin token");
  }
  req.auth = { superAdmin: true };
  next();
}

export function hasSuperAdminAccess(req) {
  return hasSuperAdminToken(req);
}
