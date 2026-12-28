import { NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/server/db/prisma";
import { requireUser } from "@/server/modules/auth/auth.service";
import {
  commitPortfolioCsv,
  previewPortfolioCsv,
} from "@/server/modules/imports/csv-import.service";
import { handleApiError, jsonOk } from "@/server/http";
import { formatLocalDate } from "@/lib/dates";

const CsvImportSchema = z.object({
  mode: z.enum(["preview", "commit"]).default("preview"),
  csvText: z.string().min(5).max(500_000),
  fileName: z.string().max(120).optional(),
  valuationDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  aggregateByBroker: z.boolean().optional(),
});

export async function POST(req: NextRequest) {
  try {
    const user = await requireUser();
    const body = CsvImportSchema.parse(await req.json());
    const valuationDate = body.valuationDate ?? formatLocalDate();
    const fileName = body.fileName ?? "portfolio.csv";

    if (body.mode === "preview") {
      const preview = await previewPortfolioCsv(
        prisma,
        user.id,
        body.csvText,
        fileName,
        valuationDate,
        Boolean(body.aggregateByBroker)
      );
      const { _parsed: _omit, ...safePreview } = preview;
      void _omit;
      return jsonOk(safePreview);
    }

    const result = await commitPortfolioCsv(
      prisma,
      user.id,
      body.csvText,
      fileName,
      valuationDate,
      Boolean(body.aggregateByBroker)
    );
    return jsonOk(result, 201);
  } catch (err) {
    return handleApiError(err);
  }
}
