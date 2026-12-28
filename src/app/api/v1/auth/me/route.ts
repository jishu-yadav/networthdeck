import { NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/server/db/prisma";
import { getSessionUser, requireUser } from "@/server/modules/auth/auth.service";
import { handleApiError, jsonOk } from "@/server/http";
import { parseAmountToMinor } from "@/lib/money";

export async function GET() {
  try {
    const user = await getSessionUser();
    if (!user) {
      return jsonOk({
        user: null,
        demoEnabled: process.env.ENABLE_DEMO_LOGIN !== "false",
        signupsEnabled: process.env.ALLOW_SIGNUPS !== "false",
      });
    }
    return jsonOk({
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        baseCurrency: user.baseCurrency,
        locale: user.locale,
        monthlyExpenseBaselinePaise: user.monthlyExpenseBaselinePaise.toString(),
      },
      demoEnabled: process.env.ENABLE_DEMO_LOGIN !== "false",
      signupsEnabled: process.env.ALLOW_SIGNUPS !== "false",
    });
  } catch (err) {
    return handleApiError(err);
  }
}

const UpdateProfileSchema = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  locale: z.enum(["en", "hi"]).optional(),
  monthlyExpenseBaselineInr: z.union([z.number(), z.string()]).optional(),
});

export async function PATCH(req: NextRequest) {
  try {
    const user = await requireUser();
    const body = UpdateProfileSchema.parse(await req.json());

    const data: Record<string, unknown> = {};
    if (body.name !== undefined) data.name = body.name;
    if (body.locale !== undefined) data.locale = body.locale;
    if (body.monthlyExpenseBaselineInr !== undefined) {
      const paise = parseAmountToMinor(body.monthlyExpenseBaselineInr);
      if (paise < 0n) throw new Error("Monthly expense baseline cannot be negative.");
      data.monthlyExpenseBaselinePaise = paise;
    }

    const updated = await prisma.user.update({
      where: { id: user.id },
      data,
    });

    return jsonOk({
      user: {
        id: updated.id,
        email: updated.email,
        name: updated.name,
        baseCurrency: updated.baseCurrency,
        locale: updated.locale,
        monthlyExpenseBaselinePaise: updated.monthlyExpenseBaselinePaise.toString(),
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
