import { NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/server/db/prisma";
import { requireUser } from "@/server/modules/auth/auth.service";
import { ValuationEngine } from "@/server/valuation/engine";
import { handleApiError, jsonOk, serializeSnapshot } from "@/server/http";
import { parseAmountToMinor, parseFxRateToMicros } from "@/lib/money";
import { formatLocalDate } from "@/lib/dates";

const SnapshotSchema = z.object({
  mode: z.enum(["set", "add"]).default("set"),
  valuationDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  nativeAmount: z.union([z.number(), z.string()]),
  fxRate: z.union([z.number(), z.string()]).optional(),
  costBasisInr: z.union([z.number(), z.string()]).nullable().optional(),
  notes: z.string().max(400).optional(),
});

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireUser();
    const { id } = await context.params;
    const body = SnapshotSchema.parse(await req.json());
    const valuationDate = body.valuationDate ?? formatLocalDate();
    const engine = new ValuationEngine(prisma);

    if (body.mode === "add") {
      const snapshot = await engine.addDepositOrPurchase({
        userId: user.id,
        holdingId: id,
        deltaNativeMinor: parseAmountToMinor(body.nativeAmount),
        valuationDate,
        source: "MANUAL",
        notes: body.notes,
      });
      return jsonOk({ snapshot: serializeSnapshot(snapshot) }, 201);
    }

    const snapshot = await engine.recordSnapshot({
      userId: user.id,
      holdingId: id,
      valuationDate,
      nativeAmountMinor: parseAmountToMinor(body.nativeAmount),
      fxRateMicros:
        body.fxRate !== undefined && body.fxRate !== ""
          ? parseFxRateToMicros(body.fxRate)
          : undefined,
      costBasisInrPaise:
        body.costBasisInr === undefined
          ? undefined
          : body.costBasisInr === null || body.costBasisInr === ""
            ? null
            : parseAmountToMinor(body.costBasisInr),
      notes: body.notes,
      source: "MANUAL",
    });

    return jsonOk({ snapshot: serializeSnapshot(snapshot) }, 201);
  } catch (err) {
    return handleApiError(err);
  }
}
