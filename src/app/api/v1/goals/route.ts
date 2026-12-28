import { NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/server/db/prisma";
import { requireUser } from "@/server/modules/auth/auth.service";
import { computeGoalsWithProjections } from "@/server/modules/analytics/analytics.service";
import { handleApiError, jsonOk } from "@/server/http";
import { parseAmountToMinor } from "@/lib/money";

export async function GET() {
  try {
    const user = await requireUser();
    const goals = await computeGoalsWithProjections(prisma, user.id);
    return jsonOk({ goals });
  } catch (err) {
    return handleApiError(err);
  }
}

const GoalSchema = z.object({
  name: z.string().trim().min(1).max(120),
  goalType: z
    .enum(["NET_WORTH", "LIQUID_CORPUS", "FIRE", "DEBT_FREE", "ASSET_CLASS"])
    .default("NET_WORTH"),
  linkedAssetClass: z.string().nullable().optional(),
  targetInr: z.union([z.number(), z.string()]),
  targetDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  monthlyContributionInr: z.union([z.number(), z.string()]).default(0),
  expectedReturnPercent: z.number().min(0).max(40).default(11),
  priority: z.number().int().min(1).max(20).default(1),
  notes: z.string().max(400).optional(),
});

export async function POST(req: NextRequest) {
  try {
    const user = await requireUser();
    const body = GoalSchema.parse(await req.json());
    const targetPaise = parseAmountToMinor(body.targetInr);
    if (targetPaise <= 0n) throw new Error("Target amount must be greater than ₹0.");
    const monthlyPaise = parseAmountToMinor(body.monthlyContributionInr);
    if (monthlyPaise < 0n) throw new Error("Monthly contribution cannot be negative.");

    await prisma.netWorthGoal.create({
      data: {
        userId: user.id,
        name: body.name,
        goalType: body.goalType,
        linkedAssetClass: body.linkedAssetClass ?? null,
        targetInrPaise: targetPaise,
        targetDate: body.targetDate ?? null,
        monthlyContributionPaise: monthlyPaise,
        expectedReturnBps: Math.round(body.expectedReturnPercent * 100),
        priority: body.priority,
        notes: body.notes ?? "",
      },
    });

    const goals = await computeGoalsWithProjections(prisma, user.id);
    return jsonOk({ goals }, 201);
  } catch (err) {
    return handleApiError(err);
  }
}
