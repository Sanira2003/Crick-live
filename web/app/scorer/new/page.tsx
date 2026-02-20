import { redirect } from "next/navigation";

export default function LegacyCreateTournamentRedirect() {
  redirect("/scorer/create-tournament");
}

