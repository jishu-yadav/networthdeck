"use client";

import React, { useState } from "react";
import {
  Area,
  AreaChart,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  AlertTriangle,
  ArrowUpRight,
  Building2,
  CheckCircle2,
  Droplets,
  Landmark,
  RefreshCw,
  Shield,
  SlidersHorizontal,
  TrendingUp,
} from "lucide-react";
import {
  formatTemplate,
  localizeAssetClass,
  useI18n,
} from "@/lib/i18n";
import { formatShortMonth } from "@/lib/dates";
import { bpsToPercentString, formatINR, paiseToNumber } from "@/lib/money";
import type { DashboardPayload } from "./types";

interface OverviewTabProps {
  data: DashboardPayload;
  historyMonths: number;
  onChangeHistoryMonths: (months: number) => void;
  onNavigateTab: (tab: "holdings" | "checkin" | "goals" | "ai") => void;
  onRefresh: () => void;
}

export function OverviewTab({
  data,
  historyMonths,
  onChangeHistoryMonths,
  onNavigateTab,
  onRefresh,
}: OverviewTabProps) {
  const { t, locale, meta } = useI18n();
  const { summary, history, allocation } = data;
  const k = summary.kpis;

  const [editingTargets, setEditingTargets] = useState(false);
  const [draftTargets, setDraftTargets] = useState<Record<string, string>>({});
  const [savingTargets, setSavingTargets] = useState(false);
  const [targetError, setTargetError] = useState<string | null>(null);

  const openTargetEditor = () => {
    const init: Record<string, string> = {};
    for (const r of allocation.rows) {
      init[r.assetClass] = String(r.targetPercent);
    }
    setDraftTargets(init);
    setTargetError(null);
    setEditingTargets(true);
  };

  const draftSum = Object.values(draftTargets).reduce(
    (acc, v) => acc + (Number(v) || 0),
    0
  );

  const saveTargets = async () => {
    setSavingTargets(true);
    setTargetError(null);
    try {
      const targets = Object.entries(draftTargets).map(([assetClass, val]) => ({
        assetClass,
        targetPercent: Number(val) || 0,
      }));
      const res = await fetch("/api/v1/allocation", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ targets }),
      });
      const out = await res.json();
      if (!res.ok) throw new Error(out.error || "Failed to save targets");
      setEditingTargets(false);
      onRefresh();
    } catch (err) {
      setTargetError(err instanceof Error ? err.message : "Failed to save");
    } finally {
      setSavingTargets(false);
    }
  };

  const chartData = history.series.map((pt) => ({
    label: formatShortMonth(pt.date, meta.intlLocale),
    date: pt.date,
    netWorth: paiseToNumber(BigInt(pt.netWorthPaise)),
    liquidNetWorth: paiseToNumber(BigInt(pt.liquidNetWorthPaise)),
    assets: paiseToNumber(BigInt(pt.totalAssetsPaise)),
    formatted: pt.netWorthFormatted,
  }));

  const totalAssetsBig = BigInt(k.totalAssetsPaise);
  const liquidPct =
    totalAssetsBig > 0n
      ? Number((BigInt(k.liquidAssetsPaise) * 1000n) / totalAssetsBig) / 10
      : 0;
  const semiPct =
    totalAssetsBig > 0n
      ? Number((BigInt(k.semiLiquidAssetsPaise) * 1000n) / totalAssetsBig) / 10
      : 0;
  const illiquidPct = Math.max(0, Number((100 - liquidPct - semiPct).toFixed(1)));

  const momPositive = (history.deltas.momBps ?? 0) >= 0;

  return (
    <div className="space-y-4">
      {/* Executive Net Worth Hero Card */}
      <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-slate-900 via-slate-900 to-emerald-950 p-5 text-white shadow-lg">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-xs font-medium uppercase tracking-wider text-emerald-300/90">
              {t.dashboard.netWorth}
            </p>
            <div className="mt-1 flex items-baseline gap-3">
              <h2 className="tabular-nums text-3xl font-bold tracking-tight sm:text-4xl">
                {k.netWorthFormatted}
              </h2>
              <span
                className={`inline-flex items-center gap-0.5 rounded-full px-2.5 py-0.5 text-xs font-semibold tabular-nums ${
                  momPositive
                    ? "bg-emerald-500/20 text-emerald-300"
                    : "bg-rose-500/20 text-rose-300"
                }`}
              >
                <TrendingUp className="h-3 w-3" />
                {history.deltas.momFormatted}
                {history.deltas.momBps !== null
                  ? ` (${bpsToPercentString(history.deltas.momBps, true)})`
                  : ""}
              </span>
            </div>
            <p className="mt-1 text-xs text-slate-400">
              {historyMonths}M Change:{" "}
              <span className="font-medium text-emerald-300 tabular-nums">
                {history.deltas.periodFormatted}
                {history.deltas.periodBps !== null
                  ? ` (${bpsToPercentString(history.deltas.periodBps, true)})`
                  : ""}
              </span>
            </p>
          </div>

          <button
            type="button"
            onClick={() => onNavigateTab("checkin")}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-slate-950 shadow-sm transition hover:bg-emerald-400"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            {t.dashboard.monthlyCheckinCta}
          </button>
        </div>

        {/* Assets / Liabilities / Liquid Net Worth Strip */}
        <div className="mt-5 grid grid-cols-3 gap-2.5 border-t border-white/10 pt-4">
          <div>
            <p className="text-[11px] text-slate-400">{t.dashboard.totalAssets}</p>
            <p className="mt-0.5 tabular-nums text-sm font-semibold text-white sm:text-base">
              {k.totalAssetsCompact}
            </p>
          </div>
          <div>
            <p className="text-[11px] text-slate-400">{t.dashboard.totalLiabilities}</p>
            <p className="mt-0.5 tabular-nums text-sm font-semibold text-rose-300 sm:text-base">
              {k.totalLiabilitiesCompact}
            </p>
          </div>
          <div>
            <p className="text-[11px] text-slate-400">{t.dashboard.liquidNetWorth}</p>
            <p className="mt-0.5 tabular-nums text-sm font-semibold text-emerald-300 sm:text-base">
              {k.liquidNetWorthCompact}
            </p>
          </div>
        </div>
      </div>

      {/* Brand-New User Quick-Start Onboarding Banner (when 0 holdings) */}
      {k.activeHoldingsCount === 0 && (
        <div className="rounded-2xl border border-emerald-200 bg-gradient-to-br from-emerald-50/90 via-white to-indigo-50/50 p-5 dark:border-emerald-900/50 dark:from-emerald-950/30 dark:via-slate-900 dark:to-indigo-950/20">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
            Welcome to NetWorthDeck! Build your balance sheet in 30 seconds
          </h3>
          <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
            Add your Indian bank savings (HDFC, ICICI, SBI, Axis, Kotak), monthly SIPs (Nifty 50, Mutual Funds, EPF/PPF), Gold &amp; Diamond jewellery purchases, or tell <strong>Ask AI</strong> (e.g. <em>&ldquo;Add HDFC Savings ₹20k&rdquo;</em> or <em>&ldquo;Bought ₹50k Gold Jewellery&rdquo;</em>).
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => onNavigateTab("holdings")}
              className="rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs hover:bg-emerald-700"
            >
              + Add Banks, SIPs, Gold &amp; Diamonds
            </button>
            <button
              type="button"
              onClick={() => onNavigateTab("ai")}
              className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            >
              Or Tell Ask AI to Add Them
            </button>
          </div>
        </div>
      )}

      {/* Stale Holdings Alert */}
      {k.staleHoldingsCount > 0 && (
        <button
          type="button"
          onClick={() => onNavigateTab("checkin")}
          className="flex w-full items-center justify-between rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-left text-xs text-amber-900 transition hover:bg-amber-100/70 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200"
        >
          <span className="flex items-center gap-2 font-medium">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
            {formatTemplate(t.dashboard.staleWarning, { count: k.staleHoldingsCount })}
          </span>
          <ArrowUpRight className="h-4 w-4 shrink-0" />
        </button>
      )}

      {/* 4 Health KPI Cards */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-2xl border border-slate-200/80 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
            <Shield className="h-3.5 w-3.5 text-indigo-500" />
            {t.dashboard.debtToAsset}
          </div>
          <p className="mt-1.5 tabular-nums text-xl font-bold text-slate-900 dark:text-white">
            {k.debtToAssetPercent}%
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
            {t.dashboard.weightedApr}: {k.weightedAvgLoanAprPercent}%
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
            <Droplets className="h-3.5 w-3.5 text-sky-500" />
            {t.dashboard.emergencyRunway}
          </div>
          <p className="mt-1.5 tabular-nums text-xl font-bold text-slate-900 dark:text-white">
            {k.emergencyRunwayMonths !== null
              ? `${k.emergencyRunwayMonths} ${t.dashboard.months}`
              : "—"}
          </p>
          <p className="mt-0.5 truncate text-[11px] text-slate-500 dark:text-slate-400">
            {k.cashReserveFormatted}
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
            <Landmark className="h-3.5 w-3.5 text-rose-500" />
            {t.dashboard.monthlyEmi}
          </div>
          <p className="mt-1.5 tabular-nums text-xl font-bold text-slate-900 dark:text-white">
            {k.totalMonthlyEmiFormatted}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
            {k.activeHoldingsCount} active holdings
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
            <TrendingUp className="h-3.5 w-3.5 text-emerald-500" />
            {t.dashboard.unrealizedGain}
          </div>
          <p className="mt-1.5 tabular-nums text-xl font-bold text-emerald-600 dark:text-emerald-400">
            {k.unrealizedGainFormatted ?? "—"}
          </p>
          <p className="mt-0.5 truncate text-[11px] text-slate-500 dark:text-slate-400">
            {BigInt(k.excludedAssetsPaise) > 0n
              ? `${t.dashboard.excludedHoldings}: ${k.excludedAssetsFormatted}`
              : `${k.liquidSharePercent}% liquid`}
          </p>
        </div>
      </div>

      {/* Main Charts Grid */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Trajectory Area Chart */}
        <div className="rounded-2xl border border-slate-200/80 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 lg:col-span-7">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              {t.dashboard.netWorthTrend}
            </h3>
            <div className="flex gap-1 rounded-lg bg-slate-100 p-0.5 dark:bg-slate-800">
              {[6, 12, 24].map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => onChangeHistoryMonths(m)}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${
                    historyMonths === m
                      ? "bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-white"
                      : "text-slate-500 hover:text-slate-800 dark:text-slate-400"
                  }`}
                >
                  {m}M
                </button>
              ))}
            </div>
          </div>

          <div className="h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={chartData} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
                <defs>
                  <linearGradient id="nwGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#10b981" stopOpacity={0.35} />
                    <stop offset="95%" stopColor="#10b981" stopOpacity={0.02} />
                  </linearGradient>
                  <linearGradient id="liqGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#6366f1" stopOpacity={0.22} />
                    <stop offset="95%" stopColor="#6366f1" stopOpacity={0.01} />
                  </linearGradient>
                </defs>
                <XAxis
                  dataKey="label"
                  tick={{ fontSize: 11, fill: "#64748b" }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  tick={{ fontSize: 11, fill: "#64748b" }}
                  axisLine={false}
                  tickLine={false}
                  tickFormatter={(v) =>
                    formatINR(BigInt(Math.round(Number(v) * 100)), { compact: true })
                  }
                />
                <Tooltip
                  formatter={(value: unknown, name: string) => [
                    formatINR(BigInt(Math.round(Number(value) * 100))),
                    name === "netWorth" ? t.dashboard.netWorth : t.dashboard.liquidNetWorth,
                  ]}
                  contentStyle={{
                    borderRadius: "12px",
                    border: "1px solid #e2e8f0",
                    fontSize: "12px",
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="netWorth"
                  stroke="#10b981"
                  strokeWidth={2.5}
                  fill="url(#nwGrad)"
                />
                <Area
                  type="monotone"
                  dataKey="liquidNetWorth"
                  stroke="#6366f1"
                  strokeWidth={1.75}
                  strokeDasharray="4 4"
                  fill="url(#liqGrad)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Asset Allocation Donut */}
        <div className="rounded-2xl border border-slate-200/80 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 lg:col-span-5">
          <div className="mb-2 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              {t.dashboard.assetAllocation}
            </h3>
            <button
              type="button"
              onClick={openTargetEditor}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-600 transition hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <SlidersHorizontal className="h-3 w-3" />
              Targets
            </button>
          </div>

          <div className="flex flex-col items-center gap-3 sm:flex-row">
            <div className="h-44 w-44 shrink-0">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={summary.assetBreakdown.map((b) => ({
                      name: localizeAssetClass(b.assetClass, locale),
                      value: paiseToNumber(BigInt(b.amountPaise)),
                      color: b.color,
                    }))}
                    dataKey="value"
                    nameKey="name"
                    innerRadius={48}
                    outerRadius={74}
                    paddingAngle={2}
                  >
                    {summary.assetBreakdown.map((entry) => (
                      <Cell key={entry.assetClass} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip
                    formatter={(v: unknown) =>
                      formatINR(BigInt(Math.round(Number(v) * 100)))
                    }
                  />
                </PieChart>
              </ResponsiveContainer>
            </div>

            <div className="w-full space-y-1.5">
              {summary.assetBreakdown.slice(0, 6).map((b) => (
                <div
                  key={b.assetClass}
                  className="flex items-center justify-between gap-2 text-xs"
                >
                  <span className="flex items-center gap-1.5 truncate text-slate-700 dark:text-slate-300">
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: b.color }}
                    />
                    <span className="truncate">
                      {localizeAssetClass(b.assetClass, locale)}
                    </span>
                  </span>
                  <span className="shrink-0 tabular-nums font-medium text-slate-900 dark:text-white">
                    {b.percent}%
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Liquidity Split + Linked Property Equity */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Liquidity Tier Split */}
        <div className="rounded-2xl border border-slate-200/80 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
            {t.dashboard.liquidityMix}
          </h3>
          <div className="mt-3 flex h-3 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
            <div style={{ width: `${liquidPct}%` }} className="bg-emerald-500" />
            <div style={{ width: `${semiPct}%` }} className="bg-amber-400" />
            <div style={{ width: `${illiquidPct}%` }} className="bg-slate-400 dark:bg-slate-600" />
          </div>
          <div className="mt-3 grid grid-cols-3 gap-2 text-xs">
            <div>
              <p className="flex items-center gap-1 text-slate-500 dark:text-slate-400">
                <span className="h-2 w-2 rounded-full bg-emerald-500" />
                {t.dashboard.liquid} ({liquidPct}%)
              </p>
              <p className="mt-0.5 tabular-nums font-semibold text-slate-900 dark:text-white">
                {k.liquidAssetsFormatted}
              </p>
            </div>
            <div>
              <p className="flex items-center gap-1 text-slate-500 dark:text-slate-400">
                <span className="h-2 w-2 rounded-full bg-amber-400" />
                {t.dashboard.semiLiquid} ({semiPct}%)
              </p>
              <p className="mt-0.5 tabular-nums font-semibold text-slate-900 dark:text-white">
                {k.semiLiquidAssetsFormatted}
              </p>
            </div>
            <div>
              <p className="flex items-center gap-1 text-slate-500 dark:text-slate-400">
                <span className="h-2 w-2 rounded-full bg-slate-400" />
                {t.dashboard.illiquid} ({illiquidPct}%)
              </p>
              <p className="mt-0.5 tabular-nums font-semibold text-slate-900 dark:text-white">
                {k.illiquidAssetsFormatted}
              </p>
            </div>
          </div>
        </div>

        {/* Linked Property / Leveraged Equity */}
        <div className="rounded-2xl border border-slate-200/80 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center gap-2">
            <Building2 className="h-4 w-4 text-pink-500" />
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              {t.dashboard.linkedPropertyEquity}
            </h3>
          </div>
          {summary.linkedEquityPairs.length === 0 ? (
            <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
              Link a Home Loan to a Real Estate asset to see gross property value, remaining debt, and true net equity with zero double counting.
            </p>
          ) : (
            <div className="mt-3 space-y-2.5">
              {summary.linkedEquityPairs.map((pair) => (
                <div
                  key={pair.liabilityId}
                  className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800/60"
                >
                  <div className="flex items-center justify-between text-xs font-semibold text-slate-900 dark:text-white">
                    <span>{pair.assetName}</span>
                    <span className="tabular-nums text-emerald-600 dark:text-emerald-400">
                      Equity: {pair.netEquityFormatted}
                    </span>
                  </div>
                  <div className="mt-1 flex flex-wrap justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                    <span>Gross: {pair.grossAssetFormatted}</span>
                    <span>
                      {pair.liabilityName}: -{pair.debtRemainingFormatted} (LTV {pair.ltvPercent}%)
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Allocation Drift & Rebalance Table */}
      <div className="rounded-2xl border border-slate-200/80 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-3 flex items-center justify-between">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              {t.dashboard.rebalanceStatus}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Max drift: {allocation.maxDriftPercent}%
            </p>
          </div>
          <span
            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium ${
              allocation.needsRebalance
                ? "bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300"
                : "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300"
            }`}
          >
            <CheckCircle2 className="h-3.5 w-3.5" />
            {allocation.needsRebalance ? "Rebalance Suggested" : t.dashboard.onTarget}
          </span>
        </div>

        <div className="divide-y divide-slate-100 dark:divide-slate-800">
          {allocation.rows
            .filter((r) => r.actualPercent > 0 || r.targetPercent > 0)
            .map((r) => (
              <div
                key={r.assetClass}
                className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs"
              >
                <div className="flex items-center gap-2 min-w-[140px]">
                  <span
                    className="h-2.5 w-2.5 shrink-0 rounded-full"
                    style={{ backgroundColor: r.color }}
                  />
                  <span className="font-medium text-slate-800 dark:text-slate-200">
                    {localizeAssetClass(r.assetClass, locale)}
                  </span>
                </div>
                <div className="flex items-center gap-3 tabular-nums">
                  <span className="text-slate-500 dark:text-slate-400">
                    {r.actualPercent}% / {r.targetPercent}%
                  </span>
                  <span
                    className={`rounded-md px-2 py-0.5 font-medium ${
                      r.status === "OVERWEIGHT"
                        ? "bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300"
                        : r.status === "UNDERWEIGHT"
                          ? "bg-sky-100 text-sky-800 dark:bg-sky-950/50 dark:text-sky-300"
                          : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400"
                    }`}
                  >
                    {r.driftFormatted}
                  </span>
                  <span className="hidden text-slate-600 dark:text-slate-300 sm:inline">
                    {r.rebalanceAction}
                  </span>
                </div>
              </div>
            ))}
        </div>
      </div>

      {/* Edit Allocation Targets Modal */}
      {editingTargets && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/60 p-0 sm:items-center sm:p-4">
          <div className="w-full max-w-md rounded-t-2xl bg-white p-5 shadow-2xl dark:bg-slate-900 sm:rounded-2xl">
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              Target Asset Allocation (Must Sum to 100%)
            </h3>
            {targetError && (
              <p className="mt-2 rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:bg-rose-950/40 dark:text-rose-300">
                {targetError}
              </p>
            )}
            <div className="mt-3 max-h-80 space-y-2.5 overflow-y-auto pr-1">
              {allocation.rows.map((r) => (
                <div key={r.assetClass} className="flex items-center justify-between gap-3">
                  <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    {localizeAssetClass(r.assetClass, locale)}
                  </label>
                  <div className="flex items-center gap-1">
                    <input
                      type="number"
                      step="0.5"
                      min="0"
                      max="100"
                      value={draftTargets[r.assetClass] ?? "0"}
                      onChange={(e) =>
                        setDraftTargets((prev) => ({
                          ...prev,
                          [r.assetClass]: e.target.value,
                        }))
                      }
                      className="w-20 rounded-lg border border-slate-200 px-2.5 py-1.5 text-right tabular-nums dark:border-slate-700 dark:bg-slate-800"
                    />
                    <span className="text-xs text-slate-500">%</span>
                  </div>
                </div>
              ))}
            </div>
            <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3 dark:border-slate-800">
              <span
                className={`text-xs font-semibold tabular-nums ${
                  Math.abs(draftSum - 100) < 0.01 ? "text-emerald-600" : "text-rose-600"
                }`}
              >
                Total: {draftSum.toFixed(1)}%
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setEditingTargets(false)}
                  className="rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-medium dark:border-slate-700"
                >
                  {t.holdings.cancel}
                </button>
                <button
                  type="button"
                  disabled={savingTargets || Math.abs(draftSum - 100) > 0.01}
                  onClick={saveTargets}
                  className="rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white disabled:opacity-50"
                >
                  {t.holdings.save}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
