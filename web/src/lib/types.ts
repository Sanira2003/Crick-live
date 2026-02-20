export type MatchStatus = "UPCOMING" | "LIVE" | "INNINGS_BREAK" | "COMPLETED";

export interface Tournament {
  _id: string;
  name: string;
  logoUrl?: string;
  status?: string;
  allowLbw?: boolean;
  createdBy?: string | null;
  createdAt?: string;
}

export interface TournamentCreateResponse extends Tournament {
  ownerKey: string;
}

export interface TeamPlayer {
  _id: string;
  name: string;
  gender: "M" | "F";
}

export interface Team {
  _id: string;
  tournamentId: string;
  name: string;
  logoUrl?: string;
  players: TeamPlayer[];
  isDeleted?: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface MatchToss {
  winnerTeamId: string;
  decision: "BAT" | "BOWL";
}

export interface MatchAwaiting {
  end: "STRIKER_END" | "NON_STRIKER_END";
  outBatterId: string | null;
  kind: string;
}

export interface MatchLastBall {
  seq: number;
  total: number;
  legal: boolean;
  runsOffBat: number;
  overthrowRuns: number;
  phase?: "GIRLS" | "BOYS";
  extras?: {
    type: "NONE" | "WIDE" | "NOBALL" | "BYE" | "LEG_BYE";
    base: number;
    runs: number;
  };
  wicket?: {
    kind: string;
    outBatterId?: string;
    outRole?: "STRIKER" | "NON_STRIKER";
    newBatterEnd?: "STRIKER_END" | "NON_STRIKER_END";
    creditedToBowler?: boolean;
  };
}

export interface MatchCurrentState {
  inningsNo: number;
  phase: "GIRLS" | "BOYS";
  girlsOverEnabled: boolean;
  girlsPhaseBallsConsumed?: number;
  battingTeamId: string;
  bowlingTeamId: string;
  strikerId: string | null;
  nonStrikerId: string | null;
  bowlerId: string | null;
  runs: number;
  wickets: number;
  balls: number;
  overs: number;
  ballsPerOver: number;
  target: number | null;
  lastBall: MatchLastBall | null;
  awaiting: MatchAwaiting | null;
  awaitingBowler: boolean;
  bowlerSetAtBall: number;
  outBatterIds?: string[];
  lastOverBowlerId?: string | null;
  isSuperOver?: boolean;
  awaitingSuperOverStart?: boolean;
  superOverRound?: number;
  superOverInningsNo?: number;
  superOverFirstBattingTeamId?: string;
  maxWickets?: number;
  maxBalls?: number;
  currentRR?: number;
  requiredRR?: number | null;
  runsNeeded?: number | null;
  ballsRemaining?: number | null;
  strikerStats?: {
    playerId: string | null;
    runs: number;
    balls: number;
    fours: number;
    sixes: number;
    strikeRate: number;
  } | null;
  nonStrikerStats?: {
    playerId: string | null;
    runs: number;
    balls: number;
    fours: number;
    sixes: number;
    strikeRate: number;
  } | null;
  bowlerStats?: {
    playerId: string | null;
    legalBalls: number;
    overs: string;
    runsConceded: number;
    wickets: number;
    economy: number;
  } | null;
}

export interface MatchInningsConfig {
  current: number;
  battingTeamId: string;
  bowlingTeamId: string;
  battingPlayerIds: string[];
  bowlingPlayerIds: string[];
  battingMalePlayerIds?: string[];
  battingFemalePlayerIds?: string[];
  bowlingMalePlayerIds?: string[];
  bowlingFemalePlayerIds?: string[];
  starts?: {
    [k: number]: {
      strikerId: string;
      nonStrikerId: string;
      bowlerId: string;
      bowlerSetAtBall?: number;
      phase?: "GIRLS" | "BOYS";
    };
  };
}

export interface InningsSummary {
  inningsNo: number;
  battingTeamId: string;
  bowlingTeamId: string;
  runs: number;
  wickets: number;
  balls: number;
  ballsPerOver: number;
  isSuperOver?: boolean;
  superOverRound?: number;
  superOverInningsNo?: number;
  endedAt?: string;
}

export interface MatchResult {
  winnerTeamId: string | null;
  wonBy: "WICKETS" | "RUNS" | "TIE";
  margin: number;
  completionReason?: string;
  resultText?: string | null;
  decidedBySuperOver?: boolean;
  superOverRound?: number;
}

export interface Match {
  _id: string;
  tournamentId: string;
  teamAId: string;
  teamBId: string;
  overs: number;
  ballsPerOver: number;
  allowLbw?: boolean;
  girlsOverEnabled?: boolean;
  status: MatchStatus;
  toss?: MatchToss;
  innings?: MatchInningsConfig;
  currentState?: MatchCurrentState;
  inningsSummaries?: InningsSummary[];
  result?: MatchResult | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface StandingsRow {
  teamId: string;
  teamName: string;
  played: number;
  won: number;
  lost: number;
  tie: number;
  points: number;
  runsFor: number;
  ballsFaced: number;
  oversFaced: number;
  runsAgainst: number;
  ballsBowled: number;
  oversBowled: number;
  netRunRate: number;
}

export interface TopBatter {
  playerId: string;
  playerName: string;
  teamId: string | null;
  teamName: string | null;
  runs: number;
  fours: number;
  sixes: number;
}

export interface TopBowler {
  playerId: string;
  playerName: string;
  teamId: string | null;
  teamName: string | null;
  wickets: number;
  runsConceded: number;
  oversBowled: number;
  economy: number;
}

export interface TournamentDashboard {
  tournament: Tournament;
  teams: Team[];
  matches: Match[];
  liveMatch: Match | null;
  standings: StandingsRow[];
  topBatters: TopBatter[];
  topBowlers: TopBowler[];
  extrasSummary?: {
    total: number;
    wide: number;
    noball: number;
    bye: number;
    legBye: number;
  };
}

export interface DeliveryRecord {
  _id: string;
  kind: "BALL" | "SET_BATTER" | "SET_BOWLER";
  matchId: string;
  inningsNo: number;
  phase?: "GIRLS" | "BOYS";
  seq: number;
  strikerId?: string;
  nonStrikerId?: string;
  bowlerId?: string;
  legal?: boolean;
  runsOffBat?: number;
  overthrowRuns?: number;
  extras?: {
    type: "NONE" | "WIDE" | "NOBALL" | "BYE" | "LEG_BYE";
    base: number;
    runs: number;
  };
  wicket?: {
    kind: string;
    outBatterId?: string;
    outRole?: "STRIKER" | "NON_STRIKER";
    newBatterEnd?: "STRIKER_END" | "NON_STRIKER_END";
    creditedToBowler?: boolean;
  };
  end?: "STRIKER_END" | "NON_STRIKER_END";
  batterId?: string;
  setAtBall?: number;
  createdAt?: string;
}

export interface MatchBundle {
  tournamentId: string;
  dashboard: TournamentDashboard;
  match: Match;
}
