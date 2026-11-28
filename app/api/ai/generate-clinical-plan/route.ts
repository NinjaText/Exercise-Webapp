import { activeUserOnly } from "@/lib/auth/active-user"
import { auth } from '@clerk/nextjs/server'
import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { generateClinicalPlan } from '@/lib/services/ai.service'
import { isAiUsageLimitError } from '@/lib/ai/usage'
import { getClientIdsForTrainer } from '@/lib/services/client.service'

export const maxDuration = 30

export async function POST(req: Request) {
  const { userId } = await auth()
  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const dbUser = activeUserOnly(await prisma.user.findUnique({ where: { clerkId: userId } }))
  if (!dbUser || dbUser.role !== 'TRAINER') {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  try {
    const body = await req.json()
    if (!Array.isArray(body.programGoals) || body.programGoals.length === 0) {
      return NextResponse.json({ error: 'programGoals is required' }, { status: 400 })
    }
    // The client's profile (PHI) seeds the prompt — only the caller's own
    // clients, same as generatePlanAction / generateProgramAction.
    if (body.clientId) {
      const clientIds = await getClientIdsForTrainer(dbUser.id)
      if (!clientIds.includes(body.clientId)) {
        return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
      }
    }
    const plan = await generateClinicalPlan({ ...body, callerOrgId: dbUser.clerkOrgId })
    return NextResponse.json({ success: true, data: plan })
  } catch (error) {
    if (isAiUsageLimitError(error)) {
      return NextResponse.json({ error: error.message, code: error.code }, { status: 429 })
    }
    console.error('Clinical plan generation failed:', error)
    return NextResponse.json(
      { error: 'Failed to generate clinical plan' },
      { status: 500 }
    )
  }
}
