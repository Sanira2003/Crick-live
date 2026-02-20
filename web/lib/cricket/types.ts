export const MATCH_STATUS = [
  "UPCOMING",
  "LIVE",
  "INNINGS_BREAK",
  "COMPLETED",
] as const;

export type MatchStatus = (typeof MATCH_STATUS)[number];

export const EXTRAS_TYPES = ["NONE", "WIDE", "NOBALL"] as const;
export type ExtrasType = (typeof EXTRAS_TYPES)[number];

export const WICKET_TYPES = [
  "RUN_OUT",
  "BOWLED",
  "CAUGHT",
  "LBW",
  "STUMPED",
  "HIT_WICKET",
] as const;

export type WicketType = (typeof WICKET_TYPES)[number];

export const RUNOUT_ENDS = ["STRIKER_END", "NON_STRIKER_END"] as const;
export type RunoutEnd = (typeof RUNOUT_ENDS)[number];

export interface MatchConfig {
  overs: number;
  ballsPerOver: number;
  teamAId: string;
  teamBId: string;
}

export interface InningsSetup {
  inningsNo: 1 | 2;
  battingTeamId: string;
  bowlingTeamId: string;
  battingPlayerIds: string[];
  bowlingPlayerIds: string[];
  strikerId: string;
  nonStrikerId: string;
  currentBowlerId: string;
}

export interface DeliveryExtras {
  type: ExtrasType;
  extraRuns: number;
  runsCompleted: number;
}

export interface DeliveryWicket {
  isWicket: boolean;
  type: WicketType;
  playerOutId: string;
  runoutEnd?: RunoutEnd;
  runsCompleted?: number;
}

export interface DeliveryEvent {
  seq: number;
  inningsNo: 1 | 2;
  runsOffBat: number;
  extras: DeliveryExtras;
  wicket?: DeliveryWicket;
  newBatterId?: string;
  strikerId?: string;
  nonStrikerId?: string;
  bowlerId?: string;
}

export interface StrikerOverride {
  inningsNo: 1 | 2;
  strikerId: string;
  nonStrikerId: string;
}

export interface BowlerOverride {
  inningsNo: 1 | 2;
  bowlerId: string;
}

export interface BatsmanInningsStats {
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  strikeRate: number;
  isOut: boolean;
  dismissalType?: WicketType;
}

export interface BowlerInningsStats {
  balls: number;
  overs: string;
  runs: number;
  wickets: number;
  economy: number;
}

export interface BallSummary {
  seq: number;
  inningsNo: 1 | 2;
  label: string;
  isLegal: boolean;
  totalRuns: number;
  wicket: boolean;
}

export interface InningsSnapshot {
  inningsNo: 1 | 2;
  started: boolean;
  completed: boolean;
  completionReason?: "OVERS_COMPLETED" | "ALL_OUT" | "TARGET_CHASED";
  battingTeamId?: string;
  bowlingTeamId?: string;
  runs: number;
  wickets: number;
  legalBalls: number;
  overs: string;
  target?: number;
  ballsRemaining?: number;
  requiredRuns?: number;
  requiredRate?: number;
  strikerId?: string;
  nonStrikerId?: string;
  currentBowlerId?: string;
  needsBowlerChange: boolean;
  batsmanStats: Record<string, BatsmanInningsStats>;
  bowlerStats: Record<string, BowlerInningsStats>;
  dismissedPlayerIds: string[];
  battingPlayerIds: string[];
  bowlingPlayerIds: string[];
  lastSixBalls: BallSummary[];
  lastOverBalls: BallSummary[];
}

export interface MatchResult {
  winnerTeamId: string | null;
  marginText: string;
}

export interface MatchStateSnapshot {
  status: MatchStatus;
  currentInningsNo: 1 | 2 | null;
  innings1: InningsSnapshot;
  innings2: InningsSnapshot;
  result?: MatchResult;
  deliveriesCount: number;
  nextSeq: number;
}

export interface ReplayInput {
  config: MatchConfig;
  inningsSetups: Partial<Record<1 | 2, InningsSetup>>;
  deliveries: DeliveryEvent[];
  strikerOverrides?: StrikerOverride[];
  bowlerOverrides?: BowlerOverride[];
}
