import { io } from "socket.io-client";

const matchId = process.argv[2];
const tournamentId = process.argv[3];
const baseUrl = process.env.API_BASE || "http://localhost:4000";

if (!matchId || !tournamentId) {
  console.error("Usage: node tests/socket-listener.js <matchId> <tournamentId>");
  process.exit(1);
}

const counts = {
  socketConnected: 0,
  matchUpdated: 0,
  tournamentUpdated: 0,
};

const socket = io(baseUrl, {
  transports: ["websocket"],
  timeout: 8000,
});

socket.on("connect", () => {
  counts.socketConnected += 1;
  console.log(`SOCKET_CONNECTED ${socket.id}`);
  socket.emit("joinMatch", { matchId });
  socket.emit("joinTournament", { tournamentId });
  console.log(`JOINED match:${matchId} tournament:${tournamentId}`);
});

socket.on("matchUpdated", (match) => {
  counts.matchUpdated += 1;
  console.log(
    [
      "MATCH_UPDATED",
      counts.matchUpdated,
      `status=${match?.status ?? "null"}`,
      `inningsNo=${match?.currentState?.inningsNo ?? "null"}`,
      `runs=${match?.currentState?.runs ?? "null"}`,
      `balls=${match?.currentState?.balls ?? "null"}`,
    ].join(" "),
  );
});

socket.on("tournamentUpdated", (payload) => {
  counts.tournamentUpdated += 1;
  console.log(
    `TOURNAMENT_UPDATED ${counts.tournamentUpdated} changed=${payload?.changed ?? "null"}`,
  );
});

socket.on("connect_error", (err) => {
  console.error(`SOCKET_CONNECT_ERROR ${err.message}`);
});

socket.on("disconnect", (reason) => {
  console.log(`SOCKET_DISCONNECT ${reason}`);
});

function shutdown() {
  console.log(`COUNTS ${JSON.stringify(counts)}`);
  socket.close();
  setTimeout(() => process.exit(0), 50);
}

process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
