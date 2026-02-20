import express from "express";
import {
  deleteAdminTournament,
  getAdminTournaments,
  postAdminLogin,
} from "../controllers/admin.controller.js";
import { requireSuperAdmin } from "../middleware/auth.middleware.js";

const router = express.Router();

router.post("/login", postAdminLogin);
router.get("/tournaments", requireSuperAdmin, getAdminTournaments);
router.delete("/tournaments/:tournamentId", requireSuperAdmin, deleteAdminTournament);

export default router;
