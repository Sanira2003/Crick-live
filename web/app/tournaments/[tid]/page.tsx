"use client";

import Link from "next/link";
import { useEffect, useMemo } from "react";
import { useParams } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { Activity, ArrowLeft, ChevronRight } from "lucide-react";
import toast from "react-hot-toast";
import { useTournamentDashboard } from "@/hooks/useData";
import { formatDateTime, teamName } from "@/src/lib/cricket";
import { queryKeys } from "@/src/lib/query-keys";
import { joinTournament, onTournamentUpdated } from "@/src/lib/socket";

export default function TournamentViewerPage() {
  const params = useParams<{ tid: string }>();
  const tournamentId = params.tid;
  const queryClient = useQueryClient();
  const {
    data: dashboard,
    isLoading,
    isError,
    error,
  } = useTournamentDashboard(tournamentId);

  useEffect(() => {
    if (isError) {
      toast.error(error instanceof Error ? error.message : "Failed to load dashboard");
    }
  }, [isError, error]);

  useEffect(() => {
    if (!tournamentId) return;

    joinTournament(tournamentId);
    const unsubscribe = onTournamentUpdated((payload) => {
      if (String(payload.tournamentId) !== String(tournamentId)) return;
      queryClient.invalidateQueries({ queryKey: queryKeys.tournamentDashboard(tournamentId) });
      queryClient.invalidateQueries({ queryKey: queryKeys.tournaments });
    });

    return unsubscribe;
  }, [tournamentId, queryClient]);

  const completedMatches = useMemo(() => {
    if (!dashboard) return [];
    return dashboard.matches.filter((match) => match.status === "COMPLETED");
  }, [dashboard]);

  const liveMatch = dashboard?.liveMatch || null;

  return (
    <main className="app-shell">
      <section className="glass-card">
        <div className="flex flex-wrap items-center gap-2">
          <Link href="/" className="btn btn-secondary">
            <ArrowLeft className="h-4 w-4" />
            Home
          </Link>
          <Link href="/scorer" className="btn btn-secondary">
            Open Scorer
          </Link>
        </div>

        {isLoading ? (
          <p className="mt-4">Loading tournament...</p>
        ) : dashboard ? (
          <div className="mt-4 flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
            <div className="flex min-w-0 items-center gap-3">
              {dashboard.tournament.logoUrl ? (
                <img
                  src={dashboard.tournament.logoUrl}
                  alt={dashboard.tournament.name}
                  className="h-14 w-14 rounded-2xl object-cover ring-1 ring-slate-200"
                />
              ) : (
                <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-brand-100 text-brand-700 ring-1 ring-slate-200">
                  {dashboard.tournament.name.slice(0, 1).toUpperCase()}
                </div>
              )}
              <div className="min-w-0">
                <h1 className="truncate text-3xl font-semibold">{dashboard.tournament.name}</h1>
                <p className="subtle">{dashboard.teams.length} teams, {dashboard.matches.length} matches</p>
              </div>
            </div>

            {liveMatch ? (
              <Link href={`/matches/${liveMatch._id}?tournamentId=${tournamentId}`} className="btn btn-accent">
                <Activity className="h-4 w-4" />
                Watch Live Match
              </Link>
            ) : (
              <span className="badge bg-amber-100 text-amber-700">No live match</span>
            )}
          </div>
        ) : null}
      </section>

      {liveMatch ? (
        <section className="mt-4">
          <h2 className="section-title mb-3">Live Match</h2>
          <Link
            href={`/matches/${liveMatch._id}?tournamentId=${tournamentId}`}
            className="glass-card block transition hover:-translate-y-0.5"
          >
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="badge badge-live">LIVE</p>
                <h3 className="mt-2 text-xl font-semibold">
                  {teamName(dashboard?.teams || [], liveMatch.teamAId)} vs {teamName(dashboard?.teams || [], liveMatch.teamBId)}
                </h3>
                {liveMatch.currentState ? (
                  <p className="subtle mt-1">
                    {liveMatch.currentState.runs}/{liveMatch.currentState.wickets} ({Math.floor(liveMatch.currentState.balls / liveMatch.currentState.ballsPerOver)}.{liveMatch.currentState.balls % liveMatch.currentState.ballsPerOver})
                  </p>
                ) : null}
              </div>
              <ChevronRight className="h-5 w-5 text-slate-400" />
            </div>
          </Link>
        </section>
      ) : null}

      <section className="mt-6 glass-card overflow-x-auto">
        <h2 className="section-title">Standings</h2>
        <table className="mt-3 min-w-full text-sm">
          <thead>
            <tr className="text-left text-slate-500">
              <th className="py-2">Team</th>
              <th className="py-2">P</th>
              <th className="py-2">W</th>
              <th className="py-2">L</th>
              <th className="py-2">T</th>
              <th className="py-2">Pts</th>
              <th className="py-2">NRR</th>
            </tr>
          </thead>
          <tbody>
            {(dashboard?.standings || []).map((row) => (
              <tr key={row.teamId} className="border-t border-slate-200">
                <td className="py-2 font-medium">{row.teamName}</td>
                <td className="py-2">{row.played}</td>
                <td className="py-2">{row.won}</td>
                <td className="py-2">{row.lost}</td>
                <td className="py-2">{row.tie}</td>
                <td className="py-2 font-semibold text-brand-700">{row.points}</td>
                <td className="py-2">{row.netRunRate.toFixed(3)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="mt-6 grid gap-3 md:grid-cols-2 lg:grid-cols-5">
        <article className="stat-tile">
          <div>
            <p className="subtle">Most Runs</p>
            <p className="mt-1 text-lg font-semibold">{dashboard?.topBatters[0]?.playerName || "-"}</p>
            <p className="subtle">{dashboard?.topBatters[0]?.runs ?? 0}</p>
          </div>
        </article>
        <article className="stat-tile">
          <div>
            <p className="subtle">Most Wickets</p>
            <p className="mt-1 text-lg font-semibold">{dashboard?.topBowlers[0]?.playerName || "-"}</p>
            <p className="subtle">{dashboard?.topBowlers[0]?.wickets ?? 0}</p>
          </div>
        </article>
        <article className="stat-tile">
          <div>
            <p className="subtle">Most 4s</p>
            <p className="mt-1 text-lg font-semibold">{dashboard?.topBatters.slice().sort((a, b) => b.fours - a.fours)[0]?.playerName || "-"}</p>
            <p className="subtle">{dashboard?.topBatters.slice().sort((a, b) => b.fours - a.fours)[0]?.fours ?? 0}</p>
          </div>
        </article>
        <article className="stat-tile">
          <div>
            <p className="subtle">Most 6s</p>
            <p className="mt-1 text-lg font-semibold">{dashboard?.topBatters.slice().sort((a, b) => b.sixes - a.sixes)[0]?.playerName || "-"}</p>
            <p className="subtle">{dashboard?.topBatters.slice().sort((a, b) => b.sixes - a.sixes)[0]?.sixes ?? 0}</p>
          </div>
        </article>
        <article className="stat-tile">
          <div>
            <p className="subtle">Best Economy</p>
            <p className="mt-1 text-lg font-semibold">
              {dashboard?.topBowlers
                .filter((row) => row.oversBowled > 0)
                .slice()
                .sort((a, b) => a.economy - b.economy)[0]?.playerName || "-"}
            </p>
            <p className="subtle">
              {dashboard?.topBowlers
                .filter((row) => row.oversBowled > 0)
                .slice()
                .sort((a, b) => a.economy - b.economy)[0]?.economy?.toFixed(2) || "0.00"}
            </p>
          </div>
        </article>
      </section>

      <section className="mt-6 space-y-3">
        <h2 className="section-title">Completed Matches</h2>
        {completedMatches.map((match) => (
          <Link
            key={String(match._id)}
            href={`/matches/${match._id}?tournamentId=${tournamentId}`}
            className="glass-card block transition hover:-translate-y-0.5"
          >
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="subtle">{formatDateTime(match.createdAt)}</p>
                <h3 className="mt-1 text-lg font-semibold">
                  {teamName(dashboard?.teams || [], match.teamAId)} vs {teamName(dashboard?.teams || [], match.teamBId)}
                </h3>
                {match.result ? (
                  <p className="subtle mt-1">
                    {match.result.wonBy === "TIE"
                      ? "Match tied"
                      : `${teamName(dashboard?.teams || [], match.result.winnerTeamId)} won by ${match.result.margin} ${match.result.wonBy === "RUNS" ? "runs" : "wickets"}`}
                  </p>
                ) : (
                  <p className="subtle mt-1">Result pending</p>
                )}
              </div>
              <ChevronRight className="h-5 w-5 text-slate-400" />
            </div>
          </Link>
        ))}
        {!isLoading && completedMatches.length === 0 ? (
          <div className="glass-card text-slate-600">No completed matches yet.</div>
        ) : null}
      </section>
    </main>
  );
}
