import { Server } from "socket.io";

let io = null;

export function initSocket(httpServer, clientOrigin) {
  if (io) return io;

  io = new Server(httpServer, {
    cors: {
      origin: clientOrigin,
      methods: ["GET", "POST", "PATCH", "DELETE"],
      credentials: true,
    },
  });

  io.on("connection", (socket) => {
    socket.on("joinMatch", ({ matchId }) => {
      if (!matchId) return;
      socket.join(`match:${matchId}`);
    });

    socket.on("leaveMatch", ({ matchId }) => {
      if (!matchId) return;
      socket.leave(`match:${matchId}`);
    });

    socket.on("joinTournament", ({ tournamentId }) => {
      if (!tournamentId) return;
      socket.join(`tournament:${tournamentId}`);
    });

    socket.on("leaveTournament", ({ tournamentId }) => {
      if (!tournamentId) return;
      socket.leave(`tournament:${tournamentId}`);
    });
  });

  return io;
}

export function emitMatchUpdate(match) {
  if (!io || !match?._id) return;

  const matchId = String(match._id);
  io.to(`match:${matchId}`).emit("matchUpdated", match);
}

export function emitTournamentUpdated(tournamentId, payload = {}) {
  if (!io || !tournamentId) return;
  io.to(`tournament:${tournamentId}`).emit("tournamentUpdated", {
    tournamentId: String(tournamentId),
    ...payload,
  });
}

export function emitGlobalTournamentUpdated(payload = {}) {
  if (!io) return;
  io.emit("tournamentUpdated", payload);
}
