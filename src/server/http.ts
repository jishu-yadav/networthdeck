import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { formatINR, formatNativeCurrency, fxMicrosToNumber } from "@/lib/money";
import { getClassMeta } from "@/lib/taxonomy";

export function jsonOk<T>(data: T, status = 200) {
  return NextResponse.json(data, { status });
}

export function handleApiError(error: unknown) {
  if (error instanceof ZodError) {
    return NextResponse.json(
      { error: "Validation failed", details: error.flatten().fieldErrors },
      { status: 400 }
    );
  }
  if (error instanceof Error) {
    if (error.message === "UNAUTHORIZED") {
      return NextResponse.json({ error: "Please sign in to continue." }, { status: 401 });
    }
    if (error.message === "FORBIDDEN") {
      return NextResponse.json({ error: "Access denied." }, { status: 403 });
    }
    if (error.message === "NOT_FOUND") {
      return NextResponse.json({ error: "Resource not found." }, { status: 404 });
    }
    if (
      error.name.startsWith("Prisma") ||
      error.message.includes("prisma.") ||
      error.message.includes("SQLITE_") ||
      error.message.includes("P20")
    ) {
      console.error("[networthdeck-api] Database error:", error.name);
      return NextResponse.json({ error: "A database error occurred." }, { status: 500 });
    }
    return NextResponse.json({ error: error.message }, { status: 400 });
  }
  return NextResponse.json({ error: "Unexpected server error" }, { status: 500 });
}

export function serializeHolding(h: {
  id: string;
  side: string;
  assetClass: string;
  subType: string;
  name: string;
  institution: string;
  tickerOrCode: string;
  currency: string;
  liquidityTier: string;
  taxBucket: string;
  includeInNetWorth: boolean;
  status: string;
  closedDate: string | null;
  currentNativeAmountMinor: bigint;
  currentFxRateMicros: bigint;
  currentValueInrPaise: bigint;
  currentCostBasisInrPaise: bigint | null;
  currentValuationDate: string | null;
  interestRateBps: number | null;
  monthlyEmiPaise: bigint | null;
  monthlyContributionPaise?: bigint | null;
  creditLimitPaise: bigint | null;
  maturityDate: string | null;
  linkedAssetId: string | null;
  color: string;
  sortOrder: number;
  notes: string;
  tags: string;
  createdAt: Date;
  updatedAt: Date;
  linkedAsset?: { id: string; name: string; currentValueInrPaise: bigint } | null;
}) {
  let parsedTags: string[] = [];
  try {
    parsedTags = JSON.parse(h.tags);
  } catch {
    parsedTags = [];
  }
  const meta = getClassMeta(h.assetClass);
  const unrealizedGainPaise =
    h.currentCostBasisInrPaise !== null
      ? h.currentValueInrPaise - h.currentCostBasisInrPaise
      : null;

  return {
    id: h.id,
    side: h.side,
    assetClass: h.assetClass,
    assetClassLabel: meta.label,
    subType: h.subType,
    name: h.name,
    institution: h.institution,
    tickerOrCode: h.tickerOrCode,
    currency: h.currency,
    liquidityTier: h.liquidityTier,
    taxBucket: h.taxBucket,
    includeInNetWorth: h.includeInNetWorth,
    status: h.status,
    closedDate: h.closedDate,
    currentNativeAmountMinor: h.currentNativeAmountMinor.toString(),
    currentNativeFormatted: formatNativeCurrency(h.currentNativeAmountMinor, h.currency),
    currentFxRateMicros: h.currentFxRateMicros.toString(),
    currentFxRate: fxMicrosToNumber(h.currentFxRateMicros),
    currentValueInrPaise: h.currentValueInrPaise.toString(),
    currentValueFormatted: formatINR(h.currentValueInrPaise),
    currentCostBasisInrPaise: h.currentCostBasisInrPaise?.toString() ?? null,
    currentCostBasisFormatted:
      h.currentCostBasisInrPaise !== null ? formatINR(h.currentCostBasisInrPaise) : null,
    unrealizedGainPaise: unrealizedGainPaise?.toString() ?? null,
    unrealizedGainFormatted:
      unrealizedGainPaise !== null ? formatINR(unrealizedGainPaise, { signed: true }) : null,
    currentValuationDate: h.currentValuationDate,
    interestRateBps: h.interestRateBps,
    monthlyEmiPaise: h.monthlyEmiPaise?.toString() ?? null,
    monthlyEmiFormatted: h.monthlyEmiPaise !== null ? formatINR(h.monthlyEmiPaise) : null,
    monthlyContributionPaise: h.monthlyContributionPaise?.toString() ?? null,
    monthlyContributionFormatted:
      h.monthlyContributionPaise !== null && h.monthlyContributionPaise !== undefined
        ? formatINR(h.monthlyContributionPaise)
        : null,
    creditLimitPaise: h.creditLimitPaise?.toString() ?? null,
    maturityDate: h.maturityDate,
    linkedAssetId: h.linkedAssetId,
    linkedAsset: h.linkedAsset
      ? {
          id: h.linkedAsset.id,
          name: h.linkedAsset.name,
          currentValueInrPaise: h.linkedAsset.currentValueInrPaise.toString(),
          netEquityInrPaise: (h.linkedAsset.currentValueInrPaise - h.currentValueInrPaise).toString(),
        }
      : null,
    color: h.color,
    sortOrder: h.sortOrder,
    notes: h.notes,
    tags: parsedTags,
    createdAt: h.createdAt.toISOString(),
    updatedAt: h.updatedAt.toISOString(),
  };
}

export function serializeSnapshot(s: {
  id: string;
  holdingId: string;
  valuationDate: string;
  nativeAmountMinor: bigint;
  fxRateMicros: bigint;
  inrAmountPaise: bigint;
  costBasisInrPaise: bigint | null;
  quantityMicros: bigint | null;
  source: string;
  notes: string;
  createdAt: Date;
  holding?: { name: string; currency: string; side: string; assetClass: string };
}) {
  const currency = s.holding?.currency ?? "INR";
  return {
    id: s.id,
    holdingId: s.holdingId,
    holdingName: s.holding?.name ?? null,
    side: s.holding?.side ?? null,
    assetClass: s.holding?.assetClass ?? null,
    currency,
    valuationDate: s.valuationDate,
    nativeAmountMinor: s.nativeAmountMinor.toString(),
    nativeFormatted: formatNativeCurrency(s.nativeAmountMinor, currency),
    fxRateMicros: s.fxRateMicros.toString(),
    inrAmountPaise: s.inrAmountPaise.toString(),
    inrFormatted: formatINR(s.inrAmountPaise),
    costBasisInrPaise: s.costBasisInrPaise?.toString() ?? null,
    costBasisFormatted: s.costBasisInrPaise !== null ? formatINR(s.costBasisInrPaise) : null,
    quantityMicros: s.quantityMicros?.toString() ?? null,
    source: s.source,
    notes: s.notes,
    createdAt: s.createdAt.toISOString(),
  };
}
