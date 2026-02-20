export const queryKeys = {
  tournaments: ["tournaments"] as const,
  tournamentDashboard: (tournamentId: string) => ["tournament-dashboard", tournamentId] as const,
  tournamentTeams: (tournamentId: string) => ["tournament-teams", tournamentId] as const,
  tournamentMatches: (tournamentId: string) => ["tournament-matches", tournamentId] as const,
  matchBundle: (matchId: string, tournamentId?: string) =>
    ["match-bundle", matchId, tournamentId || ""] as const,
  matchById: (matchId: string) => ["match", matchId] as const,
  matchDeliveries: (matchId: string, inningsNo: number, includeEvents: boolean) =>
    ["match-deliveries", matchId, inningsNo, includeEvents ? "1" : "0"] as const,
  adminTournaments: (token: string) => ["admin-tournaments", token] as const,
};
