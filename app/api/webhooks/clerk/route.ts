import { Webhook } from "svix";
import { headers } from "next/headers";
import { WebhookEvent } from "@clerk/nextjs/server";
import { clerkClient } from "@clerk/nextjs/server";
import { prisma } from "@/lib/prisma";
import { NextResponse } from "next/server";
import { logAudit, deriveActorType, AUDIT_ACTIONS } from "@/lib/services/audit-log.service";
import {
  cancelTrainerBillingForDeletion,
  deleteUserData,
  findDeletionBlockers,
} from "@/lib/services/user-deletion.service";
import { cancelMemberBillingForDeletion } from "@/lib/services/member-billing.service";
import { isHouseCoach } from "@/lib/services/house-coach.service";
import { acceptOrgInvitation } from "@/lib/services/org-invitation.service";

/**
 * A club's house coach is created by the app, never by a signup: its User row
 * and profile are owned by ensureHouseCoach/syncHouseCoachProfile, so events
 * for it must not create or overwrite anything. Clerk marks it with
 * `public_metadata.houseCoach`; membership events don't carry metadata, so the
 * DB link (an org's houseCoachUserId) is checked as well.
 */
async function isHouseCoachClerkUser(clerkUserId: string, publicMetadata?: unknown): Promise<boolean> {
  if ((publicMetadata as { houseCoach?: unknown } | null | undefined)?.houseCoach === true) return true;
  const row = await prisma.user.findUnique({ where: { clerkId: clerkUserId } });
  return row ? isHouseCoach(row) : false;
}

export async function POST(req: Request) {
  const WEBHOOK_SECRET = process.env.CLERK_WEBHOOK_SECRET;
  if (!WEBHOOK_SECRET) {
    return new NextResponse("Webhook secret not configured", { status: 500 });
  }

  const headerPayload = await headers();
  const svix_id = headerPayload.get("svix-id");
  const svix_timestamp = headerPayload.get("svix-timestamp");
  const svix_signature = headerPayload.get("svix-signature");

  if (!svix_id || !svix_timestamp || !svix_signature) {
    return new NextResponse("Missing svix headers", { status: 400 });
  }

  const payload = await req.json();
  const body = JSON.stringify(payload);

  const wh = new Webhook(WEBHOOK_SECRET);
  let evt: WebhookEvent;

  try {
    evt = wh.verify(body, {
      "svix-id": svix_id,
      "svix-timestamp": svix_timestamp,
      "svix-signature": svix_signature,
    }) as WebhookEvent;
  } catch {
    return new NextResponse("Webhook verification failed", { status: 400 });
  }

  if (evt.type === "user.deleted") {
    const { id } = evt.data;
    if (id) {
      const user = await prisma.user.findUnique({ where: { clerkId: id }, select: { id: true } });
      if (user) {
        try {
          // `deleteUserData` deletes leaf-first and only hits the restrict on
          // the user row at the very end, so running it on a blocked user
          // destroys health data (messages, progress photos, clinical notes,
          // client profile) and *then* throws. Its contract is that callers
          // check blockers first; this one has to as well.
          const blockers = await findDeletionBlockers(user.id, { includeActiveClients: false });
          if (blockers.length > 0) {
            // Delete nothing. A retry would hit the identical state, so ack
            // with 200 rather than making Svix redeliver forever — this needs
            // a human, and the log line below is what they act on.
            console.error(
              "[clerk-webhook] user.deleted skipped: rows other users depend on",
              { userId: user.id, clerkId: id, blockers: blockers.map((b) => b.code) }
            );
            return new NextResponse("Blocked: manual cleanup required", { status: 200 });
          }
          // Trainers: platform plan. Club members: membership + coaching.
          // Both must be cancelled before the rows holding the subscription
          // ids go (each is a no-op when there is none). A Stripe failure
          // throws here, before any data is deleted, and the 500 below
          // retries it.
          await cancelTrainerBillingForDeletion(user.id);
          await cancelMemberBillingForDeletion(user.id);
          await deleteUserData(user.id);
        } catch (error) {
          // A genuine failure (DB blip, timeout, Stripe down) — worth
          // retrying, so signal a non-2xx and let Svix redeliver.
          console.error("[clerk-webhook] user.deleted cleanup failed for", id, error);
          return new NextResponse("Cleanup failed", { status: 500 });
        }
      }
    }
  }

  if (evt.type === "user.updated") {
    const { id, image_url, email_addresses, primary_email_address_id, public_metadata } = evt.data;
    if (await isHouseCoachClerkUser(id, public_metadata)) return new NextResponse("OK", { status: 200 });
    // The primary address, not the first one listed: a user who adds a second
    // email and makes it primary must not keep (or lose) the wrong one here.
    const primaryEmail =
      email_addresses?.find((e) => e.id === primary_email_address_id)?.email_address ??
      email_addresses?.[0]?.email_address;
    await prisma.user.updateMany({
      where: { clerkId: id },
      data: {
        imageUrl: image_url,
        ...(primaryEmail ? { email: primaryEmail } : {}),
      },
    });
  }

  // TRANSITIONAL(clerk-org-invites): remove after 2027-01-31
  // Clerk org invitations already sitting in inboxes still produce a Clerk
  // membership when accepted. The migration script copied them into the DB, so
  // accept the matching DB invitation instead. Nothing else about Clerk org
  // membership is handled any more.
  if (evt.type === "organizationMembership.created") {
    const { organization, public_user_data } = evt.data as {
      organization: { id: string };
      public_user_data: { user_id: string };
    };
    const clerkUserId = public_user_data.user_id;

    const client = await clerkClient();
    const clerkUser = await client.users.getUser(clerkUserId);
    if (await isHouseCoachClerkUser(clerkUserId, clerkUser.publicMetadata)) {
      return new NextResponse("OK", { status: 200 });
    }

    // Any address is fine for lookup: acceptOrgInvitation re-checks that the
    // invite email is a verified one.
    const emails = clerkUser.emailAddresses.map((e) => e.emailAddress.trim().toLowerCase());
    const invitation = await prisma.orgInvitation.findFirst({
      where: { clerkOrgId: organization.id, email: { in: emails }, status: "PENDING" },
      orderBy: { createdAt: "desc" },
    });
    if (!invitation) {
      console.log(
        `[clerk-webhook] organizationMembership.created: no pending invitation for user ${clerkUserId} in org ${organization.id}`
      );
      return new NextResponse("OK", { status: 200 });
    }

    // A business refusal is logged and acked (a retry cannot change it); a
    // thrown error still 500s so Svix retries.
    const result = await acceptOrgInvitation({ invitationId: invitation.id, clerkUserId });
    if (!result.ok) {
      console.warn(
        `[clerk-webhook] organizationMembership.created: invitation ${invitation.id} not accepted (${result.reason})`
      );
    }
  }

  if (evt.type === "session.created" || evt.type === "session.ended") {
    const sessionData = evt.data as { user_id?: string };
    const clerkUserId = sessionData.user_id;

    if (clerkUserId) {
      const dbUser = await prisma.user.findUnique({ where: { clerkId: clerkUserId } });
      if (dbUser) {
        await logAudit({
          actorId: dbUser.id,
          actorType: deriveActorType(dbUser),
          actorName: `${dbUser.firstName} ${dbUser.lastName}`,
          action: evt.type === "session.created" ? AUDIT_ACTIONS.LOGIN : AUDIT_ACTIONS.LOGOUT,
          orgId: dbUser.clerkOrgId,
        });
      }
    }
  }

  return new NextResponse("OK", { status: 200 });
}
