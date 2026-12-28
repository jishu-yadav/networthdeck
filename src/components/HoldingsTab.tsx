"use client";

import React, { useState } from "react";
import { Plus, Pencil, Trash2, Globe, Link2 } from "lucide-react";
import {
  localizeAssetClass,
  localizeLiquidityTier,
  useI18n,
} from "@/lib/i18n";
import { ASSET_CLASSES, LIABILITY_CLASSES } from "@/lib/taxonomy";
import { SUPPORTED_CURRENCIES, minorToDecimalString } from "@/lib/money";
import { formatLocalDate, formatReadableDate } from "@/lib/dates";
import type { HoldingDTO } from "./types";

interface HoldingsTabProps {
  holdings: HoldingDTO[];
  onRefresh: () => void;
}

export function HoldingsTab({ holdings, onRefresh }: HoldingsTabProps) {
  const { t, locale, meta } = useI18n();
  const [sideFilter, setSideFilter] = useState<"ALL" | "ASSET" | "LIABILITY">("ALL");
  const [showAdd, setShowAdd] = useState(false);
  const [updateTarget, setUpdateTarget] = useState<HoldingDTO | null>(null);
  const [newVal, setNewVal] = useState("");
  const [newCost, setNewCost] = useState("");
  const [newDate, setNewDate] = useState(formatLocalDate());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Add holding form state
  const [side, setSide] = useState<"ASSET" | "LIABILITY">("ASSET");
  const [assetClass, setAssetClass] = useState<string>("EQUITY_DOMESTIC");
  const [name, setName] = useState("");
  const [institution, setInstitution] = useState("");
  const [currency, setCurrency] = useState("INR");
  const [liquidityTier, setLiquidityTier] = useState("LIQUID");
  const [openingValue, setOpeningValue] = useState("");
  const [openingCostBasisInr, setOpeningCostBasisInr] = useState("");
  const [interestRatePercent, setInterestRatePercent] = useState("");
  const [monthlyEmiInr, setMonthlyEmiInr] = useState("");
  const [linkedAssetId, setLinkedAssetId] = useState("");
  const [includeInNetWorth, setIncludeInNetWorth] = useState(true);

  const assetHoldings = holdings.filter((h) => h.side === "ASSET");
  const filtered = holdings.filter((h) =>
    sideFilter === "ALL" ? true : h.side === sideFilter
  );

  const openUpdate = (h: HoldingDTO) => {
    setUpdateTarget(h);
    setNewVal(minorToDecimalString(BigInt(h.currentNativeAmountMinor)));
    setNewCost(
      h.currentCostBasisInrPaise
        ? minorToDecimalString(BigInt(h.currentCostBasisInrPaise))
        : ""
    );
    setNewDate(formatLocalDate());
    setError(null);
  };

  const submitSnapshot = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!updateTarget) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/v1/holdings/${updateTarget.id}/snapshots`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          valuationDate: newDate,
          nativeAmount: newVal,
          costBasisInr: newCost.trim() === "" ? null : newCost,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Update failed");
      setUpdateTarget(null);
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update");
    } finally {
      setBusy(false);
    }
  };

  const submitNewHolding = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/v1/holdings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          side,
          assetClass,
          name,
          institution,
          currency,
          liquidityTier,
          includeInNetWorth,
          openingValue: openingValue || "0",
          openingCostBasisInr: openingCostBasisInr || null,
          interestRatePercent: interestRatePercent ? Number(interestRatePercent) : null,
          monthlyEmiInr: monthlyEmiInr || null,
          linkedAssetId: linkedAssetId || null,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to add holding");
      setShowAdd(false);
      setName("");
      setInstitution("");
      setOpeningValue("");
      setOpeningCostBasisInr("");
      setInterestRatePercent("");
      setMonthlyEmiInr("");
      setLinkedAssetId("");
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create holding");
    } finally {
      setBusy(false);
    }
  };

  const deleteHolding = async (id: string) => {
    if (!window.confirm(t.holdings.deleteConfirm)) return;
    await fetch(`/api/v1/holdings/${id}`, { method: "DELETE" });
    onRefresh();
  };

  return (
    <div className="space-y-4">
      {/* Header & Single-line Filter Pills */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="no-scrollbar flex gap-1.5 overflow-x-auto">
          {(["ALL", "ASSET", "LIABILITY"] as const).map((f) => (
            <button
              key={f}
              type="button"
              onClick={() => setSideFilter(f)}
              className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
                sideFilter === f
                  ? "bg-slate-900 text-white dark:bg-emerald-600"
                  : "bg-white text-slate-600 border border-slate-200 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300"
              }`}
            >
              {f === "ALL"
                ? `${t.holdings.all} (${holdings.length})`
                : f === "ASSET"
                  ? `${t.holdings.assets} (${assetHoldings.length})`
                  : `${t.holdings.liabilities} (${holdings.length - assetHoldings.length})`}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={() => {
            setError(null);
            setShowAdd(true);
          }}
          className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white shadow-sm hover:bg-emerald-700"
        >
          <Plus className="h-4 w-4" />
          {t.holdings.addHolding}
        </button>
      </div>

      {/* Holdings Card List */}
      {filtered.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 p-8 text-center text-sm text-slate-500 dark:border-slate-700">
          {t.holdings.noHoldings}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {filtered.map((h) => (
            <div
              key={h.id}
              className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: h.color }}
                    />
                    <h4 className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                      {h.name}
                    </h4>
                    {!h.includeInNetWorth && (
                      <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-500 dark:bg-slate-800">
                        {t.holdings.excluded}
                      </span>
                    )}
                    {h.currency !== "INR" && (
                      <span className="inline-flex items-center gap-0.5 rounded-md bg-violet-100 px-1.5 py-0.5 text-[10px] font-semibold text-violet-700 dark:bg-violet-950/60 dark:text-violet-300">
                        <Globe className="h-2.5 w-2.5" />
                        {h.currency}
                      </span>
                    )}
                  </div>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    {localizeAssetClass(h.assetClass, locale)}
                    {h.institution ? ` · ${h.institution}` : ""}
                    {h.side === "ASSET"
                      ? ` · ${localizeLiquidityTier(h.liquidityTier, locale)}`
                      : ""}
                  </p>
                </div>

                <div className="shrink-0 text-right">
                  <p
                    className={`tabular-nums text-base font-bold ${
                      h.side === "LIABILITY"
                        ? "text-rose-600 dark:text-rose-400"
                        : "text-slate-900 dark:text-white"
                    }`}
                  >
                    {h.side === "LIABILITY" ? `-${h.currentValueFormatted}` : h.currentValueFormatted}
                  </p>
                  {h.currency !== "INR" && (
                    <p className="tabular-nums text-[11px] text-slate-500">
                      {h.currentNativeFormatted} @ ₹{h.currentFxRate.toFixed(2)}
                    </p>
                  )}
                  {h.unrealizedGainFormatted && (
                    <p
                      className={`tabular-nums text-[11px] font-medium ${
                        BigInt(h.unrealizedGainPaise ?? "0") >= 0n
                          ? "text-emerald-600 dark:text-emerald-400"
                          : "text-rose-600"
                      }`}
                    >
                      P&amp;L: {h.unrealizedGainFormatted}
                    </p>
                  )}
                </div>
              </div>

              {h.linkedAsset && (
                <div className="mt-2 flex items-center gap-1.5 rounded-lg bg-slate-50 px-2.5 py-1.5 text-[11px] text-slate-600 dark:bg-slate-800/60 dark:text-slate-300">
                  <Link2 className="h-3 w-3 text-indigo-500" />
                  Linked to {h.linkedAsset.name}
                </div>
              )}

              <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-2.5 text-[11px] text-slate-500 dark:border-slate-800">
                <span>
                  {h.currentValuationDate
                    ? `${t.holdings.lastUpdated} ${formatReadableDate(h.currentValuationDate, meta.intlLocale)}`
                    : "No snapshot yet"}
                  {h.interestRateBps ? ` · ${(h.interestRateBps / 100).toFixed(2)}% APR` : ""}
                </span>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => openUpdate(h)}
                    className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-1 font-semibold text-slate-700 hover:bg-emerald-50 hover:text-emerald-700 dark:bg-slate-800 dark:text-slate-200"
                  >
                    <Pencil className="h-3 w-3" />
                    {t.holdings.updateValue}
                  </button>
                  <button
                    type="button"
                    onClick={() => deleteHolding(h.id)}
                    aria-label="Delete holding"
                    className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Quick Update Valuation Modal */}
      {updateTarget && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/60 sm:items-center sm:p-4">
          <form
            onSubmit={submitSnapshot}
            className="w-full max-w-md rounded-t-2xl bg-white p-5 shadow-2xl dark:bg-slate-900 sm:rounded-2xl"
          >
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              {t.holdings.updateValue}: {updateTarget.name}
            </h3>
            {error && (
              <p className="mt-2 rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700">
                {error}
              </p>
            )}
            <div className="mt-4 space-y-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
                  New Balance ({updateTarget.currency})
                </label>
                <input
                  type="number"
                  step="0.01"
                  required
                  value={newVal}
                  onChange={(e) => setNewVal(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 tabular-nums dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              {updateTarget.side === "ASSET" && (
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
                    {t.holdings.costBasis} (INR, optional)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    value={newCost}
                    onChange={(e) => setNewCost(e.target.value)}
                    placeholder="Optional invested amount"
                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 tabular-nums dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
              )}
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
                  Valuation Date
                </label>
                <input
                  type="date"
                  required
                  value={newDate}
                  onChange={(e) => setNewDate(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setUpdateTarget(null)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-medium dark:border-slate-700"
              >
                {t.holdings.cancel}
              </button>
              <button
                type="submit"
                disabled={busy}
                className="rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white disabled:opacity-50"
              >
                {t.holdings.save}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Add Holding Modal */}
      {showAdd && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/60 sm:items-center sm:p-4">
          <form
            onSubmit={submitNewHolding}
            className="max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-t-2xl bg-white p-5 shadow-2xl dark:bg-slate-900 sm:rounded-2xl"
          >
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              {t.holdings.addHolding}
            </h3>
            {error && (
              <p className="mt-2 rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700">
                {error}
              </p>
            )}

            <div className="mt-4 grid grid-cols-2 gap-2">
              {(["ASSET", "LIABILITY"] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => {
                    setSide(s);
                    setAssetClass(s === "ASSET" ? "EQUITY_DOMESTIC" : "HOME_LOAN");
                  }}
                  className={`rounded-xl py-2 text-xs font-semibold transition ${
                    side === s
                      ? s === "ASSET"
                        ? "bg-emerald-600 text-white"
                        : "bg-rose-600 text-white"
                      : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300"
                  }`}
                >
                  {s === "ASSET" ? t.holdings.assets : t.holdings.liabilities}
                </button>
              ))}
            </div>

            <div className="mt-3 space-y-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
                  Name
                </label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={side === "ASSET" ? "e.g. Parag Parikh Flexi Cap" : "e.g. SBI Home Loan"}
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 dark:border-slate-700 dark:bg-slate-800"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
                    Class
                  </label>
                  <select
                    value={assetClass}
                    onChange={(e) => setAssetClass(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2.5 dark:border-slate-700 dark:bg-slate-800"
                  >
                    {(side === "ASSET" ? ASSET_CLASSES : LIABILITY_CLASSES).map((c) => (
                      <option key={c} value={c}>
                        {localizeAssetClass(c, locale)}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
                    Currency
                  </label>
                  <select
                    value={currency}
                    onChange={(e) => setCurrency(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2.5 dark:border-slate-700 dark:bg-slate-800"
                  >
                    {SUPPORTED_CURRENCIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
                    Institution / Broker
                  </label>
                  <input
                    type="text"
                    value={institution}
                    onChange={(e) => setInstitution(e.target.value)}
                    placeholder="Zerodha, HDFC, EPFO..."
                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
                    Current Value ({currency})
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    required
                    value={openingValue}
                    onChange={(e) => setOpeningValue(e.target.value)}
                    placeholder="0"
                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 tabular-nums dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
              </div>

              {side === "ASSET" ? (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
                      Liquidity
                    </label>
                    <select
                      value={liquidityTier}
                      onChange={(e) => setLiquidityTier(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 px-3 py-2.5 dark:border-slate-700 dark:bg-slate-800"
                    >
                      <option value="LIQUID">Liquid</option>
                      <option value="SEMI_LIQUID">Semi-Liquid</option>
                      <option value="ILLIQUID">Illiquid</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
                      Cost Basis (INR, optional)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      value={openingCostBasisInr}
                      onChange={(e) => setOpeningCostBasisInr(e.target.value)}
                      placeholder="Invested amount"
                      className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 tabular-nums dark:border-slate-700 dark:bg-slate-800"
                    />
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
                      Interest Rate (% p.a.)
                    </label>
                    <input
                      type="number"
                      step="0.05"
                      value={interestRatePercent}
                      onChange={(e) => setInterestRatePercent(e.target.value)}
                      placeholder="8.65"
                      className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 tabular-nums dark:border-slate-700 dark:bg-slate-800"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
                      Monthly EMI (INR)
                    </label>
                    <input
                      type="number"
                      step="1"
                      value={monthlyEmiInr}
                      onChange={(e) => setMonthlyEmiInr(e.target.value)}
                      placeholder="46800"
                      className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 tabular-nums dark:border-slate-700 dark:bg-slate-800"
                    />
                  </div>
                  <div className="col-span-2">
                    <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
                      Linked Asset (optional — e.g. Property for Home Loan)
                    </label>
                    <select
                      value={linkedAssetId}
                      onChange={(e) => setLinkedAssetId(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 px-3 py-2.5 dark:border-slate-700 dark:bg-slate-800"
                    >
                      <option value="">None</option>
                      {assetHoldings.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.name} ({a.currentValueFormatted})
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              )}

              <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={includeInNetWorth}
                  onChange={(e) => setIncludeInNetWorth(e.target.checked)}
                  className="h-4 w-4 rounded accent-emerald-600"
                />
                {t.holdings.includeInNetWorth}
              </label>
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowAdd(false)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-medium dark:border-slate-700"
              >
                {t.holdings.cancel}
              </button>
              <button
                type="submit"
                disabled={busy}
                className="rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white disabled:opacity-50"
              >
                {t.holdings.save}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
