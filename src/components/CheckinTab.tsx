"use client";

import React, { useMemo, useState } from "react";
import { CheckCircle2, FileSpreadsheet, Upload, Sparkles, Repeat } from "lucide-react";
import { localizeAssetClass, useI18n } from "@/lib/i18n";
import { formatLocalDate } from "@/lib/dates";
import {
  convertNativeToInrPaise,
  formatINR,
  minorToDecimalString,
  parseAmountToMinor,
} from "@/lib/money";
import type { HoldingDTO } from "./types";

interface CheckinTabProps {
  holdings: HoldingDTO[];
  currentNetWorthPaise: string;
  onRefresh: () => void;
}

interface CsvPreviewResult {
  brokerFormat: string;
  duplicateFileWarning: string | null;
  rowCount: number;
  updateCount: number;
  createCount: number;
  totalImportedFormatted: string;
  errors: string[];
  rows: Array<{
    rowIndex: number;
    name: string;
    institution: string;
    assetClass: string;
    valueFormatted: string;
    costBasisFormatted: string | null;
    previousValueFormatted: string | null;
    action: string;
  }>;
}

export function CheckinTab({
  holdings,
  currentNetWorthPaise,
  onRefresh,
}: CheckinTabProps) {
  const { t, locale } = useI18n();
  const [checkinDate, setCheckinDate] = useState(formatLocalDate());
  const [label, setLabel] = useState(
    `${new Date().toLocaleString("en-IN", { month: "short", year: "numeric" })} Check-In`
  );
  const [values, setValues] = useState<Record<string, string>>(() => {
    const map: Record<string, string> = {};
    for (const h of holdings) {
      map[h.id] = minorToDecimalString(BigInt(h.currentNativeAmountMinor));
    }
    return map;
  });
  const [saving, setSaving] = useState(false);
  const [applyingSips, setApplyingSips] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const sipHoldings = holdings.filter(
    (h) => h.side === "ASSET" && h.monthlyContributionPaise && BigInt(h.monthlyContributionPaise) > 0n
  );
  const totalMonthlySipPaise = sipHoldings.reduce(
    (acc, h) => acc + BigInt(h.monthlyContributionPaise ?? "0"),
    0n
  );

  const applyMonthlySips = async () => {
    setApplyingSips(true);
    setError(null);
    setToast(null);
    try {
      const res = await fetch("/api/v1/checkin/apply-sips", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ checkinDate }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to apply SIPs");
      setToast(
        `Applied monthly savings & SIPs across ${data.session.holdingsUpdatedCount} holdings → Net Worth ${data.session.netWorthFormatted}`
      );
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to apply monthly SIPs");
    } finally {
      setApplyingSips(false);
    }
  };

  // CSV Importer state
  const [csvText, setCsvText] = useState("");
  const [csvFileName, setCsvFileName] = useState("holdings.csv");
  const [aggregateByBroker, setAggregateByBroker] = useState(false);
  const [csvPreview, setCsvPreview] = useState<CsvPreviewResult | null>(null);
  const [csvBusy, setCsvBusy] = useState(false);

  const projectedNetWorth = useMemo(() => {
    let assets = 0n;
    let liabilities = 0n;
    for (const h of holdings) {
      if (!h.includeInNetWorth) continue;
      const raw = values[h.id];
      let inrPaise = BigInt(h.currentValueInrPaise);
      if (raw !== undefined && raw.trim() !== "") {
        try {
          const nativeMinor = parseAmountToMinor(raw);
          inrPaise = convertNativeToInrPaise(
            nativeMinor,
            BigInt(h.currentFxRateMicros)
          );
        } catch {
          // keep current
        }
      }
      if (h.side === "ASSET") assets += inrPaise;
      else liabilities += inrPaise;
    }
    return assets - liabilities;
  }, [holdings, values]);

  const deltaPaise = projectedNetWorth - BigInt(currentNetWorthPaise);

  const submitCheckin = async () => {
    setSaving(true);
    setError(null);
    setToast(null);
    try {
      const items = holdings
        .filter((h) => values[h.id] !== undefined && values[h.id].trim() !== "")
        .map((h) => ({
          holdingId: h.id,
          nativeAmount: values[h.id],
        }));
      const res = await fetch("/api/v1/checkin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ checkinDate, label, items }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Check-in failed");
      setToast(
        `Saved! Updated ${data.session.holdingsUpdatedCount} holdings → Net Worth ${data.session.netWorthFormatted}`
      );
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save check-in");
    } finally {
      setSaving(false);
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setCsvFileName(file.name);
    const content = await file.text();
    setCsvText(content);
    setCsvPreview(null);
  };

  const runCsvAction = async (mode: "preview" | "commit") => {
    setCsvBusy(true);
    setError(null);
    setToast(null);
    try {
      const res = await fetch("/api/v1/imports/csv", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode,
          csvText,
          fileName: csvFileName,
          valuationDate: checkinDate,
          aggregateByBroker,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "CSV import failed");
      if (mode === "preview") {
        setCsvPreview(data);
      } else {
        setCsvPreview(null);
        setCsvText("");
        setToast(
          `Imported ${data.committedCount} holdings (${data.brokerFormat}) totaling ${data.totalImportedFormatted}.`
        );
        onRefresh();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "CSV error");
    } finally {
      setCsvBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      {toast && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-800 dark:border-emerald-900/50 dark:bg-emerald-950/40 dark:text-emerald-300">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          {toast}
        </div>
      )}
      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-700 dark:border-rose-900/50 dark:bg-rose-950/40 dark:text-rose-300">
          {error}
        </div>
      )}

      {/* 1-Click Apply Monthly Savings & SIPs Card */}
      {sipHoldings.length > 0 && (
        <div className="rounded-2xl border border-emerald-200 bg-gradient-to-r from-emerald-50 to-teal-50/60 p-4 dark:border-emerald-900/60 dark:from-emerald-950/30 dark:to-slate-900">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="flex items-center gap-1.5 text-sm font-bold text-emerald-900 dark:text-emerald-200">
                <Repeat className="h-4 w-4 text-emerald-600" />
                1-Click Monthly Savings &amp; SIPs (+{formatINR(totalMonthlySipPaise)}/mo)
              </p>
              <p className="mt-0.5 text-xs text-emerald-800/80 dark:text-emerald-300/80">
                Automatically adds your configured monthly contributions to {sipHoldings.length} holdings (and updates Cost Basis):{" "}
                {sipHoldings.map((s) => `${s.name} (+${s.monthlyContributionFormatted})`).join(" · ")}
              </p>
            </div>
            <button
              type="button"
              disabled={applyingSips}
              onClick={applyMonthlySips}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-semibold text-white shadow-sm hover:bg-emerald-700 disabled:opacity-50"
            >
              <Sparkles className="h-3.5 w-3.5" />
              {applyingSips ? "Applying..." : `Apply This Month's Savings (+${formatINR(totalMonthlySipPaise)})`}
            </button>
          </div>
        </div>
      )}

      {/* 60-Second Monthly Check-In Wizard */}
      <div className="rounded-2xl border border-slate-200/80 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              {t.checkin.title}
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              {t.checkin.subtitle}
            </p>
          </div>

          <div className="rounded-xl bg-slate-900 px-3.5 py-2 text-right text-white dark:bg-emerald-950">
            <p className="text-[10px] uppercase tracking-wider text-slate-400">
              {t.checkin.projectedNetWorth}
            </p>
            <p className="tabular-nums text-base font-bold">
              {formatINR(projectedNetWorth)}
            </p>
            <p
              className={`tabular-nums text-[11px] ${
                deltaPaise >= 0n ? "text-emerald-400" : "text-rose-400"
              }`}
            >
              {formatINR(deltaPaise, { signed: true })}
            </p>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
              {t.checkin.checkinDate}
            </label>
            <input
              type="date"
              value={checkinDate}
              onChange={(e) => setCheckinDate(e.target.value)}
              className="w-full rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
              {t.checkin.label}
            </label>
            <input
              type="text"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              className="w-full rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
            />
          </div>
        </div>

        <div className="mt-4 divide-y divide-slate-100 dark:divide-slate-800">
          {holdings.map((h) => (
            <div
              key={h.id}
              className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="min-w-0">
                <p className="truncate text-sm font-medium text-slate-900 dark:text-white">
                  {h.name}{" "}
                  {h.side === "LIABILITY" && (
                    <span className="text-[11px] font-semibold text-rose-500">(Debt)</span>
                  )}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {localizeAssetClass(h.assetClass, locale)} · {t.checkin.currentValue}:{" "}
                  <span className="tabular-nums font-medium">{h.currentNativeFormatted}</span>
                </p>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold text-slate-500">{h.currency}</span>
                <input
                  type="number"
                  step="0.01"
                  value={values[h.id] ?? ""}
                  onChange={(e) =>
                    setValues((prev) => ({ ...prev, [h.id]: e.target.value }))
                  }
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-right tabular-nums dark:border-slate-700 dark:bg-slate-800 sm:w-40"
                />
              </div>
            </div>
          ))}
        </div>

        <div className="mt-4 flex justify-end">
          <button
            type="button"
            disabled={saving || holdings.length === 0}
            onClick={submitCheckin}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-5 py-3 text-sm font-semibold text-white shadow-sm hover:bg-emerald-700 disabled:opacity-50 sm:w-auto"
          >
            <Sparkles className="h-4 w-4" />
            {saving ? "..." : t.checkin.commitCheckin}
          </button>
        </div>
      </div>

      {/* Broker / Portfolio CSV Importer */}
      <div className="rounded-2xl border border-slate-200/80 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 sm:p-5">
        <div className="flex items-center gap-2">
          <FileSpreadsheet className="h-5 w-5 text-indigo-500" />
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              {t.checkin.importCsvTitle}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Auto-detects Zerodha Kite, Groww, MFCentral, or Generic Portfolio CSV with SHA-256 deduplication &amp; preview-before-commit.
            </p>
          </div>
        </div>

        <div className="mt-4 space-y-3">
          <label className="flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-4 text-xs font-medium text-slate-600 hover:border-indigo-400 dark:border-slate-700 dark:bg-slate-800/50 dark:text-slate-300">
            <Upload className="h-4 w-4" />
            <span>Upload CSV file ({csvFileName})</span>
            <input
              type="file"
              accept=".csv,text/csv"
              onChange={handleFileUpload}
              className="hidden"
            />
          </label>

          <textarea
            rows={4}
            value={csvText}
            onChange={(e) => {
              setCsvText(e.target.value);
              setCsvPreview(null);
            }}
            placeholder={
              "Instrument,Qty.,Avg. cost,LTP,Cur. val\nINFY,50,1450,1890,94500\nNIFTYBEES,400,220,265,106000"
            }
            className="w-full rounded-xl border border-slate-200 bg-slate-50 p-3 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
          />

          <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
            <input
              type="checkbox"
              checked={aggregateByBroker}
              onChange={(e) => setAggregateByBroker(e.target.checked)}
              className="h-4 w-4 rounded accent-indigo-600"
            />
            {t.checkin.aggregateByBroker}
          </label>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={csvBusy || !csvText.trim()}
              onClick={() => runCsvAction("preview")}
              className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white disabled:opacity-50 dark:bg-indigo-600"
            >
              {t.checkin.previewCsv}
            </button>
            {csvPreview && (
              <button
                type="button"
                disabled={csvBusy}
                onClick={() => runCsvAction("commit")}
                className="rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white disabled:opacity-50"
              >
                {t.checkin.commitCsv} ({csvPreview.rowCount})
              </button>
            )}
          </div>

          {csvPreview && (
            <div className="mt-3 rounded-xl border border-indigo-200 bg-indigo-50/50 p-3.5 text-xs dark:border-indigo-900/50 dark:bg-indigo-950/30">
              <div className="flex flex-wrap items-center justify-between gap-2 font-semibold text-indigo-900 dark:text-indigo-200">
                <span>
                  Detected: {csvPreview.brokerFormat} · {csvPreview.updateCount} update,{" "}
                  {csvPreview.createCount} new
                </span>
                <span className="tabular-nums">Total: {csvPreview.totalImportedFormatted}</span>
              </div>
              {csvPreview.duplicateFileWarning && (
                <p className="mt-1.5 text-amber-700 dark:text-amber-300">
                  ⚠ {csvPreview.duplicateFileWarning}
                </p>
              )}
              <div className="mt-2 max-h-48 divide-y divide-indigo-100 overflow-y-auto dark:divide-indigo-900/40">
                {csvPreview.rows.map((r) => (
                  <div
                    key={r.rowIndex}
                    className="flex items-center justify-between py-1.5"
                  >
                    <span className="truncate font-medium">
                      {r.name}{" "}
                      <span className="text-[10px] text-slate-500">({r.action})</span>
                    </span>
                    <span className="tabular-nums font-semibold">{r.valueFormatted}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
