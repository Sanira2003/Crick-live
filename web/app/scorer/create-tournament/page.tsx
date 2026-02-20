"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, ImagePlus, Trash2 } from "lucide-react";
import toast from "react-hot-toast";
import { createTournament, uploadImage } from "@/src/lib/api";
import { setOwnerKey } from "@/src/lib/auth";

export default function CreateTournamentPage() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [pin, setPin] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const previewUrl = useMemo(() => {
    if (!file) return "";
    return URL.createObjectURL(file);
  }, [file]);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (!name.trim()) {
      toast.error("Tournament name is required");
      return;
    }
    if (!pin.trim() || pin.trim().length < 4) {
      toast.error("PIN must be at least 4 characters");
      return;
    }

    setSubmitting(true);
    const loading = toast.loading("Creating tournament...");

    try {
      let logoUrl: string | undefined;
      if (file) {
        const upload = await uploadImage(file);
        if (!upload?.url) {
          throw new Error("Image upload failed");
        }
        logoUrl = upload.url;
      }

      const created = await createTournament({
        name: name.trim(),
        scorerPin: pin.trim(),
        logoUrl,
      });

      if (created?.ownerKey) {
        setOwnerKey(String(created._id), created.ownerKey);
      }

      toast.success("Tournament created");
      router.push("/scorer");
    } catch (requestError) {
      toast.error(requestError instanceof Error ? requestError.message : "Failed to create tournament");
    } finally {
      toast.dismiss(loading);
      setSubmitting(false);
    }
  }

  return (
    <main className="app-shell">
      <section className="mx-auto max-w-2xl glass-card">
        <div className="mb-5 flex items-center justify-between">
          <Link href="/scorer" className="btn btn-secondary">
            <ArrowLeft className="h-4 w-4" />
            Back
          </Link>
          <span className="badge bg-brand-100 text-brand-700">Create Tournament</span>
        </div>

        <h1 className="text-2xl font-semibold">New Tournament</h1>
        <p className="subtle mt-1">Create a tournament with PIN and optional logo.</p>

        <form onSubmit={onSubmit} className="mt-5 space-y-4">
          <div>
            <label className="mb-1.5 block text-sm font-medium text-slate-700">Tournament Name</label>
            <input
              className="field"
              placeholder="My Softball Cup"
              value={name}
              onChange={(event) => setName(event.target.value)}
              required
            />
          </div>

          <div>
            <label className="mb-1.5 block text-sm font-medium text-slate-700">PIN</label>
            <input
              className="field"
              type="password"
              placeholder="At least 4 digits"
              value={pin}
              onChange={(event) => setPin(event.target.value)}
              minLength={4}
              required
            />
          </div>

          <div>
            <label className="mb-1.5 block text-sm font-medium text-slate-700">Tournament Logo (Optional)</label>
            <label className="btn btn-secondary cursor-pointer">
              <ImagePlus className="h-4 w-4" />
              Choose Image
              <input
                className="hidden"
                type="file"
                accept="image/*"
                onChange={(event) => {
                  const selected = event.target.files?.[0] || null;
                  setFile(selected);
                }}
              />
            </label>

            {previewUrl ? (
              <div className="mt-3 flex items-center gap-3">
                <img
                  src={previewUrl}
                  alt="Tournament logo preview"
                  className="h-20 w-20 rounded-xl object-cover ring-1 ring-slate-200"
                />
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setFile(null)}
                >
                  <Trash2 className="h-4 w-4" />
                  Remove
                </button>
              </div>
            ) : null}
          </div>

          <button className="btn btn-primary" disabled={submitting}>
            {submitting ? "Creating..." : "Create Tournament"}
          </button>
        </form>
      </section>
    </main>
  );
}

