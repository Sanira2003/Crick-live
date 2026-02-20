import express from "express";
import { postStartInnings2 } from "../controllers/innings.controller.js";
import { requireMatchTournamentAuth } from "../middleware/auth.middleware.js";

const router = express.Router();

router.post(
  "/:matchId/start-innings-2",
  requireMatchTournamentAuth,
  postStartInnings2,
);

export default router;
