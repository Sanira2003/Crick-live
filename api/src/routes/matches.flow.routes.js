import express from "express";
import {
  getMatchById,
  postStartInnings,
  postToss,
} from "../controllers/matchFlow.controller.js";
import { requireMatchTournamentAuth } from "../middleware/auth.middleware.js";

const router = express.Router();

router.get("/:matchId", getMatchById);
router.post("/:matchId/toss", requireMatchTournamentAuth, postToss);
router.post(
  "/:matchId/start-innings",
  requireMatchTournamentAuth,
  postStartInnings,
);

export default router;
