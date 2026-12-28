import { NextRequest } from "next/server";
import { prisma } from "@/server/db/prisma";
import { createSession } from "@/server/modules/auth/auth.service";
import { handleApiError, jsonOk } from "@/server/http";
import { checkRateLimit, getClientIp } from "@/server/rate-limit";
import { seedDemoWorkspace } from "../../../../../../prisma/seed";

export async function POST(req: NextRequest) {
  try {
    if (process.env.ENABLE_DEMO_LOGIN === "false") {
      return jsonOk({ error: "Demo workspace login is disabled." }, 403);
    }

    const ip = getClientIp(req.headers);
    const rl = checkRateLimit(`demo:${ip}`, 30, 15 * 60_000);
    if (!rl.allowed) {
      return jsonOk({ error: "Rate limit exceeded." }, 429);
    }

    const user = await seedDemoWorkspace(prisma);
    await createSession(user.id);

    return jsonOk({
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        baseCurrency: user.baseCurrency,
        locale: user.locale,
        monthlyExpenseBaselinePaise: user.monthlyExpenseBaselinePaise.toString(),
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
