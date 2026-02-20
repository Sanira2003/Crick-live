"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, KeyRound, LogOut, PlusSquare, ShieldCheck } from "lucide-react";
import toast from "react-hot-toast";
import { useTournaments } from "@/hooks/useData";
import { authTournament } from "@/src/lib/api";
import {
  clearToken,
  getScorerTournamentId,
  getToken,
  setScorerTournamentId,
  setToken,
} from "@/src/lib/auth";

export default function ScorerLoginPage() {
  const router = useRouter();
  const { data: tournaments = [], isLoading, isError, error } = useTournaments();

  const [tournamentId, setTournamentId] = useState("");
  const [pin, setPin] = useState("");
  const [loggingIn, setLoggingIn] = useState(false);
  const [hasToken, setHasToken] = useState(false);

  useEffect(() => {
    if (isError) {
      toast.error(error instanceof Error ? error.message : "Failed to load tournaments");
    }
  }, [isError, error]);

  useEffect(() => {
    const existingToken = getToken();
    const savedTournamentId = getScorerTournamentId();
    setHasToken(Boolean(existingToken));

    if (savedTournamentId && tournaments.some((tournament) => String(tournament._id) === String(savedTournamentId))) {
      setTournamentId(String(savedTournamentId));
      return;
    }

    if (!savedTournamentId && tournaments[0]) {
      setTournamentId(String(tournaments[0]._id));
    }
  }, [tournaments]);

  const selectedTournament = useMemo(
    () => tournaments.find((item) => String(item._id) === String(tournamentId)),
    [tournaments, tournamentId],
  );

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();

    if (!tournamentId.trim()) {
      toast.error("Select a tournament");
      return;
    }
    if (!pin.trim()) {
      toast.error("PIN is required");
      return;
    }

    setLoggingIn(true);
    const loadingToast = toast.loading("Verifying PIN...");

    try {
      const auth = await authTournament(tournamentId.trim(), pin.trim());
      setToken(auth.token);
      setScorerTournamentId(auth.tournamentId);
      toast.success("Scorer login successful");
      router.push(`/scorer/tournaments/${auth.tournamentId}`);
    } catch (requestError) {
      toast.error(requestError instanceof Error ? requestError.message : "Login failed");
    } finally {
      toast.dismiss(loadingToast);
      setLoggingIn(false);
    }
  }

  function logout() {
    clearToken();
    setHasToken(false);
    toast.success("Logged out");
  }

  return (
    <main className="app-shell">
      <section className="mx-auto max-w-xl glass-card">
        <div className="mb-6 flex items-center justify-between">
          <Link href="/" className="btn btn-secondary">
            <ArrowLeft className="h-4 w-4" />
            Home
          </Link>
          {hasToken ? (
            <button className="btn btn-secondary" onClick={logout}>
              <LogOut className="h-4 w-4" />
              Logout
            </button>
          ) : (
            <span className="badge bg-brand-100 text-brand-700">Scorer Portal</span>
          )}
        </div>

        <div className="mb-6">
          <ShieldCheck className="h-10 w-10 text-brand-600" />
          <h1 className="mt-3 text-2xl font-semibold">Tournament PIN Login</h1>
          <p className="subtle mt-1">
            Select tournament and authenticate with PIN to unlock scorer actions.
          </p>
        </div>

        {tournaments.length === 0 && !isLoading ? (
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
            <p className="text-sm text-slate-700">No tournaments available yet.</p>
            <Link href="/scorer/create-tournament" className="btn btn-primary mt-3">
              <PlusSquare className="h-4 w-4" />
              Create Tournament
            </Link>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="mb-1.5 block text-sm font-medium text-slate-700">Tournament</label>
              <select
                className="select"
                value={selectedTournament ? String(selectedTournament._id) : ""}
                onChange={(event) => setTournamentId(event.target.value)}
              >
                <option value="">Select tournament</option>
                {tournaments.map((tournament) => (
                  <option key={String(tournament._id)} value={String(tournament._id)}>
                    {tournament.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1.5 block text-sm font-medium text-slate-700">PIN</label>
              <div className="relative">
                <KeyRound className="pointer-events-none absolute left-3 top-3.5 h-4 w-4 text-slate-400" />
                <input
                  className="field pl-9"
                  type="password"
                  value={pin}
                  onChange={(event) => setPin(event.target.value)}
                  placeholder="Enter tournament PIN"
                  required
                />
              </div>
            </div>

            <button className="btn btn-primary w-full" disabled={loggingIn || isLoading}>
              {loggingIn ? "Signing in..." : "Sign in"}
            </button>

            <div className="text-center">
              <Link href="/scorer/create-tournament" className="text-sm font-medium text-brand-700 hover:underline">
                Create new tournament
              </Link>
            </div>
          </form>
        )}
      </section>
    </main>
  );
}

