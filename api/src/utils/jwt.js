import jwt from "jsonwebtoken";

const TOKEN_EXPIRES_IN = "6h";

function getJwtSecret() {
  return process.env.JWT_SECRET || "dev-jwt-secret-change-me";
}

export function signTournamentToken({ tournamentId }) {
  return jwt.sign({ tournamentId: String(tournamentId) }, getJwtSecret(), {
    expiresIn: TOKEN_EXPIRES_IN,
  });
}

export function verifyTournamentToken(token) {
  return jwt.verify(token, getJwtSecret());
}

export { TOKEN_EXPIRES_IN };
