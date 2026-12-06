/**
 * The one rule for linking an existing account to an org by email (a program
 * purchase) or by invitation (the Clerk membership webhook): only a CLIENT
 * already in that org, or one with no org yet, may be linked. Never a trainer,
 * never another org's client — they would be re-homed, and the new org would
 * see their data. Kept dependency-free so the webhook can import it.
 */
export function canAssignPurchaseTo(
  buyer: { role: string; clerkOrgId: string | null },
  sellerOrgId: string
): boolean {
  if (buyer.role !== "CLIENT") return false;
  return buyer.clerkOrgId === null || buyer.clerkOrgId === sellerOrgId;
}
