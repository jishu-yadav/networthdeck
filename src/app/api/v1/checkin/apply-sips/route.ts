import { NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/server/db/prisma";
import { requireUser } from "@/server/modules/auth/auth.service";
import { ValuationEngine } from "@/server/valuation/engine";
import { handleApiError, jsonOk } from "@/server/http";
import { formatLocalDate } from "@/lib/dates";
import { formatINR } from "@/lib/money";

const ApplySipsSchema = z.object({
  checkinDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  holdingIds: z.array(z.string()).optional(),
  label: z.string().max(120).optional(),
});

export async function POST(req: NextRequest) {
  try {
    const user = await requireUser();
    const raw = await req.json().catch(() => ({}));
    const body = ApplySipsSchema.parse(raw);

    const engine = new ValuationEngine(prisma);
    const session = await engine.applyMonthlyContributions({
      userId: user.id,
      checkinDate: body.checkinDate ?? formatLocalDate(),
      holdingIds: body.holdingIds,
      label: body.label,
    });

    return jsonOk(
      {
        session: {
          id: session.id,
          checkinDate: session.checkinDate,
          label: session.label,
          netWorthFormatted: formatINR(session.netWorthPaise),
          holdingsUpdatedCount: session.holdingsUpdatedCount,
        },
      },
      201
    );
  } catch (err) {
    return handleApiError(err);
  }
}
