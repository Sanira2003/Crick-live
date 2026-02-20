import express from "express";
import teamsRoutes from "./teams.routes.js";
import matchesRoutes from "./matches.routes.js";

import {
  deleteTournament,
  getTournaments,
  getTournamentDashboard,
  postTournament,
  postTournamentAuth,
} from "../controllers/tournaments.controller.js";
import {
  requireTournamentAuth,
  requireTournamentParamAuth,
} from "../middleware/auth.middleware.js";

const router = express.Router();

router.get("/", getTournaments);
router.post("/", postTournament);
router.post("/:tournamentId/auth", postTournamentAuth);
router.delete(
  "/:tournamentId",
  requireTournamentAuth,
  requireTournamentParamAuth("tournamentId"),
  deleteTournament,
);
router.get("/:tournamentId/dashboard", getTournamentDashboard);
router.use("/:tournamentId/teams", teamsRoutes);
router.use("/:tournamentId/matches", matchesRoutes);

export default router;
