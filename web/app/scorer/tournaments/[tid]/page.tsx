"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams, usePathname, useRouter, useSearchParams } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Eye, ImagePlus, Play, Plus, RefreshCw, Radio, ShieldAlert, Trash2 } from "lucide-react";
import toast from "react-hot-toast";
import { useRequireScorerAuth } from "@/hooks/useAdminAuth";
import { useTournamentDashboard } from "@/hooks/useData";
import {
  createMatch,
  createTeam,
  deleteTournamentAsScorer,
  deleteTournamentTeam,
  deleteTournamentMatch,
  setToss,
  startInnings,
  updateTeam,
  uploadImage,
} from "@/src/lib/api";
import { clearToken } from "@/src/lib/auth";
import {
  formatDateTime,
  formatOversFromBalls,
  teamById,
  teamName,
  tossDerivedBattingTeam,
  tossDerivedBowlingTeam,
} from "@/src/lib/cricket";
import { queryKeys } from "@/src/lib/query-keys";
import { getSocket, joinTournament, onTournamentUpdated } from "@/src/lib/socket";
import { confirmWithToast } from "@/src/lib/toast-confirm";
import type { Match, MatchStatus, Team } from "@/src/lib/types";

type DashboardTab = "overview" | "teams" | "matches" | "standings" | "stats";
type MatchFilter =
  | "needsToss"
  | "readyToStart"
  | "live"
  | "break"
  | "completed";

const DASHBOARD_TABS: Array<{ id: DashboardTab; label: string }> = [
  { id: "overview", label: "Overview" },
  { id: "teams", label: "Teams" },
  { id: "matches", label: "Matches" },
  { id: "standings", label: "Standings" },
  { id: "stats", label: "Stats" },
];

const MATCH_FILTERS: Array<{ id: MatchFilter; label: string }> = [
  { id: "needsToss", label: "Needs Toss" },
  { id: "readyToStart", label: "Ready to Start" },
  { id: "live", label: "Live" },
  { id: "break", label: "Break" },
  { id: "completed", label: "Completed" },
];

function firstPlayers(team: Team | undefined, count = 7): string[] {
  if (!team) return [];
  return team.players.slice(0, Math.max(6, Math.min(11, count))).map((player) => String(player._id));
}

function buildSquad(team: Team | undefined, preferredIds: string[], maxSize = 11): string[] {
  if (!team) return [];
  const allPlayerIds = team.players.map((player) => String(player._id));
  const unique = new Set<string>();
  const squad: string[] = [];

  for (const candidate of preferredIds) {
    const playerId = String(candidate || "");
    if (!playerId || unique.has(playerId) || !allPlayerIds.includes(playerId)) continue;
    unique.add(playerId);
    squad.push(playerId);
  }

  for (const playerId of allPlayerIds) {
    if (unique.has(playerId)) continue;
    unique.add(playerId);
    squad.push(playerId);
    if (squad.length >= maxSize) break;
  }

  return squad.slice(0, maxSize);
}

function playersByGender(team: Team | undefined, gender: "M" | "F"): string[] {
  if (!team) return [];
  return team.players
    .filter((player) => (player.gender || "M") === gender)
    .map((player) => String(player._id));
}

type StartFormState = {
  battingPlayerIds: string[];
  bowlingPlayerIds: string[];
  strikerId: string;
  nonStrikerId: string;
  bowlerId: string;
};

type PlayerDraft = {
  name: string;
  gender: "M" | "F";
};

function blankPlayer(): PlayerDraft {
  return { name: "", gender: "M" };
}

function buildStartForm(match: Match, teams: Team[]): StartFormState {
  const battingTeamId = tossDerivedBattingTeam(match);
  const bowlingTeamId = tossDerivedBowlingTeam(match);

  const battingTeam = teamById(teams, battingTeamId);
  const bowlingTeam = teamById(teams, bowlingTeamId);

  const battingGirls = playersByGender(battingTeam, "F");
  const bowlingGirls = playersByGender(bowlingTeam, "F");
  const battingBoys = playersByGender(battingTeam, "M");
  const bowlingBoys = playersByGender(bowlingTeam, "M");

  const openingBatters = match.girlsOverEnabled ? battingGirls : battingBoys;
  const openingBowlers = match.girlsOverEnabled ? bowlingGirls : bowlingBoys;
  const fallbackBatting = firstPlayers(battingTeam, 11);
  const fallbackBowling = firstPlayers(bowlingTeam, 11);
  const strikerId = openingBatters[0] || fallbackBatting[0] || "";
  const nonStrikerId = openingBatters[1] || fallbackBatting[1] || "";
  const bowlerId = openingBowlers[0] || fallbackBowling[0] || "";
  const battingPlayerIds = buildSquad(battingTeam, [strikerId, nonStrikerId], 11);
  const bowlingPlayerIds = buildSquad(bowlingTeam, [bowlerId], 11);

  return {
    battingPlayerIds,
    bowlingPlayerIds,
    strikerId,
    nonStrikerId,
    bowlerId,
  };
}

function parseTab(rawTab: string | null): DashboardTab {
  if (!rawTab) return "overview";
  const valid = DASHBOARD_TABS.find((tab) => tab.id === rawTab);
  return valid?.id || "overview";
}

function isNeedsToss(match: Match) {
  return match.status === "UPCOMING" && !match.toss;
}

function isReadyToStart(match: Match) {
  return match.status === "UPCOMING" && !!match.toss && !match.currentState;
}

function isSuperOverPending(match: Match) {
  return match.status === "INNINGS_BREAK" && !!match.currentState?.awaitingSuperOverStart;
}

function statusBadgeClass(status: MatchStatus): string {
  if (status === "LIVE") return "badge badge-live";
  if (status === "UPCOMING") return "badge badge-upcoming";
  if (status === "COMPLETED") return "badge badge-completed";
  return "badge bg-brand-100 text-brand-700";
}

function matchScoreLine(match: Match): string {
  if (match.currentState) {
    return `${match.currentState.runs}/${match.currentState.wickets} in ${formatOversFromBalls(match.currentState.balls, match.currentState.ballsPerOver)}`;
  }

  const innings2 = match.inningsSummaries?.find((summary) => Number(summary.inningsNo) === 2);
  if (innings2) {
    return `${innings2.runs}/${innings2.wickets} in ${formatOversFromBalls(innings2.balls, innings2.ballsPerOver)}`;
  }

  const innings1 = match.inningsSummaries?.find((summary) => Number(summary.inningsNo) === 1);
  if (innings1) {
    return `${innings1.runs}/${innings1.wickets} in ${formatOversFromBalls(innings1.balls, innings1.ballsPerOver)}`;
  }

  return "Score not started";
}

export default function ScorerTournamentPage() {
  const params = useParams<{ tid: string }>();
  const tournamentId = params.tid;
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const ready = useRequireScorerAuth();
  const queryClient = useQueryClient();
  const activeTab = parseTab(searchParams.get("tab"));

  const { data: dashboard, isLoading, isError, error } = useTournamentDashboard(tournamentId);

  const [socketConnected, setSocketConnected] = useState(false);

  const [teamNameInput, setTeamNameInput] = useState("");
  const [teamLogoFile, setTeamLogoFile] = useState<File | null>(null);
  const [teamPlayersDraft, setTeamPlayersDraft] = useState<PlayerDraft[]>([
    blankPlayer(),
    blankPlayer(),
  ]);
  const [editingTeamId, setEditingTeamId] = useState<string | null>(null);
  const [editingPlayersDraft, setEditingPlayersDraft] = useState<PlayerDraft[]>([]);
  const [expandedTeamIds, setExpandedTeamIds] = useState<Record<string, boolean>>({});
  const [updatingTeamLogoId, setUpdatingTeamLogoId] = useState<string | null>(null);

  const [overs, setOvers] = useState(2);
  const [ballsPerOver, setBallsPerOver] = useState(6);
  const [girlsOverEnabled, setGirlsOverEnabled] = useState(false);
  const [teamAId, setTeamAId] = useState("");
  const [teamBId, setTeamBId] = useState("");
  const [matchFilter, setMatchFilter] = useState<MatchFilter>("needsToss");

  const [tossByMatch, setTossByMatch] = useState<
    Record<string, { winner: string; decision: "BAT" | "BOWL" }>
  >({});
  const [startByMatch, setStartByMatch] = useState<Record<string, StartFormState>>({});
  const teamLogoPreviewUrl = useMemo(() => {
    if (!teamLogoFile) return "";
    return URL.createObjectURL(teamLogoFile);
  }, [teamLogoFile]);

  useEffect(() => {
    if (isError) {
      toast.error(error instanceof Error ? error.message : "Failed to load scorer dashboard");
    }
  }, [isError, error]);

  useEffect(() => {
    return () => {
      if (teamLogoPreviewUrl) URL.revokeObjectURL(teamLogoPreviewUrl);
    };
  }, [teamLogoPreviewUrl]);

  useEffect(() => {
    if (!tournamentId) return;

    joinTournament(tournamentId);
    const socket = getSocket();
    const syncSocketState = () => setSocketConnected(socket.connected);
    const onConnect = () => setSocketConnected(true);
    const onDisconnect = () => setSocketConnected(false);

    syncSocketState();
    socket.on("connect", onConnect);
    socket.on("disconnect", onDisconnect);

    const unsubscribe = onTournamentUpdated((payload) => {
      if (String(payload.tournamentId || "") !== String(tournamentId)) return;
      queryClient.invalidateQueries({ queryKey: queryKeys.tournamentDashboard(tournamentId) });
      queryClient.invalidateQueries({ queryKey: queryKeys.tournamentTeams(tournamentId) });
      queryClient.invalidateQueries({ queryKey: queryKeys.tournamentMatches(tournamentId) });
      queryClient.invalidateQueries({ queryKey: queryKeys.tournaments });
    });

    return () => {
      unsubscribe();
      socket.off("connect", onConnect);
      socket.off("disconnect", onDisconnect);
    };
  }, [tournamentId, queryClient]);

  const teams = useMemo(
    () => (dashboard?.teams || []).filter((team) => !team.isDeleted),
    [dashboard?.teams],
  );
  const matches = useMemo(() => dashboard?.matches || [], [dashboard?.matches]);

  useEffect(() => {
    if (!dashboard) return;

    const nextTossByMatch: Record<string, { winner: string; decision: "BAT" | "BOWL" }> = {};
    const nextStartByMatch: Record<string, StartFormState> = {};

    for (const match of dashboard.matches) {
      if (!match.toss) {
        nextTossByMatch[String(match._id)] = {
          winner: String(match.teamAId),
          decision: "BAT",
        };
      } else {
        nextTossByMatch[String(match._id)] = {
          winner: String(match.toss.winnerTeamId),
          decision: match.toss.decision,
        };
      }

      if (!match.currentState && match.toss) {
        nextStartByMatch[String(match._id)] = buildStartForm(match, teams);
      }
    }

    setTossByMatch(nextTossByMatch);
    setStartByMatch(nextStartByMatch);

    if (!teamAId && teams[0]) {
      setTeamAId(String(teams[0]._id));
    }
    if (!teamBId && teams[1]) {
      setTeamBId(String(teams[1]._id));
    }
  }, [dashboard, teamAId, teamBId, teams]);

  const liveMatches = useMemo(
    () => matches.filter((match) => match.status === "LIVE"),
    [matches],
  );
  const breakMatches = useMemo(
    () => matches.filter((match) => match.status === "INNINGS_BREAK"),
    [matches],
  );
  const completedMatches = useMemo(
    () => matches.filter((match) => match.status === "COMPLETED"),
    [matches],
  );
  const upcomingNoToss = useMemo(() => matches.filter((match) => isNeedsToss(match)), [matches]);
  const upcomingReadyStart = useMemo(
    () => matches.filter((match) => isReadyToStart(match)),
    [matches],
  );

  const filteredMatches = useMemo(() => {
    if (matchFilter === "needsToss") return matches.filter((match) => isNeedsToss(match));
    if (matchFilter === "readyToStart") return matches.filter((match) => isReadyToStart(match));
    if (matchFilter === "live") {
      return matches.filter((match) => match.status === "LIVE");
    }
    if (matchFilter === "break") {
      return matches.filter((match) => match.status === "INNINGS_BREAK");
    }
    if (matchFilter === "completed") {
      return matches.filter((match) => match.status === "COMPLETED");
    }
    return matches;
  }, [matches, matchFilter]);

  function normalizePlayersDraft(players: PlayerDraft[]) {
    return players
      .map((player) => ({
        name: player.name.trim(),
        gender: player.gender,
      }))
      .filter((player) => player.name.length > 0);
  }

  if (!ready) {
    return <main className="app-shell">Checking scorer auth...</main>;
  }

  function updateTab(tab: DashboardTab) {
    const next = new URLSearchParams(searchParams.toString());
    if (tab === "overview") {
      next.delete("tab");
    } else {
      next.set("tab", tab);
    }

    const query = next.toString();
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
  }

  async function refreshDashboard() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: queryKeys.tournamentDashboard(tournamentId) }),
      queryClient.invalidateQueries({ queryKey: queryKeys.tournamentTeams(tournamentId) }),
      queryClient.invalidateQueries({ queryKey: queryKeys.tournamentMatches(tournamentId) }),
    ]);
  }

  async function handleCreateTeam() {
    const players = normalizePlayersDraft(teamPlayersDraft);

    if (!teamNameInput.trim()) {
      toast.error("Team name is required");
      return;
    }
    if (players.length < 2) {
      toast.error("At least 2 players are required");
      return;
    }

    const loading = toast.loading("Creating team...");
    try {
      let logoUrl = "";
      if (teamLogoFile) {
        const uploaded = await uploadImage(teamLogoFile);
        if (!uploaded?.url) {
          throw new Error("Failed to upload team logo");
        }
        logoUrl = uploaded.url;
      }

      await createTeam(tournamentId, {
        name: teamNameInput.trim(),
        logoUrl,
        players,
      });
      setTeamNameInput("");
      setTeamLogoFile(null);
      setTeamPlayersDraft([blankPlayer(), blankPlayer()]);
      toast.success("Team created");
      await refreshDashboard();
    } catch (requestError) {
      toast.error(requestError instanceof Error ? requestError.message : "Failed to create team");
    } finally {
      toast.dismiss(loading);
    }
  }

  async function savePlayersUpdate(team: Team, nextPlayersDraft: PlayerDraft[]) {
    const players = normalizePlayersDraft(nextPlayersDraft);

    if (players.length < 2) {
      toast.error("At least 2 players are required");
      return;
    }

    const loading = toast.loading("Updating players...");
    try {
      await updateTeam(tournamentId, String(team._id), { players });
      setEditingTeamId(null);
      setEditingPlayersDraft([]);
      toast.success("Team updated");
      await refreshDashboard();
    } catch (requestError) {
      toast.error(requestError instanceof Error ? requestError.message : "Failed to update team");
    } finally {
      toast.dismiss(loading);
    }
  }

  async function handleTeamLogoChange(team: Team, file: File | null) {
    if (!file) return;

    setUpdatingTeamLogoId(String(team._id));
    const loading = toast.loading("Uploading logo...");
    try {
      const uploaded = await uploadImage(file);
      if (!uploaded?.url) {
        throw new Error("Failed to upload team logo");
      }
      await updateTeam(tournamentId, String(team._id), { logoUrl: uploaded.url });
      toast.success("Team logo updated");
      await refreshDashboard();
    } catch (requestError) {
      toast.error(requestError instanceof Error ? requestError.message : "Failed to update team logo");
    } finally {
      toast.dismiss(loading);
      setUpdatingTeamLogoId(null);
    }
  }

  async function handleCreateMatch() {
    if (!teamAId || !teamBId) {
      toast.error("Select both teams");
      return;
    }
    if (teamAId === teamBId) {
      toast.error("Team A and Team B must be different");
      return;
    }
    if (!Number.isInteger(overs) || overs <= 0) {
      toast.error("Overs must be a positive integer");
      return;
    }
    if (!Number.isInteger(ballsPerOver) || ballsPerOver <= 0) {
      toast.error("Balls per over must be a positive integer");
      return;
    }

    const loading = toast.loading("Creating match...");
    try {
      await createMatch(tournamentId, {
        teamAId,
        teamBId,
        overs,
        ballsPerOver,
        girlsOverEnabled,
      });
      toast.success("Match created");
      await refreshDashboard();
    } catch (requestError) {
      toast.error(requestError instanceof Error ? requestError.message : "Failed to create match");
    } finally {
      toast.dismiss(loading);
    }
  }

  async function handleSetToss(match: Match) {
    const state = tossByMatch[String(match._id)];
    if (!state?.winner) {
      toast.error("Select toss winner");
      return;
    }

    const loading = toast.loading("Saving toss...");
    try {
      await setToss(String(match._id), {
        tossWinnerTeamId: state.winner,
        decision: state.decision,
      });
      toast.success("Toss saved");
      await refreshDashboard();
    } catch (requestError) {
      toast.error(requestError instanceof Error ? requestError.message : "Failed to save toss");
    } finally {
      toast.dismiss(loading);
    }
  }

  async function handleStartInnings(match: Match) {
    const form = startByMatch[String(match._id)] || buildStartForm(match, teams);
    const battingTeamId = tossDerivedBattingTeam(match);
    const bowlingTeamId = tossDerivedBowlingTeam(match);
    const battingTeam = teamById(teams, battingTeamId);
    const bowlingTeam = teamById(teams, bowlingTeamId);

    if (!battingTeamId || !bowlingTeamId) {
      toast.error("Set toss first");
      return;
    }
    if (form.battingPlayerIds.length < 6 || form.battingPlayerIds.length > 11) {
      toast.error("Batting squad must be 6 to 11 players");
      return;
    }
    if (form.bowlingPlayerIds.length < 6 || form.bowlingPlayerIds.length > 11) {
      toast.error("Bowling squad must be 6 to 11 players");
      return;
    }
    if (!form.strikerId || !form.nonStrikerId || !form.bowlerId) {
      toast.error("Select striker, non-striker and bowler");
      return;
    }
    if (form.strikerId === form.nonStrikerId) {
      toast.error("Striker and non-striker must be different");
      return;
    }

    if (!battingTeam || !bowlingTeam) {
      toast.error("Teams unavailable");
      return;
    }

    const battingSquadIds = buildSquad(battingTeam, [form.strikerId, form.nonStrikerId, ...form.battingPlayerIds], 11);
    const bowlingSquadIds = buildSquad(bowlingTeam, [form.bowlerId, ...form.bowlingPlayerIds], 11);

    if (battingSquadIds.length < 6) {
      toast.error("Batting team must have at least 6 players");
      return;
    }
    if (bowlingSquadIds.length < 6) {
      toast.error("Bowling team must have at least 6 players");
      return;
    }

    const battingEligible = match.girlsOverEnabled
      ? playersByGender(battingTeam, "F")
      : playersByGender(battingTeam, "M");
    const bowlingEligible = match.girlsOverEnabled
      ? playersByGender(bowlingTeam, "F")
      : playersByGender(bowlingTeam, "M");

    if (
      !battingEligible.includes(form.strikerId) ||
      !battingEligible.includes(form.nonStrikerId)
    ) {
      toast.error(
        match.girlsOverEnabled
          ? "Girls-over start requires girl batters"
          : "Normal match start requires boy batters",
      );
      return;
    }
    if (!bowlingEligible.includes(form.bowlerId)) {
      toast.error(
        match.girlsOverEnabled
          ? "Girls-over start requires girl bowler"
          : "Normal match start requires boy bowler",
      );
      return;
    }

    const loading = toast.loading("Starting innings 1...");
    try {
      await startInnings(String(match._id), {
        battingTeamId,
        bowlingTeamId,
        battingPlayerIds: battingSquadIds,
        bowlingPlayerIds: bowlingSquadIds,
        strikerId: form.strikerId,
        nonStrikerId: form.nonStrikerId,
        bowlerId: form.bowlerId,
      });
      toast.success("Innings 1 started");
      await refreshDashboard();
    } catch (requestError) {
      toast.error(requestError instanceof Error ? requestError.message : "Failed to start innings");
    } finally {
      toast.dismiss(loading);
    }
  }

  async function handleDeleteTeam(team: Team) {
    const confirmed = await confirmWithToast({
      message: `Delete team ${team.name}?`,
      confirmText: "Delete",
      cancelText: "Cancel",
    });
    if (!confirmed) return;

    const loading = toast.loading("Deleting team...");
    try {
      await deleteTournamentTeam(tournamentId, String(team._id));
      toast.success("Team deleted");
      await refreshDashboard();
    } catch (requestError) {
      toast.error(requestError instanceof Error ? requestError.message : "Failed to delete team");
    } finally {
      toast.dismiss(loading);
    }
  }

  async function handleDeleteMatch(match: Match) {
    if (match.status !== "UPCOMING") {
      toast.error("Only upcoming matches can be deleted");
      return;
    }

    const confirmed = await confirmWithToast({
      message: `Delete match ${teamName(teams, match.teamAId)} vs ${teamName(teams, match.teamBId)}?`,
      confirmText: "Delete",
      cancelText: "Cancel",
    });
    if (!confirmed) return;

    const loading = toast.loading("Deleting match...");
    try {
      await deleteTournamentMatch(tournamentId, String(match._id));
      toast.success("Match deleted");
      await refreshDashboard();
    } catch (requestError) {
      toast.error(requestError instanceof Error ? requestError.message : "Failed to delete match");
    } finally {
      toast.dismiss(loading);
    }
  }

  async function handleDeleteTournament() {
    const confirmed = await confirmWithToast({
      message: "Delete this tournament and all matches/teams?",
      confirmText: "Delete Tournament",
      cancelText: "Cancel",
    });
    if (!confirmed) return;

    const loading = toast.loading("Deleting tournament...");
    try {
      await deleteTournamentAsScorer(tournamentId);
      clearToken();
      toast.success("Tournament deleted");
      router.push("/scorer");
    } catch (requestError) {
      toast.error(requestError instanceof Error ? requestError.message : "Failed to delete tournament");
    } finally {
      toast.dismiss(loading);
    }
  }

  return (
    <main className="app-shell">
      <section className="glass-card">
        <div className="flex flex-wrap items-center gap-2">
          <Link href="/scorer" className="btn btn-secondary">
            <ArrowLeft className="h-4 w-4" />
            Back
          </Link>
          <Link href={`/tournaments/${tournamentId}`} className="btn btn-secondary">
            <Eye className="h-4 w-4" />
            Viewer Dashboard
          </Link>
          <button className="btn btn-secondary" onClick={refreshDashboard}>
            <RefreshCw className="h-4 w-4" />
            Refresh
          </button>
        </div>

        {isLoading ? (
          <p className="mt-4">Loading dashboard...</p>
        ) : dashboard ? (
          <div className="mt-4 flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
            <div className="min-w-0">
              <h1 className="truncate text-3xl font-semibold">{dashboard.tournament.name}</h1>
              <p className="subtle">Scorer Dashboard</p>
            </div>
            <span
              className={`badge ${socketConnected ? "bg-brand-100 text-brand-700" : "bg-amber-100 text-amber-700"}`}
            >
              <Radio className="h-3.5 w-3.5" />
              {socketConnected ? "Real-time sync enabled" : "Connecting real-time sync..."}
            </span>
          </div>
        ) : null}
      </section>

      <section className="mt-4 glass-card">
        <div className="tab-row">
          {DASHBOARD_TABS.map((tab) => (
            <button
              key={tab.id}
              className={`tab-btn ${activeTab === tab.id ? "tab-btn-active" : "tab-btn-idle"}`}
              onClick={() => updateTab(tab.id)}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </section>

      {activeTab === "overview" ? (
        <>
          <section className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-7">
            <article className="stat-tile">
              <div>
                <p className="subtle">Total Teams</p>
                <p className="mt-1 text-3xl font-semibold">{teams.length}</p>
              </div>
            </article>
            <article className="stat-tile">
              <div>
                <p className="subtle">Total Matches</p>
                <p className="mt-1 text-3xl font-semibold">{matches.length}</p>
              </div>
            </article>
            <article className="stat-tile">
              <div>
                <p className="subtle">Needs Toss</p>
                <p className="mt-1 text-3xl font-semibold">{upcomingNoToss.length}</p>
              </div>
            </article>
            <article className="stat-tile">
              <div>
                <p className="subtle">Ready to Start</p>
                <p className="mt-1 text-3xl font-semibold">{upcomingReadyStart.length}</p>
              </div>
            </article>
            <article className="stat-tile">
              <div>
                <p className="subtle">Live</p>
                <p className="mt-1 text-3xl font-semibold">{liveMatches.length}</p>
              </div>
            </article>
            <article className="stat-tile">
              <div>
                <p className="subtle">Break</p>
                <p className="mt-1 text-3xl font-semibold">{breakMatches.length}</p>
              </div>
            </article>
            <article className="stat-tile">
              <div>
                <p className="subtle">Completed</p>
                <p className="mt-1 text-3xl font-semibold">{completedMatches.length}</p>
              </div>
            </article>
          </section>

          <section className="mt-4 grid gap-4 lg:grid-cols-3">
            <article className="glass-card">
              <h2 className="section-title">Needs Toss</h2>
              <div className="mt-3 space-y-2">
                {upcomingNoToss.map((match) => (
                  <div key={String(match._id)} className="leader-row">
                    <div className="min-w-0">
                      <p className="text-sm font-medium">
                        {teamName(teams, match.teamAId)} vs {teamName(teams, match.teamBId)}
                      </p>
                      <p className="subtle">{formatDateTime(match.createdAt)}</p>
                    </div>
                    <div className="flex flex-wrap items-center justify-end gap-2">
                      <select
                        className="select w-36"
                        value={tossByMatch[String(match._id)]?.winner || String(match.teamAId)}
                        onChange={(event) =>
                          setTossByMatch((prev) => ({
                            ...prev,
                            [String(match._id)]: {
                              winner: event.target.value,
                              decision: prev[String(match._id)]?.decision || "BAT",
                            },
                          }))
                        }
                      >
                        <option value={String(match.teamAId)}>{teamName(teams, match.teamAId)}</option>
                        <option value={String(match.teamBId)}>{teamName(teams, match.teamBId)}</option>
                      </select>
                      <select
                        className="select w-28"
                        value={tossByMatch[String(match._id)]?.decision || "BAT"}
                        onChange={(event) =>
                          setTossByMatch((prev) => ({
                            ...prev,
                            [String(match._id)]: {
                              winner: prev[String(match._id)]?.winner || String(match.teamAId),
                              decision: event.target.value as "BAT" | "BOWL",
                            },
                          }))
                        }
                      >
                        <option value="BAT">BAT</option>
                        <option value="BOWL">BOWL</option>
                      </select>
                      <button className="btn btn-primary" onClick={() => handleSetToss(match)}>
                        Do Toss
                      </button>
                      <button className="btn btn-danger" onClick={() => handleDeleteMatch(match)}>
                        <Trash2 className="h-4 w-4" />
                        Delete Match
                      </button>
                    </div>
                  </div>
                ))}
                {upcomingNoToss.length === 0 ? <p className="subtle">No matches pending toss.</p> : null}
              </div>
            </article>

            <article className="glass-card">
              <h2 className="section-title">Ready to Start</h2>
              <div className="mt-3 space-y-2">
                {upcomingReadyStart.map((match) => (
                  <div key={String(match._id)} className="rounded-xl border border-slate-200 p-3">
                    <p className="text-sm font-medium">
                      {teamName(teams, match.teamAId)} vs {teamName(teams, match.teamBId)}
                    </p>
                    <p className="subtle mt-1">Toss done</p>

                    {(() => {
                      const startState = startByMatch[String(match._id)] || buildStartForm(match, teams);
                      const battingTeam = teamById(teams, tossDerivedBattingTeam(match));
                      const bowlingTeam = teamById(teams, tossDerivedBowlingTeam(match));

                      if (!battingTeam || !bowlingTeam) {
                        return <p className="subtle mt-2">Toss teams unavailable</p>;
                      }

                      const openingBatters = match.girlsOverEnabled
                        ? playersByGender(battingTeam, "F")
                        : playersByGender(battingTeam, "M");
                      const openingBowlers = match.girlsOverEnabled
                        ? playersByGender(bowlingTeam, "F")
                        : playersByGender(bowlingTeam, "M");

                      return (
                        <>
                          <div className="mt-2 grid gap-2">
                            <label className="text-xs font-semibold text-slate-600">
                              Striker
                              <select
                                className="select mt-1"
                                value={startState.strikerId}
                                onChange={(event) =>
                                  setStartByMatch((prev) => ({
                                    ...prev,
                                    [String(match._id)]: { ...startState, strikerId: event.target.value },
                                  }))
                                }
                              >
                                {openingBatters.map((playerId) => (
                                  <option key={playerId} value={playerId}>
                                    {battingTeam.players.find((player) => String(player._id) === String(playerId))
                                      ?.name || playerId}
                                  </option>
                                ))}
                              </select>
                            </label>
                            <label className="text-xs font-semibold text-slate-600">
                              Non-striker
                              <select
                                className="select mt-1"
                                value={startState.nonStrikerId}
                                onChange={(event) =>
                                  setStartByMatch((prev) => ({
                                    ...prev,
                                    [String(match._id)]: { ...startState, nonStrikerId: event.target.value },
                                  }))
                                }
                              >
                                {openingBatters.map((playerId) => (
                                  <option key={playerId} value={playerId}>
                                    {battingTeam.players.find((player) => String(player._id) === String(playerId))
                                      ?.name || playerId}
                                  </option>
                                ))}
                              </select>
                            </label>
                            <label className="text-xs font-semibold text-slate-600">
                              Opening bowler
                              <select
                                className="select mt-1"
                                value={startState.bowlerId}
                                onChange={(event) =>
                                  setStartByMatch((prev) => ({
                                    ...prev,
                                    [String(match._id)]: { ...startState, bowlerId: event.target.value },
                                  }))
                                }
                              >
                                {openingBowlers.map((playerId) => (
                                  <option key={playerId} value={playerId}>
                                    {bowlingTeam.players.find((player) => String(player._id) === String(playerId))
                                      ?.name || playerId}
                                  </option>
                                ))}
                              </select>
                            </label>
                          </div>
                          <button className="btn btn-primary mt-2" onClick={() => handleStartInnings(match)}>
                            Start Innings
                          </button>
                          <button className="btn btn-danger mt-2" onClick={() => handleDeleteMatch(match)}>
                            <Trash2 className="h-4 w-4" />
                            Delete Match
                          </button>
                        </>
                      );
                    })()}
                  </div>
                ))}
                {upcomingReadyStart.length === 0 ? <p className="subtle">No matches ready for start.</p> : null}
              </div>
            </article>

            <article className="glass-card">
              <h2 className="section-title">Live Matches</h2>
              <div className="mt-3 space-y-2">
                {liveMatches.map((match) => (
                  <div key={String(match._id)} className="leader-row">
                    <div>
                      <p className="text-sm font-medium">
                        {teamName(teams, match.teamAId)} vs {teamName(teams, match.teamBId)}
                      </p>
                      <p className="subtle">{matchScoreLine(match)}</p>
                    </div>
                    <Link
                      href={`/scorer/matches/${match._id}?tournamentId=${tournamentId}`}
                      className="btn btn-primary"
                    >
                      Go score
                    </Link>
                  </div>
                ))}
                {liveMatches.length === 0 ? <p className="subtle">No live matches right now.</p> : null}
              </div>
            </article>
          </section>
        </>
      ) : null}

      {activeTab === "teams" ? (
        <>
          <section className="mt-4 glass-card">
            <h2 className="section-title">Add Team</h2>
            <div className="mt-3 grid gap-3">
              <input
                className="field"
                placeholder="Team name"
                value={teamNameInput}
                onChange={(event) => setTeamNameInput(event.target.value)}
              />
              <div className="flex items-center gap-3">
                <label className="btn btn-secondary cursor-pointer">
                  <ImagePlus className="h-4 w-4" />
                  Team Logo (Optional)
                  <input
                    className="hidden"
                    type="file"
                    accept="image/*"
                    onChange={(event) => setTeamLogoFile(event.target.files?.[0] || null)}
                  />
                </label>
                {teamLogoFile ? (
                  <button className="btn btn-secondary" onClick={() => setTeamLogoFile(null)}>
                    Remove
                  </button>
                ) : null}
              </div>
              {teamLogoFile ? (
                <img
                  src={teamLogoPreviewUrl}
                  alt="Team logo preview"
                  className="h-16 w-16 rounded-xl object-cover ring-1 ring-slate-200"
                />
              ) : null}
              <div className="space-y-2">
                <p className="text-sm font-semibold text-slate-700">Players</p>
                {teamPlayersDraft.map((player, index) => (
                  <div key={`new-player-${index}`} className="grid gap-2 md:grid-cols-[1fr_120px_auto]">
                    <input
                      className="field"
                      placeholder={`Player ${index + 1}`}
                      value={player.name}
                      onChange={(event) =>
                        setTeamPlayersDraft((prev) =>
                          prev.map((row, rowIndex) =>
                            rowIndex === index ? { ...row, name: event.target.value } : row,
                          ),
                        )
                      }
                    />
                    <select
                      className="select"
                      value={player.gender}
                      onChange={(event) =>
                        setTeamPlayersDraft((prev) =>
                          prev.map((row, rowIndex) =>
                            rowIndex === index
                              ? { ...row, gender: event.target.value as "M" | "F" }
                              : row,
                          ),
                        )
                      }
                    >
                      <option value="M">Boy (M)</option>
                      <option value="F">Girl (F)</option>
                    </select>
                    <button
                      className="btn btn-secondary"
                      type="button"
                      onClick={() =>
                        setTeamPlayersDraft((prev) =>
                          prev.length > 2 ? prev.filter((_, rowIndex) => rowIndex !== index) : prev,
                        )
                      }
                      disabled={teamPlayersDraft.length <= 2}
                    >
                      Remove
                    </button>
                  </div>
                ))}
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setTeamPlayersDraft((prev) => [...prev, blankPlayer()])}
                >
                  Add Player Row
                </button>
              </div>
              <div>
                <button className="btn btn-primary" onClick={handleCreateTeam}>
                  <Plus className="h-4 w-4" />
                  Add Team
                </button>
              </div>
            </div>
          </section>

          <section className="mt-4 grid gap-3 md:grid-cols-2 lg:grid-cols-3">
            {teams.map((team) => {
              const teamId = String(team._id);
              const expanded = !!expandedTeamIds[teamId];
              return (
                <article className="glass-card" key={teamId}>
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-lg font-semibold">{team.name}</h3>
                    <div className="flex flex-wrap gap-2">
                      {editingTeamId === teamId ? (
                        <button
                          className="btn btn-secondary"
                          onClick={() => {
                            setEditingTeamId(null);
                            setEditingPlayersDraft([]);
                          }}
                        >
                          Cancel
                        </button>
                      ) : (
                        <button
                          className="btn btn-secondary"
                          onClick={() => {
                            setEditingTeamId(teamId);
                            setEditingPlayersDraft(
                              team.players.map((player) => ({
                                name: player.name,
                                gender: player.gender || "M",
                              })),
                            );
                          }}
                        >
                          Edit Players
                        </button>
                      )}
                      <button className="btn btn-danger" onClick={() => handleDeleteTeam(team)}>
                        <Trash2 className="h-4 w-4" />
                        Delete Team
                      </button>
                    </div>
                  </div>

                  <p className="subtle mt-1">{team.players.length} players</p>
                  <div className="mt-3 flex items-center gap-3">
                    {team.logoUrl ? (
                      <img
                        src={team.logoUrl}
                        alt={`${team.name} logo`}
                        className="h-12 w-12 rounded-xl object-cover ring-1 ring-slate-200"
                      />
                    ) : (
                      <div className="h-12 w-12 rounded-xl bg-slate-100 ring-1 ring-slate-200" />
                    )}
                    <label className="btn btn-secondary cursor-pointer">
                      <ImagePlus className="h-4 w-4" />
                      {updatingTeamLogoId === teamId ? "Uploading..." : "Change Logo"}
                      <input
                        className="hidden"
                        type="file"
                        accept="image/*"
                        disabled={updatingTeamLogoId === teamId}
                        onChange={(event) => {
                          const file = event.target.files?.[0] || null;
                          handleTeamLogoChange(team, file);
                          event.currentTarget.value = "";
                        }}
                      />
                    </label>
                  </div>

                  {editingTeamId === teamId ? (
                    <div className="mt-3 space-y-2">
                      {editingPlayersDraft.map((player, index) => (
                        <div key={`edit-player-${teamId}-${index}`} className="grid gap-2 md:grid-cols-[1fr_120px_auto]">
                          <input
                            className="field"
                            value={player.name}
                            onChange={(event) =>
                              setEditingPlayersDraft((prev) =>
                                prev.map((row, rowIndex) =>
                                  rowIndex === index ? { ...row, name: event.target.value } : row,
                                ),
                              )
                            }
                          />
                          <select
                            className="select"
                            value={player.gender}
                            onChange={(event) =>
                              setEditingPlayersDraft((prev) =>
                                prev.map((row, rowIndex) =>
                                  rowIndex === index
                                    ? { ...row, gender: event.target.value as "M" | "F" }
                                    : row,
                                ),
                              )
                            }
                          >
                            <option value="M">Boy (M)</option>
                            <option value="F">Girl (F)</option>
                          </select>
                          <button
                            className="btn btn-secondary"
                            type="button"
                            onClick={() =>
                              setEditingPlayersDraft((prev) =>
                                prev.length > 2
                                  ? prev.filter((_, rowIndex) => rowIndex !== index)
                                  : prev,
                              )
                            }
                            disabled={editingPlayersDraft.length <= 2}
                          >
                            Remove
                          </button>
                        </div>
                      ))}
                      <button
                        type="button"
                        className="btn btn-secondary"
                        onClick={() => setEditingPlayersDraft((prev) => [...prev, blankPlayer()])}
                      >
                        Add Player Row
                      </button>
                      <button className="btn btn-primary" onClick={() => savePlayersUpdate(team, editingPlayersDraft)}>
                        Save Players
                      </button>
                    </div>
                  ) : (
                    <div className="mt-3">
                      <button
                        className="btn btn-secondary"
                        onClick={() =>
                          setExpandedTeamIds((prev) => ({
                            ...prev,
                            [teamId]: !prev[teamId],
                          }))
                        }
                      >
                        {expanded ? "Hide Players" : "Show Players"}
                      </button>
                      {expanded ? (
                        <ul className="mt-2 space-y-1 text-sm text-slate-600">
                          {team.players.map((player) => (
                            <li key={String(player._id)}>
                              {player.name} ({player.gender || "M"})
                            </li>
                          ))}
                        </ul>
                      ) : null}
                    </div>
                  )}
                </article>
              );
            })}
          </section>
        </>
      ) : null}

      {activeTab === "matches" ? (
        <>
          <section className="mt-4 glass-card">
            <h2 className="section-title">Create Match</h2>
            <div className="mt-3 grid gap-3 md:grid-cols-2">
              <select className="select" value={teamAId} onChange={(event) => setTeamAId(event.target.value)}>
                <option value="">Team A</option>
                {teams.map((team) => (
                  <option key={String(team._id)} value={String(team._id)}>
                    {team.name}
                  </option>
                ))}
              </select>
              <select className="select" value={teamBId} onChange={(event) => setTeamBId(event.target.value)}>
                <option value="">Team B</option>
                {teams
                  .filter((team) => String(team._id) !== String(teamAId))
                  .map((team) => (
                    <option key={String(team._id)} value={String(team._id)}>
                      {team.name}
                    </option>
                  ))}
              </select>
              <input
                className="field"
                type="number"
                min={1}
                value={overs}
                onChange={(event) => setOvers(Number(event.target.value))}
                placeholder="Overs"
              />
              <input
                className="field"
                type="number"
                min={1}
                value={ballsPerOver}
                onChange={(event) => setBallsPerOver(Number(event.target.value))}
                placeholder="Balls per over"
              />
              <label className="flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-700">
                <input
                  type="checkbox"
                  checked={girlsOverEnabled}
                  onChange={(event) => setGirlsOverEnabled(event.target.checked)}
                />
                Enable girls-only first over
              </label>
            </div>
            <button className="btn btn-primary mt-3" onClick={handleCreateMatch}>
              <Play className="h-4 w-4" />
              Create Match
            </button>
          </section>

          <section className="mt-4 glass-card">
            <h2 className="section-title">Match Filters</h2>
            <div className="mt-3 flex flex-wrap gap-2">
              {MATCH_FILTERS.map((filter) => (
                <button
                  key={filter.id}
                  className={`tab-btn ${matchFilter === filter.id ? "tab-btn-active" : "tab-btn-idle"}`}
                  onClick={() => setMatchFilter(filter.id)}
                >
                  {filter.label}
                </button>
              ))}
            </div>
          </section>

          <section className="mt-4 space-y-3">
            {filteredMatches.map((match) => {
              const tossState = tossByMatch[String(match._id)];
              const startState = startByMatch[String(match._id)] || buildStartForm(match, teams);
              const battingTeam = teamById(teams, tossDerivedBattingTeam(match));
              const bowlingTeam = teamById(teams, tossDerivedBowlingTeam(match));
              const openingBatters =
                battingTeam && match.girlsOverEnabled
                  ? playersByGender(battingTeam, "F")
                  : playersByGender(battingTeam, "M");
              const openingBowlers =
                bowlingTeam && match.girlsOverEnabled
                  ? playersByGender(bowlingTeam, "F")
                  : playersByGender(bowlingTeam, "M");

              return (
                <article className="glass-card" key={String(match._id)}>
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="subtle">{formatDateTime(match.createdAt)}</p>
                      <h3 className="mt-1 text-lg font-semibold">
                        {teamName(teams, match.teamAId)} vs {teamName(teams, match.teamBId)}
                      </h3>
                      <p className="subtle mt-1">
                        {match.overs} overs, {match.ballsPerOver} balls/over
                      </p>
                      <p className="subtle mt-1">
                        {match.girlsOverEnabled
                          ? "Girls-only first over enabled"
                          : "Normal boys-only mode"}
                      </p>
                      <p className="subtle mt-1">
                        Toss:{" "}
                        {match.toss
                          ? `${teamName(teams, match.toss.winnerTeamId)} chose ${match.toss.decision}`
                          : "pending"}
                      </p>
                      <p className="subtle mt-1">{matchScoreLine(match)}</p>
                    </div>
                    <span className={statusBadgeClass(match.status)}>{match.status}</span>
                  </div>

                  <div className="mt-3 flex flex-wrap gap-2">
                    {isNeedsToss(match) ? (
                      <button className="btn btn-primary" onClick={() => handleSetToss(match)}>
                        Do Toss
                      </button>
                    ) : null}
                    {isReadyToStart(match) ? (
                      <button className="btn btn-primary" onClick={() => handleStartInnings(match)}>
                        Start Innings
                      </button>
                    ) : null}
                    {match.status === "LIVE" ? (
                      <Link
                        href={`/scorer/matches/${match._id}?tournamentId=${tournamentId}`}
                        className="btn btn-primary"
                      >
                        Go Score
                      </Link>
                    ) : null}
                    {match.status === "INNINGS_BREAK" ? (
                      <Link
                        href={`/scorer/matches/${match._id}?tournamentId=${tournamentId}`}
                        className="btn btn-primary"
                      >
                        {isSuperOverPending(match) ? "Start Super Over" : "Start Innings 2"}
                      </Link>
                    ) : null}
                    {match.status === "COMPLETED" ? (
                      <Link
                        href={`/scorer/matches/${match._id}?tournamentId=${tournamentId}`}
                        className="btn btn-primary"
                      >
                        View Summary
                      </Link>
                    ) : null}
                    <Link href={`/matches/${match._id}?tournamentId=${tournamentId}`} className="btn btn-secondary">
                      Viewer
                    </Link>
                    {match.status === "UPCOMING" ? (
                      <button className="btn btn-danger" onClick={() => handleDeleteMatch(match)}>
                        <Trash2 className="h-4 w-4" />
                        Delete Match
                      </button>
                    ) : null}
                  </div>

                  {isNeedsToss(match) ? (
                    <div className="mt-4 rounded-xl border border-slate-200 p-3">
                      <p className="text-sm font-semibold">Do Toss</p>
                      <div className="mt-2 grid gap-2 md:grid-cols-3">
                        <select
                          className="select"
                          value={tossState?.winner || String(match.teamAId)}
                          onChange={(event) =>
                            setTossByMatch((prev) => ({
                              ...prev,
                              [String(match._id)]: {
                                winner: event.target.value,
                                decision: prev[String(match._id)]?.decision || "BAT",
                              },
                            }))
                          }
                        >
                          <option value={String(match.teamAId)}>{teamName(teams, match.teamAId)}</option>
                          <option value={String(match.teamBId)}>{teamName(teams, match.teamBId)}</option>
                        </select>
                        <select
                          className="select"
                          value={tossState?.decision || "BAT"}
                          onChange={(event) =>
                            setTossByMatch((prev) => ({
                              ...prev,
                              [String(match._id)]: {
                                winner: prev[String(match._id)]?.winner || String(match.teamAId),
                                decision: event.target.value as "BAT" | "BOWL",
                              },
                            }))
                          }
                        >
                          <option value="BAT">BAT</option>
                          <option value="BOWL">BOWL</option>
                        </select>
                        <button className="btn btn-primary" onClick={() => handleSetToss(match)}>
                          Do Toss
                        </button>
                      </div>
                    </div>
                  ) : null}

                  {isReadyToStart(match) ? (
                    <div className="mt-4 rounded-xl border border-slate-200 p-3">
                      <p className="text-sm font-semibold">Start Innings 1</p>
                      {!battingTeam || !bowlingTeam ? (
                        <p className="subtle mt-2 flex items-center gap-2">
                          <ShieldAlert className="h-4 w-4 text-amber-600" />
                          Toss teams unavailable
                        </p>
                      ) : (
                        <div className="mt-2 grid gap-2 md:grid-cols-3">
                          <label className="text-xs font-semibold text-slate-600">
                            Striker
                            <select
                              className="select mt-1"
                              value={startState.strikerId}
                              onChange={(event) =>
                                setStartByMatch((prev) => ({
                                  ...prev,
                                  [String(match._id)]: { ...startState, strikerId: event.target.value },
                                }))
                              }
                            >
                              {openingBatters.map((playerId) => (
                                <option key={playerId} value={playerId}>
                                  {battingTeam.players.find((player) => String(player._id) === String(playerId))
                                    ?.name || playerId}
                                </option>
                              ))}
                            </select>
                          </label>
                          <label className="text-xs font-semibold text-slate-600">
                            Non-striker
                            <select
                              className="select mt-1"
                              value={startState.nonStrikerId}
                              onChange={(event) =>
                                setStartByMatch((prev) => ({
                                  ...prev,
                                  [String(match._id)]: { ...startState, nonStrikerId: event.target.value },
                                }))
                              }
                            >
                              {openingBatters.map((playerId) => (
                                <option key={playerId} value={playerId}>
                                  {battingTeam.players.find((player) => String(player._id) === String(playerId))
                                    ?.name || playerId}
                                </option>
                              ))}
                            </select>
                          </label>
                          <label className="text-xs font-semibold text-slate-600">
                            Opening bowler
                            <select
                              className="select mt-1"
                              value={startState.bowlerId}
                              onChange={(event) =>
                                setStartByMatch((prev) => ({
                                  ...prev,
                                  [String(match._id)]: { ...startState, bowlerId: event.target.value },
                                }))
                              }
                            >
                              {openingBowlers.map((playerId) => (
                                <option key={playerId} value={playerId}>
                                  {bowlingTeam.players.find((player) => String(player._id) === String(playerId))
                                    ?.name || playerId}
                                </option>
                              ))}
                            </select>
                          </label>
                        </div>
                      )}
                      <button className="btn btn-primary mt-3" onClick={() => handleStartInnings(match)}>
                        Start Innings
                      </button>
                    </div>
                  ) : null}
                </article>
              );
            })}

            {!isLoading && filteredMatches.length === 0 ? (
              <div className="glass-card text-slate-600">No matches for selected filters.</div>
            ) : null}
          </section>
        </>
      ) : null}

      {activeTab === "standings" ? (
        <section className="mt-4 glass-card overflow-x-auto">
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
      ) : null}

      {activeTab === "stats" ? (
        <>
          <section className="mt-4 grid gap-3 md:grid-cols-2 lg:grid-cols-5">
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
                <p className="mt-1 text-lg font-semibold">
                  {dashboard?.topBatters.slice().sort((a, b) => b.fours - a.fours)[0]?.playerName || "-"}
                </p>
                <p className="subtle">
                  {dashboard?.topBatters.slice().sort((a, b) => b.fours - a.fours)[0]?.fours ?? 0}
                </p>
              </div>
            </article>
            <article className="stat-tile">
              <div>
                <p className="subtle">Most 6s</p>
                <p className="mt-1 text-lg font-semibold">
                  {dashboard?.topBatters.slice().sort((a, b) => b.sixes - a.sixes)[0]?.playerName || "-"}
                </p>
                <p className="subtle">
                  {dashboard?.topBatters.slice().sort((a, b) => b.sixes - a.sixes)[0]?.sixes ?? 0}
                </p>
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

          <section className="mt-4 grid gap-4 lg:grid-cols-2">
            <article className="glass-card">
              <h2 className="section-title">Top Batters</h2>
              <div className="mt-3 space-y-2">
                {(dashboard?.topBatters || []).slice(0, 8).map((row) => (
                  <div key={row.playerId} className="leader-row">
                    <span className="font-medium">{row.playerName}</span>
                    <span className="subtle">
                      {row.runs} runs | {row.fours}x4 | {row.sixes}x6
                    </span>
                  </div>
                ))}
                {(dashboard?.topBatters || []).length === 0 ? <p className="subtle">No batting stats yet.</p> : null}
              </div>
            </article>
            <article className="glass-card">
              <h2 className="section-title">Top Bowlers</h2>
              <div className="mt-3 space-y-2">
                {(dashboard?.topBowlers || []).slice(0, 8).map((row) => (
                  <div key={row.playerId} className="leader-row">
                    <span className="font-medium">{row.playerName}</span>
                    <span className="subtle">
                      {row.wickets} wkts | Eco {row.economy.toFixed(2)}
                    </span>
                  </div>
                ))}
                {(dashboard?.topBowlers || []).length === 0 ? <p className="subtle">No bowling stats yet.</p> : null}
              </div>
            </article>
          </section>
        </>
      ) : null}

      <section className="mt-6 rounded-2xl border border-red-200 bg-red-50/70 p-5">
        <h2 className="section-title text-red-700">Danger Zone</h2>
        <p className="subtle mt-1 text-red-700">
          Deleting this tournament removes all teams, matches, and deliveries permanently.
        </p>
        <button className="btn btn-danger mt-3" onClick={handleDeleteTournament}>
          <Trash2 className="h-4 w-4" />
          Delete Tournament
        </button>
      </section>
    </main>
  );
}
