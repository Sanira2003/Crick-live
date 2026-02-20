"use client";

import { FormEvent, useEffect, useState } from "react";
import Link from "next/link";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, RefreshCw, ShieldCheck, Trash2 } from "lucide-react";
import toast from "react-hot-toast";
import { useAdminTournaments } from "@/hooks/useData";
import { adminLogin, deleteAdminTournament } from "@/src/lib/api";
import {
  clearSuperAdminToken,
  getSuperAdminToken,
  setSuperAdminToken,
} from "@/src/lib/auth";
import { formatDateTime } from "@/src/lib/cricket";
import { queryKeys } from "@/src/lib/query-keys";
import { confirmWithToast } from "@/src/lib/toast-confirm";

type AdminTournamentRow = {
  _id: string;
  name: string;
  createdAt?: string;
  teamsCount?: number;
  matchesCount?: number;
};

export default function SuperAdminPage() {
  const queryClient = useQueryClient();
  const [pin, setPin] = useState("");
  const [token, setToken] = useState<string | null>(null);
  const [loggingIn, setLoggingIn] = useState(false);

  useEffect(() => {
    setToken(getSuperAdminToken());
  }, []);

  const {
    data: tournaments = [],
    isLoading,
    isError,
    error,
  } = useAdminTournaments(token || undefined);

  useEffect(() => {
    if (!isError) return;
    toast.error(error instanceof Error ? error.message : "Failed to load tournaments");
  }, [isError, error]);

  async function onLogin(event: FormEvent) {
    event.preventDefault();
    if (!pin.trim()) {
      toast.error("PIN is required");
      return;
    }

    setLoggingIn(true);
    const loading = toast.loading("Signing in...");
    try {
      const auth = await adminLogin(pin.trim());
      setSuperAdminToken(auth.token);
      setToken(auth.token);
      setPin("");
      toast.success("Super admin login successful");
      await queryClient.invalidateQueries({ queryKey: queryKeys.adminTournaments(auth.token) });
    } catch (requestError) {
      toast.error(requestError instanceof Error ? requestError.message : "Login failed");
    } finally {
      toast.dismiss(loading);
      setLoggingIn(false);
    }
  }

  async function refresh() {
    if (!token) return;
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: queryKeys.adminTournaments(token) }),
      queryClient.invalidateQueries({ queryKey: queryKeys.tournaments }),
    ]);
  }

  async function onDeleteTournament(tournament: AdminTournamentRow) {
    if (!token) return;

    const confirmed = await confirmWithToast({
      message: `Delete tournament "${tournament.name}" and all teams/matches/deliveries?`,
      confirmText: "Delete",
      cancelText: "Cancel",
    });
    if (!confirmed) return;

    const loading = toast.loading("Deleting tournament...");
    try {
      await deleteAdminTournament(String(tournament._id), token);
      toast.success("Tournament deleted");
      await refresh();
    } catch (requestError) {
      toast.error(requestError instanceof Error ? requestError.message : "Delete failed");
    } finally {
      toast.dismiss(loading);
    }
  }

  function logout() {
    clearSuperAdminToken();
    setToken(null);
    toast.success("Logged out");
  }

  if (!token) {
    return (
      <main className="app-shell">
        <section className="mx-auto max-w-lg glass-card">
          <div className="mb-6 flex items-center justify-between">
            <Link href="/" className="btn btn-secondary">
              <ArrowLeft className="h-4 w-4" />
              Home
            </Link>
            <span className="badge bg-brand-100 text-brand-700">Super Admin</span>
          </div>

          <ShieldCheck className="h-10 w-10 text-brand-600" />
          <h1 className="mt-3 text-2xl font-semibold">Super Admin Login</h1>
          <p className="subtle mt-1">Enter super admin PIN to manage tournaments.</p>

          <form onSubmit={onLogin} className="mt-5 space-y-4">
            <input
              className="field"
              type="password"
              value={pin}
              onChange={(event) => setPin(event.target.value)}
              placeholder="Super admin PIN"
              required
            />
            <button className="btn btn-primary w-full" disabled={loggingIn}>
              {loggingIn ? "Signing in..." : "Sign In"}
            </button>
          </form>
        </section>
      </main>
    );
  }

  return (
    <main className="app-shell">
      <section className="glass-card">
        <div className="flex flex-wrap items-center gap-2">
          <Link href="/" className="btn btn-secondary">
            <ArrowLeft className="h-4 w-4" />
            Home
          </Link>
          <button className="btn btn-secondary" onClick={refresh}>
            <RefreshCw className="h-4 w-4" />
            Refresh
          </button>
          <button className="btn btn-secondary" onClick={logout}>
            Logout
          </button>
        </div>
        <h1 className="mt-4 text-3xl font-semibold">Super Admin Dashboard</h1>
        <p className="subtle mt-1">List and delete any tournament.</p>
      </section>

      <section className="mt-4 grid gap-3">
        {isLoading ? <div className="glass-card">Loading tournaments...</div> : null}

        {(tournaments as AdminTournamentRow[]).map((tournament) => (
          <article key={String(tournament._id)} className="glass-card">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-xl font-semibold">{tournament.name}</h2>
                <p className="subtle mt-1">Created: {formatDateTime(tournament.createdAt)}</p>
                <p className="subtle">
                  Teams: {Number(tournament.teamsCount || 0)} | Matches: {Number(tournament.matchesCount || 0)}
                </p>
              </div>
              <button className="btn btn-danger" onClick={() => onDeleteTournament(tournament)}>
                <Trash2 className="h-4 w-4" />
                Delete
              </button>
            </div>
          </article>
        ))}

        {!isLoading && (tournaments as AdminTournamentRow[]).length === 0 ? (
          <div className="glass-card text-slate-600">No tournaments found.</div>
        ) : null}
      </section>
    </main>
  );
}
