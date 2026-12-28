"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  Bot,
  Briefcase,
  LayoutDashboard,
  RefreshCw,
  Settings,
  Target,
  TrendingUp,
} from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { AuthGate } from "./AuthGate";
import { OverviewTab } from "./OverviewTab";
import { HoldingsTab } from "./HoldingsTab";
import { CheckinTab } from "./CheckinTab";
import { GoalsTab } from "./GoalsTab";
import { AskAiTab } from "./AskAiTab";
import { SettingsTab } from "./SettingsTab";
import type { DashboardPayload, UserProfile } from "./types";

type ActiveTab = "overview" | "holdings" | "checkin" | "goals" | "ai" | "settings";

export function NetWorthApp() {
  const { t, locale, setLocale, supportedLocales } = useI18n();
  const [booting, setBooting] = useState(true);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [demoEnabled, setDemoEnabled] = useState(true);
  const [signupsEnabled, setSignupsEnabled] = useState(true);
  const [dashboard, setDashboard] = useState<DashboardPayload | null>(null);
  const [activeTab, setActiveTab] = useState<ActiveTab>("overview");
  const [historyMonths, setHistoryMonths] = useState(12);
  const [darkMode, setDarkMode] = useState(false);

  useEffect(() => {
    try {
      const savedDark = window.localStorage.getItem("networthdeck_dark") === "true";
      setDarkMode(savedDark);
      document.documentElement.classList.toggle("dark", savedDark);
    } catch {
      // ignore
    }
  }, []);

  const toggleDark = () => {
    const next = !darkMode;
    setDarkMode(next);
    document.documentElement.classList.toggle("dark", next);
    try {
      window.localStorage.setItem("networthdeck_dark", String(next));
    } catch {
      // ignore
    }
  };

  const fetchDashboard = useCallback(async (months: number = historyMonths) => {
    const res = await fetch(`/api/v1/dashboard?months=${months}`, {
      cache: "no-store",
    });
    if (res.ok) {
      const data: DashboardPayload = await res.json();
      setDashboard(data);
    }
  }, [historyMonths]);

  useEffect(() => {
    fetch("/api/v1/auth/me", { cache: "no-store" })
      .then((r) => r.json())
      .then(async (data) => {
        setDemoEnabled(Boolean(data.demoEnabled));
        setSignupsEnabled(Boolean(data.signupsEnabled));
        if (data.user) {
          setUser(data.user);
          await fetchDashboard(12);
        }
      })
      .finally(() => setBooting(false));
  }, [fetchDashboard]);

  const handleChangeMonths = async (m: number) => {
    setHistoryMonths(m);
    await fetchDashboard(m);
  };

  const handleLogout = async () => {
    await fetch("/api/v1/auth/logout", { method: "POST" });
    setUser(null);
    setDashboard(null);
    setActiveTab("overview");
  };

  if (booting) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-slate-50 dark:bg-slate-950">
        <div className="flex items-center gap-2 text-sm font-semibold text-slate-600 dark:text-slate-300">
          <TrendingUp className="h-5 w-5 animate-pulse text-emerald-600" />
          Loading NetWorthDeck...
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <AuthGate
        demoEnabled={demoEnabled}
        signupsEnabled={signupsEnabled}
        onAuthenticated={async (u) => {
          setUser(u);
          await fetchDashboard(historyMonths);
        }}
      />
    );
  }

  const navItems: Array<{ id: ActiveTab; label: string; icon: React.ReactNode }> = [
    { id: "overview", label: t.nav.overview, icon: <LayoutDashboard className="h-4 w-4" /> },
    { id: "holdings", label: t.nav.holdings, icon: <Briefcase className="h-4 w-4" /> },
    { id: "checkin", label: t.nav.checkin, icon: <RefreshCw className="h-4 w-4" /> },
    { id: "goals", label: t.nav.goals, icon: <Target className="h-4 w-4" /> },
    { id: "ai", label: t.nav.askAi, icon: <Bot className="h-4 w-4" /> },
  ];

  return (
    <div className="min-h-dvh bg-slate-50 pb-24 dark:bg-slate-950 sm:pb-10">
      {/* Sticky Top Header */}
      <header className="pt-safe sticky top-0 z-30 border-b border-slate-200/80 bg-white/90 backdrop-blur dark:border-slate-800 dark:bg-slate-950/90">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3">
          <button
            type="button"
            onClick={() => setActiveTab("overview")}
            className="flex items-center gap-2.5 text-left"
          >
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-600 to-indigo-600 text-white shadow-sm">
              <TrendingUp className="h-4 w-4" />
            </div>
            <div>
              <p className="text-sm font-bold leading-none text-slate-900 dark:text-white">
                {t.brand.name}
              </p>
              <p className="mt-0.5 text-[10px] text-slate-500 dark:text-slate-400">
                {user.name}
              </p>
            </div>
          </button>

          {/* Desktop Navigation */}
          <nav className="hidden items-center gap-1 md:flex">
            {navItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold transition ${
                  activeTab === item.id
                    ? "bg-slate-900 text-white dark:bg-emerald-600"
                    : "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
                }`}
              >
                {item.icon}
                {item.label}
              </button>
            ))}
          </nav>

          {/* Right controls */}
          <div className="flex items-center gap-2">
            <div className="flex rounded-lg border border-slate-200 p-0.5 dark:border-slate-800">
              {supportedLocales.map((l) => (
                <button
                  key={l.code}
                  type="button"
                  onClick={() => setLocale(l.code)}
                  className={`rounded-md px-2 py-1 text-[11px] font-semibold ${
                    locale === l.code
                      ? "bg-emerald-600 text-white"
                      : "text-slate-500 dark:text-slate-400"
                  }`}
                >
                  {l.shortLabel}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setActiveTab("settings")}
              aria-label={t.nav.settings}
              className={`rounded-xl p-2 transition ${
                activeTab === "settings"
                  ? "bg-slate-900 text-white dark:bg-emerald-600"
                  : "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
              }`}
            >
              <Settings className="h-4 w-4" />
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto max-w-6xl px-4 py-4">
        {!dashboard ? (
          <div className="py-20 text-center text-sm text-slate-500">
            Loading your balance sheet...
          </div>
        ) : (
          <>
            {activeTab === "overview" && (
              <OverviewTab
                data={dashboard}
                historyMonths={historyMonths}
                onChangeHistoryMonths={handleChangeMonths}
                onNavigateTab={(tab) => setActiveTab(tab)}
                onRefresh={() => fetchDashboard(historyMonths)}
              />
            )}
            {activeTab === "holdings" && (
              <HoldingsTab
                holdings={dashboard.holdings}
                onRefresh={() => fetchDashboard(historyMonths)}
              />
            )}
            {activeTab === "checkin" && (
              <CheckinTab
                holdings={dashboard.holdings}
                currentNetWorthPaise={dashboard.summary.kpis.netWorthPaise}
                onRefresh={() => fetchDashboard(historyMonths)}
              />
            )}
            {activeTab === "goals" && (
              <GoalsTab
                goals={dashboard.goals}
                currentNetWorthPaise={dashboard.summary.kpis.netWorthPaise}
                onRefresh={() => fetchDashboard(historyMonths)}
              />
            )}
            {activeTab === "ai" && (
              <AskAiTab onRefresh={() => fetchDashboard(historyMonths)} />
            )}
            {activeTab === "settings" && (
              <SettingsTab
                user={user}
                darkMode={darkMode}
                onToggleDarkMode={toggleDark}
                onUserUpdated={setUser}
                onLogout={handleLogout}
                onRefresh={() => fetchDashboard(historyMonths)}
              />
            )}
          </>
        )}
      </main>

      {/* Mobile iPhone 15 Safe-Area Bottom Navigation */}
      <nav className="pb-safe fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white/95 backdrop-blur dark:border-slate-800 dark:bg-slate-950/95 md:hidden">
        <div className="grid grid-cols-5 px-1 pt-1.5">
          {navItems.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`flex flex-col items-center gap-0.5 rounded-xl py-1.5 text-[10px] font-semibold transition ${
                  active
                    ? "text-emerald-600 dark:text-emerald-400"
                    : "text-slate-500 dark:text-slate-400"
                }`}
              >
                {item.icon}
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
