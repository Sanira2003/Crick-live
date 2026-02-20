import express from "express";
import { postSetBatter } from "../controllers/batter.controller.js";
import { requireMatchTournamentAuth } from "../middleware/auth.middleware.js";

const router = express.Router();
router.post("/:matchId/set-batter", requireMatchTournamentAuth, postSetBatter);

export default router;
