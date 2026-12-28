import { NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/server/db/prisma";
import { requireUser } from "@/server/modules/auth/auth.service";
import { analyzeAssetAllocation } from "@/server/modules/analytics/analytics.service";
import { handleApiError, jsonOk } from "@/server/http";
import { isValidAssetClass } from "@/lib/taxonomy";

export async function GET() {
  try {
    const user = await requireUser();
    const allocation = await analyzeAssetAllocation(prisma, user.id);
    return jsonOk({ allocation });
  } catch (err) {
    return handleApiError(err);
  }
}

const AllocationTargetSchema = z.object({
  targets: z
    .array(
      z.object({
        assetClass: z.string(),
        targetPercent: z.number().min(0).max(100),
      })
    )
    .min(1),
});

export async function PUT(req: NextRequest) {
  try {
    const user = await requireUser();
    const body = AllocationTargetSchema.parse(await req.json());

    let totalBps = 0;
    const normalized: Array<{ assetClass: string; targetBps: number }> = [];
    for (const item of body.targets) {
      if (!isValidAssetClass(item.assetClass)) {
        throw new Error(`Invalid asset class: ${item.assetClass}`);
      }
      const bps = Math.round(item.targetPercent * 100);
      totalBps += bps;
      normalized.push({ assetClass: item.assetClass, targetBps: bps });
    }

    if (totalBps !== 10_000) {
      throw new Error(
        `Target allocations must sum to exactly 100.0% (got ${(totalBps / 100).toFixed(1)}%).`
      );
    }

    await prisma.$transaction(async (tx) => {
      for (const item of normalized) {
        await tx.allocationTarget.upsert({
          where: {
            userId_assetClass: {
              userId: user.id,
              assetClass: item.assetClass,
            },
          },
          update: { targetBps: item.targetBps },
          create: {
            userId: user.id,
            assetClass: item.assetClass,
            targetBps: item.targetBps,
          },
        });
      }
    });

    const allocation = await analyzeAssetAllocation(prisma, user.id);
    return jsonOk({ allocation });
  } catch (err) {
    return handleApiError(err);
  }
}
