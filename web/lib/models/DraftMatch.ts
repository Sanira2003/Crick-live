import mongoose, { Schema, Model } from "mongoose";
import { IMatch } from "./Match";

export interface IDraftMatch {
  _id?: string;
  matchData: IMatch;
  currentInnings: 1 | 2;
  lastUpdated?: Date;
}

const DraftMatchSchema = new Schema<IDraftMatch>(
  {
    matchData: {
      type: Schema.Types.Mixed,
      required: true,
    },
    currentInnings: {
      type: Number,
      enum: [1, 2],
      default: 1,
    },
    lastUpdated: {
      type: Date,
      default: Date.now,
    },
  },
  {
    timestamps: true,
  },
);

const DraftMatch: Model<IDraftMatch> =
  mongoose.models.DraftMatch ||
  mongoose.model<IDraftMatch>("DraftMatch", DraftMatchSchema);

export default DraftMatch;
