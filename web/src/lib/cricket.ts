import type { DeliveryRecord, Match, Team, TeamPlayer } from "@/src/lib/types";

export function formatOversFromBalls(balls: number, ballsPerOver: number): string {
  const bpo = ballsPerOver > 0 ? ballsPerOver : 6;
  const fullOvers = Math.floor(balls / bpo);
  const remainingBalls = balls % bpo;
  return `${fullOvers}.${remainingBalls}`;
}

export function formatDateTime(value?: string): string {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "-";
  return date.toLocaleString();
}

export function toId(value: unknown): string {
  return value ? String(value) : "";
}

export function teamById(teams: Team[], teamId: string | null | undefined): Team | undefined {
  if (!teamId) return undefined;
  return teams.find((team) => String(team._id) === String(teamId));
}

export function playerById(teams: Team[], playerId: string | null | undefined): TeamPlayer | undefined {
  if (!playerId) return undefined;
  for (const team of teams) {
    const player = team.players.find((candidate) => String(candidate._id) === String(playerId));
    if (player) return player;
  }
  return undefined;
}

export function teamName(teams: Team[], teamId: string | null | undefined): string {
  return teamById(teams, teamId)?.name || "-";
}

export function playerName(teams: Team[], playerId: string | null | undefined): string {
  return playerById(teams, playerId)?.name || "-";
}

export function tossDerivedBattingTeam(match: Match): string | null {
  if (!match.toss) return null;
  const teamA = String(match.teamAId);
  const teamB = String(match.teamBId);
  const winner = String(match.toss.winnerTeamId);
  const loser = winner === teamA ? teamB : teamA;
  return match.toss.decision === "BAT" ? winner : loser;
}

export function tossDerivedBowlingTeam(match: Match): string | null {
  const batting = tossDerivedBattingTeam(match);
  if (!batting) return null;
  const teamA = String(match.teamAId);
  const teamB = String(match.teamBId);
  return batting === teamA ? teamB : teamA;
}

export function asNumber(value: unknown, fallback = 0): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export type MatchBatterFigure = {
  playerId: string;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  strikeRate: number;
};

export type MatchBowlerFigure = {
  playerId: string;
  legalBalls: number;
  overs: string;
  runsConceded: number;
  wickets: number;
  economy: number;
};

export type BallBubble = {
  deliveryId: string;
  label: string;
  detail: string;
  legal: boolean;
  kind:
    | "run"
    | "wicket"
    | "wide"
    | "noball"
    | "bye"
    | "legbye";
};

export function computeRunRate(runs: number, balls: number, ballsPerOver: number): number {
  if (!balls || balls <= 0) return 0;
  const bpo = ballsPerOver > 0 ? ballsPerOver : 6;
  return runs / (balls / bpo);
}

export function computeRequiredRunRate(
  runsNeeded: number,
  ballsRemaining: number,
  ballsPerOver: number,
): number | null {
  if (runsNeeded <= 0) return 0;
  if (ballsRemaining <= 0) return null;
  const bpo = ballsPerOver > 0 ? ballsPerOver : 6;
  return runsNeeded / (ballsRemaining / bpo);
}

export function computeMatchPlayerStats(deliveries: DeliveryRecord[], ballsPerOver: number): {
  batters: MatchBatterFigure[];
  bowlers: MatchBowlerFigure[];
} {
  const bpo = ballsPerOver > 0 ? ballsPerOver : 6;
  const batterMap = new Map<string, MatchBatterFigure>();
  const bowlerMap = new Map<string, MatchBowlerFigure>();

  for (const delivery of deliveries || []) {
    if (delivery.kind !== "BALL") continue;

    const runsOffBat = asNumber(delivery.runsOffBat);
    const overthrowRuns = asNumber(delivery.overthrowRuns);
    const extrasBase = asNumber(delivery.extras?.base);
    const extrasRuns = asNumber(delivery.extras?.runs);
    const extrasType = String(delivery.extras?.type || "NONE");
    const totalRuns = runsOffBat + overthrowRuns + extrasBase + extrasRuns;
    const batterRuns = runsOffBat + overthrowRuns;

    const strikerId = delivery.strikerId ? String(delivery.strikerId) : "";
    if (strikerId) {
      const row =
        batterMap.get(strikerId) ||
        {
          playerId: strikerId,
          runs: 0,
          balls: 0,
          fours: 0,
          sixes: 0,
          strikeRate: 0,
        };
      row.runs += batterRuns;
      if (extrasType !== "WIDE") row.balls += 1;
      if (batterRuns === 4) row.fours += 1;
      if (batterRuns === 6) row.sixes += 1;
      batterMap.set(strikerId, row);
    }

    const bowlerId = delivery.bowlerId ? String(delivery.bowlerId) : "";
    if (bowlerId) {
      const row =
        bowlerMap.get(bowlerId) ||
        {
          playerId: bowlerId,
          legalBalls: 0,
          overs: "0.0",
          runsConceded: 0,
          wickets: 0,
          economy: 0,
        };

      row.runsConceded += totalRuns;
      if (delivery.legal) row.legalBalls += 1;
      if (delivery.wicket?.creditedToBowler) row.wickets += 1;
      bowlerMap.set(bowlerId, row);
    }
  }

  const batters = Array.from(batterMap.values())
    .map((row) => ({
      ...row,
      strikeRate: row.balls > 0 ? (row.runs * 100) / row.balls : 0,
    }))
    .sort((a, b) => {
      if (b.runs !== a.runs) return b.runs - a.runs;
      if (b.sixes !== a.sixes) return b.sixes - a.sixes;
      if (b.fours !== a.fours) return b.fours - a.fours;
      return a.playerId.localeCompare(b.playerId);
    });

  const bowlers = Array.from(bowlerMap.values())
    .map((row) => {
      const oversFloat = row.legalBalls / bpo;
      return {
        ...row,
        overs: formatOversFromBalls(row.legalBalls, bpo),
        economy: oversFloat > 0 ? row.runsConceded / oversFloat : 0,
      };
    })
    .sort((a, b) => {
      if (b.wickets !== a.wickets) return b.wickets - a.wickets;
      if (a.economy !== b.economy) return a.economy - b.economy;
      return a.playerId.localeCompare(b.playerId);
    });

  return { batters, bowlers };
}

export function toBallBubble(delivery: DeliveryRecord): BallBubble | null {
  if (delivery.kind !== "BALL") return null;

  const runsOffBat = asNumber(delivery.runsOffBat);
  const overthrowRuns = asNumber(delivery.overthrowRuns);
  const extrasBase = asNumber(delivery.extras?.base);
  const extrasRuns = asNumber(delivery.extras?.runs);
  const extraType = String(delivery.extras?.type || "NONE");
  const wicketKind = delivery.wicket?.kind ? String(delivery.wicket.kind) : "";

  let label = "0";
  let kind: BallBubble["kind"] = "run";

  if (extraType === "WIDE") {
    kind = "wide";
    label = extrasRuns > 0 ? `W+${extrasRuns}` : "W";
  } else if (extraType === "NOBALL") {
    kind = "noball";
    const extraRuns = runsOffBat + overthrowRuns + extrasRuns;
    label = extraRuns > 0 ? `NB+${extraRuns}` : "NB";
  } else if (extraType === "BYE") {
    kind = "bye";
    label = `B${extrasRuns}`;
  } else if (extraType === "LEG_BYE") {
    kind = "legbye";
    label = `LB${extrasRuns}`;
  } else {
    const batterRuns = runsOffBat + overthrowRuns;
    label = String(batterRuns);
  }

  if (wicketKind) {
    kind = "wicket";
    label = wicketKind === "RUNOUT" ? "W/R" : "W";
  }

  const detail = [
    `Total ${runsOffBat + overthrowRuns + extrasBase + extrasRuns}`,
    extraType !== "NONE" ? extraType : "",
    delivery.legal ? "Legal" : "Extra ball",
    wicketKind ? `Wicket ${wicketKind}` : "",
  ]
    .filter(Boolean)
    .join(" • ");

  return {
    deliveryId: String(delivery._id),
    label,
    detail,
    legal: !!delivery.legal,
    kind,
  };
}

export function groupBallBubblesByOver(
  deliveries: DeliveryRecord[],
  ballsPerOver: number,
): BallBubble[][] {
  const bpo = ballsPerOver > 0 ? ballsPerOver : 6;
  const overs: BallBubble[][] = [[]];
  let overIndex = 0;
  let legalInOver = 0;
  let sawGirlsPhase = false;
  let girlsLegalBalls = 0;
  let appliedGirlsConsumedOffset = false;

  for (const delivery of deliveries || []) {
    const phase = String(delivery.phase || "");
    if (phase === "GIRLS") {
      sawGirlsPhase = true;
    }

    // Girls-over can end early after two wickets, consuming remaining legal balls.
    // Those consumed balls are not stored as deliveries, so apply the missing
    // legal-ball offset when the first BOYS delivery arrives.
    if (
      !appliedGirlsConsumedOffset &&
      sawGirlsPhase &&
      phase === "BOYS" &&
      girlsLegalBalls < bpo
    ) {
      legalInOver += bpo - girlsLegalBalls;
      if (legalInOver >= bpo) {
        overIndex += Math.floor(legalInOver / bpo);
        legalInOver = legalInOver % bpo;
      }
      appliedGirlsConsumedOffset = true;
    }

    const bubble = toBallBubble(delivery);
    if (!bubble) continue;

    if (!overs[overIndex]) {
      overs[overIndex] = [];
    }
    overs[overIndex].push(bubble);

    if (bubble.legal) {
      if (!appliedGirlsConsumedOffset && phase === "GIRLS") {
        girlsLegalBalls += 1;
      }
      legalInOver += 1;
      if (legalInOver >= bpo) {
        legalInOver = 0;
        overIndex += 1;
      }
    }
  }

  return overs.filter((over) => over.length > 0);
}
