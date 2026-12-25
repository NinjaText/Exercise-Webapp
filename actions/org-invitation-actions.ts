"use server";

import { auth } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";
import { acceptOrgInvitation } from "@/lib/services/org-invitation.service";

/**
 * The "Accept invitation" button on /invite/<token> and /invite/accept.
 * Acceptance only ever happens here, from an explicit POST (Next server
 * actions are origin-checked), never on a page GET: a trainer can see
 * invitation ids, and a GET would let them enroll a client via a crafted link.
 * The user is always the session's, never anything from the form.
 */
export async function acceptOrgInvitationAction(formData: FormData): Promise<void> {
  const raw = formData.get("invitationId");
  const invitationId = typeof raw === "string" ? raw : "";
  const acceptPage = `/invite/accept?id=${encodeURIComponent(invitationId)}`;

  const { userId } = await auth();
  if (!userId) redirect(`/sign-in?redirect_url=${encodeURIComponent(acceptPage)}`);

  const result = await acceptOrgInvitation({ invitationId, clerkUserId: userId });
  if (result.ok) redirect(result.onboarded ? "/dashboard" : "/onboarding/client");
  // The state changed since the page rendered: the accept page re-checks and shows why.
  redirect(acceptPage);
}
