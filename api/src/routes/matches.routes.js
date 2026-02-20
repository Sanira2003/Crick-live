import express from "express";
import {
  deleteMatch,
  getMatches,
  postMatch,
} from "../controllers/matches.controller.js";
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
router.delete(
  "/:matchId",
  requireTournamentAuth,
  requireTournamentParamAuth("tournamentId"),
  deleteMatch,
);

export default router;
