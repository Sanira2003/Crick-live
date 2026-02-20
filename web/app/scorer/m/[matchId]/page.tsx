import { redirect } from "next/navigation";

export default async function LegacyScorerMatchRedirect({
  params,
}: {
  params: Promise<{ matchId: string }>;
}) {
  const resolved = await params;
  redirect(`/scorer/matches/${resolved.matchId}`);
}
