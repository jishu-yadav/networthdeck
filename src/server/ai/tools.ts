import { PrismaClient } from "@prisma/client";
import { z } from "zod";
import {
  analyzeAssetAllocation,
  compareNetWorthChange,
  computeGoalsWithProjections,
  computeNetWorthHistory,
  computeNetWorthSummary,
  projectGoalDeterministic,
} from "@/server/modules/analytics/analytics.service";
import { ValuationEngine } from "@/server/valuation/engine";
import { addMonthsToDate, formatLocalDate } from "@/lib/dates";
import {
  convertNativeToInrPaise,
  formatINR,
  formatNativeCurrency,
  parseAmountToMinor,
  parseFxRateToMicros,
} from "@/lib/money";
import { ASSET_CLASSES, HoldingSide, isValidAssetClass, isValidClassForSide } from "@/lib/taxonomy";

export interface ToolDefinition {
  name: string;
  description: string;
  parameters: {
    type: "object";
    properties: Record<string, unknown>;
    required?: string[];
  };
}

export interface ValuationUpdateProposalItem {
  holdingId: string;
  holdingName: string;
  side: string;
  currency: string;
  previousValueInrPaise: string;
  previousValueFormatted: string;
  newNativeAmountMinor: string;
  newNativeFormatted: string;
  fxRateMicros: string;
  newValueInrPaise: string;
  newValueFormatted: string;
  deltaInrPaise: string;
  deltaFormatted: string;
  costBasisInrPaise: string | null;
}

export interface WealthProposalPayload {
  proposalType:
    | "VALUATION_UPDATE"
    | "CREATE_HOLDING"
    | "UPDATE_GOAL"
    | "UPDATE_TARGETS";
  summaryTitle: string;
  valuationDate?: string;
  netWorthDeltaFormatted?: string;
  items?: ValuationUpdateProposalItem[];
  newHolding?: {
    side: HoldingSide;
    assetClass: string;
    subType?: string;
    name: string;
    institution: string;
    currency: string;
    openingNativeAmountMinor: string;
    openingValueFormatted: string;
    monthlyContributionPaise?: string | null;
    monthlyContributionFormatted?: string | null;
    valuationDate: string;
  };
  goal?: {
    name: string;
    goalType: string;
    targetInrPaise: string;
    targetFormatted: string;
    monthlyContributionPaise: string;
    monthlyContributionFormatted: string;
    expectedReturnBps: number;
    targetDate: string | null;
  };
  targets?: Array<{ assetClass: string; targetBps: number }>;
}

/**
 * Canonical 14-tool registry shared by:
 *  1. In-App Gemini 3.5 Flash Lite Assistant
 *  2. Built-in Streamable HTTP MCP Server (/api/mcp)
 */
export const WEALTH_TOOLS: ToolDefinition[] = [
  {
    name: "get_net_worth_summary",
    description:
      "Get the user's current Net Worth, Total Assets, Total Liabilities, Liquid Net Worth, Debt-to-Asset ratio, Emergency Runway, asset class breakdown, linked property equity, and stale holding count.",
    parameters: {
      type: "object",
      properties: {
        asOfDate: { type: "string", description: "Optional YYYY-MM-DD date (defaults to today)" },
      },
    },
  },
  {
    name: "list_holdings",
    description:
      "List the user's active assets and/or liabilities with current INR & native values, institutions, currencies, cost basis, and last updated dates.",
    parameters: {
      type: "object",
      properties: {
        side: { type: "string", enum: ["ASSET", "LIABILITY"], description: "Optional side filter" },
        assetClass: { type: "string", description: "Optional assetClass filter" },
        query: { type: "string", description: "Optional keyword search for holding name or institution" },
      },
    },
  },
  {
    name: "get_net_worth_history",
    description:
      "Get historical carry-forward Net Worth time series across monthly checkpoints with MoM, QoQ, and period growth deltas.",
    parameters: {
      type: "object",
      properties: {
        months: { type: "number", description: "Number of months to look back (default 12, max 60)" },
      },
    },
  },
  {
    name: "compare_net_worth_change",
    description:
      "Explain WHY net worth changed between two dates by decomposing total ΔNet Worth into asset class changes, tracked contributions vs market gains, liability paydown, and top gainers/drags.",
    parameters: {
      type: "object",
      properties: {
        fromDate: { type: "string", description: "Start date YYYY-MM-DD (defaults to 3 months ago)" },
        toDate: { type: "string", description: "End date YYYY-MM-DD (defaults to today)" },
      },
    },
  },
  {
    name: "analyze_asset_allocation",
    description:
      "Compare actual asset allocation against user's target percentages across all 8 asset classes, returning drift in % and exact INR rebalancing recommendations.",
    parameters: { type: "object", properties: {} },
  },
  {
    name: "check_liquidity_and_debt",
    description:
      "Evaluate balance-sheet resilience: liquid vs semi-liquid vs illiquid wealth, emergency runway in months, debt-to-asset ratio, weighted average loan APR, monthly EMI burden, and high-interest debt flags.",
    parameters: { type: "object", properties: {} },
  },
  {
    name: "project_wealth_goal",
    description:
      "Compute deterministic monthly-compounding projections for all saved wealth/FIRE goals, or run a custom what-if projection when targetInr is supplied.",
    parameters: {
      type: "object",
      properties: {
        targetInr: { type: "number", description: "Optional what-if target corpus in INR" },
        monthlySipInr: { type: "number", description: "Optional what-if monthly contribution in INR" },
        expectedReturnPercent: { type: "number", description: "Optional expected annual return % (e.g. 11)" },
        useLiquidCorpus: { type: "boolean", description: "If true, project from Liquid Net Worth instead of Total Net Worth" },
      },
    },
  },
  {
    name: "get_stale_holdings",
    description:
      "List active holdings whose valuations have not been updated in at least minDays (default 30 days) so the user can do a quick check-in.",
    parameters: {
      type: "object",
      properties: {
        minDays: { type: "number", description: "Minimum days since last update (default 30)" },
      },
    },
  },
  {
    name: "generate_wealth_review",
    description:
      "Generate a comprehensive executive wealth review combining current Net Worth, 3-month attribution, allocation drift, liquidity/debt health, and goal progress.",
    parameters: { type: "object", properties: {} },
  },
  {
    name: "propose_valuation_update",
    description:
      "Prepare a validated Human-in-the-Loop (HITL) proposal to update one or more holding balances on a date WITHOUT writing to the database yet. Returns live before/after Net Worth delta and anomaly warnings.",
    parameters: {
      type: "object",
      properties: {
        valuationDate: { type: "string", description: "YYYY-MM-DD (defaults to today)" },
        updates: {
          type: "array",
          description: "List of holdings to update",
          items: {
            type: "object",
            properties: {
              holdingName: { type: "string", description: "Name or partial match of existing holding" },
              amount: { type: "number", description: "New balance (or deposit delta when mode='add') in holding's native currency" },
              mode: { type: "string", enum: ["set", "add"], description: "Use 'set' (default) to set total balance, or 'add' to add a new deposit/SIP/purchase on top of current balance." },
              costBasisInr: { type: "number", description: "Optional cumulative cost basis in INR" },
            },
            required: ["holdingName", "amount"],
          },
        },
      },
      required: ["updates"],
    },
  },
  {
    name: "propose_create_holding",
    description:
      "Prepare an HITL proposal to add a new Asset or Liability with its opening valuation (and optional recurring monthly SIP / savings amount). Always call this when the user asks to update, add, or record a purchase for an account/asset that is not yet in list_holdings.",
    parameters: {
      type: "object",
      properties: {
        side: { type: "string", enum: ["ASSET", "LIABILITY"] },
        assetClass: { type: "string", description: "Canonical class e.g. CASH_BANK, FIXED_INCOME, EQUITY_DOMESTIC, EQUITY_GLOBAL, RETIREMENT, GOLD, REAL_ESTATE, ALTERNATIVES, HOME_LOAN, VEHICLE_LOAN, CREDIT_CARD" },
        subType: { type: "string", description: "Optional subtype e.g. 'Savings', 'Monthly SIP', 'Gold Jewellery', 'Diamonds & Gems', 'Fixed Deposit'" },
        name: { type: "string" },
        institution: { type: "string" },
        currency: { type: "string", enum: ["INR", "USD", "EUR", "GBP", "SGD", "AED"] },
        openingAmount: { type: "number", description: "Opening valuation / purchase amount in native currency" },
        monthlyContributionInr: { type: "number", description: "Optional recurring monthly SIP or monthly savings amount in INR" },
        valuationDate: { type: "string", description: "YYYY-MM-DD (defaults to today)" },
      },
      required: ["side", "assetClass", "name", "openingAmount"],
    },
  },
  {
    name: "propose_apply_monthly_sips",
    description:
      "Prepare an HITL batch proposal applying recurring monthly savings & SIP contributions to all active holdings that have a monthly contribution configured.",
    parameters: {
      type: "object",
      properties: {
        valuationDate: { type: "string", description: "YYYY-MM-DD (defaults to today)" },
      },
    },
  },
  {
    name: "propose_update_goal",
    description:
      "Prepare an HITL proposal to create a new Net Worth / FIRE / Liquid Corpus goal.",
    parameters: {
      type: "object",
      properties: {
        name: { type: "string" },
        goalType: { type: "string", enum: ["NET_WORTH", "LIQUID_CORPUS", "FIRE", "DEBT_FREE"] },
        targetInr: { type: "number" },
        monthlyContributionInr: { type: "number" },
        expectedReturnPercent: { type: "number" },
        targetDate: { type: "string", description: "Optional YYYY-MM-DD" },
      },
      required: ["name", "targetInr"],
    },
  },
  {
    name: "propose_allocation_targets",
    description:
      "Prepare an HITL proposal to update target asset allocation percentages (must sum to 100%).",
    parameters: {
      type: "object",
      properties: {
        targets: {
          type: "array",
          items: {
            type: "object",
            properties: {
              assetClass: { type: "string" },
              targetPercent: { type: "number" },
            },
            required: ["assetClass", "targetPercent"],
          },
        },
      },
      required: ["targets"],
    },
  },
  {
    name: "commit_proposal",
    description:
      "Commit a previously created PendingProposal (by proposalId) atomically AFTER explicit user approval.",
    parameters: {
      type: "object",
      properties: {
        proposalId: { type: "string" },
      },
      required: ["proposalId"],
    },
  },
];

function fuzzyMatchHolding<T extends { name: string; institution: string; tickerOrCode: string }>(
  holdings: T[],
  query: string
): T | null {
  const q = query.trim().toLowerCase();
  if (!q) return null;
  const exact = holdings.find((h) => h.name.toLowerCase() === q);
  if (exact) return exact;
  const includes = holdings.find(
    (h) =>
      h.name.toLowerCase().includes(q) ||
      q.includes(h.name.toLowerCase()) ||
      (h.tickerOrCode && h.tickerOrCode.toLowerCase() === q)
  );
  if (includes) return includes;
  const tokens = q.split(/\s+/).filter((t) => t.length >= 2);
  let best: T | null = null;
  let bestScore = 0;
  for (const h of holdings) {
    const hay = `${h.name} ${h.institution}`.toLowerCase();
    const score = tokens.reduce((acc, tok) => acc + (hay.includes(tok) ? 1 : 0), 0);
    if (score > bestScore) {
      bestScore = score;
      best = h;
    }
  }
  return bestScore > 0 ? best : null;
}

const ProposeValuationSchema = z.object({
  valuationDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  updates: z
    .array(
      z.object({
        holdingName: z.string().min(1),
        amount: z.union([z.number(), z.string()]),
        mode: z.enum(["set", "add"]).optional(),
        costBasisInr: z.union([z.number(), z.string()]).optional(),
      })
    )
    .min(1),
});

export async function executeWealthTool(
  db: PrismaClient,
  userId: string,
  toolName: string,
  rawArgs: Record<string, unknown> = {},
  context?: { threadId?: string }
): Promise<Record<string, unknown>> {
  switch (toolName) {
    case "get_net_worth_summary": {
      const asOfDate = (rawArgs.asOfDate as string | undefined) ?? formatLocalDate();
      return computeNetWorthSummary(db, userId, asOfDate);
    }

    case "list_holdings": {
      const side = rawArgs.side as string | undefined;
      const assetClass = rawArgs.assetClass as string | undefined;
      const q = (rawArgs.query as string | undefined)?.trim().toLowerCase();
      const rows = await db.holding.findMany({
        where: {
          userId,
          status: "ACTIVE",
          ...(side === "ASSET" || side === "LIABILITY" ? { side } : {}),
          ...(assetClass ? { assetClass } : {}),
        },
        orderBy: [{ side: "asc" }, { currentValueInrPaise: "desc" }],
      });
      const filtered = q
        ? rows.filter((r) =>
            `${r.name} ${r.institution} ${r.assetClass}`.toLowerCase().includes(q)
          )
        : rows;
      return {
        today: formatLocalDate(),
        count: filtered.length,
        holdings: filtered.map((h) => ({
          id: h.id,
          name: h.name,
          side: h.side,
          assetClass: h.assetClass,
          institution: h.institution,
          currency: h.currency,
          liquidityTier: h.liquidityTier,
          includeInNetWorth: h.includeInNetWorth,
          currentNativeFormatted: formatNativeCurrency(h.currentNativeAmountMinor, h.currency),
          currentValueInrFormatted: formatINR(h.currentValueInrPaise),
          costBasisFormatted:
            h.currentCostBasisInrPaise !== null
              ? formatINR(h.currentCostBasisInrPaise)
              : null,
          lastUpdatedDate: h.currentValuationDate,
        })),
      };
    }

    case "get_net_worth_history": {
      const months = Number(rawArgs.months ?? 12);
      return computeNetWorthHistory(db, userId, Number.isFinite(months) ? months : 12);
    }

    case "compare_net_worth_change": {
      const toDate = (rawArgs.toDate as string | undefined) ?? formatLocalDate();
      const fromDate =
        (rawArgs.fromDate as string | undefined) ?? addMonthsToDate(toDate, -3);
      return compareNetWorthChange(db, userId, fromDate, toDate);
    }

    case "analyze_asset_allocation": {
      return analyzeAssetAllocation(db, userId);
    }

    case "check_liquidity_and_debt": {
      const [summary, debtHoldings] = await Promise.all([
        computeNetWorthSummary(db, userId),
        db.holding.findMany({
          where: { userId, status: "ACTIVE", side: "LIABILITY" },
          orderBy: { currentValueInrPaise: "desc" },
        }),
      ]);
      const highAprAlerts = debtHoldings
        .filter((d) => (d.interestRateBps ?? 0) >= 1000 && d.currentValueInrPaise > 0n)
        .map((d) => ({
          name: d.name,
          balanceFormatted: formatINR(d.currentValueInrPaise),
          aprPercent: Number(((d.interestRateBps ?? 0) / 100).toFixed(2)),
        }));
      return {
        liquidAssetsFormatted: summary.kpis.liquidAssetsFormatted,
        semiLiquidAssetsFormatted: summary.kpis.semiLiquidAssetsFormatted,
        illiquidAssetsFormatted: summary.kpis.illiquidAssetsFormatted,
        liquidNetWorthFormatted: summary.kpis.liquidNetWorthFormatted,
        liquidSharePercent: summary.kpis.liquidSharePercent,
        cashReserveFormatted: summary.kpis.cashReserveFormatted,
        monthlyExpenseBaselineFormatted: summary.kpis.monthlyExpenseBaselineFormatted,
        emergencyRunwayMonths: summary.kpis.emergencyRunwayMonths,
        totalLiabilitiesFormatted: summary.kpis.totalLiabilitiesFormatted,
        debtToAssetPercent: summary.kpis.debtToAssetPercent,
        weightedAvgLoanAprPercent: summary.kpis.weightedAvgLoanAprPercent,
        totalMonthlyEmiFormatted: summary.kpis.totalMonthlyEmiFormatted,
        linkedEquityPairs: summary.linkedEquityPairs,
        highAprAlerts,
      };
    }

    case "project_wealth_goal": {
      if (rawArgs.targetInr !== undefined) {
        const summary = await computeNetWorthSummary(db, userId);
        const startCorpus = rawArgs.useLiquidCorpus
          ? BigInt(summary.kpis.liquidNetWorthPaise)
          : BigInt(summary.kpis.netWorthPaise);
        const targetPaise = parseAmountToMinor(rawArgs.targetInr as number | string);
        const sipPaise =
          rawArgs.monthlySipInr !== undefined
            ? parseAmountToMinor(rawArgs.monthlySipInr as number | string)
            : 0n;
        const returnBps = Math.round(Number(rawArgs.expectedReturnPercent ?? 11) * 100);
        const proj = projectGoalDeterministic({
          currentCorpusPaise: startCorpus,
          targetInrPaise: targetPaise,
          monthlyContributionPaise: sipPaise,
          expectedReturnBps: returnBps,
        });
        return {
          mode: "WHAT_IF",
          startingCorpusFormatted: formatINR(startCorpus),
          targetFormatted: formatINR(targetPaise),
          monthlySipFormatted: formatINR(sipPaise),
          expectedReturnPercent: returnBps / 100,
          projection: proj,
        };
      }
      const goals = await computeGoalsWithProjections(db, userId);
      return { mode: "SAVED_GOALS", goals };
    }

    case "get_stale_holdings": {
      const minDays = Math.max(1, Number(rawArgs.minDays ?? 30));
      const summary = await computeNetWorthSummary(db, userId);
      const stale = summary.staleHoldings.filter((s) => s.daysSinceUpdate >= minDays);
      return { minDays, staleCount: stale.length, staleHoldings: stale };
    }

    case "generate_wealth_review": {
      const today = formatLocalDate();
      const threeMonthsAgo = addMonthsToDate(today, -3);
      const [summary, attribution, allocation, goals] = await Promise.all([
        computeNetWorthSummary(db, userId, today),
        compareNetWorthChange(db, userId, threeMonthsAgo, today),
        analyzeAssetAllocation(db, userId),
        computeGoalsWithProjections(db, userId),
      ]);
      return {
        asOfDate: today,
        summary: summary.kpis,
        quarterlyAttribution: {
          fromDate: threeMonthsAgo,
          totalDeltaFormatted: attribution.totalDeltaFormatted,
          attribution: attribution.attribution,
          topGainers: attribution.topGainers.slice(0, 3),
        },
        allocation: {
          maxDriftPercent: allocation.maxDriftPercent,
          needsRebalance: allocation.needsRebalance,
          driftingClasses: allocation.rows.filter((r) => r.status !== "ON_TARGET"),
        },
        goals: goals.map((g) => ({
          name: g.name,
          progressPercent: g.projection.progressPercent,
          eta: g.projection.projectedAchievementDate,
          onTrack: g.projection.onTrackForTargetDate,
        })),
      };
    }

    case "propose_valuation_update": {
      const parsed = ProposeValuationSchema.parse(rawArgs);
      const valuationDate = parsed.valuationDate ?? formatLocalDate();
      const holdings = await db.holding.findMany({
        where: { userId, status: "ACTIVE" },
      });

      const engine = new ValuationEngine(db);
      const items: ValuationUpdateProposalItem[] = [];
      let netWorthDeltaPaise = 0n;
      const warnings: string[] = [];

      for (const u of parsed.updates) {
        const match = fuzzyMatchHolding(holdings, u.holdingName);
        if (!match) {
          throw new Error(
            `Holding "${u.holdingName}" does not exist yet in the user's account. Call propose_create_holding immediately with name="${u.holdingName}" and openingAmount=${u.amount} instead of retrying propose_valuation_update.`
          );
        }
        const rawNativeMinor = parseAmountToMinor(u.amount);
        if (rawNativeMinor < 0n) {
          throw new Error(`Valuation for ${match.name} cannot be negative.`);
        }
        const isAddMode = u.mode === "add";
        const newNativeMinor = isAddMode
          ? match.currentNativeAmountMinor + rawNativeMinor
          : rawNativeMinor;
        const fxMicros = await engine.resolveFxRateMicros(db, userId, match.currency);
        const newInrPaise = convertNativeToInrPaise(newNativeMinor, fxMicros);
        const prevInrPaise = match.currentValueInrPaise;
        const deltaPaise = newInrPaise - prevInrPaise;

        if (match.includeInNetWorth) {
          netWorthDeltaPaise += match.side === "ASSET" ? deltaPaise : -deltaPaise;
        }

        // Anomaly guard: flag >50% valuation jump/drop (skip if additive purchase on small base)
        if (!isAddMode && prevInrPaise > 0n) {
          const absDelta = deltaPaise < 0n ? -deltaPaise : deltaPaise;
          if (absDelta * 2n > prevInrPaise) {
            warnings.push(
              `${match.name}: large valuation swing (${formatINR(prevInrPaise)} → ${formatINR(newInrPaise)}). Verify digits before approving.`
            );
          }
        }

        const costBasis =
          u.costBasisInr !== undefined
            ? parseAmountToMinor(u.costBasisInr)
            : isAddMode && match.side === "ASSET"
              ? (match.currentCostBasisInrPaise ?? match.currentValueInrPaise) +
                convertNativeToInrPaise(rawNativeMinor, fxMicros)
              : null;

        items.push({
          holdingId: match.id,
          holdingName: match.name,
          side: match.side,
          currency: match.currency,
          previousValueInrPaise: prevInrPaise.toString(),
          previousValueFormatted: formatINR(prevInrPaise),
          newNativeAmountMinor: newNativeMinor.toString(),
          newNativeFormatted: formatNativeCurrency(newNativeMinor, match.currency),
          fxRateMicros: fxMicros.toString(),
          newValueInrPaise: newInrPaise.toString(),
          newValueFormatted: formatINR(newInrPaise),
          deltaInrPaise: deltaPaise.toString(),
          deltaFormatted: formatINR(deltaPaise, { signed: true }),
          costBasisInrPaise: costBasis?.toString() ?? null,
        });
      }

      const payload: WealthProposalPayload = {
        proposalType: "VALUATION_UPDATE",
        summaryTitle:
          items.length === 1
            ? `Update ${items[0].holdingName} to ${items[0].newValueFormatted}`
            : `Batch Update ${items.length} Holdings (${valuationDate})`,
        valuationDate,
        netWorthDeltaFormatted: formatINR(netWorthDeltaPaise, { signed: true }),
        items,
      };

      const proposal = await db.pendingProposal.create({
        data: {
          userId,
          threadId: context?.threadId ?? null,
          proposalType: "VALUATION_UPDATE",
          status: "PENDING",
          payloadJson: JSON.stringify(payload),
          warningMessage: warnings.length > 0 ? warnings.join(" ") : null,
        },
      });

      return {
        proposalId: proposal.id,
        status: "PENDING_USER_APPROVAL",
        proposal: payload,
        warningMessage: proposal.warningMessage,
        message: "Proposal prepared. Wait for explicit user approval before committing.",
      };
    }

    case "propose_create_holding": {
      const side = String(rawArgs.side ?? "ASSET") as HoldingSide;
      const assetClass = String(rawArgs.assetClass ?? "").toUpperCase();
      if (!isValidClassForSide(side, assetClass)) {
        throw new Error(`Invalid class "${assetClass}" for ${side}.`);
      }
      const name = String(rawArgs.name ?? "").trim();
      if (!name) throw new Error("Holding name is required.");
      const currency = String(rawArgs.currency ?? "INR").toUpperCase();
      const openingMinor = parseAmountToMinor(rawArgs.openingAmount as number | string);
      if (openingMinor < 0n) throw new Error("Opening valuation cannot be negative.");
      const valuationDate = (rawArgs.valuationDate as string | undefined) ?? formatLocalDate();
      const monthlyPaise =
        rawArgs.monthlyContributionInr !== undefined && rawArgs.monthlyContributionInr !== null
          ? parseAmountToMinor(rawArgs.monthlyContributionInr as number | string)
          : null;

      const engine = new ValuationEngine(db);
      const fxMicros = await engine.resolveFxRateMicros(db, userId, currency);
      const inrOpening = convertNativeToInrPaise(openingMinor, fxMicros);

      const payload: WealthProposalPayload = {
        proposalType: "CREATE_HOLDING",
        summaryTitle: `Add ${side === "ASSET" ? "Asset" : "Liability"}: ${name} (${formatNativeCurrency(openingMinor, currency)})`,
        valuationDate,
        netWorthDeltaFormatted: formatINR(side === "ASSET" ? inrOpening : -inrOpening, {
          signed: true,
        }),
        newHolding: {
          side,
          assetClass,
          subType: String(rawArgs.subType ?? ""),
          name,
          institution: String(rawArgs.institution ?? ""),
          currency,
          openingNativeAmountMinor: openingMinor.toString(),
          openingValueFormatted: formatNativeCurrency(openingMinor, currency),
          monthlyContributionPaise: monthlyPaise?.toString() ?? null,
          monthlyContributionFormatted: monthlyPaise ? formatINR(monthlyPaise) : null,
          valuationDate,
        },
      };

      const proposal = await db.pendingProposal.create({
        data: {
          userId,
          threadId: context?.threadId ?? null,
          proposalType: "CREATE_HOLDING",
          status: "PENDING",
          payloadJson: JSON.stringify(payload),
        },
      });

      return {
        proposalId: proposal.id,
        status: "PENDING_USER_APPROVAL",
        proposal: payload,
      };
    }

    case "propose_apply_monthly_sips": {
      const valuationDate = (rawArgs.valuationDate as string | undefined) ?? formatLocalDate();
      const holdings = await db.holding.findMany({
        where: {
          userId,
          status: "ACTIVE",
          side: "ASSET",
          monthlyContributionPaise: { gt: 0n },
        },
        orderBy: { name: "asc" },
      });
      if (holdings.length === 0) {
        return {
          status: "NO_SIPS_CONFIGURED",
          message:
            "None of your holdings have a Monthly SIP / Recurring Savings amount configured yet. Add a Monthly SIP amount to any Bank, Mutual Fund, EPF, or Gold holding first.",
        };
      }

      const engine = new ValuationEngine(db);
      const items: ValuationUpdateProposalItem[] = [];
      let totalAddPaise = 0n;
      for (const h of holdings) {
        const addInr = h.monthlyContributionPaise!;
        const fxMicros = await engine.resolveFxRateMicros(db, userId, h.currency);
        const addNative =
          h.currency === "INR"
            ? addInr
            : (addInr * 1_000_000n + fxMicros / 2n) / fxMicros;
        const nextNative = h.currentNativeAmountMinor + addNative;
        const nextInr = convertNativeToInrPaise(nextNative, fxMicros);
        const delta = nextInr - h.currentValueInrPaise;
        if (h.includeInNetWorth) totalAddPaise += delta;
        const nextCost = (h.currentCostBasisInrPaise ?? h.currentValueInrPaise) + addInr;

        items.push({
          holdingId: h.id,
          holdingName: h.name,
          side: h.side,
          currency: h.currency,
          previousValueInrPaise: h.currentValueInrPaise.toString(),
          previousValueFormatted: formatINR(h.currentValueInrPaise),
          newNativeAmountMinor: nextNative.toString(),
          newNativeFormatted: formatNativeCurrency(nextNative, h.currency),
          fxRateMicros: fxMicros.toString(),
          newValueInrPaise: nextInr.toString(),
          newValueFormatted: formatINR(nextInr),
          deltaInrPaise: delta.toString(),
          deltaFormatted: formatINR(delta, { signed: true }),
          costBasisInrPaise: nextCost.toString(),
        });
      }

      const payload: WealthProposalPayload = {
        proposalType: "VALUATION_UPDATE",
        summaryTitle: `Apply Monthly Savings & SIPs (${items.length} holdings)`,
        valuationDate,
        netWorthDeltaFormatted: formatINR(totalAddPaise, { signed: true }),
        items,
      };

      const proposal = await db.pendingProposal.create({
        data: {
          userId,
          threadId: context?.threadId ?? null,
          proposalType: "VALUATION_UPDATE",
          status: "PENDING",
          payloadJson: JSON.stringify(payload),
        },
      });

      return {
        proposalId: proposal.id,
        status: "PENDING_USER_APPROVAL",
        proposal: payload,
      };
    }

    case "propose_update_goal": {
      const name = String(rawArgs.name ?? "").trim();
      if (!name) throw new Error("Goal name is required.");
      const targetPaise = parseAmountToMinor(rawArgs.targetInr as number | string);
      if (targetPaise <= 0n) throw new Error("Target must be positive.");
      const monthlyPaise =
        rawArgs.monthlyContributionInr !== undefined
          ? parseAmountToMinor(rawArgs.monthlyContributionInr as number | string)
          : 0n;
      const expectedReturnBps = Math.round(Number(rawArgs.expectedReturnPercent ?? 11) * 100);
      const goalType = String(rawArgs.goalType ?? "NET_WORTH");

      const payload: WealthProposalPayload = {
        proposalType: "UPDATE_GOAL",
        summaryTitle: `Add Goal: ${name} (${formatINR(targetPaise)})`,
        goal: {
          name,
          goalType,
          targetInrPaise: targetPaise.toString(),
          targetFormatted: formatINR(targetPaise),
          monthlyContributionPaise: monthlyPaise.toString(),
          monthlyContributionFormatted: formatINR(monthlyPaise),
          expectedReturnBps,
          targetDate: (rawArgs.targetDate as string | undefined) ?? null,
        },
      };

      const proposal = await db.pendingProposal.create({
        data: {
          userId,
          threadId: context?.threadId ?? null,
          proposalType: "UPDATE_GOAL",
          status: "PENDING",
          payloadJson: JSON.stringify(payload),
        },
      });

      return {
        proposalId: proposal.id,
        status: "PENDING_USER_APPROVAL",
        proposal: payload,
      };
    }

    case "propose_allocation_targets": {
      const rawTargets = (rawArgs.targets as Array<{ assetClass: string; targetPercent: number }>) ?? [];
      let sumBps = 0;
      const targets: Array<{ assetClass: string; targetBps: number }> = [];
      for (const t of rawTargets) {
        const code = String(t.assetClass).toUpperCase();
        if (!isValidAssetClass(code)) {
          throw new Error(`Unknown asset class: ${code}. Valid: ${ASSET_CLASSES.join(", ")}`);
        }
        const bps = Math.round(Number(t.targetPercent) * 100);
        if (bps < 0 || bps > 10_000) throw new Error("Target percent must be 0–100.");
        sumBps += bps;
        targets.push({ assetClass: code, targetBps: bps });
      }
      if (sumBps !== 10_000) {
        throw new Error(`Allocation targets must sum to 100% (got ${(sumBps / 100).toFixed(1)}%).`);
      }

      const payload: WealthProposalPayload = {
        proposalType: "UPDATE_TARGETS",
        summaryTitle: "Update Target Asset Allocation (100%)",
        targets,
      };

      const proposal = await db.pendingProposal.create({
        data: {
          userId,
          threadId: context?.threadId ?? null,
          proposalType: "UPDATE_TARGETS",
          status: "PENDING",
          payloadJson: JSON.stringify(payload),
        },
      });

      return {
        proposalId: proposal.id,
        status: "PENDING_USER_APPROVAL",
        proposal: payload,
      };
    }

    case "commit_proposal": {
      const proposalId = String(rawArgs.proposalId ?? "");
      const proposal = await db.pendingProposal.findFirst({
        where: { id: proposalId, userId },
      });
      if (!proposal) throw new Error("Proposal not found.");
      if (proposal.status === "APPROVED") {
        return { status: "ALREADY_COMMITTED", refId: proposal.committedRefId };
      }
      if (proposal.status === "REJECTED") {
        throw new Error("This proposal was already discarded.");
      }

      const payload = JSON.parse(proposal.payloadJson) as WealthProposalPayload;
      const engine = new ValuationEngine(db);
      let refId: string | null = null;

      if (payload.proposalType === "VALUATION_UPDATE" && payload.items?.length) {
        const valuationDate = payload.valuationDate ?? formatLocalDate();
        if (payload.items.length === 1) {
          const item = payload.items[0];
          const snap = await engine.recordSnapshot({
            userId,
            holdingId: item.holdingId,
            valuationDate,
            nativeAmountMinor: BigInt(item.newNativeAmountMinor),
            fxRateMicros: BigInt(item.fxRateMicros),
            costBasisInrPaise: item.costBasisInrPaise ? BigInt(item.costBasisInrPaise) : undefined,
            source: "AI_HITL",
            notes: "Approved via AI Assistant",
          });
          refId = snap.id;
        } else {
          const session = await engine.runMonthlyCheckin({
            userId,
            checkinDate: valuationDate,
            label: payload.summaryTitle,
            source: "AI_HITL",
            items: payload.items.map((item) => ({
              holdingId: item.holdingId,
              nativeAmountMinor: BigInt(item.newNativeAmountMinor),
              fxRateMicros: BigInt(item.fxRateMicros),
              costBasisInrPaise: item.costBasisInrPaise ? BigInt(item.costBasisInrPaise) : undefined,
            })),
          });
          refId = session.id;
        }
      } else if (payload.proposalType === "CREATE_HOLDING" && payload.newHolding) {
        const nh = payload.newHolding;
        const created = await engine.createHolding({
          userId,
          side: nh.side,
          assetClass: nh.assetClass,
          subType: nh.subType,
          name: nh.name,
          institution: nh.institution,
          currency: nh.currency,
          monthlyContributionPaise: nh.monthlyContributionPaise
            ? BigInt(nh.monthlyContributionPaise)
            : null,
          openingNativeAmountMinor: BigInt(nh.openingNativeAmountMinor),
          openingValuationDate: nh.valuationDate,
          source: "AI_HITL",
        });
        refId = created.id;
      } else if (payload.proposalType === "UPDATE_GOAL" && payload.goal) {
        const g = payload.goal;
        const created = await db.netWorthGoal.create({
          data: {
            userId,
            name: g.name,
            goalType: g.goalType,
            targetInrPaise: BigInt(g.targetInrPaise),
            monthlyContributionPaise: BigInt(g.monthlyContributionPaise),
            expectedReturnBps: g.expectedReturnBps,
            targetDate: g.targetDate,
          },
        });
        refId = created.id;
      } else if (payload.proposalType === "UPDATE_TARGETS" && payload.targets) {
        await db.$transaction(async (tx) => {
          for (const t of payload.targets!) {
            await tx.allocationTarget.upsert({
              where: {
                userId_assetClass: { userId, assetClass: t.assetClass },
              },
              update: { targetBps: t.targetBps },
              create: { userId, assetClass: t.assetClass, targetBps: t.targetBps },
            });
          }
        });
        refId = "allocation_targets";
      }

      await db.pendingProposal.update({
        where: { id: proposal.id },
        data: {
          status: "APPROVED",
          committedRefId: refId,
          resolvedAt: new Date(),
        },
      });

      return {
        status: "COMMITTED",
        proposalType: payload.proposalType,
        refId,
        summaryTitle: payload.summaryTitle,
      };
    }

    default:
      throw new Error(`Unknown wealth tool: ${toolName}`);
  }
}
