import { io } from "socket.io-client";

const matchId = process.argv[2];

if (!matchId) {
  console.error("Usage: node socket-test.js <matchId>");
  process.exit(1);
}

const socket = io("http://localhost:4000", {
  transports: ["websocket"],
});

socket.on("connect", () => {
  console.log(`connected ${socket.id}`);
  socket.emit("joinMatch", { matchId });
  console.log(`joined match:${matchId}`);
});

socket.on("connect_error", (err) => {
  console.error(`connect_error ${err.message}`);
});

socket.on("matchUpdated", (match) => {
  const state = match?.currentState || {};
  console.log(
    [
      "matchUpdated",
      `id=${match?._id ?? "null"}`,
      `status=${match?.status ?? "null"}`,
      `inningsNo=${state?.inningsNo ?? "null"}`,
      `runs=${state?.runs ?? "null"}`,
      `wickets=${state?.wickets ?? "null"}`,
      `balls=${state?.balls ?? "null"}`,
      `awaitingBowler=${state?.awaitingBowler ?? "null"}`,
      `awaiting=${JSON.stringify(state?.awaiting ?? null)}`,
    ].join(" "),
  );
});

socket.on("disconnect", (reason) => {
  console.log(`disconnect ${reason}`);
});
