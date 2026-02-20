import express from "express";
import { getMatches, postMatch } from "../controllers/matches.controller.js";
import {
  requireTournamentAuth,
  requireTournamentParamAuth,
} from "../middleware/auth.middleware.js";

const router = express.Router({ mergeParams: true });

router.get("/", getMatches);
router.post(
  "/",
  requireTournamentAuth,
  requireTournamentParamAuth("tournamentId"),
  postMatch,
);

export default router;
