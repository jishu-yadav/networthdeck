import { NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/server/db/prisma";
import { requireUser } from "@/server/modules/auth/auth.service";
import { ValuationEngine } from "@/server/valuation/engine";
import { handleApiError, jsonOk, serializeHolding } from "@/server/http";
import { parseAmountToMinor, parseFxRateToMicros } from "@/lib/money";

export async function GET(req: NextRequest) {
  try {
    const user = await requireUser();
    const side = req.nextUrl.searchParams.get("side");
    const status = req.nextUrl.searchParams.get("status") ?? "ACTIVE";

    const holdings = await prisma.holding.findMany({
      where: {
        userId: user.id,
        ...(side === "ASSET" || side === "LIABILITY" ? { side } : {}),
        ...(status !== "ALL" ? { status } : {}),
      },
      include: {
        linkedAsset: { select: { id: true, name: true, currentValueInrPaise: true } },
      },
      orderBy: [{ side: "asc" }, { currentValueInrPaise: "desc" }, { name: "asc" }],
    });

    return jsonOk({ holdings: holdings.map(serializeHolding) });
  } catch (err) {
    return handleApiError(err);
  }
}

const CreateHoldingSchema = z.object({
  side: z.enum(["ASSET", "LIABILITY"]),
  assetClass: z.string().min(2).max(40),
  subType: z.string().max(80).optional(),
  name: z.string().trim().min(1).max(120),
  institution: z.string().max(100).optional(),
  tickerOrCode: z.string().max(60).optional(),
  currency: z.enum(["INR", "USD", "EUR", "GBP", "SGD", "AED"]).optional(),
  liquidityTier: z.enum(["LIQUID", "SEMI_LIQUID", "ILLIQUID"]).optional(),
  taxBucket: z.enum(["TAXABLE", "TAX_DEFERRED", "TAX_EXEMPT"]).optional(),
  includeInNetWorth: z.boolean().optional(),
  interestRatePercent: z.number().min(0).max(100).nullable().optional(),
  monthlyEmiInr: z.union([z.number(), z.string()]).nullable().optional(),
  monthlyContributionInr: z.union([z.number(), z.string()]).nullable().optional(),
  creditLimitInr: z.union([z.number(), z.string()]).nullable().optional(),
  maturityDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  linkedAssetId: z.string().nullable().optional(),
  color: z.string().max(20).optional(),
  notes: z.string().max(500).optional(),
  openingValue: z.union([z.number(), z.string()]).optional(),
  openingFxRate: z.union([z.number(), z.string()]).optional(),
  openingCostBasisInr: z.union([z.number(), z.string()]).nullable().optional(),
  openingValuationDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

export async function POST(req: NextRequest) {
  try {
    const user = await requireUser();
    const body = CreateHoldingSchema.parse(await req.json());
    const engine = new ValuationEngine(prisma);

    const created = await engine.createHolding({
      userId: user.id,
      side: body.side,
      assetClass: body.assetClass,
      subType: body.subType,
      name: body.name,
      institution: body.institution,
      tickerOrCode: body.tickerOrCode,
      currency: body.currency,
      liquidityTier: body.liquidityTier,
      taxBucket: body.taxBucket,
      includeInNetWorth: body.includeInNetWorth,
      interestRateBps:
        body.interestRatePercent !== undefined && body.interestRatePercent !== null
          ? Math.round(body.interestRatePercent * 100)
          : null,
      monthlyEmiPaise:
        body.monthlyEmiInr !== undefined && body.monthlyEmiInr !== null && body.monthlyEmiInr !== ""
          ? parseAmountToMinor(body.monthlyEmiInr)
          : null,
      monthlyContributionPaise:
        body.monthlyContributionInr !== undefined &&
        body.monthlyContributionInr !== null &&
        body.monthlyContributionInr !== ""
          ? parseAmountToMinor(body.monthlyContributionInr)
          : null,
      creditLimitPaise:
        body.creditLimitInr !== undefined && body.creditLimitInr !== null && body.creditLimitInr !== ""
          ? parseAmountToMinor(body.creditLimitInr)
          : null,
      maturityDate: body.maturityDate ?? null,
      linkedAssetId: body.linkedAssetId || null,
      color: body.color,
      notes: body.notes,
      openingNativeAmountMinor:
        body.openingValue !== undefined && body.openingValue !== ""
          ? parseAmountToMinor(body.openingValue)
          : undefined,
      openingFxRateMicros:
        body.openingFxRate !== undefined && body.openingFxRate !== ""
          ? parseFxRateToMicros(body.openingFxRate)
          : undefined,
      openingCostBasisInrPaise:
        body.openingCostBasisInr !== undefined &&
        body.openingCostBasisInr !== null &&
        body.openingCostBasisInr !== ""
          ? parseAmountToMinor(body.openingCostBasisInr)
          : null,
      openingValuationDate: body.openingValuationDate,
    });

    return jsonOk({ holding: serializeHolding(created) }, 201);
  } catch (err) {
    return handleApiError(err);
  }
}
