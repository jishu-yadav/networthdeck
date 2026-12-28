import { NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/server/db/prisma";
import { requireUser } from "@/server/modules/auth/auth.service";
import { handleApiError, jsonOk } from "@/server/http";
import { fxMicrosToNumber, parseFxRateToMicros } from "@/lib/money";
import { formatLocalDate } from "@/lib/dates";

export async function GET() {
  try {
    const user = await requireUser();
    const rates = await prisma.fxRate.findMany({
      where: { userId: user.id },
      orderBy: { fromCurrency: "asc" },
    });
    return jsonOk({
      rates: rates.map((r) => ({
        fromCurrency: r.fromCurrency,
        toCurrency: r.toCurrency,
        rateMicros: r.rateMicros.toString(),
        rate: fxMicrosToNumber(r.rateMicros),
        asOfDate: r.asOfDate,
      })),
    });
  } catch (err) {
    return handleApiError(err);
  }
}

const FxUpdateSchema = z.object({
  fromCurrency: z.enum(["USD", "EUR", "GBP", "SGD", "AED"]),
  rate: z.union([z.number(), z.string()]),
});

export async function PUT(req: NextRequest) {
  try {
    const user = await requireUser();
    const body = FxUpdateSchema.parse(await req.json());
    const rateMicros = parseFxRateToMicros(body.rate);

    const updated = await prisma.fxRate.upsert({
      where: {
        userId_fromCurrency_toCurrency: {
          userId: user.id,
          fromCurrency: body.fromCurrency,
          toCurrency: "INR",
        },
      },
      update: { rateMicros, asOfDate: formatLocalDate() },
      create: {
        userId: user.id,
        fromCurrency: body.fromCurrency,
        toCurrency: "INR",
        rateMicros,
        asOfDate: formatLocalDate(),
      },
    });

    return jsonOk({
      rate: {
        fromCurrency: updated.fromCurrency,
        toCurrency: updated.toCurrency,
        rateMicros: updated.rateMicros.toString(),
        rate: fxMicrosToNumber(updated.rateMicros),
        asOfDate: updated.asOfDate,
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
