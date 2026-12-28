export interface UserProfile {
  id: string;
  email: string;
  name: string;
  baseCurrency: string;
  locale: string;
  monthlyExpenseBaselinePaise: string;
}

export interface HoldingDTO {
  id: string;
  side: "ASSET" | "LIABILITY";
  assetClass: string;
  assetClassLabel: string;
  subType: string;
  name: string;
  institution: string;
  tickerOrCode: string;
  currency: string;
  liquidityTier: "LIQUID" | "SEMI_LIQUID" | "ILLIQUID";
  taxBucket: string;
  includeInNetWorth: boolean;
  status: string;
  closedDate: string | null;
  currentNativeAmountMinor: string;
  currentNativeFormatted: string;
  currentFxRateMicros: string;
  currentFxRate: number;
  currentValueInrPaise: string;
  currentValueFormatted: string;
  currentCostBasisInrPaise: string | null;
  currentCostBasisFormatted: string | null;
  unrealizedGainPaise: string | null;
  unrealizedGainFormatted: string | null;
  currentValuationDate: string | null;
  interestRateBps: number | null;
  monthlyEmiPaise: string | null;
  monthlyEmiFormatted: string | null;
  monthlyContributionPaise: string | null;
  monthlyContributionFormatted: string | null;
  creditLimitPaise: string | null;
  maturityDate: string | null;
  linkedAssetId: string | null;
  linkedAsset: {
    id: string;
    name: string;
    currentValueInrPaise: string;
    netEquityInrPaise: string;
  } | null;
  color: string;
  notes: string;
  tags: string[];
}

export interface AllocationRowDTO {
  assetClass: string;
  label: string;
  shortLabel: string;
  color: string;
  actualPaise: string;
  actualFormatted: string;
  actualBps: number;
  actualPercent: number;
  targetBps: number;
  targetPercent: number;
  targetFormatted: string;
  driftBps: number;
  driftFormatted: string;
  rebalanceDeltaPaise: string;
  rebalanceAction: string;
  status: "ON_TARGET" | "OVERWEIGHT" | "UNDERWEIGHT";
}

export interface GoalDTO {
  id: string;
  name: string;
  goalType: string;
  linkedAssetClass: string | null;
  targetInrPaise: string;
  targetFormatted: string;
  currentCorpusPaise: string;
  currentCorpusFormatted: string;
  targetDate: string | null;
  monthlyContributionPaise: string;
  monthlyContributionFormatted: string;
  expectedReturnBps: number;
  expectedReturnPercent: number;
  priority: number;
  status: string;
  notes: string;
  projection: {
    achieved: boolean;
    progressPercent: number;
    remainingPaise: string;
    remainingFormatted: string;
    monthsToGoal: number | null;
    projectedAchievementDate: string | null;
    onTrackForTargetDate: boolean;
    projectedValueAtTargetDateFormatted: string | null;
  };
}

export interface DashboardPayload {
  summary: {
    asOfDate: string;
    kpis: {
      totalAssetsPaise: string;
      totalAssetsFormatted: string;
      totalAssetsCompact: string;
      totalLiabilitiesPaise: string;
      totalLiabilitiesFormatted: string;
      totalLiabilitiesCompact: string;
      netWorthPaise: string;
      netWorthFormatted: string;
      netWorthCompact: string;
      liquidAssetsPaise: string;
      liquidAssetsFormatted: string;
      semiLiquidAssetsPaise: string;
      semiLiquidAssetsFormatted: string;
      illiquidAssetsPaise: string;
      illiquidAssetsFormatted: string;
      liquidNetWorthPaise: string;
      liquidNetWorthFormatted: string;
      liquidNetWorthCompact: string;
      liquidSharePercent: number;
      debtToAssetRatioBps: number;
      debtToAssetPercent: number;
      weightedAvgLoanAprPercent: number;
      totalMonthlyEmiFormatted: string;
      cashReserveFormatted: string;
      monthlyExpenseBaselinePaise: string;
      monthlyExpenseBaselineFormatted: string;
      emergencyRunwayMonths: number | null;
      unrealizedGainFormatted: string | null;
      excludedAssetsPaise: string;
      excludedAssetsFormatted: string;
      activeHoldingsCount: number;
      staleHoldingsCount: number;
    };
    assetBreakdown: Array<{
      assetClass: string;
      label: string;
      shortLabel: string;
      color: string;
      amountPaise: string;
      amountFormatted: string;
      percent: number;
      holdingCount: number;
    }>;
    liabilityBreakdown: Array<{
      assetClass: string;
      label: string;
      shortLabel: string;
      color: string;
      amountPaise: string;
      amountFormatted: string;
      percent: number;
      holdingCount: number;
    }>;
    linkedEquityPairs: Array<{
      assetId: string;
      assetName: string;
      liabilityId: string;
      liabilityName: string;
      grossAssetFormatted: string;
      debtRemainingFormatted: string;
      netEquityFormatted: string;
      ltvPercent: number;
    }>;
    staleHoldings: Array<{
      id: string;
      name: string;
      side: string;
      assetClass: string;
      lastUpdatedDate: string | null;
      daysSinceUpdate: number;
      currentValueFormatted: string;
    }>;
  };
  history: {
    months: number;
    series: Array<{
      date: string;
      totalAssetsPaise: string;
      totalLiabilitiesPaise: string;
      netWorthPaise: string;
      liquidNetWorthPaise: string;
      netWorthFormatted: string;
      netWorthCompact: string;
    }>;
    deltas: {
      momFormatted: string;
      momBps: number | null;
      qoqFormatted: string;
      qoqBps: number | null;
      periodFormatted: string;
      periodBps: number | null;
    };
  };
  allocation: {
    totalAssetsFormatted: string;
    targetSumBps: number;
    maxDriftPercent: number;
    needsRebalance: boolean;
    rows: AllocationRowDTO[];
  };
  goals: GoalDTO[];
  holdings: HoldingDTO[];
  recentCheckins: Array<{
    id: string;
    checkinDate: string;
    label: string;
    netWorthFormatted: string;
    holdingsUpdatedCount: number;
    notes: string;
  }>;
}
