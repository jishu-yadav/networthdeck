import { NextRequest } from "next/server";
import { prisma } from "@/server/db/prisma";
import { requireUser } from "@/server/modules/auth/auth.service";
import { ValuationEngine } from "@/server/valuation/engine";
import { handleApiError, jsonOk } from "@/server/http";

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireUser();
    const { id } = await context.params;
    const engine = new ValuationEngine(prisma);
    const result = await engine.deleteSnapshot(user.id, id);
    return jsonOk(result);
  } catch (err) {
    return handleApiError(err);
  }
}
