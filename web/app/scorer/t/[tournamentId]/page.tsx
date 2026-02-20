import { redirect } from "next/navigation";

export default async function LegacyScorerTournamentRedirect({
  params,
}: {
  params: Promise<{ tournamentId: string }>;
}) {
  const resolved = await params;
  redirect(`/scorer/tournaments/${resolved.tournamentId}`);
}
