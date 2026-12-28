import { Prisma, PrismaClient } from "@prisma/client";
import {
  convertNativeToInrPaise,
  FX_MICROS_SCALE,
  formatINR,
} from "@/lib/money";
import {
  DEFAULT_FX_RATES_MICROS,
  getClassMeta,
  HoldingSide,
  isValidClassForSide,
} from "@/lib/taxonomy";
import { formatLocalDate, isValidIsoDate } from "@/lib/dates";

export interface CreateHoldingInput {
  userId: string;
  side: HoldingSide;
  assetClass: string;
  subType?: string;
  name: string;
  institution?: string;
  tickerOrCode?: string;
  currency?: string;
  liquidityTier?: string;
  taxBucket?: string;
  includeInNetWorth?: boolean;
  interestRateBps?: number | null;
  monthlyEmiPaise?: bigint | null;
  monthlyContributionPaise?: bigint | null;
  creditLimitPaise?: bigint | null;
  maturityDate?: string | null;
  linkedAssetId?: string | null;
  color?: string;
  notes?: string;
  tags?: string[];
  // Optional opening snapshot
  openingNativeAmountMinor?: bigint;
  openingFxRateMicros?: bigint;
  openingCostBasisInrPaise?: bigint | null;
  openingQuantityMicros?: bigint | null;
  openingValuationDate?: string;
  source?: string;
}

export interface RecordSnapshotInput {
  userId: string;
  holdingId: string;
  valuationDate: string;
  nativeAmountMinor: bigint;
  fxRateMicros?: bigint;
  costBasisInrPaise?: bigint | null;
  quantityMicros?: bigint | null;
  source?: string;
  checkinSessionId?: string | null;
  importBatchId?: string | null;
  notes?: string;
}

export interface BatchCheckinItem {
  holdingId: string;
  nativeAmountMinor: bigint;
  fxRateMicros?: bigint;
  costBasisInrPaise?: bigint | null;
  notes?: string;
}

export class ValuationEngine {
  constructor(private readonly db: PrismaClient) {}

  async resolveFxRateMicros(
    tx: Prisma.TransactionClient | PrismaClient,
    userId: string,
    currency: string,
    explicitRateMicros?: bigint
  ): Promise<bigint> {
    const code = (currency || "INR").toUpperCase();
    if (code === "INR") return FX_MICROS_SCALE;
    if (explicitRateMicros && explicitRateMicros > 0n) return explicitRateMicros;

    const stored = await tx.fxRate.findUnique({
      where: {
        userId_fromCurrency_toCurrency: {
          userId,
          fromCurrency: code,
          toCurrency: "INR",
        },
      },
    });
    if (stored && stored.rateMicros > 0n) return stored.rateMicros;

    return DEFAULT_FX_RATES_MICROS[code] ?? FX_MICROS_SCALE;
  }

  /**
   * Recomputes Holding cached current valuation strictly from its latest ValuationSnapshot.
   * Ensures O(1) reads remain 100% derivable from immutable snapshot history.
   */
  async recomputeHoldingCache(
    tx: Prisma.TransactionClient,
    holdingId: string
  ) {
    const latest = await tx.valuationSnapshot.findFirst({
      where: { holdingId },
      orderBy: [{ valuationDate: "desc" }, { updatedAt: "desc" }],
    });

    if (!latest) {
      return tx.holding.update({
        where: { id: holdingId },
        data: {
          currentNativeAmountMinor: 0n,
          currentFxRateMicros: FX_MICROS_SCALE,
          currentValueInrPaise: 0n,
          currentCostBasisInrPaise: null,
          currentValuationDate: null,
        },
      });
    }

    return tx.holding.update({
      where: { id: holdingId },
      data: {
        currentNativeAmountMinor: latest.nativeAmountMinor,
        currentFxRateMicros: latest.fxRateMicros,
        currentValueInrPaise: latest.inrAmountPaise,
        currentCostBasisInrPaise: latest.costBasisInrPaise,
        currentValuationDate: latest.valuationDate,
      },
    });
  }

  async createHolding(input: CreateHoldingInput) {
    if (!isValidClassForSide(input.side, input.assetClass)) {
      throw new Error(`Invalid class "${input.assetClass}" for side "${input.side}".`);
    }
    const name = input.name.trim();
    if (!name) throw new Error("Holding name is required.");

    const meta = getClassMeta(input.assetClass);
    const currency = (input.currency || "INR").toUpperCase();
    const openingDate = input.openingValuationDate ?? formatLocalDate();
    if (!isValidIsoDate(openingDate)) {
      throw new Error("Invalid opening valuation date.");
    }
    if (input.openingNativeAmountMinor !== undefined && input.openingNativeAmountMinor < 0n) {
      throw new Error("Valuation amount cannot be negative.");
    }

    return this.db.$transaction(async (tx) => {
      // Cross-tenant IDOR check on linkedAssetId
      if (input.linkedAssetId) {
        const linked = await tx.holding.findFirst({
          where: { id: input.linkedAssetId, userId: input.userId, side: "ASSET" },
        });
        if (!linked) {
          throw new Error("Linked asset not found or access denied.");
        }
      }

      const holding = await tx.holding.create({
        data: {
          userId: input.userId,
          side: input.side,
          assetClass: input.assetClass,
          subType: (input.subType ?? "").trim(),
          name,
          institution: (input.institution ?? "").trim(),
          tickerOrCode: (input.tickerOrCode ?? "").trim(),
          currency,
          liquidityTier: input.liquidityTier ?? meta.defaultLiquidity,
          taxBucket: input.taxBucket ?? meta.defaultTaxBucket,
          includeInNetWorth: input.includeInNetWorth ?? true,
          interestRateBps: input.interestRateBps ?? null,
          monthlyEmiPaise: input.monthlyEmiPaise ?? null,
          monthlyContributionPaise: input.monthlyContributionPaise ?? null,
          creditLimitPaise: input.creditLimitPaise ?? null,
          maturityDate: input.maturityDate ?? null,
          linkedAssetId: input.linkedAssetId ?? null,
          color: input.color ?? meta.color,
          notes: (input.notes ?? "").trim(),
          tags: JSON.stringify(input.tags ?? []),
        },
      });

      if (input.openingNativeAmountMinor !== undefined) {
        const fxRateMicros = await this.resolveFxRateMicros(
          tx,
          input.userId,
          currency,
          input.openingFxRateMicros
        );
        const inrAmountPaise = convertNativeToInrPaise(
          input.openingNativeAmountMinor,
          fxRateMicros
        );

        await tx.valuationSnapshot.create({
          data: {
            userId: input.userId,
            holdingId: holding.id,
            valuationDate: openingDate,
            nativeAmountMinor: input.openingNativeAmountMinor,
            fxRateMicros,
            inrAmountPaise,
            costBasisInrPaise: input.openingCostBasisInrPaise ?? null,
            quantityMicros: input.openingQuantityMicros ?? null,
            source: input.source ?? "MANUAL",
            notes: "Opening valuation",
          },
        });

        await this.recomputeHoldingCache(tx, holding.id);
      }

      await tx.auditLog.create({
        data: {
          userId: input.userId,
          entityType: "Holding",
          entityId: holding.id,
          action: "CREATE",
          metadata: JSON.stringify({
            name: holding.name,
            side: holding.side,
            assetClass: holding.assetClass,
          }),
        },
      });

      return tx.holding.findUniqueOrThrow({
        where: { id: holding.id },
        include: { linkedAsset: true },
      });
    });
  }

  /**
   * Upserts a dated valuation snapshot for a holding and atomically updates the holding cache.
   * Enforces strict userId ownership and non-negative valuations.
   */
  async recordSnapshot(input: RecordSnapshotInput) {
    if (!isValidIsoDate(input.valuationDate)) {
      throw new Error("Invalid valuation date (expected YYYY-MM-DD).");
    }
    if (input.nativeAmountMinor < 0n) {
      throw new Error("Valuation amount cannot be negative.");
    }

    return this.db.$transaction(async (tx) => {
      const holding = await tx.holding.findFirst({
        where: { id: input.holdingId, userId: input.userId },
      });
      if (!holding) {
        throw new Error("NOT_FOUND");
      }

      const fxRateMicros = await this.resolveFxRateMicros(
        tx,
        input.userId,
        holding.currency,
        input.fxRateMicros
      );
      const inrAmountPaise = convertNativeToInrPaise(
        input.nativeAmountMinor,
        fxRateMicros
      );

      const snapshot = await tx.valuationSnapshot.upsert({
        where: {
          holdingId_valuationDate: {
            holdingId: holding.id,
            valuationDate: input.valuationDate,
          },
        },
        update: {
          nativeAmountMinor: input.nativeAmountMinor,
          fxRateMicros,
          inrAmountPaise,
          ...(input.costBasisInrPaise !== undefined
            ? { costBasisInrPaise: input.costBasisInrPaise }
            : {}),
          ...(input.quantityMicros !== undefined
            ? { quantityMicros: input.quantityMicros }
            : {}),
          source: input.source ?? "MANUAL",
          ...(input.checkinSessionId !== undefined
            ? { checkinSessionId: input.checkinSessionId }
            : {}),
          ...(input.importBatchId !== undefined
            ? { importBatchId: input.importBatchId }
            : {}),
          notes: input.notes ?? "",
        },
        create: {
          userId: input.userId,
          holdingId: holding.id,
          valuationDate: input.valuationDate,
          nativeAmountMinor: input.nativeAmountMinor,
          fxRateMicros,
          inrAmountPaise,
          costBasisInrPaise: input.costBasisInrPaise ?? null,
          quantityMicros: input.quantityMicros ?? null,
          source: input.source ?? "MANUAL",
          checkinSessionId: input.checkinSessionId ?? null,
          importBatchId: input.importBatchId ?? null,
          notes: input.notes ?? "",
        },
        include: { holding: true },
      });

      await this.recomputeHoldingCache(tx, holding.id);

      await tx.auditLog.create({
        data: {
          userId: input.userId,
          entityType: "ValuationSnapshot",
          entityId: snapshot.id,
          action: "UPSERT",
          metadata: JSON.stringify({
            holdingId: holding.id,
            holdingName: holding.name,
            valuationDate: input.valuationDate,
            inrFormatted: formatINR(inrAmountPaise),
            source: input.source ?? "MANUAL",
          }),
        },
      });

      return snapshot;
    });
  }

  /**
   * Executes an atomic Monthly Check-In across multiple holdings on a single date,
   * creating/updating ValuationSnapshots, recomputing holding caches, and logging a CheckinSession.
   */
  async runMonthlyCheckin(params: {
    userId: string;
    checkinDate: string;
    label?: string;
    notes?: string;
    source?: string;
    items: BatchCheckinItem[];
  }) {
    if (!isValidIsoDate(params.checkinDate)) {
      throw new Error("Invalid check-in date (expected YYYY-MM-DD).");
    }
    if (params.items.length === 0) {
      throw new Error("At least one holding valuation is required for a check-in.");
    }

    return this.db.$transaction(async (tx) => {
      // Verify ownership of all referenced holdings in one query (strict IDOR guard)
      const holdingIds = Array.from(new Set(params.items.map((i) => i.holdingId)));
      const ownedHoldings = await tx.holding.findMany({
        where: { id: { in: holdingIds }, userId: params.userId },
      });
      const ownedMap = new Map(ownedHoldings.map((h) => [h.id, h]));

      if (ownedMap.size !== holdingIds.length) {
        throw new Error("One or more holdings were not found or do not belong to you.");
      }

      const session = await tx.checkinSession.create({
        data: {
          userId: params.userId,
          checkinDate: params.checkinDate,
          label: (params.label ?? "").trim() || `Check-in ${params.checkinDate}`,
          totalAssetsPaise: 0n,
          totalLiabilitiesPaise: 0n,
          netWorthPaise: 0n,
          liquidNetWorthPaise: 0n,
          holdingsUpdatedCount: params.items.length,
          notes: (params.notes ?? "").trim(),
        },
      });

      for (const item of params.items) {
        if (item.nativeAmountMinor < 0n) {
          throw new Error("Valuation amounts cannot be negative.");
        }
        const holding = ownedMap.get(item.holdingId)!;
        const fxRateMicros = await this.resolveFxRateMicros(
          tx,
          params.userId,
          holding.currency,
          item.fxRateMicros
        );
        const inrAmountPaise = convertNativeToInrPaise(
          item.nativeAmountMinor,
          fxRateMicros
        );

        await tx.valuationSnapshot.upsert({
          where: {
            holdingId_valuationDate: {
              holdingId: holding.id,
              valuationDate: params.checkinDate,
            },
          },
          update: {
            nativeAmountMinor: item.nativeAmountMinor,
            fxRateMicros,
            inrAmountPaise,
            ...(item.costBasisInrPaise !== undefined
              ? { costBasisInrPaise: item.costBasisInrPaise }
              : {}),
            source: params.source ?? "CHECKIN",
            checkinSessionId: session.id,
            notes: item.notes ?? "",
          },
          create: {
            userId: params.userId,
            holdingId: holding.id,
            valuationDate: params.checkinDate,
            nativeAmountMinor: item.nativeAmountMinor,
            fxRateMicros,
            inrAmountPaise,
            costBasisInrPaise: item.costBasisInrPaise ?? null,
            source: params.source ?? "CHECKIN",
            checkinSessionId: session.id,
            notes: item.notes ?? "",
          },
        });

        await this.recomputeHoldingCache(tx, holding.id);
      }

      // Compute updated balance sheet totals after check-in
      const activeHoldings = await tx.holding.findMany({
        where: { userId: params.userId, status: "ACTIVE", includeInNetWorth: true },
      });

      let totalAssetsPaise = 0n;
      let totalLiabilitiesPaise = 0n;
      let liquidAssetsPaise = 0n;
      let shortTermDebtPaise = 0n;

      for (const h of activeHoldings) {
        if (h.side === "ASSET") {
          totalAssetsPaise += h.currentValueInrPaise;
          if (h.liquidityTier === "LIQUID") {
            liquidAssetsPaise += h.currentValueInrPaise;
          }
        } else {
          totalLiabilitiesPaise += h.currentValueInrPaise;
          const meta = getClassMeta(h.assetClass);
          if (meta.isShortTermLiability) {
            shortTermDebtPaise += h.currentValueInrPaise;
          }
        }
      }

      const netWorthPaise = totalAssetsPaise - totalLiabilitiesPaise;
      const liquidNetWorthPaise = liquidAssetsPaise - shortTermDebtPaise;

      const updatedSession = await tx.checkinSession.update({
        where: { id: session.id },
        data: {
          totalAssetsPaise,
          totalLiabilitiesPaise,
          netWorthPaise,
          liquidNetWorthPaise,
        },
      });

      await tx.auditLog.create({
        data: {
          userId: params.userId,
          entityType: "CheckinSession",
          entityId: session.id,
          action: "CHECKIN",
          metadata: JSON.stringify({
            checkinDate: params.checkinDate,
            holdingsUpdatedCount: params.items.length,
            netWorthFormatted: formatINR(netWorthPaise),
          }),
        },
      });

      return updatedSession;
    });
  }

  async deleteSnapshot(userId: string, snapshotId: string) {
    return this.db.$transaction(async (tx) => {
      const existing = await tx.valuationSnapshot.findFirst({
        where: { id: snapshotId, userId },
      });
      if (!existing) throw new Error("NOT_FOUND");

      await tx.valuationSnapshot.delete({ where: { id: existing.id } });
      await this.recomputeHoldingCache(tx, existing.holdingId);

      await tx.auditLog.create({
        data: {
          userId,
          entityType: "ValuationSnapshot",
          entityId: existing.id,
          action: "DELETE",
          metadata: JSON.stringify({
            holdingId: existing.holdingId,
            valuationDate: existing.valuationDate,
          }),
        },
      });

      return { deleted: true, holdingId: existing.holdingId };
    });
  }

  /**
   * Additive delta helper for logging a deposit, monthly savings addition, SIP installment,
   * or gold/diamond purchase on top of a holding's current balance (also increments costBasisInrPaise).
   */
  async addDepositOrPurchase(params: {
    userId: string;
    holdingId: string;
    deltaNativeMinor: bigint;
    valuationDate: string;
    source?: string;
    notes?: string;
  }) {
    if (params.deltaNativeMinor <= 0n) {
      throw new Error("Deposit / purchase amount must be greater than zero.");
    }
    const holding = await this.db.holding.findFirst({
      where: { id: params.holdingId, userId: params.userId },
    });
    if (!holding) throw new Error("NOT_FOUND");

    const fxMicros = await this.resolveFxRateMicros(this.db, params.userId, holding.currency);
    const deltaInrPaise = convertNativeToInrPaise(params.deltaNativeMinor, fxMicros);
    const nextNative = holding.currentNativeAmountMinor + params.deltaNativeMinor;
    const nextCostBasis =
      holding.side === "ASSET"
        ? (holding.currentCostBasisInrPaise ?? holding.currentValueInrPaise) + deltaInrPaise
        : undefined;

    return this.recordSnapshot({
      userId: params.userId,
      holdingId: holding.id,
      valuationDate: params.valuationDate,
      nativeAmountMinor: nextNative,
      fxRateMicros: fxMicros,
      costBasisInrPaise: nextCostBasis,
      source: params.source ?? "MANUAL",
      notes: params.notes || `Added +${formatINR(deltaInrPaise)}`,
    });
  }

  /**
   * Applies recurring monthly savings / SIP contributions across all active ASSET holdings
   * that have `monthlyContributionPaise > 0`, atomically updating balances and cost basis.
   */
  async applyMonthlyContributions(params: {
    userId: string;
    checkinDate: string;
    holdingIds?: string[];
    label?: string;
    source?: string;
  }) {
    const candidates = await this.db.holding.findMany({
      where: {
        userId: params.userId,
        status: "ACTIVE",
        side: "ASSET",
        monthlyContributionPaise: { gt: 0n },
        ...(params.holdingIds?.length ? { id: { in: params.holdingIds } } : {}),
      },
      orderBy: { name: "asc" },
    });

    if (candidates.length === 0) {
      throw new Error(
        "No holdings have a Monthly SIP / Recurring Savings amount configured yet."
      );
    }

    const items: BatchCheckinItem[] = [];
    for (const h of candidates) {
      const addInrPaise = h.monthlyContributionPaise!;
      const fxMicros = await this.resolveFxRateMicros(this.db, params.userId, h.currency);
      // Convert INR contribution to native minor if foreign currency holding
      const addNativeMinor =
        h.currency === "INR"
          ? addInrPaise
          : (addInrPaise * FX_MICROS_SCALE + fxMicros / 2n) / fxMicros;

      const nextNative = h.currentNativeAmountMinor + addNativeMinor;
      const nextCostBasis =
        (h.currentCostBasisInrPaise ?? h.currentValueInrPaise) + addInrPaise;

      items.push({
        holdingId: h.id,
        nativeAmountMinor: nextNative,
        fxRateMicros: fxMicros,
        costBasisInrPaise: nextCostBasis,
        notes: `Monthly SIP / Savings (+${formatINR(addInrPaise)})`,
      });
    }

    return this.runMonthlyCheckin({
      userId: params.userId,
      checkinDate: params.checkinDate,
      label: params.label || `Monthly Savings & SIPs (${params.checkinDate})`,
      source: params.source ?? "CHECKIN",
      items,
    });
  }
}
