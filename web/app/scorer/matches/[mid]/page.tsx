"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, RotateCcw, Save, Undo2 } from "lucide-react";
import toast from "react-hot-toast";
import { useRequireScorerAuth } from "@/hooks/useAdminAuth";
import { useMatchBundle, useMatchDeliveries } from "@/hooks/useData";
import { postBall, setBatter, setBowler, startInnings2, startSuperOver, undoBall } from "@/src/lib/api";
import {
  computeMatchPlayerStats,
  computeRequiredRunRate,
  computeRunRate,
  formatOversFromBalls,
  groupBallBubblesByOver,
  playerName,
  teamById,
  teamName,
} from "@/src/lib/cricket";
import { queryKeys } from "@/src/lib/query-keys";
import { joinMatch, onMatchUpdated } from "@/src/lib/socket";
import type { Match, Team } from "@/src/lib/types";

const RUN_BUTTONS = [0, 1, 2, 3, 4, 6];
const WIDE_BUTTONS = [0, 1, 2, 3, 4];
const NOBALL_BUTTONS = [0, 1, 2, 3, 4, 6];
const BYE_BUTTONS = [1, 2, 3, 4];

type WicketKind = "BOWLED" | "CAUGHT" | "STUMPED" | "RUNOUT";

function renderResultLine(match: Match | undefined, teams: Team[]): string {
  const result = match?.result;
  if (!result) return "Result pending";
  if (result.wonBy === "TIE") return "Match tied";
  const winner = result.winnerTeamId ? teamName(teams, result.winnerTeamId) : "Winner";
  const line = `${winner} won by ${result.margin} ${result.wonBy === "RUNS" ? "runs" : "wickets"}`;
  return result.decidedBySuperOver ? `${line} (Super Over)` : line;
}

export default function ScorerMatchPage() {
  const params = useParams<{ mid: string }>();
  const searchParams = useSearchParams();
  const router = useRouter();
  const matchId = params.mid;
  const preferredTournamentId = searchParams.get("tournamentId") || undefined;

  const ready = useRequireScorerAuth();
  const queryClient = useQueryClient();

  const { data: bundle, isLoading, isError, error } = useMatchBundle(matchId, preferredTournamentId);

  const currentInningsNo = bundle?.match.currentState?.inningsNo || 1;
  const { data: deliveries = [] } = useMatchDeliveries(matchId, currentInningsNo, true);
  const { data: innings1Balls = [] } = useMatchDeliveries(matchId, 1, false);
  const { data: innings2Balls = [] } = useMatchDeliveries(matchId, 2, false);

  const [runoutOutBatterId, setRunoutOutBatterId] = useState("");
  const [runoutNewEnd, setRunoutNewEnd] = useState<"STRIKER_END" | "NON_STRIKER_END">("STRIKER_END");
  const [runoutWithNextBall, setRunoutWithNextBall] = useState(false);
  const [nextBatterId, setNextBatterId] = useState("");
  const [nextBowlerId, setNextBowlerId] = useState("");
  const [innings2Start, setInnings2Start] = useState({
    strikerId: "",
    nonStrikerId: "",
    bowlerId: "",
  });
  const [superOverStart, setSuperOverStart] = useState({
    strikerId: "",
    nonStrikerId: "",
    bowlerId: "",
  });
  const completedToastShownFor = useRef<string>("");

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

      queryClient.invalidateQueries({ queryKey: queryKeys.matchBundle(matchId, preferredTournamentId) });
      queryClient.invalidateQueries({ queryKey: queryKeys.matchById(matchId) });
      queryClient.invalidateQueries({ queryKey: ["match-deliveries", matchId] });

      const tid = bundle?.tournamentId || String(updatedMatch.tournamentId || "");
      if (tid) {
        queryClient.invalidateQueries({ queryKey: queryKeys.tournamentDashboard(tid) });
      }
    });

    return unsubscribe;
  }, [matchId, preferredTournamentId, queryClient, bundle?.tournamentId]);

  const match = bundle?.match;
  const teams = useMemo(() => bundle?.dashboard.teams || [], [bundle?.dashboard.teams]);
  const currentState = match?.currentState;

  useEffect(() => {
    if (!match || match.status !== "COMPLETED") return;
    if (completedToastShownFor.current === String(match._id)) return;
    completedToastShownFor.current = String(match._id);

    const tid = bundle?.tournamentId || String(match.tournamentId || "");
    const winnerLine = renderResultLine(match, teams);

    toast.custom(
      (t) => (
        <div className="w-[min(92vw,420px)] rounded-xl border border-slate-200 bg-white p-4 shadow-xl">
          <p className="text-sm font-semibold text-slate-900">Match completed</p>
          <p className="mt-1 text-sm text-slate-700">{winnerLine}</p>
          <div className="mt-3 flex flex-wrap justify-end gap-2">
            <button
              className="btn btn-secondary"
              onClick={() => {
                toast.dismiss(t.id);
                if (tid) router.push(`/scorer/tournaments/${tid}`);
              }}
            >
              Go to tournament dashboard
            </button>
            <button
              className="btn btn-primary"
              onClick={() => {
                toast.dismiss(t.id);
                router.push(`/matches/${matchId}${tid ? `?tournamentId=${tid}` : ""}`);
              }}
            >
              View match summary
            </button>
          </div>
        </div>
      ),
      { duration: 12000 },
    );
  }, [bundle?.tournamentId, match, matchId, router, teams]);

  const allBallDeliveries = useMemo(
    () => [...innings1Balls, ...innings2Balls].filter((record) => record.kind === "BALL"),
    [innings1Balls, innings2Balls],
  );
  const matchFigures = useMemo(
    () => computeMatchPlayerStats(allBallDeliveries, match?.ballsPerOver || 6),
    [allBallDeliveries, match?.ballsPerOver],
  );
  const currentInningsBallDeliveries = useMemo(
    () => deliveries.filter((record) => record.kind === "BALL"),
    [deliveries],
  );
  const currentInningsFigures = useMemo(
    () =>
      computeMatchPlayerStats(
        currentInningsBallDeliveries,
        currentState?.ballsPerOver || match?.ballsPerOver || 6,
      ),
    [currentInningsBallDeliveries, currentState?.ballsPerOver, match?.ballsPerOver],
  );

  const phase = currentState?.phase || "BOYS";
  const battingPhasePlayers = useMemo(() => {
    if (!match?.innings) return [] as string[];
    if (phase === "GIRLS" && match.girlsOverEnabled) {
      return (match.innings.battingFemalePlayerIds || []).map((id) => String(id));
    }
    return (match.innings.battingMalePlayerIds || match.innings.battingPlayerIds || []).map((id) =>
      String(id),
    );
  }, [match?.innings, match?.girlsOverEnabled, phase]);

  const bowlingPhasePlayers = useMemo(() => {
    if (!match?.innings) return [] as string[];
    if (phase === "GIRLS" && match.girlsOverEnabled) {
      return (match.innings.bowlingFemalePlayerIds || []).map((id) => String(id));
    }
    return (match.innings.bowlingMalePlayerIds || match.innings.bowlingPlayerIds || []).map((id) =>
      String(id),
    );
  }, [match?.innings, match?.girlsOverEnabled, phase]);

  const outBatterSet = useMemo(
    () => new Set((currentState?.outBatterIds || []).map((id) => String(id))),
    [currentState?.outBatterIds],
  );
  const dismissedFromDeliveries = useMemo(
    () =>
      new Set(
        currentInningsBallDeliveries
          .map((record) => (record.wicket?.outBatterId ? String(record.wicket.outBatterId) : ""))
          .filter(Boolean),
      ),
    [currentInningsBallDeliveries],
  );

  const battedInCurrentInnings = useMemo(() => {
    const set = new Set<string>();
    const starts = match?.innings?.starts?.[currentState?.inningsNo || 1];
    if (starts?.strikerId) set.add(String(starts.strikerId));
    if (starts?.nonStrikerId) set.add(String(starts.nonStrikerId));

    for (const record of deliveries) {
      if (record.kind === "BALL") {
        if (record.strikerId) set.add(String(record.strikerId));
        if (record.nonStrikerId) set.add(String(record.nonStrikerId));
      }
      if (record.kind === "SET_BATTER" && record.batterId) {
        set.add(String(record.batterId));
      }
    }

    return set;
  }, [deliveries, match?.innings?.starts, currentState?.inningsNo]);

  const availableBatters = useMemo(() => {
    if (!currentState) return [] as string[];

    return battingPhasePlayers.filter((playerId) => {
      if (playerId === String(currentState.strikerId || "")) return false;
      if (playerId === String(currentState.nonStrikerId || "")) return false;
      if (playerId === String(currentState.awaiting?.outBatterId || "")) return false;
      if (outBatterSet.has(playerId)) return false;
      if (dismissedFromDeliveries.has(playerId)) return false;
      if (battedInCurrentInnings.has(playerId)) return false;
      return true;
    });
  }, [
    battingPhasePlayers,
    currentState,
    outBatterSet,
    dismissedFromDeliveries,
    battedInCurrentInnings,
  ]);

  const disallowedBowlerId = String(
    currentState?.lastOverBowlerId || currentState?.bowlerId || "",
  );
  const selectableBowlers = useMemo(
    () => bowlingPhasePlayers.filter((playerId) => playerId !== disallowedBowlerId),
    [bowlingPhasePlayers, disallowedBowlerId],
  );
  const runoutOutBatterOptions = useMemo(() => {
    const options: Array<{
      playerId: string;
      outRole: "STRIKER" | "NON_STRIKER";
      label: string;
    }> = [];
    const used = new Set<string>();

    const strikerId = currentState?.strikerId ? String(currentState.strikerId) : "";
    const nonStrikerId = currentState?.nonStrikerId ? String(currentState.nonStrikerId) : "";

    if (strikerId && !used.has(strikerId)) {
      options.push({
        playerId: strikerId,
        outRole: "STRIKER",
        label: `${playerName(teams, strikerId)} (Striker)`,
      });
      used.add(strikerId);
    }

    if (nonStrikerId && !used.has(nonStrikerId)) {
      options.push({
        playerId: nonStrikerId,
        outRole: "NON_STRIKER",
        label: `${playerName(teams, nonStrikerId)} (Non-striker)`,
      });
      used.add(nonStrikerId);
    }

    return options;
  }, [currentState?.strikerId, currentState?.nonStrikerId, teams]);

  useEffect(() => {
    if (!currentState?.awaiting) {
      setNextBatterId("");
      return;
    }
    if (!nextBatterId && availableBatters[0]) {
      setNextBatterId(availableBatters[0]);
    }
  }, [currentState?.awaiting, availableBatters, nextBatterId]);

  useEffect(() => {
    if (!currentState?.awaitingBowler) {
      setNextBowlerId("");
      return;
    }

    const next = selectableBowlers[0];
    if (next) {
      setNextBowlerId(next);
    }
  }, [currentState?.awaitingBowler, selectableBowlers]);

  useEffect(() => {
    if (runoutOutBatterOptions.length === 0) {
      if (runoutOutBatterId) {
        setRunoutOutBatterId("");
      }
      return;
    }
    if (!runoutOutBatterOptions.some((option) => option.playerId === runoutOutBatterId)) {
      setRunoutOutBatterId(runoutOutBatterOptions[0].playerId);
    }
  }, [runoutOutBatterOptions, runoutOutBatterId]);

  useEffect(() => {
    if (!match || match.status !== "INNINGS_BREAK" || !match.innings) return;

    const useGirls = !!match.girlsOverEnabled;
    const battingIds = (
      useGirls
        ? match.innings.bowlingFemalePlayerIds || []
        : match.innings.bowlingMalePlayerIds || match.innings.bowlingPlayerIds || []
    ).map((id) => String(id));
    const bowlingIds = (
      useGirls
        ? match.innings.battingFemalePlayerIds || []
        : match.innings.battingMalePlayerIds || match.innings.battingPlayerIds || []
    ).map((id) => String(id));

    setInnings2Start({
      strikerId: battingIds[0] || "",
      nonStrikerId: battingIds[1] || "",
      bowlerId: bowlingIds[0] || "",
    });
  }, [match]);

  async function refreshAll() {
    const jobs = [
      queryClient.invalidateQueries({ queryKey: queryKeys.matchBundle(matchId, preferredTournamentId) }),
      queryClient.invalidateQueries({ queryKey: queryKeys.matchById(matchId) }),
      queryClient.invalidateQueries({ queryKey: ["match-deliveries", matchId] }),
    ];

    if (bundle?.tournamentId) {
      jobs.push(
        queryClient.invalidateQueries({
          queryKey: queryKeys.tournamentDashboard(bundle.tournamentId),
        }),
      );
    }

    await Promise.all(jobs);
  }

  async function runAction(
    label: string,
    action: () => Promise<unknown>,
    successMessage = "Saved",
    options?: { onSuccess?: () => void },
  ) {
    const loading = toast.loading(label);
    try {
      await action();
      toast.success(successMessage);
      await refreshAll();
      if (options?.onSuccess) {
        options.onSuccess();
      }
    } catch (requestError) {
      toast.error(requestError instanceof Error ? requestError.message : "Action failed");
    } finally {
      toast.dismiss(loading);
    }
  }

  function optionalRunoutWicket(runsOffBat: number): {
    ok: boolean;
    wicket:
      | null
      | {
          kind: "RUNOUT";
          outBatterId: string;
          outRole: "STRIKER" | "NON_STRIKER";
          newBatterEnd: "STRIKER_END" | "NON_STRIKER_END";
        };
  } {
    return buildRunoutWicket(runsOffBat, true);
  }

  function buildRunoutWicket(
    runsOffBat: number,
    requireToggle: boolean,
  ): {
    ok: boolean;
    wicket:
      | null
      | {
          kind: "RUNOUT";
          outBatterId: string;
          outRole: "STRIKER" | "NON_STRIKER";
          newBatterEnd: "STRIKER_END" | "NON_STRIKER_END";
        };
  } {
    if (requireToggle && !runoutWithNextBall) {
      return { ok: true, wicket: null };
    }
    if (!currentState) {
      toast.error("Match state is missing");
      return { ok: false, wicket: null };
    }
    if (runsOffBat === 4 || runsOffBat === 6) {
      toast.error("Runout cannot be combined with boundary runs (4/6 off bat)");
      return { ok: false, wicket: null };
    }
    if (!runoutOutBatterId) {
      toast.error("Select out batter for runout");
      return { ok: false, wicket: null };
    }
    const outSelection = runoutOutBatterOptions.find(
      (option) => option.playerId === runoutOutBatterId,
    );
    if (!outSelection) {
      toast.error("Selected out batter is not active on field");
      return { ok: false, wicket: null };
    }

    return {
      ok: true,
      wicket: {
        kind: "RUNOUT",
        outBatterId: runoutOutBatterId,
        outRole: outSelection.outRole,
        newBatterEnd: runoutNewEnd,
      },
    };
  }

  function guardCanBall(): boolean {
    if (!match) {
      toast.error("Match not loaded");
      return false;
    }
    if (match.status !== "LIVE") {
      toast.error("Match is not LIVE");
      return false;
    }
    if (!currentState) {
      toast.error("Match state is missing");
      return false;
    }
    if (currentState.awaiting) {
      toast.error("Set new batter before scoring next ball");
      return false;
    }
    if (currentState.awaitingBowler) {
      toast.error("Set bowler before scoring next ball");
      return false;
    }
    return true;
  }

  function scoreRuns(runsOffBat: number) {
    if (!guardCanBall()) return;
    const runout = optionalRunoutWicket(runsOffBat);
    if (!runout.ok) return;
    runAction(
      runout.wicket ? "Scoring runout ball..." : "Scoring ball...",
      () =>
        postBall(matchId, {
          runsOffBat,
          extras: { type: "NONE", base: 0, runs: 0 },
          wicket: runout.wicket,
        }),
      runout.wicket
        ? `Runout + ${runsOffBat} run${runsOffBat === 1 ? "" : "s"} added`
        : `Added ${runsOffBat} run${runsOffBat === 1 ? "" : "s"}`,
      runout.wicket
        ? {
            onSuccess: () => setRunoutWithNextBall(false),
          }
        : undefined,
    );
  }

  function scoreWide(extraRuns: number) {
    if (!guardCanBall()) return;
    const runout = optionalRunoutWicket(0);
    if (!runout.ok) return;
    runAction(
      runout.wicket ? "Scoring runout wide..." : "Scoring wide...",
      () =>
        postBall(matchId, {
          runsOffBat: 0,
          extras: { type: "WIDE", base: 1, runs: extraRuns },
          wicket: runout.wicket,
        }),
      runout.wicket ? "Wide + runout added" : "Wide added",
      runout.wicket
        ? {
            onSuccess: () => setRunoutWithNextBall(false),
          }
        : undefined,
    );
  }

  function scoreNoBall(runsOffBat: number) {
    if (!guardCanBall()) return;
    const runout = optionalRunoutWicket(runsOffBat);
    if (!runout.ok) return;
    runAction(
      runout.wicket ? "Scoring runout no-ball..." : "Scoring no-ball...",
      () =>
        postBall(matchId, {
          runsOffBat,
          extras: { type: "NOBALL", base: 1, runs: 0 },
          wicket: runout.wicket,
        }),
      runout.wicket ? "No-ball + runout added" : "No-ball added",
      runout.wicket
        ? {
            onSuccess: () => setRunoutWithNextBall(false),
          }
        : undefined,
    );
  }

  function scoreBye(runs: number, type: "BYE" | "LEG_BYE") {
    if (!guardCanBall()) return;
    const runout = optionalRunoutWicket(0);
    if (!runout.ok) return;
    runAction(
      runout.wicket ? "Scoring extras + runout..." : "Scoring extras...",
      () =>
        postBall(matchId, {
          runsOffBat: 0,
          extras: { type, base: 0, runs },
          wicket: runout.wicket,
        }),
      runout.wicket
        ? `${type === "BYE" ? "Bye" : "Leg bye"} + runout added`
        : `${type === "BYE" ? "Bye" : "Leg bye"} added`,
      runout.wicket
        ? {
            onSuccess: () => setRunoutWithNextBall(false),
          }
        : undefined,
    );
  }

  function scoreWicket(kind: WicketKind) {
    if (!guardCanBall()) return;

    if (kind === "RUNOUT") {
      const runout = buildRunoutWicket(0, false);
      if (!runout.ok || !runout.wicket) return;

      runAction(
        "Scoring wicket...",
        () =>
          postBall(matchId, {
            runsOffBat: 0,
            extras: { type: "NONE", base: 0, runs: 0 },
            wicket: runout.wicket,
          }),
        `${kind} recorded`,
      );
      return;
    }

    runAction(
      "Scoring wicket...",
      () =>
        postBall(matchId, {
          runsOffBat: 0,
          extras: { type: "NONE", base: 0, runs: 0 },
          wicket: {
            kind,
          },
        }),
      `${kind} recorded`,
    );
  }

  function onUndo() {
    const reopened = match?.status === "COMPLETED";
    runAction(
      "Undoing last event...",
      () => undoBall(matchId),
      reopened ? "Undo applied — match reopened" : "Undo completed",
    );
  }

  function onSetBatter() {
    const awaiting = currentState?.awaiting;
    if (!awaiting) {
      toast.error("No batter selection pending");
      return;
    }
    if (!nextBatterId) {
      toast.error("Select next batter");
      return;
    }
    if (!availableBatters.includes(nextBatterId)) {
      toast.error("Selected batter is not eligible");
      return;
    }

    runAction(
      "Setting batter...",
      () =>
        setBatter(matchId, {
          end: awaiting.end,
          batterId: nextBatterId,
        }),
      "Batter set",
    );
  }

  function onSetBowler() {
    if (!currentState?.awaitingBowler) {
      toast.error("No bowler change pending");
      return;
    }
    if (!nextBowlerId) {
      toast.error("Select next bowler");
      return;
    }
    if (!selectableBowlers.includes(nextBowlerId)) {
      toast.error("Previous over bowler cannot bowl this over");
      return;
    }

    runAction(
      "Setting bowler...",
      () =>
        setBowler(matchId, {
          bowlerId: nextBowlerId,
        }),
      "Bowler set",
    );
  }

  function onStartInnings2() {
    if (!match || match.status !== "INNINGS_BREAK") {
      toast.error("Match is not in innings break");
      return;
    }
    if (!innings2Start.strikerId || !innings2Start.nonStrikerId || !innings2Start.bowlerId) {
      toast.error("Select striker, non-striker and bowler");
      return;
    }
    if (innings2Start.strikerId === innings2Start.nonStrikerId) {
      toast.error("Striker and non-striker must be different");
      return;
    }
    if (
      !innings2BattingOptions.includes(innings2Start.strikerId) ||
      !innings2BattingOptions.includes(innings2Start.nonStrikerId)
    ) {
      toast.error("Selected batters are not eligible for innings 2 opening phase");
      return;
    }
    if (!innings2BowlingOptions.includes(innings2Start.bowlerId)) {
      toast.error("Selected bowler is not eligible for innings 2 opening phase");
      return;
    }

    runAction(
      "Starting innings 2...",
      () =>
        startInnings2(matchId, {
          strikerId: innings2Start.strikerId,
          nonStrikerId: innings2Start.nonStrikerId,
          bowlerId: innings2Start.bowlerId,
        }),
      "Innings 2 started",
    );
  }

  function onStartSuperOver() {
    if (!match || match.status !== "INNINGS_BREAK") {
      toast.error("Match is not in innings break");
      return;
    }
    if (!currentState?.awaitingSuperOverStart) {
      toast.error("Super over is not pending");
      return;
    }
    if (
      !superOverStart.strikerId ||
      !superOverStart.nonStrikerId ||
      !superOverStart.bowlerId
    ) {
      toast.error("Select striker, non-striker and bowler");
      return;
    }
    if (superOverStart.strikerId === superOverStart.nonStrikerId) {
      toast.error("Striker and non-striker must be different");
      return;
    }
    if (
      !superOverBattingOptions.includes(superOverStart.strikerId) ||
      !superOverBattingOptions.includes(superOverStart.nonStrikerId)
    ) {
      toast.error("Selected batters are not valid for this super over innings");
      return;
    }
    if (!superOverBowlingOptions.includes(superOverStart.bowlerId)) {
      toast.error("Selected bowler is not valid for this super over innings");
      return;
    }

    runAction(
      "Starting super over...",
      () =>
        startSuperOver(matchId, {
          strikerId: superOverStart.strikerId,
          nonStrikerId: superOverStart.nonStrikerId,
          bowlerId: superOverStart.bowlerId,
        }),
      `Super over R${superOverRound} innings ${superOverInningsNo} started`,
    );
  }

  const ballsPerOver = currentState?.ballsPerOver || match?.ballsPerOver || 6;
  const maxBalls = (match?.overs || 0) * ballsPerOver;
  const balls = currentState?.balls || 0;
  const runs = currentState?.runs || 0;
  const target = currentState?.target ?? null;
  const ballsRemaining = currentState?.ballsRemaining ?? Math.max(maxBalls - balls, 0);
  const runsNeeded = currentState?.runsNeeded ?? (target != null ? Math.max(target - runs, 0) : null);
  const currentRR = currentState?.currentRR ?? computeRunRate(runs, balls, ballsPerOver);
  const requiredRR =
    currentState?.requiredRR ??
    (target != null && runsNeeded != null
      ? computeRequiredRunRate(runsNeeded, ballsRemaining, ballsPerOver)
      : null);
  const scoringDisabled =
    match?.status !== "LIVE" || !!currentState?.awaiting || !!currentState?.awaitingBowler;
  const activeBowlerId = String(currentState?.bowlerId || "");
  const fallbackBowlerFigure = currentInningsFigures.bowlers.find(
    (row) => String(row.playerId) === activeBowlerId,
  );
  const bowlerFigure = currentState?.bowlerStats
    ? {
        overs: currentState.bowlerStats.overs,
        runsConceded: currentState.bowlerStats.runsConceded,
        wickets: currentState.bowlerStats.wickets,
        economy: currentState.bowlerStats.economy,
      }
    : {
        overs: fallbackBowlerFigure?.overs || "0.0",
        runsConceded: fallbackBowlerFigure?.runsConceded || 0,
        wickets: fallbackBowlerFigure?.wickets || 0,
        economy: fallbackBowlerFigure?.economy || 0,
      };
  const overBubbles = useMemo(
    () => groupBallBubblesByOver(currentInningsBallDeliveries, ballsPerOver),
    [currentInningsBallDeliveries, ballsPerOver],
  );
  const innings2BattingOptions = useMemo(() => {
    if (!match?.innings) return [] as string[];
    if (match.girlsOverEnabled) {
      return (match.innings.bowlingFemalePlayerIds || []).map((id) => String(id));
    }
    return (match.innings.bowlingMalePlayerIds || match.innings.bowlingPlayerIds || []).map((id) =>
      String(id),
    );
  }, [match?.innings, match?.girlsOverEnabled]);
  const innings2BowlingOptions = useMemo(() => {
    if (!match?.innings) return [] as string[];
    if (match.girlsOverEnabled) {
      return (match.innings.battingFemalePlayerIds || []).map((id) => String(id));
    }
    return (match.innings.battingMalePlayerIds || match.innings.battingPlayerIds || []).map((id) =>
      String(id),
    );
  }, [match?.innings, match?.girlsOverEnabled]);
  const superOverRound = Number(currentState?.superOverRound || 1);
  const superOverInningsNo = Number(currentState?.superOverInningsNo || 1);
  const superOverFirstBattingTeamId = String(
    currentState?.superOverFirstBattingTeamId ||
    match?.inningsSummaries?.find((summary) => Number(summary.inningsNo) === 2)?.battingTeamId ||
    "",
  );
  const superOverSecondBattingTeamId =
    superOverFirstBattingTeamId === String(match?.teamAId || "")
      ? String(match?.teamBId || "")
      : String(match?.teamAId || "");
  const superOverBattingTeamId =
    superOverInningsNo === 1 ? superOverFirstBattingTeamId : superOverSecondBattingTeamId;
  const superOverBowlingTeamId =
    superOverInningsNo === 1 ? superOverSecondBattingTeamId : superOverFirstBattingTeamId;
  const superOverBattingOptions = useMemo(
    () =>
      (teamById(teams, superOverBattingTeamId)?.players || []).map((player) =>
        String(player._id),
      ),
    [teams, superOverBattingTeamId],
  );
  const superOverBowlingOptions = useMemo(
    () =>
      (teamById(teams, superOverBowlingTeamId)?.players || []).map((player) =>
        String(player._id),
      ),
    [teams, superOverBowlingTeamId],
  );

  useEffect(() => {
    if (!match || match.status !== "INNINGS_BREAK" || !currentState?.awaitingSuperOverStart) {
      return;
    }
    setSuperOverStart({
      strikerId: superOverBattingOptions[0] || "",
      nonStrikerId: superOverBattingOptions[1] || "",
      bowlerId: superOverBowlingOptions[0] || "",
    });
  }, [
    match,
    currentState?.awaitingSuperOverStart,
    superOverBattingOptions,
    superOverBowlingOptions,
  ]);

  if (!ready) {
    return <main className="app-shell">Checking scorer auth...</main>;
  }

  return (
    <main className="app-shell">
      <section className="glass-card">
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href={bundle?.tournamentId ? `/scorer/tournaments/${bundle.tournamentId}` : "/scorer"}
            className="btn btn-secondary"
          >
            <ArrowLeft className="h-4 w-4" />
            Back
          </Link>
          <button className="btn btn-secondary" onClick={refreshAll}>
            <RotateCcw className="h-4 w-4" />
            Refresh
          </button>
          <button className="btn btn-danger" onClick={onUndo}>
            <Undo2 className="h-4 w-4" />
            Undo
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

      {currentState?.awaitingBowler ? (
        <section className="mt-4 glass-card sticky top-3 z-20 border-brand-200">
          <h3 className="font-semibold">Set Next Bowler</h3>
          <p className="subtle mt-1">Scoring is paused until a valid bowler is selected.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <select className="select max-w-xs" value={nextBowlerId} onChange={(event) => setNextBowlerId(event.target.value)}>
              <option value="">Select bowler</option>
              {selectableBowlers.map((playerId) => (
                <option key={playerId} value={playerId}>
                  {playerName(teams, playerId)}
                </option>
              ))}
            </select>
            <button className="btn btn-primary" onClick={onSetBowler}>
              Set Bowler
            </button>
          </div>
        </section>
      ) : null}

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
            <div className="mt-3 flex flex-wrap gap-2">
              <Link href={`/scorer/tournaments/${bundle.tournamentId}`} className="btn btn-secondary">
                Back to Tournament Dashboard
              </Link>
              <Link href={`/matches/${matchId}?tournamentId=${bundle.tournamentId}`} className="btn btn-primary">
                View viewer page
              </Link>
            </div>
          ) : null}
        </section>
      ) : null}

      {match?.status === "INNINGS_BREAK" && currentState?.awaitingSuperOverStart ? (
        <section className="mt-4 glass-card">
          <h2 className="section-title">Start Super Over</h2>
          <p className="subtle mt-1">
            Round {superOverRound}, innings {superOverInningsNo}. Any batter can bat. Innings ends at 2 wickets or{" "}
            {match.ballsPerOver} balls.
          </p>
          <div className="mt-3 grid gap-3 md:grid-cols-3">
            <select
              className="select"
              value={superOverStart.strikerId}
              onChange={(event) => setSuperOverStart((prev) => ({ ...prev, strikerId: event.target.value }))}
            >
              {superOverBattingOptions.map((playerId) => (
                <option key={`so-striker-${playerId}`} value={playerId}>
                  {playerName(teams, playerId)}
                </option>
              ))}
            </select>
            <select
              className="select"
              value={superOverStart.nonStrikerId}
              onChange={(event) => setSuperOverStart((prev) => ({ ...prev, nonStrikerId: event.target.value }))}
            >
              {superOverBattingOptions.map((playerId) => (
                <option key={`so-non-${playerId}`} value={playerId}>
                  {playerName(teams, playerId)}
                </option>
              ))}
            </select>
            <select
              className="select"
              value={superOverStart.bowlerId}
              onChange={(event) => setSuperOverStart((prev) => ({ ...prev, bowlerId: event.target.value }))}
            >
              {superOverBowlingOptions.map((playerId) => (
                <option key={`so-bowler-${playerId}`} value={playerId}>
                  {playerName(teams, playerId)}
                </option>
              ))}
            </select>
          </div>
          <button className="btn btn-primary mt-3" onClick={onStartSuperOver}>
            <Save className="h-4 w-4" />
            Start Super Over
          </button>
        </section>
      ) : null}

      {match?.status === "INNINGS_BREAK" && !currentState?.awaitingSuperOverStart ? (
        <section className="mt-4 glass-card">
          <h2 className="section-title">Start Innings 2</h2>
          <p className="subtle mt-1">
            Select chase-side striker, non-striker, and opening bowler.
            {match.girlsOverEnabled ? " Innings 2 starts in GIRLS phase." : ""}
          </p>
          <div className="mt-3 grid gap-3 md:grid-cols-3">
            <select
              className="select"
              value={innings2Start.strikerId}
              onChange={(event) => setInnings2Start((prev) => ({ ...prev, strikerId: event.target.value }))}
            >
              {innings2BattingOptions.map((playerId) => (
                <option key={String(playerId)} value={String(playerId)}>
                  {playerName(teams, String(playerId))}
                </option>
              ))}
            </select>
            <select
              className="select"
              value={innings2Start.nonStrikerId}
              onChange={(event) => setInnings2Start((prev) => ({ ...prev, nonStrikerId: event.target.value }))}
            >
              {innings2BattingOptions.map((playerId) => (
                <option key={String(playerId)} value={String(playerId)}>
                  {playerName(teams, String(playerId))}
                </option>
              ))}
            </select>
            <select
              className="select"
              value={innings2Start.bowlerId}
              onChange={(event) => setInnings2Start((prev) => ({ ...prev, bowlerId: event.target.value }))}
            >
              {innings2BowlingOptions.map((playerId) => (
                <option key={String(playerId)} value={String(playerId)}>
                  {playerName(teams, String(playerId))}
                </option>
              ))}
            </select>
          </div>
          <button className="btn btn-primary mt-3" onClick={onStartInnings2}>
            <Save className="h-4 w-4" />
            Start Innings 2
          </button>
        </section>
      ) : null}

      {currentState ? (
        <>
          <section className="mt-4 glass-card">
            <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
              <div>
                <h2 className="text-5xl font-semibold tracking-tight">
                  {currentState.runs}/{currentState.wickets}
                </h2>
                <p className="subtle mt-1">Overs {formatOversFromBalls(currentState.balls, currentState.ballsPerOver)}</p>
                <p className="subtle mt-1">
                  Batting: {teamName(teams, currentState.battingTeamId)} | Bowling:{" "}
                  {teamName(teams, currentState.bowlingTeamId)}
                </p>
                <p className="subtle mt-1">Phase {currentState.phase}</p>
                {currentState.isSuperOver ? (
                  <p className="subtle mt-1">
                    Super Over R{currentState.superOverRound || 1} Innings {currentState.superOverInningsNo || 1}
                  </p>
                ) : null}
              </div>
              <div className="space-y-1 text-right">
                <p className="text-sm">
                  Striker: {playerName(teams, currentState.strikerId)}{" "}
                  {currentState.strikerStats
                    ? `${currentState.strikerStats.runs} (${currentState.strikerStats.balls}) 4s ${currentState.strikerStats.fours} 6s ${currentState.strikerStats.sixes}`
                    : ""}
                </p>
                <p className="text-sm">
                  Non-striker: {playerName(teams, currentState.nonStrikerId)}{" "}
                  {currentState.nonStrikerStats
                    ? `${currentState.nonStrikerStats.runs} (${currentState.nonStrikerStats.balls}) 4s ${currentState.nonStrikerStats.fours} 6s ${currentState.nonStrikerStats.sixes}`
                    : ""}
                </p>
                <p className="text-sm">
                  Bowler: {playerName(teams, currentState.bowlerId)}{" "}
                  {`${bowlerFigure.overs}-${bowlerFigure.runsConceded}-${bowlerFigure.wickets}`}
                </p>
                <p className="subtle">RR {currentRR.toFixed(2)}</p>
                {target != null ? (
                  <p className="subtle">
                    Target {target} | Need {runsNeeded ?? 0} from {ballsRemaining} balls
                    {requiredRR != null ? ` | RRR ${requiredRR.toFixed(2)}` : ""}
                  </p>
                ) : null}
              </div>
            </div>
          </section>

          {currentState.awaiting ? (
            <section className="mt-4 glass-card">
              <h3 className="font-semibold">Set Batter</h3>
              <p className="subtle mt-1">
                Required end: {currentState.awaiting.end}. Out batter:{" "}
                {playerName(teams, currentState.awaiting.outBatterId)}
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <select className="select max-w-xs" value={nextBatterId} onChange={(event) => setNextBatterId(event.target.value)}>
                  <option value="">Select batter</option>
                  {availableBatters.map((playerId) => (
                    <option key={playerId} value={playerId}>
                      {playerName(teams, playerId)}
                    </option>
                  ))}
                </select>
                <button className="btn btn-primary" onClick={onSetBatter}>
                  Set Batter
                </button>
              </div>
            </section>
          ) : null}

          {match?.status !== "COMPLETED" ? (
            <>
              <section className="mt-3 grid gap-3 lg:grid-cols-2">
                <article className="glass-card p-3">
                  <h3 className="text-sm font-semibold">Runs</h3>
                  <div className="mt-2 grid grid-cols-4 gap-1.5">
                    {RUN_BUTTONS.map((value) => (
                      <button
                        key={value}
                        className="score-btn btn-primary"
                        disabled={scoringDisabled}
                        onClick={() => scoreRuns(value)}
                      >
                        {value}
                      </button>
                    ))}
                  </div>
                </article>

                <article className="glass-card p-3">
                  <h3 className="text-sm font-semibold">Wide</h3>
                  <div className="mt-2 grid grid-cols-3 gap-1.5">
                    {WIDE_BUTTONS.map((value) => (
                      <button
                        key={value}
                        className="score-btn btn-secondary"
                        disabled={scoringDisabled}
                        onClick={() => scoreWide(value)}
                      >
                        {value === 0 ? "WIDE" : `WIDE+${value}`}
                      </button>
                    ))}
                  </div>
                </article>

                <article className="glass-card p-3">
                  <h3 className="text-sm font-semibold">No Ball</h3>
                  <div className="mt-2 grid grid-cols-3 gap-1.5">
                    {NOBALL_BUTTONS.map((value) => (
                      <button
                        key={value}
                        className="score-btn btn-secondary"
                        disabled={scoringDisabled}
                        onClick={() => scoreNoBall(value)}
                      >
                        {value === 0 ? "NB" : `NB+${value}`}
                      </button>
                    ))}
                  </div>
                </article>

                <article className="glass-card p-3">
                  <h3 className="text-sm font-semibold">Byes</h3>
                  <div className="mt-2 grid grid-cols-4 gap-1.5">
                    {BYE_BUTTONS.map((value) => (
                      <button
                        key={`bye-${value}`}
                        className="score-btn btn-secondary"
                        disabled={scoringDisabled}
                        onClick={() => scoreBye(value, "BYE")}
                      >
                        BYE{value}
                      </button>
                    ))}
                  </div>
                  <h3 className="mt-3 text-sm font-semibold">Leg Byes</h3>
                  <div className="mt-2 grid grid-cols-4 gap-1.5">
                    {BYE_BUTTONS.map((value) => (
                      <button
                        key={`lb-${value}`}
                        className="score-btn btn-secondary"
                        disabled={scoringDisabled}
                        onClick={() => scoreBye(value, "LEG_BYE")}
                      >
                        LB{value}
                      </button>
                    ))}
                  </div>
                </article>
              </section>

              <section className="mt-3 glass-card p-3">
                <h3 className="text-sm font-semibold">Wickets</h3>
                <div className="mt-3 flex flex-wrap gap-2">
                  <button className="score-btn btn-danger" disabled={scoringDisabled} onClick={() => scoreWicket("BOWLED")}>
                    BOWLED
                  </button>
                  <button className="score-btn btn-danger" disabled={scoringDisabled} onClick={() => scoreWicket("CAUGHT")}>
                    CAUGHT
                  </button>
                  <button className="score-btn btn-danger" disabled={scoringDisabled} onClick={() => scoreWicket("STUMPED")}>
                    STUMPED
                  </button>
                  <button className="score-btn btn-danger" disabled={scoringDisabled} onClick={() => scoreWicket("RUNOUT")}>
                    RUNOUT
                  </button>
                </div>

                <label className="mt-3 flex items-center gap-2 text-sm text-slate-700">
                  <input
                    type="checkbox"
                    checked={runoutWithNextBall}
                    disabled={scoringDisabled}
                    onChange={(event) => setRunoutWithNextBall(event.target.checked)}
                  />
                  Add RUNOUT to next scoring ball
                </label>
                <p className="subtle mt-1">
                  Works with runs/wide/no-ball/byes/leg-byes. Not allowed with 4/6 off bat.
                </p>

                <div className="mt-3 grid gap-2 md:grid-cols-2">
                  <select
                    className="select"
                    value={runoutOutBatterId}
                    onChange={(event) => setRunoutOutBatterId(event.target.value)}
                  >
                    <option value="">Out Batter</option>
                    {runoutOutBatterOptions.map((option) => (
                      <option key={option.playerId} value={option.playerId}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                  <select
                    className="select"
                    value={runoutNewEnd}
                    onChange={(event) => setRunoutNewEnd(event.target.value as "STRIKER_END" | "NON_STRIKER_END")}
                  >
                    <option value="STRIKER_END">New Batter End: STRIKER_END</option>
                    <option value="NON_STRIKER_END">New Batter End: NON_STRIKER_END</option>
                  </select>
                </div>
              </section>
            </>
          ) : null}

          {match?.status === "COMPLETED" ? (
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
