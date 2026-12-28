import { NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/server/db/prisma";
import { requireUser } from "@/server/modules/auth/auth.service";
import { handleApiError, jsonOk, serializeHolding, serializeSnapshot } from "@/server/http";
import { parseAmountToMinor } from "@/lib/money";
import { isValidClassForSide, HoldingSide } from "@/lib/taxonomy";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireUser();
    const { id } = await context.params;

    const holding = await prisma.holding.findFirst({
      where: { id, userId: user.id },
      include: {
        linkedAsset: { select: { id: true, name: true, currentValueInrPaise: true } },
        snapshots: { orderBy: { valuationDate: "desc" }, take: 60 },
      },
    });
    if (!holding) throw new Error("NOT_FOUND");

    return jsonOk({
      holding: serializeHolding(holding),
      snapshots: holding.snapshots.map((s) =>
        serializeSnapshot({
          ...s,
          holding: {
            name: holding.name,
            currency: holding.currency,
            side: holding.side,
            assetClass: holding.assetClass,
          },
        })
      ),
    });
  } catch (err) {
    return handleApiError(err);
  }
}

const UpdateHoldingSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  assetClass: z.string().min(2).max(40).optional(),
  subType: z.string().max(80).optional(),
  institution: z.string().max(100).optional(),
  tickerOrCode: z.string().max(60).optional(),
  liquidityTier: z.enum(["LIQUID", "SEMI_LIQUID", "ILLIQUID"]).optional(),
  taxBucket: z.enum(["TAXABLE", "TAX_DEFERRED", "TAX_EXEMPT"]).optional(),
  includeInNetWorth: z.boolean().optional(),
  status: z.enum(["ACTIVE", "CLOSED", "ARCHIVED"]).optional(),
  closedDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  interestRatePercent: z.number().min(0).max(100).nullable().optional(),
  monthlyEmiInr: z.union([z.number(), z.string()]).nullable().optional(),
  monthlyContributionInr: z.union([z.number(), z.string()]).nullable().optional(),
  linkedAssetId: z.string().nullable().optional(),
  notes: z.string().max(500).optional(),
});

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireUser();
    const { id } = await context.params;
    const body = UpdateHoldingSchema.parse(await req.json());

    const existing = await prisma.holding.findFirst({
      where: { id, userId: user.id },
    });
    if (!existing) throw new Error("NOT_FOUND");

    if (body.assetClass && !isValidClassForSide(existing.side as HoldingSide, body.assetClass)) {
      throw new Error(`Invalid class "${body.assetClass}" for ${existing.side}.`);
    }

    if (body.linkedAssetId) {
      const linked = await prisma.holding.findFirst({
        where: { id: body.linkedAssetId, userId: user.id, side: "ASSET" },
      });
      if (!linked) throw new Error("Linked asset not found or access denied.");
    }

    const updated = await prisma.holding.update({
      where: { id: existing.id },
      data: {
        ...(body.name !== undefined ? { name: body.name } : {}),
        ...(body.assetClass !== undefined ? { assetClass: body.assetClass } : {}),
        ...(body.subType !== undefined ? { subType: body.subType } : {}),
        ...(body.institution !== undefined ? { institution: body.institution } : {}),
        ...(body.tickerOrCode !== undefined ? { tickerOrCode: body.tickerOrCode } : {}),
        ...(body.liquidityTier !== undefined ? { liquidityTier: body.liquidityTier } : {}),
        ...(body.taxBucket !== undefined ? { taxBucket: body.taxBucket } : {}),
        ...(body.includeInNetWorth !== undefined
          ? { includeInNetWorth: body.includeInNetWorth }
          : {}),
        ...(body.status !== undefined ? { status: body.status } : {}),
        ...(body.closedDate !== undefined ? { closedDate: body.closedDate } : {}),
        ...(body.interestRatePercent !== undefined
          ? {
              interestRateBps:
                body.interestRatePercent === null
                  ? null
                  : Math.round(body.interestRatePercent * 100),
            }
          : {}),
        ...(body.monthlyEmiInr !== undefined
          ? {
              monthlyEmiPaise:
                body.monthlyEmiInr === null || body.monthlyEmiInr === ""
                  ? null
                  : parseAmountToMinor(body.monthlyEmiInr),
            }
          : {}),
        ...(body.monthlyContributionInr !== undefined
          ? {
              monthlyContributionPaise:
                body.monthlyContributionInr === null || body.monthlyContributionInr === ""
                  ? null
                  : parseAmountToMinor(body.monthlyContributionInr),
            }
          : {}),
        ...(body.linkedAssetId !== undefined ? { linkedAssetId: body.linkedAssetId } : {}),
        ...(body.notes !== undefined ? { notes: body.notes } : {}),
      },
      include: {
        linkedAsset: { select: { id: true, name: true, currentValueInrPaise: true } },
      },
    });

    return jsonOk({ holding: serializeHolding(updated) });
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

    const existing = await prisma.holding.findFirst({
      where: { id, userId: user.id },
    });
    if (!existing) throw new Error("NOT_FOUND");

    await prisma.holding.delete({ where: { id: existing.id } });
    return jsonOk({ deleted: true });
  } catch (err) {
    return handleApiError(err);
  }
}
