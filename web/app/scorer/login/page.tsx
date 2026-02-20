import { redirect } from "next/navigation";

export default function LegacyScorerLoginRedirect() {
  redirect("/scorer");
}
