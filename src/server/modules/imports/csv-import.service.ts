import crypto from "crypto";
import { PrismaClient } from "@prisma/client";
import { parseCsvText } from "@/lib/csv";
import { formatLocalDate, isValidIsoDate } from "@/lib/dates";
import {
  formatINR,
  parseAmountToMinor,
  parseFxRateToMicros,
} from "@/lib/money";
import { HoldingSide, isValidClassForSide } from "@/lib/taxonomy";
import { ValuationEngine } from "@/server/valuation/engine";

export type BrokerFormat =
  | "ZERODHA_KITE"
  | "GROWW"
  | "MFCENTRAL"
  | "GENERIC_CSV";

export interface ParsedHoldingRow {
  rowIndex: number;
  name: string;
  institution: string;
  side: HoldingSide;
  assetClass: string;
  currency: string;
  nativeAmountMinor: bigint;
  valueInrPaise: bigint;
  costBasisInrPaise: bigint | null;
  quantityMicros: bigint | null;
  matchedHoldingId: string | null;
  matchedHoldingName: string | null;
  previousValueInrPaise: bigint | null;
  action: "UPDATE_EXISTING" | "CREATE_NEW";
}

function parseOptionalNumber(raw: string | undefined): number | null {
  if (!raw) return null;
  const cleaned = raw.replace(/[₹$€£,\s%]/g, "");
  if (!cleaned) return null;
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : null;
}

function normalizeHeader(h: string): string {
  return h.toLowerCase().replace(/[^a-z0-9]/g, "");
}

export function detectBrokerFormat(headers: string[]): BrokerFormat {
  const norm = headers.map(normalizeHeader);
  if (
    norm.includes("instrument") &&
    (norm.includes("curval") || norm.includes("ltp") || norm.includes("avgcost"))
  ) {
    return "ZERODHA_KITE";
  }
  if (
    norm.some((h) => h.includes("schemename") || h.includes("amc")) &&
    norm.some((h) => h.includes("currentvalue") || h.includes("marketvalue"))
  ) {
    return "MFCENTRAL";
  }
  if (
    norm.some((h) => h.includes("stockname") || h.includes("fundname")) &&
    norm.some((h) => h.includes("currentvalue") || h.includes("closingvalue"))
  ) {
    return "GROWW";
  }
  return "GENERIC_CSV";
}

function classifyInstrument(name: string, format: BrokerFormat): { side: HoldingSide; assetClass: string; institution: string } {
  const lower = name.toLowerCase();
  if (lower.includes("sgb") || lower.includes("gold")) {
    return {
      side: "ASSET",
      assetClass: "GOLD",
      institution: format === "ZERODHA_KITE" ? "Zerodha" : format === "GROWW" ? "Groww" : "MFCentral",
    };
  }
  if (lower.includes("liquid") || lower.includes("gilt") || lower.includes("debt") || lower.includes("bond")) {
    return {
      side: "ASSET",
      assetClass: "FIXED_INCOME",
      institution: format === "ZERODHA_KITE" ? "Zerodha" : format === "GROWW" ? "Groww" : "MFCentral",
    };
  }
  if (lower.includes("nasdaq") || lower.includes("s&p") || lower.includes("us ") || lower.includes("international")) {
    return {
      side: "ASSET",
      assetClass: "EQUITY_GLOBAL",
      institution: format === "ZERODHA_KITE" ? "Zerodha" : format === "GROWW" ? "Groww" : "MFCentral",
    };
  }
  return {
    side: "ASSET",
    assetClass: "EQUITY_DOMESTIC",
    institution:
      format === "ZERODHA_KITE"
        ? "Zerodha"
        : format === "GROWW"
          ? "Groww"
          : format === "MFCENTRAL"
            ? "MFCentral"
            : "Imported",
  };
}

export async function previewPortfolioCsv(
  db: PrismaClient,
  userId: string,
  csvText: string,
  fileName: string = "portfolio.csv",
  valuationDate: string = formatLocalDate(),
  aggregateByBroker: boolean = false
) {
  if (!isValidIsoDate(valuationDate)) {
    throw new Error("Invalid valuation date.");
  }

  const rawRows = parseCsvText(csvText);
  if (rawRows.length < 2) {
    throw new Error("CSV must include a header row and at least one holding row.");
  }

  const headers = rawRows[0];
  const normHeaders = headers.map(normalizeHeader);
  const brokerFormat = detectBrokerFormat(headers);
  const fileHash = crypto.createHash("sha256").update(csvText.trim()).digest("hex");

  const [existingBatch, existingHoldings] = await Promise.all([
    db.importBatch.findFirst({ where: { userId, fileHash } }),
    db.holding.findMany({ where: { userId, status: "ACTIVE" } }),
  ]);

  const idxOf = (...candidates: string[]) =>
    normHeaders.findIndex((h) => candidates.some((c) => h === c || h.includes(c)));

  const nameIdx = idxOf("instrument", "schemename", "stockname", "fundname", "holding", "name");
  const valIdx = idxOf("curval", "currentvalue", "marketvalue", "closingvalue", "value", "amount", "balance");
  const qtyIdx = idxOf("qty", "quantity", "units");
  const ltpIdx = idxOf("ltp", "nav", "price");
  const avgCostIdx = idxOf("avgcost", "avgprice");
  const investedIdx = idxOf("invested", "costbasis", "investedamount", "costvalue", "buyvalue");
  const sideIdx = idxOf("side");
  const classIdx = idxOf("assetclass", "class", "category");
  const instIdx = idxOf("institution", "broker", "amc", "platform");
  const currIdx = idxOf("currency");
  const fxIdx = idxOf("fxrate", "exchangerate");

  if (nameIdx === -1) {
    throw new Error("Could not detect a Name / Instrument / Scheme Name column in the CSV.");
  }
  if (valIdx === -1 && (qtyIdx === -1 || ltpIdx === -1)) {
    throw new Error("Could not detect a Current Value / Value (or Qty + LTP) column in the CSV.");
  }

  const parsed: ParsedHoldingRow[] = [];
  const errors: string[] = [];

  for (let i = 1; i < rawRows.length; i++) {
    const r = rawRows[i];
    const name = (r[nameIdx] ?? "").trim();
    if (!name || /^total$/i.test(name)) continue;

    try {
      const qtyNum = qtyIdx >= 0 ? parseOptionalNumber(r[qtyIdx]) : null;
      const ltpNum = ltpIdx >= 0 ? parseOptionalNumber(r[ltpIdx]) : null;
      const avgCostNum = avgCostIdx >= 0 ? parseOptionalNumber(r[avgCostIdx]) : null;

      let valueNum = valIdx >= 0 ? parseOptionalNumber(r[valIdx]) : null;
      if (valueNum === null && qtyNum !== null && ltpNum !== null) {
        valueNum = qtyNum * ltpNum;
      }
      if (valueNum === null || valueNum < 0) {
        errors.push(`Row ${i + 1} (${name}): missing or negative value.`);
        continue;
      }

      let costNum = investedIdx >= 0 ? parseOptionalNumber(r[investedIdx]) : null;
      if (costNum === null && qtyNum !== null && avgCostNum !== null) {
        costNum = qtyNum * avgCostNum;
      }

      const defaults = classifyInstrument(name, brokerFormat);
      const rawSide = sideIdx >= 0 ? (r[sideIdx] ?? "").toUpperCase().trim() : "";
      const side: HoldingSide = rawSide === "LIABILITY" ? "LIABILITY" : defaults.side;
      const rawClass = classIdx >= 0 ? (r[classIdx] ?? "").toUpperCase().trim() : "";
      const assetClass = isValidClassForSide(side, rawClass) ? rawClass : defaults.assetClass;
      const institution = (instIdx >= 0 ? r[instIdx] : "")?.trim() || defaults.institution;
      const currency = ((currIdx >= 0 ? r[currIdx] : "")?.trim() || "INR").toUpperCase();
      const fxRateNum = fxIdx >= 0 ? parseOptionalNumber(r[fxIdx]) : null;
      const fxMicros =
        currency === "INR"
          ? 1_000_000n
          : fxRateNum && fxRateNum > 0
            ? parseFxRateToMicros(fxRateNum)
            : 84_500_000n;

      const nativeMinor = parseAmountToMinor(valueNum);
      const valueInrPaise =
        currency === "INR"
          ? nativeMinor
          : (nativeMinor * fxMicros + 500_000n) / 1_000_000n;
      const costBasisInrPaise =
        costNum !== null && costNum >= 0 ? parseAmountToMinor(costNum) : null;
      const quantityMicros =
        qtyNum !== null && qtyNum >= 0 ? BigInt(Math.round(qtyNum * 1_000_000)) : null;

      const match = existingHoldings.find(
        (h) =>
          h.name.toLowerCase() === name.toLowerCase() ||
          (h.tickerOrCode && h.tickerOrCode.toLowerCase() === name.toLowerCase())
      );

      parsed.push({
        rowIndex: i + 1,
        name,
        institution,
        side,
        assetClass,
        currency,
        nativeAmountMinor: nativeMinor,
        valueInrPaise,
        costBasisInrPaise,
        quantityMicros,
        matchedHoldingId: match?.id ?? null,
        matchedHoldingName: match?.name ?? null,
        previousValueInrPaise: match ? match.currentValueInrPaise : null,
        action: match ? "UPDATE_EXISTING" : "CREATE_NEW",
      });
    } catch (err) {
      errors.push(
        `Row ${i + 1} (${name}): ${err instanceof Error ? err.message : "Parse error"}`
      );
    }
  }

  // Optional broker rollup mode: group individual Zerodha/Groww tickers into one basket per asset class
  let finalRows = parsed;
  if (aggregateByBroker && brokerFormat !== "GENERIC_CSV" && parsed.length > 0) {
    const grouped = new Map<string, ParsedHoldingRow>();
    for (const row of parsed) {
      const key = `${row.institution}::${row.assetClass}`;
      const existing = grouped.get(key);
      if (!existing) {
        const basketName = `${row.institution} ${row.assetClass === "GOLD" ? "Gold / SGB" : row.assetClass === "FIXED_INCOME" ? "Debt Holdings" : "Portfolio"}`;
        const match = existingHoldings.find(
          (h) =>
            h.name.toLowerCase() === basketName.toLowerCase() ||
            (h.institution.toLowerCase() === row.institution.toLowerCase() &&
              h.assetClass === row.assetClass)
        );
        grouped.set(key, {
          ...row,
          name: match?.name ?? basketName,
          matchedHoldingId: match?.id ?? null,
          matchedHoldingName: match?.name ?? null,
          previousValueInrPaise: match?.currentValueInrPaise ?? null,
          action: match ? "UPDATE_EXISTING" : "CREATE_NEW",
          quantityMicros: null,
        });
      } else {
        existing.nativeAmountMinor += row.nativeAmountMinor;
        existing.valueInrPaise += row.valueInrPaise;
        if (row.costBasisInrPaise !== null) {
          existing.costBasisInrPaise = (existing.costBasisInrPaise ?? 0n) + row.costBasisInrPaise;
        }
      }
    }
    finalRows = Array.from(grouped.values());
  }

  const totalImportedInrPaise = finalRows.reduce((acc, r) => acc + r.valueInrPaise, 0n);

  return {
    fileName,
    fileHash,
    brokerFormat,
    valuationDate,
    duplicateFileWarning: existingBatch
      ? `This exact CSV file was previously imported on ${existingBatch.valuationDate} (${existingBatch.committedCount} rows).`
      : null,
    rowCount: finalRows.length,
    updateCount: finalRows.filter((r) => r.action === "UPDATE_EXISTING").length,
    createCount: finalRows.filter((r) => r.action === "CREATE_NEW").length,
    totalImportedInrPaise: totalImportedInrPaise.toString(),
    totalImportedFormatted: formatINR(totalImportedInrPaise),
    errors,
    rows: finalRows.map((r) => ({
      rowIndex: r.rowIndex,
      name: r.name,
      institution: r.institution,
      side: r.side,
      assetClass: r.assetClass,
      currency: r.currency,
      nativeAmountMinor: r.nativeAmountMinor.toString(),
      valueInrPaise: r.valueInrPaise.toString(),
      valueFormatted: formatINR(r.valueInrPaise),
      costBasisInrPaise: r.costBasisInrPaise?.toString() ?? null,
      costBasisFormatted: r.costBasisInrPaise !== null ? formatINR(r.costBasisInrPaise) : null,
      matchedHoldingId: r.matchedHoldingId,
      matchedHoldingName: r.matchedHoldingName,
      previousValueFormatted:
        r.previousValueInrPaise !== null ? formatINR(r.previousValueInrPaise) : null,
      action: r.action,
    })),
    _parsed: finalRows,
  };
}

export async function commitPortfolioCsv(
  db: PrismaClient,
  userId: string,
  csvText: string,
  fileName: string = "portfolio.csv",
  valuationDate: string = formatLocalDate(),
  aggregateByBroker: boolean = false
) {
  const preview = await previewPortfolioCsv(
    db,
    userId,
    csvText,
    fileName,
    valuationDate,
    aggregateByBroker
  );
  if (preview._parsed.length === 0) {
    throw new Error("No valid holding rows to import.");
  }

  const engine = new ValuationEngine(db);

  const batch = await db.importBatch.create({
    data: {
      userId,
      brokerFormat: preview.brokerFormat,
      fileName,
      fileHash: preview.fileHash,
      valuationDate,
      rowCount: preview._parsed.length,
      committedCount: 0,
    },
  });

  let committedCount = 0;
  for (const row of preview._parsed) {
    if (row.matchedHoldingId) {
      await engine.recordSnapshot({
        userId,
        holdingId: row.matchedHoldingId,
        valuationDate,
        nativeAmountMinor: row.nativeAmountMinor,
        costBasisInrPaise: row.costBasisInrPaise,
        quantityMicros: row.quantityMicros,
        source: "CSV_IMPORT",
        importBatchId: batch.id,
        notes: `Imported from ${fileName} (${preview.brokerFormat})`,
      });
    } else {
      const created = await engine.createHolding({
        userId,
        side: row.side,
        assetClass: row.assetClass,
        name: row.name,
        institution: row.institution,
        currency: row.currency,
        openingNativeAmountMinor: row.nativeAmountMinor,
        openingCostBasisInrPaise: row.costBasisInrPaise,
        openingQuantityMicros: row.quantityMicros,
        openingValuationDate: valuationDate,
        source: "CSV_IMPORT",
      });
      // Tag opening snapshot with importBatchId
      await db.valuationSnapshot.updateMany({
        where: { holdingId: created.id, valuationDate },
        data: { importBatchId: batch.id },
      });
    }
    committedCount++;
  }

  await db.importBatch.update({
    where: { id: batch.id },
    data: { committedCount },
  });

  return {
    batchId: batch.id,
    brokerFormat: preview.brokerFormat,
    valuationDate,
    committedCount,
    totalImportedFormatted: preview.totalImportedFormatted,
  };
}
