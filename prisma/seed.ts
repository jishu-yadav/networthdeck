import { PrismaClient } from "@prisma/client";
import { hashPassword, bootstrapNewUser } from "../src/server/modules/auth/auth.service";
import { ValuationEngine } from "../src/server/valuation/engine";
import { generateMonthlyCheckpoints, formatLocalDate } from "../src/lib/dates";
import { parseRupeesToPaise } from "../src/lib/money";

export const DEMO_EMAIL = "demo@networthdeck.app";
export const DEMO_PASSWORD = "DemoPassword123!";

/**
 * Seeds a rich, realistic 12-month Indian household balance sheet for NetWorthDeck.
 * Idempotent: returns existing demo user if already seeded.
 */
export async function seedDemoWorkspace(db: PrismaClient) {
  const existing = await db.user.findUnique({ where: { email: DEMO_EMAIL } });
  if (existing) {
    const count = await db.holding.count({ where: { userId: existing.id } });
    if (count > 0) return existing;
  }

  const user =
    existing ??
    (await db.user.create({
      data: {
        email: DEMO_EMAIL,
        name: "Aarav Sharma (Demo)",
        passwordHash: hashPassword(DEMO_PASSWORD),
        baseCurrency: "INR",
        locale: "en",
        monthlyExpenseBaselinePaise: parseRupeesToPaise(85000), // ₹85,000/mo baseline
      },
    }));

  const targetCount = await db.allocationTarget.count({ where: { userId: user.id } });
  if (targetCount === 0) {
    await bootstrapNewUser(db, user.id);
  }

  const engine = new ValuationEngine(db);
  const dates = generateMonthlyCheckpoints(12, formatLocalDate());

  // 1. Primary Residence (Asset) — linkable from Home Loan
  const homeAsset = await engine.createHolding({
    userId: user.id,
    side: "ASSET",
    assetClass: "REAL_ESTATE",
    subType: "Primary Residence",
    name: "Bengaluru 2BHK Apartment",
    institution: "Whitefield",
    liquidityTier: "ILLIQUID",
    taxBucket: "TAXABLE",
    notes: "Conservative market estimate; linked to SBI Home Loan",
  });

  const holdingSpecs: Array<{
    holdingId?: string;
    create?: Parameters<ValuationEngine["createHolding"]>[0];
    /** 12 monthly native values in major units (INR or USD) */
    values: number[];
    /** Optional 12 monthly INR cost basis values in major units */
    costBasis?: number[];
    fxRates?: number[];
  }> = [
    {
      holdingId: homeAsset.id,
      values: [9000000, 9000000, 9100000, 9100000, 9200000, 9200000, 9300000, 9300000, 9400000, 9400000, 9500000, 9500000],
      costBasis: [7800000, 7800000, 7800000, 7800000, 7800000, 7800000, 7800000, 7800000, 7800000, 7800000, 7800000, 7800000],
    },
    {
      create: {
        userId: user.id,
        side: "ASSET",
        assetClass: "CASH_BANK",
        subType: "Salary & Savings",
        name: "HDFC Salary & Savings",
        institution: "HDFC Bank",
        liquidityTier: "LIQUID",
        monthlyContributionPaise: parseRupeesToPaise(25000),
      },
      values: [265000, 290000, 310000, 275000, 330000, 315000, 345000, 360000, 340000, 372000, 365000, 385000],
    },
    {
      create: {
        userId: user.id,
        side: "ASSET",
        assetClass: "FIXED_INCOME",
        subType: "Emergency FD",
        name: "ICICI Emergency FD",
        institution: "ICICI Bank",
        liquidityTier: "SEMI_LIQUID",
        interestRateBps: 725,
      },
      values: [450000, 452500, 455000, 480000, 482800, 485600, 510000, 513000, 516000, 535000, 538000, 542000],
      costBasis: [420000, 420000, 420000, 445000, 445000, 445000, 470000, 470000, 470000, 490000, 490000, 490000],
    },
    {
      create: {
        userId: user.id,
        side: "ASSET",
        assetClass: "EQUITY_DOMESTIC",
        subType: "Index & Flexi Cap MF",
        name: "Zerodha Coin Mutual Funds",
        institution: "Zerodha",
        liquidityTier: "LIQUID",
        monthlyContributionPaise: parseRupeesToPaise(30000),
      },
      values: [1320000, 1385000, 1410000, 1475000, 1520000, 1580000, 1615000, 1690000, 1735000, 1780000, 1825000, 1895000],
      costBasis: [1080000, 1110000, 1140000, 1170000, 1200000, 1230000, 1260000, 1290000, 1320000, 1350000, 1380000, 1410000],
    },
    {
      create: {
        userId: user.id,
        side: "ASSET",
        assetClass: "EQUITY_DOMESTIC",
        subType: "Direct Equity",
        name: "Zerodha Kite Direct Stocks",
        institution: "Zerodha",
        liquidityTier: "LIQUID",
      },
      values: [840000, 865000, 890000, 915000, 950000, 935000, 990000, 1025000, 1060000, 1095000, 1120000, 1165000],
      costBasis: [740000, 755000, 770000, 785000, 800000, 815000, 830000, 845000, 860000, 875000, 890000, 905000],
    },
    {
      create: {
        userId: user.id,
        side: "ASSET",
        assetClass: "EQUITY_GLOBAL",
        subType: "Vested US RSUs",
        name: "Morgan Stanley US RSUs",
        institution: "Morgan Stanley",
        currency: "USD",
        liquidityTier: "LIQUID",
      },
      values: [10200, 10600, 11400, 11800, 12100, 12900, 13200, 13500, 13900, 14200, 14500, 14900],
      costBasis: [720000, 720000, 780000, 780000, 780000, 840000, 840000, 840000, 900000, 900000, 900000, 950000],
      fxRates: [83.2, 83.4, 83.5, 83.6, 83.8, 83.9, 84.0, 84.1, 84.2, 84.3, 84.4, 84.5],
    },
    {
      create: {
        userId: user.id,
        side: "ASSET",
        assetClass: "RETIREMENT",
        subType: "EPF + PPF",
        name: "EPFO + SBI PPF",
        institution: "EPFO / SBI",
        liquidityTier: "ILLIQUID",
        taxBucket: "TAX_EXEMPT",
        monthlyContributionPaise: parseRupeesToPaise(18000),
      },
      values: [1220000, 1242000, 1265000, 1288000, 1312000, 1336000, 1360000, 1385000, 1410000, 1435000, 1460000, 1488000],
      costBasis: [1040000, 1058000, 1076000, 1094000, 1112000, 1130000, 1148000, 1166000, 1184000, 1202000, 1220000, 1238000],
    },
    {
      create: {
        userId: user.id,
        side: "ASSET",
        assetClass: "RETIREMENT",
        subType: "NPS Tier I",
        name: "NPS Tier I (Active Choice)",
        institution: "HDFC Pension",
        liquidityTier: "ILLIQUID",
        taxBucket: "TAX_DEFERRED",
      },
      values: [365000, 374000, 383000, 392000, 401000, 410000, 420000, 430000, 440000, 450000, 460000, 472000],
      costBasis: [310000, 315000, 320000, 325000, 330000, 335000, 340000, 345000, 350000, 355000, 360000, 365000],
    },
    {
      create: {
        userId: user.id,
        side: "ASSET",
        assetClass: "GOLD",
        subType: "Sovereign Gold Bonds",
        name: "RBI Sovereign Gold Bonds",
        institution: "Zerodha / RBI",
        liquidityTier: "SEMI_LIQUID",
        taxBucket: "TAX_EXEMPT",
      },
      values: [475000, 485000, 498000, 505000, 515000, 522000, 534000, 545000, 556000, 565000, 576000, 588000],
      costBasis: [410000, 410000, 410000, 410000, 410000, 410000, 410000, 410000, 410000, 410000, 410000, 410000],
    },
    {
      create: {
        userId: user.id,
        side: "ASSET",
        assetClass: "ALTERNATIVES",
        subType: "Unvested ESOPs",
        name: "Unvested Employer ESOPs",
        institution: "Carta",
        liquidityTier: "ILLIQUID",
        includeInNetWorth: false,
        notes: "Excluded from official net worth until vested & liquid",
      },
      values: [600000, 600000, 600000, 650000, 650000, 650000, 720000, 720000, 720000, 800000, 800000, 800000],
    },
    {
      create: {
        userId: user.id,
        side: "LIABILITY",
        assetClass: "HOME_LOAN",
        subType: "Floating Rate Home Loan",
        name: "SBI Home Loan",
        institution: "State Bank of India",
        interestRateBps: 865,
        monthlyEmiPaise: parseRupeesToPaise(46800),
        linkedAssetId: homeAsset.id,
      },
      values: [5180000, 5148000, 5115000, 5082000, 5048000, 5014000, 4979000, 4944000, 4908000, 4872000, 4835000, 4798000],
    },
    {
      create: {
        userId: user.id,
        side: "LIABILITY",
        assetClass: "VEHICLE_LOAN",
        subType: "Car Loan",
        name: "HDFC Car Loan",
        institution: "HDFC Bank",
        interestRateBps: 910,
        monthlyEmiPaise: parseRupeesToPaise(16500),
      },
      values: [555000, 542000, 529000, 516000, 502000, 489000, 475000, 461000, 447000, 433000, 419000, 404000],
    },
    {
      create: {
        userId: user.id,
        side: "LIABILITY",
        assetClass: "CREDIT_CARD",
        subType: "Statement Balance",
        name: "HDFC Regalia Gold CC",
        institution: "HDFC Bank",
        creditLimitPaise: parseRupeesToPaise(600000),
      },
      values: [31000, 28500, 42000, 35000, 29000, 46000, 33000, 39500, 41000, 36000, 44500, 38400],
    },
  ];

  for (const spec of holdingSpecs) {
    const hId =
      spec.holdingId ?? (await engine.createHolding(spec.create!)).id;

    for (let i = 0; i < dates.length; i++) {
      const fxMicros = spec.fxRates
        ? BigInt(Math.round(spec.fxRates[i] * 1_000_000))
        : undefined;
      await engine.recordSnapshot({
        userId: user.id,
        holdingId: hId,
        valuationDate: dates[i],
        nativeAmountMinor: parseRupeesToPaise(spec.values[i]),
        fxRateMicros: fxMicros,
        costBasisInrPaise: spec.costBasis
          ? parseRupeesToPaise(spec.costBasis[i])
          : undefined,
        source: "SEED",
      });
    }
  }

  // Seed wealth goals
  const goalCount = await db.netWorthGoal.count({ where: { userId: user.id } });
  if (goalCount === 0) {
    await db.netWorthGoal.createMany({
      data: [
        {
          userId: user.id,
          name: "₹1.5 Cr Net Worth Milestone",
          goalType: "NET_WORTH",
          targetInrPaise: parseRupeesToPaise(1_50_00_000),
          targetDate: "2028-12-31",
          monthlyContributionPaise: parseRupeesToPaise(75000),
          expectedReturnBps: 1100,
          priority: 1,
          notes: "Next major household milestone",
        },
        {
          userId: user.id,
          name: "₹1 Cr Liquid Equity & Debt",
          goalType: "LIQUID_CORPUS",
          targetInrPaise: parseRupeesToPaise(1_00_00_000),
          targetDate: "2030-06-30",
          monthlyContributionPaise: parseRupeesToPaise(60000),
          expectedReturnBps: 1150,
          priority: 2,
          notes: "Fully liquid financial independence buffer",
        },
        {
          userId: user.id,
          name: "₹5 Cr FIRE Corpus",
          goalType: "FIRE",
          targetInrPaise: parseRupeesToPaise(5_00_00_000),
          targetDate: "2038-12-31",
          monthlyContributionPaise: parseRupeesToPaise(95000),
          expectedReturnBps: 1150,
          priority: 3,
          notes: "25x–30x annual expenses target",
        },
      ],
    });
  }

  return user;
}

if (require.main === module) {
  const prisma = new PrismaClient();
  seedDemoWorkspace(prisma)
    .then((u) => {
      console.log(`Seeded NetWorthDeck demo workspace for ${u.email} (${u.id})`);
    })
    .catch((err) => {
      console.error("Seed failed:", err);
      process.exit(1);
    })
    .finally(async () => {
      await prisma.$disconnect();
    });
}
