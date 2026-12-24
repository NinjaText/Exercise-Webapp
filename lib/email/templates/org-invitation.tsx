import * as React from 'react'
import { EmailLayout } from './layout'
import type { EmailBrandProps } from '@/lib/email/branding'

interface OrgInvitationEmailProps {
  orgName: string
  inviterName: string | null
  inviteeFirstName: string | null
  acceptUrl: string
  expiresInDays: number
  /** Org branding — set only when the org has branding enabled (see lib/email/branding.ts). */
  brand?: EmailBrandProps
}

export function OrgInvitationEmail({
  orgName,
  inviterName,
  inviteeFirstName,
  acceptUrl,
  expiresInDays,
  brand,
}: OrgInvitationEmailProps) {
  return (
    <EmailLayout
      title={`You're invited to join ${orgName}`}
      organizationName={brand?.organizationName ?? orgName}
      accent={brand?.accent ?? '#8b5a36'}
      logoUrl={brand?.logoUrl}
      greeting={inviteeFirstName ? `Hi ${inviteeFirstName},` : 'Hello,'}
      intro={
        inviterName
          ? `${inviterName} has invited you to join ${orgName}.`
          : `You have been invited to join ${orgName}.`
      }
      cta={{ label: 'Accept invitation', href: acceptUrl }}
      footnote={`This invitation expires in ${expiresInDays} days. If you weren't expecting it, you can ignore this email.`}
    />
  )
}
