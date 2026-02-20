import { getMatch } from "../repos/matchById.repo.js";
import { listDeliveriesByMatchIds } from "../repos/deliveries.repo.js";
import { listMatchesByTournament } from "../repos/matches.repo.js";
import { listTeamsByTournament } from "../repos/teams.repo.js";
import { getTournamentById } from "../repos/tournaments.repo.js";
import { computeStandings } from "../stats/standings.service.js";
import { computeTopStats } from "../stats/stats.service.js";
import {
  computeLiveStateMetrics,
  resultTextFromResult,
} from "../stats/liveState.service.js";

function toNumber(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function deliveriesByMatchMap(deliveries) {
  const map = new Map();
  for (const delivery of deliveries || []) {
    const key = String(delivery.matchId);
    const list = map.get(key) || [];
    list.push(delivery);
    map.set(key, list);
  }
  return map;
}

function enrichMatch(match, deliveries) {
  if (!match) return null;

  const enriched = { ...match };

  if (enriched.currentState) {
    const inningsNo = toNumber(enriched.currentState.inningsNo || 1);
    const inningsRecords = (deliveries || []).filter(
      (record) => toNumber(record.inningsNo || inningsNo) === inningsNo,
    );

    enriched.currentState = {
      ...enriched.currentState,
      ...computeLiveStateMetrics({
        match: enriched,
        state: enriched.currentState,
        records: inningsRecords,
      }),
    };
  }

  if (enriched.result) {
    const resultText = resultTextFromResult(enriched.result);
    enriched.result = {
      ...enriched.result,
      resultText: enriched.result.resultText || resultText,
    };
  }

  return enriched;
}

export async function buildTournamentDashboard(tournamentId) {
  const tournament = await getTournamentById(tournamentId);
  if (!tournament) return null;

  const [teams, matches] = await Promise.all([
    listTeamsByTournament(tournamentId),
    listMatchesByTournament(tournamentId),
  ]);

  const deliveries = await listDeliveriesByMatchIds(matches.map((m) => m._id));
  const deliveriesMap = deliveriesByMatchMap(deliveries);

  const enrichedMatches = matches.map((match) =>
    enrichMatch(match, deliveriesMap.get(String(match._id)) || []),
  );

  const standings = computeStandings(teams, matches);
  const { topBatters, topBowlers, extrasSummary } = computeTopStats(
    teams,
    matches,
    deliveries,
  );

  const liveMatch = enrichedMatches.find((m) => m.status === "LIVE") || null;

  return {
    tournament,
    teams,
    matches: enrichedMatches,
    liveMatch,
    standings,
    topBatters,
    topBowlers,
    extrasSummary,
  };
}

export async function buildMatchView(matchId) {
  const match = await getMatch(matchId);
  if (!match) return null;

  const teams = await listTeamsByTournament(match.tournamentId);
  const deliveries = await listDeliveriesByMatchIds([match._id]);

  return {
    match: enrichMatch(match, deliveries),
    teams,
  };
}

export { enrichMatch };
