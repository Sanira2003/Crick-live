import jwt from "jsonwebtoken";

const TOKEN_EXPIRES_IN = process.env.JWT_EXPIRES_IN || "6h";
const ADMIN_TOKEN_EXPIRES_IN = process.env.ADMIN_JWT_EXPIRES_IN || "12h";

function getJwtSecret() {
  if (!process.env.JWT_SECRET) {
    throw new Error("Missing JWT_SECRET");
  }
  return process.env.JWT_SECRET;
}

export function signTournamentToken({ tournamentId }) {
  return jwt.sign({ tournamentId: String(tournamentId) }, getJwtSecret(), {
    expiresIn: TOKEN_EXPIRES_IN,
  });
}

export function verifyTournamentToken(token) {
  return jwt.verify(token, getJwtSecret());
}

function getAdminJwtSecret() {
  if (process.env.ADMIN_JWT_SECRET) return process.env.ADMIN_JWT_SECRET;
  return getJwtSecret();
}

export function signAdminToken({ admin = true } = {}) {
  return jwt.sign({ admin: !!admin }, getAdminJwtSecret(), {
    expiresIn: ADMIN_TOKEN_EXPIRES_IN,
  });
}

export function verifyAdminToken(token) {
  const payload = jwt.verify(token, getAdminJwtSecret());
  if (!payload || typeof payload !== "object" || payload.admin !== true) {
    throw new Error("Invalid admin token payload");
  }
  return payload;
}

export { TOKEN_EXPIRES_IN, ADMIN_TOKEN_EXPIRES_IN };
