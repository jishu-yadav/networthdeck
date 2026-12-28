import { NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/server/db/prisma";
import { requireUser } from "@/server/modules/auth/auth.service";
import { ValuationEngine } from "@/server/valuation/engine";
import { handleApiError, jsonOk } from "@/server/http";
import { formatINR, parseAmountToMinor, parseFxRateToMicros } from "@/lib/money";
import { formatLocalDate } from "@/lib/dates";

export async function GET() {
  try {
    const user = await requireUser();
    const sessions = await prisma.checkinSession.findMany({
      where: { userId: user.id },
      orderBy: { checkinDate: "desc" },
      take: 24,
    });
    return jsonOk({
      sessions: sessions.map((s) => ({
        id: s.id,
        checkinDate: s.checkinDate,
        label: s.label,
        totalAssetsFormatted: formatINR(s.totalAssetsPaise),
        totalLiabilitiesFormatted: formatINR(s.totalLiabilitiesPaise),
        netWorthPaise: s.netWorthPaise.toString(),
        netWorthFormatted: formatINR(s.netWorthPaise),
        liquidNetWorthFormatted: formatINR(s.liquidNetWorthPaise),
        holdingsUpdatedCount: s.holdingsUpdatedCount,
        notes: s.notes,
      })),
    });
  } catch (err) {
    return handleApiError(err);
  }
}

const CheckinSchema = z.object({
  checkinDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  label: z.string().max(120).optional(),
  notes: z.string().max(500).optional(),
  items: z
    .array(
      z.object({
        holdingId: z.string().min(1),
        nativeAmount: z.union([z.number(), z.string()]),
        fxRate: z.union([z.number(), z.string()]).optional(),
        costBasisInr: z.union([z.number(), z.string()]).nullable().optional(),
        notes: z.string().max(300).optional(),
      })
    )
    .min(1),
});

export async function POST(req: NextRequest) {
  try {
    const user = await requireUser();
    const body = CheckinSchema.parse(await req.json());
    const engine = new ValuationEngine(prisma);

    const session = await engine.runMonthlyCheckin({
      userId: user.id,
      checkinDate: body.checkinDate ?? formatLocalDate(),
      label: body.label,
      notes: body.notes,
      items: body.items.map((i) => ({
        holdingId: i.holdingId,
        nativeAmountMinor: parseAmountToMinor(i.nativeAmount),
        fxRateMicros:
          i.fxRate !== undefined && i.fxRate !== ""
            ? parseFxRateToMicros(i.fxRate)
            : undefined,
        costBasisInrPaise:
          i.costBasisInr === undefined
            ? undefined
            : i.costBasisInr === null || i.costBasisInr === ""
              ? null
              : parseAmountToMinor(i.costBasisInr),
        notes: i.notes,
      })),
    });

    return jsonOk(
      {
        session: {
          id: session.id,
          checkinDate: session.checkinDate,
          label: session.label,
          netWorthPaise: session.netWorthPaise.toString(),
          netWorthFormatted: formatINR(session.netWorthPaise),
          liquidNetWorthFormatted: formatINR(session.liquidNetWorthPaise),
          holdingsUpdatedCount: session.holdingsUpdatedCount,
        },
      },
      201
    );
  } catch (err) {
    return handleApiError(err);
  }
}
