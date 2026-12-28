import { NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/server/db/prisma";
import { requireUser } from "@/server/modules/auth/auth.service";
import { executeWealthTool } from "@/server/ai/tools";
import { handleApiError, jsonOk } from "@/server/http";

const ActionSchema = z.object({
  action: z.enum(["approve", "reject"]),
});

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireUser();
    const { id } = await context.params;
    const body = ActionSchema.parse(await req.json());

    const proposal = await prisma.pendingProposal.findFirst({
      where: { id, userId: user.id },
    });
    if (!proposal) throw new Error("NOT_FOUND");

    if (body.action === "reject") {
      await prisma.pendingProposal.update({
        where: { id: proposal.id },
        data: { status: "REJECTED", resolvedAt: new Date() },
      });
      return jsonOk({ status: "REJECTED", id: proposal.id });
    }

    const result = await executeWealthTool(prisma, user.id, "commit_proposal", {
      proposalId: proposal.id,
    });
    return jsonOk(result);
  } catch (err) {
    return handleApiError(err);
  }
}
