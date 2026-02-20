import mongoose, { Model, Schema } from "mongoose";

export interface IMatch {
  _id?: string;
  tournamentId: string;
  teamAId: string;
  teamBId: string;
  overs: number;
  ballsPerOver: number;
  status: "UPCOMING" | "LIVE" | "INNINGS_BREAK" | "COMPLETED";
  tossWinnerTeamId?: string;
  tossDecision?: "BAT" | "BOWL";
  inningsSetups: unknown;
  deliveries: unknown[];
  strikerOverrides: unknown[];
  bowlerOverrides: unknown[];
  snapshot: unknown;
  result?: unknown;
  startedAt?: Date | null;
  completedAt?: Date | null;
  createdAt?: Date;
  updatedAt?: Date;
}

const MatchSchema = new Schema<IMatch>(
  {
    tournamentId: {
      type: String,
      required: true,
      index: true,
    },
    teamAId: {
      type: String,
      required: true,
      index: true,
    },
    teamBId: {
      type: String,
      required: true,
      index: true,
    },
    overs: {
      type: Number,
      required: true,
      min: 1,
      max: 50,
    },
    ballsPerOver: {
      type: Number,
      required: true,
      min: 4,
      max: 8,
    },
    status: {
      type: String,
      enum: ["UPCOMING", "LIVE", "INNINGS_BREAK", "COMPLETED"],
      default: "UPCOMING",
      index: true,
    },
    tossWinnerTeamId: {
      type: String,
      default: null,
    },
    tossDecision: {
      type: String,
      enum: ["BAT", "BOWL"],
      default: null,
    },
    inningsSetups: {
      type: Schema.Types.Mixed,
      default: {},
    },
    deliveries: {
      type: [Schema.Types.Mixed],
      default: [],
    },
    strikerOverrides: {
      type: [Schema.Types.Mixed],
      default: [],
    },
    bowlerOverrides: {
      type: [Schema.Types.Mixed],
      default: [],
    },
    snapshot: {
      type: Schema.Types.Mixed,
      default: {},
    },
    result: {
      type: Schema.Types.Mixed,
      default: null,
    },
    startedAt: {
      type: Date,
      default: null,
    },
    completedAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
  },
);

const Match: Model<IMatch> =
  mongoose.models.Match || mongoose.model<IMatch>("Match", MatchSchema);

export default Match;
