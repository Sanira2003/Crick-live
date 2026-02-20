import mongoose, { Model, Schema } from "mongoose";

export interface ITeamPlayer {
  _id?: string;
  name: string;
}

export interface ITeam {
  _id?: string;
  tournamentId: string;
  name: string;
  logoUrl: string;
  players: ITeamPlayer[];
  isDeleted: boolean;
  deletedAt?: Date | null;
  createdAt?: Date;
  updatedAt?: Date;
}

const TeamPlayerSchema = new Schema<ITeamPlayer>(
  {
    name: {
      type: String,
      required: true,
      trim: true,
    },
  },
  { _id: true },
);

const TeamSchema = new Schema<ITeam>(
  {
    tournamentId: {
      type: String,
      required: true,
      index: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
    },
    logoUrl: {
      type: String,
      required: true,
      trim: true,
    },
    players: {
      type: [TeamPlayerSchema],
      default: [],
    },
    isDeleted: {
      type: Boolean,
      default: false,
    },
    deletedAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
  },
);

TeamSchema.index({ tournamentId: 1, name: 1, isDeleted: 1 }, { unique: true });

const Team: Model<ITeam> =
  mongoose.models.Team || mongoose.model<ITeam>("Team", TeamSchema);

export default Team;
