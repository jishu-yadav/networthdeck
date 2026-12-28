import { NextRequest } from "next/server";
import { prisma } from "@/server/db/prisma";
import { requireUser } from "@/server/modules/auth/auth.service";
import {
  analyzeAssetAllocation,
  computeGoalsWithProjections,
  computeNetWorthHistory,
  computeNetWorthSummary,
} from "@/server/modules/analytics/analytics.service";
import { handleApiError, jsonOk, serializeHolding } from "@/server/http";
import { formatINR } from "@/lib/money";

export async function GET(req: NextRequest) {
  try {
    const user = await requireUser();
    const monthsParam = Number(req.nextUrl.searchParams.get("months") ?? "12");
    const months = Number.isFinite(monthsParam) ? Math.min(60, Math.max(3, monthsParam)) : 12;

    const [summary, history, allocation, goals, holdings, checkins] = await Promise.all([
      computeNetWorthSummary(prisma, user.id),
      computeNetWorthHistory(prisma, user.id, months),
      analyzeAssetAllocation(prisma, user.id),
      computeGoalsWithProjections(prisma, user.id),
      prisma.holding.findMany({
        where: { userId: user.id, status: "ACTIVE" },
        include: { linkedAsset: { select: { id: true, name: true, currentValueInrPaise: true } } },
        orderBy: [{ side: "asc" }, { currentValueInrPaise: "desc" }],
      }),
      prisma.checkinSession.findMany({
        where: { userId: user.id },
        orderBy: { checkinDate: "desc" },
        take: 10,
      }),
    ]);

    return jsonOk({
      summary,
      history,
      allocation,
      goals,
      holdings: holdings.map(serializeHolding),
      recentCheckins: checkins.map((c) => ({
        id: c.id,
        checkinDate: c.checkinDate,
        label: c.label,
        netWorthPaise: c.netWorthPaise.toString(),
        netWorthFormatted: formatINR(c.netWorthPaise),
        holdingsUpdatedCount: c.holdingsUpdatedCount,
        notes: c.notes,
      })),
    });
  } catch (err) {
    return handleApiError(err);
  }
}
