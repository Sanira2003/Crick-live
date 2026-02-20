import "dotenv/config";
import express from "express";
import cors from "cors";
import http from "http";
import path from "node:path";
import { getDb } from "./db.js";
import tournamentsRoutes from "./routes/tournaments.routes.js";
import adminRoutes from "./routes/admin.routes.js";
import uploadsRoutes from "./routes/uploads.routes.js";
import matchFlowRoutes from "./routes/matches.flow.routes.js";
import ballRoutes from "./routes/ball.routes.js";
import batterRoutes from "./routes/batter.routes.js";
import bowlerRoutes from "./routes/bowler.routes.js";
import inningsRoutes from "./routes/innings.routes.js";
import { initSocket } from "./socket.js";

if (!process.env.JWT_SECRET) {
  throw new Error("Missing JWT_SECRET. Server cannot start without JWT_SECRET.");
}

const app = express();
app.use(express.json());

app.use(
  cors({
    origin: process.env.CLIENT_ORIGIN,
    credentials: true,
  }),
);
app.use("/uploads/local", express.static(path.join(process.cwd(), "public", "uploads")));

app.get("/health", async (_req, res) => {
  try {
    const db = await getDb();
    await db.command({ ping: 1 });
    res.json({ ok: true, service: "api", db: "connected" });
  } catch (e) {
    res
      .status(500)
      .json({ ok: false, service: "api", db: "error", message: e.message });
  }
});

// -----
app.use("/tournaments", tournamentsRoutes);
app.use("/admin", adminRoutes);
app.use("/uploads", uploadsRoutes);
app.use("/matches", matchFlowRoutes);
app.use("/matches", ballRoutes);
app.use("/matches", batterRoutes);
app.use("/matches", bowlerRoutes);
app.use("/matches", inningsRoutes);
// -----

app.use((err, _req, res, _next) => {
  console.error(err);
  res.status(500).json({ ok: false, message: err.message || "Server error" });
});

const server = http.createServer(app);
initSocket(server, process.env.CLIENT_ORIGIN);

const PORT = Number(process.env.PORT || 4000);
server.listen(PORT, () => {
  console.log(`API running on http://localhost:${PORT}`);
});
