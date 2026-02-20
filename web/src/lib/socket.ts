import { io, type Socket } from "socket.io-client";
import type { Match } from "@/src/lib/types";

const SOCKET_URL = process.env.NEXT_PUBLIC_SOCKET_URL || "http://localhost:4000";

let socketInstance: Socket | null = null;

export function getSocket(): Socket {
  if (typeof window === "undefined") {
    throw new Error("Socket is only available in the browser");
  }

  if (!socketInstance) {
    socketInstance = io(SOCKET_URL, {
      transports: ["websocket"],
      autoConnect: true,
    });
  }

  return socketInstance;
}

export function joinTournament(tournamentId: string): void {
  if (!tournamentId) return;
  const socket = getSocket();
  socket.emit("joinTournament", { tournamentId });
}

export function joinMatch(matchId: string): void {
  if (!matchId) return;
  const socket = getSocket();
  socket.emit("joinMatch", { matchId });
}

export function onMatchUpdated(cb: (match: Match) => void): () => void {
  const socket = getSocket();
  socket.on("matchUpdated", cb);
  return () => {
    socket.off("matchUpdated", cb);
  };
}

export function onTournamentUpdated(
  cb: (payload: { tournamentId: string; changed?: string; matchId?: string; status?: string }) => void,
): () => void {
  const socket = getSocket();
  socket.on("tournamentUpdated", cb);
  return () => {
    socket.off("tournamentUpdated", cb);
  };
}
