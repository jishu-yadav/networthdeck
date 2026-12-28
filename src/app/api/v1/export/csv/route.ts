import { NextResponse } from "next/server";
import { prisma } from "@/server/db/prisma";
import { requireUser } from "@/server/modules/auth/auth.service";
import { handleApiError } from "@/server/http";
import { escapeCsvCell } from "@/lib/csv";
import { minorToDecimalString, fxMicrosToNumber } from "@/lib/money";
import { formatLocalDate } from "@/lib/dates";

export async function GET() {
  try {
    const user = await requireUser();
    const holdings = await prisma.holding.findMany({
      where: { userId: user.id, status: "ACTIVE" },
      orderBy: [{ side: "asc" }, { assetClass: "asc" }, { name: "asc" }],
    });

    const header = [
      "Name",
      "Side",
      "AssetClass",
      "SubType",
      "Institution",
      "Currency",
      "LiquidityTier",
      "IncludeInNetWorth",
      "NativeValue",
      "FxRate",
      "ValueINR",
      "CostBasisINR",
      "LastValuationDate",
      "InterestRatePct",
      "MonthlyEmiINR",
      "Notes",
    ];

    const lines = [header.join(",")];
    for (const h of holdings) {
      lines.push(
        [
          escapeCsvCell(h.name),
          escapeCsvCell(h.side),
          escapeCsvCell(h.assetClass),
          escapeCsvCell(h.subType),
          escapeCsvCell(h.institution),
          escapeCsvCell(h.currency),
          escapeCsvCell(h.liquidityTier),
          h.includeInNetWorth ? "true" : "false",
          minorToDecimalString(h.currentNativeAmountMinor),
          String(fxMicrosToNumber(h.currentFxRateMicros)),
          minorToDecimalString(h.currentValueInrPaise),
          h.currentCostBasisInrPaise !== null
            ? minorToDecimalString(h.currentCostBasisInrPaise)
            : "",
          escapeCsvCell(h.currentValuationDate ?? ""),
          h.interestRateBps !== null ? (h.interestRateBps / 100).toFixed(2) : "",
          h.monthlyEmiPaise !== null ? minorToDecimalString(h.monthlyEmiPaise) : "",
          escapeCsvCell(h.notes),
        ].join(",")
      );
    }

    const csv = lines.join("\n");
    return new NextResponse(csv, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="networthdeck-${formatLocalDate()}.csv"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
