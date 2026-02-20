"use client";

import Link from "next/link";
import { useEffect, useMemo } from "react";
import { Eye, ShieldCheck, Radio, ChevronRight, PlusSquare, Lock } from "lucide-react";
import toast from "react-hot-toast";
import { useTournaments } from "@/hooks/useData";
import { formatDateTime } from "@/src/lib/cricket";

export default function HomePage() {
  const { data: tournaments = [], isLoading, isError, error } = useTournaments();

  useEffect(() => {
    if (isError) {
      toast.error(error instanceof Error ? error.message : "Failed to load tournaments");
    }
  }, [isError, error]);

  const [activeTournaments, pastTournaments] = useMemo(() => {
    const active: typeof tournaments = [];
    const past: typeof tournaments = [];

    for (const tournament of tournaments) {
      if (String(tournament.status || "ACTIVE") === "ACTIVE") {
        active.push(tournament);
      } else {
        past.push(tournament);
      }
    }

    return [active, past];
  }, [tournaments]);

  const renderTournamentCard = (tournament: (typeof tournaments)[number]) => (
    <Link
      key={String(tournament._id)}
      href={`/tournaments/${tournament._id}`}
      className="glass-card block transition hover:-translate-y-0.5"
    >
      <div className="flex items-center justify-between gap-4">
        <div className="flex min-w-0 items-center gap-3">
          {tournament.logoUrl ? (
            <img
              src={tournament.logoUrl}
              alt={tournament.name}
              className="h-12 w-12 rounded-xl object-cover ring-1 ring-slate-200"
            />
          ) : (
            <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-brand-100 text-brand-700 ring-1 ring-slate-200">
              {tournament.name.slice(0, 1).toUpperCase()}
            </div>
          )}
          <div className="min-w-0">
            <h2 className="truncate text-lg font-semibold">{tournament.name}</h2>
            <p className="subtle">{formatDateTime(tournament.createdAt)}</p>
          </div>
        </div>
        <ChevronRight className="h-5 w-5 text-slate-400" />
      </div>
    </Link>
  );

  return (
    <main className="app-shell">
      <section className="glass-card animate-rise">
        <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
          <div>
            <p className="subtle mb-2">Softball Cricket Platform</p>
            <h1 className="text-3xl font-semibold tracking-tight md:text-5xl">Cricket Live Desk</h1>
            <p className="mt-3 max-w-2xl text-slate-600">
              Viewer pages are public, scorer actions require PIN auth and write directly to the Express API.
            </p>
          </div>
          <div className="badge bg-brand-100 text-brand-700">
            <Radio className="h-3.5 w-3.5" />
            Real-time updates
          </div>
        </div>

        <div className="mt-6 grid gap-3 sm:grid-cols-3">
          <Link href="/scorer" className="btn btn-primary w-full">
            <ShieldCheck className="h-4 w-4" />
            Open Scorer Portal
          </Link>
          <Link href="/scorer/create-tournament" className="btn btn-accent w-full">
            <PlusSquare className="h-4 w-4" />
            Create Tournament
          </Link>
          <Link href="#tournaments" className="btn btn-secondary w-full">
            <Eye className="h-4 w-4" />
            Browse Tournaments
          </Link>
        </div>
        <div className="mt-3">
          <Link href="/admin/login" className="btn btn-secondary w-full sm:w-auto">
            <Lock className="h-4 w-4" />
            Super Admin
          </Link>
        </div>
      </section>

      <section id="tournaments" className="mt-6 space-y-4">
        <div>
          <h2 className="section-title">Active Tournaments</h2>
          <p className="subtle mt-1">Live and ongoing competitions</p>
        </div>

        {isLoading ? <div className="glass-card">Loading tournaments...</div> : null}
        {activeTournaments.map(renderTournamentCard)}
        {!isLoading && activeTournaments.length === 0 ? (
          <div className="glass-card text-slate-600">No active tournaments found.</div>
        ) : null}
      </section>

      <section className="mt-6 space-y-4">
        <div>
          <h2 className="section-title">Past Tournaments</h2>
          <p className="subtle mt-1">Completed or archived competitions</p>
        </div>

        {pastTournaments.map(renderTournamentCard)}
        {!isLoading && pastTournaments.length === 0 ? (
          <div className="glass-card text-slate-600">No past tournaments yet.</div>
        ) : null}
      </section>
    </main>
  );
}
