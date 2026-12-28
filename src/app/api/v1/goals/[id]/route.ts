import { NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/server/db/prisma";
import { requireUser } from "@/server/modules/auth/auth.service";
import { computeGoalsWithProjections } from "@/server/modules/analytics/analytics.service";
import { handleApiError, jsonOk } from "@/server/http";
import { parseAmountToMinor } from "@/lib/money";

const UpdateGoalSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  targetInr: z.union([z.number(), z.string()]).optional(),
  targetDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  monthlyContributionInr: z.union([z.number(), z.string()]).optional(),
  expectedReturnPercent: z.number().min(0).max(40).optional(),
  status: z.enum(["ACTIVE", "ACHIEVED", "PAUSED"]).optional(),
  notes: z.string().max(400).optional(),
});

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireUser();
    const { id } = await context.params;
    const body = UpdateGoalSchema.parse(await req.json());

    const existing = await prisma.netWorthGoal.findFirst({
      where: { id, userId: user.id },
    });
    if (!existing) throw new Error("NOT_FOUND");

    await prisma.netWorthGoal.update({
      where: { id: existing.id },
      data: {
        ...(body.name !== undefined ? { name: body.name } : {}),
        ...(body.targetInr !== undefined
          ? { targetInrPaise: parseAmountToMinor(body.targetInr) }
          : {}),
        ...(body.targetDate !== undefined ? { targetDate: body.targetDate } : {}),
        ...(body.monthlyContributionInr !== undefined
          ? { monthlyContributionPaise: parseAmountToMinor(body.monthlyContributionInr) }
          : {}),
        ...(body.expectedReturnPercent !== undefined
          ? { expectedReturnBps: Math.round(body.expectedReturnPercent * 100) }
          : {}),
        ...(body.status !== undefined ? { status: body.status } : {}),
        ...(body.notes !== undefined ? { notes: body.notes } : {}),
      },
    });

    const goals = await computeGoalsWithProjections(prisma, user.id);
    return jsonOk({ goals });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireUser();
    const { id } = await context.params;

    const existing = await prisma.netWorthGoal.findFirst({
      where: { id, userId: user.id },
    });
    if (!existing) throw new Error("NOT_FOUND");

    await prisma.netWorthGoal.delete({ where: { id: existing.id } });
    return jsonOk({ deleted: true });
  } catch (err) {
    return handleApiError(err);
  }
}
