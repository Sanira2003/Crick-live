"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { getScorerTournamentId, getToken } from "@/src/lib/auth";

export function useRequireScorerAuth(redirectTo = "/scorer") {
  const router = useRouter();
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const token = getToken();
    if (!token) {
      router.replace(redirectTo);
      return;
    }

    setReady(true);
  }, [router, redirectTo]);

  return ready;
}

export function useCurrentScorerTournamentId() {
  const [tournamentId, setTournamentId] = useState<string | null>(null);

  useEffect(() => {
    setTournamentId(getScorerTournamentId());
  }, []);

  return tournamentId;
}
