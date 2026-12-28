import { NextRequest } from "next/server";
import { prisma } from "@/server/db/prisma";
import { requireUser } from "@/server/modules/auth/auth.service";
import { handleApiError, jsonOk } from "@/server/http";

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireUser();
    const { id } = await context.params;

    const existing = await prisma.apiToken.findFirst({
      where: { id, userId: user.id },
    });
    if (!existing) throw new Error("NOT_FOUND");

    await prisma.apiToken.update({
      where: { id: existing.id },
      data: { revokedAt: new Date() },
    });
    return jsonOk({ revoked: true });
  } catch (err) {
    return handleApiError(err);
  }
}
