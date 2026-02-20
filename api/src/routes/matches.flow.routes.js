import express from "express";
import { postToss } from "../controllers/matchFlow.controller.js";
import { postStartInnings } from "../controllers/matchFlow.controller.js";
import { requireMatchTournamentAuth } from "../middleware/auth.middleware.js";

const router = express.Router();

router.post("/:matchId/toss", requireMatchTournamentAuth, postToss);
router.post(
  "/:matchId/start-innings",
  requireMatchTournamentAuth,
  postStartInnings,
);

export default router;
