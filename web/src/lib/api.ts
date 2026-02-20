import { getToken } from "@/src/lib/auth";
import type {
  DeliveryRecord,
  Match,
  MatchBundle,
  Tournament,
  TournamentCreateResponse,
  TournamentDashboard,
} from "@/src/lib/types";

const API_BASE = (process.env.NEXT_PUBLIC_API_BASE_URL || "http://localhost:4000").replace(/\/$/, "");

type HttpMethod = "GET" | "POST" | "PATCH" | "PUT" | "DELETE";

export class ApiError extends Error {
  status: number;
  payload?: unknown;

  constructor(message: string, status: number, payload?: unknown) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.payload = payload;
  }
}

type RequestOptions = {
  method?: HttpMethod;
  body?: unknown;
  headers?: Record<string, string>;
  auth?: boolean;
  cache?: RequestCache;
};

function parseErrorMessage(payload: unknown, fallback: string): string {
  if (!payload || typeof payload !== "object") return fallback;

  const data = payload as Record<string, unknown>;
  if (typeof data.message === "string" && data.message) return data.message;
  if (typeof data.error === "string" && data.error) return data.error;
  return fallback;
}

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const url = `${API_BASE}${path}`;
  const headers: Record<string, string> = {
    Accept: "application/json",
    ...(options.headers || {}),
  };

  if (options.auth !== false) {
    const token = getToken();
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
  }

  const hasJsonBody = typeof options.body !== "undefined" && !(options.body instanceof FormData);
  if (hasJsonBody) {
    headers["Content-Type"] = "application/json";
  }

  const response = await fetch(url, {
    method: options.method || "GET",
    headers,
    cache: options.cache || "no-store",
    body: hasJsonBody ? JSON.stringify(options.body) : (options.body as BodyInit | undefined),
  });

  const text = await response.text();
  const payload = text ? (JSON.parse(text) as unknown) : null;

  if (!response.ok) {
    throw new ApiError(
      parseErrorMessage(payload, `Request failed with ${response.status}`),
      response.status,
      payload,
    );
  }

  if (payload && typeof payload === "object" && "ok" in (payload as Record<string, unknown>)) {
    const envelope = payload as { ok: boolean; data?: T; message?: string };
    if (!envelope.ok) {
      throw new ApiError(envelope.message || "Request failed", response.status, payload);
    }
    if (typeof envelope.data !== "undefined") {
      return envelope.data;
    }
  }

  return payload as T;
}

export function getApiBaseUrl(): string {
  return API_BASE;
}

export function getHealth() {
  return request<{ ok: boolean; service: string; db: string }>("/health", { auth: false });
}

export function getTournaments() {
  return request<Tournament[]>("/tournaments", { auth: false });
}

export function createTournament(input: {
  name: string;
  logoUrl?: string;
  scorerPin: string;
  allowLbw?: boolean;
  createdBy?: string;
}) {
  return request<TournamentCreateResponse>("/tournaments", {
    method: "POST",
    body: input,
    auth: false,
  });
}

export function authTournament(tournamentId: string, pin: string) {
  return request<{ tournamentId: string; token: string; expiresIn: string }>(
    `/tournaments/${tournamentId}/auth`,
    {
      method: "POST",
      body: { pin },
      auth: false,
    },
  );
}

export function getTournamentDashboard(tournamentId: string) {
  return request<TournamentDashboard>(`/tournaments/${tournamentId}/dashboard`, { auth: false });
}

export function deleteTournament(tournamentId: string, ownerKey: string) {
  return request<{
    deleted: boolean;
    tournamentDeletedCount: number;
    teamsDeletedCount: number;
    matchesDeletedCount: number;
    deliveriesDeletedCount: number;
  }>(`/tournaments/${tournamentId}`, {
    method: "DELETE",
    body: { ownerKey },
    auth: false,
  });
}

export function deleteTournamentAsScorer(tournamentId: string) {
  return request<{
    deleted: boolean;
    tournamentDeletedCount: number;
    teamsDeletedCount: number;
    matchesDeletedCount: number;
    deliveriesDeletedCount: number;
  }>(`/tournaments/${tournamentId}`, {
    method: "DELETE",
    auth: true,
  });
}

export function deleteTournamentAsAdmin(tournamentId: string, adminToken: string) {
  return request<{
    deleted: boolean;
    tournamentDeletedCount: number;
    teamsDeletedCount: number;
    matchesDeletedCount: number;
    deliveriesDeletedCount: number;
  }>(`/admin/tournaments/${tournamentId}`, {
    method: "DELETE",
    auth: false,
    headers: {
      Authorization: `Bearer ${adminToken}`,
    },
  });
}

export function getTournamentTeams(tournamentId: string) {
  return request<any[]>(`/tournaments/${tournamentId}/teams`, { auth: false });
}

export function createTeam(
  tournamentId: string,
  input: {
    name: string;
    logoUrl?: string;
    players: Array<{ name: string; gender: "M" | "F" }>;
  },
) {
  return request(`/tournaments/${tournamentId}/teams`, {
    method: "POST",
    body: input,
    auth: true,
  });
}

export function updateTeamPlayers(
  tournamentId: string,
  teamId: string,
  players: Array<{ name: string; gender: "M" | "F" }>,
) {
  return request(`/tournaments/${tournamentId}/teams/${teamId}`, {
    method: "PATCH",
    body: { players },
    auth: true,
  });
}

export function updateTeam(
  tournamentId: string,
  teamId: string,
  input: {
    players?: Array<{ name: string; gender: "M" | "F" }>;
    logoUrl?: string;
  },
) {
  return request(`/tournaments/${tournamentId}/teams/${teamId}`, {
    method: "PATCH",
    body: input,
    auth: true,
  });
}

export function deleteTournamentTeam(tournamentId: string, teamId: string) {
  return request<{
    deleted: boolean;
    teamDeletedCount: number;
  }>(`/tournaments/${tournamentId}/teams/${teamId}`, {
    method: "DELETE",
    auth: true,
  });
}

export function getTournamentMatches(tournamentId: string) {
  return request<Match[]>(`/tournaments/${tournamentId}/matches`, { auth: false });
}

export function getMatchById(matchId: string) {
  return request<Match>(`/matches/${matchId}`, { auth: false });
}

export function createMatch(
  tournamentId: string,
  input: {
    teamAId: string;
    teamBId: string;
    overs: number;
    ballsPerOver: number;
    allowLbw?: boolean;
    girlsOverEnabled?: boolean;
  },
) {
  return request<Match>(`/tournaments/${tournamentId}/matches`, {
    method: "POST",
    body: input,
    auth: true,
  });
}

export function deleteTournamentMatch(tournamentId: string, matchId: string) {
  return request<{
    deleted: boolean;
    matchDeletedCount: number;
    deliveriesDeletedCount: number;
  }>(`/tournaments/${tournamentId}/matches/${matchId}`, {
    method: "DELETE",
    auth: true,
  });
}

export function setToss(matchId: string, input: { tossWinnerTeamId: string; decision: "BAT" | "BOWL" }) {
  return request<Match>(`/matches/${matchId}/toss`, {
    method: "POST",
    body: input,
    auth: true,
  });
}

export function startInnings(matchId: string, input: {
  battingTeamId: string;
  bowlingTeamId: string;
  battingPlayerIds: string[];
  bowlingPlayerIds: string[];
  strikerId: string;
  nonStrikerId: string;
  bowlerId: string;
}) {
  return request<Match>(`/matches/${matchId}/start-innings`, {
    method: "POST",
    body: input,
    auth: true,
  });
}

export function startInnings2(matchId: string, input: { strikerId: string; nonStrikerId: string; bowlerId: string }) {
  return request<Match>(`/matches/${matchId}/start-innings-2`, {
    method: "POST",
    body: input,
    auth: true,
  });
}

export function startSuperOver(matchId: string, input: { strikerId: string; nonStrikerId: string; bowlerId: string }) {
  return request<Match>(`/matches/${matchId}/start-super-over`, {
    method: "POST",
    body: input,
    auth: true,
  });
}

export function postBall(matchId: string, input: {
  runsOffBat: number;
  overthrowRuns?: number;
  extras: {
    type: "NONE" | "WIDE" | "NOBALL" | "BYE" | "LEG_BYE";
    base: number;
    runs: number;
  };
  wicket?: {
    kind: "BOWLED" | "CAUGHT" | "STUMPED" | "RUNOUT" | "HIT_WICKET" | "LBW";
    outBatterId?: string;
    outRole?: "STRIKER" | "NON_STRIKER";
    newBatterEnd?: "STRIKER_END" | "NON_STRIKER_END";
  } | null;
}) {
  return request<{ match: Match; delivery: DeliveryRecord }>(`/matches/${matchId}/ball`, {
    method: "POST",
    body: input,
    auth: true,
  });
}

export function undoBall(matchId: string) {
  return request<{ removed: DeliveryRecord; match: Match }>(`/matches/${matchId}/undo`, {
    method: "POST",
    auth: true,
  });
}

export function setBatter(matchId: string, input: { end: "STRIKER_END" | "NON_STRIKER_END"; batterId: string }) {
  return request<Match>(`/matches/${matchId}/set-batter`, {
    method: "POST",
    body: input,
    auth: true,
  });
}

export function setBowler(matchId: string, input: { bowlerId: string }) {
  return request<Match>(`/matches/${matchId}/set-bowler`, {
    method: "POST",
    body: input,
    auth: true,
  });
}

export function getDeliveries(matchId: string, inningsNo: number, includeEvents = false) {
  const query = new URLSearchParams({
    inningsNo: String(inningsNo),
    includeEvents: includeEvents ? "1" : "0",
  });
  return request<DeliveryRecord[]>(`/matches/${matchId}/deliveries?${query.toString()}`, { auth: false });
}

export function getAdminTournaments(superAdminToken: string) {
  return request<Tournament[]>("/admin/tournaments", {
    auth: false,
    headers: { Authorization: `Bearer ${superAdminToken}` },
  });
}

export function deleteAdminTournament(tournamentId: string, superAdminToken: string) {
  return request(`/admin/tournaments/${tournamentId}`, {
    method: "DELETE",
    auth: false,
    headers: { Authorization: `Bearer ${superAdminToken}` },
  });
}

export function adminLogin(password: string) {
  return request<{ token: string; expiresIn: string }>("/admin/auth", {
    method: "POST",
    body: { pin: password },
    auth: false,
  });
}

export function uploadImage(file: File) {
  const formData = new FormData();
  formData.append("file", file);

  return request<{ url: string; publicId?: string }>("/uploads/image", {
    method: "POST",
    body: formData,
    auth: false,
  });
}

export async function findMatchBundle(matchId: string, preferredTournamentId?: string): Promise<MatchBundle> {
  const search = async (tournamentId: string): Promise<MatchBundle | null> => {
    const dashboard = await getTournamentDashboard(tournamentId);
    const match = dashboard.matches.find((item) => String(item._id) === String(matchId));
    if (!match) return null;
    return {
      tournamentId,
      dashboard,
      match,
    };
  };

  if (preferredTournamentId) {
    const preferred = await search(preferredTournamentId);
    if (preferred) return preferred;
  }

  const tournaments = await getTournaments();
  for (const tournament of tournaments) {
    const found = await search(String(tournament._id));
    if (found) return found;
  }

  throw new ApiError("Match not found", 404);
}
