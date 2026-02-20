"use client";

import Link from "next/link";
import { useEffect, useMemo } from "react";
import { useParams, useSearchParams } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, RefreshCw } from "lucide-react";
import toast from "react-hot-toast";
import { useMatchBundle, useMatchDeliveries } from "@/hooks/useData";
import {
  computeMatchPlayerStats,
  computeRequiredRunRate,
  computeRunRate,
  formatOversFromBalls,
  groupBallBubblesByOver,
  playerName,
  teamName,
} from "@/src/lib/cricket";
import { queryKeys } from "@/src/lib/query-keys";
import { joinMatch, onMatchUpdated } from "@/src/lib/socket";
import type { Match, Team } from "@/src/lib/types";

function describeLastBall(match: Match | undefined): string {
  const last = match?.currentState?.lastBall;
  if (!last) return "No ball logged yet";

  const parts: string[] = [];
  parts.push(`Runs ${last.total}`);
  if (last.extras?.type && last.extras.type !== "NONE") {
    parts.push(last.extras.type);
  }
  if (last.wicket?.kind) {
    parts.push(`Wicket ${last.wicket.kind}`);
  }
  if (!last.legal) {
    parts.push("Not legal ball");
  }
  return parts.join(" | ");
}

function renderResultLine(match: Match | undefined, teams: Team[]): string {
  const result = match?.result;
  if (!result) return "Result pending";
  if (result.wonBy === "TIE") return "Match tied";
  const winner = result.winnerTeamId ? teamName(teams, result.winnerTeamId) : "Winner";
  return `${winner} won by ${result.margin} ${result.wonBy === "RUNS" ? "runs" : "wickets"}`;
}

export default function MatchViewerPage() {
  const params = useParams<{ mid: string }>();
  const searchParams = useSearchParams();
  const queryClient = useQueryClient();
  const matchId = params.mid;
  const tournamentId = searchParams.get("tournamentId") || undefined;

  const { data: bundle, isLoading, isError, error } = useMatchBundle(matchId, tournamentId);

  const currentInningsNo = bundle?.match.currentState?.inningsNo || 1;
  const { data: deliveries = [] } = useMatchDeliveries(matchId, currentInningsNo, false);
  const { data: innings1Balls = [] } = useMatchDeliveries(matchId, 1, false);
  const { data: innings2Balls = [] } = useMatchDeliveries(matchId, 2, false);

  useEffect(() => {
    if (isError) {
      toast.error(error instanceof Error ? error.message : "Failed to load match");
    }
  }, [isError, error]);

  useEffect(() => {
    if (!matchId) return;

    joinMatch(matchId);
    const unsubscribe = onMatchUpdated((updatedMatch) => {
      if (String(updatedMatch._id) !== String(matchId)) return;
      queryClient.invalidateQueries({ queryKey: queryKeys.matchBundle(matchId, tournamentId) });
      queryClient.invalidateQueries({ queryKey: queryKeys.matchById(matchId) });
      queryClient.invalidateQueries({ queryKey: ["match-deliveries", matchId] });
      if (bundle?.tournamentId) {
        queryClient.invalidateQueries({ queryKey: queryKeys.tournamentDashboard(bundle.tournamentId) });
      }
    });

    return unsubscribe;
  }, [matchId, tournamentId, queryClient, bundle?.tournamentId]);

  const match = bundle?.match;
  const teams = bundle?.dashboard.teams || [];

  const allBallDeliveries = useMemo(
    () => [...innings1Balls, ...innings2Balls].filter((record) => record.kind === "BALL"),
    [innings1Balls, innings2Balls],
  );
  const matchFigures = useMemo(
    () => computeMatchPlayerStats(allBallDeliveries, match?.ballsPerOver || 6),
    [allBallDeliveries, match?.ballsPerOver],
  );
  const innings1 = useMemo(
    () => match?.inningsSummaries?.find((summary) => Number(summary.inningsNo) === 1),
    [match?.inningsSummaries],
  );

  const runs = match?.currentState?.runs || 0;
  const wickets = match?.currentState?.wickets || 0;
  const balls = match?.currentState?.balls || 0;
  const ballsPerOver = match?.currentState?.ballsPerOver || match?.ballsPerOver || 6;
  const oversText = formatOversFromBalls(balls, ballsPerOver);

  const target = match?.currentState?.target ?? null;
  const ballsLimit = (match?.overs || 0) * ballsPerOver;
  const ballsLeft = match?.currentState?.ballsRemaining ?? Math.max(ballsLimit - balls, 0);
  const runsNeeded = match?.currentState?.runsNeeded ?? (target != null ? Math.max(target - runs, 0) : 0);
  const rr = match?.currentState?.currentRR ?? computeRunRate(runs, balls, ballsPerOver);
  const requiredRr =
    match?.currentState?.requiredRR ??
    (target != null ? computeRequiredRunRate(runsNeeded, ballsLeft, ballsPerOver) : null);
  const overBubbles = useMemo(
    () => groupBallBubblesByOver(deliveries.filter((record) => record.kind === "BALL"), ballsPerOver),
    [deliveries, ballsPerOver],
  );

  async function refreshPage() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: queryKeys.matchBundle(matchId, tournamentId) }),
      queryClient.invalidateQueries({ queryKey: queryKeys.matchById(matchId) }),
      queryClient.invalidateQueries({ queryKey: ["match-deliveries", matchId] }),
    ]);
  }

  return (
    <main className="app-shell">
      <section className="glass-card">
        <div className="flex flex-wrap items-center gap-2">
          <Link href={bundle?.tournamentId ? `/tournaments/${bundle.tournamentId}` : "/"} className="btn btn-secondary">
            <ArrowLeft className="h-4 w-4" />
            Back
          </Link>
          <button className="btn btn-secondary" onClick={refreshPage}>
            <RefreshCw className="h-4 w-4" />
            Refresh
          </button>
        </div>

        {isLoading ? <p className="mt-4">Loading match...</p> : null}

        {match ? (
          <div className="mt-4">
            <h1 className="text-2xl font-semibold">
              {teamName(teams, match.teamAId)} vs {teamName(teams, match.teamBId)}
            </h1>
            <p className="subtle mt-1">Status: {match.status}</p>
          </div>
        ) : null}
      </section>

      {match?.status === "COMPLETED" ? (
        <section className="mt-4 glass-card">
          <h2 className="section-title">Match Ended</h2>
          <p className="mt-1 text-lg font-semibold">{renderResultLine(match, teams)}</p>
          <p className="subtle mt-1">{match.result?.resultText || ""}</p>
          <div className="mt-3 grid gap-2 md:grid-cols-2">
            {(match.inningsSummaries || []).map((summary) => (
              <div key={`${summary.inningsNo}`} className="leader-row">
                <span className="font-medium">
                  Innings {summary.inningsNo}: {teamName(teams, summary.battingTeamId)}
                </span>
                <span className="subtle">
                  {summary.runs}/{summary.wickets} ({formatOversFromBalls(summary.balls, summary.ballsPerOver)})
                </span>
              </div>
            ))}
          </div>
          {bundle?.tournamentId ? (
            <div className="mt-3">
              <Link href={`/tournaments/${bundle.tournamentId}`} className="btn btn-secondary">
                Back to Tournament Dashboard
              </Link>
            </div>
          ) : null}
        </section>
      ) : null}

      {match?.currentState ? (
        <>
          <section className="mt-4 glass-card">
            <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
              <div>
                <h2 className="text-5xl font-semibold tracking-tight">
                  {runs}/{wickets}
                </h2>
                <p className="subtle mt-1">Overs {oversText}</p>
                <p className="subtle mt-1">
                  Batting: {teamName(teams, match.currentState.battingTeamId)} | Bowling:{" "}
                  {teamName(teams, match.currentState.bowlingTeamId)}
                </p>
              </div>
              <div className="space-y-1 text-right">
                <p className="subtle">RR {rr.toFixed(2)}</p>
                {target != null ? (
                  <p className="subtle">
                    Target {target} | Need {runsNeeded} from {ballsLeft} balls
                    {requiredRr != null ? ` | RRR ${requiredRr.toFixed(2)}` : ""}
                  </p>
                ) : innings1 ? (
                  <p className="subtle">
                    Innings 1: {innings1.runs}/{innings1.wickets} (
                    {formatOversFromBalls(innings1.balls, innings1.ballsPerOver)})
                  </p>
                ) : null}
              </div>
            </div>
          </section>

          <section className="mt-4 grid gap-3 lg:grid-cols-3">
            <article className="glass-card">
              <p className="subtle">Striker</p>
              <p className="mt-2 text-lg font-semibold">{playerName(teams, match.currentState.strikerId)}</p>
              <p className="subtle">
                {match.currentState.strikerStats
                  ? `${match.currentState.strikerStats.runs} (${match.currentState.strikerStats.balls}) | 4s ${match.currentState.strikerStats.fours} | 6s ${match.currentState.strikerStats.sixes}`
                  : "-"}
              </p>
            </article>
            <article className="glass-card">
              <p className="subtle">Non-striker</p>
              <p className="mt-2 text-lg font-semibold">{playerName(teams, match.currentState.nonStrikerId)}</p>
              <p className="subtle">
                {match.currentState.nonStrikerStats
                  ? `${match.currentState.nonStrikerStats.runs} (${match.currentState.nonStrikerStats.balls}) | 4s ${match.currentState.nonStrikerStats.fours} | 6s ${match.currentState.nonStrikerStats.sixes}`
                  : "-"}
              </p>
            </article>
            <article className="glass-card">
              <p className="subtle">Bowler</p>
              <p className="mt-2 text-lg font-semibold">{playerName(teams, match.currentState.bowlerId)}</p>
              <p className="subtle">
                {match.currentState.bowlerStats
                  ? `${match.currentState.bowlerStats.overs}-${match.currentState.bowlerStats.runsConceded}-${match.currentState.bowlerStats.wickets} | Eco ${match.currentState.bowlerStats.economy.toFixed(2)}`
                  : "-"}
              </p>
            </article>
          </section>

          <section className="mt-4 glass-card">
            <p className="subtle">Last ball</p>
            <p className="mt-2 text-sm text-slate-700">{describeLastBall(match)}</p>
          </section>

          {match.status === "COMPLETED" ? (
            <section className="mt-4 grid gap-4 lg:grid-cols-2">
              <article className="glass-card">
                <h3 className="font-semibold">Top Batters (this match)</h3>
                <div className="mt-3 space-y-2">
                  {matchFigures.batters.slice(0, 8).map((row) => (
                    <div key={row.playerId} className="leader-row">
                      <span className="font-medium">{playerName(teams, row.playerId)}</span>
                      <span className="subtle">
                        {row.runs} ({row.balls}) | 4s {row.fours} | 6s {row.sixes}
                      </span>
                    </div>
                  ))}
                  {matchFigures.batters.length === 0 ? <p className="subtle">No batting stats available.</p> : null}
                </div>
              </article>

              <article className="glass-card">
                <h3 className="font-semibold">Top Bowlers (this match)</h3>
                <div className="mt-3 space-y-2">
                  {matchFigures.bowlers.slice(0, 8).map((row) => (
                    <div key={row.playerId} className="leader-row">
                      <span className="font-medium">{playerName(teams, row.playerId)}</span>
                      <span className="subtle">
                        {row.overs}-{row.runsConceded}-{row.wickets} | Eco {row.economy.toFixed(2)}
                      </span>
                    </div>
                  ))}
                  {matchFigures.bowlers.length === 0 ? <p className="subtle">No bowling stats available.</p> : null}
                </div>
              </article>
            </section>
          ) : null}

          <section className="mt-4 glass-card">
            <h3 className="font-semibold">Over Feed</h3>
            <div className="mt-3 max-h-80 space-y-3 overflow-auto pr-1">
              {overBubbles.map((over, index) => (
                <div key={`over-${index}`} className="rounded-xl border border-slate-200 p-3">
                  <p className="subtle">Over {index + 1}</p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {over.map((ball) => (
                      <span
                        key={ball.deliveryId}
                        title={ball.detail}
                        className={`inline-flex h-10 w-10 items-center justify-center rounded-full text-xs font-semibold ${
                          ball.kind === "wicket"
                            ? "bg-rose-100 text-rose-700"
                            : ball.kind === "wide"
                              ? "bg-amber-100 text-amber-700"
                              : ball.kind === "noball"
                                ? "bg-sky-100 text-sky-700"
                                : ball.kind === "bye" || ball.kind === "legbye"
                                  ? "bg-slate-200 text-slate-700"
                                  : "bg-brand-100 text-brand-700"
                        }`}
                      >
                        {ball.label}
                      </span>
                    ))}
                  </div>
                </div>
              ))}
              {overBubbles.length === 0 ? <p className="subtle">No deliveries yet.</p> : null}
            </div>
          </section>
        </>
      ) : null}
    </main>
  );
}
