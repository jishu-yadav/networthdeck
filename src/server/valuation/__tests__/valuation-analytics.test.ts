import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { execSync } from "child_process";
import fs from "fs";
import path from "path";
import { PrismaClient } from "@prisma/client";
import {
  convertNativeToInrPaise,
  formatINR,
  parseAmountToMinor,
  parseFxRateToMicros,
} from "@/lib/money";
import { ValuationEngine } from "@/server/valuation/engine";
import {
  analyzeAssetAllocation,
  compareNetWorthChange,
  computeNetWorthHistory,
  computeNetWorthSummary,
  projectGoalDeterministic,
} from "@/server/modules/analytics/analytics.service";
import { bootstrapNewUser, hashPassword } from "@/server/modules/auth/auth.service";

const TEST_DB_PATH = path.resolve(process.cwd(), "prisma/test.db");
const TEST_DB_URL = `file:${TEST_DB_PATH}`;

let prisma: PrismaClient;
let userId: string;
let otherUserId: string;

beforeAll(async () => {
  if (fs.existsSync(TEST_DB_PATH)) fs.unlinkSync(TEST_DB_PATH);
  execSync("npx prisma db push --skip-generate", {
    env: { ...process.env, DATABASE_URL: TEST_DB_URL },
    stdio: "pipe",
  });
  prisma = new PrismaClient({ datasources: { db: { url: TEST_DB_URL } } });

  const u1 = await prisma.user.create({
    data: {
      email: "test1@networthdeck.app",
      name: "Test Investor",
      passwordHash: hashPassword("Secret123!"),
      monthlyExpenseBaselinePaise: parseAmountToMinor(100000),
    },
  });
  userId = u1.id;
  await bootstrapNewUser(prisma, userId);

  const u2 = await prisma.user.create({
    data: {
      email: "other@networthdeck.app",
      name: "Other Tenant",
      passwordHash: hashPassword("Secret123!"),
    },
  });
  otherUserId = u2.id;
});

afterAll(async () => {
  await prisma.$disconnect();
  if (fs.existsSync(TEST_DB_PATH)) fs.unlinkSync(TEST_DB_PATH);
});

describe("Exact BigInt Paise & FX Arithmetic", () => {
  it("converts INR and USD amounts with zero floating-point drift", () => {
    expect(parseAmountToMinor("1,25,000.50")).toBe(12500050n);
    expect(formatINR(12500050n)).toBe("₹1,25,000.50");
    expect(formatINR(1250000000n, { compact: true })).toBe("₹1.25Cr");

    // $1,000.50 @ ₹84.50 -> ₹84,542.25 = 8454225n paise
    const usdCents = parseAmountToMinor("$1,000.50");
    const fx = parseFxRateToMicros(84.5);
    expect(convertNativeToInrPaise(usdCents, fx)).toBe(8454225n);
  });
});

describe("ValuationEngine & Net Worth Invariants", () => {
  it("computes Net Worth, Liquid Net Worth, linked equity, carry-forward, and attribution accurately", async () => {
    const engine = new ValuationEngine(prisma);

    // 1. Bank account: ₹4L on Jan 31, ₹5L on Feb 28
    const bank = await engine.createHolding({
      userId,
      side: "ASSET",
      assetClass: "CASH_BANK",
      name: "HDFC Savings",
      openingNativeAmountMinor: parseAmountToMinor(400000),
      openingValuationDate: "2026-01-31",
    });

    // 2. Equity MF: ₹10L (cost ₹8L) on Jan 31, ₹12.5L (cost ₹9L) on Feb 28 -> +₹1L contribution, +₹1.5L market gain
    const mf = await engine.createHolding({
      userId,
      side: "ASSET",
      assetClass: "EQUITY_DOMESTIC",
      name: "Nifty 50 Index",
      openingNativeAmountMinor: parseAmountToMinor(1000000),
      openingCostBasisInrPaise: parseAmountToMinor(800000),
      openingValuationDate: "2026-01-31",
    });

    // 3. US RSU: $10,000 @ ₹84.00 = ₹8.4L on Jan 31 (carried forward to Feb 28 without updating!)
    await engine.createHolding({
      userId,
      side: "ASSET",
      assetClass: "EQUITY_GLOBAL",
      name: "US RSUs",
      currency: "USD",
      openingNativeAmountMinor: parseAmountToMinor(10000),
      openingFxRateMicros: parseFxRateToMicros(84),
      openingValuationDate: "2026-01-31",
    });

    // 4. Property + Linked Home Loan (no double counting!)
    const flat = await engine.createHolding({
      userId,
      side: "ASSET",
      assetClass: "REAL_ESTATE",
      name: "Flat",
      openingNativeAmountMinor: parseAmountToMinor(8000000),
      openingValuationDate: "2026-01-31",
    });
    const loan = await engine.createHolding({
      userId,
      side: "LIABILITY",
      assetClass: "HOME_LOAN",
      name: "SBI Home Loan",
      linkedAssetId: flat.id,
      interestRateBps: 850,
      monthlyEmiPaise: parseAmountToMinor(40000),
      openingNativeAmountMinor: parseAmountToMinor(4000000),
      openingValuationDate: "2026-01-31",
    });

    // 5. Excluded ESOPs (must NOT inflate Net Worth)
    await engine.createHolding({
      userId,
      side: "ASSET",
      assetClass: "ALTERNATIVES",
      name: "Unvested ESOPs",
      includeInNetWorth: false,
      openingNativeAmountMinor: parseAmountToMinor(1500000),
      openingValuationDate: "2026-01-31",
    });

    // Run Feb 28 Monthly Check-In updating Bank, MF, and Home Loan
    await engine.runMonthlyCheckin({
      userId,
      checkinDate: "2026-02-28",
      label: "Feb 2026 Check-in",
      items: [
        { holdingId: bank.id, nativeAmountMinor: parseAmountToMinor(500000) },
        {
          holdingId: mf.id,
          nativeAmountMinor: parseAmountToMinor(1250000),
          costBasisInrPaise: parseAmountToMinor(900000),
        },
        { holdingId: loan.id, nativeAmountMinor: parseAmountToMinor(3950000) },
      ],
    });

    // Verify Feb 28 summary:
    // Assets = Bank 5L + MF 12.5L + RSU 8.4L (carried forward!) + Flat 80L = 105.9L = 1,05,90,000
    // Liabilities = Home Loan 39.5L
    // Net Worth = 66.4L = 66,40,000
    const summary = await computeNetWorthSummary(prisma, userId, "2026-02-28");
    expect(BigInt(summary.kpis.totalAssetsPaise)).toBe(parseAmountToMinor(10590000));
    expect(BigInt(summary.kpis.totalLiabilitiesPaise)).toBe(parseAmountToMinor(3950000));
    expect(BigInt(summary.kpis.netWorthPaise)).toBe(parseAmountToMinor(6640000));
    expect(BigInt(summary.kpis.excludedAssetsPaise)).toBe(parseAmountToMinor(1500000));
    // Liquid assets = Bank 5L + MF 12.5L + RSU 8.4L = 25.9L
    expect(BigInt(summary.kpis.liquidNetWorthPaise)).toBe(parseAmountToMinor(2590000));
    // Emergency runway = Cash 5L / 1L monthly baseline = 5.0 months
    expect(summary.kpis.emergencyRunwayMonths).toBe(5);
    // Linked property equity = 80L - 39.5L = 40.5L
    expect(summary.linkedEquityPairs).toHaveLength(1);
    expect(BigInt(summary.linkedEquityPairs[0].netEquityPaise)).toBe(parseAmountToMinor(4050000));

    // Verify attribution Jan 31 -> Feb 28:
    // Total ΔNW = +1L (bank) + 2.5L (MF) + 0.5L (loan paydown) = +4.0L
    const attr = await compareNetWorthChange(prisma, userId, "2026-01-31", "2026-02-28");
    expect(BigInt(attr.totalDeltaPaise)).toBe(parseAmountToMinor(400000));
    expect(BigInt(attr.attribution.trackedContributionsPaise)).toBe(parseAmountToMinor(100000));
    expect(BigInt(attr.attribution.trackedMarketGainsPaise)).toBe(parseAmountToMinor(150000));
    expect(BigInt(attr.attribution.debtPaydownImpactPaise)).toBe(parseAmountToMinor(50000));

    // Verify history carries forward cleanly
    const hist = await computeNetWorthHistory(prisma, userId, 3, "2026-02-28");
    expect(hist.series).toHaveLength(3);
    expect(BigInt(hist.series[hist.series.length - 1].netWorthPaise)).toBe(
      parseAmountToMinor(6640000)
    );

    // Verify asset allocation targets sum strictly to 10000 bps
    const alloc = await analyzeAssetAllocation(prisma, userId);
    expect(alloc.targetSumBps).toBe(10000);
  });

  it("blocks cross-tenant IDOR snapshot writes and linked asset references", async () => {
    const engine = new ValuationEngine(prisma);
    const holding = await prisma.holding.findFirstOrThrow({ where: { userId } });

    await expect(
      engine.recordSnapshot({
        userId: otherUserId,
        holdingId: holding.id,
        valuationDate: "2026-03-01",
        nativeAmountMinor: parseAmountToMinor(999999),
      })
    ).rejects.toThrow("NOT_FOUND");

    await expect(
      engine.createHolding({
        userId: otherUserId,
        side: "LIABILITY",
        assetClass: "HOME_LOAN",
        name: "Evil Loan",
        linkedAssetId: holding.id,
      })
    ).rejects.toThrow("Linked asset not found");
  });

  it("computes deterministic FIRE / wealth goal compounding without floats", () => {
    const res = projectGoalDeterministic({
      currentCorpusPaise: parseAmountToMinor(5000000), // ₹50L
      targetInrPaise: parseAmountToMinor(10000000), // ₹1Cr
      monthlyContributionPaise: parseAmountToMinor(100000), // ₹1L/mo
      expectedReturnBps: 1200, // 12% p.a.
      asOfDate: "2026-01-01",
    });
    expect(res.achieved).toBe(false);
    expect(res.progressPercent).toBe(50);
    // At 12% p.a. + ₹1L/mo from ₹50L, ₹1Cr is crossed around month 30-31
    expect(res.monthsToGoal).toBeGreaterThanOrEqual(29);
    expect(res.monthsToGoal).toBeLessThanOrEqual(32);
    expect(res.projectedAchievementDate).toBeTruthy();
  });
});
