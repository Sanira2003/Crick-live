import express from "express";
import { postSetBowler } from "../controllers/bowler.controller.js";
import { requireMatchTournamentAuth } from "../middleware/auth.middleware.js";

const router = express.Router();
router.post("/:matchId/set-bowler", requireMatchTournamentAuth, postSetBowler);

export default router;
