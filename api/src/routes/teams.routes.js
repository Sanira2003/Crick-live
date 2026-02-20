import express from "express";
import {
  getTeams,
  postTeam,
  patchTeam,
  deleteTeam,
} from "../controllers/teams.controller.js";
import {
  requireTournamentAuth,
  requireTournamentParamAuth,
} from "../middleware/auth.middleware.js";

const router = express.Router({ mergeParams: true });

router.get("/", getTeams);
router.post(
  "/",
  requireTournamentAuth,
  requireTournamentParamAuth("tournamentId"),
  postTeam,
);

router.patch(
  "/:teamId",
  requireTournamentAuth,
  requireTournamentParamAuth("tournamentId"),
  patchTeam,
);
router.delete(
  "/:teamId",
  requireTournamentAuth,
  requireTournamentParamAuth("tournamentId"),
  deleteTeam,
);

export default router;
