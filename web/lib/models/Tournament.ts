import mongoose, { Model, Schema } from "mongoose";

export interface ITournament {
  _id?: string;
  name: string;
  logoUrl: string;
  status: "DRAFT" | "ACTIVE" | "ARCHIVED";
  createdAt?: Date;
  updatedAt?: Date;
}

const TournamentSchema = new Schema<ITournament>(
  {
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
    status: {
      type: String,
      enum: ["DRAFT", "ACTIVE", "ARCHIVED"],
      default: "DRAFT",
      index: true,
    },
  },
  {
    timestamps: true,
  },
);

const Tournament: Model<ITournament> =
  mongoose.models.Tournament ||
  mongoose.model<ITournament>("Tournament", TournamentSchema);

export default Tournament;
