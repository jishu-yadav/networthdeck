import { NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/server/db/prisma";
import { createApiToken, requireUser } from "@/server/modules/auth/auth.service";
import { handleApiError, jsonOk } from "@/server/http";

export async function GET() {
  try {
    const user = await requireUser();
    const tokens = await prisma.apiToken.findMany({
      where: { userId: user.id, revokedAt: null },
      orderBy: { createdAt: "desc" },
    });
    return jsonOk({
      tokens: tokens.map((t) => ({
        id: t.id,
        name: t.name,
        tokenPrefix: t.tokenPrefix,
        lastUsedAt: t.lastUsedAt?.toISOString() ?? null,
        createdAt: t.createdAt.toISOString(),
      })),
    });
  } catch (err) {
    return handleApiError(err);
  }
}

const CreateTokenSchema = z.object({
  name: z.string().trim().min(1).max(80).default("MCP Client Token"),
});

export async function POST(req: NextRequest) {
  try {
    const user = await requireUser();
    const body = CreateTokenSchema.parse(await req.json());
    const created = await createApiToken(user.id, body.name);
    return jsonOk(created, 201);
  } catch (err) {
    return handleApiError(err);
  }
}
