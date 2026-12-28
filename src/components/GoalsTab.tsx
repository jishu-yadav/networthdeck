"use client";

import React, { useMemo, useState } from "react";
import { Plus, Target, Trash2, Sparkles } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { formatINR, parseAmountToMinor } from "@/lib/money";
import { formatLocalDate, addMonthsToDate } from "@/lib/dates";
import type { GoalDTO } from "./types";

interface GoalsTabProps {
  goals: GoalDTO[];
  currentNetWorthPaise: string;
  onRefresh: () => void;
}

export function GoalsTab({
  goals,
  currentNetWorthPaise,
  onRefresh,
}: GoalsTabProps) {
  const { t } = useI18n();
  const [showAdd, setShowAdd] = useState(false);
  const [name, setName] = useState("");
  const [goalType, setGoalType] = useState("NET_WORTH");
  const [targetInr, setTargetInr] = useState("20000000");
  const [monthlySip, setMonthlySip] = useState("75000");
  const [expectedReturn, setExpectedReturn] = useState("11");
  const [targetDate, setTargetDate] = useState("2032-12-31");
  const [busy, setBusy] = useState(false);

  // Interactive deterministic FIRE simulator
  const [simTargetCr, setSimTargetCr] = useState(5);
  const [simSipK, setSimSipK] = useState(85);
  const [simReturnPct, setSimReturnPct] = useState(11.5);

  const simResult = useMemo(() => {
    let corpus = BigInt(currentNetWorthPaise);
    const target = parseAmountToMinor(simTargetCr * 1_00_00_000);
    const sip = parseAmountToMinor(simSipK * 1000);
    const rateBps = BigInt(Math.round(simReturnPct * 100));
    if (corpus >= target) return { months: 0, eta: formatLocalDate() };
    for (let m = 1; m <= 480; m++) {
      const growth = corpus > 0n ? (corpus * rateBps) / 120_000n : 0n;
      corpus = corpus + growth + sip;
      if (corpus >= target) {
        return { months: m, eta: addMonthsToDate(formatLocalDate(), m) };
      }
    }
    return { months: null, eta: null };
  }, [currentNetWorthPaise, simTargetCr, simSipK, simReturnPct]);

  const createGoal = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await fetch("/api/v1/goals", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          goalType,
          targetInr,
          monthlyContributionInr: monthlySip,
          expectedReturnPercent: Number(expectedReturn),
          targetDate: targetDate || null,
        }),
      });
      if (res.ok) {
        setShowAdd(false);
        setName("");
        onRefresh();
      }
    } finally {
      setBusy(false);
    }
  };

  const deleteGoal = async (id: string) => {
    await fetch(`/api/v1/goals/${id}`, { method: "DELETE" });
    onRefresh();
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-base font-bold text-slate-900 dark:text-white">
            {t.goals.title}
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {t.goals.fireSimulator}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowAdd(true)}
          className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
        >
          <Plus className="h-4 w-4" />
          {t.goals.addGoal}
        </button>
      </div>

      {/* Goal Cards */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {goals.map((g) => (
          <div
            key={g.id}
            className="rounded-2xl border border-slate-200/80 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                  <Target className="h-4 w-4" />
                </div>
                <div>
                  <h4 className="text-sm font-semibold text-slate-900 dark:text-white">
                    {g.name}
                  </h4>
                  <p className="text-[11px] text-slate-500">
                    {g.goalType.replace("_", " ")} · SIP {g.monthlyContributionFormatted}/mo @{" "}
                    {g.expectedReturnPercent}%
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => deleteGoal(g.id)}
                className="rounded-lg p-1 text-slate-400 hover:text-rose-600"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="mt-3 flex items-baseline justify-between tabular-nums">
              <span className="text-base font-bold text-slate-900 dark:text-white">
                {g.currentCorpusFormatted}
              </span>
              <span className="text-xs text-slate-500">
                of <strong className="text-slate-700 dark:text-slate-200">{g.targetFormatted}</strong>
              </span>
            </div>

            <div className="mt-2 h-2.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
              <div
                style={{ width: `${g.projection.progressPercent}%` }}
                className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-indigo-500"
              />
            </div>

            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="tabular-nums font-semibold text-emerald-600 dark:text-emerald-400">
                {g.projection.progressPercent}%
              </span>
              <span className="text-slate-500 dark:text-slate-400">
                {t.goals.eta}:{" "}
                <strong className="text-slate-800 dark:text-slate-200">
                  {g.projection.achieved
                    ? t.goals.achieved
                    : g.projection.projectedAchievementDate ?? "40+ yrs"}
                </strong>
              </span>
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                  g.projection.achieved || g.projection.onTrackForTargetDate
                    ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300"
                    : "bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300"
                }`}
              >
                {g.projection.achieved
                  ? t.goals.achieved
                  : g.projection.onTrackForTargetDate
                    ? t.goals.onTrack
                    : t.goals.behind}
              </span>
            </div>
          </div>
        ))}
      </div>

      {/* Interactive Deterministic FIRE What-If Simulator */}
      <div className="rounded-2xl border border-indigo-200/80 bg-gradient-to-br from-indigo-50/60 via-white to-emerald-50/40 p-4 dark:border-indigo-900/40 dark:from-slate-900 dark:via-slate-900 dark:to-indigo-950/30 sm:p-5">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
            Interactive FIRE What-If Simulator (Exact BigInt Compounding)
          </h3>
        </div>
        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div>
            <div className="flex justify-between text-xs font-medium">
              <span>Target Corpus</span>
              <span className="tabular-nums font-bold text-indigo-600">₹{simTargetCr} Cr</span>
            </div>
            <input
              type="range"
              min="1"
              max="20"
              step="0.5"
              value={simTargetCr}
              onChange={(e) => setSimTargetCr(Number(e.target.value))}
              className="mt-2 w-full accent-indigo-600"
            />
          </div>
          <div>
            <div className="flex justify-between text-xs font-medium">
              <span>Monthly SIP</span>
              <span className="tabular-nums font-bold text-emerald-600">₹{simSipK}k/mo</span>
            </div>
            <input
              type="range"
              min="10"
              max="300"
              step="5"
              value={simSipK}
              onChange={(e) => setSimSipK(Number(e.target.value))}
              className="mt-2 w-full accent-emerald-600"
            />
          </div>
          <div>
            <div className="flex justify-between text-xs font-medium">
              <span>Expected Return</span>
              <span className="tabular-nums font-bold text-slate-800 dark:text-slate-200">
                {simReturnPct}% p.a.
              </span>
            </div>
            <input
              type="range"
              min="6"
              max="16"
              step="0.5"
              value={simReturnPct}
              onChange={(e) => setSimReturnPct(Number(e.target.value))}
              className="mt-2 w-full accent-slate-700"
            />
          </div>
        </div>
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white/90 px-4 py-3 text-xs shadow-xs dark:bg-slate-800/80">
          <span>
            Starting from <strong>{formatINR(BigInt(currentNetWorthPaise))}</strong>
          </span>
          <span className="tabular-nums text-sm font-bold text-indigo-700 dark:text-indigo-300">
            {simResult.months === 0
              ? "Already Achieved!"
              : simResult.months !== null
                ? `${(simResult.months / 12).toFixed(1)} years (${simResult.eta})`
                : "40+ years"}
          </span>
        </div>
      </div>

      {/* Add Goal Modal */}
      {showAdd && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/60 sm:items-center sm:p-4">
          <form
            onSubmit={createGoal}
            className="w-full max-w-md rounded-t-2xl bg-white p-5 shadow-2xl dark:bg-slate-900 sm:rounded-2xl"
          >
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              {t.goals.addGoal}
            </h3>
            <div className="mt-4 space-y-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
                  Goal Name
                </label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. ₹2 Cr Corpus"
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
                    Type
                  </label>
                  <select
                    value={goalType}
                    onChange={(e) => setGoalType(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2.5 dark:border-slate-700 dark:bg-slate-800"
                  >
                    <option value="NET_WORTH">Net Worth</option>
                    <option value="LIQUID_CORPUS">Liquid Corpus</option>
                    <option value="FIRE">FIRE Corpus</option>
                    <option value="DEBT_FREE">Debt Free</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
                    Target (INR)
                  </label>
                  <input
                    type="number"
                    required
                    value={targetInr}
                    onChange={(e) => setTargetInr(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 tabular-nums dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
                    Monthly SIP
                  </label>
                  <input
                    type="number"
                    value={monthlySip}
                    onChange={(e) => setMonthlySip(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-2.5 py-2 tabular-nums dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
                    Return %
                  </label>
                  <input
                    type="number"
                    step="0.5"
                    value={expectedReturn}
                    onChange={(e) => setExpectedReturn(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-2.5 py-2 tabular-nums dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
                    Target Date
                  </label>
                  <input
                    type="date"
                    value={targetDate}
                    onChange={(e) => setTargetDate(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-2 py-2 dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
              </div>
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
