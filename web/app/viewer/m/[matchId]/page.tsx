import { redirect } from "next/navigation";

export default async function LegacyViewerMatchRedirect({
  params,
}: {
  params: Promise<{ matchId: string }>;
}) {
  const resolved = await params;
  redirect(`/matches/${resolved.matchId}`);
}
