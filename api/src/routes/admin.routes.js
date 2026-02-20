import express from "express";
import {
  deleteAdminTournament,
  getAdminTournaments,
  postAdminAuth,
} from "../controllers/admin.controller.js";
import { requireSuperAdmin } from "../middleware/auth.middleware.js";

const router = express.Router();

router.post("/auth", postAdminAuth);
router.post("/login", postAdminAuth);
router.get("/tournaments", requireSuperAdmin, getAdminTournaments);
router.delete("/tournaments/:tournamentId", requireSuperAdmin, deleteAdminTournament);

export default router;
