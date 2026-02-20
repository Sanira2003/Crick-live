"use client";

import { FormEvent, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, ShieldCheck } from "lucide-react";
import toast from "react-hot-toast";
import { adminLogin } from "@/src/lib/api";
import { setSuperAdminToken } from "@/src/lib/auth";

export default function AdminLoginPage() {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (!password.trim()) {
      toast.error("Password is required");
      return;
    }

    setSubmitting(true);
    const loading = toast.loading("Signing in...");
    try {
      const auth = await adminLogin(password.trim());
      setSuperAdminToken(auth.token);
      toast.success("Admin login successful");
      router.push("/admin");
    } catch (requestError) {
      toast.error(requestError instanceof Error ? requestError.message : "Admin login failed");
    } finally {
      toast.dismiss(loading);
      setSubmitting(false);
    }
  }

  return (
    <main className="app-shell">
      <section className="mx-auto max-w-lg glass-card">
        <div className="mb-6 flex items-center justify-between">
          <Link href="/" className="btn btn-secondary">
            <ArrowLeft className="h-4 w-4" />
            Home
          </Link>
          <span className="badge bg-brand-100 text-brand-700">Admin</span>
        </div>

        <ShieldCheck className="h-10 w-10 text-brand-600" />
        <h1 className="mt-3 text-2xl font-semibold">Admin Login</h1>
        <p className="subtle mt-1">Enter admin password to manage all tournaments.</p>

        <form onSubmit={onSubmit} className="mt-5 space-y-4">
          <input
            className="field"
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            placeholder="Admin password"
            required
          />
          <button className="btn btn-primary w-full" disabled={submitting}>
            {submitting ? "Signing in..." : "Sign In"}
          </button>
        </form>
      </section>
    </main>
  );
}

