import { describe, it, expect, vi, beforeEach } from 'vitest'

// `getPurchaseBySessionId` is `React.cache()`-wrapped (dedupes the success
// page's generateMetadata + page-body lookups); make it a passthrough here
// so each test call reaches the mocked prisma call, same as branding.service.test.ts.
vi.mock('react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react')>()),
  cache: <T,>(fn: T) => fn,
}))

const clerkMocks = vi.hoisted(() => ({
  getUserList: vi.fn(async () => ({ data: [] })),
  createUser: vi.fn(async () => ({ id: 'clerk_new', firstName: 'Pat', lastName: 'Buyer', imageUrl: '' })),
  createOrganizationMembership: vi.fn(async () => ({})),
  getUser: vi.fn(async (): Promise<any> => ({ id: 'clerk_x', privateMetadata: {} })),
}))

vi.mock('@/lib/prisma', () => ({
  prisma: {
    programPurchase: { findUnique: vi.fn(), create: vi.fn(), update: vi.fn(), updateMany: vi.fn(), findMany: vi.fn() },
    coachPackage: { findMany: vi.fn() },
    user: { findUnique: vi.fn(), upsert: vi.fn() },
    clientProfile: { upsert: vi.fn() },
    program: { findFirst: vi.fn() },
  },
}))
vi.mock('@/lib/services/program.service', () => ({
  duplicateProgram: vi.fn(),
  assignProgram: vi.fn(),
}))
vi.mock('@/lib/email/send-program-welcome', () => ({ sendProgramWelcomeEmail: vi.fn() }))
vi.mock('@clerk/nextjs/server', () => ({
  clerkClient: vi.fn(async () => ({
    users: {
      getUserList: clerkMocks.getUserList,
      createUser: clerkMocks.createUser,
      getUser: clerkMocks.getUser,
    },
    organizations: { createOrganizationMembership: clerkMocks.createOrganizationMembership },
  })),
}))

import { prisma } from '@/lib/prisma'
import { duplicateProgram, assignProgram } from '@/lib/services/program.service'
import { sendProgramWelcomeEmail } from '@/lib/email/send-program-welcome'
import { fulfillProgramPurchase, retryStuckProgramPurchases, getPurchaseBySessionId, canAssignPurchaseTo, NEEDS_REVIEW_STATUS, claimTicketSecondsLeft, CLAIM_TICKET_WINDOW_MS, PURCHASE_CREATED_ACCOUNT_KEY, FULFILLMENT_FAILED_STATUS, RETRY_GIVE_UP_AFTER_MS } from '../program-purchase.service'

const session = {
  id: 'cs_test_1', email: 'buyer@example.com',
  amountTotal: 7999, currency: 'usd', packageIds: ['pkg1'],
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(prisma.programPurchase.findUnique).mockResolvedValue(null)
  vi.mocked(prisma.programPurchase.create).mockResolvedValue({ id: 'pp1' } as any)
  vi.mocked(prisma.programPurchase.update).mockResolvedValue({ id: 'pp1' } as any)
  vi.mocked(prisma.programPurchase.updateMany).mockResolvedValue({ count: 1 } as any)
  vi.mocked(prisma.coachPackage.findMany).mockResolvedValue([
    { id: 'pkg1', name: 'Golf Back Pain', programTemplateId: 'tmpl1',
      trainerId: 'trainer1', priceInCents: 7999 } as any,
  ])
  // mockReset first: clearAllMocks leaves an unconsumed `Once` value queued
  // from a test that returned early, which would then be served as the buyer.
  vi.mocked(prisma.user.findUnique).mockReset()
  vi.mocked(prisma.user.findUnique)
    .mockResolvedValueOnce({ id: 'trainer1', clerkOrgId: 'org_jane' } as any) // trainer lookup
    .mockResolvedValue(null) // buyer does not exist yet
  vi.mocked(prisma.user.upsert).mockResolvedValue({ id: 'user_buyer', firstName: 'Pat' } as any)
  vi.mocked(prisma.clientProfile.upsert).mockResolvedValue({} as any)
  vi.mocked(prisma.program.findFirst).mockResolvedValue(null)
  vi.mocked(duplicateProgram).mockResolvedValue({ id: 'prog_copy1' } as any)
  vi.mocked(assignProgram).mockResolvedValue({ id: 'prog_copy1' } as any)
})

describe('fulfillProgramPurchase', () => {
  it('is idempotent: skips when a COMPLETED purchase already exists', async () => {
    vi.mocked(prisma.programPurchase.findUnique).mockResolvedValue({ id: 'pp1', status: 'COMPLETED' } as any)
    const result = await fulfillProgramPurchase(session)
    expect(result).toBeNull()
    expect(assignProgram).not.toHaveBeenCalled()
    expect(sendProgramWelcomeEmail).not.toHaveBeenCalled()
  })

  it('clones the template then assigns the copy (never the template)', async () => {
    await fulfillProgramPurchase(session)
    expect(duplicateProgram).toHaveBeenCalledWith('tmpl1', 'trainer1', false, { keepName: true })
    expect(assignProgram).toHaveBeenCalledWith('prog_copy1', 'user_buyer', expect.any(Date))
  })

  it('creates the DB user as an onboarded CLIENT in the trainer org', async () => {
    await fulfillProgramPurchase(session)
    expect(prisma.user.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({ role: 'CLIENT', clerkOrgId: 'org_jane', onboarded: true }),
        update: expect.objectContaining({ onboarded: true }),
      })
    )
  })

  it('records the purchase as COMPLETED and sends a welcome email', async () => {
    await fulfillProgramPurchase(session)
    expect(prisma.programPurchase.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ status: 'COMPLETED' }) })
    )
    expect(sendProgramWelcomeEmail).toHaveBeenCalledWith(
      expect.objectContaining({ to: 'buyer@example.com', isNewAccount: true, clerkOrgId: 'org_jane' })
    )
  })

  it('is idempotent on retry: does not re-clone or re-email when the program was already assigned', async () => {
    // A PENDING purchase left by a prior partial run
    vi.mocked(prisma.programPurchase.findUnique).mockResolvedValue({ id: 'pp1', status: 'PENDING', assignedProgramIds: [] } as any)
    // trainer lookup succeeds; buyer already exists in the DB
    vi.mocked(prisma.user.findUnique).mockReset()
    vi.mocked(prisma.user.findUnique)
      .mockResolvedValueOnce({ id: 'trainer1', clerkOrgId: 'org_jane' } as any)
      .mockResolvedValue({ id: 'user_buyer', clerkId: 'clerk_x', role: 'CLIENT', clerkOrgId: 'org_jane', firstName: 'Pat' } as any)
    // the program was already cloned+assigned to this buyer on the prior run
    vi.mocked(prisma.program.findFirst).mockResolvedValue({ id: 'prog_copy1' } as any)

    await fulfillProgramPurchase(session)

    expect(duplicateProgram).not.toHaveBeenCalled()
    expect(assignProgram).not.toHaveBeenCalled()
    expect(sendProgramWelcomeEmail).not.toHaveBeenCalled()
  })

  it('skips adding org membership when the buyer already belongs to the seller org', async () => {
    vi.mocked(prisma.user.findUnique).mockReset()
    vi.mocked(prisma.user.findUnique)
      .mockResolvedValueOnce({ id: 'trainer1', clerkOrgId: 'org_jane' } as any) // trainer lookup
      .mockResolvedValue({ id: 'user_buyer', clerkId: 'clerk_x', role: 'CLIENT', clerkOrgId: 'org_jane', firstName: 'Pat' } as any) // buyer already in org_jane

    await fulfillProgramPurchase(session)

    expect(clerkMocks.createOrganizationMembership).not.toHaveBeenCalled()
  })

  it('still adds org membership when an org-less CLIENT buys (and never touches role or clerkId)', async () => {
    vi.mocked(prisma.user.findUnique).mockReset()
    vi.mocked(prisma.user.findUnique)
      .mockResolvedValueOnce({ id: 'trainer1', clerkOrgId: 'org_jane' } as any)
      .mockResolvedValue({ id: 'user_buyer', clerkId: 'clerk_x', role: 'CLIENT', clerkOrgId: null, firstName: 'Pat' } as any)

    await fulfillProgramPurchase(session)

    expect(clerkMocks.createOrganizationMembership).toHaveBeenCalledWith(
      expect.objectContaining({ organizationId: 'org_jane', userId: 'clerk_x' })
    )
    const upsert = vi.mocked(prisma.user.upsert).mock.calls[0][0]
    expect(upsert.update).toEqual({ clerkOrgId: 'org_jane', onboarded: true })
    expect(upsert.update).not.toHaveProperty('role')
    expect(upsert.update).not.toHaveProperty('clerkId')
  })

  describe('account ownership (passwordless claim only for accounts this purchase created)', () => {
    it('stamps a Clerk user it creates with the checkout session id and links the claim page', async () => {
      await fulfillProgramPurchase(session)
      expect(clerkMocks.createUser).toHaveBeenCalledWith(
        expect.objectContaining({ privateMetadata: { [PURCHASE_CREATED_ACCOUNT_KEY]: 'cs_test_1' } })
      )
      const email = vi.mocked(sendProgramWelcomeEmail).mock.calls[0][0]
      expect(email.isNewAccount).toBe(true)
      expect(email.loginUrl).toContain('/success?session_id=cs_test_1')
    })

    it('an existing Clerk user found by email is not "new" and gets a plain sign-in link', async () => {
      clerkMocks.getUserList.mockResolvedValueOnce({ data: [{ id: 'clerk_victim', firstName: 'V', privateMetadata: {} }] } as any)
      await fulfillProgramPurchase(session)
      expect(clerkMocks.createUser).not.toHaveBeenCalled()
      const email = vi.mocked(sendProgramWelcomeEmail).mock.calls[0][0]
      expect(email.isNewAccount).toBe(false)
      expect(email.loginUrl).toMatch(/\/sign-in$/)
      expect(email.loginUrl).not.toContain('session_id')
    })

    it('an existing DB client gets a plain sign-in link', async () => {
      vi.mocked(prisma.user.findUnique).mockReset()
      vi.mocked(prisma.user.findUnique)
        .mockResolvedValueOnce({ id: 'trainer1', clerkOrgId: 'org_jane' } as any)
        .mockResolvedValue({ id: 'user_buyer', clerkId: 'clerk_x', role: 'CLIENT', clerkOrgId: 'org_jane', firstName: 'Pat' } as any)
      await fulfillProgramPurchase(session)
      const email = vi.mocked(sendProgramWelcomeEmail).mock.calls[0][0]
      expect(email.isNewAccount).toBe(false)
      expect(email.loginUrl).not.toContain('session_id')
    })

    it('a retry still treats the account an earlier run of this purchase created as new', async () => {
      vi.mocked(prisma.user.findUnique).mockReset()
      vi.mocked(prisma.user.findUnique)
        .mockResolvedValueOnce({ id: 'trainer1', clerkOrgId: 'org_jane' } as any)
        .mockResolvedValue({ id: 'user_buyer', clerkId: 'clerk_x', role: 'CLIENT', clerkOrgId: 'org_jane', firstName: 'Pat' } as any)
      clerkMocks.getUser.mockResolvedValueOnce({ id: 'clerk_x', privateMetadata: { [PURCHASE_CREATED_ACCOUNT_KEY]: 'cs_test_1' } })
      await fulfillProgramPurchase(session)
      expect(vi.mocked(sendProgramWelcomeEmail).mock.calls[0][0].isNewAccount).toBe(true)
    })
  })

  describe('existing accounts that must not be re-homed (S5)', () => {
    it.each([
      ['a client of another org', { id: 'user_buyer', clerkId: 'clerk_x', role: 'CLIENT', clerkOrgId: 'org_other' }],
      ['a trainer', { id: 'trainer_x', clerkId: 'clerk_t', role: 'TRAINER', clerkOrgId: 'org_other' }],
      ['the selling trainer themself', { id: 'trainer1', clerkId: 'clerk_t', role: 'TRAINER', clerkOrgId: 'org_jane' }],
    ])('parks the purchase as NEEDS_REVIEW for %s and changes nothing', async (_label, buyer) => {
      vi.mocked(prisma.user.findUnique).mockReset()
      vi.mocked(prisma.user.findUnique)
        .mockResolvedValueOnce({ id: 'trainer1', clerkOrgId: 'org_jane' } as any)
        .mockResolvedValue(buyer as any)

      const result = await fulfillProgramPurchase(session)

      expect(result).toBeNull()
      expect(prisma.programPurchase.update).toHaveBeenCalledWith(
        expect.objectContaining({ data: expect.objectContaining({ status: NEEDS_REVIEW_STATUS, buyerUserId: buyer.id }) })
      )
      expect(clerkMocks.createOrganizationMembership).not.toHaveBeenCalled()
      expect(prisma.user.upsert).not.toHaveBeenCalled()
      expect(duplicateProgram).not.toHaveBeenCalled()
      expect(assignProgram).not.toHaveBeenCalled()
      expect(sendProgramWelcomeEmail).not.toHaveBeenCalled()
    })

    it('treats NEEDS_REVIEW as terminal on retry', async () => {
      vi.mocked(prisma.programPurchase.findUnique).mockResolvedValue({ id: 'pp1', status: NEEDS_REVIEW_STATUS } as any)
      expect(await fulfillProgramPurchase(session)).toBeNull()
      expect(prisma.coachPackage.findMany).not.toHaveBeenCalled()
    })
  })

  it('canAssignPurchaseTo: only a CLIENT of the seller org or with no org', () => {
    expect(canAssignPurchaseTo({ role: 'CLIENT', clerkOrgId: 'org_jane' }, 'org_jane')).toBe(true)
    expect(canAssignPurchaseTo({ role: 'CLIENT', clerkOrgId: null }, 'org_jane')).toBe(true)
    expect(canAssignPurchaseTo({ role: 'CLIENT', clerkOrgId: 'org_other' }, 'org_jane')).toBe(false)
    expect(canAssignPurchaseTo({ role: 'TRAINER', clerkOrgId: 'org_jane' }, 'org_jane')).toBe(false)
    expect(canAssignPurchaseTo({ role: 'TRAINER', clerkOrgId: null }, 'org_jane')).toBe(false)
  })
})

describe('retryStuckProgramPurchases', () => {
  it('queries for PENDING/FAILED purchases past the grace period', async () => {
    vi.mocked(prisma.programPurchase.findMany).mockResolvedValue([])

    await retryStuckProgramPurchases()

    expect(prisma.programPurchase.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          status: { in: ['PENDING', 'FAILED'] },
          createdAt: expect.objectContaining({ lt: expect.any(Date) }),
        }),
      })
    )
  })

  it('successfully retries a stuck purchase and reports it as succeeded', async () => {
    vi.mocked(prisma.programPurchase.findMany).mockResolvedValue([
      {
        id: 'pp1', stripeCheckoutSessionId: 'cs_test_1', buyerEmail: 'buyer@example.com',
        amountInCents: 7999, currency: 'usd', packageIds: ['pkg1'], createdAt: new Date(),
      } as any,
    ])

    const result = await retryStuckProgramPurchases()

    expect(result).toEqual({ retried: 1, succeeded: 1, failed: 0, gaveUp: 0 })
    expect(duplicateProgram).toHaveBeenCalledWith('tmpl1', 'trainer1', false, { keepName: true })
    expect(prisma.programPurchase.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ status: 'COMPLETED' }) })
    )
  })

  it('marks a purchase FAILED and continues to the next row when one retry throws', async () => {
    vi.mocked(prisma.programPurchase.findMany).mockResolvedValue([
      { id: 'ppBad', stripeCheckoutSessionId: 'cs_bad', buyerEmail: 'bad@example.com', amountInCents: 100, currency: 'usd', packageIds: ['pkgBad'], createdAt: new Date() } as any,
      { id: 'ppGood', stripeCheckoutSessionId: 'cs_good', buyerEmail: 'good@example.com', amountInCents: 7999, currency: 'usd', packageIds: ['pkg1'], createdAt: new Date() } as any,
    ])
    vi.mocked(prisma.coachPackage.findMany).mockImplementation(((args: any) => {
      if (args?.where?.id?.in?.includes('pkgBad')) return Promise.resolve([]) // triggers "packages not found"
      return Promise.resolve([{ id: 'pkg1', name: 'Golf Back Pain', programTemplateId: 'tmpl1', trainerId: 'trainer1', priceInCents: 7999 }])
    }) as any)

    const result = await retryStuckProgramPurchases()

    expect(result).toEqual({ retried: 2, succeeded: 1, failed: 1, gaveUp: 0 })
    expect(prisma.programPurchase.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: 'ppBad' }),
        data: { status: 'FAILED' },
      })
    )
    // the second row still gets fulfilled despite the first one failing
    expect(prisma.programPurchase.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ status: 'COMPLETED' }) })
    )
  })
})

describe('retryStuckProgramPurchases retry cap', () => {
  const now = Date.parse('2026-12-05T12:00:00Z')
  const badRow = (ageMs: number) => ({
    id: 'ppBad', stripeCheckoutSessionId: 'cs_bad', buyerEmail: 'bad@example.com', trainerId: 'trainer1',
    amountInCents: 100, currency: 'usd', packageIds: ['pkgBad'], createdAt: new Date(now - ageMs),
  } as any)

  beforeEach(() => {
    vi.mocked(prisma.coachPackage.findMany).mockResolvedValue([]) // "packages not found" every time
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })

  it('keeps a failure retryable (FAILED) while it is inside the retry window', async () => {
    vi.mocked(prisma.programPurchase.findMany).mockResolvedValue([badRow(RETRY_GIVE_UP_AFTER_MS - 60_000)])

    const result = await retryStuckProgramPurchases(undefined, now)

    expect(result).toEqual({ retried: 1, succeeded: 0, failed: 1, gaveUp: 0 })
    expect(prisma.programPurchase.updateMany).toHaveBeenCalledWith({
      where: { id: 'ppBad', status: { not: 'COMPLETED' } },
      data: { status: 'FAILED' },
    })
  })

  it('parks a purchase still failing past the window in the terminal state and logs it', async () => {
    vi.mocked(prisma.programPurchase.findMany).mockResolvedValue([badRow(RETRY_GIVE_UP_AFTER_MS)])

    const result = await retryStuckProgramPurchases(undefined, now)

    expect(result).toEqual({ retried: 1, succeeded: 0, failed: 1, gaveUp: 1 })
    expect(prisma.programPurchase.updateMany).toHaveBeenCalledWith({
      where: { id: 'ppBad', status: { not: 'COMPLETED' } },
      data: { status: FULFILLMENT_FAILED_STATUS },
    })
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining('giving up on session cs_bad'))
  })

  it('never picks terminal rows up again (only PENDING/FAILED are queried)', async () => {
    vi.mocked(prisma.programPurchase.findMany).mockResolvedValue([])

    await retryStuckProgramPurchases(undefined, now)

    const where = vi.mocked(prisma.programPurchase.findMany).mock.calls[0][0]!.where as any
    expect(where.status.in).not.toContain(FULFILLMENT_FAILED_STATUS)
  })

  it('still completes an old purchase that finally succeeds', async () => {
    vi.mocked(prisma.coachPackage.findMany).mockResolvedValue([
      { id: 'pkg1', name: 'Golf Back Pain', programTemplateId: 'tmpl1', trainerId: 'trainer1', priceInCents: 7999 } as any,
    ])
    vi.mocked(prisma.programPurchase.findMany).mockResolvedValue([
      { ...badRow(RETRY_GIVE_UP_AFTER_MS * 2), stripeCheckoutSessionId: 'cs_test_1', buyerEmail: 'buyer@example.com', packageIds: ['pkg1'] },
    ])

    const result = await retryStuckProgramPurchases(undefined, now)

    expect(result).toEqual({ retried: 1, succeeded: 1, failed: 0, gaveUp: 0 })
    expect(prisma.programPurchase.updateMany).not.toHaveBeenCalled()
  })
})

describe('getPurchaseBySessionId', () => {
  it('looks up the purchase by its Stripe checkout session id', async () => {
    vi.mocked(prisma.programPurchase.findUnique).mockResolvedValue({
      id: 'pp1', stripeCheckoutSessionId: 'cs_test_1', orgId: 'org_jane',
    } as unknown as Awaited<ReturnType<typeof prisma.programPurchase.findUnique>>)

    const result = await getPurchaseBySessionId('cs_test_1')

    expect(prisma.programPurchase.findUnique).toHaveBeenCalledWith({
      where: { stripeCheckoutSessionId: 'cs_test_1' },
    })
    expect(result?.orgId).toBe('org_jane')
  })

  it('returns null when no purchase matches the session id', async () => {
    vi.mocked(prisma.programPurchase.findUnique).mockResolvedValue(null)

    expect(await getPurchaseBySessionId('cs_missing')).toBeNull()
  })
})

describe('claimTicketSecondsLeft', () => {
  const now = 1_000_000_000_000
  const purchase = {
    stripeCheckoutSessionId: 'cs_1', status: 'COMPLETED', buyerClerkId: 'clerk_new', accountClaimedAt: null,
  }
  const createdUser = {
    id: 'clerk_new', createdAt: now - 60_000, passwordEnabled: false,
    privateMetadata: { [PURCHASE_CREATED_ACCOUNT_KEY]: 'cs_1' },
  }

  it('allows a ticket for the account this purchase created, for the rest of the window', () => {
    expect(claimTicketSecondsLeft(purchase, createdUser, now)).toBe((CLAIM_TICKET_WINDOW_MS - 60_000) / 1000)
  })

  it('refuses a pre-existing account (no purchase stamp) — the takeover case', () => {
    expect(claimTicketSecondsLeft(purchase, { ...createdUser, privateMetadata: {} }, now)).toBe(0)
  })

  it('refuses an account created by a different purchase', () => {
    expect(claimTicketSecondsLeft(purchase, { ...createdUser, privateMetadata: { [PURCHASE_CREATED_ACCOUNT_KEY]: 'cs_other' } }, now)).toBe(0)
  })

  it('refuses once a password exists', () => {
    expect(claimTicketSecondsLeft(purchase, { ...createdUser, passwordEnabled: true }, now)).toBe(0)
  })

  it('refuses after the window has passed (old success URL / welcome email link)', () => {
    expect(claimTicketSecondsLeft(purchase, { ...createdUser, createdAt: now - CLAIM_TICKET_WINDOW_MS - 1 }, now)).toBe(0)
  })

  it('refuses a claimed, non-completed, or mismatched purchase', () => {
    expect(claimTicketSecondsLeft({ ...purchase, accountClaimedAt: new Date() }, createdUser, now)).toBe(0)
    expect(claimTicketSecondsLeft({ ...purchase, status: 'PENDING' }, createdUser, now)).toBe(0)
    expect(claimTicketSecondsLeft({ ...purchase, buyerClerkId: 'clerk_other' }, createdUser, now)).toBe(0)
  })
})
