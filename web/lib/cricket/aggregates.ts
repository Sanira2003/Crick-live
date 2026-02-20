import { MatchStateSnapshot } from "./types";

type TeamMeta = {
  _id: string;
  name: string;
  logoUrl: string;
  players: Array<{ _id: string; name: string }>;
};

type MatchLike = {
  _id: string;
  status: string;
  teamAId: string;
  teamBId: string;
  result?: unknown;
  snapshot?: MatchStateSnapshot;
  createdAt?: Date | string;
  updatedAt?: Date | string;
};

export type StandingsRow = {
  teamId: string;
  teamName: string;
  teamLogoUrl: string;
  M: number;
  W: number;
  L: number;
  points: number;
};

export type LeaderboardEntry = {
  playerId: string;
  playerName: string;
  teamId: string;
  teamName: string;
  value: number;
  meta?: Record<string, number | string>;
};

export type TournamentStatsPayload = {
  mostRuns: LeaderboardEntry[];
  mostWickets: LeaderboardEntry[];
  mostFours: LeaderboardEntry[];
  mostSixes: LeaderboardEntry[];
  bestEconomy: LeaderboardEntry[];
  bestFigures: LeaderboardEntry[];
  highestIndividualScore: LeaderboardEntry[];
  battingAverage: LeaderboardEntry[];
  strikeRate: LeaderboardEntry[];
};

function toTeamPlayerMap(teams: TeamMeta[]) {
  const map = new Map<string, { teamId: string; teamName: string; playerName: string }>();
  for (const team of teams) {
    for (const player of team.players ?? []) {
      map.set(String(player._id), {
        teamId: String(team._id),
        teamName: team.name,
        playerName: player.name,
      });
    }
  }
  return map;
}

function topN(entries: LeaderboardEntry[], n = 10): LeaderboardEntry[] {
  return entries.slice(0, n);
}

export function computeStandings(teams: TeamMeta[], matches: MatchLike[]): StandingsRow[] {
  const table = new Map<string, StandingsRow>();

  for (const team of teams) {
    table.set(String(team._id), {
      teamId: String(team._id),
      teamName: team.name,
      teamLogoUrl: team.logoUrl,
      M: 0,
      W: 0,
      L: 0,
      points: 0,
    });
  }

  for (const match of matches) {
    if (match.status !== "COMPLETED") {
      continue;
    }

    const teamA = table.get(String(match.teamAId));
    const teamB = table.get(String(match.teamBId));
    if (!teamA || !teamB) {
      continue;
    }

    teamA.M += 1;
    teamB.M += 1;

    const winnerTeamId =
      typeof match.result === "object" &&
      match.result !== null &&
      "winnerTeamId" in match.result
        ? String((match.result as { winnerTeamId?: string | null }).winnerTeamId ?? "")
        : null;
    if (!winnerTeamId) {
      continue;
    }

    if (winnerTeamId === teamA.teamId) {
      teamA.W += 1;
      teamA.points += 2;
      teamB.L += 1;
      continue;
    }

    if (winnerTeamId === teamB.teamId) {
      teamB.W += 1;
      teamB.points += 2;
      teamA.L += 1;
    }
  }

  return [...table.values()].sort((a, b) => {
    if (b.points !== a.points) return b.points - a.points;
    if (b.W !== a.W) return b.W - a.W;
    return a.teamName.localeCompare(b.teamName);
  });
}

export function computeStats(
  teams: TeamMeta[],
  matches: MatchLike[],
  ballsPerOverDefault = 6,
): TournamentStatsPayload {
  const playerMap = toTeamPlayerMap(teams);

  const runsAgg = new Map<string, number>();
  const wicketsAgg = new Map<string, number>();
  const foursAgg = new Map<string, number>();
  const sixesAgg = new Map<string, number>();
  const ballsAgg = new Map<string, number>();
  const dismissalsAgg = new Map<string, number>();

  const bowlerRunsAgg = new Map<string, number>();
  const bowlerBallsAgg = new Map<string, number>();
  const bestFiguresAgg = new Map<string, { wickets: number; runs: number }>();
  const highestScore: LeaderboardEntry[] = [];

  for (const match of matches) {
    const snapshot = match.snapshot;
    if (!snapshot) continue;

    const inningsList = [snapshot.innings1, snapshot.innings2].filter(Boolean);

    for (const innings of inningsList) {
      for (const [playerId, stats] of Object.entries(innings.batsmanStats || {})) {
        const batting = stats as {
          runs: number;
          balls: number;
          fours: number;
          sixes: number;
          isOut: boolean;
        };

        runsAgg.set(playerId, (runsAgg.get(playerId) ?? 0) + (batting.runs ?? 0));
        ballsAgg.set(playerId, (ballsAgg.get(playerId) ?? 0) + (batting.balls ?? 0));
        foursAgg.set(playerId, (foursAgg.get(playerId) ?? 0) + (batting.fours ?? 0));
        sixesAgg.set(playerId, (sixesAgg.get(playerId) ?? 0) + (batting.sixes ?? 0));

        if (batting.isOut) {
          dismissalsAgg.set(playerId, (dismissalsAgg.get(playerId) ?? 0) + 1);
        }

        const meta =
          playerMap.get(playerId) ?? {
            teamId: innings.battingTeamId ?? "",
            teamName: teams.find((team) => String(team._id) === innings.battingTeamId)?.name ?? "",
            playerName: playerId,
          };

        highestScore.push({
          playerId,
          playerName: meta.playerName,
          teamId: meta.teamId,
          teamName: meta.teamName,
          value: batting.runs ?? 0,
          meta: { balls: batting.balls ?? 0 },
        });
      }

      for (const [playerId, stats] of Object.entries(innings.bowlerStats || {})) {
        const bowling = stats as { runs: number; balls: number; wickets: number };

        wicketsAgg.set(playerId, (wicketsAgg.get(playerId) ?? 0) + (bowling.wickets ?? 0));
        bowlerRunsAgg.set(playerId, (bowlerRunsAgg.get(playerId) ?? 0) + (bowling.runs ?? 0));
        bowlerBallsAgg.set(playerId, (bowlerBallsAgg.get(playerId) ?? 0) + (bowling.balls ?? 0));

        const prev = bestFiguresAgg.get(playerId);
        const current = {
          wickets: bowling.wickets ?? 0,
          runs: bowling.runs ?? 0,
        };

        if (!prev) {
          bestFiguresAgg.set(playerId, current);
          continue;
        }

        if (current.wickets > prev.wickets) {
          bestFiguresAgg.set(playerId, current);
          continue;
        }

        if (current.wickets === prev.wickets && current.runs < prev.runs) {
          bestFiguresAgg.set(playerId, current);
        }
      }
    }
  }

  const makeEntry = (playerId: string, value: number): LeaderboardEntry => {
    const meta = playerMap.get(playerId);
    return {
      playerId,
      playerName: meta?.playerName ?? playerId,
      teamId: meta?.teamId ?? "",
      teamName: meta?.teamName ?? "",
      value,
    };
  };

  const mostRuns = topN(
    [...runsAgg.entries()]
      .map(([playerId, value]) => makeEntry(playerId, value))
      .sort((a, b) => b.value - a.value),
  );

  const mostWickets = topN(
    [...wicketsAgg.entries()]
      .map(([playerId, value]) => makeEntry(playerId, value))
      .sort((a, b) => b.value - a.value),
  );

  const mostFours = topN(
    [...foursAgg.entries()]
      .map(([playerId, value]) => makeEntry(playerId, value))
      .sort((a, b) => b.value - a.value),
  );

  const mostSixes = topN(
    [...sixesAgg.entries()]
      .map(([playerId, value]) => makeEntry(playerId, value))
      .sort((a, b) => b.value - a.value),
  );

  const bestEconomy = topN(
    [...bowlerBallsAgg.entries()]
      .filter(([, balls]) => balls >= ballsPerOverDefault)
      .map(([playerId, balls]) => {
        const runs = bowlerRunsAgg.get(playerId) ?? 0;
        const economy = Number(((runs / balls) * ballsPerOverDefault).toFixed(2));
        const entry = makeEntry(playerId, economy);
        entry.meta = {
          runs,
          overs: Number((balls / ballsPerOverDefault).toFixed(1)),
        };
        return entry;
      })
      .sort((a, b) => a.value - b.value),
  );

  const bestFigures = topN(
    [...bestFiguresAgg.entries()]
      .map(([playerId, figures]) => {
        const entry = makeEntry(playerId, figures.wickets);
        entry.meta = { runs: figures.runs };
        return entry;
      })
      .sort((a, b) => {
        if (b.value !== a.value) return b.value - a.value;
        return Number(a.meta?.runs ?? 0) - Number(b.meta?.runs ?? 0);
      }),
  );

  const highestIndividualScore = topN(
    highestScore.sort((a, b) => b.value - a.value),
  );

  const battingAverage = topN(
    [...runsAgg.entries()]
      .map(([playerId, runs]) => {
        const outs = dismissalsAgg.get(playerId) ?? 0;
        const average = outs > 0 ? runs / outs : runs;
        const entry = makeEntry(playerId, Number(average.toFixed(2)));
        entry.meta = { runs, outs };
        return entry;
      })
      .sort((a, b) => b.value - a.value),
  );

  const strikeRate = topN(
    [...runsAgg.entries()]
      .filter(([playerId]) => (ballsAgg.get(playerId) ?? 0) > 0)
      .map(([playerId, runs]) => {
        const balls = ballsAgg.get(playerId) ?? 0;
        const sr = Number(((runs / balls) * 100).toFixed(2));
        const entry = makeEntry(playerId, sr);
        entry.meta = { runs, balls };
        return entry;
      })
      .sort((a, b) => b.value - a.value),
  );

  return {
    mostRuns,
    mostWickets,
    mostFours,
    mostSixes,
    bestEconomy,
    bestFigures,
    highestIndividualScore,
    battingAverage,
    strikeRate,
  };
}

export function splitMatchesByStatus(matches: MatchLike[]) {
  return {
    live: matches.filter((match) => match.status === "LIVE"),
    upcoming: matches.filter((match) => match.status === "UPCOMING"),
    completed: matches.filter((match) => match.status === "COMPLETED"),
  };
}
