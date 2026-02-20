const TOKEN_KEY = "cricket_scorer_token";
const TOURNAMENT_KEY = "cricket_scorer_tournament_id";
const OWNER_KEYS_MAP = "cricket_owner_keys";
const SUPER_ADMIN_KEY = "cricket_super_admin_token";

export function getToken(): string | null {
  if (typeof window === "undefined") return null;
  return window.localStorage.getItem(TOKEN_KEY);
}

export function setToken(token: string): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(TOKEN_KEY, token);
}

export function clearToken(): void {
  if (typeof window === "undefined") return;
  window.localStorage.removeItem(TOKEN_KEY);
  window.localStorage.removeItem(TOURNAMENT_KEY);
}

export function getScorerTournamentId(): string | null {
  if (typeof window === "undefined") return null;
  return window.localStorage.getItem(TOURNAMENT_KEY);
}

export function setScorerTournamentId(tournamentId: string): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(TOURNAMENT_KEY, tournamentId);
}

export function hasToken(): boolean {
  return Boolean(getToken());
}

function readOwnerMap(): Record<string, string> {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(OWNER_KEYS_MAP);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return {};
    return parsed;
  } catch {
    return {};
  }
}

function writeOwnerMap(map: Record<string, string>) {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(OWNER_KEYS_MAP, JSON.stringify(map));
}

export function setOwnerKey(tournamentId: string, ownerKey: string) {
  if (typeof window === "undefined") return;
  const map = readOwnerMap();
  map[String(tournamentId)] = ownerKey;
  writeOwnerMap(map);
}

export function getOwnerKey(tournamentId: string): string | null {
  const map = readOwnerMap();
  return map[String(tournamentId)] || null;
}

export function clearOwnerKey(tournamentId: string) {
  if (typeof window === "undefined") return;
  const map = readOwnerMap();
  delete map[String(tournamentId)];
  writeOwnerMap(map);
}

export function setSuperAdminToken(token: string) {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(SUPER_ADMIN_KEY, token);
}

export function getSuperAdminToken(): string | null {
  if (typeof window === "undefined") return null;
  return window.localStorage.getItem(SUPER_ADMIN_KEY);
}

export function clearSuperAdminToken() {
  if (typeof window === "undefined") return;
  window.localStorage.removeItem(SUPER_ADMIN_KEY);
}
