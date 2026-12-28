import { NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/server/db/prisma";
import { createSession, verifyPassword } from "@/server/modules/auth/auth.service";
import { handleApiError, jsonOk } from "@/server/http";
import { checkRateLimit, getClientIp } from "@/server/rate-limit";

const LoginSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(1),
});

export async function POST(req: NextRequest) {
  try {
    const ip = getClientIp(req.headers);
    const rl = checkRateLimit(`login:${ip}`, 20, 15 * 60_000);
    if (!rl.allowed) {
      return jsonOk(
        { error: "Too many login attempts. Please wait a few minutes." },
        429
      );
    }

    const body = LoginSchema.parse(await req.json());
    const user = await prisma.user.findUnique({
      where: { email: body.email.toLowerCase() },
    });

    if (!user || !verifyPassword(body.password, user.passwordHash)) {
      return jsonOk({ error: "Invalid email or password." }, 401);
    }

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
