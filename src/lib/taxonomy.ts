export type HoldingSide = "ASSET" | "LIABILITY";

export const ASSET_CLASSES = [
  "CASH_BANK",
  "FIXED_INCOME",
  "EQUITY_DOMESTIC",
  "EQUITY_GLOBAL",
  "RETIREMENT",
  "GOLD",
  "REAL_ESTATE",
  "ALTERNATIVES",
] as const;

export const LIABILITY_CLASSES = [
  "HOME_LOAN",
  "VEHICLE_LOAN",
  "EDUCATION_LOAN",
  "PERSONAL_LOAN",
  "CREDIT_CARD",
  "OTHER_DEBT",
] as const;

export type AssetClassCode = (typeof ASSET_CLASSES)[number];
export type LiabilityClassCode = (typeof LIABILITY_CLASSES)[number];
export type HoldingClassCode = AssetClassCode | LiabilityClassCode;

export const LIQUIDITY_TIERS = ["LIQUID", "SEMI_LIQUID", "ILLIQUID"] as const;
export type LiquidityTier = (typeof LIQUIDITY_TIERS)[number];

export const TAX_BUCKETS = ["TAXABLE", "TAX_DEFERRED", "TAX_EXEMPT"] as const;
export type TaxBucket = (typeof TAX_BUCKETS)[number];

export interface ClassMeta {
  code: HoldingClassCode;
  side: HoldingSide;
  label: string;
  shortLabel: string;
  color: string;
  defaultLiquidity: LiquidityTier;
  defaultTaxBucket: TaxBucket;
  isShortTermLiability?: boolean;
}

export const HOLDING_CLASS_META: Record<HoldingClassCode, ClassMeta> = {
  CASH_BANK: {
    code: "CASH_BANK",
    side: "ASSET",
    label: "Cash & Bank",
    shortLabel: "Cash",
    color: "#0ea5e9",
    defaultLiquidity: "LIQUID",
    defaultTaxBucket: "TAXABLE",
  },
  FIXED_INCOME: {
    code: "FIXED_INCOME",
    side: "ASSET",
    label: "Fixed Income & Debt",
    shortLabel: "Debt/FD",
    color: "#14b8a6",
    defaultLiquidity: "SEMI_LIQUID",
    defaultTaxBucket: "TAXABLE",
  },
  EQUITY_DOMESTIC: {
    code: "EQUITY_DOMESTIC",
    side: "ASSET",
    label: "Indian Equity & MF",
    shortLabel: "India Equity",
    color: "#6366f1",
    defaultLiquidity: "LIQUID",
    defaultTaxBucket: "TAXABLE",
  },
  EQUITY_GLOBAL: {
    code: "EQUITY_GLOBAL",
    side: "ASSET",
    label: "Global Equity & RSUs",
    shortLabel: "Global",
    color: "#8b5cf6",
    defaultLiquidity: "LIQUID",
    defaultTaxBucket: "TAXABLE",
  },
  RETIREMENT: {
    code: "RETIREMENT",
    side: "ASSET",
    label: "Retirement (EPF/PPF/NPS)",
    shortLabel: "Retirement",
    color: "#10b981",
    defaultLiquidity: "ILLIQUID",
    defaultTaxBucket: "TAX_EXEMPT",
  },
  GOLD: {
    code: "GOLD",
    side: "ASSET",
    label: "Gold & SGB",
    shortLabel: "Gold",
    color: "#f59e0b",
    defaultLiquidity: "SEMI_LIQUID",
    defaultTaxBucket: "TAX_EXEMPT",
  },
  REAL_ESTATE: {
    code: "REAL_ESTATE",
    side: "ASSET",
    label: "Real Estate",
    shortLabel: "Property",
    color: "#ec4899",
    defaultLiquidity: "ILLIQUID",
    defaultTaxBucket: "TAXABLE",
  },
  ALTERNATIVES: {
    code: "ALTERNATIVES",
    side: "ASSET",
    label: "ESOPs & Alternatives",
    shortLabel: "Alts",
    color: "#64748b",
    defaultLiquidity: "ILLIQUID",
    defaultTaxBucket: "TAXABLE",
  },
  HOME_LOAN: {
    code: "HOME_LOAN",
    side: "LIABILITY",
    label: "Home Loan",
    shortLabel: "Home Loan",
    color: "#ef4444",
    defaultLiquidity: "ILLIQUID",
    defaultTaxBucket: "TAXABLE",
    isShortTermLiability: false,
  },
  VEHICLE_LOAN: {
    code: "VEHICLE_LOAN",
    side: "LIABILITY",
    label: "Vehicle Loan",
    shortLabel: "Car Loan",
    color: "#f97316",
    defaultLiquidity: "SEMI_LIQUID",
    defaultTaxBucket: "TAXABLE",
    isShortTermLiability: false,
  },
  EDUCATION_LOAN: {
    code: "EDUCATION_LOAN",
    side: "LIABILITY",
    label: "Education Loan",
    shortLabel: "Edu Loan",
    color: "#fb7185",
    defaultLiquidity: "ILLIQUID",
    defaultTaxBucket: "TAXABLE",
    isShortTermLiability: false,
  },
  PERSONAL_LOAN: {
    code: "PERSONAL_LOAN",
    side: "LIABILITY",
    label: "Personal Loan",
    shortLabel: "Personal",
    color: "#dc2626",
    defaultLiquidity: "LIQUID",
    defaultTaxBucket: "TAXABLE",
    isShortTermLiability: true,
  },
  CREDIT_CARD: {
    code: "CREDIT_CARD",
    side: "LIABILITY",
    label: "Credit Card Balance",
    shortLabel: "Credit Card",
    color: "#e11d48",
    defaultLiquidity: "LIQUID",
    defaultTaxBucket: "TAXABLE",
    isShortTermLiability: true,
  },
  OTHER_DEBT: {
    code: "OTHER_DEBT",
    side: "LIABILITY",
    label: "Other Liabilities",
    shortLabel: "Other Debt",
    color: "#9f1239",
    defaultLiquidity: "LIQUID",
    defaultTaxBucket: "TAXABLE",
    isShortTermLiability: true,
  },
};

export function isValidAssetClass(code: string): code is AssetClassCode {
  return (ASSET_CLASSES as readonly string[]).includes(code);
}

export function isValidLiabilityClass(code: string): code is LiabilityClassCode {
  return (LIABILITY_CLASSES as readonly string[]).includes(code);
}

export function isValidClassForSide(side: HoldingSide, code: string): boolean {
  return side === "ASSET" ? isValidAssetClass(code) : isValidLiabilityClass(code);
}

export function getClassMeta(code: string): ClassMeta {
  return (
    HOLDING_CLASS_META[code as HoldingClassCode] ?? {
      code: "ALTERNATIVES",
      side: "ASSET",
      label: code.replace(/_/g, " "),
      shortLabel: code.replace(/_/g, " "),
      color: "#64748b",
      defaultLiquidity: "ILLIQUID",
      defaultTaxBucket: "TAXABLE",
    }
  );
}

/**
 * Default balanced Indian household asset allocation targets (sums strictly to 10000 bps = 100%).
 */
export const DEFAULT_ALLOCATION_TARGETS: Array<{ assetClass: AssetClassCode; targetBps: number }> = [
  { assetClass: "EQUITY_DOMESTIC", targetBps: 3500 },
  { assetClass: "EQUITY_GLOBAL", targetBps: 1000 },
  { assetClass: "RETIREMENT", targetBps: 1500 },
  { assetClass: "FIXED_INCOME", targetBps: 1200 },
  { assetClass: "CASH_BANK", targetBps: 800 },
  { assetClass: "GOLD", targetBps: 800 },
  { assetClass: "REAL_ESTATE", targetBps: 1000 },
  { assetClass: "ALTERNATIVES", targetBps: 200 },
];

/**
 * Fallback FX rates (INR per 1 unit * 1_000_000) seeded for new users.
 */
export const DEFAULT_FX_RATES_MICROS: Record<string, bigint> = {
  INR: 1_000_000n,
  USD: 84_500_000n,
  EUR: 91_000_000n,
  GBP: 107_000_000n,
  SGD: 63_000_000n,
  AED: 23_000_000n,
};
