import { io } from "socket.io-client";

const initialMatchId = process.argv[2] || null;
const initialTournamentId = process.argv[3] || null;
const baseUrl = process.env.API_BASE || "http://localhost:4000";

const counts = {
  socketConnected: 0,
  matchUpdated: 0,
  tournamentUpdated: 0,
};

const seenChanges = [];

const socket = io(baseUrl, {
  transports: ["websocket"],
  timeout: 8000,
});

function joinRooms(matchId, tournamentId) {
  if (matchId) {
    socket.emit("joinMatch", { matchId });
    console.log(`JOINED match:${matchId}`);
  }
  if (tournamentId) {
    socket.emit("joinTournament", { tournamentId });
    console.log(`JOINED tournament:${tournamentId}`);
  }
}

socket.on("connect", () => {
  counts.socketConnected += 1;
  console.log(`SOCKET_CONNECTED ${socket.id}`);
  if (initialMatchId || initialTournamentId) {
    joinRooms(initialMatchId, initialTournamentId);
  }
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
  seenChanges.push(payload?.changed ?? "null");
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
  console.log(`CHANGED ${JSON.stringify(seenChanges)}`);
  socket.close();
  setTimeout(() => process.exit(0), 50);
}

process.stdin.setEncoding("utf8");
let stdinBuffer = "";
process.stdin.on("data", (chunk) => {
  stdinBuffer += chunk;
  while (stdinBuffer.includes("\n")) {
    const idx = stdinBuffer.indexOf("\n");
    const line = stdinBuffer.slice(0, idx).trim();
    stdinBuffer = stdinBuffer.slice(idx + 1);
    if (!line) continue;

    if (line.startsWith("JOIN ")) {
      const [, matchId, tournamentId] = line.split(/\s+/);
      joinRooms(matchId || null, tournamentId || null);
      continue;
    }

    if (line.startsWith("JOIN_TOURNAMENT ")) {
      const [, tournamentId] = line.split(/\s+/);
      joinRooms(null, tournamentId || null);
      continue;
    }

    if (line.startsWith("JOIN_MATCH ")) {
      const [, matchId] = line.split(/\s+/);
      joinRooms(matchId || null, null);
      continue;
    }
  }
});

process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
