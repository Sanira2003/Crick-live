import jwt from "jsonwebtoken";
import { NextRequest } from "next/server";

const JWT_SECRET = process.env.JWT_SECRET || "dev-secret-change-me";

export interface AdminJwtPayload {
  role: "SCORER";
  username: string;
}

export function signAdminToken(username: string): string {
  return jwt.sign({ role: "SCORER", username }, JWT_SECRET, {
    expiresIn: "12h",
  });
}

export function verifyAdminToken(token: string): AdminJwtPayload | null {
  try {
    const payload = jwt.verify(token, JWT_SECRET) as AdminJwtPayload;
    if (payload.role !== "SCORER") {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

export function getBearerToken(request: NextRequest): string | null {
  const authorization = request.headers.get("authorization");
  if (!authorization) {
    return null;
  }

  const [scheme, token] = authorization.split(" ");
  if (scheme?.toLowerCase() !== "bearer" || !token) {
    return null;
  }

  return token;
}

export function isAdminRequest(request: NextRequest): boolean {
  const token = getBearerToken(request);
  if (!token) {
    return false;
  }

  return Boolean(verifyAdminToken(token));
}
