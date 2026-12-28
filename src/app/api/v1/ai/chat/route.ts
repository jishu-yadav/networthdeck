import { NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/server/db/prisma";
import { requireUser } from "@/server/modules/auth/auth.service";
import { runWealthAgent } from "@/server/ai/agent.service";
import { handleApiError, jsonOk } from "@/server/http";
import { checkRateLimit } from "@/server/rate-limit";

export async function GET(req: NextRequest) {
  try {
    const user = await requireUser();
    const threadId = req.nextUrl.searchParams.get("threadId");

    const threads = await prisma.chatThread.findMany({
      where: { userId: user.id },
      orderBy: { updatedAt: "desc" },
      take: 15,
    });

    const activeId = threadId ?? threads[0]?.id ?? null;
    const messages = activeId
      ? await prisma.chatMessage.findMany({
          where: { threadId: activeId, thread: { userId: user.id } },
          orderBy: { createdAt: "asc" },
          take: 50,
        })
      : [];

    const proposalIds = messages
      .map((m) => m.proposalId)
      .filter((id): id is string => Boolean(id));
    const proposals = proposalIds.length
      ? await prisma.pendingProposal.findMany({
          where: { id: { in: proposalIds }, userId: user.id },
        })
      : [];
    const propMap = new Map(
      proposals.map((p) => [
        p.id,
        {
          id: p.id,
          status: p.status,
          payload: JSON.parse(p.payloadJson),
          warningMessage: p.warningMessage,
        },
      ])
    );

    return jsonOk({
      activeThreadId: activeId,
      threads: threads.map((t) => ({
        id: t.id,
        title: t.title,
        updatedAt: t.updatedAt.toISOString(),
      })),
      messages: messages.map((m) => ({
        id: m.id,
        role: m.role,
        content: m.content,
        toolTraces: JSON.parse(m.toolCallsJson || "[]"),
        proposal: m.proposalId ? propMap.get(m.proposalId) ?? null : null,
        createdAt: m.createdAt.toISOString(),
      })),
    });
  } catch (err) {
    return handleApiError(err);
  }
}

const ChatBodySchema = z.object({
  message: z.string().trim().min(1).max(2000),
  threadId: z.string().optional(),
  locale: z.enum(["en", "hi"]).optional(),
});

export async function POST(req: NextRequest) {
  try {
    const user = await requireUser();
    const rl = checkRateLimit(`ai:${user.id}`, 30, 60_000);
    if (!rl.allowed) {
      return jsonOk(
        { error: "AI rate limit reached. Please wait a moment." },
        429
      );
    }

    const body = ChatBodySchema.parse(await req.json());
    const result = await runWealthAgent(
      prisma,
      user.id,
      body.message,
      body.threadId,
      body.locale ?? user.locale
    );
    return jsonOk(result);
  } catch (err) {
    return handleApiError(err);
  }
}
