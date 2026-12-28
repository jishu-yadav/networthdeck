import { NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/server/db/prisma";
import {
  bootstrapNewUser,
  createSession,
  hashPassword,
} from "@/server/modules/auth/auth.service";
import { handleApiError, jsonOk } from "@/server/http";
import { checkRateLimit, getClientIp } from "@/server/rate-limit";

const SignupSchema = z.object({
  name: z.string().trim().min(2).max(80),
  email: z.string().trim().email().max(120),
  password: z.string().min(8).max(128),
});

export async function POST(req: NextRequest) {
  try {
    if (process.env.ALLOW_SIGNUPS === "false") {
      return jsonOk({ error: "Public signups are disabled on this instance." }, 403);
    }

    const ip = getClientIp(req.headers);
    const rl = checkRateLimit(`signup:${ip}`, 10, 15 * 60_000);
    if (!rl.allowed) {
      return jsonOk(
        { error: "Too many signup attempts. Please try again shortly." },
        429
      );
    }

    const body = SignupSchema.parse(await req.json());
    const email = body.email.toLowerCase();

    const exists = await prisma.user.findUnique({ where: { email } });
    if (exists) {
      return jsonOk({ error: "An account with this email already exists." }, 409);
    }

    const user = await prisma.user.create({
      data: {
        email,
        name: body.name,
        passwordHash: hashPassword(body.password),
      },
    });

    await bootstrapNewUser(prisma, user.id);
    await createSession(user.id);

    return jsonOk(
      {
        user: {
          id: user.id,
          email: user.email,
          name: user.name,
          baseCurrency: user.baseCurrency,
          locale: user.locale,
          monthlyExpenseBaselinePaise: user.monthlyExpenseBaselinePaise.toString(),
        },
      },
      201
    );
  } catch (err) {
    return handleApiError(err);
  }
}
