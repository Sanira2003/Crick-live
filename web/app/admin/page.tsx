"use client";

import { useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, RefreshCw, Trash2 } from "lucide-react";
import toast from "react-hot-toast";
import { useAdminTournaments } from "@/hooks/useData";
import { deleteAdminTournament } from "@/src/lib/api";
import { clearSuperAdminToken, getSuperAdminToken } from "@/src/lib/auth";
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

export default function AdminDashboardPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const adminToken = getSuperAdminToken();

  const {
    data: tournaments = [],
    isLoading,
    isError,
    error,
  } = useAdminTournaments(adminToken || undefined);

  useEffect(() => {
    if (!adminToken) {
      router.replace("/admin/login");
      return;
    }
    if (isError) {
      toast.error(error instanceof Error ? error.message : "Failed to load tournaments");
    }
  }, [adminToken, router, isError, error]);

  if (!adminToken) {
    return <main className="app-shell">Checking admin session...</main>;
  }

  async function refresh() {
    if (!adminToken) return;
    await queryClient.invalidateQueries({ queryKey: queryKeys.adminTournaments(adminToken) });
    await queryClient.invalidateQueries({ queryKey: queryKeys.tournaments });
  }

  async function onDeleteTournament(tournament: AdminTournamentRow) {
    if (!adminToken) return;
    const confirmed = await confirmWithToast({
      message: `Delete tournament "${tournament.name}" and all related matches/deliveries?`,
      confirmText: "Delete",
      cancelText: "Cancel",
    });
    if (!confirmed) return;

    const loading = toast.loading("Deleting tournament...");
    try {
      await deleteAdminTournament(String(tournament._id), adminToken);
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
    toast.success("Admin logged out");
    router.push("/admin/login");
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
        <h1 className="mt-4 text-3xl font-semibold">Admin Dashboard</h1>
        <p className="subtle mt-1">Manage all tournaments and delete any tournament.</p>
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
