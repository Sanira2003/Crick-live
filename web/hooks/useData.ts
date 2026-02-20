"use client";

import { useQuery } from "@tanstack/react-query";
import {
  getAdminTournaments,
  findMatchBundle,
  getDeliveries,
  getMatchById,
  getTournamentDashboard,
  getTournamentMatches,
  getTournamentTeams,
  getTournaments,
} from "@/src/lib/api";
import { queryKeys } from "@/src/lib/query-keys";

export function useTournaments() {
  return useQuery({
    queryKey: queryKeys.tournaments,
    queryFn: getTournaments,
  });
}

export function useTournamentDashboard(tournamentId?: string) {
  return useQuery({
    queryKey: queryKeys.tournamentDashboard(tournamentId || ""),
    queryFn: () => getTournamentDashboard(tournamentId || ""),
    enabled: Boolean(tournamentId),
  });
}

export function useTournamentTeams(tournamentId?: string) {
  return useQuery({
    queryKey: queryKeys.tournamentTeams(tournamentId || ""),
    queryFn: () => getTournamentTeams(tournamentId || ""),
    enabled: Boolean(tournamentId),
  });
}

export function useTournamentMatches(tournamentId?: string) {
  return useQuery({
    queryKey: queryKeys.tournamentMatches(tournamentId || ""),
    queryFn: () => getTournamentMatches(tournamentId || ""),
    enabled: Boolean(tournamentId),
  });
}

export function useMatchBundle(matchId?: string, tournamentId?: string) {
  return useQuery({
    queryKey: queryKeys.matchBundle(matchId || "", tournamentId),
    queryFn: () => findMatchBundle(matchId || "", tournamentId),
    enabled: Boolean(matchId),
  });
}

export function useMatchDeliveries(matchId?: string, inningsNo?: number, includeEvents = false) {
  return useQuery({
    queryKey: queryKeys.matchDeliveries(matchId || "", inningsNo || 1, includeEvents),
    queryFn: () => getDeliveries(matchId || "", inningsNo || 1, includeEvents),
    enabled: Boolean(matchId && inningsNo),
  });
}

export function useMatchById(matchId?: string) {
  return useQuery({
    queryKey: queryKeys.matchById(matchId || ""),
    queryFn: () => getMatchById(matchId || ""),
    enabled: Boolean(matchId),
  });
}

export function useAdminTournaments(superAdminToken?: string) {
  return useQuery({
    queryKey: queryKeys.adminTournaments(superAdminToken || ""),
    queryFn: () => getAdminTournaments(superAdminToken || ""),
    enabled: Boolean(superAdminToken),
  });
}
