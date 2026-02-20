import express from "express";
import {
  postBall,
  postUndo,
  getDeliveries,
} from "../controllers/ball.controller.js";
import { requireMatchTournamentAuth } from "../middleware/auth.middleware.js";

const router = express.Router();

router.get("/:matchId/deliveries", getDeliveries);
router.post("/:matchId/ball", requireMatchTournamentAuth, postBall);
router.post("/:matchId/undo", requireMatchTournamentAuth, postUndo);

export default router;
