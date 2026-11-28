import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/current-user";
import { TemplateBuilder } from "@/components/check-ins/template-builder";

/** Trainer-only: a client landing here goes back to their own check-ins list. */
export default async function NewCheckInTemplatePage() {
  const user = await getCurrentUser();
  if (user.role !== "TRAINER") redirect("/check-ins");

  return <TemplateBuilder />;
}
