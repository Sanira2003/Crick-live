import { redirect } from "next/navigation";

export default async function LegacyViewerTournamentRedirect({
  params,
}: {
  params: Promise<{ tournamentId: string }>;
}) {
  const resolved = await params;
  redirect(`/tournaments/${resolved.tournamentId}`);
}
