"use client";

import React, { useEffect, useState } from "react";
import {
  Copy,
  Download,
  Globe,
  KeyRound,
  LogOut,
  Moon,
  Sun,
  Trash2,
} from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { minorToDecimalString } from "@/lib/money";
import type { UserProfile } from "./types";

interface SettingsTabProps {
  user: UserProfile;
  darkMode: boolean;
  onToggleDarkMode: () => void;
  onUserUpdated: (user: UserProfile) => void;
  onLogout: () => void;
  onRefresh: () => void;
}

interface TokenDTO {
  id: string;
  name: string;
  tokenPrefix: string;
  lastUsedAt: string | null;
  createdAt: string;
}

interface FxRateDTO {
  fromCurrency: string;
  rate: number;
  asOfDate: string;
}

export function SettingsTab({
  user,
  darkMode,
  onToggleDarkMode,
  onUserUpdated,
  onLogout,
  onRefresh,
}: SettingsTabProps) {
  const { t, locale, setLocale, supportedLocales } = useI18n();
  const [baselineInr, setBaselineInr] = useState(
    minorToDecimalString(BigInt(user.monthlyExpenseBaselinePaise || "0"))
  );
  const [savingBaseline, setSavingBaseline] = useState(false);

  const [fxRates, setFxRates] = useState<FxRateDTO[]>([]);
  const [tokens, setTokens] = useState<TokenDTO[]>([]);
  const [tokenName, setTokenName] = useState("Antigravity / Claude MCP");
  const [newPlainToken, setNewPlainToken] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    fetch("/api/v1/tokens")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d?.tokens && setTokens(d.tokens))
      .catch(() => {});
    fetch("/api/v1/fx")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d?.rates && setFxRates(d.rates))
      .catch(() => {});
  }, []);

  const saveBaseline = async () => {
    setSavingBaseline(true);
    try {
      const res = await fetch("/api/v1/auth/me", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ monthlyExpenseBaselineInr: baselineInr, locale }),
      });
      const data = await res.json();
      if (res.ok && data.user) {
        onUserUpdated(data.user);
        onRefresh();
      }
    } finally {
      setSavingBaseline(false);
    }
  };

  const updateFx = async (fromCurrency: string, rate: string) => {
    const res = await fetch("/api/v1/fx", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ fromCurrency, rate }),
    });
    if (res.ok) {
      const data = await res.json();
      setFxRates((prev) =>
        prev.map((f) =>
          f.fromCurrency === fromCurrency ? { ...f, rate: data.rate.rate } : f
        )
      );
    }
  };

  const generateToken = async () => {
    const res = await fetch("/api/v1/tokens", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: tokenName }),
    });
    const data = await res.json();
    if (res.ok) {
      setNewPlainToken(data.token);
      setTokens((prev) => [
        {
          id: data.id,
          name: data.name,
          tokenPrefix: data.tokenPrefix,
          lastUsedAt: null,
          createdAt: data.createdAt,
        },
        ...prev,
      ]);
    }
  };

  const revokeToken = async (id: string) => {
    await fetch(`/api/v1/tokens/${id}`, { method: "DELETE" });
    setTokens((prev) => prev.filter((tk) => tk.id !== id));
  };

  const copyToken = async () => {
    if (!newPlainToken) return;
    await navigator.clipboard.writeText(newPlainToken);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="space-y-4">
      {/* Profile, Language & Theme */}
      <div className="rounded-2xl border border-slate-200/80 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              {user.name}
            </h3>
            <p className="text-xs text-slate-500">{user.email}</p>
          </div>
          <div className="flex items-center gap-2">
            <div className="flex rounded-xl border border-slate-200 p-0.5 dark:border-slate-700">
              {supportedLocales.map((l) => (
                <button
                  key={l.code}
                  type="button"
                  onClick={() => setLocale(l.code)}
                  className={`rounded-lg px-2.5 py-1 text-xs font-medium ${
                    locale === l.code
                      ? "bg-emerald-600 text-white"
                      : "text-slate-600 dark:text-slate-300"
                  }`}
                >
                  {l.nativeName}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={onToggleDarkMode}
              className="rounded-xl border border-slate-200 p-2 text-slate-600 dark:border-slate-700 dark:text-slate-300"
              aria-label="Toggle dark mode"
            >
              {darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
          </div>
        </div>

        {/* Monthly Expense Baseline (Emergency Runway) */}
        <div className="mt-4 flex flex-col gap-2 border-t border-slate-100 pt-4 dark:border-slate-800 sm:flex-row sm:items-end">
          <div className="flex-1">
            <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
              Monthly Expense Baseline (INR) — Powers Emergency Runway KPI
            </label>
            <input
              type="number"
              value={baselineInr}
              onChange={(e) => setBaselineInr(e.target.value)}
              className="w-full rounded-xl border border-slate-200 px-3.5 py-2 tabular-nums dark:border-slate-700 dark:bg-slate-800"
            />
          </div>
          <button
            type="button"
            disabled={savingBaseline}
            onClick={saveBaseline}
            className="rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white dark:bg-emerald-600"
          >
            {savingBaseline ? "..." : t.holdings.save}
          </button>
        </div>
      </div>

      {/* FX Rates */}
      <div className="rounded-2xl border border-slate-200/80 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center gap-2">
          <Globe className="h-4 w-4 text-violet-500" />
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
            FX Conversion Rates (1 Unit → INR)
          </h3>
        </div>
        <p className="mt-0.5 text-xs text-slate-500">
          Used for new multi-currency check-ins. Historical snapshots remain frozen at their recorded FX rate.
        </p>
        <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-5">
          {fxRates.map((fx) => (
            <div
              key={fx.fromCurrency}
              className="rounded-xl border border-slate-200 p-2.5 dark:border-slate-800"
            >
              <label className="text-[11px] font-bold text-slate-600 dark:text-slate-400">
                1 {fx.fromCurrency} → ₹
              </label>
              <input
                type="number"
                step="0.05"
                defaultValue={fx.rate}
                onBlur={(e) => updateFx(fx.fromCurrency, e.target.value)}
                className="mt-1 w-full rounded-lg bg-slate-50 px-2 py-1 text-right tabular-nums text-xs font-semibold dark:bg-slate-800"
              />
            </div>
          ))}
        </div>
      </div>

      {/* Built-in Streamable HTTP MCP Server & Tokens */}
      <div className="rounded-2xl border border-slate-200/80 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center gap-2">
          <KeyRound className="h-4 w-4 text-emerald-500" />
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
            {t.ai.mcpTitle}
          </h3>
        </div>
        <p className="mt-1 text-xs text-slate-500">
          Connect Antigravity, Claude Desktop, or Cursor to{" "}
          <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] dark:bg-slate-800">
            /api/mcp
          </code>{" "}
          using a SHA-256 revocable Bearer token (<code className="font-mono">nwd_...</code>).
        </p>

        <div className="mt-3 flex flex-col gap-2 sm:flex-row">
          <input
            type="text"
            value={tokenName}
            onChange={(e) => setTokenName(e.target.value)}
            className="flex-1 rounded-xl border border-slate-200 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
          />
          <button
            type="button"
            onClick={generateToken}
            className="rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
          >
            {t.ai.generateToken}
          </button>
        </div>

        {newPlainToken && (
          <div className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs dark:border-emerald-900/60 dark:bg-emerald-950/40">
            <p className="font-semibold text-emerald-800 dark:text-emerald-300">
              Copy this token now — it will not be shown again:
            </p>
            <div className="mt-1.5 flex items-center gap-2">
              <code className="flex-1 truncate rounded bg-white px-2.5 py-1.5 font-mono text-[11px] dark:bg-slate-900">
                {newPlainToken}
              </code>
              <button
                type="button"
                onClick={copyToken}
                className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 font-semibold text-white"
              >
                <Copy className="h-3.5 w-3.5" />
                {copied ? "Copied" : "Copy"}
              </button>
            </div>
          </div>
        )}

        {tokens.length > 0 && (
          <div className="mt-3 divide-y divide-slate-100 dark:divide-slate-800">
            {tokens.map((tk) => (
              <div
                key={tk.id}
                className="flex items-center justify-between py-2 text-xs"
              >
                <div>
                  <p className="font-medium text-slate-900 dark:text-white">{tk.name}</p>
                  <p className="font-mono text-[11px] text-slate-500">
                    {tk.tokenPrefix}••••••••
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => revokeToken(tk.id)}
                  className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  {t.ai.revoke}
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Export & Sign Out */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <a
          href="/api/v1/export/csv"
          className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200"
        >
          <Download className="h-4 w-4 text-emerald-600" />
          {t.ai.exportCsv}
        </a>

        <button
          type="button"
          onClick={onLogout}
          className="inline-flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-semibold text-rose-700 hover:bg-rose-100 dark:border-rose-900/50 dark:bg-rose-950/40 dark:text-rose-300"
        >
          <LogOut className="h-4 w-4" />
          {t.auth.signOut}
        </button>
      </div>
    </div>
  );
}
