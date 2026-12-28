/**
 * Exact 64-bit BigInt integer arithmetic for INR paise (1 INR = 100 paise),
 * multi-currency minor units, FX conversion in micros (1e6), and basis points (10000 = 100%).
 * Zero floating-point arithmetic is used in valuation or net worth calculations.
 */

export const FX_MICROS_SCALE = 1_000_000n;
export const BPS_SCALE = 10_000n;

export const SUPPORTED_CURRENCIES = ["INR", "USD", "EUR", "GBP", "SGD", "AED"] as const;
export type SupportedCurrency = (typeof SUPPORTED_CURRENCIES)[number];

export const CURRENCY_SYMBOLS: Record<string, string> = {
  INR: "₹",
  USD: "$",
  EUR: "€",
  GBP: "£",
  SGD: "S$",
  AED: "AED ",
};

/**
 * Parses a numeric/string amount in major units (e.g. "1,25,000.50", "₹450", "$1200.25")
 * into exact integer minor units (paise / cents).
 */
export function parseAmountToMinor(input: string | number): bigint {
  const raw = typeof input === "number" ? input.toFixed(2) : input.trim();
  const cleaned = raw.replace(/[₹$€£,\s]|AED|SGD|INR|USD|EUR|GBP|Rs\.?/gi, "");
  if (!/^-?\d+(\.\d{1,2})?$/.test(cleaned)) {
    throw new Error(`Invalid monetary amount: "${input}"`);
  }
  const negative = cleaned.startsWith("-");
  const unsigned = negative ? cleaned.slice(1) : cleaned;
  const [majorPart, minorPart = ""] = unsigned.split(".");
  const paddedMinor = (minorPart + "00").slice(0, 2);
  const minor = BigInt(majorPart) * 100n + BigInt(paddedMinor);
  return negative ? -minor : minor;
}

/** Alias preserving Trackly convention */
export const parseRupeesToPaise = parseAmountToMinor;

/**
 * Parses an FX rate (INR per 1 unit of foreign currency, e.g. 84.50 -> 84_500_000n).
 */
export function parseFxRateToMicros(input: string | number): bigint {
  const raw = typeof input === "number" ? input.toFixed(6) : input.trim();
  const cleaned = raw.replace(/[₹,\s]/g, "");
  if (!/^\d+(\.\d{1,6})?$/.test(cleaned)) {
    throw new Error(`Invalid FX rate: "${input}"`);
  }
  const [intPart, decPart = ""] = cleaned.split(".");
  const paddedDec = (decPart + "000000").slice(0, 6);
  const micros = BigInt(intPart) * FX_MICROS_SCALE + BigInt(paddedDec);
  if (micros <= 0n) {
    throw new Error("FX rate must be positive");
  }
  return micros;
}

/**
 * Deterministic half-up integer conversion from native minor units (e.g. USD cents)
 * to INR paise using fxRateMicros (INR per 1 native unit * 1_000_000).
 * For INR, fxRateMicros = 1_000_000n -> exact identity.
 */
export function convertNativeToInrPaise(
  nativeMinor: bigint,
  fxRateMicros: bigint = FX_MICROS_SCALE
): bigint {
  if (fxRateMicros === FX_MICROS_SCALE) return nativeMinor;
  const negative = nativeMinor < 0n;
  const abs = negative ? -nativeMinor : nativeMinor;
  const converted = (abs * fxRateMicros + FX_MICROS_SCALE / 2n) / FX_MICROS_SCALE;
  return negative ? -converted : converted;
}

export function minorToDecimalString(minor: bigint): string {
  const negative = minor < 0n;
  const abs = negative ? -minor : minor;
  const major = abs / 100n;
  const rem = (abs % 100n).toString().padStart(2, "0");
  return `${negative ? "-" : ""}${major.toString()}.${rem}`;
}

export function paiseToNumber(paise: bigint): number {
  return Number(paise) / 100;
}

export function fxMicrosToNumber(micros: bigint): number {
  return Number(micros) / 1_000_000;
}

/**
 * Formats exact INR paise in Indian numbering format (e.g., ₹1,24,50,000 or ₹1.25Cr).
 */
export function formatINR(
  paise: bigint | number,
  options?: { showDecimals?: boolean; compact?: boolean; signed?: boolean }
): string {
  const valueBig = typeof paise === "bigint" ? paise : BigInt(Math.round(paise));
  const negative = valueBig < 0n;
  const absBig = negative ? -valueBig : valueBig;

  if (options?.compact) {
    const rupees = Number(absBig) / 100;
    const prefix = negative ? "-₹" : options.signed && valueBig > 0n ? "+₹" : "₹";
    if (rupees >= 1_00_00_000) return `${prefix}${(rupees / 1_00_00_000).toFixed(2)}Cr`;
    if (rupees >= 1_00_000) return `${prefix}${(rupees / 1_00_000).toFixed(2)}L`;
    if (rupees >= 1_000) return `${prefix}${(rupees / 1_000).toFixed(1)}k`;
  }

  const rupeesInt = absBig / 100n;
  const paiseRem = Number(absBig % 100n);
  const showDecimals = options?.showDecimals ?? paiseRem !== 0;

  const formattedInt = formatIndianInteger(rupeesInt.toString());
  const decimalSuffix = showDecimals ? `.${paiseRem.toString().padStart(2, "0")}` : "";
  const sign = negative ? "-" : options?.signed && valueBig > 0n ? "+" : "";
  return `${sign}₹${formattedInt}${decimalSuffix}`;
}

export function formatNativeCurrency(
  minor: bigint,
  currency: string = "INR",
  options?: { showDecimals?: boolean; signed?: boolean }
): string {
  if (currency === "INR") {
    return formatINR(minor, options);
  }
  const negative = minor < 0n;
  const abs = negative ? -minor : minor;
  const major = abs / 100n;
  const rem = Number(abs % 100n);
  const showDecimals = options?.showDecimals ?? rem !== 0;
  const formattedInt = major.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const decimalSuffix = showDecimals ? `.${rem.toString().padStart(2, "0")}` : "";
  const sign = negative ? "-" : options?.signed && minor > 0n ? "+" : "";
  const symbol = CURRENCY_SYMBOLS[currency] ?? `${currency} `;
  return `${sign}${symbol}${formattedInt}${decimalSuffix}`;
}

function formatIndianInteger(digits: string): string {
  if (digits.length <= 3) return digits;
  const lastThree = digits.slice(-3);
  const rest = digits.slice(0, -3);
  const groupedRest = rest.replace(/\B(?=(\d{2})+(?!\d))/g, ",");
  return `${groupedRest},${lastThree}`;
}

/**
 * Exact integer percentage to 1 decimal place (e.g., 42.3).
 */
export function percentOf(part: bigint, whole: bigint): number {
  if (whole === 0n) return 0;
  const scaled = (part * 1000n) / whole;
  return Number(scaled) / 10;
}

/**
 * Exact integer basis points (10000 = 100.00%).
 */
export function ratioToBps(part: bigint, whole: bigint): number {
  if (whole === 0n) return 0;
  return Number((part * BPS_SCALE) / whole);
}

/**
 * Signed percentage change in basis points from previous -> current.
 */
export function percentChangeBps(current: bigint, previous: bigint): number | null {
  if (previous === 0n) return null;
  const absPrev = previous < 0n ? -previous : previous;
  return Number(((current - previous) * BPS_SCALE) / absPrev);
}

export function bpsToPercentString(bps: number, signed = false): string {
  const pct = (bps / 100).toFixed(1);
  if (signed && bps > 0) return `+${pct}%`;
  return `${pct}%`;
}
