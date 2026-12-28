import { PrismaClient } from "@prisma/client";
import {
  addMonthsToDate,
  daysBetween,
  formatLocalDate,
  generateMonthlyCheckpoints,
} from "@/lib/dates";
import {
  bpsToPercentString,
  formatINR,
  percentChangeBps,
  percentOf,
  ratioToBps,
} from "@/lib/money";
import {
  ASSET_CLASSES,
  DEFAULT_ALLOCATION_TARGETS,
  getClassMeta,
} from "@/lib/taxonomy";

interface HoldingWithSnapshots {
  id: string;
  side: string;
  assetClass: string;
  subType: string;
  name: string;
  institution: string;
  currency: string;
  liquidityTier: string;
  taxBucket: string;
  includeInNetWorth: boolean;
  status: string;
  closedDate: string | null;
  interestRateBps: number | null;
  monthlyEmiPaise: bigint | null;
  linkedAssetId: string | null;
  color: string;
  snapshots: Array<{
    valuationDate: string;
    inrAmountPaise: bigint;
    nativeAmountMinor: bigint;
    fxRateMicros: bigint;
    costBasisInrPaise: bigint | null;
  }>;
}

/**
 * Pure deterministic carry-forward lookup: returns the latest snapshot on or before `asOfDate`.
 * Returns null if the holding has no snapshot yet or was closed strictly before `asOfDate`.
 */
export function resolveAsOfSnapshot(
  holding: Pick<HoldingWithSnapshots, "closedDate" | "snapshots">,
  asOfDate: string
) {
  if (holding.closedDate && holding.closedDate < asOfDate) {
    return null;
  }
  let best: HoldingWithSnapshots["snapshots"][number] | null = null;
  for (const s of holding.snapshots) {
    if (s.valuationDate <= asOfDate) {
      if (!best || s.valuationDate >= best.valuationDate) {
        best = s;
      }
    }
  }
  return best;
}

export async function computeNetWorthSummary(
  db: PrismaClient,
  userId: string,
  asOfDate: string = formatLocalDate()
) {
  const [user, holdings] = await Promise.all([
    db.user.findUnique({
      where: { id: userId },
      select: { monthlyExpenseBaselinePaise: true, baseCurrency: true },
    }),
    db.holding.findMany({
      where: { userId, status: { in: ["ACTIVE", "CLOSED"] } },
      include: {
        snapshots: {
          where: { valuationDate: { lte: asOfDate } },
          orderBy: { valuationDate: "asc" },
        },
      },
      orderBy: [{ side: "asc" }, { sortOrder: "asc" }, { name: "asc" }],
    }),
  ]);

  let totalAssetsPaise = 0n;
  let totalLiabilitiesPaise = 0n;
  let liquidAssetsPaise = 0n;
  let semiLiquidAssetsPaise = 0n;
  let illiquidAssetsPaise = 0n;
  let shortTermDebtPaise = 0n;
  let cashAndLiquidReservePaise = 0n;
  let totalCostBasisPaise = 0n;
  let totalTrackedMarketValueForCostBasisPaise = 0n;
  let excludedAssetsPaise = 0n;
  let totalMonthlyEmiPaise = 0n;
  let weightedInterestNumerator = 0n;
  let interestBearingDebtPaise = 0n;

  const assetClassTotals = new Map<string, { amountPaise: bigint; count: number; costBasisPaise: bigint; hasCostBasis: boolean }>();
  const liabilityClassTotals = new Map<string, { amountPaise: bigint; count: number }>();
  const staleHoldings: Array<{
    id: string;
    name: string;
    side: string;
    assetClass: string;
    lastUpdatedDate: string | null;
    daysSinceUpdate: number;
    currentValueFormatted: string;
  }> = [];

  const holdingValueById = new Map<string, { name: string; valuePaise: bigint }>();

  for (const h of holdings) {
    const snap = resolveAsOfSnapshot(h, asOfDate);
    const val = snap?.inrAmountPaise ?? 0n;
    holdingValueById.set(h.id, { name: h.name, valuePaise: val });

    if (h.status === "ACTIVE" && h.includeInNetWorth) {
      const daysOld = snap ? daysBetween(snap.valuationDate, asOfDate) : 999;
      if (daysOld >= 30) {
        staleHoldings.push({
          id: h.id,
          name: h.name,
          side: h.side,
          assetClass: h.assetClass,
          lastUpdatedDate: snap?.valuationDate ?? null,
          daysSinceUpdate: daysOld,
          currentValueFormatted: formatINR(val),
        });
      }
    }

    if (!h.includeInNetWorth) {
      if (h.side === "ASSET") excludedAssetsPaise += val;
      continue;
    }

    if (h.side === "ASSET") {
      totalAssetsPaise += val;
      if (h.liquidityTier === "LIQUID") {
        liquidAssetsPaise += val;
      } else if (h.liquidityTier === "SEMI_LIQUID") {
        semiLiquidAssetsPaise += val;
      } else {
        illiquidAssetsPaise += val;
      }

      if (h.assetClass === "CASH_BANK" || (h.assetClass === "FIXED_INCOME" && h.liquidityTier !== "ILLIQUID")) {
        cashAndLiquidReservePaise += val;
      }

      if (snap?.costBasisInrPaise !== null && snap?.costBasisInrPaise !== undefined) {
        totalCostBasisPaise += snap.costBasisInrPaise;
        totalTrackedMarketValueForCostBasisPaise += val;
      }

      const prev = assetClassTotals.get(h.assetClass) ?? {
        amountPaise: 0n,
        count: 0,
        costBasisPaise: 0n,
        hasCostBasis: false,
      };
      assetClassTotals.set(h.assetClass, {
        amountPaise: prev.amountPaise + val,
        count: prev.count + 1,
        costBasisPaise: prev.costBasisPaise + (snap?.costBasisInrPaise ?? 0n),
        hasCostBasis: prev.hasCostBasis || snap?.costBasisInrPaise !== null,
      });
    } else {
      totalLiabilitiesPaise += val;
      const meta = getClassMeta(h.assetClass);
      if (meta.isShortTermLiability) {
        shortTermDebtPaise += val;
      }
      if (h.status === "ACTIVE" && h.monthlyEmiPaise && val > 0n) {
        totalMonthlyEmiPaise += h.monthlyEmiPaise;
      }
      if (h.interestRateBps && val > 0n) {
        weightedInterestNumerator += val * BigInt(h.interestRateBps);
        interestBearingDebtPaise += val;
      }

      const prev = liabilityClassTotals.get(h.assetClass) ?? { amountPaise: 0n, count: 0 };
      liabilityClassTotals.set(h.assetClass, {
        amountPaise: prev.amountPaise + val,
        count: prev.count + 1,
      });
    }
  }

  const netWorthPaise = totalAssetsPaise - totalLiabilitiesPaise;
  const liquidNetWorthPaise = liquidAssetsPaise - shortTermDebtPaise;
  const debtToAssetRatioBps = ratioToBps(totalLiabilitiesPaise, totalAssetsPaise);
  const weightedAvgLoanAprBps =
    interestBearingDebtPaise > 0n
      ? Number(weightedInterestNumerator / interestBearingDebtPaise)
      : 0;

  const monthlyBaseline = user?.monthlyExpenseBaselinePaise ?? 0n;
  const emergencyRunwayMonths =
    monthlyBaseline > 0n
      ? Number((cashAndLiquidReservePaise * 10n) / monthlyBaseline) / 10
      : null;

  const unrealizedGainPaise =
    totalCostBasisPaise > 0n
      ? totalTrackedMarketValueForCostBasisPaise - totalCostBasisPaise
      : null;

  // Linked real-estate / leveraged equity pairs (informational, zero double counting)
  const linkedEquityPairs = holdings
    .filter((h) => h.side === "LIABILITY" && h.linkedAssetId && h.includeInNetWorth)
    .map((loan) => {
      const prop = holdingValueById.get(loan.linkedAssetId!);
      const loanVal = holdingValueById.get(loan.id)?.valuePaise ?? 0n;
      const propVal = prop?.valuePaise ?? 0n;
      return {
        assetId: loan.linkedAssetId!,
        assetName: prop?.name ?? "Linked Asset",
        liabilityId: loan.id,
        liabilityName: loan.name,
        grossAssetPaise: propVal.toString(),
        grossAssetFormatted: formatINR(propVal),
        debtRemainingPaise: loanVal.toString(),
        debtRemainingFormatted: formatINR(loanVal),
        netEquityPaise: (propVal - loanVal).toString(),
        netEquityFormatted: formatINR(propVal - loanVal),
        ltvPercent: percentOf(loanVal, propVal),
      };
    });

  const assetBreakdown = Array.from(assetClassTotals.entries())
    .map(([assetClass, stats]) => {
      const meta = getClassMeta(assetClass);
      return {
        assetClass,
        label: meta.label,
        shortLabel: meta.shortLabel,
        color: meta.color,
        amountPaise: stats.amountPaise.toString(),
        amountFormatted: formatINR(stats.amountPaise),
        percent: percentOf(stats.amountPaise, totalAssetsPaise),
        bps: ratioToBps(stats.amountPaise, totalAssetsPaise),
        holdingCount: stats.count,
      };
    })
    .sort((a, b) => (BigInt(b.amountPaise) > BigInt(a.amountPaise) ? 1 : -1));

  const liabilityBreakdown = Array.from(liabilityClassTotals.entries())
    .map(([assetClass, stats]) => {
      const meta = getClassMeta(assetClass);
      return {
        assetClass,
        label: meta.label,
        shortLabel: meta.shortLabel,
        color: meta.color,
        amountPaise: stats.amountPaise.toString(),
        amountFormatted: formatINR(stats.amountPaise),
        percent: percentOf(stats.amountPaise, totalLiabilitiesPaise),
        holdingCount: stats.count,
      };
    })
    .sort((a, b) => (BigInt(b.amountPaise) > BigInt(a.amountPaise) ? 1 : -1));

  return {
    asOfDate,
    kpis: {
      totalAssetsPaise: totalAssetsPaise.toString(),
      totalAssetsFormatted: formatINR(totalAssetsPaise),
      totalAssetsCompact: formatINR(totalAssetsPaise, { compact: true }),
      totalLiabilitiesPaise: totalLiabilitiesPaise.toString(),
      totalLiabilitiesFormatted: formatINR(totalLiabilitiesPaise),
      totalLiabilitiesCompact: formatINR(totalLiabilitiesPaise, { compact: true }),
      netWorthPaise: netWorthPaise.toString(),
      netWorthFormatted: formatINR(netWorthPaise),
      netWorthCompact: formatINR(netWorthPaise, { compact: true }),
      liquidAssetsPaise: liquidAssetsPaise.toString(),
      liquidAssetsFormatted: formatINR(liquidAssetsPaise),
      semiLiquidAssetsPaise: semiLiquidAssetsPaise.toString(),
      semiLiquidAssetsFormatted: formatINR(semiLiquidAssetsPaise),
      illiquidAssetsPaise: illiquidAssetsPaise.toString(),
      illiquidAssetsFormatted: formatINR(illiquidAssetsPaise),
      liquidNetWorthPaise: liquidNetWorthPaise.toString(),
      liquidNetWorthFormatted: formatINR(liquidNetWorthPaise),
      liquidNetWorthCompact: formatINR(liquidNetWorthPaise, { compact: true }),
      liquidSharePercent: percentOf(liquidAssetsPaise, totalAssetsPaise),
      debtToAssetRatioBps,
      debtToAssetPercent: Number((debtToAssetRatioBps / 100).toFixed(1)),
      weightedAvgLoanAprBps,
      weightedAvgLoanAprPercent: Number((weightedAvgLoanAprBps / 100).toFixed(2)),
      totalMonthlyEmiPaise: totalMonthlyEmiPaise.toString(),
      totalMonthlyEmiFormatted: formatINR(totalMonthlyEmiPaise),
      cashReservePaise: cashAndLiquidReservePaise.toString(),
      cashReserveFormatted: formatINR(cashAndLiquidReservePaise),
      monthlyExpenseBaselinePaise: monthlyBaseline.toString(),
      monthlyExpenseBaselineFormatted: formatINR(monthlyBaseline),
      emergencyRunwayMonths,
      unrealizedGainPaise: unrealizedGainPaise?.toString() ?? null,
      unrealizedGainFormatted:
        unrealizedGainPaise !== null
          ? formatINR(unrealizedGainPaise, { signed: true })
          : null,
      excludedAssetsPaise: excludedAssetsPaise.toString(),
      excludedAssetsFormatted: formatINR(excludedAssetsPaise),
      activeHoldingsCount: holdings.filter((h) => h.status === "ACTIVE").length,
      staleHoldingsCount: staleHoldings.length,
    },
    assetBreakdown,
    liabilityBreakdown,
    linkedEquityPairs,
    staleHoldings: staleHoldings.sort((a, b) => b.daysSinceUpdate - a.daysSinceUpdate),
  };
}

export async function computeNetWorthHistory(
  db: PrismaClient,
  userId: string,
  months: number = 12,
  asOfDate: string = formatLocalDate()
) {
  const clampedMonths = Math.min(60, Math.max(2, months));
  const checkpoints = generateMonthlyCheckpoints(clampedMonths, asOfDate);

  const holdings = await db.holding.findMany({
    where: { userId, includeInNetWorth: true },
    include: {
      snapshots: {
        where: { valuationDate: { lte: asOfDate } },
        orderBy: { valuationDate: "asc" },
      },
    },
  });

  const series = checkpoints.map((date) => {
    let assets = 0n;
    let liabilities = 0n;
    let liquid = 0n;
    let shortTermDebt = 0n;

    for (const h of holdings) {
      const snap = resolveAsOfSnapshot(h, date);
      if (!snap) continue;
      if (h.side === "ASSET") {
        assets += snap.inrAmountPaise;
        if (h.liquidityTier === "LIQUID") liquid += snap.inrAmountPaise;
      } else {
        liabilities += snap.inrAmountPaise;
        if (getClassMeta(h.assetClass).isShortTermLiability) {
          shortTermDebt += snap.inrAmountPaise;
        }
      }
    }

    const netWorth = assets - liabilities;
    const liquidNetWorth = liquid - shortTermDebt;
    return {
      date,
      totalAssetsPaise: assets.toString(),
      totalLiabilitiesPaise: liabilities.toString(),
      netWorthPaise: netWorth.toString(),
      liquidNetWorthPaise: liquidNetWorth.toString(),
      netWorthFormatted: formatINR(netWorth),
      netWorthCompact: formatINR(netWorth, { compact: true }),
    };
  });

  const first = series[0];
  const latest = series[series.length - 1];
  const prevMonth = series.length >= 2 ? series[series.length - 2] : null;
  const prevQuarter = series.length >= 4 ? series[series.length - 4] : null;

  const latestNw = BigInt(latest.netWorthPaise);
  const firstNw = BigInt(first.netWorthPaise);
  const prevMonthNw = prevMonth ? BigInt(prevMonth.netWorthPaise) : null;
  const prevQuarterNw = prevQuarter ? BigInt(prevQuarter.netWorthPaise) : null;

  const momDelta = prevMonthNw !== null ? latestNw - prevMonthNw : 0n;
  const qoqDelta = prevQuarterNw !== null ? latestNw - prevQuarterNw : 0n;
  const periodDelta = latestNw - firstNw;

  return {
    months: clampedMonths,
    asOfDate,
    series,
    deltas: {
      momPaise: momDelta.toString(),
      momFormatted: formatINR(momDelta, { signed: true }),
      momBps: prevMonthNw !== null ? percentChangeBps(latestNw, prevMonthNw) : null,
      qoqPaise: qoqDelta.toString(),
      qoqFormatted: formatINR(qoqDelta, { signed: true }),
      qoqBps: prevQuarterNw !== null ? percentChangeBps(latestNw, prevQuarterNw) : null,
      periodPaise: periodDelta.toString(),
      periodFormatted: formatINR(periodDelta, { signed: true }),
      periodBps: percentChangeBps(latestNw, firstNw),
    },
  };
}

/**
 * Deterministic Net Worth Attribution between two dates:
 * Decomposes total ΔNet Worth into:
 *  - Asset class changes
 *  - Net contributions (ΔCostBasis where tracked) vs Market/FX Appreciation
 *  - Liability paydown vs new debt
 *  - Top positive & negative individual holding movers
 */
export async function compareNetWorthChange(
  db: PrismaClient,
  userId: string,
  fromDate: string,
  toDate: string = formatLocalDate()
) {
  const holdings = await db.holding.findMany({
    where: { userId, includeInNetWorth: true },
    include: {
      snapshots: {
        where: { valuationDate: { lte: toDate } },
        orderBy: { valuationDate: "asc" },
      },
    },
  });

  let startAssets = 0n;
  let endAssets = 0n;
  let startLiabilities = 0n;
  let endLiabilities = 0n;

  let trackedContributionsPaise = 0n;
  let trackedMarketGainsPaise = 0n;
  let untrackedAssetDeltaPaise = 0n;

  const byAssetClass = new Map<string, { startPaise: bigint; endPaise: bigint }>();
  const movers: Array<{
    holdingId: string;
    name: string;
    side: string;
    assetClass: string;
    startPaise: bigint;
    endPaise: bigint;
    netWorthImpactPaise: bigint;
  }> = [];

  for (const h of holdings) {
    const startSnap = resolveAsOfSnapshot(h, fromDate);
    const endSnap = resolveAsOfSnapshot(h, toDate);
    const sVal = startSnap?.inrAmountPaise ?? 0n;
    const eVal = endSnap?.inrAmountPaise ?? 0n;

    if (h.side === "ASSET") {
      startAssets += sVal;
      endAssets += eVal;
      const delta = eVal - sVal;

      const cls = byAssetClass.get(h.assetClass) ?? { startPaise: 0n, endPaise: 0n };
      byAssetClass.set(h.assetClass, {
        startPaise: cls.startPaise + sVal,
        endPaise: cls.endPaise + eVal,
      });

      if (
        startSnap?.costBasisInrPaise !== null &&
        startSnap?.costBasisInrPaise !== undefined &&
        endSnap?.costBasisInrPaise !== null &&
        endSnap?.costBasisInrPaise !== undefined
      ) {
        const contrib = endSnap.costBasisInrPaise - startSnap.costBasisInrPaise;
        trackedContributionsPaise += contrib;
        trackedMarketGainsPaise += delta - contrib;
      } else {
        untrackedAssetDeltaPaise += delta;
      }

      if (delta !== 0n) {
        movers.push({
          holdingId: h.id,
          name: h.name,
          side: h.side,
          assetClass: h.assetClass,
          startPaise: sVal,
          endPaise: eVal,
          netWorthImpactPaise: delta,
        });
      }
    } else {
      startLiabilities += sVal;
      endLiabilities += eVal;
      // Paying down liability INCREASES net worth (start - end)
      const nwImpact = sVal - eVal;
      if (nwImpact !== 0n) {
        movers.push({
          holdingId: h.id,
          name: h.name,
          side: h.side,
          assetClass: h.assetClass,
          startPaise: sVal,
          endPaise: eVal,
          netWorthImpactPaise: nwImpact,
        });
      }
    }
  }

  const startNw = startAssets - startLiabilities;
  const endNw = endAssets - endLiabilities;
  const totalDelta = endNw - startNw;
  const debtPaydownImpact = startLiabilities - endLiabilities;

  const sortedByImpact = [...movers].sort((a, b) =>
    b.netWorthImpactPaise > a.netWorthImpactPaise ? 1 : -1
  );

  return {
    fromDate,
    toDate,
    startNetWorthFormatted: formatINR(startNw),
    endNetWorthFormatted: formatINR(endNw),
    totalDeltaPaise: totalDelta.toString(),
    totalDeltaFormatted: formatINR(totalDelta, { signed: true }),
    totalDeltaBps: percentChangeBps(endNw, startNw),
    attribution: {
      assetGrowthPaise: (endAssets - startAssets).toString(),
      assetGrowthFormatted: formatINR(endAssets - startAssets, { signed: true }),
      debtPaydownImpactPaise: debtPaydownImpact.toString(),
      debtPaydownImpactFormatted: formatINR(debtPaydownImpact, { signed: true }),
      trackedContributionsPaise: trackedContributionsPaise.toString(),
      trackedContributionsFormatted: formatINR(trackedContributionsPaise, { signed: true }),
      trackedMarketGainsPaise: trackedMarketGainsPaise.toString(),
      trackedMarketGainsFormatted: formatINR(trackedMarketGainsPaise, { signed: true }),
      untrackedAssetDeltaPaise: untrackedAssetDeltaPaise.toString(),
      untrackedAssetDeltaFormatted: formatINR(untrackedAssetDeltaPaise, { signed: true }),
    },
    byAssetClass: Array.from(byAssetClass.entries())
      .map(([assetClass, v]) => {
        const delta = v.endPaise - v.startPaise;
        return {
          assetClass,
          label: getClassMeta(assetClass).label,
          startFormatted: formatINR(v.startPaise),
          endFormatted: formatINR(v.endPaise),
          deltaPaise: delta.toString(),
          deltaFormatted: formatINR(delta, { signed: true }),
        };
      })
      .sort((a, b) => (BigInt(b.deltaPaise) > BigInt(a.deltaPaise) ? 1 : -1)),
    topGainers: sortedByImpact
      .filter((m) => m.netWorthImpactPaise > 0n)
      .slice(0, 5)
      .map((m) => ({
        name: m.name,
        side: m.side,
        startFormatted: formatINR(m.startPaise),
        endFormatted: formatINR(m.endPaise),
        impactFormatted: formatINR(m.netWorthImpactPaise, { signed: true }),
      })),
    topDrags: sortedByImpact
      .filter((m) => m.netWorthImpactPaise < 0n)
      .reverse()
      .slice(0, 5)
      .map((m) => ({
        name: m.name,
        side: m.side,
        startFormatted: formatINR(m.startPaise),
        endFormatted: formatINR(m.endPaise),
        impactFormatted: formatINR(m.netWorthImpactPaise, { signed: true }),
      })),
  };
}

/**
 * Deterministic Asset Allocation Drift & Rebalance Analyzer.
 */
export async function analyzeAssetAllocation(db: PrismaClient, userId: string) {
  const [summary, storedTargets] = await Promise.all([
    computeNetWorthSummary(db, userId),
    db.allocationTarget.findMany({ where: { userId } }),
  ]);

  const totalAssetsPaise = BigInt(summary.kpis.totalAssetsPaise);
  const actualMap = new Map(
    summary.assetBreakdown.map((b) => [b.assetClass, BigInt(b.amountPaise)])
  );

  const targetMap = new Map<string, number>();
  if (storedTargets.length > 0) {
    for (const t of storedTargets) targetMap.set(t.assetClass, t.targetBps);
  } else {
    for (const t of DEFAULT_ALLOCATION_TARGETS) targetMap.set(t.assetClass, t.targetBps);
  }

  const rows = ASSET_CLASSES.map((assetClass) => {
    const meta = getClassMeta(assetClass);
    const actualPaise = actualMap.get(assetClass) ?? 0n;
    const actualBps = ratioToBps(actualPaise, totalAssetsPaise);
    const targetBps = targetMap.get(assetClass) ?? 0;
    const targetPaise = (totalAssetsPaise * BigInt(targetBps)) / 10_000n;
    const driftBps = actualBps - targetBps;
    const rebalanceDeltaPaise = targetPaise - actualPaise; // + = buy/add, - = trim

    let status: "ON_TARGET" | "OVERWEIGHT" | "UNDERWEIGHT" = "ON_TARGET";
    if (driftBps >= 300) status = "OVERWEIGHT";
    else if (driftBps <= -300) status = "UNDERWEIGHT";

    return {
      assetClass,
      label: meta.label,
      shortLabel: meta.shortLabel,
      color: meta.color,
      actualPaise: actualPaise.toString(),
      actualFormatted: formatINR(actualPaise),
      actualBps,
      actualPercent: Number((actualBps / 100).toFixed(1)),
      targetBps,
      targetPercent: Number((targetBps / 100).toFixed(1)),
      targetFormatted: formatINR(targetPaise),
      driftBps,
      driftFormatted: bpsToPercentString(driftBps, true),
      rebalanceDeltaPaise: rebalanceDeltaPaise.toString(),
      rebalanceAction:
        status === "OVERWEIGHT"
          ? `Trim ${formatINR(-rebalanceDeltaPaise)}`
          : status === "UNDERWEIGHT"
            ? `Add ${formatINR(rebalanceDeltaPaise)}`
            : "Within ±3% band",
      status,
    };
  });

  const targetSumBps = rows.reduce((acc, r) => acc + r.targetBps, 0);
  const maxDriftBps = Math.max(...rows.map((r) => Math.abs(r.driftBps)), 0);

  return {
    totalAssetsFormatted: formatINR(totalAssetsPaise),
    targetSumBps,
    maxDriftPercent: Number((maxDriftBps / 100).toFixed(1)),
    needsRebalance: maxDriftBps >= 500,
    rows,
  };
}

/**
 * Deterministic monthly-compounding projection using exact BigInt arithmetic
 * (monthly rate scaled by 120_000 = 12 * 10_000 bps).
 */
export function projectGoalDeterministic(params: {
  currentCorpusPaise: bigint;
  targetInrPaise: bigint;
  monthlyContributionPaise: bigint;
  expectedReturnBps: number;
  targetDate?: string | null;
  asOfDate?: string;
  maxMonths?: number;
}) {
  const asOfDate = params.asOfDate ?? formatLocalDate();
  const maxMonths = params.maxMonths ?? 480; // 40 years cap
  const progressPercent = Math.min(
    100,
    Math.max(0, percentOf(params.currentCorpusPaise, params.targetInrPaise))
  );
  const remainingPaise =
    params.targetInrPaise > params.currentCorpusPaise
      ? params.targetInrPaise - params.currentCorpusPaise
      : 0n;

  if (params.currentCorpusPaise >= params.targetInrPaise) {
    return {
      achieved: true,
      progressPercent: 100,
      remainingPaise: "0",
      remainingFormatted: formatINR(0n),
      monthsToGoal: 0,
      projectedAchievementDate: asOfDate,
      onTrackForTargetDate: true,
      projectedValueAtTargetDatePaise: params.currentCorpusPaise.toString(),
      projectedValueAtTargetDateFormatted: formatINR(params.currentCorpusPaise),
    };
  }

  let corpus = params.currentCorpusPaise;
  let monthsToGoal: number | null = null;
  const rateBps = BigInt(Math.max(0, params.expectedReturnBps));

  let monthsToTargetDate: number | null = null;
  if (params.targetDate) {
    const days = daysBetween(asOfDate, params.targetDate);
    monthsToTargetDate = Math.max(0, Math.round(days / 30.4375));
  }
  let valueAtTargetDate: bigint | null = monthsToTargetDate === 0 ? corpus : null;

  for (let m = 1; m <= maxMonths; m++) {
    // Monthly growth = corpus * (annualBps / (12 * 10000))
    const growth = corpus > 0n ? (corpus * rateBps) / 120_000n : 0n;
    corpus = corpus + growth + params.monthlyContributionPaise;

    if (monthsToTargetDate !== null && m === monthsToTargetDate) {
      valueAtTargetDate = corpus;
    }
    if (monthsToGoal === null && corpus >= params.targetInrPaise) {
      monthsToGoal = m;
    }
    if (
      monthsToGoal !== null &&
      (monthsToTargetDate === null || valueAtTargetDate !== null)
    ) {
      break;
    }
  }

  const projectedAchievementDate =
    monthsToGoal !== null ? addMonthsToDate(asOfDate, monthsToGoal) : null;
  const onTrackForTargetDate =
    monthsToTargetDate === null
      ? monthsToGoal !== null
      : valueAtTargetDate !== null && valueAtTargetDate >= params.targetInrPaise;

  return {
    achieved: false,
    progressPercent,
    remainingPaise: remainingPaise.toString(),
    remainingFormatted: formatINR(remainingPaise),
    monthsToGoal,
    projectedAchievementDate,
    onTrackForTargetDate,
    projectedValueAtTargetDatePaise: valueAtTargetDate?.toString() ?? null,
    projectedValueAtTargetDateFormatted:
      valueAtTargetDate !== null ? formatINR(valueAtTargetDate) : null,
  };
}

export async function computeGoalsWithProjections(db: PrismaClient, userId: string) {
  const [summary, goals] = await Promise.all([
    computeNetWorthSummary(db, userId),
    db.netWorthGoal.findMany({
      where: { userId },
      orderBy: [{ priority: "asc" }, { createdAt: "asc" }],
    }),
  ]);

  const nwPaise = BigInt(summary.kpis.netWorthPaise);
  const liquidNwPaise = BigInt(summary.kpis.liquidNetWorthPaise);
  const totalDebtPaise = BigInt(summary.kpis.totalLiabilitiesPaise);
  const byClass = new Map(
    summary.assetBreakdown.map((b) => [b.assetClass, BigInt(b.amountPaise)])
  );

  return goals.map((g) => {
    let currentCorpusPaise = nwPaise;
    if (g.goalType === "LIQUID_CORPUS") currentCorpusPaise = liquidNwPaise;
    else if (g.goalType === "ASSET_CLASS" && g.linkedAssetClass) {
      currentCorpusPaise = byClass.get(g.linkedAssetClass) ?? 0n;
    } else if (g.goalType === "DEBT_FREE") {
      // Progress toward paying off targetInrPaise (initial debt) down to 0
      const paid = g.targetInrPaise > totalDebtPaise ? g.targetInrPaise - totalDebtPaise : 0n;
      currentCorpusPaise = paid;
    }

    const projection = projectGoalDeterministic({
      currentCorpusPaise,
      targetInrPaise: g.targetInrPaise,
      monthlyContributionPaise: g.monthlyContributionPaise,
      expectedReturnBps: g.expectedReturnBps,
      targetDate: g.targetDate,
    });

    return {
      id: g.id,
      name: g.name,
      goalType: g.goalType,
      linkedAssetClass: g.linkedAssetClass,
      targetInrPaise: g.targetInrPaise.toString(),
      targetFormatted: formatINR(g.targetInrPaise),
      currentCorpusPaise: currentCorpusPaise.toString(),
      currentCorpusFormatted: formatINR(currentCorpusPaise),
      targetDate: g.targetDate,
      monthlyContributionPaise: g.monthlyContributionPaise.toString(),
      monthlyContributionFormatted: formatINR(g.monthlyContributionPaise),
      expectedReturnBps: g.expectedReturnBps,
      expectedReturnPercent: Number((g.expectedReturnBps / 100).toFixed(1)),
      priority: g.priority,
      status: projection.achieved ? "ACHIEVED" : g.status,
      notes: g.notes,
      projection,
    };
  });
}
